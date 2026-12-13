import { getDeviceProfile } from '../devices/profiles';
import { computeJedecFuseChecksum, computeTransmissionChecksum } from './checksum';
import type { DeviceId, Diagnostic, JedecData } from '../types';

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
