import { DigitalSimulationEngine } from '../sim/engine';
import type {
  BusDefinition,
  CompiledGalModel,
  DeviceId,
  LogicValue,
  ProjectData,
  SimulationMode,
  SimulationSnapshot,
  TestAssertion,
  TestStimulusStep,
  VirtualComponent,
  Wire,
} from '../types';

export type WorkerRequest =
  | {
      id: number;
      type: 'init';
      payload: {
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
      };
    }
  | { id: number; type: 'reset' }
  | { id: number; type: 'stepNextEvent' }
  | { id: number; type: 'stepRisingEdge' }
  | { id: number; type: 'stepFallingEdge' }
  | { id: number; type: 'stepHalfCycle' }
  | { id: number; type: 'stepFullCycle' }
  | { id: number; type: 'runCycles'; count: number }
  | { id: number; type: 'runUntilTime'; targetTimePs: number }
  | { id: number; type: 'runUntilCondition'; expression: string; maxCycles?: number }
  | { id: number; type: 'setSwitch'; componentId: string; value: LogicValue }
  | { id: number; type: 'setDipBit'; componentId: string; bitIndex: number; value: '0' | '1' }
  | { id: number; type: 'setHex'; componentId: string; hexStr: string }
  | { id: number; type: 'triggerButton'; componentId: string };

export type WorkerResponse = {
  id: number;
  snapshot: SimulationSnapshot;
  haltedOnViolation?: boolean;
  matched?: boolean;
};

let engine: DigitalSimulationEngine | null = null;

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type === 'init') {
    engine = new DigitalSimulationEngine(msg.payload);
    self.postMessage({ id: msg.id, snapshot: engine.getSnapshot() } satisfies WorkerResponse);
    return;
  }
  if (!engine) return;

  let haltedOnViolation = false;
  let matched: boolean | undefined;

  switch (msg.type) {
    case 'reset':
      engine.reset();
      break;
    case 'stepNextEvent':
      haltedOnViolation = engine.stepNextEvent().haltedOnViolation;
      break;
    case 'stepRisingEdge':
      haltedOnViolation = engine.stepRisingEdge().haltedOnViolation;
      break;
    case 'stepFallingEdge':
      haltedOnViolation = engine.stepFallingEdge().haltedOnViolation;
      break;
    case 'stepHalfCycle':
      haltedOnViolation = engine.stepHalfCycle().haltedOnViolation;
      break;
    case 'stepFullCycle':
      haltedOnViolation = engine.stepFullCycle().haltedOnViolation;
      break;
    case 'runCycles':
      haltedOnViolation = engine.runCycles(msg.count).haltedOnViolation;
      break;
    case 'runUntilTime':
      haltedOnViolation = engine.runUntilTime(msg.targetTimePs).haltedOnViolation;
      break;
    case 'runUntilCondition': {
      const res = engine.runUntilCondition(msg.expression, msg.maxCycles);
      haltedOnViolation = res.haltedOnViolation;
      matched = res.matched;
      break;
    }
    case 'setSwitch':
      engine.setSwitchValue(msg.componentId, msg.value);
      break;
    case 'setDipBit':
      engine.setDipSwitchBit(msg.componentId, msg.bitIndex, msg.value);
      break;
    case 'setHex':
      engine.setHexGeneratorValue(msg.componentId, msg.hexStr);
      break;
    case 'triggerButton':
      engine.triggerButton(msg.componentId);
      break;
  }

  self.postMessage({
    id: msg.id,
    snapshot: engine.getSnapshot(),
    haltedOnViolation,
    matched,
  } satisfies WorkerResponse);
};
