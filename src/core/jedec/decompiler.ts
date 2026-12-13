import { isReservedCuplSignalName } from '../cupl/keywords';
import { formatSopTerms, minimizeSop } from '../ir/optimizer';
import { getDeviceProfile } from '../devices/profiles';
import { buildCompiledModelFromJedec } from './modelBuilder';
import type { CompiledGalModel, JedecData, ProductTerm } from '../types';

function sanitizeDecompiledSignalName(
  raw: string | undefined,
  pin: number,
  usedNames: Set<string>
): string {
  const fallback = `P${pin}`;
  let candidate = (raw ?? '')
    .trim()
    .replace(/^!/, '')
    .replace(/[^A-Za-z0-9_]/g, '_');

  if (
    !candidate ||
    /^(I_O\d+|CLK_I0|_OE_I\d+|I\d+|VCC|GND|NC)$/i.test(candidate) ||
    /^[0-9]/.test(candidate) ||
    isReservedCuplSignalName(candidate)
  ) {
    candidate = pin === 1 && !usedNames.has('CLK') ? 'CLK' : fallback;
  }

  if (usedNames.has(candidate)) {
    candidate = `${fallback}`;
    let suffix = 1;
    while (usedNames.has(candidate)) {
      candidate = `${fallback}_${suffix++}`;
    }
  }
  usedNames.add(candidate);
  return candidate;
}

function decodeRowsToTerms(
  rows: boolean[][],
  rowActive: boolean[],
  columnSources: CompiledGalModel['columnSources'],
  pinToName: Map<number, string>,
  referencedPins: Set<number>,
  pinActiveLow?: Map<number, boolean>
): ProductTerm[] {
  const terms: ProductTerm[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (!rowActive[i]) continue;
    const row = rows[i];
    const literals: Record<string, boolean> = {};
    for (const col of columnSources) {
      const tConn = row[col.colPair * 2];
      const cConn = row[col.colPair * 2 + 1];
      if (!tConn && !cConn) continue;
      if (tConn && cConn) continue;
      const sigName = pinToName.get(col.pin) ?? `P${col.pin}`;
      referencedPins.add(col.pin);
      const isActLow = pinActiveLow?.get(col.pin) ?? false;
      literals[sigName] = Boolean(tConn) !== isActLow;
    }
    terms.push({ literals });
  }
  return minimizeSop(terms);
}

function formatCuplSopExpr(terms: ProductTerm[]): string {
  if (terms.length === 0) return "'b'0";
  if (terms.length === 1 && Object.keys(terms[0].literals).length === 0) return "'b'1";
  return formatSopTerms(terms);
}

/**
 * Reconstructs readable CUPL source code (header, PIN declarations, and minimized Boolean equations)
 * directly from a JEDEC fuse map.
 */
export function decompileJedecToCupl(
  jedec: JedecData,
  compiledModel?: CompiledGalModel,
  designName = 'DECOMPILED'
): string {
  const model = compiledModel ?? buildCompiledModelFromJedec(jedec);
  const profile = getDeviceProfile(jedec.deviceId);

  if (model.isCpld || jedec.deviceId === 'ATF1504AS' || jedec.deviceId === 'ATF1508AS') {
    const cuplDev = jedec.deviceId === 'ATF1504AS' ? 'f1504as' : 'f1508as';
    const gclkPin = jedec.deviceId === 'ATF1504AS' ? 43 : 83;
    const keyToSigName = new Map<string, string>();
    const activeOlmcs = model.olmcs.filter((o) => o.mode !== 'unused' && o.mode !== 'input');
    const pinDecls: string[] = [];
    const nodeDecls: string[] = [];

    for (const p of profile.pins) {
      if (p.isPower) continue;
      const nm = model.pinNames[p.pin];
      if (nm && nm !== 'NC' && nm !== p.name) {
        keyToSigName.set(`pin:${p.pin}`, nm);
        pinDecls.push(`PIN ${String(p.pin).padStart(2, ' ')} = ${nm};`);
      }
    }
    for (const o of activeOlmcs) {
      const nm = o.signalName ?? (o.pin > 0 ? model.pinNames[o.pin] : undefined) ?? `MC_${o.olmcIndex}`;
      keyToSigName.set(`mc:${o.olmcIndex}`, nm);
      if (o.isBuriedNode || o.pin === 0) {
        nodeDecls.push(`NODE ${o.invertOutput ? '!' : ''}${nm};`);
      }
    }

    const fmtCpldTerms = (terms?: ProductTerm[]): string => {
      if (!terms || terms.length === 0) return "'b'0";
      const mapped = terms.map((t) => {
        const lits: Record<string, boolean> = {};
        for (const [k, pos] of Object.entries(t.literals)) {
          const sig = keyToSigName.get(k) ?? k.replace(/^pin:/, 'P').replace(/^mc:/, 'MC');
          lits[sig] = pos;
        }
        return { literals: lits };
      });
      return formatCuplSopExpr(mapped);
    };

    const eqLines: string[] = [];
    for (const o of activeOlmcs) {
      const nm = keyToSigName.get(`mc:${o.olmcIndex}`) ?? `MC_${o.olmcIndex}`;
      const ext = o.registerType === 'T' ? '.T' : o.mode === 'registered' ? '.D' : '';
      eqLines.push(`${nm}${ext} = ${fmtCpldTerms(o.cpldTerms?.dataTerms)};`);
      if (o.cpldTerms?.oeTerms && o.cpldTerms.oeTerms.length > 0) {
        eqLines.push(`${nm}.OE = ${fmtCpldTerms(o.cpldTerms.oeTerms)};`);
      }
      if (o.cpldTerms?.ckTerms && o.cpldTerms.ckTerms.length > 0) {
        const ckExpr = fmtCpldTerms(o.cpldTerms.ckTerms);
        const defaultClkName = keyToSigName.get(`pin:${gclkPin}`);
        if (!defaultClkName || ckExpr !== defaultClkName) {
          eqLines.push(`${nm}.CK = ${ckExpr};`);
        }
      }
      if (o.cpldTerms?.ceTerms && o.cpldTerms.ceTerms.length > 0) {
        eqLines.push(`${nm}.CE = ${fmtCpldTerms(o.cpldTerms.ceTerms)};`);
      }
      if (o.cpldTerms?.arTerms && o.cpldTerms.arTerms.length > 0) {
        eqLines.push(`${nm}.AR = ${fmtCpldTerms(o.cpldTerms.arTerms)};`);
      }
      if (o.cpldTerms?.apTerms && o.cpldTerms.apTerms.length > 0) {
        eqLines.push(`${nm}.AP = ${fmtCpldTerms(o.cpldTerms.apTerms)};`);
      }
    }

    const cleanDesign = designName.replace(/[^A-Za-z0-9_]/g, '_') || 'DECOMPILED';
    return [
      `Name     ${cleanDesign};`,
      `Device   ${cuplDev};`,
      `/* Rekonstruováno z orientačního CPLD JEDEC (${profile.displayName}, Checksum: ${jedec.fuseChecksum.toString(16).toUpperCase().padStart(4, '0')}) */`,
      '',
      ...pinDecls,
      ...(nodeDecls.length > 0 ? ['', ...nodeDecls] : []),
      '',
      ...(eqLines.length > 0 ? eqLines : ['/* Žádné aktivní makrobuňky. */']),
      '',
    ].join('\n');
  }

  const cuplDev =
    jedec.deviceId === 'GAL16V8D'
      ? 'g16v8'
      : jedec.deviceId === 'GAL20V8D'
        ? 'g20v8'
        : 'g22v10';

  const usedNames = new Set<string>();
  const pinToName = new Map<number, string>();
  for (const p of profile.pins) {
    if (p.isPower) continue;
    pinToName.set(p.pin, sanitizeDecompiledSignalName(model.pinNames[p.pin], p.pin, usedNames));
  }

  const activeOlmcs = model.olmcs.filter((o) => o.mode !== 'unused' && o.mode !== 'input');
  const hasArOrSp =
    (model.arRows.length > 0 && Boolean(model.arRowActive[0])) ||
    (model.spRows.length > 0 && Boolean(model.spRowActive[0]));
  const pinActiveLow = new Map<number, boolean>();
  if (hasArOrSp) {
    for (const o of activeOlmcs) {
      if (o.mode === 'registered' && o.invertOutput) {
        pinActiveLow.set(o.pin, true);
      }
    }
  }

  const referencedPins = new Set<number>();
  const hasRegistered = activeOlmcs.some((o) => o.mode === 'registered');
  if (hasRegistered) {
    referencedPins.add(1);
    if (
      (jedec.deviceId === 'GAL16V8D' || jedec.deviceId === 'GAL20V8D') &&
      activeOlmcs.some((o) => o.oeMode === 'global_pin11')
    ) {
      referencedPins.add(jedec.deviceId === 'GAL20V8D' ? 13 : 11);
    }
  }
  for (const o of activeOlmcs) {
    referencedPins.add(o.pin);
  }

  const equationLines: string[] = [];
  const regTargets: string[] = [];

  for (const o of activeOlmcs) {
    const targetName = pinToName.get(o.pin) ?? `P${o.pin}`;
    const isReg = o.mode === 'registered';
    if (isReg) regTargets.push(targetName);

    const dataTerms = decodeRowsToTerms(
      o.dataRows,
      o.dataRowActive,
      model.columnSources,
      pinToName,
      referencedPins,
      pinActiveLow
    );
    const exprText = formatCuplSopExpr(dataTerms);
    const declActiveLow = pinActiveLow.get(o.pin) ?? false;
    const lhsPrefix = o.invertOutput && !declActiveLow ? '!' : '';
    const ext = isReg ? '.D' : '';
    equationLines.push(`${lhsPrefix}${targetName}${ext} = ${exprText};`);

    if (o.oeMode === 'product_term') {
      const oeTerms = decodeRowsToTerms(
        o.oeRows,
        o.oeRowActive,
        model.columnSources,
        pinToName,
        referencedPins,
        pinActiveLow
      );
      const oeText = formatCuplSopExpr(oeTerms);
      if (oeText !== "'b'1") {
        equationLines.push(`${targetName}.OE = ${oeText};`);
      }
    } else if (o.oeMode === 'always_off') {
      equationLines.push(`${targetName}.OE = 'b'0;`);
    }
  }

  // GAL22V10 global .AR and .SP
  const arTarget = regTargets[0] ?? (activeOlmcs[0] ? pinToName.get(activeOlmcs[0].pin) : undefined);
  if (arTarget && model.arRows.length > 0 && model.arRowActive[0]) {
    const arTerms = decodeRowsToTerms(
      model.arRows,
      model.arRowActive,
      model.columnSources,
      pinToName,
      referencedPins,
      pinActiveLow
    );
    equationLines.push(`${arTarget}.AR = ${formatCuplSopExpr(arTerms)};`);
  }
  if (arTarget && model.spRows.length > 0 && model.spRowActive[0]) {
    const spTerms = decodeRowsToTerms(
      model.spRows,
      model.spRowActive,
      model.columnSources,
      pinToName,
      referencedPins,
      pinActiveLow
    );
    equationLines.push(`${arTarget}.SP = ${formatCuplSopExpr(spTerms)};`);
  }

  const sortedPins = Array.from(referencedPins).sort((a, b) => a - b);
  const pinDecls = sortedPins.map((pin) => {
    const name = pinToName.get(pin) ?? `P${pin}`;
    const neg = pinActiveLow.get(pin) ? '!' : '';
    return `PIN ${String(pin).padStart(2, ' ')} = ${neg}${name};`;
  });

  const cleanDesign = designName.replace(/[^A-Za-z0-9_]/g, '_') || 'DECOMPILED';
  const modeComment = model.globalMode ? ` | Mode: ${model.globalMode.toUpperCase()}` : '';

  return [
    `Name     ${cleanDesign};`,
    `Device   ${cuplDev};`,
    `/* Dekompilováno z JEDEC (${profile.displayName}${modeComment}, Checksum: ${jedec.fuseChecksum.toString(16).toUpperCase().padStart(4, '0')}) */`,
    '',
    ...pinDecls,
    '',
    ...(equationLines.length > 0
      ? equationLines
      : ['/* Žádné aktivní výstupní makrobuňky v mapě pojistek. */']),
    '',
  ].join('\n');
}
