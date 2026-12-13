import { getDeviceProfile } from '../devices/profiles';
import type {
  CompiledGalModel,
  DeviceId,
  LogicValue,
  ProductTerm,
  ProjectData,
  SimulationMode,
  SimulationViolation,
  VirtualComponent,
} from '../types';

/**
 * Shared helper resolving the logical value of a CPLD macrocell (accounting for active-low inversion),
 * used consistently by channel recording, assertion evaluation, and live snapshots.
 */
export function resolveBuriedNodeLogicalValue(
  mc: CompiledGalModel['olmcs'][number],
  qArr: LogicValue[] | undefined,
  combArr: LogicValue[] | undefined
): LogicValue {
  const rawPhys =
    mc.mode === 'registered'
      ? (qArr?.[mc.olmcIndex] ?? 'X')
      : (combArr?.[mc.olmcIndex] ?? 'X');
  if (rawPhys === 'X' || rawPhys === 'Z') return 'X';
  if (mc.invertOutput) return rawPhys === '1' ? '0' : '1';
  return rawPhys;
}

export interface CpldEvalHost {
  mode: SimulationMode;
  timePs: number;
  cycleCount: number;
  defaultSpeedGrade?: ProjectData['speedGrade'];
  galRegQ: Map<string, LogicValue[]>;
  galCombVal: Map<string, LogicValue[]>;
  galMcPrevClk: Map<string, LogicValue[]>;
  galInputChangeTime: Map<string, number>;
  violations: SimulationViolation[];
  getPinReadValue: (compId: string, pinId: string) => LogicValue;
  pushGalQUpdate: (
    timePs: number,
    targetId: string,
    payload: { pin: number; value: LogicValue; oeVal: LogicValue; isBuriedNode?: boolean }
  ) => void;
  scheduleDriverUpdate: (timePs: number, driverKey: string, value: LogicValue) => void;
}

export function evalCpldTerms4State(
  terms: ProductTerm[],
  galComp: VirtualComponent,
  model: CompiledGalModel,
  host: Pick<CpldEvalHost, 'galRegQ' | 'galCombVal' | 'getPinReadValue'>,
  combOverride?: LogicValue[]
): LogicValue {
  let anyTermUnknown = false;
  const qArr = host.galRegQ.get(galComp.id);
  const combArr = combOverride ?? host.galCombVal.get(galComp.id);

  for (const term of terms) {
    let termUnknown = false;
    let termFalse = false;
    for (const [key, needHigh] of Object.entries(term.literals)) {
      let val: LogicValue = 'X';
      if (key.startsWith('pin:')) {
        val = host.getPinReadValue(galComp.id, key.slice(4));
      } else if (key.startsWith('mc:')) {
        const mcIdx = parseInt(key.slice(3), 10);
        const mcModel = model.olmcs[mcIdx];
        if (mcModel?.mode === 'registered') {
          val = qArr?.[mcIdx] ?? 'X';
        } else if (mcModel?.isBuriedNode || mcModel?.pin === 0) {
          val = combArr?.[mcIdx] ?? 'X';
        } else if (mcModel && mcModel.pin > 0) {
          val = host.getPinReadValue(galComp.id, String(mcModel.pin));
        }
      }
      if (val === 'X' || val === 'Z') {
        termUnknown = true;
      } else {
        const litOk = needHigh ? val === '1' : val === '0';
        if (!litOk) {
          termFalse = true;
          break;
        }
      }
    }
    if (termFalse) continue;
    if (!termUnknown) return '1'; // Short-circuit OR true
    anyTermUnknown = true;
  }
  return anyTermUnknown ? 'X' : '0';
}

export function evaluateCpldChip(
  comp: VirtualComponent,
  model: CompiledGalModel,
  effDeviceId: DeviceId,
  speedGrade: string | undefined,
  atTimePs: number,
  host: CpldEvalHost
): void {
  const profile = getDeviceProfile(effDeviceId, speedGrade ?? host.defaultSpeedGrade);
  const tPD = host.mode === 'timing' ? profile.timing.tPD_ps : 0;
  const tCO = host.mode === 'timing' ? profile.timing.tCO_ps : 0;
  const tOE = host.mode === 'timing' ? profile.timing.tOE_ps : 0;
  const tAR = host.mode === 'timing' ? Math.max(1, profile.timing.tAR_ps) : 0;
  const defaultClkPin = effDeviceId === 'ATF1504AS' ? '43' : '83';

  const qArr = host.galRegQ.get(comp.id) ?? [];
  const combArr = host.galCombVal.get(comp.id) ?? new Array<LogicValue>(model.olmcs.length).fill('0');
  const prevCkArr = host.galMcPrevClk.get(comp.id) ?? new Array<LogicValue>(model.olmcs.length).fill('X');
  host.galCombVal.set(comp.id, combArr);
  host.galMcPrevClk.set(comp.id, prevCkArr);

  // 1. Fixed-point settle combinational buried NODEs first so downstream outputs/FFs see updated node values
  const combNodes = model.olmcs.filter(
    (m) => (m.isBuriedNode || m.pin === 0) && (m.mode === 'combinational' || m.mode === 'tristate_comb')
  );
  for (let iter = 0; iter <= Math.min(16, combNodes.length); iter++) {
    let changed = false;
    for (const mc of combNodes) {
      const raw = evalCpldTerms4State(mc.cpldTerms?.dataTerms ?? [], comp, model, host, combArr);
      const nextVal: LogicValue =
        raw === 'X' ? 'X' : mc.invertOutput ? (raw === '1' ? '0' : '1') : raw;
      if (combArr[mc.olmcIndex] !== nextVal) {
        combArr[mc.olmcIndex] = nextVal;
        changed = true;
      }
    }
    if (!changed) break;
  }

  // 2. Evaluate all active I/O & registered macrocells
  for (const mc of model.olmcs) {
    if (mc.mode === 'unused' || mc.mode === 'input') continue;

    let oeVal: LogicValue = '0';
    if (!mc.isBuriedNode && mc.pin > 0) {
      if (mc.oeMode === 'always_on') {
        oeVal = '1';
      } else if (mc.oeMode === 'always_off') {
        oeVal = '0';
      } else {
        oeVal = evalCpldTerms4State(
          mc.cpldTerms?.oeTerms ?? [{ literals: {} }],
          comp,
          model,
          host,
          combArr
        );
      }
    }

    if (mc.mode === 'registered') {
      const arVal = mc.cpldTerms?.arTerms
        ? evalCpldTerms4State(mc.cpldTerms.arTerms, comp, model, host, combArr)
        : '0';
      const apVal = mc.cpldTerms?.apTerms
        ? evalCpldTerms4State(mc.cpldTerms.apTerms, comp, model, host, combArr)
        : '0';
      const ckVal = mc.cpldTerms?.ckTerms
        ? evalCpldTerms4State(mc.cpldTerms.ckTerms, comp, model, host, combArr)
        : host.getPinReadValue(comp.id, defaultClkPin);

      const prevCk = prevCkArr[mc.olmcIndex] ?? 'X';
      prevCkArr[mc.olmcIndex] = ckVal;
      const isRisingEdge = prevCk === '0' && ckVal === '1';
      const isAmbiguousClock =
        (prevCk === '0' && ckVal === 'X') || (prevCk === 'X' && ckVal === '1');

      // Setup timing check on data/CE input pins when rising edge occurs
      if (host.mode === 'timing' && isRisingEdge) {
        const checkTerms = [
          ...(mc.cpldTerms?.dataTerms ?? []),
          ...(mc.cpldTerms?.ceTerms ?? []),
        ];
        const checkedPins = new Set<string>();
        for (const t of checkTerms) {
          for (const key of Object.keys(t.literals)) {
            if (!key.startsWith('pin:')) continue;
            const pinNumStr = key.slice(4);
            if (checkedPins.has(pinNumStr)) continue;
            checkedPins.add(pinNumStr);
            const chgTime = host.galInputChangeTime.get(`${comp.id}:${pinNumStr}`);
            if (
              chgTime !== undefined &&
              atTimePs - chgTime < profile.timing.tSU_ps &&
              atTimePs - chgTime > 0
            ) {
              const pName = model.pinNames[Number(pinNumStr)] ?? `PIN${pinNumStr}`;
              host.violations.push({
                id: `tsu_${atTimePs}_${comp.id}_${pinNumStr}_${mc.olmcIndex}`,
                timePs: atTimePs,
                cycle: host.cycleCount,
                kind: 'timing',
                signalName: pName,
                message: `Porušení setup času (tSU) na vstupu '${pName}' pro ${mc.macrocellName ?? `MC${mc.olmcIndex + 1}`}: změna ${((atTimePs - chgTime) / 1000).toFixed(2)} ns před hranou (vyžadováno ${(profile.timing.tSU_ps / 1000).toFixed(2)} ns).`,
              });
            }
          }
        }
      }

      if (arVal === '1') {
        const resetVal: LogicValue = mc.invertOutput ? '1' : '0';
        if (qArr[mc.olmcIndex] !== resetVal) {
          host.pushGalQUpdate(atTimePs + tAR, `${comp.id}:${mc.olmcIndex}`, {
            pin: mc.pin,
            value: resetVal,
            oeVal,
            isBuriedNode: mc.isBuriedNode,
          });
        }
      } else if (apVal === '1') {
        const presetVal: LogicValue = mc.invertOutput ? '0' : '1';
        if (qArr[mc.olmcIndex] !== presetVal) {
          host.pushGalQUpdate(atTimePs + tAR, `${comp.id}:${mc.olmcIndex}`, {
            pin: mc.pin,
            value: presetVal,
            oeVal,
            isBuriedNode: mc.isBuriedNode,
          });
        }
      } else if (isRisingEdge) {
        const ceVal = mc.cpldTerms?.ceTerms
          ? evalCpldTerms4State(mc.cpldTerms.ceTerms, comp, model, host, combArr)
          : '1';
        let nextQ: LogicValue | null = null;
        if (ceVal === '1') {
          const dOrT = evalCpldTerms4State(
            mc.cpldTerms?.dataTerms ?? [],
            comp,
            model,
            host,
            combArr
          );
          if (mc.registerType === 'T') {
            const curPhys = qArr[mc.olmcIndex] ?? 'X';
            if (dOrT === 'X' || curPhys === 'X') {
              nextQ = 'X';
            } else if (dOrT === '1') {
              nextQ = curPhys === '1' ? '0' : '1';
            } else {
              nextQ = curPhys;
            }
          } else {
            if (dOrT === 'X') nextQ = 'X';
            else nextQ = mc.invertOutput ? (dOrT === '1' ? '0' : '1') : dOrT;
          }
        } else if (ceVal === 'X') {
          nextQ = 'X';
        }
        if (nextQ !== null) {
          host.pushGalQUpdate(atTimePs + tCO, `${comp.id}:${mc.olmcIndex}`, {
            pin: mc.pin,
            value: nextQ,
            oeVal,
            isBuriedNode: mc.isBuriedNode,
          });
        }
      } else if (isAmbiguousClock && host.timePs > 0) {
        host.pushGalQUpdate(atTimePs + tCO, `${comp.id}:${mc.olmcIndex}`, {
          pin: mc.pin,
          value: 'X',
          oeVal,
          isBuriedNode: mc.isBuriedNode,
        });
      }

      if (!mc.isBuriedNode && mc.pin > 0) {
        const curQ = qArr[mc.olmcIndex] ?? 'X';
        const outDriver: LogicValue = oeVal === '1' ? curQ : oeVal === '0' ? 'Z' : 'X';
        host.scheduleDriverUpdate(
          atTimePs + (oeVal !== '1' ? tOE : 0),
          `${comp.id}:${mc.pin}`,
          outDriver
        );
      }
    } else if (!mc.isBuriedNode && mc.pin > 0) {
      const dataSop = evalCpldTerms4State(
        mc.cpldTerms?.dataTerms ?? [],
        comp,
        model,
        host,
        combArr
      );
      let pinLogic: LogicValue = 'X';
      if (dataSop === '0' || dataSop === '1') {
        pinLogic = mc.invertOutput ? (dataSop === '1' ? '0' : '1') : dataSop;
      }
      combArr[mc.olmcIndex] = pinLogic;
      const outDriver: LogicValue = oeVal === '1' ? pinLogic : oeVal === '0' ? 'Z' : 'X';
      host.scheduleDriverUpdate(atTimePs + tPD, `${comp.id}:${mc.pin}`, outDriver);
    }
  }
}
