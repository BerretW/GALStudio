import {
  getDeviceProfile,
  getGal16v8ColumnSources,
  getGal20v8ColumnSources,
  getGal22v10ColumnSources,
} from '../devices/profiles';
import type { CompiledGalModel, FitResult, Gal16v8Mode, JedecData } from '../types';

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
