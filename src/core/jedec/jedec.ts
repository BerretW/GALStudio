import {
  getDeviceProfile,
  getGal16v8ColumnSources,
  getGal22v10ColumnSources,
} from '../devices/profiles';
import type {
  CompiledGalModel,
  DeviceId,
  Diagnostic,
  FitResult,
  Gal16v8Mode,
  JedecData,
  ProductTerm,
} from '../types';

/**
 * Encodes a single ProductTerm into a row of fuses (length = cols).
 * In JEDEC GAL fuse maps:
 *   0 = fuse intact (connected to AND gate input)
 *   1 = fuse blown (disconnected from AND gate input)
 * An unused / "always-1" row has ALL fuses blown (all 1s).
 * A disabled / "always-0" row has ALL fuses intact (all 0s -> A & !A = 0).
 */
function encodeProductTermRow(
  term: ProductTerm,
  colSources: Array<{ colPair: number; pin: number }>,
  cols: number
): Uint8Array {
  const row = new Uint8Array(cols);
  row.fill(1); // start with all blown (don't care)
  for (const [pinStr, needHigh] of Object.entries(term.literals)) {
    const pin = parseInt(pinStr, 10);
    const colEntry = colSources.find((c) => c.pin === pin);
    if (!colEntry) continue;
    const trueCol = colEntry.colPair * 2;
    const compCol = colEntry.colPair * 2 + 1;
    if (needHigh) {
      row[trueCol] = 0; // connect true input
    } else {
      row[compCol] = 0; // connect complement input
    }
  }
  return row;
}

function encodeUnusedZeroRow(cols: number): Uint8Array {
  // All fuses intact (0) -> A & !A = 0
  return new Uint8Array(cols);
}

export function computeJedecFuseChecksum(fuses: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < fuses.length; i += 8) {
    let byteVal = 0;
    for (let b = 0; b < 8 && i + b < fuses.length; b++) {
      if (fuses[i + b] === 1) {
        byteVal |= 1 << b;
      }
    }
    sum = (sum + byteVal) & 0xffff;
  }
  return sum;
}

export function computeTransmissionChecksum(contentBetweenStxEtx: string): number {
  let sum = 0;
  for (let i = 0; i < contentBetweenStxEtx.length; i++) {
    sum = (sum + contentBetweenStxEtx.charCodeAt(i)) & 0xffff;
  }
  return sum;
}

export function encodeFitResultToJedec(fit: FitResult, designName = 'GAL_DESIGN'): JedecData {
  if (!fit.success) {
    throw new Error('Cannot generate JEDEC when device fitting failed.');
  }
  const profile = getDeviceProfile(fit.deviceId);
  const fuses = new Uint8Array(profile.totalFuses);
  fuses.fill(1); // Default blown (1)

  if (fit.deviceId === 'GAL16V8D') {
    const mode = fit.globalMode ?? 'simple';
    const colSources = getGal16v8ColumnSources(mode);

    // Clear all PTDs to 0 (disabled) initially
    for (let r = 0; r < 64; r++) {
      fuses[2128 + r] = 0;
    }

    // Encode each OLMC (rows 0..63)
    for (const olmc of fit.olmcs) {
      const rowBase = olmc.olmcIndex * 8;
      // Polarity XOR fuse (2048..2055): 1 = active-high, 0 = active-low
      fuses[2048 + olmc.olmcIndex] = olmc.polarity === 'active-high' ? 1 : 0;

      // AC1 fuse (2120..2127):
      // Simple: AC1=0 (outputs), AC1=1 (inputs) -> wait: in Lattice 16V8 Simple mode, AC1=0 means output, AC1=1 means input!
      // Complex: AC1=1 for all OLMCs
      // Registered: AC1=0 for registered OLMCs, AC1=1 for combinational OLMCs
      if (mode === 'simple') {
        fuses[2120 + olmc.olmcIndex] = olmc.used && olmc.mode !== 'input' ? 0 : 1;
      } else if (mode === 'complex') {
        fuses[2120 + olmc.olmcIndex] = 1;
      } else {
        fuses[2120 + olmc.olmcIndex] = olmc.mode === 'registered' ? 0 : 1;
      }

      if (!olmc.used || olmc.mode === 'input') {
        // Fill unused rows with all-0s
        for (let r = 0; r < 8; r++) {
          const row = encodeUnusedZeroRow(32);
          fuses.set(row, (rowBase + r) * 32);
          fuses[2128 + rowBase + r] = 0;
        }
        continue;
      }

      let dataRowStart = 0;
      if (olmc.oeMode === 'product_term') {
        dataRowStart = 1;
        const oeTerm = olmc.oeProductTerms[0];
        if (oeTerm) {
          fuses.set(encodeProductTermRow(oeTerm, colSources, 32), rowBase * 32);
          fuses[2128 + rowBase] = 1;
        } else {
          fuses.set(encodeUnusedZeroRow(32), rowBase * 32);
          fuses[2128 + rowBase] = 0;
        }
      }

      const maxData = 8 - dataRowStart;
      for (let i = 0; i < maxData; i++) {
        const absRow = rowBase + dataRowStart + i;
        if (i < olmc.dataProductTerms.length) {
          const encoded = encodeProductTermRow(olmc.dataProductTerms[i], colSources, 32);
          fuses.set(encoded, absRow * 32);
          fuses[2128 + absRow] = 1;
        } else {
          fuses.set(encodeUnusedZeroRow(32), absRow * 32);
          fuses[2128 + absRow] = 0;
        }
      }
    }

    // UES signature (2056..2119) - 8 ASCII chars from designName
    const sigStr = designName.slice(0, 8).padEnd(8, ' ');
    for (let c = 0; c < 8; c++) {
      const code = sigStr.charCodeAt(c);
      for (let b = 0; b < 8; b++) {
        fuses[2056 + c * 8 + b] = (code >> b) & 1;
      }
    }

    // Global SYN (2192) & AC0 (2193)
    if (mode === 'simple') {
      fuses[2192] = 1;
      fuses[2193] = 0;
    } else if (mode === 'complex') {
      fuses[2192] = 1;
      fuses[2193] = 1;
    } else {
      fuses[2192] = 0;
      fuses[2193] = 1;
    }
  } else {
    // GAL22V10D (5892 fuses)
    const colSources = getGal22v10ColumnSources();

    // Row 0 = AR
    if (fit.arProductTerms.length > 0) {
      fuses.set(encodeProductTermRow(fit.arProductTerms[0], colSources, 44), 0);
    } else {
      fuses.set(encodeUnusedZeroRow(44), 0);
    }

    // Row 131 = SP
    if (fit.spProductTerms.length > 0) {
      fuses.set(encodeProductTermRow(fit.spProductTerms[0], colSources, 44), 131 * 44);
    } else {
      fuses.set(encodeUnusedZeroRow(44), 131 * 44);
    }

    // OLMCs 0..9
    for (const olmc of fit.olmcs) {
      const olmcSpec = profile.olmcs[olmc.olmcIndex];
      const baseRow = olmcSpec.andRowStart;

      // Config fuses at 5808 + olmcIndex * 2: S0 (polarity: 0=active-low, 1=active-high), S1 (0=registered, 1=combinational)
      fuses[5808 + olmc.olmcIndex * 2] = olmc.polarity === 'active-high' ? 1 : 0;
      fuses[5808 + olmc.olmcIndex * 2 + 1] = olmc.mode === 'registered' ? 0 : 1;

      if (!olmc.used || olmc.mode === 'input') {
        for (let r = 0; r < olmcSpec.andRowCount; r++) {
          fuses.set(encodeUnusedZeroRow(44), (baseRow + r) * 44);
        }
        continue;
      }

      // Row baseRow+0 = OE PT
      if (olmc.oeProductTerms.length > 0) {
        fuses.set(encodeProductTermRow(olmc.oeProductTerms[0], colSources, 44), baseRow * 44);
      } else {
        fuses.set(encodeUnusedZeroRow(44), baseRow * 44);
      }

      // Data PTs
      for (let i = 0; i < olmcSpec.maxDataProductTerms; i++) {
        const absRow = baseRow + 1 + i;
        if (i < olmc.dataProductTerms.length) {
          fuses.set(encodeProductTermRow(olmc.dataProductTerms[i], colSources, 44), absRow * 44);
        } else {
          fuses.set(encodeUnusedZeroRow(44), absRow * 44);
        }
      }
    }

    // UES signature (5828..5891)
    const sigStr = designName.slice(0, 8).padEnd(8, ' ');
    for (let c = 0; c < 8; c++) {
      const code = sigStr.charCodeAt(c);
      for (let b = 0; b < 8; b++) {
        fuses[5828 + c * 8 + b] = (code >> b) & 1;
      }
    }
  }

  const fuseChecksum = computeJedecFuseChecksum(fuses);
  const notes = [
    `GAL Studio ${profile.displayName} JEDEC (${profile.verificationStatus})`,
    `Design: ${designName}`,
  ];
  if (fit.globalMode) {
    notes.push(`GAL16V8 Mode: ${fit.globalMode.toUpperCase()}`);
  }

  // Format JEDEC ASCII
  const lines: string[] = [];
  lines.push(`NOTE ${notes[0]}*`);
  lines.push(`NOTE ${notes[1]}*`);
  if (fit.globalMode) lines.push(`NOTE ${notes[2]}*`);
  lines.push(`QP${profile.pinCount}*`);
  lines.push(`QF${profile.totalFuses}*`);
  lines.push(`G0*`);
  lines.push(`F0*`);

  const rowWidth = profile.matrixCols;
  for (let addr = 0; addr < profile.totalFuses; addr += rowWidth) {
    const len = Math.min(rowWidth, profile.totalFuses - addr);
    let bits = '';
    let hasOne = false;
    for (let i = 0; i < len; i++) {
      const bit = fuses[addr + i];
      if (bit === 1) hasOne = true;
      bits += bit === 1 ? '1' : '0';
    }
    if (hasOne) {
      const addrStr = String(addr).padStart(4, '0');
      lines.push(`L${addrStr} ${bits}*`);
    }
  }

  const checksumHex = fuseChecksum.toString(16).toUpperCase().padStart(4, '0');
  lines.push(`C${checksumHex}*`);

  const body = lines.join('\n') + '\n';
  const txChecksum = computeTransmissionChecksum('\x02' + body + '\x03');
  const rawText = `\x02${body}\x03${txChecksum.toString(16).toUpperCase().padStart(4, '0')}\n`;

  return {
    deviceId: fit.deviceId,
    totalFuses: profile.totalFuses,
    pinCount: profile.pinCount,
    defaultFuseState: 0,
    fuses,
    fuseChecksum,
    transmissionChecksum: txChecksum,
    notes,
    rawText,
    verificationStatus: profile.verificationStatus,
  };
}

export interface JedecParseResult {
  jedec?: JedecData;
  diagnostics: Diagnostic[];
}

export function parseJedecText(rawText: string, expectedDeviceId?: DeviceId): JedecParseResult {
  const diagnostics: Diagnostic[] = [];

  // Strip STX / ETX if present and verify transmission checksum if present
  let body = rawText;
  let txChecksum = 0;
  const stxIdx = rawText.indexOf('\x02');
  const etxIdx = rawText.indexOf('\x03');
  if (stxIdx !== -1 && etxIdx !== -1 && etxIdx > stxIdx) {
    body = rawText.slice(stxIdx + 1, etxIdx);
    const stxToEtx = rawText.slice(stxIdx, etxIdx + 1);
    const txHex = rawText.slice(etxIdx + 1).trim().slice(0, 4);
    const actualTx = computeTransmissionChecksum(stxToEtx);
    txChecksum = actualTx;
    if (/^[0-9A-Fa-f]{4}$/.test(txHex)) {
      const expectedTx = parseInt(txHex, 16);
      const matchesAfterCrlf =
        !stxToEtx.includes('\r') &&
        expectedTx === computeTransmissionChecksum(stxToEtx.replace(/\n/g, '\r\n'));
      if (expectedTx !== actualTx && !matchesAfterCrlf) {
        diagnostics.push({
          severity: 'warning',
          stage: 'jedec',
          message: `Přenosový kontrolní součet ETX nesouhlasí (očekáváno ${expectedTx.toString(16).toUpperCase().padStart(4, '0')}, vypočteno ${actualTx.toString(16).toUpperCase().padStart(4, '0')}).`,
        });
      }
    }
  }

  // Split JEDEC records by '*'
  const records = body
    .split('*')
    .map((r) => r.trim())
    .filter((r) => r.length > 0);

  let pinCount = 0;
  let totalFuses = 0;
  let defaultFuseState: 0 | 1 = 0;
  let fileChecksum: number | null = null;
  const notes: string[] = [];
  const fuseWrites: Array<{ addr: number; bits: string }> = [];

  for (let rIdx = 0; rIdx < records.length; rIdx++) {
    const rec = records[rIdx];
    const upperRec = rec.toUpperCase();
    // WinCUPL JEDEC files place a free-form header preamble before the first '*' (e.g. "CUPL(WM) ...\nDevice p22v10 ...")
    if (
      rIdx === 0 &&
      !/^(NOTE\b|N\s|QP\d|QF\d|F[01]$|G[01]$|L\d|C[0-9A-F]{4}$|V\b)/i.test(rec)
    ) {
      for (const line of rec.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed) notes.push(trimmed);
      }
      continue;
    }

    const code = rec[0].toUpperCase();
    const rest = rec.slice(1).trim();

    if (upperRec.startsWith('NOTE')) {
      notes.push(rec.slice(4).trim());
      continue;
    }
    if (code === 'N') {
      notes.push(rest);
      continue;
    }
    if (upperRec.startsWith('QP')) {
      pinCount = parseInt(rec.slice(2).trim(), 10);
      continue;
    }
    if (upperRec.startsWith('QF')) {
      totalFuses = parseInt(rec.slice(2).trim(), 10);
      continue;
    }
    if (code === 'F') {
      const v = parseInt(rest, 10);
      defaultFuseState = v === 1 ? 1 : 0;
      continue;
    }
    if (code === 'G') {
      // Security fuse (0 or 1)
      continue;
    }
    if (code === 'L') {
      const match = /^(\d+)\s+([01\s]+)$/.exec(rest);
      if (!match) {
        diagnostics.push({
          severity: 'error',
          stage: 'jedec',
          message: `Neplatný záznam pojistek 'L${rest.slice(0, 24)}'.`,
        });
        continue;
      }
      const addr = parseInt(match[1], 10);
      const bits = match[2].replace(/\s+/g, '');
      fuseWrites.push({ addr, bits });
      continue;
    }
    if (code === 'C') {
      fileChecksum = parseInt(rest, 16);
      continue;
    }
    if (code === 'V') {
      diagnostics.push({
        severity: 'warning',
        stage: 'jedec',
        message: `Záznam testovacího vektoru JEDEC ('V...') byl přeskočen — použijte záložku Test Sequences.`,
      });
      continue;
    }

    diagnostics.push({
      severity: 'warning',
      stage: 'jedec',
      message: `Nepodporovaný JEDEC záznam '${rec.slice(0, 32)}'.`,
    });
  }

  // Infer deviceId from fuse count & pin count
  // GAL16V8: 2194 fuses, 20 pins
  // GAL22V10: 5892 fuses (with 64-bit UES) or 5828 fuses (without UES, e.g. WinCUPL p22v10), 24 pins
  let inferredDevice: DeviceId | null = null;
  if (totalFuses === 2194) {
    if (pinCount === 24) {
      inferredDevice = 'GAL20V8D';
    } else {
      inferredDevice = 'GAL16V8D';
    }
  } else if ((totalFuses === 5892 || totalFuses === 5828) && (pinCount === 0 || pinCount === 24)) {
    inferredDevice = 'GAL22V10D';
  } else {
    diagnostics.push({
      severity: 'error',
      stage: 'jedec',
      message: `Nepodporovaná geometrie JEDEC (QF=${totalFuses}, QP=${pinCount}). Podporováno je GAL16V8 (QF2194, QP20), GAL20V8 (QF2194, QP24) a GAL22V10 (QF5892 nebo QF5828, QP24).`,
    });
    return { diagnostics };
  }

  if (expectedDeviceId && inferredDevice !== expectedDeviceId) {
    diagnostics.push({
      severity: 'error',
      stage: 'jedec',
      message: `Importovaný JEDEC je pro obvod ${inferredDevice}, ale projekt používá ${expectedDeviceId}.`,
    });
    return { diagnostics };
  }

  const profile = getDeviceProfile(inferredDevice);
  const fuses = new Uint8Array(totalFuses);
  fuses.fill(defaultFuseState);

  for (const w of fuseWrites) {
    for (let i = 0; i < w.bits.length; i++) {
      const idx = w.addr + i;
      if (idx >= totalFuses) {
        diagnostics.push({
          severity: 'error',
          stage: 'jedec',
          message: `Adresa pojistky L${w.addr} + ${i} překračuje rozsah ${totalFuses}.`,
        });
        break;
      }
      fuses[idx] = w.bits[i] === '1' ? 1 : 0;
    }
  }

  const computedChecksum = computeJedecFuseChecksum(fuses);
  if (fileChecksum !== null && fileChecksum !== computedChecksum) {
    diagnostics.push({
      severity: 'error',
      stage: 'jedec',
      message: `Kontrolní součet pojistek JEDEC (C) nesouhlasí: v souboru ${fileChecksum.toString(16).toUpperCase().padStart(4, '0')}, vypočteno ${computedChecksum.toString(16).toUpperCase().padStart(4, '0')}.`,
    });
  }

  if (diagnostics.some((d) => d.severity === 'error')) {
    return { diagnostics };
  }

  return {
    jedec: {
      deviceId: inferredDevice,
      totalFuses,
      pinCount: profile.pinCount,
      defaultFuseState,
      fuses,
      fuseChecksum: computedChecksum,
      transmissionChecksum: txChecksum,
      notes,
      rawText,
      verificationStatus: profile.verificationStatus,
    },
    diagnostics,
  };
}

/**
 * Reconstructs an executable CompiledGalModel directly from a parsed JEDEC fuse map.
 * This ensures simulation ALWAYS runs from the compiled fuse configuration (never bypassing to CUPL AST!).
 */
export function buildCompiledModelFromJedec(
  jedec: JedecData,
  pinNamesOverride?: Record<number, string>
): CompiledGalModel {
  const profile = getDeviceProfile(jedec.deviceId);
  const pinNames: Record<number, string> = {};
  for (const p of profile.pins) {
    pinNames[p.pin] = pinNamesOverride?.[p.pin] ?? p.name;
  }

  const decodeRow = (rowStartFuse: number, cols: number): { fuses: boolean[]; active: boolean } => {
    const row: boolean[] = new Array(cols);
    let anyZero = false;
    let allZero = true;
    for (let c = 0; c < cols; c++) {
      const intact = jedec.fuses[rowStartFuse + c] === 0;
      row[c] = intact;
      if (intact) anyZero = true;
      else allZero = false;
    }
    // Also check complementary pair contradiction: if both trueCol and compCol are intact (0), row is always 0
    let contradiction = false;
    for (let cp = 0; cp < cols / 2; cp++) {
      if (row[cp * 2] && row[cp * 2 + 1]) {
        contradiction = true;
        break;
      }
    }
    const active = !allZero && !contradiction && anyZero ? true : !allZero && !contradiction;
    return { fuses: row, active };
  };

  if (jedec.deviceId === 'GAL16V8D' || jedec.deviceId === 'GAL20V8D') {
    const syn = jedec.fuses[2192];
    const ac0 = jedec.fuses[2193];
    let globalMode: Gal16v8Mode = 'simple';
    if (syn === 1 && ac0 === 0) globalMode = 'simple';
    else if (syn === 1 && ac0 === 1) globalMode = 'complex';
    else globalMode = 'registered';

    const colSources = getGal16v8ColumnSources(globalMode);
    const olmcs: CompiledGalModel['olmcs'] = [];

    for (const spec of profile.olmcs) {
      const rowBase = spec.index * 8;
      const xor = jedec.fuses[2048 + spec.index];
      const ac1 = jedec.fuses[2120 + spec.index];
      const invertOutput = xor === 0;

      let mode: CompiledGalModel['olmcs'][number]['mode'] = 'combinational';
      let oeMode: CompiledGalModel['olmcs'][number]['oeMode'] = 'always_on';
      let dataRowOffset = 0;

      if (globalMode === 'simple') {
        if (ac1 === 1) {
          mode = 'input';
          oeMode = 'always_off';
        } else {
          mode = 'combinational';
          oeMode = 'always_on';
        }
      } else if (globalMode === 'complex') {
        mode = 'tristate_comb';
        oeMode = 'product_term';
        dataRowOffset = 1;
      } else {
        // Registered global mode
        if (ac1 === 0) {
          mode = 'registered';
          oeMode = 'global_pin11';
          dataRowOffset = 0;
        } else {
          mode = 'tristate_comb';
          oeMode = 'product_term';
          dataRowOffset = 1;
        }
      }

      const oeRows: boolean[][] = [];
      const oeRowActive: boolean[] = [];
      if (oeMode === 'product_term') {
        const ptd = jedec.fuses[2128 + rowBase];
        const decoded = decodeRow(rowBase * 32, 32);
        oeRows.push(decoded.fuses);
        oeRowActive.push(ptd === 1 && decoded.active);
      }

      const dataRows: boolean[][] = [];
      const dataRowActive: boolean[] = [];
      if (mode !== 'input') {
        for (let r = dataRowOffset; r < 8; r++) {
          const absRow = rowBase + r;
          const ptd = jedec.fuses[2128 + absRow];
          const decoded = decodeRow(absRow * 32, 32);
          dataRows.push(decoded.fuses);
          dataRowActive.push(ptd === 1 && decoded.active);
        }
      }

      const hasFeedback =
        (globalMode === 'simple' && spec.pin !== 15 && spec.pin !== 16) ||
        (globalMode === 'complex' && spec.pin !== 19 && spec.pin !== 12) ||
        globalMode === 'registered';

      olmcs.push({
        olmcIndex: spec.index,
        pin: spec.pin,
        mode,
        invertOutput,
        oeMode,
        dataRows,
        oeRows,
        dataRowActive,
        oeRowActive,
        hasFeedback,
      });
    }

    return {
      deviceId: jedec.deviceId,
      origin: 'imported-jedec',
      globalMode,
      pinNames,
      columnSources: colSources,
      olmcs,
      arRows: [],
      arRowActive: [],
      spRows: [],
      spRowActive: [],
    };
  }

  // GAL22V10D
  const colSources = getGal22v10ColumnSources();
  const arDecoded = decodeRow(0, 44);
  const spDecoded = decodeRow(131 * 44, 44);

  const olmcs: CompiledGalModel['olmcs'] = [];
  for (const spec of profile.olmcs) {
    const s0 = jedec.fuses[5808 + spec.index * 2];
    const s1 = jedec.fuses[5808 + spec.index * 2 + 1];
    const invertOutput = s0 === 0;
    const isRegistered = s1 === 0;

    const oeDecoded = decodeRow(spec.andRowStart * 44, 44);
    const dataRows: boolean[][] = [];
    const dataRowActive: boolean[] = [];

    for (let i = 0; i < spec.maxDataProductTerms; i++) {
      const absRow = spec.andRowStart + 1 + i;
      const decoded = decodeRow(absRow * 44, 44);
      dataRows.push(decoded.fuses);
      dataRowActive.push(decoded.active);
    }

    const anyActive = oeDecoded.active || dataRowActive.some(Boolean);

    olmcs.push({
      olmcIndex: spec.index,
      pin: spec.pin,
      mode: anyActive ? (isRegistered ? 'registered' : 'tristate_comb') : 'input',
      invertOutput,
      oeMode: anyActive ? 'product_term' : 'always_off',
      dataRows,
      oeRows: [oeDecoded.fuses],
      dataRowActive,
      oeRowActive: [oeDecoded.active],
      hasFeedback: true,
    });
  }

  return {
    deviceId: 'GAL22V10D',
    origin: 'imported-jedec',
    pinNames,
    columnSources: colSources,
    olmcs,
    arRows: [arDecoded.fuses],
    arRowActive: [arDecoded.active],
    spRows: [spDecoded.fuses],
    spRowActive: [spDecoded.active],
  };
}
