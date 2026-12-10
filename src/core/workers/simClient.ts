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
import type { WorkerRequest, WorkerResponse } from './simWorker';

/**
 * Simulation client that dispatches commands to a dedicated Web Worker in browser environments,
 * with a clean synchronous fallback when Worker is unavailable (e.g. headless tests).
 */
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
type WorkerPayload = DistributiveOmit<WorkerRequest, 'id'>;

export class SimulationClient {
  private worker: Worker | null = null;
  private fallbackEngine: DigitalSimulationEngine | null = null;
  private reqId = 1;
  private pending = new Map<number, (res: WorkerResponse) => void>();

  constructor() {
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./simWorker.ts', import.meta.url), {
          type: 'module',
        });
        this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
          const cb = this.pending.get(e.data.id);
          if (cb) {
            this.pending.delete(e.data.id);
            cb(e.data);
          }
        };
      } catch {
        this.worker = null;
      }
    }
  }

  private send(req: WorkerPayload): Promise<WorkerResponse> {
    const id = this.reqId++;
    if (this.worker) {
      return new Promise((resolve) => {
        this.pending.set(id, resolve);
        this.worker!.postMessage({ ...req, id });
      });
    }

    // Synchronous fallback
    if (req.type === 'init') {
      this.fallbackEngine = new DigitalSimulationEngine(req.payload);
      return Promise.resolve({ id, snapshot: this.fallbackEngine.getSnapshot() });
    }
    if (!this.fallbackEngine) {
      throw new Error('Simulation engine not initialized.');
    }
    let haltedOnViolation = false;
    let matched: boolean | undefined;
    switch (req.type) {
      case 'reset':
        this.fallbackEngine.reset();
        break;
      case 'stepNextEvent':
        haltedOnViolation = this.fallbackEngine.stepNextEvent().haltedOnViolation;
        break;
      case 'stepRisingEdge':
        haltedOnViolation = this.fallbackEngine.stepRisingEdge().haltedOnViolation;
        break;
      case 'stepFallingEdge':
        haltedOnViolation = this.fallbackEngine.stepFallingEdge().haltedOnViolation;
        break;
      case 'stepHalfCycle':
        haltedOnViolation = this.fallbackEngine.stepHalfCycle().haltedOnViolation;
        break;
      case 'stepFullCycle':
        haltedOnViolation = this.fallbackEngine.stepFullCycle().haltedOnViolation;
        break;
      case 'runCycles':
        haltedOnViolation = this.fallbackEngine.runCycles(req.count).haltedOnViolation;
        break;
      case 'runUntilTime':
        haltedOnViolation = this.fallbackEngine.runUntilTime(req.targetTimePs).haltedOnViolation;
        break;
      case 'runUntilCondition': {
        const res = this.fallbackEngine.runUntilCondition(req.expression, req.maxCycles);
        haltedOnViolation = res.haltedOnViolation;
        matched = res.matched;
        break;
      }
      case 'setSwitch':
        this.fallbackEngine.setSwitchValue(req.componentId, req.value);
        break;
      case 'setDipBit':
        this.fallbackEngine.setDipSwitchBit(req.componentId, req.bitIndex, req.value);
        break;
      case 'setHex':
        this.fallbackEngine.setHexGeneratorValue(req.componentId, req.hexStr);
        break;
      case 'triggerButton':
        this.fallbackEngine.triggerButton(req.componentId);
        break;
    }
    return Promise.resolve({
      id,
      snapshot: this.fallbackEngine.getSnapshot(),
      haltedOnViolation,
      matched,
    });
  }

  public init(params: {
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
  }): Promise<WorkerResponse> {
    return this.send({ type: 'init', payload: params });
  }

  public reset(): Promise<WorkerResponse> {
    return this.send({ type: 'reset' });
  }
  public stepNextEvent(): Promise<WorkerResponse> {
    return this.send({ type: 'stepNextEvent' });
  }
  public stepRisingEdge(): Promise<WorkerResponse> {
    return this.send({ type: 'stepRisingEdge' });
  }
  public stepFallingEdge(): Promise<WorkerResponse> {
    return this.send({ type: 'stepFallingEdge' });
  }
  public stepHalfCycle(): Promise<WorkerResponse> {
    return this.send({ type: 'stepHalfCycle' });
  }
  public stepFullCycle(): Promise<WorkerResponse> {
    return this.send({ type: 'stepFullCycle' });
  }
  public runCycles(count: number): Promise<WorkerResponse> {
    return this.send({ type: 'runCycles', count });
  }
  public runUntilTime(targetTimePs: number): Promise<WorkerResponse> {
    return this.send({ type: 'runUntilTime', targetTimePs });
  }
  public runUntilCondition(expression: string, maxCycles = 500): Promise<WorkerResponse> {
    return this.send({ type: 'runUntilCondition', expression, maxCycles });
  }
  public setSwitch(componentId: string, value: LogicValue): Promise<WorkerResponse> {
    return this.send({ type: 'setSwitch', componentId, value });
  }
  public setDipBit(componentId: string, bitIndex: number, value: '0' | '1'): Promise<WorkerResponse> {
    return this.send({ type: 'setDipBit', componentId, bitIndex, value });
  }
  public setHex(componentId: string, hexStr: string): Promise<WorkerResponse> {
    return this.send({ type: 'setHex', componentId, hexStr });
  }
  public triggerButton(componentId: string): Promise<WorkerResponse> {
    return this.send({ type: 'triggerButton', componentId });
  }

  public dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}

export type { SimulationSnapshot };
