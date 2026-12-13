import type { LogicEquationIR, ProductTerm } from '../types';

/**
 * Translates an SOP in signal-assertion space into physical-column coordinates
 * where every literal key is `${pinNumber}` and boolean value is physical HIGH (true) / LOW (false).
 */
export function toPhysicalSop(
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

export function collectReferencedSignals(eqs: LogicEquationIR[]): Set<string> {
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

export function toCpldSop(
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
