import { getDeviceProfile } from '../devices/profiles';
import { evaluateAssertionExpression, type EvalContext } from './assertions';
import {
  clampWidth,
  getClockTimingPs,
  getDipSwitchConfig,
  getEffectiveGalConfig,
  getHexSequenceSteps,
  MAX_HEX_WIDTH,
} from './components';
import { evaluateCpldChip, resolveBuriedNodeLogicalValue } from './cpldEvaluator';
import { evaluateGalChip } from './galEvaluator';
import {
  evaluateBinaryCounter,
  evaluateGateDff,
  evaluateIc74xx,
  evaluateLogicGate,
} from './icSequentialEvaluator';
import { buildNetlist, resolveAllNets, type Net } from './netlist';
import type {
  BusDefinition,
  CompiledGalModel,
  DeviceId,
  LogicTransition,
  LogicValue,
  ProjectData,
  SimulationMode,
  SimulationSnapshot,
  SimulationViolation,
  TestAssertion,
  TestStimulusStep,
  VirtualComponent,
  Wire,
} from '../types';

interface SimEvent {
  timePs: number;
  seq: number;
  kind: 'driver_update' | 'clock_tick' | 'button_release' | 'gal_q_update' | 'stimulus_time';
  targetId: string; // componentId or `${componentId}:${pinId}`
  payload?: unknown;
}

const MAX_HISTORY_TRANSITIONS_PER_CHANNEL = 12000;
const MAX_TOTAL_EVENTS_PER_RUN = 150000;
const COMBINATIONAL_LOOP_LIMIT = 48;

export class DigitalSimulationEngine {
  private deviceId: DeviceId;
  private speedGrade?: ProjectData['speedGrade'];
  private compiledModel: CompiledGalModel | null;
  private components: VirtualComponent[];
  private wires: Wire[];
  private buses: BusDefinition[];
  private mode: SimulationMode;
  private referenceClockId: string | null;
  private testSteps: TestStimulusStep[];
  private assertions: TestAssertion[];

  private timePs = 0;
  private seqCounter = 0;
  private cycleCount = 0;
  private totalEventsProcessed = 0;
  private eventQueue: SimEvent[] = [];

  // Component pin drivers: `${compId}:${pinId}` -> LogicValue
  private drivers = new Map<string, LogicValue>();
  // Resolved net states
  private nets: Net[] = [];
  private endpointToNet = new Map<string, Net>();
  // Pin resolved state: `${compId}:${pinId}` -> LogicValue
  private pinStates = new Map<string, LogicValue>();

  // GAL/CPLD internal flip-flop state (physical pin polarity) per OLMC/MC index
  private galRegQ = new Map<string, LogicValue[]>();
  private galCombVal = new Map<string, LogicValue[]>();
  private galPrevClk = new Map<string, LogicValue>();
  private galMcPrevClk = new Map<string, LogicValue[]>();
  private galInputChangeTime = new Map<string, number>();
  private galLastClkEdgeTime = new Map<string, number>();

  // Binary counter internal state
  private counterValues = new Map<string, number>();
  private counterPrevClk = new Map<string, LogicValue>();

  // DFF gate state
  private dffPrevClk = new Map<string, LogicValue>();

  // 74HCT sequential / latch IC state
  private ic74State = new Map<string, [LogicValue, LogicValue]>();
  private ic74PrevClk = new Map<string, [LogicValue, LogicValue]>();
  private ic161Val = new Map<string, number>();
  private ic161PrevClk = new Map<string, LogicValue>();
  private ic573Latch = new Map<string, LogicValue[]>();

  // Hex generator sequence cursor
  private hexSeqCursor = new Map<string, number>();
  private hexSeqCyclesHeld = new Map<string, number>();
  private hexSeqStopped = new Set<string>();

  // Waveform history: key -> LogicTransition[]
  private history = new Map<string, LogicTransition[]>();
  private historyTruncated = false;

  // Violations
  private violations: SimulationViolation[] = [];
  private firedCycleSteps = new Set<string>();
  private sameTimestampEvalCounts = new Map<string, number>();
  private lastDeltaTimestamp = -1;

  constructor(params: {
    deviceId: DeviceId;
    speedGrade?: ProjectData['speedGrade'];
    compiledModel: CompiledGalModel | null;
    components: VirtualComponent[];
    wires: Wire[];
    buses: BusDefinition[];
    mode: SimulationMode;
    referenceClockId: string | null;
    testSteps: TestStimulusStep[];
    assertions: TestAssertion[];
  }) {
    this.deviceId = params.deviceId;
    this.speedGrade = params.speedGrade;
    this.compiledModel = params.compiledModel;
    this.components = params.components;
    this.wires = params.wires;
    this.buses = params.buses;
    this.mode = params.mode;
    this.referenceClockId = params.referenceClockId;
    this.testSteps = params.testSteps;
    this.assertions = params.assertions;

    this.reset();
  }

  public updateConfig(
    params: Partial<{
      speedGrade?: ProjectData['speedGrade'];
      compiledModel: CompiledGalModel | null;
      mode: SimulationMode;
      referenceClockId: string | null;
      testSteps: TestStimulusStep[];
      assertions: TestAssertion[];
    }>
  ): void {
    if (params.speedGrade !== undefined) this.speedGrade = params.speedGrade;
    if (params.compiledModel !== undefined) this.compiledModel = params.compiledModel;
    if (params.mode !== undefined) this.mode = params.mode;
    if (params.referenceClockId !== undefined) this.referenceClockId = params.referenceClockId;
    if (params.testSteps !== undefined) this.testSteps = params.testSteps;
    if (params.assertions !== undefined) this.assertions = params.assertions;
  }

  public reset(): void {
    this.timePs = 0;
    this.seqCounter = 0;
    this.cycleCount = 0;
    this.totalEventsProcessed = 0;
    this.eventQueue = [];
    this.drivers.clear();
    this.pinStates.clear();
    this.galRegQ.clear();
    this.galCombVal.clear();
    this.galPrevClk.clear();
    this.galMcPrevClk.clear();
    this.galInputChangeTime.clear();
    this.galLastClkEdgeTime.clear();
    this.counterValues.clear();
    this.counterPrevClk.clear();
    this.dffPrevClk.clear();
    this.ic74State.clear();
    this.ic74PrevClk.clear();
    this.ic161Val.clear();
    this.ic161PrevClk.clear();
    this.ic573Latch.clear();
    this.hexSeqCursor.clear();
    this.hexSeqCyclesHeld.clear();
    this.hexSeqStopped.clear();
    this.history.clear();
    this.historyTruncated = false;
    this.violations = [];
    this.firedCycleSteps.clear();
    this.sameTimestampEvalCounts.clear();
    this.lastDeltaTimestamp = -1;

    const built = buildNetlist(this.components, this.wires, this.deviceId, this.compiledModel);
    this.nets = built.nets;
    this.endpointToNet = built.endpointToNet;
    void this.endpointToNet;

    this.initializeComponents();
    this.scheduleInitialEvents();

    // Settle initial DC state at t=0
    this.resolveNets(0);
    this.evaluateAllLogicComponents(0);
    this.processEventsAtTime(0);
    this.applyStimulusForCycle(0);
    this.settleCurrentEdgePropagation(0);
    this.recordAllChannels(this.timePs);
    this.checkAssertions('settled');
  }

  private initializeComponents(): void {
    for (const comp of this.components) {
      switch (comp.type) {
        case 'switch': {
          const val = (comp.props.value as LogicValue) ?? '0';
          this.drivers.set(`${comp.id}:OUT`, val);
          break;
        }
        case 'constant': {
          const val = comp.props.value === '1' ? '1' : '0';
          this.drivers.set(`${comp.id}:OUT`, val);
          break;
        }
        case 'button': {
          const active = comp.props.activeLevel === '0' ? '0' : '1';
          const idle: LogicValue = active === '1' ? '0' : '1';
          this.drivers.set(`${comp.id}:OUT`, idle);
          break;
        }
        case 'clock': {
          const { initialLevel } = getClockTimingPs(comp.props);
          this.drivers.set(`${comp.id}:OUT`, initialLevel);
          break;
        }
        case 'hex_generator': {
          const width = clampWidth(Number(comp.props.width ?? 4), 1, MAX_HEX_WIDTH);
          const sequence = getHexSequenceSteps(comp.props.sequence);
          const hexStr =
            comp.props.autoSequence && sequence.length > 0
              ? sequence[0].hex || '0'
              : String(comp.props.valueHex ?? '0');
          if (comp.props.autoSequence && sequence.length > 0) {
            comp.props.valueHex = hexStr;
          }
          const num = parseInt(hexStr, 16) || 0;
          for (let b = 0; b < width; b++) {
            const bit: LogicValue = ((num >> b) & 1) === 1 ? '1' : '0';
            this.drivers.set(`${comp.id}:B${b}`, bit);
          }
          this.hexSeqCursor.set(comp.id, 0);
          this.hexSeqCyclesHeld.set(comp.id, 0);
          break;
        }
        case 'binary_counter': {
          const width = clampWidth(Number(comp.props.width ?? 4), 1, 8);
          this.counterValues.set(comp.id, 0);
          this.counterPrevClk.set(comp.id, 'X');
          for (let b = 0; b < width; b++) {
            this.drivers.set(`${comp.id}:Q${b}`, '0');
          }
          break;
        }
        case 'gate_dff': {
          const initQ: LogicValue = comp.props.initialQ === '1' ? '1' : '0';
          this.dffPrevClk.set(comp.id, 'X');
          this.drivers.set(`${comp.id}:Q`, initQ);
          break;
        }
        case 'dip_switch': {
          const cfg = getDipSwitchConfig(comp.props);
          for (let b = 0; b < cfg.width; b++) {
            this.drivers.set(`${comp.id}:D${b}`, cfg.values[b]);
          }
          break;
        }
        case 'ic_74xx': {
          const icId = String(comp.props.icId ?? '74HCT00');
          if (icId === '74HCT74') {
            this.ic74State.set(comp.id, ['0', '0']);
            this.ic74PrevClk.set(comp.id, ['X', 'X']);
            this.drivers.set(`${comp.id}:5`, '0');
            this.drivers.set(`${comp.id}:6`, '1');
            this.drivers.set(`${comp.id}:9`, '0');
            this.drivers.set(`${comp.id}:8`, '1');
          } else if (icId === '74HCT161') {
            this.ic161Val.set(comp.id, 0);
            this.ic161PrevClk.set(comp.id, 'X');
            this.drivers.set(`${comp.id}:14`, '0');
            this.drivers.set(`${comp.id}:13`, '0');
            this.drivers.set(`${comp.id}:12`, '0');
            this.drivers.set(`${comp.id}:11`, '0');
            this.drivers.set(`${comp.id}:15`, '0');
          } else if (icId === '74HCT573') {
            this.ic573Latch.set(comp.id, new Array<LogicValue>(8).fill('0'));
            for (let b = 0; b < 8; b++) {
              this.drivers.set(`${comp.id}:${19 - b}`, '0');
            }
          }
          break;
        }
        case 'gal_chip': {
          const eff = getEffectiveGalConfig(comp, this.deviceId, this.compiledModel);
          const chipProfile = getDeviceProfile(eff.deviceId, eff.speedGrade ?? this.speedGrade);
          const qArr: LogicValue[] = new Array(chipProfile.olmcs.length).fill('0');
          const combArr: LogicValue[] = new Array(chipProfile.olmcs.length).fill('0');
          const mcClkArr: LogicValue[] = new Array(chipProfile.olmcs.length).fill('X');
          if (eff.compiledModel) {
            for (const o of eff.compiledModel.olmcs) {
              qArr[o.olmcIndex] = o.invertOutput ? '1' : '0';
              combArr[o.olmcIndex] = o.invertOutput ? '1' : '0';
            }
          }
          this.galRegQ.set(comp.id, qArr);
          this.galCombVal.set(comp.id, combArr);
          this.galPrevClk.set(comp.id, 'X');
          this.galMcPrevClk.set(comp.id, mcClkArr);
          break;
        }
      }
    }
  }

  private scheduleInitialEvents(): void {
    for (const comp of this.components) {
      if (comp.type === 'clock') {
        const timing = getClockTimingPs(comp.props);
        if (timing.enabled) {
          const nextVal: LogicValue = timing.initialLevel === '1' ? '0' : '1';
          const delay = timing.initialLevel === '1' ? timing.highPs : timing.lowPs;
          this.pushEvent({
            timePs: delay,
            kind: 'clock_tick',
            targetId: comp.id,
            payload: nextVal,
          });
        }
      }
    }
    for (const step of this.testSteps) {
      if (step.triggerType === 'time_ns') {
        const tPs = Math.max(0, Math.round(step.triggerValue * 1000));
        this.pushEvent({
          timePs: tPs,
          kind: 'stimulus_time',
          targetId: step.targetComponentId,
          payload: step,
        });
      }
    }
  }

  private pushEvent(ev: Omit<SimEvent, 'seq'>): void {
    const full: SimEvent = { ...ev, seq: this.seqCounter++ };
    let lo = 0;
    let hi = this.eventQueue.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const m = this.eventQueue[mid];
      if (m.timePs < full.timePs || (m.timePs === full.timePs && m.seq < full.seq)) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    this.eventQueue.splice(lo, 0, full);
  }

  private resolveNets(atTimePs: number): Set<Net> {
    return resolveAllNets({
      nets: this.nets,
      drivers: this.drivers,
      pinStates: this.pinStates,
      components: this.components,
      galInputChangeTime: this.galInputChangeTime,
      violations: this.violations,
      cycleCount: this.cycleCount,
      atTimePs,
      formatTime: (ps) => this.formatTime(ps),
    });
  }

  private getPinReadValue = (compId: string, pinId: string): LogicValue => {
    const val = this.pinStates.get(`${compId}:${pinId}`);
    if (!val || val === 'Z') return 'X'; // Unconnected or Hi-Z input is NEVER treated as 0!
    return val;
  };

  private pushGalQUpdate = (
    timePs: number,
    targetId: string,
    payload: { pin: number; value: LogicValue; oeVal: LogicValue; isBuriedNode?: boolean }
  ): void => {
    this.pushEvent({
      timePs,
      kind: 'gal_q_update',
      targetId,
      payload,
    });
  };

  private scheduleDriverUpdate = (timePs: number, driverKey: string, value: LogicValue): void => {
    const existing = this.drivers.get(driverKey);
    const pendingSame = this.eventQueue.some(
      (e) => e.kind === 'driver_update' && e.targetId === driverKey && e.timePs >= timePs && e.payload === value
    );
    if (pendingSame) return;
    if (existing === value && !this.eventQueue.some((e) => e.kind === 'driver_update' && e.targetId === driverKey)) {
      return;
    }

    // Inertial delay filter in timing mode
    if (this.mode === 'timing') {
      this.eventQueue = this.eventQueue.filter(
        (e) => !(e.kind === 'driver_update' && e.targetId === driverKey && e.timePs > timePs)
      );
    }

    this.pushEvent({
      timePs,
      kind: 'driver_update',
      targetId: driverKey,
      payload: value,
    });
  };

  private evaluateAllLogicComponents(atTimePs: number): void {
    const discreteHost = {
      mode: this.mode,
      timePs: this.timePs,
      pinStates: this.pinStates,
      counterValues: this.counterValues,
      counterPrevClk: this.counterPrevClk,
      dffPrevClk: this.dffPrevClk,
      ic74State: this.ic74State,
      ic74PrevClk: this.ic74PrevClk,
      ic161Val: this.ic161Val,
      ic161PrevClk: this.ic161PrevClk,
      ic573Latch: this.ic573Latch,
      getPinReadValue: this.getPinReadValue,
      scheduleDriverUpdate: this.scheduleDriverUpdate,
    };

    for (const comp of this.components) {
      if (comp.type === 'binary_counter') {
        evaluateBinaryCounter(comp, atTimePs, discreteHost);
      } else if (comp.type === 'ic_74xx') {
        evaluateIc74xx(comp, atTimePs, discreteHost);
      } else if (
        comp.type === 'gate_and' ||
        comp.type === 'gate_or' ||
        comp.type === 'gate_nand' ||
        comp.type === 'gate_nor' ||
        comp.type === 'gate_xor' ||
        comp.type === 'gate_not'
      ) {
        evaluateLogicGate(comp, atTimePs, discreteHost);
      } else if (comp.type === 'gate_dff') {
        evaluateGateDff(comp, atTimePs, discreteHost);
      } else if (comp.type === 'gal_chip') {
        const eff = getEffectiveGalConfig(comp, this.deviceId, this.compiledModel);
        if (!eff.compiledModel) continue;
        const model = eff.compiledModel;
        if (model.isCpld) {
          evaluateCpldChip(comp, model, eff.deviceId, eff.speedGrade, atTimePs, {
            mode: this.mode,
            timePs: this.timePs,
            cycleCount: this.cycleCount,
            defaultSpeedGrade: this.speedGrade,
            galRegQ: this.galRegQ,
            galCombVal: this.galCombVal,
            galMcPrevClk: this.galMcPrevClk,
            galInputChangeTime: this.galInputChangeTime,
            violations: this.violations,
            getPinReadValue: this.getPinReadValue,
            pushGalQUpdate: this.pushGalQUpdate,
            scheduleDriverUpdate: this.scheduleDriverUpdate,
          });
        } else {
          evaluateGalChip(comp, model, eff.deviceId, eff.speedGrade, atTimePs, {
            mode: this.mode,
            timePs: this.timePs,
            cycleCount: this.cycleCount,
            defaultSpeedGrade: this.speedGrade,
            galRegQ: this.galRegQ,
            galPrevClk: this.galPrevClk,
            galInputChangeTime: this.galInputChangeTime,
            galLastClkEdgeTime: this.galLastClkEdgeTime,
            violations: this.violations,
            getPinReadValue: this.getPinReadValue,
            pushGalQUpdate: this.pushGalQUpdate,
            scheduleDriverUpdate: this.scheduleDriverUpdate,
          });
        }
      }
    }
  }

  private processEventsAtTime(targetTimePs: number): void {
    while (this.eventQueue.length > 0 && this.eventQueue[0].timePs <= targetTimePs) {
      const batchTime = this.eventQueue[0].timePs;
      if (batchTime > this.lastDeltaTimestamp) {
        this.lastDeltaTimestamp = batchTime;
        this.sameTimestampEvalCounts.clear();
      }

      this.timePs = batchTime;
      const batch: SimEvent[] = [];
      while (this.eventQueue.length > 0 && this.eventQueue[0].timePs === batchTime) {
        batch.push(this.eventQueue.shift()!);
      }

      let loopTriggered = false;
      for (const ev of batch) {
        this.totalEventsProcessed++;

        if (ev.kind === 'driver_update') {
          const count = (this.sameTimestampEvalCounts.get(ev.targetId) ?? 0) + 1;
          this.sameTimestampEvalCounts.set(ev.targetId, count);
          if (count > COMBINATIONAL_LOOP_LIMIT) {
            this.drivers.set(ev.targetId, 'X');
            loopTriggered = true;
            if (!this.violations.some((v) => v.kind === 'loop' && v.timePs === batchTime)) {
              this.violations.push({
                id: `loop_${batchTime}_${ev.targetId}`,
                timePs: batchTime,
                cycle: this.cycleCount,
                kind: 'loop',
                signalName: ev.targetId,
                message: `Detekována nestabilní kombinační smyčka (oscilace > ${COMBINATIONAL_LOOP_LIMIT} kroků) na '${ev.targetId}' v čase ${this.formatTime(batchTime)}.`,
              });
            }
            continue;
          }
          this.drivers.set(ev.targetId, ev.payload as LogicValue);
        } else if (ev.kind === 'gal_q_update') {
          const [compId, olmcIdxStr] = ev.targetId.split(':');
          const olmcIdx = parseInt(olmcIdxStr, 10);
          const payload = ev.payload as {
            pin: number;
            value: LogicValue;
            oeVal: LogicValue;
            isBuriedNode?: boolean;
          };
          const qArr = this.galRegQ.get(compId);
          if (qArr) {
            qArr[olmcIdx] = payload.value;
          }
          if (!payload.isBuriedNode && payload.pin > 0) {
            const outDriver: LogicValue =
              payload.oeVal === '1' ? payload.value : payload.oeVal === '0' ? 'Z' : 'X';
            this.drivers.set(`${compId}:${payload.pin}`, outDriver);
          }
        } else if (ev.kind === 'clock_tick') {
          const comp = this.components.find((c) => c.id === ev.targetId);
          if (comp && comp.type === 'clock') {
            const newVal = ev.payload as LogicValue;
            const prevVal = this.drivers.get(`${comp.id}:OUT`);
            this.drivers.set(`${comp.id}:OUT`, newVal);

            const timing = getClockTimingPs(comp.props);
            if (timing.enabled) {
              const nextVal: LogicValue = newVal === '1' ? '0' : '1';
              const delay = newVal === '1' ? timing.highPs : timing.lowPs;
              this.pushEvent({
                timePs: batchTime + delay,
                kind: 'clock_tick',
                targetId: comp.id,
                payload: nextVal,
              });
            }

            const effectiveRefId =
              this.referenceClockId ??
              this.components.find((c) => c.type === 'clock')?.id ??
              null;
            if (comp.id === effectiveRefId && prevVal === '0' && newVal === '1') {
              this.cycleCount++;
              this.advanceClockTriggeredComponents();
              this.applyStimulusForCycle(this.cycleCount);
              this.applyEdgeStimulus('rising_edge', comp.label);
            } else if (comp.id === effectiveRefId && prevVal === '1' && newVal === '0') {
              this.applyEdgeStimulus('falling_edge', comp.label);
            }
          }
        } else if (ev.kind === 'button_release') {
          this.drivers.set(ev.targetId, ev.payload as LogicValue);
        } else if (ev.kind === 'stimulus_time') {
          const step = ev.payload as TestStimulusStep;
          this.applyStimulusStep(step);
        }
      }

      if (!loopTriggered) {
        const changed = this.resolveNets(batchTime);
        if (changed.size > 0 || batch.some((e) => e.kind === 'clock_tick' || e.kind === 'gal_q_update')) {
          this.evaluateAllLogicComponents(batchTime);
        }
      } else {
        this.resolveNets(batchTime);
      }

      this.recordAllChannels(batchTime);
      this.checkAssertions('always');
    }
    this.timePs = Math.max(this.timePs, targetTimePs);
  }

  private advanceClockTriggeredComponents(): void {
    for (const comp of this.components) {
      if (comp.type !== 'hex_generator' || !comp.props.autoSequence) continue;

      const sequence = getHexSequenceSteps(comp.props.sequence);
      if (sequence.length === 0 || this.hexSeqStopped.has(comp.id)) continue;

      const cursor = this.hexSeqCursor.get(comp.id) ?? 0;
      const cyclesHeld = (this.hexSeqCyclesHeld.get(comp.id) ?? 0) + 1;
      if (cyclesHeld < sequence[cursor].clk) {
        this.hexSeqCyclesHeld.set(comp.id, cyclesHeld);
        continue;
      }

      if (comp.props.loop === false && cursor === sequence.length - 1) {
        this.hexSeqStopped.add(comp.id);
        continue;
      }

      const nextCursor = (cursor + 1) % sequence.length;
      this.hexSeqCursor.set(comp.id, nextCursor);
      this.hexSeqCyclesHeld.set(comp.id, 0);
      this.setHexGeneratorValue(comp.id, sequence[nextCursor].hex);
    }
  }

  private applyStimulusForCycle(cycle: number): void {
    for (const step of this.testSteps) {
      if (step.triggerType === 'cycle' && step.triggerValue === cycle) {
        const key = `${step.id}:${cycle}`;
        if (!this.firedCycleSteps.has(key)) {
          this.firedCycleSteps.add(key);
          this.applyStimulusStep(step);
        }
      }
    }
  }

  private applyEdgeStimulus(edgeType: 'rising_edge' | 'falling_edge', clockLabel: string): void {
    for (const step of this.testSteps) {
      if (
        step.triggerType === edgeType &&
        (!step.triggerSignal || step.triggerSignal === clockLabel) &&
        step.triggerValue === this.cycleCount
      ) {
        this.applyStimulusStep(step);
      }
    }
  }

  private applyStimulusStep(step: TestStimulusStep): void {
    const comp = this.components.find(
      (c) => c.id === step.targetComponentId || c.label === step.targetComponentId
    );
    if (!comp) return;
    if (comp.type === 'switch' || comp.type === 'constant') {
      const v: LogicValue = step.value === '1' ? '1' : step.value === 'Z' ? 'Z' : '0';
      this.setSwitchValue(comp.id, v, false);
    } else if (comp.type === 'hex_generator') {
      this.setHexGeneratorValue(comp.id, step.value, false);
    } else if (comp.type === 'button') {
      this.triggerButton(comp.id);
    }
  }

  public setSwitchValue(componentId: string, value: LogicValue, checkSettled = true): void {
    const comp = this.components.find((c) => c.id === componentId);
    if (!comp) return;
    comp.props.value = value;
    this.drivers.set(`${componentId}:OUT`, value);
    this.resolveNets(this.timePs);
    this.evaluateAllLogicComponents(this.timePs);
    this.processEventsAtTime(this.timePs);
    this.recordAllChannels(this.timePs);
    if (checkSettled) this.checkAssertions('settled');
  }

  public setHexGeneratorValue(componentId: string, hexStr: string, checkSettled = true): void {
    const comp = this.components.find((c) => c.id === componentId);
    if (!comp) return;
    const width = clampWidth(Number(comp.props.width ?? 4), 1, MAX_HEX_WIDTH);
    const clean = hexStr.replace(/^0x/i, '').trim() || '0';
    comp.props.valueHex = clean.toUpperCase();
    const num = parseInt(clean, 16) || 0;
    for (let b = 0; b < width; b++) {
      const bit: LogicValue = ((num >> b) & 1) === 1 ? '1' : '0';
      this.drivers.set(`${comp.id}:B${b}`, bit);
    }
    this.resolveNets(this.timePs);
    this.evaluateAllLogicComponents(this.timePs);
    this.processEventsAtTime(this.timePs);
    this.recordAllChannels(this.timePs);
    if (checkSettled) this.checkAssertions('settled');
  }

  public setDipSwitchBit(
    componentId: string,
    bitIndex: number,
    value: '0' | '1',
    checkSettled = true
  ): void {
    const comp = this.components.find((c) => c.id === componentId);
    if (!comp || comp.type !== 'dip_switch') return;
    const cfg = getDipSwitchConfig(comp.props);
    if (bitIndex < 0 || bitIndex >= cfg.width) return;
    const nextValues = [...cfg.values];
    nextValues[bitIndex] = value;
    comp.props.values = nextValues;
    this.drivers.set(`${comp.id}:D${bitIndex}`, value);
    this.resolveNets(this.timePs);
    this.evaluateAllLogicComponents(this.timePs);
    this.processEventsAtTime(this.timePs);
    this.recordAllChannels(this.timePs);
    if (checkSettled) this.checkAssertions('settled');
  }

  public triggerButton(componentId: string): void {
    const comp = this.components.find((c) => c.id === componentId);
    if (!comp) return;
    const active: LogicValue = comp.props.activeLevel === '0' ? '0' : '1';
    const idle: LogicValue = active === '1' ? '0' : '1';
    const val = Number(comp.props.pulseValue ?? comp.props.pulseNs ?? 100);
    const unit = String(comp.props.pulseUnit ?? 'ns');
    let durationPs = val * 1000;
    if (unit === 'us') durationPs = val * 1_000_000;
    else if (unit === 'ms') durationPs = val * 1_000_000_000;
    else if (unit === 's') durationPs = val * 1_000_000_000_000;

    this.drivers.set(`${comp.id}:OUT`, active);
    this.pushEvent({
      timePs: this.timePs + Math.round(durationPs),
      kind: 'button_release',
      targetId: `${comp.id}:OUT`,
      payload: idle,
    });
    this.resolveNets(this.timePs);
    this.evaluateAllLogicComponents(this.timePs);
    this.processEventsAtTime(this.timePs);
    this.recordAllChannels(this.timePs);
  }

  private recordChannelValue(key: string, timePs: number, value: LogicValue): void {
    let list = this.history.get(key);
    if (!list) {
      list = [{ timePs, value }];
      this.history.set(key, list);
      return;
    }
    const last = list[list.length - 1];
    if (last.value === value) return;
    if (list.length >= MAX_HISTORY_TRANSITIONS_PER_CHANNEL) {
      this.historyTruncated = true;
      return;
    }
    if (last.timePs === timePs) {
      last.value = value;
    } else {
      list.push({ timePs, value });
    }
  }

  private recordAllChannels(timePs: number): void {
    for (const net of this.nets) {
      for (const name of net.wireNames) {
        this.recordChannelValue(name, timePs, net.value);
      }
    }
    for (const [epKey, val] of this.pinStates.entries()) {
      this.recordChannelValue(epKey, timePs, val);
    }
    for (const galComp of this.components) {
      if (galComp.type !== 'gal_chip') continue;
      const eff = getEffectiveGalConfig(galComp, this.deviceId, this.compiledModel);
      if (!eff.compiledModel) continue;
      for (const [pinStr, pinName] of Object.entries(eff.compiledModel.pinNames)) {
        if (pinName && pinName !== 'NC' && pinName !== 'VCC' && pinName !== 'GND') {
          const v = this.pinStates.get(`${galComp.id}:${pinStr}`) ?? 'X';
          if (!this.history.has(pinName)) {
            this.recordChannelValue(pinName, timePs, v);
          } else if (galComp === this.components.find((c) => c.type === 'gal_chip')) {
            this.recordChannelValue(pinName, timePs, v);
          }
          this.recordChannelValue(`${galComp.label}.${pinName}`, timePs, v);
        }
      }
      if (eff.compiledModel.isCpld) {
        const qArr = this.galRegQ.get(galComp.id);
        const combArr = this.galCombVal.get(galComp.id);
        for (const mc of eff.compiledModel.olmcs) {
          if ((mc.isBuriedNode || mc.pin === 0) && mc.signalName && mc.mode !== 'unused' && mc.mode !== 'input') {
            const logicalVal = resolveBuriedNodeLogicalValue(mc, qArr, combArr);
            this.recordChannelValue(mc.signalName, timePs, logicalVal);
            this.recordChannelValue(`${galComp.label}.${mc.signalName}`, timePs, logicalVal);
          }
        }
      }
    }
  }

  private buildEvalContext(): EvalContext {
    const signals: Record<string, LogicValue> = {};
    for (const net of this.nets) {
      for (const wn of net.wireNames) {
        signals[wn] = net.value;
      }
    }
    for (const galComp of this.components) {
      if (galComp.type !== 'gal_chip') continue;
      const eff = getEffectiveGalConfig(galComp, this.deviceId, this.compiledModel);
      if (!eff.compiledModel) continue;
      for (const [pinStr, pinName] of Object.entries(eff.compiledModel.pinNames)) {
        if (pinName && pinName !== 'NC') {
          const v = this.pinStates.get(`${galComp.id}:${pinStr}`) ?? 'X';
          if (signals[pinName] === undefined) {
            signals[pinName] = v;
          }
          signals[`${galComp.label}.${pinName}`] = v;
        }
      }
      if (eff.compiledModel.isCpld) {
        const qArr = this.galRegQ.get(galComp.id);
        const combArr = this.galCombVal.get(galComp.id);
        for (const mc of eff.compiledModel.olmcs) {
          if ((mc.isBuriedNode || mc.pin === 0) && mc.signalName && mc.mode !== 'unused' && mc.mode !== 'input') {
            const logicalVal = resolveBuriedNodeLogicalValue(mc, qArr, combArr);
            if (signals[mc.signalName] === undefined) {
              signals[mc.signalName] = logicalVal;
            }
            signals[`${galComp.label}.${mc.signalName}`] = logicalVal;
          }
        }
      }
    }

    const buses: Record<string, number | null> = {};
    for (const bus of this.buses) {
      let acc = 0;
      let valid = true;
      for (const m of bus.members) {
        const v = signals[m.wireName] ?? 'X';
        if (v !== '0' && v !== '1') {
          valid = false;
          break;
        }
        if (v === '1') acc |= 1 << m.bitIndex;
      }
      buses[bus.name] = valid ? acc : null;
    }

    for (const comp of this.components) {
      if (comp.type === 'hex_generator') {
        const width = clampWidth(Number(comp.props.width ?? 4), 1, MAX_HEX_WIDTH);
        let acc = 0;
        let valid = true;
        for (let b = 0; b < width; b++) {
          const v = this.pinStates.get(`${comp.id}:B${b}`) ?? this.drivers.get(`${comp.id}:B${b}`) ?? 'X';
          if (v !== '0' && v !== '1') {
            valid = false;
            break;
          }
          if (v === '1') acc |= 1 << b;
        }
        buses[comp.label] = valid ? acc : null;
      }
    }

    return { signals, buses };
  }

  private checkAssertions(phase: 'always' | 'settled'): boolean {
    const relevant = this.assertions.filter((a) => a.enabled && a.mode === phase);
    if (relevant.length === 0) return false;
    const ctx = this.buildEvalContext();
    let failed = false;
    for (const assertion of relevant) {
      const evalRes = evaluateAssertionExpression(assertion.expression, ctx);
      if (!evalRes.indeterminate && !evalRes.result) {
        const dup = this.violations.some(
          (v) => v.assertionId === assertion.id && v.timePs === this.timePs
        );
        if (!dup) {
          this.violations.push({
            id: `assert_${assertion.id}_${this.timePs}`,
            timePs: this.timePs,
            cycle: this.cycleCount,
            kind: 'assertion',
            assertionId: assertion.id,
            message: `Porušena assertion '${assertion.name}' v čase ${this.formatTime(this.timePs)} (cyklus ${this.cycleCount}): ${assertion.expression}`,
          });
        }
        failed = true;
      }
    }
    return failed;
  }

  /* ==================== STEPPING & RUN CONTROLS ==================== */

  private hasHaltingViolationSince(prevCount: number): boolean {
    for (let i = prevCount; i < this.violations.length; i++) {
      const k = this.violations[i].kind;
      if (k === 'assertion' || k === 'loop') return true;
    }
    return false;
  }

  public stepNextEvent(): { haltedOnViolation: boolean } {
    if (this.eventQueue.length === 0) return { haltedOnViolation: false };
    const nextTime = this.eventQueue[0].timePs;
    const beforeViol = this.violations.length;
    this.processEventsAtTime(nextTime);
    const failedSettled = this.checkAssertions('settled');
    return { haltedOnViolation: failedSettled || this.hasHaltingViolationSince(beforeViol) };
  }

  private stepUntilClockEdge(targetEdge: 'rising' | 'falling' | 'any'): {
    haltedOnViolation: boolean;
  } {
    const refClk =
      this.components.find((c) => c.id === this.referenceClockId) ??
      this.components.find((c) => c.type === 'clock');
    if (!refClk) {
      return this.stepNextEvent();
    }
    const clkKey = `${refClk.id}:OUT`;
    let prevVal = this.drivers.get(clkKey) ?? '0';
    let guard = 0;

    while (this.eventQueue.length > 0 && guard < MAX_TOTAL_EVENTS_PER_RUN) {
      guard++;
      const nextTime = this.eventQueue[0].timePs;
      const beforeViol = this.violations.length;
      this.processEventsAtTime(nextTime);
      const curVal = this.drivers.get(clkKey) ?? '0';

      const isRise = prevVal === '0' && curVal === '1';
      const isFall = prevVal === '1' && curVal === '0';
      prevVal = curVal;

      if (
        (targetEdge === 'rising' && isRise) ||
        (targetEdge === 'falling' && isFall) ||
        (targetEdge === 'any' && (isRise || isFall))
      ) {
        this.settleCurrentEdgePropagation(nextTime);
        const failedSettled = this.checkAssertions('settled');
        return { haltedOnViolation: failedSettled || this.hasHaltingViolationSince(beforeViol) };
      }

      if (this.hasHaltingViolationSince(beforeViol)) {
        return { haltedOnViolation: true };
      }
    }
    return { haltedOnViolation: false };
  }

  private settleCurrentEdgePropagation(edgeTimePs: number): void {
    const profile = getDeviceProfile(this.deviceId, this.speedGrade);
    const settleWindow =
      this.mode === 'timing'
        ? Math.max(120_000, profile.timing.tAR_ps + profile.timing.tPD_ps * 3 + profile.timing.tCO_ps + 100)
        : 10;
    const settleUntil = edgeTimePs + settleWindow;
    while (this.eventQueue.length > 0 && this.eventQueue[0].timePs <= settleUntil) {
      if (this.eventQueue[0].kind === 'clock_tick') break;
      this.processEventsAtTime(this.eventQueue[0].timePs);
    }
  }

  public stepRisingEdge(): { haltedOnViolation: boolean } {
    return this.stepUntilClockEdge('rising');
  }

  public stepFallingEdge(): { haltedOnViolation: boolean } {
    return this.stepUntilClockEdge('falling');
  }

  public stepHalfCycle(): { haltedOnViolation: boolean } {
    return this.stepUntilClockEdge('any');
  }

  public stepFullCycle(): { haltedOnViolation: boolean } {
    const res1 = this.stepUntilClockEdge('rising');
    if (res1.haltedOnViolation) return res1;
    return { haltedOnViolation: false };
  }

  public runCycles(count: number): { haltedOnViolation: boolean } {
    for (let i = 0; i < count; i++) {
      const r = this.stepFullCycle();
      if (r.haltedOnViolation) return r;
    }
    return { haltedOnViolation: false };
  }

  public runUntilTime(targetTimePs: number): { haltedOnViolation: boolean } {
    let steps = 0;
    while (
      this.eventQueue.length > 0 &&
      this.eventQueue[0].timePs <= targetTimePs &&
      steps < MAX_TOTAL_EVENTS_PER_RUN
    ) {
      steps++;
      const beforeViol = this.violations.length;
      const evTime = this.eventQueue[0].timePs;
      this.processEventsAtTime(evTime);
      const hasPendingImmediateProp =
        this.eventQueue.length > 0 &&
        this.eventQueue[0].kind !== 'clock_tick' &&
        this.eventQueue[0].timePs <= evTime + 150_000;
      const settledFail = hasPendingImmediateProp ? false : this.checkAssertions('settled');
      if (settledFail || this.hasHaltingViolationSince(beforeViol)) {
        return { haltedOnViolation: true };
      }
    }
    if (this.timePs < targetTimePs) {
      this.timePs = targetTimePs;
    }
    if (this.checkAssertions('settled')) {
      return { haltedOnViolation: true };
    }
    return { haltedOnViolation: false };
  }

  public runUntilCondition(
    conditionExpr: string,
    maxCycles = 500
  ): { matched: boolean; haltedOnViolation: boolean } {
    for (let i = 0; i < maxCycles; i++) {
      const r = this.stepFullCycle();
      if (r.haltedOnViolation) return { matched: false, haltedOnViolation: true };
      const ctx = this.buildEvalContext();
      const ev = evaluateAssertionExpression(conditionExpr, ctx);
      if (!ev.indeterminate && ev.result) {
        return { matched: true, haltedOnViolation: false };
      }
    }
    return { matched: false, haltedOnViolation: false };
  }

  public getSnapshot(): SimulationSnapshot {
    const pinStatesObj: Record<string, LogicValue> = {};
    for (const [k, v] of this.pinStates.entries()) {
      pinStatesObj[k] = v;
    }
    const wireStatesObj: Record<string, LogicValue> = {};
    for (const net of this.nets) {
      for (const wn of net.wireNames) {
        wireStatesObj[wn] = net.value;
      }
      wireStatesObj[net.id] = net.value;
    }
    for (const galComp of this.components) {
      if (galComp.type !== 'gal_chip') continue;
      const eff = getEffectiveGalConfig(galComp, this.deviceId, this.compiledModel);
      if (!eff.compiledModel?.isCpld) continue;
      const qArr = this.galRegQ.get(galComp.id);
      const combArr = this.galCombVal.get(galComp.id);
      for (const mc of eff.compiledModel.olmcs) {
        if ((mc.isBuriedNode || mc.pin === 0) && mc.signalName && mc.mode !== 'unused' && mc.mode !== 'input') {
          const logicalVal = resolveBuriedNodeLogicalValue(mc, qArr, combArr);
          if (wireStatesObj[mc.signalName] === undefined) {
            wireStatesObj[mc.signalName] = logicalVal;
          }
          wireStatesObj[`${galComp.label}.${mc.signalName}`] = logicalVal;
        }
      }
    }
    const historyObj: Record<string, LogicTransition[]> = {};
    for (const [k, v] of this.history.entries()) {
      historyObj[k] = v;
    }

    return {
      timePs: this.timePs,
      cycleCount: this.cycleCount,
      running: false,
      mode: this.mode,
      referenceClockId: this.referenceClockId,
      pinStates: pinStatesObj,
      wireStates: wireStatesObj,
      history: historyObj,
      historyTruncated: this.historyTruncated,
      violations: [...this.violations],
      totalEventsProcessed: this.totalEventsProcessed,
    };
  }

  private formatTime(ps: number): string {
    if (ps >= 1_000_000) return `${(ps / 1_000_000).toFixed(3)} µs`;
    if (ps >= 1000) return `${(ps / 1000).toFixed(2)} ns`;
    return `${ps} ps`;
  }
}
