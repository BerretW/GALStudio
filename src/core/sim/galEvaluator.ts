import { getDeviceProfile } from '../devices/profiles';
import type {
  CompiledGalModel,
  DeviceId,
  LogicValue,
  ProjectData,
  SimulationMode,
  SimulationViolation,
  VirtualComponent,
} from '../types';

export interface GalEvalHost {
  mode: SimulationMode;
  timePs: number;
  cycleCount: number;
  defaultSpeedGrade?: ProjectData['speedGrade'];
  galRegQ: Map<string, LogicValue[]>;
  galPrevClk: Map<string, LogicValue>;
  galInputChangeTime: Map<string, number>;
  galLastClkEdgeTime: Map<string, number>;
  violations: SimulationViolation[];
  getPinReadValue: (compId: string, pinId: string) => LogicValue;
  pushGalQUpdate: (
    timePs: number,
    targetId: string,
    payload: { pin: number; value: LogicValue; oeVal: LogicValue }
  ) => void;
  scheduleDriverUpdate: (timePs: number, driverKey: string, value: LogicValue) => void;
}

export function evalGalRow4State(
  row: boolean[],
  columnSources: CompiledGalModel['columnSources'],
  galComp: VirtualComponent,
  model: CompiledGalModel,
  host: Pick<GalEvalHost, 'galRegQ' | 'getPinReadValue'>
): LogicValue {
  let anyUnknown = false;
  for (const col of columnSources) {
    const trueConnected = row[col.colPair * 2];
    const compConnected = row[col.colPair * 2 + 1];
    if (!trueConnected && !compConnected) continue;
    if (trueConnected && compConnected) return '0'; // A & !A = 0

    // Determine column value: either pin state or internal registered Q feedback
    let colVal: LogicValue = 'X';
    if (col.kind === 'olmc_fb' && col.olmcIndex !== undefined) {
      const olmcModel = model.olmcs[col.olmcIndex];
      if (olmcModel && olmcModel.mode === 'registered') {
        const qArr = host.galRegQ.get(galComp.id);
        colVal = qArr?.[col.olmcIndex] ?? 'X';
      } else {
        colVal = host.getPinReadValue(galComp.id, String(col.pin));
      }
    } else {
      colVal = host.getPinReadValue(galComp.id, String(col.pin));
    }

    if (colVal === 'X' || colVal === 'Z') {
      anyUnknown = true;
    } else {
      const litResult = trueConnected ? colVal === '1' : colVal === '0';
      if (!litResult) return '0'; // Short-circuit AND false!
    }
  }
  return anyUnknown ? 'X' : '1';
}

export function evalGalSop4State(
  rows: boolean[][],
  rowActive: boolean[],
  columnSources: CompiledGalModel['columnSources'],
  galComp: VirtualComponent,
  model: CompiledGalModel,
  host: Pick<GalEvalHost, 'galRegQ' | 'getPinReadValue'>
): LogicValue {
  let anyUnknown = false;
  for (let i = 0; i < rows.length; i++) {
    if (!rowActive[i]) continue;
    const rVal = evalGalRow4State(rows[i], columnSources, galComp, model, host);
    if (rVal === '1') return '1'; // Short-circuit OR true!
    if (rVal === 'X') anyUnknown = true;
  }
  return anyUnknown ? 'X' : '0';
}

export function evaluateGalChip(
  comp: VirtualComponent,
  model: CompiledGalModel,
  effDeviceId: DeviceId,
  speedGrade: string | undefined,
  atTimePs: number,
  host: GalEvalHost
): void {
  const profile = getDeviceProfile(effDeviceId, speedGrade ?? host.defaultSpeedGrade);
  const tPD = host.mode === 'timing' ? profile.timing.tPD_ps : 0;
  const tCO = host.mode === 'timing' ? profile.timing.tCO_ps : 0;
  const tOE = host.mode === 'timing' ? profile.timing.tOE_ps : 0;
  const tAR = host.mode === 'timing' ? Math.max(1, profile.timing.tAR_ps) : 0;

  const clk = host.getPinReadValue(comp.id, '1');
  const prevClk = host.galPrevClk.get(comp.id) ?? 'X';
  host.galPrevClk.set(comp.id, clk);

  const isRisingEdge = prevClk === '0' && clk === '1';
  const isAmbiguousClock =
    (prevClk === '0' && clk === 'X') || (prevClk === 'X' && clk === '1');

  const arVal =
    model.arRows.length > 0
      ? evalGalSop4State(model.arRows, model.arRowActive, model.columnSources, comp, model, host)
      : '0';
  const spVal =
    model.spRows.length > 0
      ? evalGalSop4State(model.spRows, model.spRowActive, model.columnSources, comp, model, host)
      : '0';

  // Check minimum clock pulse width if in timing mode
  if (host.mode === 'timing' && (isRisingEdge || (prevClk === '1' && clk === '0'))) {
    const prevEdge = host.galLastClkEdgeTime.get(comp.id);
    if (prevEdge !== undefined && atTimePs - prevEdge > 0 && atTimePs - prevEdge < profile.timing.tW_ps) {
      host.violations.push({
        id: `tw_${atTimePs}_${comp.id}`,
        timePs: atTimePs,
        cycle: host.cycleCount,
        kind: 'timing',
        signalName: 'CLK',
        message: `Impulz hodin (${((atTimePs - prevEdge) / 1000).toFixed(2)} ns) je kratší než minimální tW (${(profile.timing.tW_ps / 1000).toFixed(2)} ns).`,
      });
    }
    host.galLastClkEdgeTime.set(comp.id, atTimePs);
  }

  // Check setup time violation on rising edge in timing mode
  if (host.mode === 'timing' && isRisingEdge) {
    for (const col of model.columnSources) {
      if (col.kind === 'pin' && col.pin !== 1) {
        const chgTime = host.galInputChangeTime.get(`${comp.id}:${col.pin}`);
        if (chgTime !== undefined && atTimePs - chgTime < profile.timing.tSU_ps && atTimePs - chgTime > 0) {
          const pName = model.pinNames[col.pin] ?? `PIN${col.pin}`;
          host.violations.push({
            id: `tsu_${atTimePs}_${comp.id}_${col.pin}`,
            timePs: atTimePs,
            cycle: host.cycleCount,
            kind: 'timing',
            signalName: pName,
            message: `Porušení setup času (tSU) na vstupu '${pName}': změna ${((atTimePs - chgTime) / 1000).toFixed(2)} ns před hranou CLK (vyžadováno ${(profile.timing.tSU_ps / 1000).toFixed(2)} ns).`,
          });
        }
      }
    }
  }

  const qArr = host.galRegQ.get(comp.id) ?? [];

  for (const olmc of model.olmcs) {
    if (olmc.mode === 'unused' || olmc.mode === 'input') continue;

    // Evaluate OE
    let oeVal: LogicValue = '0';
    if (olmc.oeMode === 'always_on') {
      oeVal = '1';
    } else if (olmc.oeMode === 'always_off') {
      oeVal = '0';
    } else if (olmc.oeMode === 'global_pin11') {
      const globalOePin = effDeviceId === 'GAL20V8D' ? '13' : '11';
      const pOe = host.getPinReadValue(comp.id, globalOePin);
      oeVal = pOe === '0' ? '1' : pOe === '1' ? '0' : 'X'; // Active low /OE
    } else {
      oeVal = evalGalSop4State(olmc.oeRows, olmc.oeRowActive, model.columnSources, comp, model, host);
    }

    if (olmc.mode === 'registered') {
      // Handle AR (asynchronous reset)
      if (arVal === '1') {
        const resetPinVal: LogicValue = olmc.invertOutput ? '1' : '0';
        if (qArr[olmc.olmcIndex] !== resetPinVal) {
          host.pushGalQUpdate(atTimePs + tAR, `${comp.id}:${olmc.olmcIndex}`, {
            pin: olmc.pin,
            value: resetPinVal,
            oeVal,
          });
        }
      } else if (isRisingEdge) {
        let nextQ: LogicValue;
        if (spVal === '1') {
          nextQ = olmc.invertOutput ? '0' : '1';
        } else {
          const dSop = evalGalSop4State(
            olmc.dataRows,
            olmc.dataRowActive,
            model.columnSources,
            comp,
            model,
            host
          );
          if (dSop === 'X') nextQ = 'X';
          else nextQ = olmc.invertOutput ? (dSop === '1' ? '0' : '1') : dSop;
        }
        host.pushGalQUpdate(atTimePs + tCO, `${comp.id}:${olmc.olmcIndex}`, {
          pin: olmc.pin,
          value: nextQ,
          oeVal,
        });
      } else if (isAmbiguousClock && host.timePs > 0) {
        host.pushGalQUpdate(atTimePs + tCO, `${comp.id}:${olmc.olmcIndex}`, {
          pin: olmc.pin,
          value: 'X',
          oeVal,
        });
      }

      // Update output driver for current Q & OE
      const curQ = qArr[olmc.olmcIndex] ?? 'X';
      const outDriver: LogicValue = oeVal === '1' ? curQ : oeVal === '0' ? 'Z' : 'X';
      host.scheduleDriverUpdate(atTimePs + (oeVal !== '1' ? tOE : 0), `${comp.id}:${olmc.pin}`, outDriver);
    } else {
      // Combinational / Tristate combinational
      const dataSop = evalGalSop4State(
        olmc.dataRows,
        olmc.dataRowActive,
        model.columnSources,
        comp,
        model,
        host
      );
      let pinLogic: LogicValue = 'X';
      if (dataSop === '0' || dataSop === '1') {
        pinLogic = olmc.invertOutput ? (dataSop === '1' ? '0' : '1') : dataSop;
      }
      const outDriver: LogicValue = oeVal === '1' ? pinLogic : oeVal === '0' ? 'Z' : 'X';
      host.scheduleDriverUpdate(atTimePs + tPD, `${comp.id}:${olmc.pin}`, outDriver);
    }
  }
}
