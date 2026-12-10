import { getDeviceProfile, resolveDeviceHintToId } from '../devices/profiles';
import type {
  BooleanExpr,
  CuplProgram,
  DeviceId,
  Diagnostic,
  LogicEquationIR,
  LogicIR,
} from '../types';

export interface SemanticResult {
  ir?: LogicIR;
  diagnostics: Diagnostic[];
}

function collectSignals(expr: BooleanExpr, out: Set<string>): void {
  switch (expr.type) {
    case 'const':
      return;
    case 'signal':
      out.add(expr.name);
      return;
    case 'not':
      collectSignals(expr.expr, out);
      return;
    case 'and':
    case 'or':
    case 'xor':
      collectSignals(expr.left, out);
      collectSignals(expr.right, out);
      return;
  }
}

/**
 * Normalizes a BooleanExpr where declared active-low pin signals are referenced.
 *
 * CUPL semantics:
 * In CUPL, `PIN 14 = !ROM_CS;` declares `ROM_CS` as an active-low pin name.
 * Inside equations, writing `ROM_CS = ...` defines when `ROM_CS` is ASSERTED (i.e. pin is LOW),
 * and writing `!ROM_CS` on the RHS means `ROM_CS` is NOT asserted (i.e. pin is HIGH).
 *
 * Our LogicIR operates in canonical "signal asserted = 1" or "physical pin high = 1"?
 * Standard convention: LogicIR represents **physical high = 1** at every pin,
 * OR canonical **positive-logic (active-high pin polarity) + declaredActiveLow metadata**!
 * Let's keep LogicIR in **signal assertion domain** (`signal = 1` means the named signal is TRUE/ASSERTED),
 * AND for every pin signal keep `declaredActiveLow`. Then when converting physical pin voltage to signal assertion:
 *   if declaredActiveLow === false: pin=1 -> signal=1, pin=0 -> signal=0
 *   if declaredActiveLow === true:  pin=0 -> signal=1, pin=1 -> signal=0
 * Let's double check! Suppose `PIN 11 = !RW;` and `ROM_CS = A15 & RW;`.
 * When physical pin 11 is LOW (0V), `RW` is ASSERTED (1), so `A15 & RW` is 1, and if `PIN 23 = !ROM_CS;`,
 * `ROM_CS` being 1 means physical pin 23 goes LOW (0V)!
 * And suppose `PIN 19 = !Q0;` and `Q0.D = !Q0;`:
 * In signal-assertion domain, `Q0` flips every clock. At the physical pin, `Q0` is active-low (`invertOutput = true`).
 * Wait: in feedback from OLMC into the AND array, the physical pin / Q register output feeds back into the matrix!
 * When Fitter maps signal `X` (which has `declaredActiveLow`) into the AND array:
 * - For an input pin `P` with `declaredActiveLow = true`: `X` asserted means physical pin `P` = 0 (`!P_phys`).
 * - For a registered/combinational OLMC `Q` with `invertOutput`: physical pin voltage is `!(internal_FF)` when `invertOutput=true`!
 * Handling that cleanly in Fitter (translating between signal-assertion literals and physical-column literals) guarantees 100% exact CUPL active-low semantics!
 */
export function analyzeCuplSemantics(
  program: CuplProgram,
  selectedDeviceId: DeviceId
): SemanticResult {
  const diagnostics: Diagnostic[] = [];
  const profile = getDeviceProfile(selectedDeviceId);

  // 1. Check Device header hint compatibility
  if (program.header.device) {
    const hinted = resolveDeviceHintToId(program.header.device);
    if (!hinted) {
      diagnostics.push({
        severity: 'warning',
        stage: 'semantic',
        message: `Neznámý identifikátor DEVICE '${program.header.device}'. Kompilace použije vybraný čip projektu (${profile.displayName}).`,
      });
    } else if (hinted !== selectedDeviceId) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Hlavička DEVICE '${program.header.device}' neodpovídá vybranému čipu projektu (${profile.displayName}). Změňte DEVICE nebo typ obvodu v projektu.`,
      });
    }
  }

  // 2. Validate PIN & NODE declarations
  const byPin = new Map<number, { name: string; activeLow: boolean }>();
  const bySignal = new Map<string, { pin?: number; activeLow: boolean; kind: 'pin' | 'node' }>();

  for (const decl of program.pins) {
    const pinSpec = profile.pins.find((p) => p.pin === decl.pin);
    if (!pinSpec) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Neexistující fyzický pin ${decl.pin} pro obvod ${profile.displayName} (${profile.packageType}, piny 1..${profile.pinCount}).`,
        location: decl.location,
      });
      continue;
    }
    if (pinSpec.isPower) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Pin ${decl.pin} (${pinSpec.powerRail}) je napájecí pin a nelze jej deklarovat jako logický signál '${decl.signalName}'.`,
        location: decl.location,
      });
      continue;
    }
    if (byPin.has(decl.pin)) {
      const prev = byPin.get(decl.pin)!;
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Konflikt pinu ${decl.pin}: již přiřazen signálu '${prev.name}', nelze znovu přiřadit '${decl.signalName}'.`,
        location: decl.location,
      });
      continue;
    }
    if (bySignal.has(decl.signalName)) {
      const prev = bySignal.get(decl.signalName)!;
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Duplicitní deklarace signálu '${decl.signalName}' (${prev.pin ? `již na pinu ${prev.pin}` : 'již jako NODE'}).`,
        location: decl.location,
      });
      continue;
    }
    byPin.set(decl.pin, { name: decl.signalName, activeLow: decl.activeLow });
    bySignal.set(decl.signalName, { pin: decl.pin, activeLow: decl.activeLow, kind: 'pin' });
  }

  for (const node of program.nodes) {
    if (!profile.supportsBuriedNodes) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Deklarace NODE '${node.signalName}' není podporována na ${profile.displayName}, protože všechny makrobuňky jsou pevně vázány na fyzické piny.`,
        location: node.location,
      });
      continue;
    }
    if (bySignal.has(node.signalName)) {
      const prev = bySignal.get(node.signalName)!;
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Duplicitní deklarace signálu '${node.signalName}' (${prev.pin ? `již na pinu ${prev.pin}` : 'již jako NODE'}).`,
        location: node.location,
      });
      continue;
    }
    bySignal.set(node.signalName, { activeLow: node.activeLow, kind: 'node' });
  }

  // 4. Validate FIELD declarations
  const fieldMap = new Map<string, string[]>();
  for (const field of program.fields) {
    if (fieldMap.has(field.name) || bySignal.has(field.name)) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Duplicitní identifikátor pole '${field.name}'.`,
        location: field.location,
      });
      continue;
    }
    for (const member of field.members) {
      if (!bySignal.has(member)) {
        diagnostics.push({
          severity: 'error',
          stage: 'semantic',
          message: `Pole '${field.name}' odkazuje na nedeklarovaný signál '${member}'.`,
          location: field.location,
        });
      }
    }
    fieldMap.set(field.name, field.members);
  }

  // 5. Expand TABLE mappings into combinational BooleanExpr equations
  const expandedTableEquations: Array<{
    target: string;
    expr: BooleanExpr;
    location: typeof program.tables[number]['location'];
  }> = [];

  for (const tbl of program.tables) {
    const inMembers = fieldMap.get(tbl.inputField);
    const outMembers = fieldMap.get(tbl.outputField);
    if (!inMembers) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `TABLE odkazuje na nedeklarované vstupní pole '${tbl.inputField}'.`,
        location: tbl.location,
      });
      continue;
    }
    if (!outMembers) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `TABLE odkazuje na nedeklarované výstupní pole '${tbl.outputField}'.`,
        location: tbl.location,
      });
      continue;
    }
    for (let outIdx = 0; outIdx < outMembers.length; outIdx++) {
      const outBitPos = outMembers.length - 1 - outIdx;
      const outSig = outMembers[outIdx];
      const matchingTerms: BooleanExpr[] = [];
      for (const entry of tbl.entries) {
        const outBit = (entry.outputValue >> outBitPos) & 1;
        if (outBit === 1) {
          let term: BooleanExpr | null = null;
          for (let inIdx = 0; inIdx < inMembers.length; inIdx++) {
            const inBitPos = inMembers.length - 1 - inIdx;
            const inBit = (entry.inputValue >> inBitPos) & 1;
            const sigExpr: BooleanExpr = { type: 'signal', name: inMembers[inIdx] };
            const lit: BooleanExpr = inBit === 1 ? sigExpr : { type: 'not', expr: sigExpr };
            term = term ? { type: 'and', left: term, right: lit } : lit;
          }
          if (term) matchingTerms.push(term);
        }
      }
      const combinedExpr: BooleanExpr =
        matchingTerms.length === 0
          ? { type: 'const', value: 0 }
          : matchingTerms.reduce((a, b) => ({ type: 'or', left: a, right: b }));
      expandedTableEquations.push({
        target: outSig,
        expr: combinedExpr,
        location: tbl.location,
      });
    }
  }

  // 6. Expand vector FIELD assignments and validate all equations
  const seenTargets = new Set<string>();
  const targetExtensions = new Map<string, Set<LogicEquationIR['extension']>>();
  const controlExtLocations = new Map<
    string,
    { ext: LogicEquationIR['extension']; location: typeof program.equations[number]['location'] }
  >();
  const irEquations: LogicEquationIR[] = [];

  const specializeExprForFieldBit = (
    expr: BooleanExpr,
    targetFieldName: string,
    targetWidth: number,
    bitIdx: number,
    loc: typeof program.equations[number]['location'],
    errorFlag: { hasError: boolean }
  ): BooleanExpr => {
    switch (expr.type) {
      case 'const':
        return expr;
      case 'signal': {
        if (bySignal.has(expr.name)) {
          // 1-bit scalar PIN/NODE signal broadcasts to every bit of target FIELD
          return expr;
        }
        const rhsMembers = fieldMap.get(expr.name);
        if (rhsMembers) {
          if (rhsMembers.length !== targetWidth) {
            if (bitIdx === 0) {
              diagnostics.push({
                severity: 'error',
                stage: 'semantic',
                message: `Šířka pole '${expr.name}' (${rhsMembers.length} b) neodpovídá cílovému poli '${targetFieldName}' (${targetWidth} b).`,
                location: loc,
              });
            }
            errorFlag.hasError = true;
            return { type: 'const', value: 0 };
          }
          return { type: 'signal', name: rhsMembers[bitIdx] };
        }
        if (bitIdx === 0) {
          diagnostics.push({
            severity: 'error',
            stage: 'semantic',
            message: `Nedeklarovaný signál nebo pole '${expr.name}' v rovnici pro '${targetFieldName}'.`,
            location: loc,
          });
        }
        errorFlag.hasError = true;
        return { type: 'const', value: 0 };
      }
      case 'not':
        return {
          type: 'not',
          expr: specializeExprForFieldBit(expr.expr, targetFieldName, targetWidth, bitIdx, loc, errorFlag),
        };
      case 'and':
      case 'or':
      case 'xor':
        return {
          type: expr.type,
          left: specializeExprForFieldBit(expr.left, targetFieldName, targetWidth, bitIdx, loc, errorFlag),
          right: specializeExprForFieldBit(expr.right, targetFieldName, targetWidth, bitIdx, loc, errorFlag),
        };
    }
  };

  const expandedFieldEquations: Array<{
    target: string;
    extension: LogicEquationIR['extension'];
    expr: BooleanExpr;
    location: typeof program.equations[number]['location'];
  }> = [];

  for (const eq of program.equations) {
    const ext = (eq.extension ?? 'COMB') as LogicEquationIR['extension'];
    const targetMembers = fieldMap.get(eq.target);
    if (targetMembers) {
      if (!profile.isCpld && (ext === 'AR' || ext === 'SP') && targetMembers.length > 1) {
        diagnostics.push({
          severity: 'error',
          stage: 'semantic',
          message: `Příponu .${ext} nelze na ${profile.displayName} přiřadit vícebitovému poli '${eq.target}'.`,
          location: eq.location,
        });
        continue;
      }
      if (targetMembers.length === 0) continue;
      const errFlag = { hasError: false };
      for (let bitIdx = 0; bitIdx < targetMembers.length; bitIdx++) {
        const bitExpr = specializeExprForFieldBit(
          eq.expr,
          eq.target,
          targetMembers.length,
          bitIdx,
          eq.location,
          errFlag
        );
        if (!errFlag.hasError) {
          expandedFieldEquations.push({
            target: targetMembers[bitIdx],
            extension: ext,
            expr: bitExpr,
            location: eq.location,
          });
        }
      }
      continue;
    }

    expandedFieldEquations.push({
      target: eq.target,
      extension: ext,
      expr: eq.expr,
      location: eq.location,
    });
  }

  const allEqs = [
    ...expandedFieldEquations,
    ...expandedTableEquations.map((eq) => ({
      target: eq.target,
      extension: 'COMB' as const,
      expr: eq.expr,
      location: eq.location,
    })),
  ];

  for (const eq of allEqs) {
    const sigInfo = bySignal.get(eq.target);
    if (!sigInfo) {
      const missingPinSpace = /^pin(\d+)$/i.exec(eq.target);
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: missingPinSpace
          ? `Cílový signál '${eq.target}' není deklarován. Chybí mezera za klíčovým slovem PIN? Správně: 'PIN ${missingPinSpace[1]} = nazev ;'.`
          : `Cílový signál '${eq.target}' není deklarován příkazem PIN ani NODE.`,
        location: eq.location,
      });
      continue;
    }

    if (sigInfo.kind === 'pin' && sigInfo.pin !== undefined) {
      const pinSpec = profile.pins.find((p) => p.pin === sigInfo.pin)!;
      if (pinSpec.role !== 'io') {
        diagnostics.push({
          severity: 'error',
          stage: 'semantic',
          message: `Pin ${sigInfo.pin} ('${eq.target}') je vyhrazený vstup (${pinSpec.name}) a nemůže být výstupem rovnice.`,
          location: eq.location,
        });
        continue;
      }
    } else if (sigInfo.kind === 'node' && eq.extension === 'OE') {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Vnitřní makrobuňka NODE '${eq.target}' nemá fyzický pin, proto nepodporuje třístavovou příponu .OE.`,
        location: eq.location,
      });
      continue;
    }

    if ((eq.extension === 'T' || eq.extension === 'AP' || eq.extension === 'CK' || eq.extension === 'CE') && !profile.isCpld) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Přípona .${eq.extension} není na obvodu ${profile.displayName} podporována (vyžaduje CPLD ATF1504AS nebo ATF1508AS).`,
        location: eq.location,
      });
      continue;
    }

    if (eq.extension === 'AR' && !profile.supportsAsyncReset) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Přípona .AR není na obvodu ${profile.displayName} hardwarově podporována.`,
        location: eq.location,
      });
      continue;
    }

    if (eq.extension === 'SP' && !profile.supportsSyncPreset) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: profile.isCpld
          ? `Obvod ${profile.displayName} nepodporuje .SP (Synchronous Preset). Pro asynchronní přednastavení použijte příponu .AP.`
          : `Přípona .SP není na obvodu ${profile.displayName} hardwarově podporována (podporuje ji pouze GAL22V10).`,
        location: eq.location,
      });
      continue;
    }

    const key = `${eq.target}.${eq.extension}`;
    if (seenTargets.has(key)) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Duplicitní rovnice pro '${eq.target}${eq.extension === 'COMB' ? '' : '.' + eq.extension}'.`,
        location: eq.location,
      });
      continue;
    }
    seenTargets.add(key);

    const exts = targetExtensions.get(eq.target) ?? new Set<LogicEquationIR['extension']>();
    exts.add(eq.extension);
    targetExtensions.set(eq.target, exts);

    // Prevent mixing COMB, .D, and .T on the same target
    if (
      (eq.extension === 'COMB' && (exts.has('D') || exts.has('T'))) ||
      (eq.extension === 'D' && (exts.has('COMB') || exts.has('T'))) ||
      (eq.extension === 'T' && (exts.has('COMB') || exts.has('D')))
    ) {
      diagnostics.push({
        severity: 'error',
        stage: 'semantic',
        message: `Signál '${eq.target}' nemůže kombinovat různé datové režimy (kombinační / .D / .T) na jedné makrobuňce.`,
        location: eq.location,
      });
      continue;
    }

    if (eq.extension === 'CK' || eq.extension === 'CE' || eq.extension === 'AR' || eq.extension === 'AP') {
      if (!controlExtLocations.has(eq.target)) {
        controlExtLocations.set(eq.target, { ext: eq.extension, location: eq.location });
      }
    }

    // Check RHS signals
    const rhsSigs = new Set<string>();
    collectSignals(eq.expr, rhsSigs);
    let rhsError = false;
    for (const s of rhsSigs) {
      if (!bySignal.has(s)) {
        const fMembers = fieldMap.get(s);
        diagnostics.push({
          severity: 'error',
          stage: 'semantic',
          message: fMembers
            ? `Vícebitové pole '${s}' (${fMembers.length} b) nelze použít bez porovnání ':' v jednobitové rovnici pro '${eq.target}'.`
            : `Nedeklarovaný signál '${s}' v rovnici pro '${eq.target}'.`,
          location: eq.location,
        });
        rhsError = true;
      }
    }
    if (rhsError) continue;

    irEquations.push({
      target: eq.target,
      extension: eq.extension,
      sopTerms: exprToInitialSop(eq.expr),
      declaredActiveLow: sigInfo.activeLow,
      sourceLocation: eq.location,
    });
  }

  // On CPLDs, ensure control extensions (.CK, .CE, .AR, .AP) only belong to registered (.D or .T) targets
  if (profile.isCpld) {
    for (const [target, info] of controlExtLocations.entries()) {
      const exts = targetExtensions.get(target);
      if (!exts?.has('D') && !exts?.has('T')) {
        diagnostics.push({
          severity: 'error',
          stage: 'semantic',
          message: `Přípona .${info.ext} u signálu '${target}' vyžaduje registrovanou rovnici (${target}.D nebo ${target}.T).`,
          location: info.location,
        });
      }
    }
  }

  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  if (hasErrors) {
    return { diagnostics };
  }

  const ir: LogicIR = {
    sourceLanguage: 'cupl',
    moduleName: program.header.name || 'Untitled',
    targetDeviceHint: program.header.device,
    signals: [
      ...program.pins.map((p) => ({
        name: p.signalName,
        pin: p.pin,
        declaredActiveLow: p.activeLow,
        kind: 'pin' as const,
      })),
      ...program.nodes.map((n) => ({
        name: n.signalName,
        pin: undefined,
        declaredActiveLow: n.activeLow,
        kind: 'node' as const,
      })),
    ],
    equations: irEquations,
  };

  return { ir, diagnostics };
}

/* ==================== SOP EXPANSION HELPERS ==================== */

import type { ProductTerm } from '../types';

function mergeCubes(a: ProductTerm, b: ProductTerm): ProductTerm | null {
  const merged: Record<string, boolean> = { ...a.literals };
  for (const [sig, val] of Object.entries(b.literals)) {
    if (sig in merged && merged[sig] !== val) {
      return null; // Contradiction: x & !x = 0
    }
    merged[sig] = val;
  }
  return { literals: merged };
}

export function orSop(a: ProductTerm[], b: ProductTerm[]): ProductTerm[] {
  return [...a, ...b];
}

export function andSop(a: ProductTerm[], b: ProductTerm[]): ProductTerm[] {
  const out: ProductTerm[] = [];
  for (const ta of a) {
    for (const tb of b) {
      const m = mergeCubes(ta, tb);
      if (m) out.push(m);
    }
  }
  return out;
}

export function notSop(terms: ProductTerm[]): ProductTerm[] {
  if (terms.length === 0) return [{ literals: {} }]; // !0 = 1
  if (terms.some((t) => Object.keys(t.literals).length === 0)) return []; // !1 = 0
  if (terms.length === 1) {
    return Object.entries(terms[0].literals).map(([sig, val]) => ({
      literals: { [sig]: !val },
    }));
  }

  // Pick most frequent variable for Shannon expansion
  const freq = new Map<string, number>();
  for (const t of terms) {
    for (const k of Object.keys(t.literals)) {
      freq.set(k, (freq.get(k) ?? 0) + 1);
    }
  }
  let bestVar = '';
  let bestCount = -1;
  for (const [k, cnt] of freq.entries()) {
    if (cnt > bestCount) {
      bestCount = cnt;
      bestVar = k;
    }
  }

  const posCof: ProductTerm[] = [];
  const negCof: ProductTerm[] = [];
  for (const t of terms) {
    if (!(bestVar in t.literals)) {
      posCof.push(t);
      negCof.push(t);
    } else if (t.literals[bestVar]) {
      const rem = { ...t.literals };
      delete rem[bestVar];
      posCof.push({ literals: rem });
    } else {
      const rem = { ...t.literals };
      delete rem[bestVar];
      negCof.push({ literals: rem });
    }
  }

  const notPos = notSop(posCof).map((t) => ({
    literals: { ...t.literals, [bestVar]: true },
  }));
  const notNeg = notSop(negCof).map((t) => ({
    literals: { ...t.literals, [bestVar]: false },
  }));
  return [...notPos, ...notNeg];
}

export function exprToInitialSop(expr: BooleanExpr): ProductTerm[] {
  switch (expr.type) {
    case 'const':
      return expr.value === 1 ? [{ literals: {} }] : [];
    case 'signal':
      return [{ literals: { [expr.name]: true } }];
    case 'not':
      return notSop(exprToInitialSop(expr.expr));
    case 'and':
      return andSop(exprToInitialSop(expr.left), exprToInitialSop(expr.right));
    case 'or':
      return orSop(exprToInitialSop(expr.left), exprToInitialSop(expr.right));
    case 'xor': {
      const a = exprToInitialSop(expr.left);
      const b = exprToInitialSop(expr.right);
      const na = notSop(a);
      const nb = notSop(b);
      return orSop(andSop(a, nb), andSop(na, b));
    }
  }
}
