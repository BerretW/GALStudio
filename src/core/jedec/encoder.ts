import {
  getDeviceProfile,
  getGal16v8ColumnSources,
  getGal20v8ColumnSources,
  getGal22v10ColumnSources,
} from '../devices/profiles';
import { computeJedecFuseChecksum, computeTransmissionChecksum } from './checksum';
import { buildCompiledModelFromFit } from './modelBuilder';
import type { FitResult, JedecData, ProductTerm } from '../types';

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
