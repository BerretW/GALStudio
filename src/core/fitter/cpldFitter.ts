import { getDeviceProfile } from '../devices/profiles';
import { formatSopTerms, minimizeSop } from '../ir/optimizer';
import { notSop } from '../cupl/semantic';
import { collectReferencedSignals, toCpldSop } from './shared';
import type {
  DeviceId,
  Diagnostic,
  FitResult,
  FittedOlmcConfig,
  LogicEquationIR,
  LogicIR,
  ProductTerm,
} from '../types';

export function fitCpldToDevice(ir: LogicIR, deviceId: DeviceId): FitResult {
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
