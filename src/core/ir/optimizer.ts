import type { LogicEquationIR, LogicIR, ProductTerm } from '../types';

function cubeSubsumes(general: ProductTerm, specific: ProductTerm): boolean {
  for (const [k, v] of Object.entries(general.literals)) {
    if (specific.literals[k] !== v) return false;
  }
  return true;
}

function cubesEqual(a: ProductTerm, b: ProductTerm): boolean {
  const ka = Object.keys(a.literals);
  const kb = Object.keys(b.literals);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => a.literals[k] === b.literals[k]);
}

/**
 * If two cubes differ in exactly one variable (true vs false), returns the merged cube.
 */
function combineDistanceOne(a: ProductTerm, b: ProductTerm): ProductTerm | null {
  const keysA = Object.keys(a.literals);
  const keysB = Object.keys(b.literals);
  if (keysA.length !== keysB.length) return null;
  let diffKey: string | null = null;
  for (const k of keysA) {
    if (!(k in b.literals)) return null;
    if (a.literals[k] !== b.literals[k]) {
      if (diffKey !== null) return null;
      diffKey = k;
    }
  }
  if (!diffKey) return null;
  const merged: Record<string, boolean> = {};
  for (const k of keysA) {
    if (k !== diffKey) merged[k] = a.literals[k];
  }
  return { literals: merged };
}

/**
 * Evaluates a ProductTerm against a partial or complete variable assignment.
 */
function evalCube(cube: ProductTerm, env: Record<string, boolean>): boolean {
  for (const [k, v] of Object.entries(cube.literals)) {
    if (env[k] !== v) return false;
  }
  return true;
}

/**
 * Checks if `candidate` is implied by `otherCubes` (tautology check via Shannon expansion).
 */
function isCubeCoveredBy(candidate: ProductTerm, otherCubes: ProductTerm[]): boolean {
  if (otherCubes.length === 0) return false;
  // Cofactor all otherCubes with respect to candidate's fixed literals
  const cofactors: ProductTerm[] = [];
  for (const c of otherCubes) {
    let conflict = false;
    const rem: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(c.literals)) {
      if (k in candidate.literals) {
        if (candidate.literals[k] !== v) {
          conflict = true;
          break;
        }
      } else {
        rem[k] = v;
      }
    }
    if (!conflict) {
      if (Object.keys(rem).length === 0) return true; // Tautology!
      cofactors.push({ literals: rem });
    }
  }
  return isSopTautology(cofactors);
}

function isSopTautology(cubes: ProductTerm[]): boolean {
  if (cubes.length === 0) return false;
  const varsSet = new Set<string>();
  for (const c of cubes) {
    const keys = Object.keys(c.literals);
    if (keys.length === 0) return true;
    for (const k of keys) varsSet.add(k);
  }
  const vars = Array.from(varsSet);
  if (vars.length === 0) return false;
  if (vars.length === 1) {
    const v = vars[0];
    const hasTrue = cubes.some((c) => c.literals[v] === true);
    const hasFalse = cubes.some((c) => c.literals[v] === false);
    return hasTrue && hasFalse;
  }
  // Pick most frequent variable for Shannon expansion
  let bestVar = vars[0];
  let bestCount = -1;
  for (const v of vars) {
    const cnt = cubes.reduce((acc, c) => acc + (v in c.literals ? 1 : 0), 0);
    if (cnt > bestCount) {
      bestCount = cnt;
      bestVar = v;
    }
  }
  const pos: ProductTerm[] = [];
  const neg: ProductTerm[] = [];
  for (const c of cubes) {
    if (!(bestVar in c.literals)) {
      pos.push(c);
      neg.push(c);
    } else if (c.literals[bestVar]) {
      const rem = { ...c.literals };
      delete rem[bestVar];
      pos.push({ literals: rem });
    } else {
      const rem = { ...c.literals };
      delete rem[bestVar];
      neg.push({ literals: rem });
    }
  }
  return isSopTautology(pos) && isSopTautology(neg);
}

function absorbAndDedupe(terms: ProductTerm[]): ProductTerm[] {
  const unique: ProductTerm[] = [];
  for (const t of terms) {
    if (!unique.some((u) => cubesEqual(u, t))) {
      unique.push({ literals: { ...t.literals } });
    }
  }
  // If constant 1 is present, return just constant 1
  if (unique.some((t) => Object.keys(t.literals).length === 0)) {
    return [{ literals: {} }];
  }
  // Remove subsumed cubes (if A subsumes B, drop B)
  return unique.filter(
    (t, idx) => !unique.some((other, oIdx) => oIdx !== idx && cubeSubsumes(other, t))
  );
}

/**
 * Minimizes a Sum-of-Products representation using:
 * 1. Absorption & deduplication
 * 2. Iterative distance-1 cube merging
 * 3. Single-literal elimination (X & A # !X -> A # !X)
 * 4. Redundant implicant removal via exact Shannon tautology check
 */
export function minimizeSop(inputTerms: ProductTerm[]): ProductTerm[] {
  if (inputTerms.length === 0) return [];
  let terms = absorbAndDedupe(inputTerms);
  if (terms.length <= 1) return terms;

  // Iterative combine + absorb
  let changed = true;
  let guard = 0;
  while (changed && guard < 64) {
    changed = false;
    guard++;
    const nextTerms: ProductTerm[] = [...terms];
    for (let i = 0; i < terms.length; i++) {
      for (let j = i + 1; j < terms.length; j++) {
        const merged = combineDistanceOne(terms[i], terms[j]);
        if (merged && !nextTerms.some((t) => cubesEqual(t, merged))) {
          nextTerms.push(merged);
          changed = true;
        }
      }
    }
    terms = absorbAndDedupe(nextTerms);
    if (terms.length === 1 && Object.keys(terms[0].literals).length === 0) {
      return terms;
    }
  }

  // Literal reduction (generalized absorption: A # (!A & B) -> A # B)
  for (let pass = 0; pass < 4; pass++) {
    let litChanged = false;
    for (let i = 0; i < terms.length; i++) {
      const keys = Object.keys(terms[i].literals);
      for (const k of keys) {
        const dropped: ProductTerm = { literals: { ...terms[i].literals } };
        delete dropped.literals[k];
        if (isCubeCoveredBy(dropped, terms)) {
          terms[i] = dropped;
          litChanged = true;
          break;
        }
      }
    }
    terms = absorbAndDedupe(terms);
    if (!litChanged) break;
  }

  // Redundant implicant pruning (sort largest first so smaller/more-general stay)
  terms.sort((a, b) => Object.keys(b.literals).length - Object.keys(a.literals).length);
  const kept: ProductTerm[] = [];
  for (let i = 0; i < terms.length; i++) {
    const others = [...kept, ...terms.slice(i + 1)];
    if (!isCubeCoveredBy(terms[i], others)) {
      kept.push(terms[i]);
    }
  }
  // Keep deterministic order (fewest literals first, then alphabetical)
  kept.sort((a, b) => {
    const la = Object.keys(a.literals).length;
    const lb = Object.keys(b.literals).length;
    if (la !== lb) return la - lb;
    return formatSingleTerm(a).localeCompare(formatSingleTerm(b));
  });
  return kept;
}

export function optimizeLogicIR(ir: LogicIR): LogicIR {
  const optimizedEquations: LogicEquationIR[] = ir.equations.map((eq) => ({
    ...eq,
    sopTerms: minimizeSop(eq.sopTerms),
  }));
  return {
    ...ir,
    equations: optimizedEquations,
  };
}

export function formatSingleTerm(term: ProductTerm): string {
  const entries = Object.entries(term.literals).sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return '1';
  return entries.map(([sig, pos]) => (pos ? sig : `!${sig}`)).join(' & ');
}

export function formatSopTerms(terms: ProductTerm[]): string {
  if (terms.length === 0) return '0';
  return terms.map(formatSingleTerm).join(' # ');
}

export function evalSop(terms: ProductTerm[], env: Record<string, boolean>): boolean {
  for (const term of terms) {
    if (evalCube(term, env)) return true;
  }
  return false;
}
