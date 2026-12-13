import { useCallback, useEffect, useRef, useState } from 'react';
import { SimulationClient, type SimulationSnapshot } from '../../core/workers/simClient';
import type { CompiledGalModel, LogicValue, ProjectData } from '../../core/types';

interface UseSimulationRunnerParams {
  onViolationFocus: (timePs: number, message: string) => void;
  showToast: (msg: string) => void;
}

export function useSimulationRunner({
  onViolationFocus,
  showToast,
}: UseSimulationRunnerParams) {
  const simClientRef = useRef<SimulationClient | null>(null);
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null);
  const latestSimTimeRef = useRef(0);
  const [isRunning, setIsRunning] = useState(false);
  const [simRunSpeed, setSimRunSpeed] = useState<'auto' | 'half_cycle' | 'fast'>('auto');
  const [runCyclesCount, setRunCyclesCount] = useState(10);
  const [runUntilNs, setRunUntilNs] = useState(2500);

  useEffect(() => {
    simClientRef.current = new SimulationClient();
    return () => {
      simClientRef.current?.dispose();
    };
  }, []);

  const initSimulator = useCallback(
    async (proj: ProjectData, model: CompiledGalModel | null) => {
      if (!simClientRef.current) return;
      const res = await simClientRef.current.init({
        deviceId: proj.deviceId,
        speedGrade: proj.speedGrade,
        compiledModel: model,
        components: proj.components,
        wires: proj.wires,
        buses: proj.buses,
        mode: proj.simulationMode,
        referenceClockId: proj.referenceClockId,
        testSteps: proj.testSteps,
        assertions: proj.assertions,
      });
      setSnapshot(res.snapshot);
      latestSimTimeRef.current = res.snapshot.timePs;
      setIsRunning(false);
    },
    []
  );

  const handleSimStep = useCallback(
    async (
      activeProject: ProjectData | null,
      action:
        | 'reset'
        | 'nextEvent'
        | 'rising'
        | 'falling'
        | 'half'
        | 'full'
        | 'runN'
        | 'runUntil'
    ) => {
      if (!simClientRef.current || !activeProject) return;
      setIsRunning(false);
      let res;
      switch (action) {
        case 'reset':
          res = await simClientRef.current.reset();
          break;
        case 'nextEvent':
          res = await simClientRef.current.stepNextEvent();
          break;
        case 'rising':
          res = await simClientRef.current.stepRisingEdge();
          break;
        case 'falling':
          res = await simClientRef.current.stepFallingEdge();
          break;
        case 'half':
          res = await simClientRef.current.stepHalfCycle();
          break;
        case 'full':
          res = await simClientRef.current.stepFullCycle();
          break;
        case 'runN':
          res = await simClientRef.current.runCycles(runCyclesCount);
          break;
        case 'runUntil':
          res = await simClientRef.current.runUntilTime(runUntilNs * 1000);
          break;
      }
      if (res) {
        latestSimTimeRef.current = res.snapshot.timePs;
        setSnapshot(res.snapshot);
        if (res.haltedOnViolation) {
          const lastV = res.snapshot.violations[res.snapshot.violations.length - 1];
          if (lastV) {
            onViolationFocus(lastV.timePs, lastV.message);
          }
        }
      }
    },
    [runCyclesCount, runUntilNs, onViolationFocus]
  );

  const handleRunTestSequence = useCallback(
    async (
      activeProject: ProjectData | null,
      activeCompiledModel: CompiledGalModel | null,
      cycles: number
    ) => {
      if (!simClientRef.current || !activeProject) return;
      setIsRunning(false);
      await initSimulator(activeProject, activeCompiledModel);
      const res = await simClientRef.current.runCycles(cycles);
      setSnapshot(res.snapshot);
      if (res.haltedOnViolation) {
        const lastV = res.snapshot.violations[res.snapshot.violations.length - 1];
        if (lastV) {
          onViolationFocus(lastV.timePs, lastV.message);
        }
      } else {
        showToast(`Sekvence dokončena (${cycles} cyklů): všechny assertions OK.`);
      }
    },
    [initSimulator, onViolationFocus, showToast]
  );

  const setSimSwitch = useCallback(async (compId: string, val: LogicValue) => {
    if (!simClientRef.current) return;
    const res = await simClientRef.current.setSwitch(compId, val);
    latestSimTimeRef.current = res.snapshot.timePs;
    setSnapshot(res.snapshot);
  }, []);

  const setSimDipBit = useCallback(
    async (compId: string, bitIndex: number, val: '0' | '1') => {
      if (!simClientRef.current) return;
      const res = await simClientRef.current.setDipBit(compId, bitIndex, val);
      latestSimTimeRef.current = res.snapshot.timePs;
      setSnapshot(res.snapshot);
    },
    []
  );

  const triggerSimButton = useCallback(async (compId: string) => {
    if (!simClientRef.current) return;
    const res = await simClientRef.current.triggerButton(compId);
    latestSimTimeRef.current = res.snapshot.timePs;
    setSnapshot(res.snapshot);
  }, []);

  const setSimHex = useCallback(async (compId: string, hexStr: string) => {
    if (!simClientRef.current) return;
    const res = await simClientRef.current.setHex(compId, hexStr);
    latestSimTimeRef.current = res.snapshot.timePs;
    setSnapshot(res.snapshot);
  }, []);

  return {
    simClientRef,
    latestSimTimeRef,
    snapshot,
    setSnapshot,
    isRunning,
    setIsRunning,
    simRunSpeed,
    setSimRunSpeed,
    runCyclesCount,
    setRunCyclesCount,
    runUntilNs,
    setRunUntilNs,
    initSimulator,
    handleSimStep,
    handleRunTestSequence,
    setSimSwitch,
    setSimDipBit,
    triggerSimButton,
    setSimHex,
  };
}

interface UseSimulationRunLoopParams {
  simClientRef: React.MutableRefObject<SimulationClient | null>;
  latestSimTimeRef: React.MutableRefObject<number>;
  isRunning: boolean;
  simRunSpeed: 'auto' | 'half_cycle' | 'fast';
  activeRefClockPeriodPs: number | null;
  setSnapshot: React.Dispatch<React.SetStateAction<SimulationSnapshot | null>>;
  setIsRunning: React.Dispatch<React.SetStateAction<boolean>>;
  onViolationFocus: (timePs: number, message: string) => void;
}

export function useSimulationRunLoop({
  simClientRef,
  latestSimTimeRef,
  isRunning,
  simRunSpeed,
  activeRefClockPeriodPs,
  setSnapshot,
  setIsRunning,
  onViolationFocus,
}: UseSimulationRunLoopParams) {
  useEffect(() => {
    if (!isRunning) return;
    let cancelled = false;
    let rafId = 0;
    let lastTickTs = 0;
    let inFlight = false;

    const tick = async (ts: number) => {
      if (cancelled) return;
      if (lastTickTs === 0) {
        lastTickTs = ts;
      }

      const isSlowRealtime =
        simRunSpeed === 'auto' &&
        activeRefClockPeriodPs !== null &&
        activeRefClockPeriodPs >= 50_000_000_000;

      const minIntervalMs =
        simRunSpeed === 'half_cycle'
          ? 140
          : simRunSpeed === 'auto' && !isSlowRealtime && activeRefClockPeriodPs !== null
            ? 90
            : 50;

      if (!inFlight && ts - lastTickTs >= minIntervalMs) {
        const dtMs = Math.min(200, Math.max(10, ts - lastTickTs));
        lastTickTs = ts;
        if (simClientRef.current) {
          inFlight = true;
          try {
            let res;
            if (simRunSpeed === 'fast') {
              res = await simClientRef.current.runCycles(5);
            } else if (simRunSpeed === 'half_cycle') {
              res = await simClientRef.current.stepHalfCycle();
            } else if (isSlowRealtime) {
              const targetTimePs =
                latestSimTimeRef.current + Math.round(dtMs * 1_000_000_000);
              res = await simClientRef.current.runUntilTime(targetTimePs);
            } else if (activeRefClockPeriodPs !== null) {
              res = await simClientRef.current.stepHalfCycle();
            } else {
              res = await simClientRef.current.runUntilTime(
                latestSimTimeRef.current + 50_000_000
              );
            }
            if (cancelled) return;
            latestSimTimeRef.current = res.snapshot.timePs;
            setSnapshot(res.snapshot);
            if (res.haltedOnViolation) {
              setIsRunning(false);
              const lastV = res.snapshot.violations[res.snapshot.violations.length - 1];
              if (lastV) {
                onViolationFocus(lastV.timePs, lastV.message);
              }
              return;
            }
          } finally {
            inFlight = false;
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [
    isRunning,
    simRunSpeed,
    activeRefClockPeriodPs,
    simClientRef,
    latestSimTimeRef,
    setSnapshot,
    setIsRunning,
    onViolationFocus,
  ]);
}
