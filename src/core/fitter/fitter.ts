import {
  getDeviceProfile,
  getGal16v8ColumnSources,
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

export function fitLogicToDevice(ir: LogicIR, deviceId: DeviceId): FitResult {
  const profile = getDeviceProfile(deviceId);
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

  // Determine GAL16V8 global mode if applicable
  let globalMode: Gal16v8Mode | undefined;
  if (deviceId === 'GAL16V8D') {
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
      // Validate GAL16V8 Registered mode constraints
      for (const [, entry] of eqByTarget.entries()) {
        if (entry.d && entry.oe) {
          diagnostics.push({
            severity: 'error',
            stage: 'fitter',
            message: `V registrovaném režimu GAL16V8 nemůže mít registrovaný výstup '${entry.d.target}.D' vlastní rovnici .OE (používá globální pin 11 /OE).`,
            location: entry.oe.sourceLocation,
          });
        }
      }
      // Pin 1 and Pin 11 cannot be used in matrix equations in Registered mode
      const pin1Sig = pinToSig.get(1);
      if (pin1Sig && rhsSignals.has(pin1Sig.name)) {
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: `V registrovaném režimu GAL16V8 je pin 1 ('${pin1Sig.name}') vyhrazen pro globální hodinový signál CLK a nelze jej použít jako proměnnou v rovnicích.`,
        });
      }
      const pin11Sig = pinToSig.get(11);
      if (pin11Sig && rhsSignals.has(pin11Sig.name)) {
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: `V registrovaném režimu GAL16V8 je pin 11 ('${pin11Sig.name}') vyhrazen pro globální /OE a nelze jej použít jako proměnnou v rovnicích.`,
        });
      }
    } else if (hasCustomOe || feedbackPins.has(15) || feedbackPins.has(16)) {
      globalMode = 'complex';
      if (feedbackPins.has(19) || feedbackPins.has(12)) {
        const badPin = feedbackPins.has(19) ? 19 : 12;
        const badName = pinToSig.get(badPin)?.name ?? `pin ${badPin}`;
        diagnostics.push({
          severity: 'error',
          stage: 'fitter',
          message: `V komplexním režimu GAL16V8 nemá pin ${badPin} ('${badName}') zpětnou vazbu do logické matice (sloupce jsou obsazeny piny 1 a 11). Přesuňte zpětnovazební výstup na piny 13–18.`,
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
        (globalMode === 'simple' && olmcSpec.pin !== 15 && olmcSpec.pin !== 16) ||
        (globalMode === 'complex' && olmcSpec.pin !== 19 && olmcSpec.pin !== 12) ||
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

    if (deviceId === 'GAL16V8D') {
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

    if (deviceId === 'GAL16V8D' && oeProductTerms.length > 1) {
      diagnostics.push({
        severity: 'error',
        stage: 'fitter',
        message: `Rovnice '${assigned.name}.OE' vyžaduje ${oeProductTerms.length} produktových členů, ale GAL16V8 má pouze 1 produktový člen pro OE na makrobuňku.`,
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
