import { evalIcOutputRule, evalLogicGate4State, getIc74xxProfile } from '../devices/ic74xx';
import { clampWidth } from './components';
import type { LogicValue, SimulationMode, VirtualComponent } from '../types';

export interface DiscreteEvalHost {
  mode: SimulationMode;
  timePs: number;
  pinStates: Map<string, LogicValue>;
  counterValues: Map<string, number>;
  counterPrevClk: Map<string, LogicValue>;
  dffPrevClk: Map<string, LogicValue>;
  ic74State: Map<string, [LogicValue, LogicValue]>;
  ic74PrevClk: Map<string, [LogicValue, LogicValue]>;
  ic161Val: Map<string, number>;
  ic161PrevClk: Map<string, LogicValue>;
  ic573Latch: Map<string, LogicValue[]>;
  getPinReadValue: (compId: string, pinId: string) => LogicValue;
  scheduleDriverUpdate: (timePs: number, driverKey: string, value: LogicValue) => void;
}

export function evaluateBinaryCounter(
  comp: VirtualComponent,
  atTimePs: number,
  host: DiscreteEvalHost
): void {
  const width = clampWidth(Number(comp.props.width ?? 4), 1, 8);
  const clk = host.getPinReadValue(comp.id, 'CLK');
  const rst = host.getPinReadValue(comp.id, 'RST');
  const en = host.pinStates.get(`${comp.id}:EN`) === 'Z' ? '1' : host.getPinReadValue(comp.id, 'EN');
  const prevClk = host.counterPrevClk.get(comp.id) ?? 'X';
  host.counterPrevClk.set(comp.id, clk);

  let val = host.counterValues.get(comp.id) ?? 0;
  let updated = false;
  if (rst === '1') {
    val = 0;
    updated = true;
  } else if (prevClk === '0' && clk === '1' && en !== '0') {
    val = (val + 1) % (1 << width);
    updated = true;
  }
  if (updated) {
    host.counterValues.set(comp.id, val);
    for (let b = 0; b < width; b++) {
      const bit: LogicValue = ((val >> b) & 1) === 1 ? '1' : '0';
      host.scheduleDriverUpdate(atTimePs + (host.mode === 'timing' ? 8000 : 0), `${comp.id}:Q${b}`, bit);
    }
  }
}

export function evaluateIc74xx(
  comp: VirtualComponent,
  atTimePs: number,
  host: DiscreteEvalHost
): void {
  const icId = String(comp.props.icId ?? '74HCT00');
  const icProfile = getIc74xxProfile(icId);
  const delayTpd = host.mode === 'timing' ? icProfile.tPD_ps : 0;
  const delayToe = host.mode === 'timing' && icProfile.tOE_ps > 0 ? icProfile.tOE_ps : delayTpd;

  if (icId === '74HCT74') {
    const qPair = host.ic74State.get(comp.id) ?? ['0', '0'];
    const prevClks = host.ic74PrevClk.get(comp.id) ?? ['X', 'X'];
    const units = [
      { idx: 0, clr: 1, d: 2, clk: 3, pre: 4, qPin: 5, qBarPin: 6 },
      { idx: 1, clr: 13, d: 12, clk: 11, pre: 10, qPin: 9, qBarPin: 8 },
    ] as const;
    for (const u of units) {
      const clr = host.getPinReadValue(comp.id, String(u.clr));
      const pre = host.getPinReadValue(comp.id, String(u.pre));
      const clk = host.getPinReadValue(comp.id, String(u.clk));
      const dVal = host.getPinReadValue(comp.id, String(u.d));
      const prevClk = prevClks[u.idx];
      prevClks[u.idx] = clk;

      let qOut: LogicValue = qPair[u.idx];
      let qBarOut: LogicValue = qOut === '1' ? '0' : qOut === '0' ? '1' : 'X';

      if (pre === '0' && clr === '0') {
        qOut = '1';
        qBarOut = '1';
        qPair[u.idx] = '1';
      } else if (pre === '0') {
        qOut = '1';
        qBarOut = '0';
        qPair[u.idx] = '1';
      } else if (clr === '0') {
        qOut = '0';
        qBarOut = '1';
        qPair[u.idx] = '0';
      } else if (prevClk === '0' && clk === '1') {
        qOut = dVal === '0' || dVal === '1' ? dVal : 'X';
        qBarOut = qOut === '1' ? '0' : qOut === '0' ? '1' : 'X';
        qPair[u.idx] = qOut;
      } else if (((prevClk === '0' && clk === 'X') || (prevClk === 'X' && clk === '1')) && host.timePs > 0) {
        qOut = 'X';
        qBarOut = 'X';
        qPair[u.idx] = 'X';
      }
      host.scheduleDriverUpdate(atTimePs + delayTpd, `${comp.id}:${u.qPin}`, qOut);
      host.scheduleDriverUpdate(atTimePs + delayTpd, `${comp.id}:${u.qBarPin}`, qBarOut);
    }
    host.ic74State.set(comp.id, qPair);
    host.ic74PrevClk.set(comp.id, prevClks);
  } else if (icId === '74HCT161') {
    const mr = host.getPinReadValue(comp.id, '1');
    const cp = host.getPinReadValue(comp.id, '2');
    const pe = host.getPinReadValue(comp.id, '9');
    const cep = host.getPinReadValue(comp.id, '7');
    const cet = host.getPinReadValue(comp.id, '10');
    const prevCp = host.ic161PrevClk.get(comp.id) ?? 'X';
    host.ic161PrevClk.set(comp.id, cp);

    let val = host.ic161Val.get(comp.id) ?? 0;
    if (mr === '0') {
      val = 0;
    } else if (prevCp === '0' && cp === '1') {
      if (pe === '0') {
        const d0 = host.getPinReadValue(comp.id, '3') === '1' ? 1 : 0;
        const d1 = host.getPinReadValue(comp.id, '4') === '1' ? 2 : 0;
        const d2 = host.getPinReadValue(comp.id, '5') === '1' ? 4 : 0;
        const d3 = host.getPinReadValue(comp.id, '6') === '1' ? 8 : 0;
        val = d0 | d1 | d2 | d3;
      } else if (cep === '1' && cet === '1') {
        val = (val + 1) & 0xf;
      }
    }
    host.ic161Val.set(comp.id, val);
    const qPins = [14, 13, 12, 11];
    for (let b = 0; b < 4; b++) {
      const bit: LogicValue = ((val >> b) & 1) === 1 ? '1' : '0';
      host.scheduleDriverUpdate(atTimePs + delayTpd, `${comp.id}:${qPins[b]}`, bit);
    }
    const tc: LogicValue =
      val === 15 && cet === '1' ? '1' : val === 15 && (cet === 'X' || cet === 'Z') ? 'X' : '0';
    host.scheduleDriverUpdate(atTimePs + delayTpd, `${comp.id}:15`, tc);
  } else if (icId === '74HCT573') {
    const oe = host.getPinReadValue(comp.id, '1');
    const le = host.getPinReadValue(comp.id, '11');
    const latches = host.ic573Latch.get(comp.id) ?? new Array<LogicValue>(8).fill('0');
    for (let b = 0; b < 8; b++) {
      if (le === '1') {
        const dVal = host.getPinReadValue(comp.id, String(2 + b));
        latches[b] = dVal === 'Z' ? 'X' : dVal;
      } else if (le === 'X' && host.timePs > 0) {
        const dVal = host.getPinReadValue(comp.id, String(2 + b));
        if (dVal !== latches[b]) latches[b] = 'X';
      }
      let outVal: LogicValue = 'X';
      let outDelay = delayTpd;
      if (oe === '1') {
        outVal = 'Z';
        outDelay = delayToe;
      } else if (oe === '0') {
        outVal = latches[b];
        outDelay = delayTpd;
      } else {
        outVal = 'X';
        outDelay = delayToe;
      }
      host.scheduleDriverUpdate(atTimePs + outDelay, `${comp.id}:${19 - b}`, outVal);
    }
    host.ic573Latch.set(comp.id, latches);
  } else {
    for (const rule of icProfile.outputs) {
      const { value, isOeTransition } = evalIcOutputRule(rule, (pinNum) =>
        host.getPinReadValue(comp.id, String(pinNum))
      );
      const delay =
        host.mode === 'timing'
          ? isOeTransition && icProfile.tOE_ps > 0
            ? icProfile.tOE_ps
            : icProfile.tPD_ps
          : 0;
      host.scheduleDriverUpdate(atTimePs + delay, `${comp.id}:${rule.outputPin}`, value);
    }
  }
}

export function evaluateLogicGate(
  comp: VirtualComponent,
  atTimePs: number,
  host: DiscreteEvalHost
): void {
  const opMap = {
    gate_and: 'AND',
    gate_or: 'OR',
    gate_nand: 'NAND',
    gate_nor: 'NOR',
    gate_xor: 'XOR',
    gate_not: 'NOT',
  } as const;
  const op = opMap[comp.type as keyof typeof opMap];
  const a = host.getPinReadValue(comp.id, 'A');
  const inputs = op === 'NOT' ? [a] : [a, host.getPinReadValue(comp.id, 'B')];
  const outVal = evalLogicGate4State(op, inputs);
  const delay = host.mode === 'timing' ? Number(comp.props.tPD_ps ?? 8000) : 0;
  host.scheduleDriverUpdate(atTimePs + delay, `${comp.id}:Y`, outVal);
}

export function evaluateGateDff(
  comp: VirtualComponent,
  atTimePs: number,
  host: DiscreteEvalHost
): void {
  const clk = host.getPinReadValue(comp.id, 'CLK');
  const d = host.getPinReadValue(comp.id, 'D');
  const prevClk = host.dffPrevClk.get(comp.id) ?? 'X';
  host.dffPrevClk.set(comp.id, clk);
  if (prevClk === '0' && clk === '1') {
    const nextQ: LogicValue = d === '0' || d === '1' ? d : 'X';
    const delay = host.mode === 'timing' ? Number(comp.props.tCO_ps ?? 10000) : 0;
    host.scheduleDriverUpdate(atTimePs + delay, `${comp.id}:Q`, nextQ);
  } else if (((prevClk === '0' && clk === 'X') || (prevClk === 'X' && clk === '1')) && host.timePs > 0) {
    const delay = host.mode === 'timing' ? Number(comp.props.tCO_ps ?? 10000) : 0;
    host.scheduleDriverUpdate(atTimePs + delay, `${comp.id}:Q`, 'X');
  }
}
