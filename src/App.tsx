import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compileCuplProject } from './core/cupl/compiler';
import { IC_74XX_PROFILES } from './core/devices/ic74xx';
import { buildCompiledModelFromJedec, parseJedecText } from './core/jedec/jedec';
import { getDeviceProfile } from './core/devices/profiles';
import {
  checkDeviceSwitchCompatibility,
  createBlankProject,
  deleteProject,
  exportProjectToJson,
  importProjectFromJson,
  loadAllProjects,
  migrateProjectDevice,
  saveProject,
  updateCuplDeviceHeader,
} from './core/project/storage';
import { createExampleProjects } from './core/project/examples';
import { getClockTimingPs } from './core/sim/components';
import { formatTimePs } from './core/sim/exporters';
import { compareOriginalVsSynthesized } from './core/synth/comparator';
import { synthesizeSubgraphToGal } from './core/synth/schematicSynth';
import { SimulationClient, type SimulationSnapshot } from './core/workers/simClient';
import type {
  CompilationOutput,
  ComparisonReport,
  CompiledGalModel,
  DeviceId,
  Diagnostic,
  Ic74xxId,
  LogicValue,
  ProjectData,
  SynthesisResult,
  VirtualComponent,
  VirtualComponentType,
  Wire,
} from './core/types';
import { CuplEditor } from './ui/CuplEditor';
import { VirtualLab } from './ui/VirtualLab';
import { LogicAnalyzer } from './ui/LogicAnalyzer';
import { PinoutView } from './ui/PinoutView';
import { ResourceViewer } from './ui/ResourceViewer';
import { FuseMapView } from './ui/FuseMapView';
import { TestSequencesView } from './ui/TestSequencesView';
import { CompilationReportView } from './ui/CompilationReportView';
import { ComparisonView } from './ui/ComparisonView';
import { PropertyInspector } from './ui/PropertyInspector';
import { ProjectExplorer } from './ui/ProjectExplorer';
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Save,
  Hammer,
  Cpu,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';

type CenterTab =
  | 'editor'
  | 'simulation'
  | 'pinout'
  | 'resources'
  | 'fusemap'
  | 'tests'
  | 'report'
  | 'compare';

type BottomTab = 'analyzer' | 'diagnostics';

interface PaletteEntry {
  key: string;
  type: VirtualComponentType;
  label: string;
  desc: string;
  extraProps?: Record<string, unknown>;
}

const PALETTE_GROUPS: Array<{ title: string; items: PaletteEntry[] }> = [
  {
    title: 'Generátory a sondy',
    items: [
      { key: 'switch', type: 'switch', label: 'Přepínač (0/1/Z)', desc: 'Logický vstup' },
      { key: 'button', type: 'button', label: 'Tlačítko', desc: 'Časovaný impulz' },
      { key: 'clock', type: 'clock', label: 'Hodiny (CLK)', desc: 'Hz / kHz / MHz' },
      { key: 'hex_generator', type: 'hex_generator', label: 'HEX generátor', desc: '1–16 bitů + sekvence' },
      { key: 'binary_counter', type: 'binary_counter', label: 'Binární čítač', desc: 'CLK / EN / RST' },
      { key: 'led', type: 'led', label: 'LED indikátor', desc: 'Aktivní H / L' },
      { key: 'led_bar', type: 'led_bar', label: 'LED Bar', desc: '1–16 pojmenovaných LED' },
      { key: 'hex_display', type: 'hex_display', label: 'HEX displej', desc: 'Hodnota sběrnice' },
      { key: 'logic_probe', type: 'logic_probe', label: 'Logická sonda', desc: '0 / 1 / Z / X' },
      { key: 'constant', type: 'constant', label: 'Konstanta 0/1', desc: 'Pevná úroveň' },
    ],
  },
  {
    title: 'Logická hradla (V2)',
    items: [
      { key: 'gate_and', type: 'gate_and', label: 'AND', desc: '2-vstupové hradlo' },
      { key: 'gate_or', type: 'gate_or', label: 'OR', desc: '2-vstupové hradlo' },
      { key: 'gate_nand', type: 'gate_nand', label: 'NAND', desc: '2-vstupové hradlo' },
      { key: 'gate_nor', type: 'gate_nor', label: 'NOR', desc: '2-vstupové hradlo' },
      { key: 'gate_xor', type: 'gate_xor', label: 'XOR', desc: '2-vstupové hradlo' },
      { key: 'gate_not', type: 'gate_not', label: 'NOT', desc: 'Invertor' },
      { key: 'gate_dff', type: 'gate_dff', label: 'DFF klopný obvod', desc: 'Registrovaný D' },
    ],
  },
  {
    title: 'Standardní obvody 74HCTxx & GAL',
    items: [
      ...(Object.values(IC_74XX_PROFILES).map((ic) => ({
        key: `ic_${ic.id}`,
        type: 'ic_74xx' as VirtualComponentType,
        label: ic.name,
        desc: `${ic.packageType} · ${ic.tPD_ps / 1000}ns`,
        extraProps: { icId: ic.id as Ic74xxId },
      }))),
      { key: 'gal_chip', type: 'gal_chip', label: 'GAL Čip (V2)', desc: 'Další PLD obvod' },
    ],
  },
];

export default function App() {
  const [projects, setProjects] = useState<ProjectData[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectData | null>(null);
  const [compilation, setCompilation] = useState<CompilationOutput | null>(null);
  const [importedJedecModel, setImportedJedecModel] = useState<{
    jedec: NonNullable<ReturnType<typeof parseJedecText>['jedec']>;
    model: CompiledGalModel;
  } | null>(null);
  const [jedecDiagnostics, setJedecDiagnostics] = useState<Diagnostic[]>([]);

  const [centerTab, setCenterTab] = useState<CenterTab>('simulation');
  const [bottomTab, setBottomTab] = useState<BottomTab>('analyzer');

  // Resizable panel dimensions
  const [leftWidth, setLeftWidth] = useState(272);
  const [rightWidth, setRightWidth] = useState(265);
  const [bottomHeight, setBottomHeight] = useState(260);

  const [selectedComponentIds, setSelectedComponentIds] = useState<string[]>([]);
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);
  const [synthesisResult, setSynthesisResult] = useState<SynthesisResult | null>(null);
  const [comparisonReport, setComparisonReport] = useState<ComparisonReport | null>(null);
  const [jumpToLoc, setJumpToLoc] = useState<{ line: number; column: number; nonce: number } | null>(null);
  const [focusAnalyzerTimePs, setFocusAnalyzerTimePs] = useState<number | null>(null);

  // Project save / autosave state
  const [autosaveEnabled, setAutosaveEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('gal_studio_autosave');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [isDirty, setIsDirty] = useState(false);
  const [pendingSwitchProject, setPendingSwitchProject] = useState<ProjectData | null>(null);

  // Simulation state
  const simClientRef = useRef<SimulationClient | null>(null);
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null);
  const latestSimTimeRef = useRef(0);
  const [isRunning, setIsRunning] = useState(false);
  const [simRunSpeed, setSimRunSpeed] = useState<'auto' | 'half_cycle' | 'fast'>('auto');
  const [runCyclesCount, setRunCyclesCount] = useState(10);
  const [runUntilNs, setRunUntilNs] = useState(2500);

  // Modals / notifications
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjName, setNewProjName] = useState('Muj_GAL_Projekt');
  const [newProjDevice, setNewProjDevice] = useState<DeviceId>('GAL22V10D');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [deviceSwitchModal, setDeviceSwitchModal] = useState<{
    target: DeviceId;
    issues: string[];
  } | null>(null);

  const projectJsonInputRef = useRef<HTMLInputElement | null>(null);
  const cuplInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  // Load projects from IndexedDB on startup
  useEffect(() => {
    simClientRef.current = new SimulationClient();
    loadAllProjects().then((list) => {
      setProjects(list);
      // Default to 6502 4MHz example or first project
      const preferred = list.find((p) => p.id === 'example-6502-4mhz') ?? list[0];
      if (preferred) {
        setActiveProject(preferred);
      }
    });
    return () => {
      simClientRef.current?.dispose();
    };
  }, []);

  // Compile active project whenever CUPL or device changes
  const runCompile = useCallback(
    (proj: ProjectData) => {
      const out = compileCuplProject(proj.cuplSource, proj.deviceId);
      setCompilation(out);
      return out;
    },
    []
  );

  // Initialize simulator when active project or compiled model changes
  const activeCompiledModel = useMemo<CompiledGalModel | null>(() => {
    if (!activeProject) return null;
    if (activeProject.simulationSourceMode === 'jedec' && importedJedecModel) {
      return importedJedecModel.model;
    }
    return compilation?.compiledModel ?? null;
  }, [activeProject, compilation, importedJedecModel]);

  const initSimulator = useCallback(
    async (proj: ProjectData, model: CompiledGalModel | null) => {
      if (!simClientRef.current) return;
      const res = await simClientRef.current.init({
        deviceId: proj.deviceId,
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

  // Sync ref clock timing for run loop & analyzer scaling
  const activeRefClockComp = useMemo(() => {
    if (!activeProject) return null;
    const clocks = activeProject.components.filter((c) => c.type === 'clock');
    return clocks.find((c) => c.id === activeProject.referenceClockId) ?? clocks[0] ?? null;
  }, [activeProject]);

  const activeRefClockPeriodPs = useMemo(() => {
    if (!activeRefClockComp) return null;
    return getClockTimingPs(activeRefClockComp.props).periodPs;
  }, [activeRefClockComp]);

  // When switching projects, compile & initialize simulation
  const activeProjectId = activeProject?.id;
  useEffect(() => {
    if (!activeProject) return;
    setIsDirty(false);
    const out = runCompile(activeProject);
    let model = out.compiledModel ?? null;
    if (activeProject.importedJedecText) {
      const parsed = parseJedecText(activeProject.importedJedecText, activeProject.deviceId);
      setJedecDiagnostics(parsed.diagnostics);
      if (parsed.jedec) {
        const jm = buildCompiledModelFromJedec(parsed.jedec);
        setImportedJedecModel({ jedec: parsed.jedec, model: jm });
        if (activeProject.simulationSourceMode === 'jedec') {
          model = jm;
        }
      }
    } else {
      setImportedJedecModel(null);
      setJedecDiagnostics([]);
    }
    initSimulator(activeProject, model);
    setSelectedComponentIds([]);
    setSelectedWireId(null);
    setSynthesisResult(null);
    setComparisonReport(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProjectId]);

  // Persist autosave preference
  useEffect(() => {
    try {
      localStorage.setItem('gal_studio_autosave', String(autosaveEnabled));
    } catch {
      // ignore
    }
  }, [autosaveEnabled]);

  // Debounced autosave to IndexedDB (only when autosaveEnabled and project has unsaved edits)
  useEffect(() => {
    if (!activeProject || !autosaveEnabled || !isDirty) return;
    const timer = setTimeout(async () => {
      await saveProject(activeProject);
      setProjects((prev) =>
        prev.map((p) => (p.id === activeProject.id ? activeProject : p))
      );
      setIsDirty(false);
    }, 600);
    return () => clearTimeout(timer);
  }, [activeProject, autosaveEnabled, isDirty]);

  // Continuous run loop:
  // - In 'auto' mode: clocks <= 20 Hz (e.g. 1 Hz) run 1:1 in real time so every edge visibly ticks;
  //   faster clocks (> 20 Hz) advance 1 half-cycle per ~90ms so 0/1 transitions visibly alternate.
  // - In 'half_cycle': advances 1 half-cycle per ~140ms.
  // - In 'fast': advances 5 full cycles per 50ms.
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
        activeRefClockPeriodPs >= 50_000_000_000; // <= 20 Hz (period >= 50 ms)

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
              // 1:1 wall-clock time: 1 ms real = 1_000_000_000 ps virtual
              const targetTimePs =
                latestSimTimeRef.current + Math.round(dtMs * 1_000_000_000);
              res = await simClientRef.current.runUntilTime(targetTimePs);
            } else if (activeRefClockPeriodPs !== null) {
              res = await simClientRef.current.stepHalfCycle();
            } else {
              // No clock in schematic: advance 50 us per frame so timers/buttons run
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
                setFocusAnalyzerTimePs(lastV.timePs);
                showToast(lastV.message);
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
  }, [isRunning, simRunSpeed, activeRefClockPeriodPs, showToast]);

  const commitActiveEdit = useCallback((updated: ProjectData) => {
    setActiveProject(updated);
    setIsDirty(true);
  }, []);

  const updateProject = (updater: (prev: ProjectData) => ProjectData) => {
    setActiveProject((prev) => (prev ? updater(prev) : prev));
    setIsDirty(true);
  };

  const handleCompileClick = async () => {
    if (!activeProject) return;
    const out = runCompile(activeProject);
    if (out.success && out.compiledModel) {
      const next = { ...activeProject, simulationSourceMode: 'cupl' as const };
      commitActiveEdit(next);
      await initSimulator(next, out.compiledModel);
      showToast(`Kompilace úspěšná (${out.fitResult?.utilization.usedProductTerms ?? 0} PT).`);
    } else {
      setBottomTab('diagnostics');
      showToast('Kompilace selhala — zkontrolujte diagnostiku.');
    }
  };

  const handleManualSave = async () => {
    if (!activeProject) return;
    await saveProject(activeProject);
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? activeProject : p))
    );
    setIsDirty(false);
    showToast(`Projekt '${activeProject.name}' uložen lokálně do IndexedDB.`);
  };

  const handleSelectProject = (target: ProjectData) => {
    if (!activeProject || target.id === activeProject.id) return;
    if (!autosaveEnabled && isDirty) {
      setPendingSwitchProject(target);
      return;
    }
    setActiveProject(target);
  };

  const handleSwitchDevice = (target: DeviceId) => {
    if (!activeProject || activeProject.deviceId === target) return;
    const check = checkDeviceSwitchCompatibility(activeProject, target);
    if (!check.compatible) {
      setDeviceSwitchModal({ target, issues: check.issues });
      return;
    }
    const primaryGal = activeProject.components.find(
      (c) => c.type === 'gal_chip' && typeof c.props.cuplSource !== 'string'
    );
    const updated: ProjectData = {
      ...activeProject,
      deviceId: target,
      cuplSource: updateCuplDeviceHeader(activeProject.cuplSource, target),
      components: activeProject.components.map((c) => {
        if (primaryGal && c.id === primaryGal.id) {
          const updatedLabel = c.label
            .replace(/GAL16V8D|GAL22V10D/g, target)
            .replace(/GAL16V8|GAL22V10/g, target === 'GAL16V8D' ? 'GAL16V8' : 'GAL22V10');
          return { ...c, label: updatedLabel, props: { ...c.props, deviceId: target } };
        }
        return c;
      }),
    };
    commitActiveEdit(updated);
    const out = runCompile(updated);
    initSimulator(updated, out.compiledModel ?? null);
    showToast(`Obvod projektu změněn na ${target}.`);
  };

  const handleConfirmDeviceMigration = (
    mode: 'keep_cupl_strip_bad_wires' | 'reset_to_template'
  ) => {
    if (!activeProject || !deviceSwitchModal) return;
    const migrated = migrateProjectDevice(activeProject, deviceSwitchModal.target, mode);
    commitActiveEdit(migrated);
    setDeviceSwitchModal(null);
    const out = runCompile(migrated);
    if (migrated.importedJedecText === null) {
      setImportedJedecModel(null);
      setJedecDiagnostics([]);
    }
    initSimulator(migrated, out.compiledModel ?? null);
    if (mode === 'keep_cupl_strip_bad_wires') {
      setCenterTab('editor');
      showToast(
        `Přepnuto na ${migrated.deviceId}. Upravte čísla pinů v CUPL a spusťte Compile.`
      );
    } else {
      showToast(`Obvod přepnut na ${migrated.deviceId} s čistou šablonou.`);
    }
  };

  const handleCreateProject = async () => {
    const proj = createBlankProject(newProjName.trim() || 'Nový projekt', newProjDevice);
    await saveProject(proj);
    setProjects((prev) => [...prev, proj]);
    setActiveProject(proj);
    setIsDirty(false);
    setNewProjectOpen(false);
    setCenterTab('editor');
  };

  const handleDuplicateProject = async (source: ProjectData) => {
    const copy: ProjectData = {
      ...JSON.parse(JSON.stringify(source)),
      id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: `${source.name} (kopie)`,
      isExample: false,
      updatedAt: Date.now(),
    };
    await saveProject(copy);
    setProjects((prev) => [...prev, copy]);
    setActiveProject(copy);
    setIsDirty(false);
    showToast(`Vytvořena kopie '${copy.name}'.`);
  };

  const handleDeleteProject = async (id: string) => {
    await deleteProject(id);
    const remaining = projects.filter((p) => p.id !== id);
    if (remaining.length === 0) {
      const examples = createExampleProjects();
      for (const ex of examples) await saveProject(ex);
      setProjects(examples);
      setActiveProject(examples[0]);
      setIsDirty(false);
    } else {
      setProjects(remaining);
      if (activeProject?.id === id) {
        setActiveProject(remaining[0]);
        setIsDirty(false);
      }
    }
  };

  const handleImportJedec = async (rawText: string) => {
    if (!activeProject) return;
    const parsed = parseJedecText(rawText, activeProject.deviceId);
    setJedecDiagnostics(parsed.diagnostics);
    if (!parsed.jedec) {
      setBottomTab('diagnostics');
      showToast('Import JEDEC selhal — zkontrolujte diagnostiku.');
      return;
    }
    const model = buildCompiledModelFromJedec(parsed.jedec);
    setImportedJedecModel({ jedec: parsed.jedec, model });
    const updated: ProjectData = {
      ...activeProject,
      importedJedecText: rawText,
      simulationSourceMode: 'jedec',
    };
    setActiveProject(updated);
    await initSimulator(updated, model);
    showToast('JEDEC importován a připraven k přímé simulaci.');
  };

  const handleSimStep = async (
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
          setFocusAnalyzerTimePs(lastV.timePs);
          showToast(lastV.message);
        }
      }
    }
  };

  const handleRunTestSequence = async (cycles: number) => {
    if (!simClientRef.current || !activeProject) return;
    setIsRunning(false);
    await initSimulator(activeProject, activeCompiledModel);
    const res = await simClientRef.current.runCycles(cycles);
    setSnapshot(res.snapshot);
    if (res.haltedOnViolation) {
      const lastV = res.snapshot.violations[res.snapshot.violations.length - 1];
      if (lastV) {
        setFocusAnalyzerTimePs(lastV.timePs);
        showToast(lastV.message);
      }
    } else {
      showToast(`Sekvence dokončena (${cycles} cyklů): všechny assertions OK.`);
    }
  };

  const handleAddComponent = (
    type: VirtualComponentType,
    x: number,
    y: number,
    extraProps?: Record<string, unknown>
  ) => {
    if (!activeProject) return;
    const id = `${type}_${Date.now().toString(36)}`;
    const defaultProps: Record<string, unknown> =
      type === 'clock'
        ? { frequency: 4, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true }
        : type === 'switch'
          ? { value: '0', allowZ: true }
          : type === 'button'
            ? { activeLevel: '1', pulseNs: 100 }
            : type === 'hex_generator'
              ? { width: 4, valueHex: '0', autoSequence: false, sequence: [] }
              : type === 'binary_counter' || type === 'hex_display'
                ? { width: 4 }
                : type === 'led'
                  ? { activeLevel: '1', color: 'green' }
                  : type === 'led_bar'
                    ? {
                        count: 8,
                        activeLevel: '1',
                        color: 'green',
                        labels: ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'],
                      }
                    : type === 'constant'
                    ? { value: '1' }
                    : type === 'ic_74xx'
                      ? { icId: extraProps?.icId ?? '74HCT00' }
                      : type === 'gate_dff'
                        ? { tCO_ps: 10000 }
                        : type.startsWith('gate_')
                          ? { tPD_ps: 8000 }
                          : type === 'gal_chip'
                            ? {
                                deviceId: activeProject.deviceId,
                                cuplSource: `Name Extra_GAL;\nDevice ${activeProject.deviceId === 'GAL16V8D' ? 'g16v8' : 'g22v10'};\nPIN 2 = A;\nPIN 19 = Y;\nY = !A;\n`,
                              }
                            : {};
    if (type === 'gal_chip' && typeof defaultProps.cuplSource === 'string') {
      const res = compileCuplProject(defaultProps.cuplSource, activeProject.deviceId);
      if (res.compiledModel) defaultProps.compiledModel = res.compiledModel;
    }
    const label =
      type === 'ic_74xx'
        ? String(defaultProps.icId ?? '74HCT00')
        : type.startsWith('gate_')
          ? type.replace('gate_', '').toUpperCase()
          : type === 'gal_chip'
            ? `GAL_${activeProject.components.filter((c) => c.type === 'gal_chip').length + 1}`
            : type.toUpperCase();

    const newComp: VirtualComponent = {
      id,
      type,
      label,
      x,
      y,
      props: { ...defaultProps, ...extraProps },
    };
    const updated: ProjectData = {
      ...activeProject,
      components: [...activeProject.components, newComp],
      referenceClockId:
        type === 'clock' && !activeProject.referenceClockId
          ? id
          : activeProject.referenceClockId,
    };
    commitActiveEdit(updated);
    setSelectedComponentIds([id]);
    initSimulator(updated, activeCompiledModel);
  };

  const handleSynthesizeSelection = (targetDeviceId: DeviceId) => {
    if (!activeProject) return;
    const synth = synthesizeSubgraphToGal({
      selectedIds: selectedComponentIds,
      components: activeProject.components,
      wires: activeProject.wires,
      targetDeviceId,
    });
    setSynthesisResult(synth);
    if (synth.success) {
      const report = compareOriginalVsSynthesized({
        synthResult: synth,
        components: activeProject.components,
        wires: activeProject.wires,
      });
      setComparisonReport(report);
      showToast(report.summary);
    } else {
      setComparisonReport(null);
      showToast('Syntéza do GAL se nezdařila — zkontrolujte záložku Compare (V2).');
    }
    setCenterTab('compare');
  };

  const handleAddSynthesizedGal = (synth: SynthesisResult) => {
    if (!activeProject || !synth.success || !synth.compilation?.compiledModel) return;
    const galId = `gal_synth_${Date.now().toString(36)}`;
    const maxY = activeProject.components.reduce((acc, c) => Math.max(acc, c.y), 100);
    const baseY = maxY + 140;
    const newGal: VirtualComponent = {
      id: galId,
      type: 'gal_chip',
      label: `SYNTH_${synth.targetDeviceId}`,
      x: 280,
      y: baseY,
      props: {
        deviceId: synth.targetDeviceId,
        cuplSource: synth.cuplSource,
        compiledModel: synth.compilation.compiledModel,
      },
    };
    const addedComps: VirtualComponent[] = [newGal];
    const addedWires: Wire[] = [];
    let outIdx = 0;

    for (const bp of synth.boundaryPins) {
      if (bp.direction === 'input' || bp.direction === 'clock') {
        addedWires.push({
          id: `sw_${Date.now().toString(36)}_${bp.pin}`,
          name: bp.signalName,
          from: { ...bp.externalEndpoint },
          to: { componentId: galId, pinId: String(bp.pin) },
        });
      } else {
        const probeId = `prb_synth_${Date.now().toString(36)}_${bp.pin}`;
        addedComps.push({
          id: probeId,
          type: 'logic_probe',
          label: `SYN_${bp.signalName}`,
          x: 560,
          y: baseY + outIdx * 70,
          props: {},
        });
        addedWires.push({
          id: `sw_out_${Date.now().toString(36)}_${bp.pin}`,
          name: `SYN_${bp.signalName}`,
          from: { componentId: galId, pinId: String(bp.pin) },
          to: { componentId: probeId, pinId: 'IN' },
        });
        outIdx++;
      }
    }

    if (
      synth.targetDeviceId === 'GAL16V8D' &&
      synth.compilation.compiledModel.globalMode === 'registered' &&
      !synth.boundaryPins.some((bp) => bp.pin === 11)
    ) {
      const oeConstId = `const_oe_${Date.now().toString(36)}`;
      addedComps.push({
        id: oeConstId,
        type: 'constant',
        label: 'OE_GND',
        x: 100,
        y: baseY + 120,
        props: { value: '0' },
      });
      addedWires.push({
        id: `sw_oe_${Date.now().toString(36)}`,
        name: 'OE_GND',
        from: { componentId: oeConstId, pinId: 'OUT' },
        to: { componentId: galId, pinId: '11' },
      });
    }

    const updated: ProjectData = {
      ...activeProject,
      components: [...activeProject.components, ...addedComps],
      wires: [...activeProject.wires, ...addedWires],
    };
    commitActiveEdit(updated);
    setSelectedComponentIds([galId]);
    initSimulator(updated, activeCompiledModel);
    setCenterTab('simulation');
    showToast(`Syntetizovaný ${synth.targetDeviceId} přidán do schématu se společnými vstupy.`);
  };

  const handleAddWire = (
    from: { componentId: string; pinId: string },
    to: { componentId: string; pinId: string }
  ) => {
    if (!activeProject) return;
    const fromComp = activeProject.components.find((c) => c.id === from.componentId);
    const toComp = activeProject.components.find((c) => c.id === to.componentId);
    let wireName = `NET_${activeProject.wires.length + 1}`;
    if (fromComp?.type === 'gal_chip' && activeCompiledModel?.pinNames[Number(from.pinId)]) {
      wireName = activeCompiledModel.pinNames[Number(from.pinId)];
    } else if (toComp?.type === 'gal_chip' && activeCompiledModel?.pinNames[Number(to.pinId)]) {
      wireName = activeCompiledModel.pinNames[Number(to.pinId)];
    } else if (fromComp && fromComp.type !== 'gal_chip') {
      wireName = fromComp.label.replace(/[^A-Za-z0-9_]/g, '') || wireName;
    }

    const newWire = {
      id: `w_${Date.now().toString(36)}`,
      name: wireName,
      from,
      to,
    };
    const hasChannel = activeProject.analyzerChannels.some((c) => c.target === wireName);
    const updated: ProjectData = {
      ...activeProject,
      wires: [...activeProject.wires, newWire],
      analyzerChannels: hasChannel
        ? activeProject.analyzerChannels
        : [
            ...activeProject.analyzerChannels,
            {
              id: `ch_${Date.now().toString(36)}`,
              label: wireName,
              kind: 'signal',
              target: wireName,
              visible: true,
            },
          ],
    };
    commitActiveEdit(updated);
    initSimulator(updated, activeCompiledModel);
  };

  const allDiagnostics = useMemo<Diagnostic[]>(() => {
    return [...(compilation?.diagnostics ?? []), ...jedecDiagnostics];
  }, [compilation, jedecDiagnostics]);

  if (!activeProject) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#0b0e14] text-slate-300 text-sm">
        Načítání pracovního prostředí GAL Studio…
      </div>
    );
  }

  const profile = getDeviceProfile(activeProject.deviceId);
  const clocks = activeProject.components.filter((c) => c.type === 'clock');
  const activeRefClock =
    clocks.find((c) => c.id === activeProject.referenceClockId) ?? clocks[0];

  const selectedComp =
    selectedComponentIds.length === 1
      ? activeProject.components.find((c) => c.id === selectedComponentIds[0]) ?? null
      : null;
  const selectedWire =
    activeProject.wires.find((w) => w.id === selectedWireId) ?? null;

  const activeJedec =
    activeProject.simulationSourceMode === 'jedec' && importedJedecModel
      ? importedJedecModel.jedec
      : compilation?.jedec ?? null;

  // Resize handlers
  const startResize = (
    axis: 'left' | 'right' | 'bottom',
    e: React.MouseEvent
  ) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origL = leftWidth;
    const origR = rightWidth;
    const origB = bottomHeight;

    const onMove = (ev: MouseEvent) => {
      if (axis === 'left') setLeftWidth(Math.max(180, Math.min(380, origL + (ev.clientX - startX))));
      if (axis === 'right') setRightWidth(Math.max(200, Math.min(380, origR - (ev.clientX - startX))));
      if (axis === 'bottom') setBottomHeight(Math.max(140, Math.min(460, origB - (ev.clientY - startY))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0e14] text-slate-200 overflow-hidden">
      {/* Hidden file inputs for imports */}
      <input
        ref={projectJsonInputRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const r = new FileReader();
          r.onload = async () => {
            if (typeof r.result === 'string') {
              const res = importProjectFromJson(r.result);
              if (res.project) {
                await saveProject(res.project);
                setProjects((prev) => [...prev, res.project!]);
                setActiveProject(res.project);
                showToast(`Projekt '${res.project.name}' importován.`);
              } else {
                showToast(res.error ?? 'Chyba importu.');
              }
            }
          };
          r.readAsText(f);
          e.target.value = '';
        }}
      />
      <input
        ref={cuplInputRef}
        type="file"
        accept=".pld,.cupl,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const r = new FileReader();
          r.onload = () => {
            if (typeof r.result === 'string') {
              updateProject((p) => ({ ...p, cuplSource: r.result as string }));
              showToast('CUPL soubor načten do editoru.');
            }
          };
          r.readAsText(f);
          e.target.value = '';
        }}
      />

      {/* TOP IDE BAR */}
      <header className="h-11 shrink-0 bg-[#111622] border-b border-[#1e293b] px-3 flex items-center justify-between gap-3">
        {/* Brand + Open Project Indicator + Device Switch */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <Cpu className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold text-sm tracking-tight text-slate-100 whitespace-nowrap">
              GAL Studio
            </span>
          </div>
          <span className="text-slate-600">·</span>
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#0b0e14] border border-[#1e293b] min-w-0">
            <span className="text-[10px] uppercase tracking-wider text-slate-500 shrink-0">
              Projekt:
            </span>
            <span className="text-xs font-mono text-slate-100 truncate max-w-[200px]">
              {activeProject.name}
            </span>
            {isDirty && (
              <span
                className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                title="Neuložené změny"
              />
            )}
          </div>
          <select
            value={activeProject.deviceId}
            onChange={(e) => handleSwitchDevice(e.target.value as DeviceId)}
            className="bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-0.5 text-xs font-mono text-sky-300 shrink-0"
            title="Změnit cílový obvod GAL projektu"
          >
            <option value="GAL16V8D">GAL16V8 | DIP20</option>
            <option value="GAL22V10D">GAL22V10 | DIP24</option>
          </select>
        </div>

        {/* Save + Autosave + Compile & Simulation Transport Controls */}
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={handleManualSave}
            title={isDirty ? 'Uložit neuložené změny' : 'Projekt je uložen'}
            className={`flex items-center gap-1 px-2.5 py-1 rounded border text-xs whitespace-nowrap shrink-0 ${
              isDirty
                ? 'border-amber-500/60 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 font-medium'
                : 'border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-slate-200'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isDirty ? 'Uložit *' : 'Uložit'}</span>
          </button>

          <button
            type="button"
            onClick={() => setAutosaveEnabled((v) => !v)}
            title="Zapnout nebo vypnout automatické ukládání projektu"
            className={`px-2 py-1 rounded border text-[11px] font-mono whitespace-nowrap shrink-0 transition-colors ${
              autosaveEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                : 'border-[#1e293b] bg-[#161c2a] text-slate-400 hover:text-slate-200'
            }`}
          >
            Auto-save: {autosaveEnabled ? 'ZAP' : 'VYP'}
          </button>

          <button
            type="button"
            onClick={handleCompileClick}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white whitespace-nowrap shrink-0"
          >
            <Hammer className="w-3.5 h-3.5" />
            <span>Compile</span>
          </button>

          <div className="h-4 w-px bg-[#1e293b] mx-1" />

          <button
            type="button"
            onClick={() => setIsRunning(true)}
            disabled={isRunning}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] disabled:opacity-40 border border-[#1e293b] text-xs text-emerald-400 whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run</span>
          </button>
          <button
            type="button"
            onClick={() => setIsRunning(false)}
            disabled={!isRunning}
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] disabled:opacity-40 border border-[#1e293b] text-xs text-amber-400 whitespace-nowrap shrink-0"
          >
            <Pause className="w-3.5 h-3.5" />
            <span>Pause</span>
          </button>
          <button
            type="button"
            onClick={() => handleSimStep('reset')}
            title="Stop & Reset na t=0"
            className="flex items-center gap-1 px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-xs text-slate-300 whitespace-nowrap shrink-0"
          >
            <Square className="w-3 h-3" />
            <span>Stop</span>
          </button>
          <button
            type="button"
            onClick={() => handleSimStep('reset')}
            title="Reset"
            className="p-1.5 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-slate-300 shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-[#1e293b] mx-1" />

          {/* Fine Stepping */}
          <button
            type="button"
            onClick={() => handleSimStep('rising')}
            title="Krok na náběžnou hranu (Step Rising Edge)"
            className="px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-[11px] font-mono text-slate-200 whitespace-nowrap shrink-0"
          >
            Step ↑
          </button>
          <button
            type="button"
            onClick={() => handleSimStep('falling')}
            title="Krok na sestupnou hranu (Step Falling Edge)"
            className="px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-[11px] font-mono text-slate-200 whitespace-nowrap shrink-0"
          >
            Step ↓
          </button>
          <button
            type="button"
            onClick={() => handleSimStep('half')}
            title="Půlcyklus (Half Cycle)"
            className="px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-[11px] font-mono text-slate-200 whitespace-nowrap shrink-0"
          >
            1/2 Cyc
          </button>
          <button
            type="button"
            onClick={() => handleSimStep('full')}
            title="Celý cyklus (Full Cycle)"
            className="px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-[11px] font-mono text-slate-200 whitespace-nowrap shrink-0"
          >
            1 Cyc
          </button>
          <button
            type="button"
            onClick={() => handleSimStep('nextEvent')}
            title="Další diskrétní událost (Step Next Event)"
            className="px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-[11px] font-mono text-slate-200 whitespace-nowrap shrink-0"
          >
            Event
          </button>

          {/* Run N Cycles */}
          <div className="flex items-center border border-[#1e293b] rounded bg-[#0b0e14] shrink-0">
            <input
              type="number"
              min={1}
              max={10000}
              value={runCyclesCount}
              onChange={(e) => setRunCyclesCount(Math.max(1, Number(e.target.value)))}
              className="w-11 px-1.5 py-0.5 text-[11px] font-mono bg-transparent text-slate-200 outline-none"
            />
            <button
              type="button"
              onClick={() => handleSimStep('runN')}
              className="px-2 py-1 bg-[#161c2a] hover:bg-[#1e293b] border-l border-[#1e293b] text-[11px] text-slate-200 whitespace-nowrap"
            >
              Run N
            </button>
          </div>

          {/* Run Until Time (ns) */}
          <div className="flex items-center border border-[#1e293b] rounded bg-[#0b0e14] shrink-0">
            <input
              type="number"
              min={10}
              value={runUntilNs}
              onChange={(e) => setRunUntilNs(Math.max(1, Number(e.target.value)))}
              className="w-14 px-1.5 py-0.5 text-[11px] font-mono bg-transparent text-slate-200 outline-none"
            />
            <button
              type="button"
              onClick={() => handleSimStep('runUntil')}
              className="px-2 py-1 bg-[#161c2a] hover:bg-[#1e293b] border-l border-[#1e293b] text-[11px] text-slate-200 whitespace-nowrap"
            >
              Do ns
            </button>
          </div>
        </div>

        {/* Right: Mode, Run Speed & Virtual Time Readout */}
        <div className="flex items-center gap-2 text-xs shrink-0">
          <select
            value={simRunSpeed}
            onChange={(e) =>
              setSimRunSpeed(e.target.value as 'auto' | 'half_cycle' | 'fast')
            }
            className="bg-[#0b0e14] border border-[#1e293b] rounded px-1.5 py-0.5 text-[11px] font-mono text-slate-200"
            title="Rychlost běhu Run (Auto = 1:1 reálný čas do 20 Hz, vyšší kmitočty půlcykly)"
          >
            <option value="auto">Run: Auto (1:1)</option>
            <option value="half_cycle">Run: Půlcykly</option>
            <option value="fast">Run: Rychle</option>
          </select>

          <select
            value={activeProject.simulationMode}
            onChange={(e) => {
              const mode = e.target.value as 'ideal' | 'timing';
              const updated = { ...activeProject, simulationMode: mode };
              commitActiveEdit(updated);
              initSimulator(updated, activeCompiledModel);
            }}
            className="bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-0.5 text-[11px] font-mono text-slate-200"
            title="Režim simulace"
          >
            <option value="ideal">Ideal Logic</option>
            <option value="timing">Timing (-15ns)</option>
          </select>

          {activeRefClock && (
            <span className="font-mono text-emerald-400 whitespace-nowrap">
              {String(activeRefClock.props.frequency ?? 4)} {String(activeRefClock.props.unit ?? 'MHz')}
            </span>
          )}
          <span className="font-mono text-slate-300 whitespace-nowrap">
            t = {snapshot ? formatTimePs(snapshot.timePs) : '0 ps'} · Cyc {snapshot?.cycleCount ?? 0}
          </span>
        </div>
      </header>

      {/* MAIN WORKSPACE BODY */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* LEFT SIDEBAR: Project Explorer + Components */}
        <aside
          style={{ width: leftWidth }}
          className="shrink-0 bg-[#0d111a] border-r border-[#1e293b] flex flex-col overflow-hidden"
        >
          {/* Project Explorer */}
          <ProjectExplorer
            projects={projects}
            activeProject={activeProject}
            compilation={compilation}
            hasImportedJedec={Boolean(activeProject.importedJedecText)}
            isDirty={isDirty}
            autosaveEnabled={autosaveEnabled}
            activeTab={centerTab}
            onSelectTab={setCenterTab}
            onSelectProject={handleSelectProject}
            onRenameActiveProject={(newName) =>
              updateProject((p) => ({ ...p, name: newName }))
            }
            onDuplicateProject={handleDuplicateProject}
            onDeleteProject={handleDeleteProject}
            onOpenNewModal={() => setNewProjectOpen(true)}
            onImportProjectJson={() => projectJsonInputRef.current?.click()}
            onExportProjectJson={() => {
              const blob = new Blob([exportProjectToJson(activeProject)], {
                type: 'application/json',
              });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `${activeProject.name.replace(/\s+/g, '_')}.galstudio.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            onImportCupl={() => cuplInputRef.current?.click()}
            onExportCupl={() => {
              const blob = new Blob([activeProject.cuplSource], { type: 'text/plain' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `${activeProject.name.replace(/\s+/g, '_')}.pld`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            onSwitchDevice={handleSwitchDevice}
          />

          {/* Virtual Component Palette */}
          <div className="p-2.5 flex-1 overflow-y-auto space-y-3">
            <div className="text-xs font-semibold text-slate-200">Virtuální součástky</div>
            <p className="text-[11px] text-slate-500">
              Přetáhněte na plochu nebo klikněte pro přidání.
            </p>
            {PALETTE_GROUPS.map((grp) => (
              <div key={grp.title} className="space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 pt-1">
                  {grp.title}
                </div>
                {grp.items.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/gal-component', item.type);
                      if (item.extraProps?.icId) {
                        e.dataTransfer.setData('application/gal-icid', String(item.extraProps.icId));
                      }
                    }}
                    onClick={() => {
                      setCenterTab('simulation');
                      handleAddComponent(
                        item.type,
                        160,
                        120 + (activeProject.components.length % 6) * 40,
                        item.extraProps
                      );
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded border border-[#1e293b] bg-[#111622] hover:bg-[#161f30] transition-colors flex items-center justify-between gap-2"
                  >
                    <span className="text-xs text-slate-200 truncate">{item.label}</span>
                    <span className="text-[10px] text-slate-500 shrink-0">{item.desc}</span>
                  </button>
                ))}
              </div>
            ))}

            {clocks.length > 1 && (
              <div className="pt-2 border-t border-[#1e293b] space-y-1">
                <label className="text-[11px] text-slate-400 block">
                  Referenční hodiny pro krokování
                </label>
                <select
                  value={activeProject.referenceClockId ?? ''}
                  onChange={(e) =>
                    updateProject((p) => ({ ...p, referenceClockId: e.target.value }))
                  }
                  className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-xs font-mono text-slate-200"
                >
                  {clocks.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({String(c.props.frequency)} {String(c.props.unit)})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </aside>

        {/* Left Splitter */}
        <div
          onMouseDown={(e) => startResize('left', e)}
          className="w-1 cursor-col-resize bg-[#1e293b]/40 hover:bg-sky-500/60 transition-colors shrink-0"
        />

        {/* CENTER + BOTTOM WORKSPACE */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Center Workspace Tab Bar */}
          <div className="h-9 shrink-0 bg-[#111622] border-b border-[#1e293b] px-2 flex items-center gap-1 overflow-x-auto">
            {(
              [
                ['editor', 'Source Editor'],
                ['simulation', 'Simulation'],
                ['compare', 'Compare (V2)'],
                ['pinout', 'Pinout'],
                ['resources', 'Resource Viewer'],
                ['fusemap', 'Fuse Map'],
                ['tests', 'Test Sequences'],
                ['report', 'Compilation Report'],
              ] as Array<[CenterTab, string]>
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setCenterTab(tabKey)}
                className={`px-3 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  centerTab === tabKey
                    ? 'bg-[#1e293b] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-[#161c2a]'
                }`}
              >
                {label}
              </button>
            ))}

            <div className="ml-auto flex items-center gap-2 pr-2 text-xs shrink-0">
              {compilation?.success ? (
                <span className="flex items-center gap-1 text-emerald-400 font-mono">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{profile.id} OK</span>
                </span>
              ) : (
                <span className="flex items-center gap-1 text-rose-400 font-mono">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Chyba kompilace</span>
                </span>
              )}
            </div>
          </div>

          {/* Center Viewport */}
          <div className="flex-1 min-h-0 overflow-hidden">
            {centerTab === 'editor' && (
              <CuplEditor
                value={activeProject.cuplSource}
                onChange={(val) => updateProject((p) => ({ ...p, cuplSource: val }))}
                diagnostics={allDiagnostics}
                deviceId={activeProject.deviceId}
                jumpToLocation={jumpToLoc}
                onInsertTemplate={(dev) => {
                  const ex = createExampleProjects().find((e) => e.deviceId === dev);
                  if (ex) {
                    updateProject((p) => ({ ...p, cuplSource: ex.cuplSource }));
                  }
                }}
              />
            )}

            {centerTab === 'simulation' && (
              <VirtualLab
                deviceId={activeProject.deviceId}
                compiledModel={activeCompiledModel}
                components={activeProject.components}
                wires={activeProject.wires}
                buses={activeProject.buses}
                snapshot={snapshot}
                selectedComponentIds={selectedComponentIds}
                selectedWireId={selectedWireId}
                onSelectComponents={setSelectedComponentIds}
                onSelectWire={setSelectedWireId}
                onSynthesizeSelection={handleSynthesizeSelection}
                onMoveComponent={(id, x, y) =>
                  updateProject((p) => ({
                    ...p,
                    components: p.components.map((c) => (c.id === id ? { ...c, x, y } : c)),
                  }))
                }
                onAddComponent={handleAddComponent}
                onAddWire={handleAddWire}
                onDeleteWire={(wireId) => {
                  const updated = {
                    ...activeProject,
                    wires: activeProject.wires.filter((w) => w.id !== wireId),
                  };
                  commitActiveEdit(updated);
                  initSimulator(updated, activeCompiledModel);
                }}
                onDeleteComponent={(compId) => {
                  const updated = {
                    ...activeProject,
                    components: activeProject.components.filter((c) => c.id !== compId),
                    wires: activeProject.wires.filter(
                      (w) => w.from.componentId !== compId && w.to.componentId !== compId
                    ),
                    referenceClockId:
                      activeProject.referenceClockId === compId ? null : activeProject.referenceClockId,
                  };
                  commitActiveEdit(updated);
                  initSimulator(updated, activeCompiledModel);
                }}
                onDeleteComponents={(compIds) => {
                  const idSet = new Set(compIds);
                  const updated = {
                    ...activeProject,
                    components: activeProject.components.filter((c) => !idSet.has(c.id)),
                    wires: activeProject.wires.filter(
                      (w) => !idSet.has(w.from.componentId) && !idSet.has(w.to.componentId)
                    ),
                    referenceClockId:
                      activeProject.referenceClockId && idSet.has(activeProject.referenceClockId)
                        ? null
                        : activeProject.referenceClockId,
                  };
                  commitActiveEdit(updated);
                  initSimulator(updated, activeCompiledModel);
                }}
                onToggleSwitch={async (compId, val: LogicValue) => {
                  updateProject((p) => ({
                    ...p,
                    components: p.components.map((c) =>
                      c.id === compId ? { ...c, props: { ...c.props, value: val } } : c
                    ),
                  }));
                  if (simClientRef.current) {
                    const res = await simClientRef.current.setSwitch(compId, val);
                    latestSimTimeRef.current = res.snapshot.timePs;
                    setSnapshot(res.snapshot);
                  }
                }}
                onTriggerButton={async (compId) => {
                  if (simClientRef.current) {
                    const res = await simClientRef.current.triggerButton(compId);
                    latestSimTimeRef.current = res.snapshot.timePs;
                    setSnapshot(res.snapshot);
                  }
                }}
                onChangeHexValue={async (compId, hexStr) => {
                  updateProject((p) => ({
                    ...p,
                    components: p.components.map((c) =>
                      c.id === compId
                        ? { ...c, props: { ...c.props, valueHex: hexStr.toUpperCase() } }
                        : c
                    ),
                  }));
                  if (simClientRef.current) {
                    const res = await simClientRef.current.setHex(compId, hexStr);
                    latestSimTimeRef.current = res.snapshot.timePs;
                    setSnapshot(res.snapshot);
                  }
                }}
              />
            )}

            {centerTab === 'pinout' && (
              <PinoutView deviceId={activeProject.deviceId} compilation={compilation} />
            )}

            {centerTab === 'resources' && (
              <ResourceViewer deviceId={activeProject.deviceId} compilation={compilation} />
            )}

            {centerTab === 'fusemap' && (
              <FuseMapView
                deviceId={activeProject.deviceId}
                jedec={activeJedec}
                simulationSourceMode={activeProject.simulationSourceMode}
                onImportJedecText={handleImportJedec}
                onSwitchSimulationSource={async (mode) => {
                  const updated = { ...activeProject, simulationSourceMode: mode };
                  commitActiveEdit(updated);
                  const model =
                    mode === 'jedec' && importedJedecModel
                      ? importedJedecModel.model
                      : compilation?.compiledModel ?? null;
                  await initSimulator(updated, model);
                }}
              />
            )}

            {centerTab === 'tests' && (
              <TestSequencesView
                components={activeProject.components}
                steps={activeProject.testSteps}
                assertions={activeProject.assertions}
                snapshot={snapshot}
                onChangeSteps={(next) => updateProject((p) => ({ ...p, testSteps: next }))}
                onChangeAssertions={(next) => updateProject((p) => ({ ...p, assertions: next }))}
                onRunSequence={handleRunTestSequence}
                onJumpToTime={(tPs) => {
                  setFocusAnalyzerTimePs(tPs);
                  setBottomTab('analyzer');
                }}
              />
            )}

            {centerTab === 'compare' && (
              <ComparisonView
                synthesisResult={synthesisResult}
                comparisonReport={comparisonReport}
                onRerunComparison={() => {
                  if (synthesisResult && synthesisResult.success) {
                    const rep = compareOriginalVsSynthesized({
                      synthResult: synthesisResult,
                      components: activeProject.components,
                      wires: activeProject.wires,
                    });
                    setComparisonReport(rep);
                    showToast(rep.summary);
                  }
                }}
                onAddSynthesizedGal={handleAddSynthesizedGal}
                onOpenCuplInEditor={(cupl, dev) => {
                  const updated = { ...activeProject, cuplSource: cupl, deviceId: dev };
                  commitActiveEdit(updated);
                  const out = runCompile(updated);
                  initSimulator(updated, out.compiledModel ?? null);
                  setCenterTab('editor');
                }}
              />
            )}

            {centerTab === 'report' && (
              <CompilationReportView
                deviceId={activeProject.deviceId}
                compilation={compilation}
              />
            )}
          </div>

          {/* Bottom Splitter */}
          <div
            onMouseDown={(e) => startResize('bottom', e)}
            className="h-1 cursor-row-resize bg-[#1e293b]/60 hover:bg-sky-500/60 transition-colors shrink-0"
          />

          {/* BOTTOM DOCK: Logic Analyzer & Diagnostics */}
          <div style={{ height: bottomHeight }} className="shrink-0 flex flex-col bg-[#090d14]">
            <div className="h-8 shrink-0 bg-[#111622] border-b border-[#1e293b] px-3 flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setBottomTab('analyzer')}
                className={`px-2.5 py-1 rounded font-medium ${
                  bottomTab === 'analyzer'
                    ? 'bg-[#1e293b] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Logic Analyzer
              </button>
              <button
                type="button"
                onClick={() => setBottomTab('diagnostics')}
                className={`px-2.5 py-1 rounded font-medium flex items-center gap-1.5 ${
                  bottomTab === 'diagnostics'
                    ? 'bg-[#1e293b] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>Výstup & Diagnostika</span>
                <span className="font-mono text-[10px] text-slate-400">
                  ({allDiagnostics.length + (snapshot?.violations.length ?? 0)})
                </span>
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-hidden">
              {bottomTab === 'analyzer' ? (
                <LogicAnalyzer
                  snapshot={snapshot}
                  channels={activeProject.analyzerChannels}
                  buses={activeProject.buses}
                  onChangeChannels={(next) =>
                    updateProject((p) => ({ ...p, analyzerChannels: next }))
                  }
                  onChangeBuses={(next) => updateProject((p) => ({ ...p, buses: next }))}
                  focusTimePs={focusAnalyzerTimePs}
                  projectName={activeProject.name}
                  projectId={activeProject.id}
                  refClockPeriodPs={activeRefClockPeriodPs}
                  isRunning={isRunning}
                />
              ) : (
                <div className="h-full overflow-y-auto p-3 font-mono text-xs space-y-1.5">
                  {allDiagnostics.length === 0 &&
                    (snapshot?.violations.length ?? 0) === 0 && (
                      <div className="text-slate-500">
                        Žádné chyby ani varování. Připraveno k simulaci.
                      </div>
                    )}
                  {allDiagnostics.map((d, i) => (
                    <div
                      key={`diag_${i}`}
                      onClick={() => {
                        if (d.location) {
                          setCenterTab('editor');
                          setJumpToLoc({
                            line: d.location.line,
                            column: d.location.column,
                            nonce: Date.now(),
                          });
                        }
                      }}
                      className={`px-2.5 py-1.5 rounded border border-[#1e293b] bg-[#111622] flex items-center justify-between ${
                        d.location ? 'cursor-pointer hover:bg-[#161f30]' : ''
                      }`}
                    >
                      <div>
                        <span
                          className={
                            d.severity === 'error'
                              ? 'text-rose-400 mr-2'
                              : d.severity === 'warning'
                                ? 'text-amber-400 mr-2'
                                : 'text-sky-400 mr-2'
                          }
                        >
                          [{d.severity.toUpperCase()}]
                        </span>
                        <span className="text-slate-200">{d.message}</span>
                      </div>
                      {d.location && (
                        <span className="text-slate-500 shrink-0 ml-3">
                          ř.{d.location.line}:{d.location.column}
                        </span>
                      )}
                    </div>
                  ))}
                  {snapshot?.violations.map((v) => (
                    <div
                      key={v.id}
                      onClick={() => {
                        setFocusAnalyzerTimePs(v.timePs);
                        setBottomTab('analyzer');
                      }}
                      className="px-2.5 py-1.5 rounded border border-rose-500/30 bg-rose-500/10 flex items-center justify-between cursor-pointer hover:bg-rose-500/20"
                    >
                      <div>
                        <span className="text-rose-400 mr-2">[SIM:{v.kind.toUpperCase()}]</span>
                        <span className="text-slate-100">{v.message}</span>
                      </div>
                      <span className="text-rose-300 shrink-0 ml-3">
                        {formatTimePs(v.timePs)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Splitter */}
        <div
          onMouseDown={(e) => startResize('right', e)}
          className="w-1 cursor-col-resize bg-[#1e293b]/40 hover:bg-sky-500/60 transition-colors shrink-0"
        />

        {/* RIGHT SIDEBAR: Property & Chip Inspector */}
        <aside style={{ width: rightWidth }} className="shrink-0 overflow-hidden">
          <PropertyInspector
            deviceId={activeProject.deviceId}
            compilation={compilation}
            selectedComponent={selectedComp}
            selectedWire={selectedWire}
            buses={activeProject.buses}
            onUpdateComponent={(id, patch) => {
              const updated: ProjectData = {
                ...activeProject,
                components: activeProject.components.map((c) =>
                  c.id === id ? { ...c, ...patch } : c
                ),
              };
              commitActiveEdit(updated);
              initSimulator(updated, activeCompiledModel);
            }}
            onUpdateWire={(id, patch) => {
              const updated: ProjectData = {
                ...activeProject,
                wires: activeProject.wires.map((w) => (w.id === id ? { ...w, ...patch } : w)),
              };
              commitActiveEdit(updated);
              initSimulator(updated, activeCompiledModel);
            }}
            onAssignWireToBus={(wireName, busName, bitIndex) => {
              updateProject((p) => ({
                ...p,
                buses: p.buses.map((b) => {
                  if (b.name !== busName) return b;
                  const filtered = b.members.filter((m) => m.wireName !== wireName);
                  return {
                    ...b,
                    members: [...filtered, { wireName, bitIndex }],
                  };
                }),
              }));
            }}
            onSwitchProjectDevice={handleSwitchDevice}
            onChangeHexValue={async (compId, hexStr) => {
              updateProject((p) => ({
                ...p,
                components: p.components.map((c) =>
                  c.id === compId
                    ? { ...c, props: { ...c.props, valueHex: hexStr.toUpperCase() } }
                    : c
                ),
              }));
              if (simClientRef.current) {
                const res = await simClientRef.current.setHex(compId, hexStr);
                latestSimTimeRef.current = res.snapshot.timePs;
                setSnapshot(res.snapshot);
              }
            }}
          />
        </aside>
      </div>

      {/* NEW PROJECT MODAL */}
      {newProjectOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111622] border border-[#2d3a54] rounded-lg p-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-100">Nový projekt GAL Studio</h3>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-400">Název projektu</span>
              <input
                type="text"
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-3 py-2 text-slate-100"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-400">Cílový programovatelný obvod</span>
              <select
                value={newProjDevice}
                onChange={(e) => setNewProjDevice(e.target.value as DeviceId)}
                className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-3 py-2 text-slate-100 font-mono"
              >
                <option value="GAL16V8D">GAL16V8D-15LP (DIP20, 8 OLMC)</option>
                <option value="GAL22V10D">GAL22V10D-15LP (DIP24, 10 OLMC, AR/SP)</option>
              </select>
            </label>
            <div className="flex justify-end gap-2 pt-2 text-xs">
              <button
                type="button"
                onClick={() => setNewProjectOpen(false)}
                className="px-3 py-1.5 rounded border border-[#1e293b] text-slate-300 hover:bg-[#1e293b]"
              >
                Zrušit
              </button>
              <button
                type="button"
                onClick={handleCreateProject}
                className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
              >
                Vytvořit projekt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DEVICE SWITCH COMPATIBILITY & EXPLICIT MIGRATION MODAL */}
      {deviceSwitchModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-[#111622] border border-amber-500/40 rounded-lg p-5 space-y-3">
            <h3 className="text-base font-semibold text-amber-300">
              Změna obvodu projektu na {deviceSwitchModal.target}
            </h3>
            <p className="text-xs text-slate-300">
              GAL Studio neprovádí tiché přemapování pinů ani rovnic. Následující položky vyžadují úpravu pro nový obvod:
            </p>
            <ul className="list-disc pl-4 space-y-1 text-xs text-rose-200 font-mono max-h-40 overflow-y-auto">
              {deviceSwitchModal.issues.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
            <div className="flex flex-wrap justify-end gap-2 pt-2 text-xs">
              <button
                type="button"
                onClick={() => setDeviceSwitchModal(null)}
                className="px-3 py-1.5 rounded border border-[#1e293b] text-slate-300 hover:bg-[#1e293b]"
              >
                Zrušit (ponechat {activeProject.deviceId})
              </button>
              <button
                type="button"
                onClick={() => handleConfirmDeviceMigration('keep_cupl_strip_bad_wires')}
                className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium"
              >
                Přepnout a odpojit neplatné piny
              </button>
              <button
                type="button"
                onClick={() => handleConfirmDeviceMigration('reset_to_template')}
                className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-medium"
              >
                Přepnout s čistou šablonou {deviceSwitchModal.target}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UNSAVED CHANGES MODAL WHEN AUTOSAVE IS OFF */}
      {pendingSwitchProject && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111622] border border-amber-500/40 rounded-lg p-5 space-y-3">
            <h3 className="text-base font-semibold text-amber-300">
              Neuložené změny v projektu
            </h3>
            <p className="text-xs text-slate-300">
              Automatické ukládání je vypnuto a v projektu{' '}
              <span className="font-mono text-slate-100">{activeProject.name}</span> máte neuložené úpravy.
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-2 text-xs">
              <button
                type="button"
                onClick={() => setPendingSwitchProject(null)}
                className="px-3 py-1.5 rounded border border-[#1e293b] text-slate-300 hover:bg-[#1e293b]"
              >
                Zrušit
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = pendingSwitchProject;
                  setPendingSwitchProject(null);
                  setIsDirty(false);
                  setActiveProject(target);
                }}
                className="px-3 py-1.5 rounded bg-rose-600/80 hover:bg-rose-500 text-white"
              >
                Zahodit změny
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = pendingSwitchProject;
                  await saveProject(activeProject);
                  setProjects((prev) =>
                    prev.map((p) => (p.id === activeProject.id ? activeProject : p))
                  );
                  setPendingSwitchProject(null);
                  setIsDirty(false);
                  setActiveProject(target);
                }}
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
              >
                Uložit a přepnout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOAST NOTIFICATION */}
      {toastMsg && (
        <div className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded-md bg-[#161e2e] border border-[#2d3a54] text-xs text-slate-100 shadow-lg max-w-md">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
