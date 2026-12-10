import { getDeviceProfile } from '../devices/profiles';
import type { CompiledGalModel, LogicValue, ProductTerm } from '../types';

export interface TruthTableInputCol {
  key: string;
  pin: number;
  label: string;
  isFeedbackState?: boolean;
}

export interface TruthTableOutputCol {
  olmcIndex: number;
  pin: number;
  label: string;
  isRegistered: boolean;
}

export interface TruthTableRow {
  inputs: LogicValue[];
  outputs: LogicValue[];
}

export interface TruthTableData {
  deviceId: string;
  inputs: TruthTableInputCol[];
  outputs: TruthTableOutputCol[];
  rows: TruthTableRow[];
  truncated: boolean;
  totalInputs: number;
}

function evalRowValue(
  row: boolean[],
  columnSources: CompiledGalModel['columnSources'],
  pinValues: Map<number, LogicValue>,
  fbValues: Map<number, LogicValue>
): LogicValue {
  let anyUnknown = false;
  for (const col of columnSources) {
    const trueConn = row[col.colPair * 2];
    const compConn = row[col.colPair * 2 + 1];
    if (!trueConn && !compConn) continue;
    if (trueConn && compConn) return '0';

    let colVal: LogicValue = '0';
    if (col.kind === 'olmc_fb' && col.olmcIndex !== undefined && fbValues.has(col.olmcIndex)) {
      colVal = fbValues.get(col.olmcIndex) ?? '0';
    } else {
      colVal = pinValues.get(col.pin) ?? '0';
    }

    if (colVal === 'X' || colVal === 'Z') {
      anyUnknown = true;
    } else {
      const match = trueConn ? colVal === '1' : colVal === '0';
      if (!match) return '0';
    }
  }
  return anyUnknown ? 'X' : '1';
}

function evalSopValue(
  rows: boolean[][],
  rowActive: boolean[],
  columnSources: CompiledGalModel['columnSources'],
  pinValues: Map<number, LogicValue>,
  fbValues: Map<number, LogicValue>
): LogicValue {
  let anyUnknown = false;
  for (let i = 0; i < rows.length; i++) {
    if (!rowActive[i]) continue;
    const v = evalRowValue(rows[i], columnSources, pinValues, fbValues);
    if (v === '1') return '1';
    if (v === 'X') anyUnknown = true;
  }
  return anyUnknown ? 'X' : '0';
}

function evalCpldSopValue(
  terms: ProductTerm[],
  pinValues: Map<number, LogicValue>,
  mcValues: Map<number, LogicValue>
): LogicValue {
  let anyUnknown = false;
  for (const term of terms) {
    let termUnknown = false;
    let termFalse = false;
    for (const [k, needHigh] of Object.entries(term.literals)) {
      let val: LogicValue = '0';
      if (k.startsWith('pin:')) {
        val = pinValues.get(parseInt(k.slice(4), 10)) ?? '0';
      } else if (k.startsWith('mc:')) {
        val = mcValues.get(parseInt(k.slice(3), 10)) ?? '0';
      }
      if (val === 'X' || val === 'Z') {
        termUnknown = true;
      } else {
        const match = needHigh ? val === '1' : val === '0';
        if (!match) {
          termFalse = true;
          break;
        }
      }
    }
    if (termFalse) continue;
    if (!termUnknown) return '1';
    anyUnknown = true;
  }
  return anyUnknown ? 'X' : '0';
}

function generateCpldTruthTable(
  model: CompiledGalModel,
  maxInputs: number
): TruthTableData {
  const profile = getDeviceProfile(model.deviceId);
  const activeOlmcs = model.olmcs.filter(
    (o) => o.mode !== 'unused' && o.mode !== 'input'
  );
  const mcByIndex = new Map(model.olmcs.map((o) => [o.olmcIndex, o]));
  const inputCols: TruthTableInputCol[] = [];
  const seenKeys = new Set<string>();

  const scanTerms = (terms?: ProductTerm[]) => {
    if (!terms) return;
    for (const t of terms) {
      for (const k of Object.keys(t.literals)) {
        if (k.startsWith('pin:')) {
          const pin = parseInt(k.slice(4), 10);
          const key = `pin_${pin}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            const spec = profile.pins.find((p) => p.pin === pin);
            inputCols.push({
              key,
              pin,
              label: model.pinNames[pin] ?? spec?.name ?? `P${pin}`,
            });
          }
        } else if (k.startsWith('mc:')) {
          const mcIdx = parseInt(k.slice(3), 10);
          const mc = mcByIndex.get(mcIdx);
          if (mc && mc.mode === 'registered') {
            const key = `fb_${mcIdx}`;
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              const baseName =
                mc.signalName ?? (mc.pin > 0 ? model.pinNames[mc.pin] : undefined) ?? `MC${mcIdx + 1}`;
              inputCols.push({
                key,
                pin: mc.pin > 0 ? mc.pin : 1000 + mcIdx,
                label: `${baseName}(Q)`,
                isFeedbackState: true,
              });
            }
          }
        }
      }
    }
  };

  for (const o of activeOlmcs) {
    scanTerms(o.cpldTerms?.dataTerms);
    scanTerms(o.cpldTerms?.oeTerms);
    scanTerms(o.cpldTerms?.arTerms);
    scanTerms(o.cpldTerms?.apTerms);
    scanTerms(o.cpldTerms?.ceTerms);
  }

  inputCols.sort((a, b) => {
    if (Boolean(a.isFeedbackState) !== Boolean(b.isFeedbackState)) {
      return a.isFeedbackState ? 1 : -1;
    }
    return a.pin - b.pin;
  });

  const totalInputs = inputCols.length;
  const truncated = totalInputs > maxInputs;
  const effectiveInputs = truncated ? inputCols.slice(0, maxInputs) : inputCols;

  const outputCols: TruthTableOutputCol[] = activeOlmcs.map((o) => ({
    olmcIndex: o.olmcIndex,
    pin: o.pin,
    label: o.signalName ?? (o.pin > 0 ? model.pinNames[o.pin] : undefined) ?? `MC${o.olmcIndex + 1}`,
    isRegistered: o.mode === 'registered',
  }));

  const rowCount = 1 << effectiveInputs.length;
  const rows: TruthTableRow[] = [];

  for (let mask = 0; mask < rowCount; mask++) {
    const pinValues = new Map<number, LogicValue>();
    const mcValues = new Map<number, LogicValue>();
    const inputBits: LogicValue[] = [];

    for (const p of profile.pins) {
      if (!p.isPower) pinValues.set(p.pin, '0');
    }

    for (let i = 0; i < effectiveInputs.length; i++) {
      const bitPos = effectiveInputs.length - 1 - i;
      const bit: LogicValue = ((mask >> bitPos) & 1) === 1 ? '1' : '0';
      inputBits.push(bit);
      const col = effectiveInputs[i];
      if (col.isFeedbackState && col.key.startsWith('fb_')) {
        const idx = parseInt(col.key.slice(3), 10);
        mcValues.set(idx, bit);
      } else {
        pinValues.set(col.pin, bit);
      }
    }

    // Settle combinational MCs (including buried NODEs)
    const combMcs = activeOlmcs.filter((o) => o.mode !== 'registered');
    for (let iter = 0; iter <= combMcs.length; iter++) {
      let changed = false;
      for (const o of combMcs) {
        const dSop = evalCpldSopValue(o.cpldTerms?.dataTerms ?? [], pinValues, mcValues);
        const val: LogicValue =
          dSop === 'X' ? 'X' : o.invertOutput ? (dSop === '1' ? '0' : '1') : dSop;
        if (mcValues.get(o.olmcIndex) !== val) {
          mcValues.set(o.olmcIndex, val);
          if (o.pin > 0) pinValues.set(o.pin, val);
          changed = true;
        }
      }
      if (!changed) break;
    }

    const outBits: LogicValue[] = activeOlmcs.map((o) => {
      if (!o.isBuriedNode && o.pin > 0 && o.oeMode === 'product_term') {
        const oeVal = evalCpldSopValue(o.cpldTerms?.oeTerms ?? [], pinValues, mcValues);
        if (oeVal === '0') return 'Z';
        if (oeVal === 'X') return 'X';
      }
      if (o.mode === 'registered') {
        const arVal = o.cpldTerms?.arTerms ? evalCpldSopValue(o.cpldTerms.arTerms, pinValues, mcValues) : '0';
        const apVal = o.cpldTerms?.apTerms ? evalCpldSopValue(o.cpldTerms.apTerms, pinValues, mcValues) : '0';
        if (arVal === '1') return o.invertOutput ? '1' : '0';
        if (apVal === '1') return o.invertOutput ? '0' : '1';
        const ceVal = o.cpldTerms?.ceTerms ? evalCpldSopValue(o.cpldTerms.ceTerms, pinValues, mcValues) : '1';
        const curQ = mcValues.get(o.olmcIndex) ?? (o.invertOutput ? '1' : '0');
        if (ceVal === '0') return curQ;
        const dSop = evalCpldSopValue(o.cpldTerms?.dataTerms ?? [], pinValues, mcValues);
        if (o.registerType === 'T') {
          if (dSop === 'X' || curQ === 'X') return 'X';
          return dSop === '1' ? (curQ === '1' ? '0' : '1') : curQ;
        }
        if (dSop === 'X') return 'X';
        return o.invertOutput ? (dSop === '1' ? '0' : '1') : dSop;
      }
      const dSop = evalCpldSopValue(o.cpldTerms?.dataTerms ?? [], pinValues, mcValues);
      if (dSop === 'X') return 'X';
      return o.invertOutput ? (dSop === '1' ? '0' : '1') : dSop;
    });

    rows.push({ inputs: inputBits, outputs: outBits });
  }

  return {
    deviceId: model.deviceId,
    inputs: effectiveInputs,
    outputs: outputCols,
    rows,
    truncated,
    totalInputs,
  };
}

/**
 * Generates a combinational / next-state truth table from a compiled GAL/CPLD model
 * (works equally for compiled CUPL designs and imported JEDEC files).
 */
export function generateTruthTable(
  model: CompiledGalModel,
  maxInputs = 8
): TruthTableData {
  if (model.isCpld) {
    return generateCpldTruthTable(model, maxInputs);
  }
  const profile = getDeviceProfile(model.deviceId);
  const activeOlmcs = model.olmcs.filter(
    (o) => o.mode !== 'unused' && o.mode !== 'input'
  );

  // Collect all column pairs referenced by active rows
  const usedColPairs = new Set<number>();
  const scanRows = (rows: boolean[][], active: boolean[]) => {
    for (let r = 0; r < rows.length; r++) {
      if (!active[r]) continue;
      for (let cp = 0; cp < model.columnSources.length; cp++) {
        if (rows[r][cp * 2] || rows[r][cp * 2 + 1]) {
          usedColPairs.add(cp);
        }
      }
    }
  };
  scanRows(model.arRows, model.arRowActive);
  scanRows(model.spRows, model.spRowActive);
  for (const o of activeOlmcs) {
    scanRows(o.dataRows, o.dataRowActive);
    scanRows(o.oeRows, o.oeRowActive);
  }

  const inputCols: TruthTableInputCol[] = [];
  const seenKeys = new Set<string>();

  for (const cp of usedColPairs) {
    const src = model.columnSources[cp];
    if (!src) continue;
    if (src.kind === 'olmc_fb' && src.olmcIndex !== undefined) {
      const olmc = model.olmcs[src.olmcIndex];
      if (olmc && olmc.mode === 'registered') {
        const key = `fb_${olmc.olmcIndex}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          const baseName = model.pinNames[src.pin] ?? `P${src.pin}`;
          inputCols.push({
            key,
            pin: src.pin,
            label: `${baseName}(Q)`,
            isFeedbackState: true,
          });
        }
        continue;
      }
      // If combinational feedback comes from an active output OLMC, it is derived iteratively, not an external input
      if (olmc && olmc.mode !== 'input' && olmc.mode !== 'unused') {
        continue;
      }
    }

    const key = `pin_${src.pin}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      const spec = profile.pins.find((p) => p.pin === src.pin);
      const rawName = model.pinNames[src.pin] ?? spec?.name ?? `P${src.pin}`;
      inputCols.push({
        key,
        pin: src.pin,
        label: rawName,
      });
    }
  }

  // Include global /OE pin if any registered OLMC relies on it
  const hasGlobalOe = activeOlmcs.some((o) => o.oeMode === 'global_pin11');
  if (hasGlobalOe) {
    const oePin = model.deviceId === 'GAL20V8D' ? 13 : 11;
    const key = `pin_${oePin}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      const rawName = model.pinNames[oePin] ?? '/OE';
      inputCols.push({ key, pin: oePin, label: rawName });
    }
  }

  inputCols.sort((a, b) => {
    if (Boolean(a.isFeedbackState) !== Boolean(b.isFeedbackState)) {
      return a.isFeedbackState ? 1 : -1;
    }
    return a.pin - b.pin;
  });

  const totalInputs = inputCols.length;
  const truncated = totalInputs > maxInputs;
  const effectiveInputs = truncated ? inputCols.slice(0, maxInputs) : inputCols;

  const outputCols: TruthTableOutputCol[] = activeOlmcs.map((o) => ({
    olmcIndex: o.olmcIndex,
    pin: o.pin,
    label: model.pinNames[o.pin] ?? `P${o.pin}`,
    isRegistered: o.mode === 'registered',
  }));

  const rowCount = 1 << effectiveInputs.length;
  const rows: TruthTableRow[] = [];

  for (let mask = 0; mask < rowCount; mask++) {
    const pinValues = new Map<number, LogicValue>();
    const fbValues = new Map<number, LogicValue>();
    const inputBits: LogicValue[] = [];

    // Default all non-selected pins to '0'
    for (const p of profile.pins) {
      if (!p.isPower) pinValues.set(p.pin, '0');
    }

    for (let i = 0; i < effectiveInputs.length; i++) {
      const bitPos = effectiveInputs.length - 1 - i;
      const bit: LogicValue = ((mask >> bitPos) & 1) === 1 ? '1' : '0';
      inputBits.push(bit);
      const col = effectiveInputs[i];
      if (col.isFeedbackState) {
        const olmc = model.olmcs.find((o) => o.pin === col.pin);
        if (olmc) fbValues.set(olmc.olmcIndex, bit);
      } else {
        pinValues.set(col.pin, bit);
      }
    }

    // Fixed-point settle for combinational feedback loops within the chip
    const combOlmcs = activeOlmcs.filter((o) => o.mode !== 'registered');
    for (let iter = 0; iter <= combOlmcs.length; iter++) {
      let changed = false;
      for (const o of combOlmcs) {
        const dSop = evalSopValue(
          o.dataRows,
          o.dataRowActive,
          model.columnSources,
          pinValues,
          fbValues
        );
        const pinVal: LogicValue =
          dSop === 'X' ? 'X' : o.invertOutput ? (dSop === '1' ? '0' : '1') : dSop;
        if (pinValues.get(o.pin) !== pinVal) {
          pinValues.set(o.pin, pinVal);
          fbValues.set(o.olmcIndex, pinVal);
          changed = true;
        }
      }
      if (!changed) break;
    }

    const arVal =
      model.arRows.length > 0
        ? evalSopValue(model.arRows, model.arRowActive, model.columnSources, pinValues, fbValues)
        : '0';
    const spVal =
      model.spRows.length > 0
        ? evalSopValue(model.spRows, model.spRowActive, model.columnSources, pinValues, fbValues)
        : '0';

    const outBits: LogicValue[] = activeOlmcs.map((o) => {
      let oeVal: LogicValue = '1';
      if (o.oeMode === 'always_off') {
        oeVal = '0';
      } else if (o.oeMode === 'global_pin11') {
        const oePin = model.deviceId === 'GAL20V8D' ? 13 : 11;
        const pOe = pinValues.get(oePin) ?? '0';
        oeVal = pOe === '0' ? '1' : '0';
      } else if (o.oeMode === 'product_term') {
        oeVal = evalSopValue(
          o.oeRows,
          o.oeRowActive,
          model.columnSources,
          pinValues,
          fbValues
        );
      }

      if (oeVal === '0') return 'Z';
      if (oeVal === 'X') return 'X';

      if (o.mode === 'registered') {
        if (arVal === '1') return o.invertOutput ? '1' : '0';
        if (spVal === '1') return o.invertOutput ? '0' : '1';
      }

      const dSop = evalSopValue(
        o.dataRows,
        o.dataRowActive,
        model.columnSources,
        pinValues,
        fbValues
      );
      if (dSop === 'X') return 'X';
      return o.invertOutput ? (dSop === '1' ? '0' : '1') : dSop;
    });

    rows.push({ inputs: inputBits, outputs: outBits });
  }

  return {
    deviceId: model.deviceId,
    inputs: effectiveInputs,
    outputs: outputCols,
    rows,
    truncated,
    totalInputs,
  };
}

function sanitizeCuplIdent(raw: string, fallback: string): string {
  const clean = raw.replace(/[^A-Za-z0-9_]/g, '_');
  if (!clean || /^[0-9]/.test(clean)) return fallback;
  return clean;
}

export function formatTruthTableAsCupl(table: TruthTableData): string {
  if (table.inputs.length === 0 || table.outputs.length === 0) {
    return '/* Pravdivostní tabulka vyžaduje alespoň jeden vstup a jeden výstup. */';
  }
  const inNames = table.inputs.map((c, idx) => sanitizeCuplIdent(c.label, `IN${idx}`));
  const outNames = table.outputs.map((c, idx) => sanitizeCuplIdent(c.label, `OUT${idx}`));
  const lines: string[] = [
    `FIELD TT_IN  = [${inNames.join(', ')}];`,
    `FIELD TT_OUT = [${outNames.join(', ')}];`,
    `TABLE TT_IN => TT_OUT {`,
  ];
  for (const row of table.rows) {
    const inStr = row.inputs.map((v) => (v === '1' ? '1' : '0')).join('');
    const outStr = row.outputs.map((v) => (v === '1' ? '1' : '0')).join('');
    lines.push(`  'b'${inStr} => 'b'${outStr};`);
  }
  lines.push('}');
  return lines.join('\n');
}
