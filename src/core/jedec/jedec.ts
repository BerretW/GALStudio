import { isReservedCuplSignalName } from '../cupl/keywords';
import { formatSopTerms, minimizeSop } from '../ir/optimizer';
import {
  getDeviceProfile,
  getGal16v8ColumnSources,
  getGal20v8ColumnSources,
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

export function buildCompiledModelFromFit(fit: FitResult): CompiledGalModel {
  const profile = getDeviceProfile(fit.deviceId);
  const pinNames: Record<number, string> = {};
  for (const p of profile.pins) {
    pinNames[p.pin] = p.name;
  }
  for (const pa of fit.pinAssignments) {
    if (pa.signalName && pa.signalName !== 'NC') {
      pinNames[pa.pin] = pa.signalName;
    }
  }

  return {
    deviceId: fit.deviceId,
    isCpld: Boolean(fit.isCpld),
    isOrientational: Boolean(fit.isCpld),
    origin: 'compiled-cupl',
    globalMode: fit.globalMode,
    pinNames,
    columnSources: [],
    olmcs: fit.olmcs.map((o) => ({
      olmcIndex: o.olmcIndex,
      pin: o.pin,
      mode: o.mode,
      invertOutput: o.polarity === 'active-low',
      oeMode: o.oeMode,
      dataRows: [],
      oeRows: [],
      dataRowActive: [],
      oeRowActive: [],
      hasFeedback: o.hasFeedback,
      signalName: o.signalName ?? undefined,
      isBuriedNode: o.isBuriedNode,
      labIndex: o.labIndex,
      macrocellName: o.macrocellName,
      registerType: o.registerType,
      cpldTerms:
        o.used && o.mode !== 'input'
          ? {
              dataTerms: o.dataProductTerms,
              oeTerms: o.oeProductTerms.length > 0 ? o.oeProductTerms : undefined,
              arTerms: o.cpldArTerms,
              apTerms: o.cpldApTerms,
              ckTerms: o.cpldCkTerms,
              ceTerms: o.cpldCeTerms,
            }
          : undefined,
    })),
    arRows: [],
    arRowActive: [],
    spRows: [],
    spRowActive: [],
  };
}

export function encodeFitResultToJedec(fit: FitResult, designName = 'GAL_DESIGN'): JedecData {
  if (!fit.success) {
    throw new Error('Cannot generate JEDEC when device fitting failed.');
  }
  const profile = getDeviceProfile(fit.deviceId);
  const fuses = new Uint8Array(profile.totalFuses);
  fuses.fill(1); // Default blown (1)

  if (fit.isCpld || fit.deviceId === 'ATF1504AS' || fit.deviceId === 'ATF1508AS') {
    const cols = profile.matrixCols;
    const mcs = fit.olmcs;
    for (const mc of mcs) {
      const rowBase = mc.olmcIndex * 5;
      if (!mc.used || mc.mode === 'input') {
        for (let r = 0; r < 5; r++) {
          fuses.set(encodeUnusedZeroRow(cols), (rowBase + r) * cols);
        }
        continue;
      }
      // Structural representation of active product terms in orientational fuse array
      for (let r = 0; r < 5; r++) {
        const row = new Uint8Array(cols);
        row.fill(1);
        const term = mc.dataProductTerms[r];
        if (term) {
          const entries = Object.entries(term.literals);
          if (entries.length === 0) {
            row.fill(1); // Always 1
          } else {
            for (const [k, isPos] of entries) {
              let idx = 0;
              if (k.startsWith('pin:')) idx = parseInt(k.slice(4), 10) % (cols / 2);
              else if (k.startsWith('mc:')) idx = parseInt(k.slice(3), 10) % (cols / 2);
              row[idx * 2 + (isPos ? 0 : 1)] = 0;
            }
          }
        } else {
          row.fill(0);
        }
        fuses.set(row, (rowBase + r) * cols);
      }
    }

    const fuseChecksum = computeJedecFuseChecksum(fuses);
    const notes = [
      `ORIENTACNI_JEDEC ${profile.displayName} (Atmel/Microchip nepublikoval binarni UIM bitstream; soubor slouzi pro dokumentaci a simulaci v GAL Studio)`,
      `Design: ${designName}`,
      `Device: ${fit.deviceId} | Package: ${profile.packageType} | Used MCs: ${fit.utilization.usedOlmcs}/${fit.utilization.totalOlmcs}`,
    ];
    for (const mc of fit.olmcs) {
      if (mc.used && mc.mode !== 'input') {
        const locLabel = mc.isBuriedNode ? 'NODE' : `PIN ${mc.pin}`;
        notes.push(
          `${mc.macrocellName ?? `MC${mc.olmcIndex + 1}`} | ${locLabel} | ${mc.equationSummary} | PT:${mc.dataProductTerms.length}`
        );
      }
    }
    const modelPayload = buildCompiledModelFromFit(fit);
    const encodedMeta = encodeURIComponent(JSON.stringify(modelPayload));
    notes.push(`@CPLD_META ${encodedMeta}`);

    const lines: string[] = notes.map((n) => `NOTE ${n}*`);
    lines.push(`QP${profile.pinCount}*`);
    lines.push(`QF${profile.totalFuses}*`);
    lines.push(`G0*`);
    lines.push(`F0*`);

    for (let addr = 0; addr < profile.totalFuses; addr += cols) {
      const len = Math.min(cols, profile.totalFuses - addr);
      let bits = '';
      let hasOne = false;
      for (let i = 0; i < len; i++) {
        const bit = fuses[addr + i];
        if (bit === 1) hasOne = true;
        bits += bit === 1 ? '1' : '0';
      }
      if (hasOne) {
        const addrStr = String(addr).padStart(5, '0');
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
      notes: notes.filter((n) => !n.startsWith('@CPLD_META ')),
      rawText,
      verificationStatus: 'experimental',
      isOrientational: true,
    };
  }

  if (fit.deviceId === 'GAL16V8D' || fit.deviceId === 'GAL20V8D') {
    const is20V8 = fit.deviceId === 'GAL20V8D';
    const mode = fit.globalMode ?? 'simple';
    const colSources = is20V8
      ? getGal20v8ColumnSources(mode)
      : getGal16v8ColumnSources(mode);
    const cols = is20V8 ? 40 : 32;
    const xorBase = is20V8 ? 2560 : 2048;
    const uesBase = is20V8 ? 2568 : 2056;
    const ac1Base = is20V8 ? 2632 : 2120;
    const ptdBase = is20V8 ? 2640 : 2128;
    const synAddr = is20V8 ? 2704 : 2192;
    const ac0Addr = is20V8 ? 2705 : 2193;

    // Clear all PTDs to 0 (disabled) initially
    for (let r = 0; r < 64; r++) {
      fuses[ptdBase + r] = 0;
    }

    // Encode each OLMC (rows 0..63)
    for (const olmc of fit.olmcs) {
      const rowBase = olmc.olmcIndex * 8;
      // Polarity XOR fuse: 1 = active-high, 0 = active-low
      fuses[xorBase + olmc.olmcIndex] = olmc.polarity === 'active-high' ? 1 : 0;

      // AC1 fuse:
      // Simple: AC1=0 (outputs), AC1=1 (inputs)
      // Complex: AC1=1 for all OLMCs
      // Registered: AC1=0 for registered OLMCs, AC1=1 for combinational OLMCs
      if (mode === 'simple') {
        fuses[ac1Base + olmc.olmcIndex] = olmc.used && olmc.mode !== 'input' ? 0 : 1;
      } else if (mode === 'complex') {
        fuses[ac1Base + olmc.olmcIndex] = 1;
      } else {
        fuses[ac1Base + olmc.olmcIndex] = olmc.mode === 'registered' ? 0 : 1;
      }

      if (!olmc.used || olmc.mode === 'input') {
        // Fill unused rows with all-0s
        for (let r = 0; r < 8; r++) {
          const row = encodeUnusedZeroRow(cols);
          fuses.set(row, (rowBase + r) * cols);
          fuses[ptdBase + rowBase + r] = 0;
        }
        continue;
      }

      let dataRowStart = 0;
      if (olmc.oeMode === 'product_term') {
        dataRowStart = 1;
        const oeTerm = olmc.oeProductTerms[0];
        if (oeTerm) {
          fuses.set(encodeProductTermRow(oeTerm, colSources, cols), rowBase * cols);
          fuses[ptdBase + rowBase] = 1;
        } else {
          fuses.set(encodeUnusedZeroRow(cols), rowBase * cols);
          fuses[ptdBase + rowBase] = 0;
        }
      }

      const maxData = 8 - dataRowStart;
      for (let i = 0; i < maxData; i++) {
        const absRow = rowBase + dataRowStart + i;
        if (i < olmc.dataProductTerms.length) {
          const encoded = encodeProductTermRow(olmc.dataProductTerms[i], colSources, cols);
          fuses.set(encoded, absRow * cols);
          fuses[ptdBase + absRow] = 1;
        } else {
          fuses.set(encodeUnusedZeroRow(cols), absRow * cols);
          fuses[ptdBase + absRow] = 0;
        }
      }
    }

    // UES signature (64 bits) - 8 ASCII chars from designName
    const sigStr = designName.slice(0, 8).padEnd(8, ' ');
    for (let c = 0; c < 8; c++) {
      const code = sigStr.charCodeAt(c);
      for (let b = 0; b < 8; b++) {
        fuses[uesBase + c * 8 + b] = (code >> b) & 1;
      }
    }

    // Global SYN & AC0
    if (mode === 'simple') {
      fuses[synAddr] = 1;
      fuses[ac0Addr] = 0;
    } else if (mode === 'complex') {
      fuses[synAddr] = 1;
      fuses[ac0Addr] = 1;
    } else {
      fuses[synAddr] = 0;
      fuses[ac0Addr] = 1;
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
    notes.push(`${fit.deviceId} Mode: ${fit.globalMode.toUpperCase()}`);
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

  // Infer deviceId from fuse count, pin count, or CPLD notes
  // GAL16V8: 2194 fuses, 20 pins
  // GAL20V8: 2706 fuses (with 64-bit UES) or 2642 fuses (without UES), 24 pins
  // GAL22V10: 5892 fuses (with 64-bit UES) or 5828 fuses (without UES, e.g. WinCUPL p22v10), 24 pins
  // ATF1504AS: 44 pins (PLCC44)
  // ATF1508AS: 84 pins (PLCC84)
  const joinedNotes = notes.join('\n').toUpperCase();
  const hasCpldMeta = notes.some((n) => n.startsWith('@CPLD_META '));
  let inferredDevice: DeviceId | null = null;
  if (totalFuses === 2194 && (pinCount === 0 || pinCount === 20)) {
    inferredDevice = 'GAL16V8D';
  } else if ((totalFuses === 2706 || totalFuses === 2642) && (pinCount === 0 || pinCount === 24)) {
    inferredDevice = 'GAL20V8D';
  } else if ((totalFuses === 5892 || totalFuses === 5828) && (pinCount === 0 || pinCount === 24)) {
    inferredDevice = 'GAL22V10D';
  } else if (
    pinCount === 44 ||
    totalFuses === 20480 ||
    joinedNotes.includes('ATF1504') ||
    joinedNotes.includes('F1504')
  ) {
    inferredDevice = 'ATF1504AS';
  } else if (
    pinCount === 84 ||
    totalFuses === 81920 ||
    joinedNotes.includes('ATF1508') ||
    joinedNotes.includes('F1508')
  ) {
    inferredDevice = 'ATF1508AS';
  } else {
    diagnostics.push({
      severity: 'error',
      stage: 'jedec',
      message: `Nepodporovaná geometrie JEDEC (QF=${totalFuses}, QP=${pinCount}). Podporováno je GAL16V8 (QF2194, QP20), GAL20V8 (QF2706/2642, QP24), GAL22V10 (QF5892/5828, QP24) a orientační JEDEC ATF1504AS/ATF1508AS.`,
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

  if ((inferredDevice === 'ATF1504AS' || inferredDevice === 'ATF1508AS') && !hasCpldMeta) {
    diagnostics.push({
      severity: 'error',
      stage: 'jedec',
      message: `Externí binární JEDEC pro ${inferredDevice} (např. z fit1504/fit1508) nelze zpětně simulovat, protože Atmel/Microchip nezveřejnil formát vnitřní UIM propojovací matice. Otevřete zdrojový kód CUPL (.pld) a přeložte jej přímo v GAL Studiu.`,
    });
    return { diagnostics };
  }

  if (inferredDevice === 'ATF1504AS' || inferredDevice === 'ATF1508AS') {
    diagnostics.push({
      severity: 'warning',
      stage: 'jedec',
      message: `Načten orientační JEDEC pro ${inferredDevice} (rekonstruovaný ze strukturních metadat GAL Studia; není určen pro přímé programování v HW programátoru).`,
    });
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
      notes: notes.filter((n) => !n.startsWith('@CPLD_META ')),
      rawText,
      verificationStatus: profile.verificationStatus,
      isOrientational: hasCpldMeta,
    },
    diagnostics,
  };
}

/**
 * Reconstructs an executable CompiledGalModel directly from a parsed JEDEC fuse map.
 * For CPLDs with GAL Studio orientational metadata, reconstructs the compiled CPLD macrocell model.
 */
export function buildCompiledModelFromJedec(
  jedec: JedecData,
  pinNamesOverride?: Record<number, string>
): CompiledGalModel {
  if (jedec.deviceId === 'ATF1504AS' || jedec.deviceId === 'ATF1508AS') {
    const metaMatch = /NOTE\s+@CPLD_META\s+([^\s*]+)\s*\*/.exec(jedec.rawText);
    if (metaMatch) {
      try {
        const parsed = JSON.parse(decodeURIComponent(metaMatch[1])) as CompiledGalModel;
        return {
          ...parsed,
          origin: 'imported-jedec',
          isCpld: true,
          isOrientational: true,
          pinNames: {
            ...parsed.pinNames,
            ...(pinNamesOverride ?? {}),
          },
        };
      } catch {
        // fallback below
      }
    }
    throw new Error(
      `Externí binární JEDEC pro ${jedec.deviceId} neobsahuje veřejně dokumentovanou fuse mapu pro rekonstrukci simulace.`
    );
  }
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
    const is20V8 = jedec.deviceId === 'GAL20V8D';
    const cols = is20V8 ? 40 : 32;
    const hasUesGap = is20V8 && jedec.totalFuses === 2642;
    const xorBase = is20V8 ? 2560 : 2048;
    const ac1Base = is20V8 ? (hasUesGap ? 2568 : 2632) : 2120;
    const ptdBase = is20V8 ? (hasUesGap ? 2576 : 2640) : 2128;
    const synAddr = is20V8 ? (hasUesGap ? 2640 : 2704) : 2192;
    const ac0Addr = is20V8 ? (hasUesGap ? 2641 : 2705) : 2193;

    const syn = jedec.fuses[synAddr];
    const ac0 = jedec.fuses[ac0Addr];
    let globalMode: Gal16v8Mode = 'simple';
    if (syn === 1 && ac0 === 0) globalMode = 'simple';
    else if (syn === 1 && ac0 === 1) globalMode = 'complex';
    else globalMode = 'registered';

    const colSources = is20V8
      ? getGal20v8ColumnSources(globalMode)
      : getGal16v8ColumnSources(globalMode);
    const simpleNoFbPins = is20V8 ? [18, 19] : [15, 16];
    const complexNoFbPins = is20V8 ? [22, 15] : [19, 12];
    const olmcs: CompiledGalModel['olmcs'] = [];

    for (const spec of profile.olmcs) {
      const rowBase = spec.index * 8;
      const xor = jedec.fuses[xorBase + spec.index];
      const ac1 = jedec.fuses[ac1Base + spec.index];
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
        const ptd = jedec.fuses[ptdBase + rowBase];
        const decoded = decodeRow(rowBase * cols, cols);
        oeRows.push(decoded.fuses);
        oeRowActive.push(ptd === 1 && decoded.active);
      }

      const dataRows: boolean[][] = [];
      const dataRowActive: boolean[] = [];
      if (mode !== 'input') {
        for (let r = dataRowOffset; r < 8; r++) {
          const absRow = rowBase + r;
          const ptd = jedec.fuses[ptdBase + absRow];
          const decoded = decodeRow(absRow * cols, cols);
          dataRows.push(decoded.fuses);
          dataRowActive.push(ptd === 1 && decoded.active);
        }
      }

      const hasFeedback =
        (globalMode === 'simple' && !simpleNoFbPins.includes(spec.pin)) ||
        (globalMode === 'complex' && !complexNoFbPins.includes(spec.pin)) ||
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
