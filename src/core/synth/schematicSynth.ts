import { compileCuplProject } from '../cupl/compiler';
import { getIc74xxProfile } from '../devices/ic74xx';
import { getDeviceProfile } from '../devices/profiles';
import { getComponentPins } from '../sim/components';
import type {
  CompilationOutput,
  DeviceId,
  Diagnostic,
  IcOutputRule,
  SynthesisBoundaryPin,
  SynthesisResult,
  VirtualComponent,
  Wire,
  WireEndpoint,
} from '../types';

const CUPL_RESERVED = new Set([
  'NAME',
  'PARTNO',
  'DATE',
  'REV',
  'DESIGNER',
  'COMPANY',
  'ASSEMBLY',
  'LOCATION',
  'DEVICE',
  'PIN',
  'NODE',
  'FIELD',
  'TABLE',
  'AR',
  'SP',
  'D',
  'OE',
  'VCC',
  'GND',
  'CLK',
]);

function sanitizeCuplIdent(raw: string, fallback: string, used: Set<string>): string {
  let clean = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, '_')
    .replace(/^_+/, '');
  if (!clean || /^[0-9]/.test(clean)) {
    clean = `${fallback}_${clean}`.replace(/_+$/, '');
  }
  if (!clean) clean = fallback;
  if (CUPL_RESERVED.has(clean) && clean !== 'CLK') {
    clean = `S_${clean}`;
  }
  let candidate = clean;
  let idx = 1;
  while (used.has(candidate)) {
    candidate = `${clean}_${idx++}`;
  }
  used.add(candidate);
  return candidate;
}

export function isSynthesizableComponent(comp: VirtualComponent): boolean {
  return (
    comp.type === 'ic_74xx' ||
    comp.type === 'gate_and' ||
    comp.type === 'gate_or' ||
    comp.type === 'gate_nand' ||
    comp.type === 'gate_nor' ||
    comp.type === 'gate_xor' ||
    comp.type === 'gate_not' ||
    comp.type === 'gate_dff'
  );
}

interface NetGroup {
  id: string;
  endpoints: WireEndpoint[];
  wireNames: string[];
}

function buildSubgraphNetlist(
  components: VirtualComponent[],
  wires: Wire[],
  defaultDeviceId: DeviceId
): {
  nets: NetGroup[];
  endpointToNet: Map<string, NetGroup>;
} {
  const parent = new Map<string, string>();
  const wireNamesByEp = new Map<string, string[]>();

  for (const comp of components) {
    const pins = getComponentPins(comp, defaultDeviceId, null);
    for (const p of pins) {
      const k = `${comp.id}:${p.id}`;
      parent.set(k, k);
    }
  }

  const find = (x: string): string => {
    if (!parent.has(x)) parent.set(x, x);
    let cur = x;
    while (parent.get(cur) !== cur) cur = parent.get(cur)!;
    let p = x;
    while (p !== cur) {
      const nxt = parent.get(p)!;
      parent.set(p, cur);
      p = nxt;
    }
    return cur;
  };

  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  for (const w of wires) {
    const kf = `${w.from.componentId}:${w.from.pinId}`;
    const kt = `${w.to.componentId}:${w.to.pinId}`;
    union(kf, kt);
    if (!wireNamesByEp.has(kf)) wireNamesByEp.set(kf, []);
    if (!wireNamesByEp.has(kt)) wireNamesByEp.set(kt, []);
    wireNamesByEp.get(kf)!.push(w.name);
    wireNamesByEp.get(kt)!.push(w.name);
  }

  const groups = new Map<string, { endpoints: WireEndpoint[]; wireNames: Set<string> }>();
  for (const k of parent.keys()) {
    const root = find(k);
    if (!groups.has(root)) groups.set(root, { endpoints: [], wireNames: new Set() });
    const g = groups.get(root)!;
    const [componentId, pinId] = k.split(':');
    g.endpoints.push({ componentId, pinId });
    for (const wn of wireNamesByEp.get(k) ?? []) {
      g.wireNames.add(wn);
    }
  }

  const nets: NetGroup[] = [];
  const endpointToNet = new Map<string, NetGroup>();
  let idx = 0;
  for (const g of groups.values()) {
    const net: NetGroup = {
      id: `snet_${idx++}`,
      endpoints: g.endpoints,
      wireNames: Array.from(g.wireNames),
    };
    nets.push(net);
    for (const ep of net.endpoints) {
      endpointToNet.set(`${ep.componentId}:${ep.pinId}`, net);
    }
  }

  return { nets, endpointToNet };
}

function exprOpCombine(op: 'AND' | 'OR' | 'NAND' | 'NOR' | 'XOR', items: string[]): string {
  if (items.length === 0) return "'b'0";
  if (items.length === 1) {
    if (op === 'NAND' || op === 'NOR') return `!(${items[0]})`;
    return items[0];
  }
  const joiner =
    op === 'AND' || op === 'NAND'
      ? ' & '
      : op === 'OR' || op === 'NOR'
      ? ' # '
      : ' $ ';
  const body = items.map((s) => (s.includes(' ') ? `(${s})` : s)).join(joiner);
  if (op === 'NAND' || op === 'NOR') {
    return `!(${body})`;
  }
  return body;
}

export function synthesizeSubgraphToGal(params: {
  selectedIds: string[];
  components: VirtualComponent[];
  wires: Wire[];
  targetDeviceId: DeviceId;
}): SynthesisResult {
  const { selectedIds, components, wires, targetDeviceId } = params;
  const diagnostics: Diagnostic[] = [];

  const compById = new Map(components.map((c) => [c.id, c]));
  const rawSelected = selectedIds
    .map((id) => compById.get(id))
    .filter((c): c is VirtualComponent => Boolean(c));

  const selectedSynth = rawSelected.filter(isSynthesizableComponent);
  if (selectedSynth.length === 0) {
    const hasGal = rawSelected.some((c) => c.type === 'gal_chip');
    diagnostics.push({
      severity: 'error',
      stage: 'semantic',
      message: hasGal
        ? 'Vybraný blok obsahuje pouze obvod GAL. Pro syntézu vyberte hradla nebo obvody 74HCTxx.'
        : 'Nebyla vybrána žádná syntetizovatelná součástka (logická hradla ani obvody 74HCTxx).',
    });
    return {
      success: false,
      targetDeviceId,
      cuplSource: '',
      boundaryPins: [],
      selectedComponentIds: [],
      diagnostics,
    };
  }

  const selectedSet = new Set(selectedSynth.map((c) => c.id));
  const { endpointToNet } = buildSubgraphNetlist(components, wires, targetDeviceId);

  const getPinDir = (ep: WireEndpoint): 'input' | 'output' | 'bidirectional' | 'power' => {
    const comp = compById.get(ep.componentId);
    if (!comp) return 'input';
    const pins = getComponentPins(comp, targetDeviceId, null);
    return pins.find((p) => p.id === ep.pinId)?.direction ?? 'input';
  };

  // Map each net driven inside selectedSet to its driving pin inside selectedSet
  const netToInternalDriver = new Map<string, WireEndpoint>();
  for (const comp of selectedSynth) {
    const pins = getComponentPins(comp, targetDeviceId, null);
    for (const p of pins) {
      if (p.direction !== 'output') continue;
      const net = endpointToNet.get(`${comp.id}:${p.id}`);
      if (!net) continue;
      if (netToInternalDriver.has(net.id)) {
        const existing = netToInternalDriver.get(net.id)!;
        // Multiple drivers inside the subgraph onto the same net cannot be cleanly mapped unless only one drives
        diagnostics.push({
          severity: 'error',
          stage: 'semantic',
          message: `Síť '${net.wireNames[0] ?? net.id}' má více interních budičů (${existing.componentId}:${existing.pinId} a ${comp.id}:${p.id}), což nelze jednoznačně syntetizovat.`,
        });
        return {
          success: false,
          targetDeviceId,
          cuplSource: '',
          boundaryPins: [],
          selectedComponentIds: selectedSynth.map((c) => c.id),
          diagnostics,
        };
      }
      netToInternalDriver.set(net.id, { componentId: comp.id, pinId: p.id });
    }
  }

  // Verify no external output drives a net that is ALSO driven internally
  // Identify used pins of selected components, boundary inputs, boundary clocks, and boundary outputs
  const usedNames = new Set<string>();
  const boundaryInputs = new Map<
    string,
    { net: NetGroup; signalName: string; externalEndpoint: WireEndpoint }
  >(); // netId -> info
  const clockNets = new Map<
    string,
    { net: NetGroup; signalName: string; externalEndpoint: WireEndpoint }
  >();
  const boundaryOutputs: Array<{
    net: NetGroup;
    driverEp: WireEndpoint;
    signalName: string;
    externalEndpoint: WireEndpoint;
    isRegistered: boolean;
    hasOe: boolean;
  }> = [];

  // Helper to check if an output pin of a selected component is actually used or acts as a subgraph output
  // First collect all pins of selected components
  for (const comp of selectedSynth) {
    const pins = getComponentPins(comp, targetDeviceId, null);
    for (const p of pins) {
      if (p.direction === 'power') continue;
      const epKey = `${comp.id}:${p.id}`;
      const net = endpointToNet.get(epKey);
      if (!net) continue;

      if (p.direction === 'input') {
        const isDffClk = comp.type === 'gate_dff' && p.id === 'CLK';
        const internalDriver = netToInternalDriver.get(net.id);
        if (!internalDriver) {
          // Driven externally (or floating)
          const externalDrivers = net.endpoints.filter(
            (ep) =>
              !selectedSet.has(ep.componentId) &&
              (getPinDir(ep) === 'output' || getPinDir(ep) === 'bidirectional')
          );
          if (externalDrivers.length === 0) {
            // Check if this pin is part of an unused gate in a 74xx IC (only complain if its gate's output is used)
            // For standalone gates or used 74xx gates, check below during expression building
            continue;
          }
          if (isDffClk) {
            if (!clockNets.has(net.id)) {
              const rawName = net.wireNames[0] ?? 'CLK';
              const signalName = sanitizeCuplIdent(rawName, 'CLK', usedNames);
              clockNets.set(net.id, {
                net,
                signalName,
                externalEndpoint: externalDrivers[0],
              });
            }
          } else {
            if (!boundaryInputs.has(net.id)) {
              const singleConst =
                externalDrivers.length === 1
                  ? compById.get(externalDrivers[0].componentId)
                  : undefined;
              if (singleConst?.type === 'constant') {
                // Constant-only driver will be folded inline as 'b'0 / 'b'1 without consuming a GAL pin
                continue;
              }
              const rawName = net.wireNames[0] ?? `${comp.label}_${p.label}`;
              const signalName = sanitizeCuplIdent(rawName, 'IN', usedNames);
              boundaryInputs.set(net.id, {
                net,
                signalName,
                externalEndpoint: externalDrivers[0],
              });
            }
          }
        } else if (isDffClk) {
          diagnostics.push({
            severity: 'error',
            stage: 'semantic',
            message: `Hodinový vstup DFF '${comp.label}' je buzen interním hradlem. GAL vyžaduje přímý externí hodinový signál na Pin 1.`,
          });
          return {
            success: false,
            targetDeviceId,
            cuplSource: '',
            boundaryPins: [],
            selectedComponentIds: selectedSynth.map((c) => c.id),
            diagnostics,
          };
        }
      }
    }
  }

  // Determine boundary outputs:
  // Any internal output pin whose net connects to an external component OR connects to nothing inside selectedSet (dangling final output)
  for (const comp of selectedSynth) {
    const pins = getComponentPins(comp, targetDeviceId, null);
    for (const p of pins) {
      if (p.direction !== 'output') continue;
      const net = endpointToNet.get(`${comp.id}:${p.id}`);
      if (!net) continue;

      const externalConsumers = net.endpoints.filter(
        (ep) =>
          !selectedSet.has(ep.componentId) &&
          (getPinDir(ep) === 'input' || getPinDir(ep) === 'bidirectional')
      );
      const internalConsumers = net.endpoints.filter(
        (ep) => selectedSet.has(ep.componentId) && getPinDir(ep) === 'input'
      );

      // For a 74xx IC with multiple gates inside one chip (e.g. 74HCT00 has 4 NANDs), unused gates have 0 wires on their output AND inputs.
      // Only include as boundary output if:
      // 1) It feeds external consumers, OR
      // 2) It has no consumers anywhere AND (comp is standalone gate_* OR at least one of its rule inputs IS wired).
      let isUsedStandaloneOutput = false;
      if (externalConsumers.length === 0 && internalConsumers.length === 0) {
        if (comp.type.startsWith('gate_')) {
          isUsedStandaloneOutput = true;
        } else if (comp.type === 'ic_74xx') {
          const icProf = getIc74xxProfile(String(comp.props.icId ?? '74HCT00'));
          const rule = icProf.outputs.find((r) => String(r.outputPin) === p.id);
          if (rule) {
            const inputPins =
              rule.kind === 'gate'
                ? rule.inputs
                : rule.kind === 'decoder'
                  ? [...rule.enables.map((e) => e.pin), ...rule.selectPins]
                  : rule.kind === 'mux8'
                    ? [rule.enablePin, ...rule.selectPins, ...rule.dataPins]
                    : [rule.enablePin, ...rule.pairs.flatMap(([a, b]) => [a, b])];
            isUsedStandaloneOutput = inputPins.some((ip) => {
              const inet = endpointToNet.get(`${comp.id}:${ip}`);
              return Boolean(inet && inet.endpoints.length > 1);
            });
          }
        }
      }

      if (externalConsumers.length > 0 || isUsedStandaloneOutput) {
        const rawName = net.wireNames[0] ?? `${comp.label}_${p.label}`;
        const signalName = sanitizeCuplIdent(rawName, 'OUT', usedNames);
        let hasOe = false;
        if (comp.type === 'ic_74xx') {
          const icProf = getIc74xxProfile(String(comp.props.icId ?? '74HCT00'));
          const rule = icProf.outputs.find((r) => String(r.outputPin) === p.id);
          if (rule?.kind === 'gate' && rule.oePin !== undefined) {
            hasOe = true;
          }
        }
        boundaryOutputs.push({
          net,
          driverEp: { componentId: comp.id, pinId: p.id },
          signalName,
          externalEndpoint: externalConsumers[0] ?? { componentId: comp.id, pinId: p.id },
          isRegistered: comp.type === 'gate_dff',
          hasOe,
        });
      }
    }
  }

  if (boundaryOutputs.length === 0) {
    diagnostics.push({
      severity: 'error',
      stage: 'semantic',
      message: 'Vybraný podgraf nemá žádné zapojené výstupní piny.',
    });
    return {
      success: false,
      targetDeviceId,
      cuplSource: '',
      boundaryPins: [],
      selectedComponentIds: selectedSynth.map((c) => c.id),
      diagnostics,
    };
  }

  if (clockNets.size > 1) {
    diagnostics.push({
      severity: 'error',
      stage: 'fitter',
      message: `Architektura ${targetDeviceId} podporuje pouze 1 globální hodinový signál (Pin 1), ale vybraný podgraf používá ${clockNets.size} hodinových sítí.`,
    });
    return {
      success: false,
      targetDeviceId,
      cuplSource: '',
      boundaryPins: [],
      selectedComponentIds: selectedSynth.map((c) => c.id),
      diagnostics,
    };
  }

  // Check if any DFF is internal-only (not yet boundary output) and promote it to a registered output so GAL OLMC can hold state
  const outputNetToSignal = new Map<string, string>();
  for (const bo of boundaryOutputs) {
    outputNetToSignal.set(bo.net.id, bo.signalName);
  }

  for (const comp of selectedSynth) {
    if (comp.type === 'gate_dff') {
      const net = endpointToNet.get(`${comp.id}:Q`);
      if (net && !outputNetToSignal.has(net.id)) {
        const signalName = sanitizeCuplIdent(
          net.wireNames[0] ?? `${comp.label}_Q`,
          'Q',
          usedNames
        );
        outputNetToSignal.set(net.id, signalName);
        boundaryOutputs.push({
          net,
          driverEp: { componentId: comp.id, pinId: 'Q' },
          signalName,
          externalEndpoint: { componentId: comp.id, pinId: 'Q' },
          isRegistered: true,
          hasOe: false,
        });
      }
    }
  }

  // Recursive expression builder for internal pins
  const exprCache = new Map<string, string>();

  const buildInputExpr = (
    compId: string,
    pinId: string,
    visiting: Set<string>
  ): string | null => {
    const comp = compById.get(compId)!;
    const net = endpointToNet.get(`${compId}:${pinId}`);
    if (!net) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Vstup '${comp.label}:${pinId}' není zapojen.`,
      });
      return null;
    }

    // Check if net is driven externally
    const bIn = boundaryInputs.get(net.id);
    if (bIn) return bIn.signalName;

    // Check if clock net accidentally feeds combinational data
    if (clockNets.has(net.id)) {
      if (targetDeviceId === 'GAL16V8D') {
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: `Hodinový signál na Pin 1 nemůže v registrovaném režimu GAL16V8 zároveň vstupovat do kombinačních hradel.`,
        });
        return null;
      }
      return clockNets.get(net.id)!.signalName;
    }

    const intDriver = netToInternalDriver.get(net.id);
    if (!intDriver) {
      const constDriver = net.endpoints
        .map((ep) => compById.get(ep.componentId))
        .find((c) => c?.type === 'constant');
      if (constDriver) {
        return constDriver.props.value === '1' ? "'b'1" : "'b'0";
      }
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Vstupní pin '${comp.label}:${pinId}' nemá žádný definovaný budič (plovoucí vstup nelze brát jako 0).`,
      });
      return null;
    }

    const driverComp = compById.get(intDriver.componentId)!;
    // If driven by a DFF, use its registered feedback signal name directly!
    if (driverComp.type === 'gate_dff') {
      const qSig = outputNetToSignal.get(net.id);
      if (qSig) return qSig;
    }

    return buildOutputExpr(intDriver.componentId, intDriver.pinId, visiting);
  };

  const buildOutputExpr = (
    compId: string,
    pinId: string,
    visiting: Set<string>
  ): string | null => {
    const key = `${compId}:${pinId}`;
    if (exprCache.has(key)) return exprCache.get(key)!;
    if (visiting.has(key)) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Vybraný podgraf obsahuje čistou kombinační zpětnou vazbu bez klopného obvodu DFF (${key}), kterou nelze syntetizovat do GAL.`,
      });
      return null;
    }

    const nextVisit = new Set(visiting);
    nextVisit.add(key);

    const comp = compById.get(compId)!;
    let res: string | null = null;

    if (comp.type === 'gate_not') {
      const a = buildInputExpr(compId, 'A', nextVisit);
      if (!a) return null;
      res = a.includes(' ') ? `!(${a})` : `!${a}`;
    } else if (
      comp.type === 'gate_and' ||
      comp.type === 'gate_or' ||
      comp.type === 'gate_nand' ||
      comp.type === 'gate_nor' ||
      comp.type === 'gate_xor'
    ) {
      const opMap = {
        gate_and: 'AND',
        gate_or: 'OR',
        gate_nand: 'NAND',
        gate_nor: 'NOR',
        gate_xor: 'XOR',
      } as const;
      const a = buildInputExpr(compId, 'A', nextVisit);
      const b = buildInputExpr(compId, 'B', nextVisit);
      if (!a || !b) return null;
      res = exprOpCombine(opMap[comp.type], [a, b]);
    } else if (comp.type === 'gate_dff') {
      res = buildInputExpr(compId, 'D', nextVisit);
      if (!res) return null;
    } else if (comp.type === 'ic_74xx') {
      const icProf = getIc74xxProfile(String(comp.props.icId ?? '74HCT00'));
      const rule: IcOutputRule | undefined = icProf.outputs.find(
        (r) => String(r.outputPin) === pinId
      );
      if (!rule) {
        diagnostics.push({
          severity: 'error',
          stage: 'semantic',
          message: `Pin ${pinId} obvodu ${icProf.name} není definovaný výstup.`,
        });
        return null;
      }
      if (rule.kind === 'gate') {
        const inputExprs: string[] = [];
        for (const inPin of rule.inputs) {
          const ie = buildInputExpr(compId, String(inPin), nextVisit);
          if (!ie) return null;
          inputExprs.push(ie);
        }
        if (rule.op === 'NOT') {
          res = inputExprs[0].includes(' ') ? `!(${inputExprs[0]})` : `!${inputExprs[0]}`;
        } else if (rule.op === 'BUF') {
          res = inputExprs[0];
        } else {
          res = exprOpCombine(rule.op, inputExprs);
        }
      } else if (rule.kind === 'decoder') {
        const terms: string[] = [];
        for (const en of rule.enables) {
          const enExpr = buildInputExpr(compId, String(en.pin), nextVisit);
          if (!enExpr) return null;
          terms.push(en.activeHigh ? enExpr : enExpr.includes(' ') ? `!(${enExpr})` : `!${enExpr}`);
        }
        for (let bit = 0; bit < rule.selectPins.length; bit++) {
          const selExpr = buildInputExpr(compId, String(rule.selectPins[bit]), nextVisit);
          if (!selExpr) return null;
          const expectHigh = ((rule.matchCode >> bit) & 1) === 1;
          terms.push(expectHigh ? selExpr : selExpr.includes(' ') ? `!(${selExpr})` : `!${selExpr}`);
        }
        const activeExpr = terms.join(' & ');
        res = rule.activeLowOutput ? `!(${activeExpr})` : activeExpr;
      } else if (rule.kind === 'mux8') {
        const enExpr = buildInputExpr(compId, String(rule.enablePin), nextVisit);
        if (!enExpr) return null;
        const enLit = rule.enableActiveLow ? (enExpr.includes(' ') ? `!(${enExpr})` : `!${enExpr}`) : enExpr;
        const selExprs: string[] = [];
        for (const sp of rule.selectPins) {
          const se = buildInputExpr(compId, String(sp), nextVisit);
          if (!se) return null;
          selExprs.push(se);
        }
        const terms: string[] = [];
        for (let idx = 0; idx < rule.dataPins.length; idx++) {
          const de = buildInputExpr(compId, String(rule.dataPins[idx]), nextVisit);
          if (!de) return null;
          const selLits = selExprs.map((se, bit) =>
            ((idx >> bit) & 1) === 1 ? se : se.includes(' ') ? `!(${se})` : `!${se}`
          );
          terms.push(`(${enLit} & ${selLits.join(' & ')} & ${de})`);
        }
        const raw = terms.join(' # ');
        res = rule.inverted ? `!(${raw})` : raw;
      } else {
        // 74HCT688 eq_comparator: /P=Q is HIGH when /G is HIGH OR any pair differs (Pi $ Qi)
        const enExpr = buildInputExpr(compId, String(rule.enablePin), nextVisit);
        if (!enExpr) return null;
        const terms: string[] = [
          rule.enableActiveLow ? enExpr : `!(${enExpr})`,
        ];
        for (const [pPin, qPin] of rule.pairs) {
          const pe = buildInputExpr(compId, String(pPin), nextVisit);
          const qe = buildInputExpr(compId, String(qPin), nextVisit);
          if (!pe || !qe) return null;
          terms.push(`(${pe} $ ${qe})`);
        }
        const raw = terms.join(' # ');
        res = rule.activeLowOutput ? raw : `!(${raw})`;
      }
    }

    if (res) exprCache.set(key, res);
    return res;
  };

  // Build equation strings for all boundary outputs
  const equationLines: string[] = [];
  for (const bo of boundaryOutputs) {
    const dataExpr = buildOutputExpr(bo.driverEp.componentId, bo.driverEp.pinId, new Set());
    if (!dataExpr) {
      return {
        success: false,
        targetDeviceId,
        cuplSource: '',
        boundaryPins: [],
        selectedComponentIds: selectedSynth.map((c) => c.id),
        diagnostics,
      };
    }

    if (bo.isRegistered) {
      equationLines.push(`${bo.signalName}.D = ${dataExpr};`);
    } else {
      equationLines.push(`${bo.signalName} = ${dataExpr};`);
    }

    if (bo.hasOe) {
      const driverComp = compById.get(bo.driverEp.componentId)!;
      const icProf = getIc74xxProfile(String(driverComp.props.icId ?? '74HCT00'));
      const rule = icProf.outputs.find((r) => String(r.outputPin) === bo.driverEp.pinId);
      if (rule?.kind === 'gate' && rule.oePin !== undefined) {
        const oeSig = buildInputExpr(bo.driverEp.componentId, String(rule.oePin), new Set());
        if (!oeSig) {
          return {
            success: false,
            targetDeviceId,
            cuplSource: '',
            boundaryPins: [],
            selectedComponentIds: selectedSynth.map((c) => c.id),
            diagnostics,
          };
        }
        const oeExpr = rule.oeActiveLow
          ? oeSig.includes(' ')
            ? `!(${oeSig})`
            : `!${oeSig}`
          : oeSig;
        equationLines.push(`${bo.signalName}.OE = ${oeExpr};`);
      }
    }
  }

  // Assign physical pins on targetDeviceId respecting architectural constraints
  const profile = getDeviceProfile(targetDeviceId);
  const hasDff = boundaryOutputs.some((bo) => bo.isRegistered);
  const hasCustomOe = boundaryOutputs.some((bo) => bo.hasOe);
  const clockList = Array.from(clockNets.values());
  const inputList = Array.from(boundaryInputs.values());

  const boundaryPins: SynthesisBoundaryPin[] = [];
  const usedPins = new Set<number>();

  const gclkPin =
    targetDeviceId === 'ATF1504AS' ? 43 : targetDeviceId === 'ATF1508AS' ? 83 : 1;

  if (clockList.length === 1) {
    usedPins.add(gclkPin);
    boundaryPins.push({
      pin: gclkPin,
      signalName: clockList[0].signalName,
      direction: 'clock',
      externalEndpoint: clockList[0].externalEndpoint,
      activeLow: false,
    });
  }

  // Dedicated inputs first
  const dedicatedInputPins = profile.pins
    .filter((p) => {
      if (p.isPower || usedPins.has(p.pin)) return false;
      if (p.role === 'in') return true;
      if (p.role === 'clock_in') return !hasDff;
      if (p.role === 'oe_in') {
        // In GAL16V8/GAL20V8 registered mode pin 11/13 is /OE (not usable in equations)
        if ((targetDeviceId === 'GAL16V8D' || targetDeviceId === 'GAL20V8D') && hasDff) return false;
        return true;
      }
      return false;
    })
    .map((p) => p.pin);

  // Available OLMC pins
  const olmcPins = [...profile.olmcs]
    // Sort highest PT capacity first on 22V10 so complex gates never fail due to asymmetric pin choice
    .sort((a, b) => b.maxDataProductTerms - a.maxDataProductTerms)
    .map((o) => o.pin);

  // Determine how many OLMC pins are needed for outputs
  if (boundaryOutputs.length > olmcPins.length) {
    diagnostics.push({
      severity: 'error',
      stage: 'fitter',
      message: `Vybraný podgraf vyžaduje ${boundaryOutputs.length} výstupů, ale ${profile.displayName} má pouze ${olmcPins.length} makrobuňkových výstupů (OLMC).`,
    });
    return {
      success: false,
      targetDeviceId,
      cuplSource: '',
      boundaryPins: [],
      selectedComponentIds: selectedSynth.map((c) => c.id),
      diagnostics,
    };
  }

  // Allocate outputs to OLMCs (respecting GAL16V8 complex mode feedback constraints if custom OE exists)
  const outputPool =
    targetDeviceId === 'GAL16V8D' && hasCustomOe && !hasDff
      ? [...olmcPins.filter((p) => p >= 13 && p <= 18), 19, 12]
      : olmcPins;

  const assignedOutputs = new Map<string, number>();
  for (let i = 0; i < boundaryOutputs.length; i++) {
    const bo = boundaryOutputs[i];
    const pin = outputPool[i];
    usedPins.add(pin);
    assignedOutputs.set(bo.signalName, pin);
    boundaryPins.push({
      pin,
      signalName: bo.signalName,
      direction: 'output',
      externalEndpoint: bo.externalEndpoint,
      originalOutputEndpoint: bo.driverEp,
      activeLow: false,
    });
  }

  // Remaining OLMC pins usable as matrix inputs
  const spareOlmcInputs = olmcPins.filter((p) => {
    if (usedPins.has(p)) return false;
    if (targetDeviceId === 'GAL16V8D') {
      if (!hasDff && !hasCustomOe && (p === 15 || p === 16)) return false; // Simple mode blocks 15/16 feedback
      if (!hasDff && hasCustomOe && (p === 12 || p === 19)) return false; // Complex mode blocks 12/19 feedback
    }
    return true;
  });

  const inputPinPool = [...dedicatedInputPins, ...spareOlmcInputs];
  if (inputList.length > inputPinPool.length) {
    diagnostics.push({
      severity: 'error',
      stage: 'fitter',
      message: `Vybraný podgraf má ${inputList.length} vstupních signálů, ale po obsazení ${boundaryOutputs.length} výstupů zbývá na ${profile.displayName} pouze ${inputPinPool.length} dostupných vstupních pinů.`,
    });
    return {
      success: false,
      targetDeviceId,
      cuplSource: '',
      boundaryPins: [],
      selectedComponentIds: selectedSynth.map((c) => c.id),
      diagnostics,
    };
  }

  for (let i = 0; i < inputList.length; i++) {
    const inp = inputList[i];
    const pin = inputPinPool[i];
    usedPins.add(pin);
    boundaryPins.push({
      pin,
      signalName: inp.signalName,
      direction: 'input',
      externalEndpoint: inp.externalEndpoint,
      activeLow: false,
    });
  }

  // Sort boundaryPins by physical pin for clean CUPL readability
  const sortedPins = [...boundaryPins].sort((a, b) => a.pin - b.pin);
  const cuplDeviceTag =
    targetDeviceId === 'GAL16V8D'
      ? 'g16v8'
      : targetDeviceId === 'GAL20V8D'
        ? 'g20v8'
        : targetDeviceId === 'GAL22V10D'
          ? 'g22v10'
          : targetDeviceId === 'ATF1504AS'
            ? 'f1504as'
            : 'f1508as';
  const pinLines = sortedPins.map((bp) => `PIN ${bp.pin.toString().padStart(2, ' ')} = ${bp.signalName};`);

  const cuplSource = [
    `Name     Synthesized_Subgraph ;`,
    `PartNo   SYNTH-V2 ;`,
    `Date     2026-01-01 ;`,
    `Rev      01 ;`,
    `Designer GAL Studio V2 Synth ;`,
    `Device   ${cuplDeviceTag} ;`,
    ``,
    `/* Automaticky syntetizovano z vybrane casti schematu */`,
    ...pinLines,
    ``,
    ...equationLines,
    ``,
  ].join('\n');

  const compilation: CompilationOutput = compileCuplProject(cuplSource, targetDeviceId);
  diagnostics.push(...compilation.diagnostics);

  return {
    success: compilation.success,
    targetDeviceId,
    cuplSource,
    compilation,
    boundaryPins: sortedPins,
    selectedComponentIds: selectedSynth.map((c) => c.id),
    diagnostics,
  };
}
