import {
  getDeviceProfile,
  getGal16v8ColumnSources,
  getGal20v8ColumnSources,
  getGal22v10ColumnSources,
} from '../devices/profiles';
import { formatSopTerms, minimizeSop } from '../ir/optimizer';
import { notSop } from '../cupl/semantic';
import type {
  DeviceId,
  Diagnostic,
  FitResult,
  FittedOlmcConfig,
  Gal16v8Mode,
  LogicEquationIR,
  LogicIR,
  ProductTerm,
} from '../types';

/**
 * Translates an SOP in signal-assertion space into physical-column coordinates
 * where every literal key is `${pinNumber}` and boolean value is physical HIGH (true) / LOW (false).
 */
function toPhysicalSop(
  terms: ProductTerm[],
  sigToPin: Map<string, { pin: number; activeLow: boolean }>
): ProductTerm[] {
  return terms.map((term) => {
    const physLiterals: Record<string, boolean> = {};
    for (const [sigName, litPos] of Object.entries(term.literals)) {
      const info = sigToPin.get(sigName);
      if (!info) continue;
      // Signal is asserted (litPos=true) when pin is LOW if activeLow, or HIGH if !activeLow
      const needsPhysicalHigh = litPos !== info.activeLow;
      physLiterals[String(info.pin)] = needsPhysicalHigh;
    }
    return { literals: physLiterals };
  });
}

function collectReferencedSignals(eqs: LogicEquationIR[]): Set<string> {
  const s = new Set<string>();
  for (const eq of eqs) {
    for (const t of eq.sopTerms) {
      for (const k of Object.keys(t.literals)) {
        s.add(k);
      }
    }
  }
  return s;
}

function toCpldSop(
  terms: ProductTerm[],
  sigToKey: Map<string, { key: string; activeLow: boolean }>
): ProductTerm[] {
  return terms.map((term) => {
    const mapped: Record<string, boolean> = {};
    for (const [sigName, litPos] of Object.entries(term.literals)) {
      const info = sigToKey.get(sigName);
      if (!info) continue;
      mapped[info.key] = litPos !== info.activeLow;
    }
    return { literals: mapped };
  });
}

function fitCpldToDevice(ir: LogicIR, deviceId: DeviceId): FitResult {
  const profile = getDeviceProfile(deviceId);
  const diagnostics: Diagnostic[] = [];
  const labCount = profile.labCount ?? (deviceId === 'ATF1504AS' ? 4 : 8);
  const mcsPerLab = profile.macrocellsPerLab ?? 16;
  const labLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const gclk1Pin = deviceId === 'ATF1504AS' ? 43 : 83;

  const pinSigMap = new Map<string, { pin: number; activeLow: boolean }>();
  const pinToSig = new Map<number, { name: string; activeLow: boolean }>();
  const nodeSigs: Array<{ name: string; activeLow: boolean }> = [];

  for (const sig of ir.signals) {
    if (sig.kind === 'pin' && sig.pin !== undefined) {
      pinSigMap.set(sig.name, { pin: sig.pin, activeLow: sig.declaredActiveLow });
      pinToSig.set(sig.pin, { name: sig.name, activeLow: sig.declaredActiveLow });
    } else if (sig.kind === 'node') {
      nodeSigs.push({ name: sig.name, activeLow: sig.declaredActiveLow });
    }
  }

  // Group equations by target
  const eqByTarget = new Map<
    string,
    {
      comb?: LogicEquationIR;
      d?: LogicEquationIR;
      t?: LogicEquationIR;
      oe?: LogicEquationIR;
      ar?: LogicEquationIR;
      ap?: LogicEquationIR;
      ck?: LogicEquationIR;
      ce?: LogicEquationIR;
    }
  >();

  for (const eq of ir.equations) {
    const entry = eqByTarget.get(eq.target) ?? {};
    if (eq.extension === 'COMB') entry.comb = eq;
    else if (eq.extension === 'D') entry.d = eq;
    else if (eq.extension === 'T') entry.t = eq;
    else if (eq.extension === 'OE') entry.oe = eq;
    else if (eq.extension === 'AR') entry.ar = eq;
    else if (eq.extension === 'AP') entry.ap = eq;
    else if (eq.extension === 'CK') entry.ck = eq;
    else if (eq.extension === 'CE') entry.ce = eq;
    eqByTarget.set(eq.target, entry);
  }

  for (const [target, entry] of eqByTarget.entries()) {
    if (entry.oe && !entry.comb && !entry.d && !entry.t) {
      diagnostics.push({
        severity: 'error',
        stage: 'fitter',
        message: `Signál '${target}' má definovanou rovnici .OE, ale chybí mu datová rovnice (${target} = ..., ${target}.D = ... nebo ${target}.T = ...).`,
        location: entry.oe.sourceLocation,
      });
    }
  }

  // Allocate macrocells:
  // 1) I/O pins with active equations occupy their fixed macrocell
  // 2) Buried NODEs prefer buried-only macrocells (isBuriedOnly: true), then any unused I/O macrocells
  const mcToTarget = new Map<
    number,
    { name: string; activeLow: boolean; isNode: boolean }
  >();
  const sigToCpldKey = new Map<string, { key: string; activeLow: boolean }>();

  for (const spec of profile.olmcs) {
    if (spec.pin <= 0) continue;
    const decl = pinToSig.get(spec.pin);
    if (!decl) continue;
    const entry = eqByTarget.get(decl.name);
    if (entry && (entry.comb || entry.d || entry.t)) {
      mcToTarget.set(spec.index, {
        name: decl.name,
        activeLow: decl.activeLow,
        isNode: false,
      });
      sigToCpldKey.set(decl.name, {
        key: `mc:${spec.index}`,
        activeLow: decl.activeLow,
      });
    } else {
      sigToCpldKey.set(decl.name, {
        key: `pin:${spec.pin}`,
        activeLow: decl.activeLow,
      });
    }
  }

  // Also register non-I/O pins (GCLK1, GCLR, OE1, OE2/GCLK2) in sigToCpldKey
  for (const [sigName, info] of pinSigMap.entries()) {
    if (!sigToCpldKey.has(sigName)) {
      sigToCpldKey.set(sigName, {
        key: `pin:${info.pin}`,
        activeLow: info.activeLow,
      });
    }
  }

  // Candidate macrocells for buried NODEs: buried-only slots first, then undeclared I/O slots
  const freeNodeSlots = [
    ...profile.olmcs.filter((s) => s.isBuriedOnly && !mcToTarget.has(s.index)),
    ...profile.olmcs.filter(
      (s) => !s.isBuriedOnly && !mcToTarget.has(s.index) && !pinToSig.has(s.pin)
    ),
  ];

  for (let i = 0; i < nodeSigs.length; i++) {
    const node = nodeSigs[i];
    const slot = freeNodeSlots[i];
    if (!slot) {
      diagnostics.push({
        severity: 'error',
        stage: 'fitter',
        message: `Nedostatek volných makrobuněk pro interní uzel NODE '${node.name}' na obvodu ${profile.displayName}.`,
      });
      continue;
    }
    mcToTarget.set(slot.index, {
      name: node.name,
      activeLow: node.activeLow,
      isNode: true,
    });
    sigToCpldKey.set(node.name, {
      key: `mc:${slot.index}`,
      activeLow: node.activeLow,
    });
  }

  const rhsSignals = collectReferencedSignals(ir.equations);
  const olmcs: FittedOlmcConfig[] = [];
  let usedOlmcs = 0;
  let usedNodes = 0;
  let usedProductTerms = 0;
  const totalProductTermsCapacity = profile.olmcs.length * 5;

  const labStats = Array.from({ length: labCount }, (_, labIdx) => ({
    labIndex: labIdx,
    labName: `LAB ${labLetters[labIdx]}`,
    usedMacrocells: 0,
    totalMacrocells: mcsPerLab,
    usedIo: 0,
    usedNodes: 0,
    usedProductTerms: 0,
    maxProductTerms: mcsPerLab * 5,
    expandersUsed: 0,
  }));

  for (const spec of profile.olmcs) {
    const labIdx = spec.labIndex ?? Math.floor(spec.index / mcsPerLab);
    const assignedMc = mcToTarget.get(spec.index);

    if (!assignedMc) {
      const pinDecl = spec.pin > 0 ? pinToSig.get(spec.pin) : undefined;
      const isInputPin = Boolean(pinDecl && rhsSignals.has(pinDecl.name));
      olmcs.push({
        olmcIndex: spec.index,
        pin: spec.pin,
        signalName: pinDecl?.name ?? null,
        used: isInputPin,
        mode: isInputPin ? 'input' : 'unused',
        polarity: pinDecl?.activeLow ? 'active-low' : 'active-high',
        declaredActiveLow: pinDecl?.activeLow ?? false,
        dataProductTerms: [],
        maxDataProductTerms: spec.maxDataProductTerms,
        oeMode: 'always_off',
        oeProductTerms: [],
        hasFeedback: isInputPin,
        equationSummary: isInputPin ? `${pinDecl?.name} (Vstup)` : 'Nevyužito',
        isBuriedNode: spec.pin === 0,
        labIndex: labIdx,
        macrocellName: spec.macrocellName,
        registerType: 'NONE',
      });
      continue;
    }

    const entry = eqByTarget.get(assignedMc.name);
    if (!entry || (!entry.comb && !entry.d && !entry.t)) {
      // Declared NODE with no equation
      olmcs.push({
        olmcIndex: spec.index,
        pin: spec.pin,
        signalName: assignedMc.name,
        used: false,
        mode: 'unused',
        polarity: assignedMc.activeLow ? 'active-low' : 'active-high',
        declaredActiveLow: assignedMc.activeLow,
        dataProductTerms: [],
        maxDataProductTerms: spec.maxDataProductTerms,
        oeMode: 'always_off',
        oeProductTerms: [],
        hasFeedback: false,
        equationSummary: `${assignedMc.name} (NODE bez rovnice)`,
        isBuriedNode: assignedMc.isNode,
        labIndex: labIdx,
        macrocellName: spec.macrocellName,
        registerType: 'NONE',
      });
      continue;
    }

    usedOlmcs++;
    if (assignedMc.isNode) usedNodes++;
    labStats[labIdx].usedMacrocells++;
    if (assignedMc.isNode) labStats[labIdx].usedNodes++;
    else labStats[labIdx].usedIo++;

    const registerType: 'NONE' | 'D' | 'T' = entry.t ? 'T' : entry.d ? 'D' : 'NONE';
    const isRegistered = registerType !== 'NONE';
    const dataEq = (entry.t ?? entry.d ?? entry.comb)!;
    const isFeedback = rhsSignals.has(assignedMc.name);

    let oeMode: FittedOlmcConfig['oeMode'] = assignedMc.isNode ? 'always_off' : 'always_on';
    let oeProductTerms: ProductTerm[] = [];
    if (!assignedMc.isNode && entry.oe) {
      oeMode = 'product_term';
      oeProductTerms = toCpldSop(entry.oe.sopTerms, sigToCpldKey);
    }

    const naturalSop = toCpldSop(dataEq.sopTerms, sigToCpldKey);
    let chosenTerms = naturalSop;
    let chosenPolarity: FittedOlmcConfig['polarity'] = assignedMc.activeLow
      ? 'active-low'
      : 'active-high';

    // For combinational macrocells exceeding 5 native PTs, check if De Morgan polarity inversion saves expanders
    if (!isRegistered && chosenTerms.length > 5) {
      const invertedSop = minimizeSop(notSop(naturalSop));
      if (invertedSop.length < chosenTerms.length && invertedSop.length <= 5) {
        chosenTerms = invertedSop;
        chosenPolarity = assignedMc.activeLow ? 'active-high' : 'active-low';
        diagnostics.push({
          severity: 'info',
          stage: 'fitter',
          message: `Makrobuňka ${spec.macrocellName ?? `MC${spec.index + 1}`} ('${assignedMc.name}') optimalizována De Morganovou inverzí (${naturalSop.length} → ${invertedSop.length} PT).`,
          location: dataEq.sourceLocation,
        });
      }
    }

    const maxCascade = spec.maxCascadeProductTerms ?? 40;
    const expandersNeeded = Math.max(0, chosenTerms.length - 5);
    if (chosenTerms.length > maxCascade) {
      diagnostics.push({
        severity: 'error',
        stage: 'fitter',
        message: `Makrobuňka ${spec.macrocellName ?? `MC${spec.index + 1}`} ('${assignedMc.name}') vyžaduje ${chosenTerms.length} PT, což překračuje maximum ${maxCascade} PT s kaskádovými expandéry.`,
        location: dataEq.sourceLocation,
      });
    } else if (expandersNeeded > 0) {
      diagnostics.push({
        severity: 'info',
        stage: 'fitter',
        message: `Makrobuňka ${spec.macrocellName ?? `MC${spec.index + 1}`} ('${assignedMc.name}') využívá ${chosenTerms.length} PT (+${expandersNeeded} kaskádových expandérů v ${labStats[labIdx].labName}).`,
        location: dataEq.sourceLocation,
      });
    }

    const cpldArTerms = entry.ar ? toCpldSop(entry.ar.sopTerms, sigToCpldKey) : undefined;
    const cpldApTerms = entry.ap ? toCpldSop(entry.ap.sopTerms, sigToCpldKey) : undefined;
    const cpldCkTerms = isRegistered
      ? entry.ck
        ? toCpldSop(entry.ck.sopTerms, sigToCpldKey)
        : [{ literals: { [`pin:${gclk1Pin}`]: true } }]
      : undefined;
    const cpldCeTerms = entry.ce ? toCpldSop(entry.ce.sopTerms, sigToCpldKey) : undefined;

    const controlPts =
      (cpldArTerms?.length ?? 0) +
      (cpldApTerms?.length ?? 0) +
      (entry.ck ? (cpldCkTerms?.length ?? 0) : 0) +
      (cpldCeTerms?.length ?? 0) +
      oeProductTerms.length;

    const totalMcPt = chosenTerms.length + controlPts;
    usedProductTerms += totalMcPt;
    labStats[labIdx].usedProductTerms += totalMcPt;
    labStats[labIdx].expandersUsed += expandersNeeded;

    const extSuffix =
      registerType === 'T' ? '.T' : registerType === 'D' ? '.D' : '';
    const eqSummary = `${assignedMc.name}${extSuffix} = ${formatSopTerms(dataEq.sopTerms)}`;

    olmcs.push({
      olmcIndex: spec.index,
      pin: assignedMc.isNode ? 0 : spec.pin,
      signalName: assignedMc.name,
      used: true,
      mode: isRegistered ? 'registered' : entry.oe ? 'tristate_comb' : 'combinational',
      polarity: chosenPolarity,
      declaredActiveLow: assignedMc.activeLow,
      dataProductTerms: chosenTerms,
      maxDataProductTerms: spec.maxDataProductTerms,
      oeMode,
      oeProductTerms,
      hasFeedback: isFeedback || assignedMc.isNode,
      equationSummary: eqSummary,
      isBuriedNode: assignedMc.isNode,
      labIndex: labIdx,
      macrocellName: spec.macrocellName,
      registerType,
      cascadeExpandersUsed: expandersNeeded,
      cpldArTerms,
      cpldApTerms,
      cpldCkTerms,
      cpldCeTerms,
      ckSummary: entry.ck ? formatSopTerms(entry.ck.sopTerms) : isRegistered ? `GCLK1 (pin ${gclk1Pin})` : undefined,
      ceSummary: entry.ce ? formatSopTerms(entry.ce.sopTerms) : undefined,
      arSummary: entry.ar ? formatSopTerms(entry.ar.sopTerms) : undefined,
      apSummary: entry.ap ? formatSopTerms(entry.ap.sopTerms) : undefined,
    });
  }

  for (const lab of labStats) {
    if (lab.usedProductTerms > lab.maxProductTerms) {
      diagnostics.push({
        severity: 'error',
        stage: 'fitter',
        message: `Blok ${lab.labName} překročil kapacitu produktových členů (${lab.usedProductTerms} / ${lab.maxProductTerms} PT). Rozložte logiku do více LAB bloků.`,
      });
    }
  }

  const pinAssignments: FitResult['pinAssignments'] = profile.pins.map((p) => {
    if (p.isPower) {
      return {
        pin: p.pin,
        signalName: p.powerRail ?? p.name,
        activeLow: false,
        direction: 'power',
      };
    }
    const decl = pinToSig.get(p.pin);
    if (p.role === 'clock_in') {
      return {
        pin: p.pin,
        signalName: decl?.name ?? p.name,
        activeLow: decl?.activeLow ?? false,
        direction: 'clock',
      };
    }
    if (p.role === 'oe_in') {
      return {
        pin: p.pin,
        signalName: decl?.name ?? p.name,
        activeLow: decl?.activeLow ?? true,
        direction: 'oe_in',
      };
    }
    if (p.olmcIndex !== undefined) {
      const fitted = olmcs.find((o) => o.olmcIndex === p.olmcIndex);
      if (fitted && fitted.used && fitted.mode !== 'input' && !fitted.isBuriedNode) {
        return {
          pin: p.pin,
          signalName: decl?.name ?? p.name,
          activeLow: decl?.activeLow ?? false,
          direction: fitted.oeMode === 'always_on' ? 'output' : 'io',
        };
      }
    }
    return {
      pin: p.pin,
      signalName: decl?.name ?? 'NC',
      activeLow: decl?.activeLow ?? false,
      direction: 'input',
    };
  });

  const usedLogicPins = pinSigMap.size;
  const totalLogicPins = profile.pins.filter((p) => !p.isPower).length;
  const hasErrors = diagnostics.some((d) => d.severity === 'error');

  return {
    success: !hasErrors,
    deviceId,
    isCpld: true,
    pinAssignments,
    olmcs,
    arProductTerms: [],
    spProductTerms: [],
    labUtilization: labStats,
    diagnostics,
    utilization: {
      usedOlmcs,
      totalOlmcs: profile.olmcs.length,
      usedProductTerms,
      totalProductTerms: totalProductTermsCapacity,
      usedPins: usedLogicPins,
      totalLogicPins,
      usedNodes,
      totalNodes: profile.olmcs.filter((o) => o.isBuriedOnly).length,
    },
  };
}

export function fitLogicToDevice(ir: LogicIR, deviceId: DeviceId): FitResult {
  const profile = getDeviceProfile(deviceId);
  if (profile.isCpld) {
    return fitCpldToDevice(ir, deviceId);
  }
  const diagnostics: Diagnostic[] = [];

  const sigToPin = new Map<string, { pin: number; activeLow: boolean }>();
  const pinToSig = new Map<number, { name: string; activeLow: boolean }>();

  for (const sig of ir.signals) {
    if (sig.pin !== undefined) {
      sigToPin.set(sig.name, { pin: sig.pin, activeLow: sig.declaredActiveLow });
      pinToSig.set(sig.pin, { name: sig.name, activeLow: sig.declaredActiveLow });
    }
  }

  // Group equations by target signal
  const eqByTarget = new Map<
    string,
    { comb?: LogicEquationIR; d?: LogicEquationIR; oe?: LogicEquationIR }
  >();
  let arEq: LogicEquationIR | undefined;
  let spEq: LogicEquationIR | undefined;

  for (const eq of ir.equations) {
    if (eq.extension === 'AR') {
      if (arEq) {
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: 'GAL22V10 podporuje pouze jednu globální rovnici .AR (Asynchronous Reset).',
          location: eq.sourceLocation,
        });
      }
      arEq = eq;
      continue;
    }
    if (eq.extension === 'SP') {
      if (spEq) {
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: 'GAL22V10 podporuje pouze jednu globální rovnici .SP (Synchronous Preset).',
          location: eq.sourceLocation,
        });
      }
      spEq = eq;
      continue;
    }

    const entry = eqByTarget.get(eq.target) ?? {};
    if (eq.extension === 'COMB') entry.comb = eq;
    else if (eq.extension === 'D') entry.d = eq;
    else if (eq.extension === 'OE') entry.oe = eq;
    eqByTarget.set(eq.target, entry);
  }

  // Check if OE-only equation exists without data equation
  for (const [target, entry] of eqByTarget.entries()) {
    if (entry.oe && !entry.comb && !entry.d) {
      diagnostics.push({
        severity: 'error',
        stage: 'fitter',
        message: `Signál '${target}' má definovanou rovnici .OE, ale chybí mu datová rovnice (${target} = ... nebo ${target}.D = ...).`,
        location: entry.oe.sourceLocation,
      });
    }
  }

  const rhsSignals = collectReferencedSignals(ir.equations);

  // Determine GAL16V8 / GAL20V8 global mode if applicable
  const isV8Device = deviceId === 'GAL16V8D' || deviceId === 'GAL20V8D';
  const v8Label = deviceId === 'GAL20V8D' ? 'GAL20V8' : 'GAL16V8';
  const v8GlobalOePin = deviceId === 'GAL20V8D' ? 13 : 11;
  const v8SimpleNoFbPins = deviceId === 'GAL20V8D' ? [18, 19] : [15, 16];
  const v8ComplexNoFbPins = deviceId === 'GAL20V8D' ? [22, 15] : [19, 12];

  let globalMode: Gal16v8Mode | undefined;
  if (isV8Device) {
    const hasRegistered = Array.from(eqByTarget.values()).some((e) => Boolean(e.d));
    const hasCustomOe = Array.from(eqByTarget.values()).some((e) => Boolean(e.oe));

    // Check which I/O pins are fed back on RHS
    const feedbackPins = new Set<number>();
    for (const sigName of rhsSignals) {
      const info = sigToPin.get(sigName);
      if (info) {
        const pSpec = profile.pins.find((p) => p.pin === info.pin);
        if (pSpec?.role === 'io') feedbackPins.add(info.pin);
      }
    }

    if (hasRegistered) {
      globalMode = 'registered';
      // Validate GAL16V8/20V8 Registered mode constraints
      for (const [, entry] of eqByTarget.entries()) {
        if (entry.d && entry.oe) {
          diagnostics.push({
            severity: 'error',
            stage: 'fitter',
            message: `V registrovaném režimu ${v8Label} nemůže mít registrovaný výstup '${entry.d.target}.D' vlastní rovnici .OE (používá globální pin ${v8GlobalOePin} /OE).`,
            location: entry.oe.sourceLocation,
          });
        }
      }
      // Pin 1 and Pin 11/13 cannot be used in matrix equations in Registered mode
      const pin1Sig = pinToSig.get(1);
      if (pin1Sig && rhsSignals.has(pin1Sig.name)) {
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: `V registrovaném režimu ${v8Label} je pin 1 ('${pin1Sig.name}') vyhrazen pro globální hodinový signál CLK a nelze jej použít jako proměnnou v rovnicích.`,
        });
      }
      const oePinSig = pinToSig.get(v8GlobalOePin);
      if (oePinSig && rhsSignals.has(oePinSig.name)) {
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: `V registrovaném režimu ${v8Label} je pin ${v8GlobalOePin} ('${oePinSig.name}') vyhrazen pro globální /OE a nelze jej použít jako proměnnou v rovnicích.`,
        });
      }
    } else if (hasCustomOe || feedbackPins.has(v8SimpleNoFbPins[0]) || feedbackPins.has(v8SimpleNoFbPins[1])) {
      globalMode = 'complex';
      if (feedbackPins.has(v8ComplexNoFbPins[0]) || feedbackPins.has(v8ComplexNoFbPins[1])) {
        const badPin = feedbackPins.has(v8ComplexNoFbPins[0]) ? v8ComplexNoFbPins[0] : v8ComplexNoFbPins[1];
        const badName = pinToSig.get(badPin)?.name ?? `pin ${badPin}`;
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: `V komplexním režimu ${v8Label} nemá pin ${badPin} ('${badName}') zpětnou vazbu do logické matice (sloupce jsou obsazeny piny 1 a ${v8GlobalOePin}). Přesuňte zpětnovazební výstup na vnitřní I/O piny.`,
        });
      }
    } else {
      globalMode = 'simple';
    }
  }

  // Validate column availability for every RHS signal
  const colSources =
    deviceId === 'GAL16V8D'
      ? getGal16v8ColumnSources(globalMode ?? 'simple')
      : deviceId === 'GAL20V8D'
        ? getGal20v8ColumnSources(globalMode ?? 'simple')
        : getGal22v10ColumnSources();
  const availablePinsInMatrix = new Set(colSources.map((c) => c.pin));

  for (const sigName of rhsSignals) {
    const info = sigToPin.get(sigName);
    if (!info) continue;
    if (!availablePinsInMatrix.has(info.pin)) {
      // Already diagnosed for 16V8 special cases, add fallback if missed
      if (
        !diagnostics.some((d) =>
          d.message.includes(`pin ${info.pin}`) || d.message.includes(`'${sigName}'`)
        )
      ) {
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: `Signál '${sigName}' na pinu ${info.pin} není v aktuálním režimu ${profile.displayName} dostupný v matici AND.`,
        });
      }
    }
  }

  // Fit each OLMC
  const olmcs: FittedOlmcConfig[] = [];
  let usedOlmcs = 0;
  let usedProductTerms = 0;
  let totalProductTermsCapacity = 0;

  for (const olmcSpec of profile.olmcs) {
    const assigned = pinToSig.get(olmcSpec.pin);
    const eqEntry = assigned ? eqByTarget.get(assigned.name) : undefined;

    if (!assigned || (!eqEntry?.comb && !eqEntry?.d)) {
      // Unused or input-only pin on an I/O pin
      const isMatrixInput = assigned ? rhsSignals.has(assigned.name) : false;
      const canFeedback =
        deviceId === 'GAL22V10D' ||
        (globalMode === 'simple' && !v8SimpleNoFbPins.includes(olmcSpec.pin)) ||
        (globalMode === 'complex' && !v8ComplexNoFbPins.includes(olmcSpec.pin)) ||
        globalMode === 'registered';

      if (isMatrixInput && !canFeedback) {
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: `Pin ${olmcSpec.pin} ('${assigned?.name}') nelze v režimu '${globalMode}' použít jako vstup zpětné vazby.`,
        });
      }

      totalProductTermsCapacity += olmcSpec.maxDataProductTerms;
      olmcs.push({
        olmcIndex: olmcSpec.index,
        pin: olmcSpec.pin,
        signalName: assigned?.name ?? null,
        used: Boolean(isMatrixInput),
        mode: isMatrixInput ? 'input' : 'unused',
        polarity: assigned?.activeLow ? 'active-low' : 'active-high',
        declaredActiveLow: assigned?.activeLow ?? false,
        dataProductTerms: [],
        maxDataProductTerms: olmcSpec.maxDataProductTerms,
        oeMode: 'always_off',
        oeProductTerms: [],
        hasFeedback: isMatrixInput,
        equationSummary: isMatrixInput ? `${assigned?.name} (Input)` : 'Unused',
      });
      continue;
    }

    usedOlmcs++;
    const isRegistered = Boolean(eqEntry.d);
    const dataEq = (isRegistered ? eqEntry.d : eqEntry.comb)!;
    const isFeedback = rhsSignals.has(assigned.name);

    // Determine max data product terms for this OLMC in the chosen mode
    let maxDataPT = olmcSpec.maxDataProductTerms;
    let oeMode: FittedOlmcConfig['oeMode'] = 'always_on';
    let oeProductTerms: ProductTerm[] = [];

    if (isV8Device) {
      if (globalMode === 'simple') {
        maxDataPT = 8;
        oeMode = 'always_on';
      } else if (globalMode === 'complex') {
        maxDataPT = 7; // Row 0 is OE PT
        oeMode = 'product_term';
        oeProductTerms = eqEntry.oe
          ? toPhysicalSop(eqEntry.oe.sopTerms, sigToPin)
          : [{ literals: {} }]; // Always enabled (all fuses blown = row evaluates to 1)
      } else if (globalMode === 'registered') {
        if (isRegistered) {
          maxDataPT = 8;
          oeMode = 'global_pin11';
        } else {
          maxDataPT = 7; // Comb OLMC inside Registered mode uses row 0 for OE
          oeMode = 'product_term';
          oeProductTerms = eqEntry.oe
            ? toPhysicalSop(eqEntry.oe.sopTerms, sigToPin)
            : [{ literals: {} }];
        }
      }
    } else {
      // GAL22V10D: always has 1 dedicated OE PT per OLMC
      maxDataPT = olmcSpec.maxDataProductTerms;
      oeMode = 'product_term';
      oeProductTerms = eqEntry.oe
        ? toPhysicalSop(eqEntry.oe.sopTerms, sigToPin)
        : [{ literals: {} }];
      if (oeProductTerms.length > 1) {
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: `Rovnice '${assigned.name}.OE' vyžaduje ${oeProductTerms.length} produktových členů, ale GAL22V10 má pouze 1 produktový člen pro OE na makrobuňku.`,
          location: eqEntry.oe?.sourceLocation,
        });
      }
    }

    totalProductTermsCapacity += maxDataPT;

    if (isV8Device && oeProductTerms.length > 1) {
      diagnostics.push({
        severity: 'error',
        stage: 'fitter',
        message: `Rovnice '${assigned.name}.OE' vyžaduje ${oeProductTerms.length} produktových členů, ale ${v8Label} má pouze 1 produktový člen pro OE na makrobuňku.`,
        location: eqEntry.oe?.sourceLocation,
      });
    }

    // Try natural polarity first: if declaredActiveLow=true -> active-low output (XOR/S0=0)
    // If exceeds maxDataPT and no AR/SP conflict on registered, try De Morgan complement!
    const naturalSop = toPhysicalSop(dataEq.sopTerms, sigToPin);
    let chosenTerms = naturalSop;
    let chosenPolarity: FittedOlmcConfig['polarity'] = assigned.activeLow
      ? 'active-low'
      : 'active-high';

    if (chosenTerms.length > maxDataPT) {
      const canInvert = !(isRegistered && (arEq || spEq));
      if (canInvert) {
        const invertedSop = minimizeSop(notSop(naturalSop));
        if (invertedSop.length <= maxDataPT) {
          chosenTerms = invertedSop;
          chosenPolarity = assigned.activeLow ? 'active-high' : 'active-low';
          diagnostics.push({
            severity: 'info',
            stage: 'fitter',
            message: `Signál '${assigned.name}' (pin ${olmcSpec.pin}) optimalizován De Morganovou inverzí polarity (${naturalSop.length} → ${invertedSop.length} PT, limit ${maxDataPT}).`,
            location: dataEq.sourceLocation,
          });
        }
      }
    }

    if (chosenTerms.length > maxDataPT) {
      diagnostics.push({
        severity: 'error',
        stage: 'fitter',
        message: `Makrobuňka OLMC${olmcSpec.index} (pin ${olmcSpec.pin}, signál '${assigned.name}') vyžaduje ${chosenTerms.length} produktových členů, ale dostupná kapacita v režimu '${globalMode ?? 'GAL22V10'}' je pouze ${maxDataPT} PT.`,
        location: dataEq.sourceLocation,
      });
    }

    usedProductTerms += chosenTerms.length;

    const eqSummary = `${assigned.name}${isRegistered ? '.D' : ''} = ${formatSopTerms(dataEq.sopTerms)}`;

    olmcs.push({
      olmcIndex: olmcSpec.index,
      pin: olmcSpec.pin,
      signalName: assigned.name,
      used: true,
      mode: isRegistered ? 'registered' : eqEntry.oe ? 'tristate_comb' : 'combinational',
      polarity: chosenPolarity,
      declaredActiveLow: assigned.activeLow,
      dataProductTerms: chosenTerms,
      maxDataProductTerms: maxDataPT,
      oeMode,
      oeProductTerms,
      hasFeedback: isFeedback,
      equationSummary: eqSummary,
    });
  }

  // Fit AR and SP for GAL22V10
  let arProductTerms: ProductTerm[] = [];
  let spProductTerms: ProductTerm[] = [];
  if (arEq) {
    arProductTerms = toPhysicalSop(arEq.sopTerms, sigToPin);
    if (arProductTerms.length > 1) {
      diagnostics.push({
        severity: 'error',
        stage: 'fitter',
        message: `Globální rovnice .AR vyžaduje ${arProductTerms.length} produktových členů, ale GAL22V10 má pouze 1 produktový člen pro AR.`,
        location: arEq.sourceLocation,
      });
    }
  }
  if (spEq) {
    spProductTerms = toPhysicalSop(spEq.sopTerms, sigToPin);
    if (spProductTerms.length > 1) {
      diagnostics.push({
        severity: 'error',
        stage: 'fitter',
        message: `Globální rovnice .SP vyžaduje ${spProductTerms.length} produktových členů, ale GAL22V10 má pouze 1 produktový člen pro SP.`,
        location: spEq.sourceLocation,
      });
    }
  }

  const pinAssignments: FitResult['pinAssignments'] = profile.pins.map((p) => {
    if (p.isPower) {
      return {
        pin: p.pin,
        signalName: p.powerRail ?? p.name,
        activeLow: false,
        direction: 'power',
      };
    }
    const decl = pinToSig.get(p.pin);
    if (p.role === 'clock_in' && globalMode === 'registered') {
      return {
        pin: p.pin,
        signalName: decl?.name ?? 'CLK',
        activeLow: decl?.activeLow ?? false,
        direction: 'clock',
      };
    }
    if (p.role === 'oe_in' && globalMode === 'registered') {
      return {
        pin: p.pin,
        signalName: decl?.name ?? 'OE',
        activeLow: decl?.activeLow ?? true,
        direction: 'oe_in',
      };
    }
    if (p.olmcIndex !== undefined) {
      const fitted = olmcs.find((o) => o.olmcIndex === p.olmcIndex);
      if (fitted && fitted.used && fitted.mode !== 'input') {
        return {
          pin: p.pin,
          signalName: decl?.name ?? p.name,
          activeLow: decl?.activeLow ?? false,
          direction: fitted.oeMode === 'always_on' ? 'output' : 'io',
        };
      }
    }
    return {
      pin: p.pin,
      signalName: decl?.name ?? (decl ? decl.name : 'NC'),
      activeLow: decl?.activeLow ?? false,
      direction: 'input',
    };
  });

  const usedLogicPins = ir.signals.length;
  const totalLogicPins = profile.pins.filter((p) => !p.isPower).length;

  const hasErrors = diagnostics.some((d) => d.severity === 'error');

  return {
    success: !hasErrors,
    deviceId,
    globalMode,
    pinAssignments,
    olmcs,
    arProductTerms,
    spProductTerms,
    diagnostics,
    utilization: {
      usedOlmcs,
      totalOlmcs: profile.olmcs.length,
      usedProductTerms,
      totalProductTerms: totalProductTermsCapacity,
      usedPins: usedLogicPins,
      totalLogicPins,
    },
  };
}
