import { evalIcOutputRule, evalLogicGate4State, getIc74xxProfile } from '../devices/ic74xx';
import { getDeviceProfile } from '../devices/profiles';
import { evaluateAssertionExpression, type EvalContext } from './assertions';
import { clampWidth, getClockTimingPs, getComponentPins, getDipSwitchConfig, getEffectiveGalConfig } from './components';
import type {
  BusDefinition,
  CompiledGalModel,
  DeviceId,
  LogicTransition,
  LogicValue,
  ProductTerm,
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

interface Net {
  id: string;
  name: string;
  endpoints: Array<{ componentId: string; pinId: string }>;
  wireNames: string[];
  value: LogicValue;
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
  // Resolved net states: netId -> LogicValue
  private nets: Net[] = [];
  private endpointToNet = new Map<string, Net>();
  // Pin resolved state: `${compId}:${pinId}` -> LogicValue
  private pinStates = new Map<string, LogicValue>();

  // GAL/CPLD internal flip-flop state (physical pin polarity) per OLMC/MC index
  private galRegQ = new Map<string, LogicValue[]>(); // compId -> array of Q per OLMC
  private galCombVal = new Map<string, LogicValue[]>(); // compId -> array of combinational MC values (for buried NODEs)
  private galPrevClk = new Map<string, LogicValue>();
  private galMcPrevClk = new Map<string, LogicValue[]>(); // compId -> per-MC clock previous state (CPLD .CK)
  private galInputChangeTime = new Map<string, number>(); // `${compId}:${pin}` -> last transition timePs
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

  public updateConfig(params: Partial<{
    speedGrade?: ProjectData['speedGrade'];
    compiledModel: CompiledGalModel | null;
    mode: SimulationMode;
    referenceClockId: string | null;
    testSteps: TestStimulusStep[];
    assertions: TestAssertion[];
  }>): void {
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
    this.history.clear();
    this.historyTruncated = false;
    this.violations = [];
    this.firedCycleSteps.clear();
    this.sameTimestampEvalCounts.clear();
    this.lastDeltaTimestamp = -1;

    this.buildNetlist();
    this.initializeComponents();
    this.scheduleInitialEvents();

    // Settle initial DC state at t=0
    this.resolveAllNets(0);
    this.evaluateAllLogicComponents(0);
    this.processEventsAtTime(0);
    this.applyStimulusForCycle(0);
    this.settleCurrentEdgePropagation(0);
    this.recordAllChannels(this.timePs);
    this.checkAssertions('settled');
  }

  private buildNetlist(): void {
    this.nets = [];
    this.endpointToNet.clear();

    const parent = new Map<string, string>();
    const wireNamesByNode = new Map<string, Set<string>>();

    const keyOf = (ep: { componentId: string; pinId: string }) => `${ep.componentId}:${ep.pinId}`;

    // Register all component pins
    for (const comp of this.components) {
      const pins = getComponentPins(comp, this.deviceId, this.compiledModel);
      for (const p of pins) {
        const k = `${comp.id}:${p.id}`;
        parent.set(k, k);
      }
    }

    const find = (x: string): string => {
      if (!parent.has(x)) parent.set(x, x);
      let cur = x;
      while (parent.get(cur) !== cur) {
        cur = parent.get(cur)!;
      }
      let p = x;
      while (p !== cur) {
        const nxt = parent.get(p)!;
        parent.set(p, cur);
        p = nxt;
      }
      return cur;
    };

    const union = (a: string, b: string) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent.set(rb, ra);
    };

    for (const w of this.wires) {
      const kf = keyOf(w.from);
      const kt = keyOf(w.to);
      union(kf, kt);
      if (!wireNamesByNode.has(kf)) wireNamesByNode.set(kf, new Set());
      if (!wireNamesByNode.has(kt)) wireNamesByNode.set(kt, new Set());
      wireNamesByNode.get(kf)!.add(w.name);
      wireNamesByNode.get(kt)!.add(w.name);
    }

    const groups = new Map<string, { endpoints: string[]; names: Set<string> }>();
    for (const k of parent.keys()) {
      const root = find(k);
      if (!groups.has(root)) groups.set(root, { endpoints: [], names: new Set() });
      const g = groups.get(root)!;
      g.endpoints.push(k);
      const wn = wireNamesByNode.get(k);
      if (wn) {
        for (const n of wn) g.names.add(n);
      }
    }

    let netIdx = 0;
    for (const [, g] of groups.entries()) {
      const names = Array.from(g.names);
      const netName = names[0] ?? `net_${netIdx}`;
      const net: Net = {
        id: `net_${netIdx++}`,
        name: netName,
        endpoints: g.endpoints.map((ep) => {
          const [componentId, pinId] = ep.split(':');
          return { componentId, pinId };
        }),
        wireNames: names,
        value: 'X',
      };
      this.nets.push(net);
      for (const ep of g.endpoints) {
        this.endpointToNet.set(ep, net);
      }
    }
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
          const width = clampWidth(Number(comp.props.width ?? 4), 1, 16);
          const hexStr = String(comp.props.valueHex ?? '0');
          const num = parseInt(hexStr, 16) || 0;
          for (let b = 0; b < width; b++) {
            const bit: LogicValue = ((num >> b) & 1) === 1 ? '1' : '0';
            this.drivers.set(`${comp.id}:B${b}`, bit);
          }
          this.hexSeqCursor.set(comp.id, 0);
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
          // Initialize GAL/CPLD register flip-flops to unasserted physical state
          const qArr: LogicValue[] = new Array(chipProfile.olmcs.length).fill('0');
          const combArr: LogicValue[] = new Array(chipProfile.olmcs.length).fill('0');
          const mcClkArr: LogicValue[] = new Array(chipProfile.olmcs.length).fill('X');
          if (eff.compiledModel) {
            for (const o of eff.compiledModel.olmcs) {
              // Unasserted initial Q: physical HIGH if invertOutput (active-low), LOW if active-high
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
    // Schedule first clock transitions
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
    // Schedule time-based test stimulus steps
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
    // Binary insertion keeping earliest timePs (and lowest seq) at index 0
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

  private resolveAllNets(atTimePs: number): Set<Net> {
    const changedNets = new Set<Net>();
    for (const net of this.nets) {
      let hasZero = false;
      let hasOne = false;
      let hasUnknown = false;
      let hasHiZ = false;

      for (const ep of net.endpoints) {
        const epKey = `${ep.componentId}:${ep.pinId}`;
        const drv = this.drivers.get(epKey);
        if (!drv) continue;
        if (drv === 'Z') {
          hasHiZ = true;
          continue;
        }
        if (drv === '0') hasZero = true;
        else if (drv === '1') hasOne = true;
        else if (drv === 'X') hasUnknown = true;
      }

      let resolved: LogicValue = 'Z';
      if (hasZero && hasOne) {
        resolved = 'X';
        // Log contention once per conflict state
        const existing = this.violations.some(
          (v) => v.kind === 'contention' && v.timePs === atTimePs && v.signalName === net.name
        );
        if (!existing) {
          this.violations.push({
            id: `cont_${atTimePs}_${net.id}`,
            timePs: atTimePs,
            cycle: this.cycleCount,
            kind: 'contention',
            signalName: net.name,
            message: `Konflikt budičů (0 vs 1) na síti '${net.name}' v čase ${this.formatTime(atTimePs)}.`,
          });
        }
      } else if (hasUnknown) {
        resolved = 'X';
      } else if (hasOne) {
        resolved = '1';
      } else if (hasZero) {
        resolved = '0';
      } else {
        // Actively driven Hi-Z or multi-endpoint floating net resolves to 'Z'; single unconnected input resolves to 'X'
        resolved = hasHiZ || net.endpoints.length > 1 ? 'Z' : 'X';
      }

      if (net.value !== resolved) {
        net.value = resolved;
        changedNets.add(net);
        for (const ep of net.endpoints) {
          const epKey = `${ep.componentId}:${ep.pinId}`;
          const prevPin = this.pinStates.get(epKey);
          if (prevPin !== resolved) {
            this.pinStates.set(epKey, resolved);
            // Track GAL input change timestamps for setup/hold checks
            if (ep.componentId.startsWith('gal') || this.components.some((c) => c.id === ep.componentId && c.type === 'gal_chip')) {
              this.galInputChangeTime.set(epKey, atTimePs);
            }
          }
        }
      } else {
        // Ensure pinStates populated on first pass
        for (const ep of net.endpoints) {
          const epKey = `${ep.componentId}:${ep.pinId}`;
          if (!this.pinStates.has(epKey)) {
            this.pinStates.set(epKey, resolved);
          }
        }
      }
    }
    return changedNets;
  }

  private getPinReadValue(compId: string, pinId: string): LogicValue {
    const val = this.pinStates.get(`${compId}:${pinId}`);
    if (!val || val === 'Z') return 'X'; // Unconnected or Hi-Z input is NEVER treated as 0!
    return val;
  }

  private evalRow4State(
    row: boolean[],
    columnSources: CompiledGalModel['columnSources'],
    galComp: VirtualComponent,
    model: CompiledGalModel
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
          const qArr = this.galRegQ.get(galComp.id);
          colVal = qArr?.[col.olmcIndex] ?? 'X';
        } else {
          colVal = this.getPinReadValue(galComp.id, String(col.pin));
        }
      } else {
        colVal = this.getPinReadValue(galComp.id, String(col.pin));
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

  private evalSop4State(
    rows: boolean[][],
    rowActive: boolean[],
    columnSources: CompiledGalModel['columnSources'],
    galComp: VirtualComponent,
    model: CompiledGalModel
  ): LogicValue {
    let anyUnknown = false;
    for (let i = 0; i < rows.length; i++) {
      if (!rowActive[i]) continue;
      const rVal = this.evalRow4State(rows[i], columnSources, galComp, model);
      if (rVal === '1') return '1'; // Short-circuit OR true!
      if (rVal === 'X') anyUnknown = true;
    }
    return anyUnknown ? 'X' : '0';
  }

  private evalCpldTerms4State(
    terms: ProductTerm[],
    galComp: VirtualComponent,
    model: CompiledGalModel,
    combOverride?: LogicValue[]
  ): LogicValue {
    let anyTermUnknown = false;
    const qArr = this.galRegQ.get(galComp.id);
    const combArr = combOverride ?? this.galCombVal.get(galComp.id);

    for (const term of terms) {
      let termUnknown = false;
      let termFalse = false;
      for (const [key, needHigh] of Object.entries(term.literals)) {
        let val: LogicValue = 'X';
        if (key.startsWith('pin:')) {
          val = this.getPinReadValue(galComp.id, key.slice(4));
        } else if (key.startsWith('mc:')) {
          const mcIdx = parseInt(key.slice(3), 10);
          const mcModel = model.olmcs[mcIdx];
          if (mcModel?.mode === 'registered') {
            val = qArr?.[mcIdx] ?? 'X';
          } else if (mcModel?.isBuriedNode || mcModel?.pin === 0) {
            val = combArr?.[mcIdx] ?? 'X';
          } else if (mcModel && mcModel.pin > 0) {
            val = this.getPinReadValue(galComp.id, String(mcModel.pin));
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

  private evaluateCpldChip(
    comp: VirtualComponent,
    model: CompiledGalModel,
    effDeviceId: DeviceId,
    speedGrade: string | undefined,
    atTimePs: number
  ): void {
    const profile = getDeviceProfile(effDeviceId, speedGrade ?? this.speedGrade);
    const tPD = this.mode === 'timing' ? profile.timing.tPD_ps : 0;
    const tCO = this.mode === 'timing' ? profile.timing.tCO_ps : 0;
    const tOE = this.mode === 'timing' ? profile.timing.tOE_ps : 0;
    const tAR = this.mode === 'timing' ? Math.max(1, profile.timing.tAR_ps) : 0;
    const defaultClkPin = effDeviceId === 'ATF1504AS' ? '43' : '83';

    const qArr = this.galRegQ.get(comp.id) ?? [];
    const combArr = this.galCombVal.get(comp.id) ?? new Array<LogicValue>(model.olmcs.length).fill('0');
    const prevCkArr = this.galMcPrevClk.get(comp.id) ?? new Array<LogicValue>(model.olmcs.length).fill('X');
    this.galCombVal.set(comp.id, combArr);
    this.galMcPrevClk.set(comp.id, prevCkArr);

    // 1. Fixed-point settle combinational buried NODEs first so downstream outputs/FFs see updated node values
    const combNodes = model.olmcs.filter(
      (m) => (m.isBuriedNode || m.pin === 0) && (m.mode === 'combinational' || m.mode === 'tristate_comb')
    );
    for (let iter = 0; iter <= Math.min(16, combNodes.length); iter++) {
      let changed = false;
      for (const mc of combNodes) {
        const raw = this.evalCpldTerms4State(mc.cpldTerms?.dataTerms ?? [], comp, model, combArr);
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
          oeVal = this.evalCpldTerms4State(
            mc.cpldTerms?.oeTerms ?? [{ literals: {} }],
            comp,
            model,
            combArr
          );
        }
      }

      if (mc.mode === 'registered') {
        const arVal = mc.cpldTerms?.arTerms
          ? this.evalCpldTerms4State(mc.cpldTerms.arTerms, comp, model, combArr)
          : '0';
        const apVal = mc.cpldTerms?.apTerms
          ? this.evalCpldTerms4State(mc.cpldTerms.apTerms, comp, model, combArr)
          : '0';
        const ckVal = mc.cpldTerms?.ckTerms
          ? this.evalCpldTerms4State(mc.cpldTerms.ckTerms, comp, model, combArr)
          : this.getPinReadValue(comp.id, defaultClkPin);

        const prevCk = prevCkArr[mc.olmcIndex] ?? 'X';
        prevCkArr[mc.olmcIndex] = ckVal;
        const isRisingEdge = prevCk === '0' && ckVal === '1';
        const isAmbiguousClock =
          (prevCk === '0' && ckVal === 'X') || (prevCk === 'X' && ckVal === '1');

        // Setup timing check on data/CE input pins when rising edge occurs
        if (this.mode === 'timing' && isRisingEdge) {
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
              const chgTime = this.galInputChangeTime.get(`${comp.id}:${pinNumStr}`);
              if (chgTime !== undefined && atTimePs - chgTime < profile.timing.tSU_ps && atTimePs - chgTime > 0) {
                const pName = model.pinNames[Number(pinNumStr)] ?? `PIN${pinNumStr}`;
                this.violations.push({
                  id: `tsu_${atTimePs}_${comp.id}_${pinNumStr}_${mc.olmcIndex}`,
                  timePs: atTimePs,
                  cycle: this.cycleCount,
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
            this.pushEvent({
              timePs: atTimePs + tAR,
              kind: 'gal_q_update',
              targetId: `${comp.id}:${mc.olmcIndex}`,
              payload: { pin: mc.pin, value: resetVal, oeVal, isBuriedNode: mc.isBuriedNode },
            });
          }
        } else if (apVal === '1') {
          const presetVal: LogicValue = mc.invertOutput ? '0' : '1';
          if (qArr[mc.olmcIndex] !== presetVal) {
            this.pushEvent({
              timePs: atTimePs + tAR,
              kind: 'gal_q_update',
              targetId: `${comp.id}:${mc.olmcIndex}`,
              payload: { pin: mc.pin, value: presetVal, oeVal, isBuriedNode: mc.isBuriedNode },
            });
          }
        } else if (isRisingEdge) {
          const ceVal = mc.cpldTerms?.ceTerms
            ? this.evalCpldTerms4State(mc.cpldTerms.ceTerms, comp, model, combArr)
            : '1';
          let nextQ: LogicValue | null = null;
          if (ceVal === '1') {
            const dOrT = this.evalCpldTerms4State(
              mc.cpldTerms?.dataTerms ?? [],
              comp,
              model,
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
            this.pushEvent({
              timePs: atTimePs + tCO,
              kind: 'gal_q_update',
              targetId: `${comp.id}:${mc.olmcIndex}`,
              payload: { pin: mc.pin, value: nextQ, oeVal, isBuriedNode: mc.isBuriedNode },
            });
          }
        } else if (isAmbiguousClock && this.timePs > 0) {
          this.pushEvent({
            timePs: atTimePs + tCO,
            kind: 'gal_q_update',
            targetId: `${comp.id}:${mc.olmcIndex}`,
            payload: { pin: mc.pin, value: 'X', oeVal, isBuriedNode: mc.isBuriedNode },
          });
        }

        if (!mc.isBuriedNode && mc.pin > 0) {
          const curQ = qArr[mc.olmcIndex] ?? 'X';
          const outDriver: LogicValue = oeVal === '1' ? curQ : oeVal === '0' ? 'Z' : 'X';
          this.scheduleDriverUpdate(
            atTimePs + (oeVal !== '1' ? tOE : 0),
            `${comp.id}:${mc.pin}`,
            outDriver
          );
        }
      } else if (!mc.isBuriedNode && mc.pin > 0) {
        const dataSop = this.evalCpldTerms4State(
          mc.cpldTerms?.dataTerms ?? [],
          comp,
          model,
          combArr
        );
        let pinLogic: LogicValue = 'X';
        if (dataSop === '0' || dataSop === '1') {
          pinLogic = mc.invertOutput ? (dataSop === '1' ? '0' : '1') : dataSop;
        }
        combArr[mc.olmcIndex] = pinLogic;
        const outDriver: LogicValue = oeVal === '1' ? pinLogic : oeVal === '0' ? 'Z' : 'X';
        this.scheduleDriverUpdate(atTimePs + tPD, `${comp.id}:${mc.pin}`, outDriver);
      }
    }
  }

  private evaluateAllLogicComponents(atTimePs: number): void {
    for (const comp of this.components) {
      if (comp.type === 'binary_counter') {
        const width = clampWidth(Number(comp.props.width ?? 4), 1, 8);
        const clk = this.getPinReadValue(comp.id, 'CLK');
        const rst = this.getPinReadValue(comp.id, 'RST');
        const en = this.pinStates.get(`${comp.id}:EN`) === 'Z' ? '1' : this.getPinReadValue(comp.id, 'EN');
        const prevClk = this.counterPrevClk.get(comp.id) ?? 'X';
        this.counterPrevClk.set(comp.id, clk);

        let val = this.counterValues.get(comp.id) ?? 0;
        let updated = false;
        if (rst === '1') {
          val = 0;
          updated = true;
        } else if (prevClk === '0' && clk === '1' && en !== '0') {
          val = (val + 1) % (1 << width);
          updated = true;
        }
        if (updated) {
          this.counterValues.set(comp.id, val);
          for (let b = 0; b < width; b++) {
            const bit: LogicValue = ((val >> b) & 1) === 1 ? '1' : '0';
            this.scheduleDriverUpdate(atTimePs + (this.mode === 'timing' ? 8000 : 0), `${comp.id}:Q${b}`, bit);
          }
        }
      } else if (comp.type === 'ic_74xx') {
        const icId = String(comp.props.icId ?? '74HCT00');
        const icProfile = getIc74xxProfile(icId);
        const delayTpd = this.mode === 'timing' ? icProfile.tPD_ps : 0;
        const delayToe = this.mode === 'timing' && icProfile.tOE_ps > 0 ? icProfile.tOE_ps : delayTpd;

        if (icId === '74HCT74') {
          const qPair = this.ic74State.get(comp.id) ?? ['0', '0'];
          const prevClks = this.ic74PrevClk.get(comp.id) ?? ['X', 'X'];
          const units = [
            { idx: 0, clr: 1, d: 2, clk: 3, pre: 4, qPin: 5, qBarPin: 6 },
            { idx: 1, clr: 13, d: 12, clk: 11, pre: 10, qPin: 9, qBarPin: 8 },
          ] as const;
          for (const u of units) {
            const clr = this.getPinReadValue(comp.id, String(u.clr));
            const pre = this.getPinReadValue(comp.id, String(u.pre));
            const clk = this.getPinReadValue(comp.id, String(u.clk));
            const dVal = this.getPinReadValue(comp.id, String(u.d));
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
            } else if (((prevClk === '0' && clk === 'X') || (prevClk === 'X' && clk === '1')) && this.timePs > 0) {
              qOut = 'X';
              qBarOut = 'X';
              qPair[u.idx] = 'X';
            }
            this.scheduleDriverUpdate(atTimePs + delayTpd, `${comp.id}:${u.qPin}`, qOut);
            this.scheduleDriverUpdate(atTimePs + delayTpd, `${comp.id}:${u.qBarPin}`, qBarOut);
          }
          this.ic74State.set(comp.id, qPair);
          this.ic74PrevClk.set(comp.id, prevClks);
        } else if (icId === '74HCT161') {
          const mr = this.getPinReadValue(comp.id, '1');
          const cp = this.getPinReadValue(comp.id, '2');
          const pe = this.getPinReadValue(comp.id, '9');
          const cep = this.getPinReadValue(comp.id, '7');
          const cet = this.getPinReadValue(comp.id, '10');
          const prevCp = this.ic161PrevClk.get(comp.id) ?? 'X';
          this.ic161PrevClk.set(comp.id, cp);

          let val = this.ic161Val.get(comp.id) ?? 0;
          if (mr === '0') {
            val = 0;
          } else if (prevCp === '0' && cp === '1') {
            if (pe === '0') {
              const d0 = this.getPinReadValue(comp.id, '3') === '1' ? 1 : 0;
              const d1 = this.getPinReadValue(comp.id, '4') === '1' ? 2 : 0;
              const d2 = this.getPinReadValue(comp.id, '5') === '1' ? 4 : 0;
              const d3 = this.getPinReadValue(comp.id, '6') === '1' ? 8 : 0;
              val = d0 | d1 | d2 | d3;
            } else if (cep === '1' && cet === '1') {
              val = (val + 1) & 0xf;
            }
          }
          this.ic161Val.set(comp.id, val);
          const qPins = [14, 13, 12, 11];
          for (let b = 0; b < 4; b++) {
            const bit: LogicValue = ((val >> b) & 1) === 1 ? '1' : '0';
            this.scheduleDriverUpdate(atTimePs + delayTpd, `${comp.id}:${qPins[b]}`, bit);
          }
          const tc: LogicValue =
            val === 15 && cet === '1' ? '1' : val === 15 && (cet === 'X' || cet === 'Z') ? 'X' : '0';
          this.scheduleDriverUpdate(atTimePs + delayTpd, `${comp.id}:15`, tc);
        } else if (icId === '74HCT573') {
          const oe = this.getPinReadValue(comp.id, '1');
          const le = this.getPinReadValue(comp.id, '11');
          const latches = this.ic573Latch.get(comp.id) ?? new Array<LogicValue>(8).fill('0');
          for (let b = 0; b < 8; b++) {
            if (le === '1') {
              const dVal = this.getPinReadValue(comp.id, String(2 + b));
              latches[b] = dVal === 'Z' ? 'X' : dVal;
            } else if (le === 'X' && this.timePs > 0) {
              const dVal = this.getPinReadValue(comp.id, String(2 + b));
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
            this.scheduleDriverUpdate(atTimePs + outDelay, `${comp.id}:${19 - b}`, outVal);
          }
          this.ic573Latch.set(comp.id, latches);
        } else {
          for (const rule of icProfile.outputs) {
            const { value, isOeTransition } = evalIcOutputRule(rule, (pinNum) =>
              this.getPinReadValue(comp.id, String(pinNum))
            );
            const delay =
              this.mode === 'timing'
                ? isOeTransition && icProfile.tOE_ps > 0
                  ? icProfile.tOE_ps
                  : icProfile.tPD_ps
                : 0;
            this.scheduleDriverUpdate(atTimePs + delay, `${comp.id}:${rule.outputPin}`, value);
          }
        }
      } else if (
        comp.type === 'gate_and' ||
        comp.type === 'gate_or' ||
        comp.type === 'gate_nand' ||
        comp.type === 'gate_nor' ||
        comp.type === 'gate_xor' ||
        comp.type === 'gate_not'
      ) {
        const opMap = {
          gate_and: 'AND',
          gate_or: 'OR',
          gate_nand: 'NAND',
          gate_nor: 'NOR',
          gate_xor: 'XOR',
          gate_not: 'NOT',
        } as const;
        const op = opMap[comp.type];
        const a = this.getPinReadValue(comp.id, 'A');
        const inputs = op === 'NOT' ? [a] : [a, this.getPinReadValue(comp.id, 'B')];
        const outVal = evalLogicGate4State(op, inputs);
        const delay = this.mode === 'timing' ? Number(comp.props.tPD_ps ?? 8000) : 0;
        this.scheduleDriverUpdate(atTimePs + delay, `${comp.id}:Y`, outVal);
      } else if (comp.type === 'gate_dff') {
        const clk = this.getPinReadValue(comp.id, 'CLK');
        const d = this.getPinReadValue(comp.id, 'D');
        const prevClk = this.dffPrevClk.get(comp.id) ?? 'X';
        this.dffPrevClk.set(comp.id, clk);
        if (prevClk === '0' && clk === '1') {
          const nextQ: LogicValue = d === '0' || d === '1' ? d : 'X';
          const delay = this.mode === 'timing' ? Number(comp.props.tCO_ps ?? 10000) : 0;
          this.scheduleDriverUpdate(atTimePs + delay, `${comp.id}:Q`, nextQ);
        } else if (((prevClk === '0' && clk === 'X') || (prevClk === 'X' && clk === '1')) && this.timePs > 0) {
          const delay = this.mode === 'timing' ? Number(comp.props.tCO_ps ?? 10000) : 0;
          this.scheduleDriverUpdate(atTimePs + delay, `${comp.id}:Q`, 'X');
        }
      } else if (comp.type === 'gal_chip') {
        const eff = getEffectiveGalConfig(comp, this.deviceId, this.compiledModel);
        if (!eff.compiledModel) continue;
        const model = eff.compiledModel;
        if (model.isCpld) {
          this.evaluateCpldChip(comp, model, eff.deviceId, eff.speedGrade, atTimePs);
          continue;
        }
        const profile = getDeviceProfile(eff.deviceId, eff.speedGrade ?? this.speedGrade);
        const tPD = this.mode === 'timing' ? profile.timing.tPD_ps : 0;
        const tCO = this.mode === 'timing' ? profile.timing.tCO_ps : 0;
        const tOE = this.mode === 'timing' ? profile.timing.tOE_ps : 0;
        const tAR = this.mode === 'timing' ? Math.max(1, profile.timing.tAR_ps) : 0;

        const clk = this.getPinReadValue(comp.id, '1');
        const prevClk = this.galPrevClk.get(comp.id) ?? 'X';
        this.galPrevClk.set(comp.id, clk);

        const isRisingEdge = prevClk === '0' && clk === '1';
        const isAmbiguousClock =
          (prevClk === '0' && clk === 'X') || (prevClk === 'X' && clk === '1');

        const arVal =
          model.arRows.length > 0
            ? this.evalSop4State(model.arRows, model.arRowActive, model.columnSources, comp, model)
            : '0';
        const spVal =
          model.spRows.length > 0
            ? this.evalSop4State(model.spRows, model.spRowActive, model.columnSources, comp, model)
            : '0';

        // Check minimum clock pulse width if in timing mode
        if (this.mode === 'timing' && (isRisingEdge || (prevClk === '1' && clk === '0'))) {
          const prevEdge = this.galLastClkEdgeTime.get(comp.id);
          if (prevEdge !== undefined && atTimePs - prevEdge > 0 && atTimePs - prevEdge < profile.timing.tW_ps) {
            this.violations.push({
              id: `tw_${atTimePs}_${comp.id}`,
              timePs: atTimePs,
              cycle: this.cycleCount,
              kind: 'timing',
              signalName: 'CLK',
              message: `Impulz hodin (${((atTimePs - prevEdge) / 1000).toFixed(2)} ns) je kratší než minimální tW (${(profile.timing.tW_ps / 1000).toFixed(2)} ns).`,
            });
          }
          this.galLastClkEdgeTime.set(comp.id, atTimePs);
        }

        // Check setup time violation on rising edge in timing mode
        if (this.mode === 'timing' && isRisingEdge) {
          for (const col of model.columnSources) {
            if (col.kind === 'pin' && col.pin !== 1) {
              const chgTime = this.galInputChangeTime.get(`${comp.id}:${col.pin}`);
              if (chgTime !== undefined && atTimePs - chgTime < profile.timing.tSU_ps && atTimePs - chgTime > 0) {
                const pName = model.pinNames[col.pin] ?? `PIN${col.pin}`;
                this.violations.push({
                  id: `tsu_${atTimePs}_${comp.id}_${col.pin}`,
                  timePs: atTimePs,
                  cycle: this.cycleCount,
                  kind: 'timing',
                  signalName: pName,
                  message: `Porušení setup času (tSU) na vstupu '${pName}': změna ${((atTimePs - chgTime) / 1000).toFixed(2)} ns před hranou CLK (vyžadováno ${(profile.timing.tSU_ps / 1000).toFixed(2)} ns).`,
                });
              }
            }
          }
        }

        const qArr = this.galRegQ.get(comp.id) ?? [];

        for (const olmc of model.olmcs) {
          if (olmc.mode === 'unused' || olmc.mode === 'input') continue;

          // Evaluate OE
          let oeVal: LogicValue = '0';
          if (olmc.oeMode === 'always_on') {
            oeVal = '1';
          } else if (olmc.oeMode === 'always_off') {
            oeVal = '0';
          } else if (olmc.oeMode === 'global_pin11') {
            const globalOePin = eff.deviceId === 'GAL20V8D' ? '13' : '11';
            const pOe = this.getPinReadValue(comp.id, globalOePin);
            oeVal = pOe === '0' ? '1' : pOe === '1' ? '0' : 'X'; // Active low /OE
          } else {
            oeVal = this.evalSop4State(olmc.oeRows, olmc.oeRowActive, model.columnSources, comp, model);
          }

          if (olmc.mode === 'registered') {
            // Handle AR (asynchronous reset)
            if (arVal === '1') {
              const resetPinVal: LogicValue = olmc.invertOutput ? '1' : '0';
              if (qArr[olmc.olmcIndex] !== resetPinVal) {
                this.pushEvent({
                  timePs: atTimePs + tAR,
                  kind: 'gal_q_update',
                  targetId: `${comp.id}:${olmc.olmcIndex}`,
                  payload: { pin: olmc.pin, value: resetPinVal, oeVal },
                });
              }
            } else if (isRisingEdge) {
              let nextQ: LogicValue;
              if (spVal === '1') {
                nextQ = olmc.invertOutput ? '0' : '1';
              } else {
                const dSop = this.evalSop4State(
                  olmc.dataRows,
                  olmc.dataRowActive,
                  model.columnSources,
                  comp,
                  model
                );
                if (dSop === 'X') nextQ = 'X';
                else nextQ = olmc.invertOutput ? (dSop === '1' ? '0' : '1') : dSop;
              }
              this.pushEvent({
                timePs: atTimePs + tCO,
                kind: 'gal_q_update',
                targetId: `${comp.id}:${olmc.olmcIndex}`,
                payload: { pin: olmc.pin, value: nextQ, oeVal },
              });
            } else if (isAmbiguousClock && this.timePs > 0) {
              this.pushEvent({
                timePs: atTimePs + tCO,
                kind: 'gal_q_update',
                targetId: `${comp.id}:${olmc.olmcIndex}`,
                payload: { pin: olmc.pin, value: 'X', oeVal },
              });
            }

            // Update output driver for current Q & OE
            const curQ = qArr[olmc.olmcIndex] ?? 'X';
            const outDriver: LogicValue = oeVal === '1' ? curQ : oeVal === '0' ? 'Z' : 'X';
            this.scheduleDriverUpdate(atTimePs + (oeVal !== '1' ? tOE : 0), `${comp.id}:${olmc.pin}`, outDriver);
          } else {
            // Combinational / Tristate combinational
            const dataSop = this.evalSop4State(
              olmc.dataRows,
              olmc.dataRowActive,
              model.columnSources,
              comp,
              model
            );
            let pinLogic: LogicValue = 'X';
            if (dataSop === '0' || dataSop === '1') {
              pinLogic = olmc.invertOutput ? (dataSop === '1' ? '0' : '1') : dataSop;
            }
            const outDriver: LogicValue = oeVal === '1' ? pinLogic : oeVal === '0' ? 'Z' : 'X';
            this.scheduleDriverUpdate(atTimePs + tPD, `${comp.id}:${olmc.pin}`, outDriver);
          }
        }
      }
    }
  }

  private scheduleDriverUpdate(timePs: number, driverKey: string, value: LogicValue): void {
    const existing = this.drivers.get(driverKey);
    // Avoid redundant scheduling if identical event already queued or value unchanged and no pending override
    const pendingSame = this.eventQueue.some(
      (e) => e.kind === 'driver_update' && e.targetId === driverKey && e.timePs >= timePs && e.payload === value
    );
    if (pendingSame) return;
    if (existing === value && !this.eventQueue.some((e) => e.kind === 'driver_update' && e.targetId === driverKey)) {
      return;
    }

    // Inertial delay filter in timing mode: cancel pending later/same-key updates that would be swallowed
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
        const changed = this.resolveAllNets(batchTime);
        if (changed.size > 0 || batch.some((e) => e.kind === 'clock_tick' || e.kind === 'gal_q_update')) {
          this.evaluateAllLogicComponents(batchTime);
        }
      } else {
        this.resolveAllNets(batchTime);
      }

      this.recordAllChannels(batchTime);
      this.checkAssertions('always');
    }
    this.timePs = Math.max(this.timePs, targetTimePs);
  }

  private advanceClockTriggeredComponents(): void {
    for (const comp of this.components) {
      if (comp.type === 'hex_generator' && Array.isArray(comp.props.sequence) && comp.props.sequence.length > 0 && comp.props.autoSequence) {
        const seq = comp.props.sequence as string[];
        const cursor = ((this.hexSeqCursor.get(comp.id) ?? 0) + 1) % seq.length;
        this.hexSeqCursor.set(comp.id, cursor);
        this.setHexGeneratorValue(comp.id, seq[cursor]);
      }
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
    this.resolveAllNets(this.timePs);
    this.evaluateAllLogicComponents(this.timePs);
    this.processEventsAtTime(this.timePs);
    this.recordAllChannels(this.timePs);
    if (checkSettled) this.checkAssertions('settled');
  }

  public setHexGeneratorValue(componentId: string, hexStr: string, checkSettled = true): void {
    const comp = this.components.find((c) => c.id === componentId);
    if (!comp) return;
    const width = clampWidth(Number(comp.props.width ?? 4), 1, 16);
    const clean = hexStr.replace(/^0x/i, '').trim() || '0';
    comp.props.valueHex = clean.toUpperCase();
    const num = parseInt(clean, 16) || 0;
    for (let b = 0; b < width; b++) {
      const bit: LogicValue = ((num >> b) & 1) === 1 ? '1' : '0';
      this.drivers.set(`${comp.id}:B${b}`, bit);
    }
    this.resolveAllNets(this.timePs);
    this.evaluateAllLogicComponents(this.timePs);
    this.processEventsAtTime(this.timePs);
    this.recordAllChannels(this.timePs);
    if (checkSettled) this.checkAssertions('settled');
  }

  public setDipSwitchBit(componentId: string, bitIndex: number, value: '0' | '1', checkSettled = true): void {
    const comp = this.components.find((c) => c.id === componentId);
    if (!comp || comp.type !== 'dip_switch') return;
    const cfg = getDipSwitchConfig(comp.props);
    if (bitIndex < 0 || bitIndex >= cfg.width) return;
    const nextValues = [...cfg.values];
    nextValues[bitIndex] = value;
    comp.props.values = nextValues;
    this.drivers.set(`${comp.id}:D${bitIndex}`, value);
    this.resolveAllNets(this.timePs);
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
    let durationPs = val * 1000; // ns to ps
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
    this.resolveAllNets(this.timePs);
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
    // Also record GAL/CPLD pin names and buried NODEs directly if present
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
            const rawPhys =
              mc.mode === 'registered'
                ? (qArr?.[mc.olmcIndex] ?? 'X')
                : (combArr?.[mc.olmcIndex] ?? 'X');
            const logicalVal: LogicValue =
              rawPhys === 'X' || rawPhys === 'Z'
                ? 'X'
                : mc.invertOutput
                  ? rawPhys === '1'
                    ? '0'
                    : '1'
                  : rawPhys;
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
            const rawPhys =
              mc.mode === 'registered'
                ? (qArr?.[mc.olmcIndex] ?? 'X')
                : (combArr?.[mc.olmcIndex] ?? 'X');
            const logicalVal: LogicValue =
              rawPhys === 'X' || rawPhys === 'Z'
                ? 'X'
                : mc.invertOutput
                  ? rawPhys === '1'
                    ? '0'
                    : '1'
                  : rawPhys;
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

    // Also expose HexGenerator labels as bus values!
    for (const comp of this.components) {
      if (comp.type === 'hex_generator') {
        const width = clampWidth(Number(comp.props.width ?? 4), 1, 16);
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
        // Settle combinational / tCO propagation right after clock edge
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
      // Stop right before the next clock tick if any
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
          const rawPhys =
            mc.mode === 'registered'
              ? (qArr?.[mc.olmcIndex] ?? 'X')
              : (combArr?.[mc.olmcIndex] ?? 'X');
          const logicalVal: LogicValue =
            rawPhys === 'X' || rawPhys === 'Z'
              ? 'X'
              : mc.invertOutput
                ? rawPhys === '1'
                  ? '0'
                  : '1'
                : rawPhys;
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
