import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compileCuplProject } from '../../core/cupl/compiler';
import { getDeviceProfile } from '../../core/devices/profiles';
import { buildCompiledModelFromJedec, parseJedecText } from '../../core/jedec/jedec';
import { createExampleProjects } from '../../core/project/examples';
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
} from '../../core/project/storage';
import type {
  CompilationOutput,
  CompiledGalModel,
  DeviceId,
  Diagnostic,
  ProjectData,
} from '../../core/types';
import type { BottomTab, CenterTab } from '../layout/workspaceTypes';

interface UseProjectWorkspaceParams {
  initSimulator: (proj: ProjectData, model: CompiledGalModel | null) => Promise<void>;
  onResetWorkspaceSelection: () => void;
  setCenterTab: React.Dispatch<React.SetStateAction<CenterTab>>;
  setBottomTab: React.Dispatch<React.SetStateAction<BottomTab>>;
  showToast: (msg: string) => void;
}

export function useProjectWorkspace({
  initSimulator,
  onResetWorkspaceSelection,
  setCenterTab,
  setBottomTab,
  showToast,
}: UseProjectWorkspaceParams) {
  const [projects, setProjects] = useState<ProjectData[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [compilation, setCompilation] = useState<CompilationOutput | null>(null);
  const [importedJedecModel, setImportedJedecModel] = useState<{
    jedec: NonNullable<ReturnType<typeof parseJedecText>['jedec']>;
    model: CompiledGalModel;
  } | null>(null);
  const [jedecDiagnostics, setJedecDiagnostics] = useState<Diagnostic[]>([]);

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

  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [newProjName, setNewProjName] = useState('Muj_GAL_Projekt');
  const [newProjDevice, setNewProjDevice] = useState<DeviceId>('GAL22V10D');
  const [newProjSpeedGrade, setNewProjSpeedGrade] =
    useState<NonNullable<ProjectData['speedGrade']>>('-15');

  const [deviceSwitchModal, setDeviceSwitchModal] = useState<{
    target: DeviceId;
    issues: string[];
  } | null>(null);

  const projectJsonInputRef = useRef<HTMLInputElement | null>(null);
  const cuplInputRef = useRef<HTMLInputElement | null>(null);

  // Load projects from the configured storage on startup.
  useEffect(() => {
    loadAllProjects().then((list) => {
      setProjects(list);
      const preferred = list.find((p) => p.id === 'example-6502-4mhz') ?? list[0];
      if (preferred) {
        setActiveProject(preferred);
      }
    }).catch((error: unknown) => {
      setLoadError(error instanceof Error ? error.message : 'Projekty se nepodařilo načíst.');
    });
  }, []);

  const runCompile = useCallback((proj: ProjectData) => {
    const out = compileCuplProject(proj.cuplSource, proj.deviceId);
    setCompilation(out);
    return out;
  }, []);

  const activeCompiledModel = useMemo<CompiledGalModel | null>(() => {
    if (!activeProject) return null;
    if (activeProject.simulationSourceMode === 'jedec' && importedJedecModel) {
      return importedJedecModel.model;
    }
    return compilation?.compiledModel ?? null;
  }, [activeProject, compilation, importedJedecModel]);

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
    onResetWorkspaceSelection();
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

  // Debounced autosave to IndexedDB
  useEffect(() => {
    if (!activeProject || !autosaveEnabled || !isDirty) return;
    const timer = setTimeout(async () => {
      try {
        await saveProject(activeProject);
        setProjects((prev) =>
          prev.map((p) => (p.id === activeProject.id ? activeProject : p))
        );
        setIsDirty(false);
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Automatické uložení se nezdařilo.');
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [activeProject, autosaveEnabled, isDirty, showToast]);

  const commitActiveEdit = useCallback((updated: ProjectData) => {
    setActiveProject(updated);
    setIsDirty(true);
  }, []);

  const updateProject = useCallback((updater: (prev: ProjectData) => ProjectData) => {
    setActiveProject((prev) => (prev ? updater(prev) : prev));
    setIsDirty(true);
  }, []);

  const handleCompileClick = useCallback(async () => {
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
  }, [activeProject, runCompile, commitActiveEdit, initSimulator, setBottomTab, showToast]);

  const handleManualSave = useCallback(async () => {
    if (!activeProject) return;
    try {
      await saveProject(activeProject);
      setProjects((prev) =>
        prev.map((p) => (p.id === activeProject.id ? activeProject : p))
      );
      setIsDirty(false);
      showToast(`Projekt '${activeProject.name}' uložen.`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Uložení projektu se nezdařilo.');
    }
  }, [activeProject, showToast]);

  const handleSelectProject = useCallback(
    (target: ProjectData) => {
      if (!activeProject || target.id === activeProject.id) return;
      if (!autosaveEnabled && isDirty) {
        setPendingSwitchProject(target);
        return;
      }
      setActiveProject(target);
    },
    [activeProject, autosaveEnabled, isDirty]
  );

  const handleDiscardPendingSwitch = useCallback(() => {
    if (!pendingSwitchProject) return;
    const target = pendingSwitchProject;
    setPendingSwitchProject(null);
    setIsDirty(false);
    setActiveProject(target);
  }, [pendingSwitchProject]);

  const handleSaveAndPendingSwitch = useCallback(async () => {
    if (!activeProject || !pendingSwitchProject) return;
    const target = pendingSwitchProject;
    try {
      await saveProject(activeProject);
      setProjects((prev) =>
        prev.map((p) => (p.id === activeProject.id ? activeProject : p))
      );
      setPendingSwitchProject(null);
      setIsDirty(false);
      setActiveProject(target);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Uložení projektu se nezdařilo.');
    }
  }, [activeProject, pendingSwitchProject, showToast]);

  const handleSwitchDevice = useCallback(
    (target: DeviceId) => {
      if (!activeProject || activeProject.deviceId === target) return;
      const check = checkDeviceSwitchCompatibility(activeProject, target);
      if (!check.compatible) {
        setDeviceSwitchModal({ target, issues: check.issues });
        return;
      }
      const targetProf = getDeviceProfile(target);
      const curGrade = activeProject.speedGrade ?? (targetProf.isCpld ? '-10' : '-15');
      const nextGrade = targetProf.supportedSpeedGrades?.includes(curGrade as never)
        ? curGrade
        : targetProf.isCpld
          ? '-10'
          : '-15';
      const primaryGal = activeProject.components.find(
        (c) => c.type === 'gal_chip' && typeof c.props.cuplSource !== 'string'
      );
      const updated: ProjectData = {
        ...activeProject,
        deviceId: target,
        speedGrade: nextGrade,
        cuplSource: updateCuplDeviceHeader(activeProject.cuplSource, target),
        components: activeProject.components.map((c) => {
          if (primaryGal && c.id === primaryGal.id) {
            const shortTarget =
              target === 'GAL16V8D'
                ? 'GAL16V8'
                : target === 'GAL20V8D'
                  ? 'GAL20V8'
                  : target === 'GAL22V10D'
                    ? 'GAL22V10'
                    : target;
            const updatedLabel = c.label
              .replace(/GAL16V8D|GAL20V8D|GAL22V10D|ATF1504AS|ATF1508AS/g, target)
              .replace(/GAL16V8|GAL20V8|GAL22V10/g, shortTarget);
            return { ...c, label: updatedLabel, props: { ...c.props, deviceId: target } };
          }
          return c;
        }),
      };
      commitActiveEdit(updated);
      const out = runCompile(updated);
      initSimulator(updated, out.compiledModel ?? null);
      showToast(`Obvod projektu změněn na ${target}.`);
    },
    [activeProject, commitActiveEdit, runCompile, initSimulator, showToast]
  );

  const handleConfirmDeviceMigration = useCallback(
    (mode: 'keep_cupl_strip_bad_wires' | 'reset_to_template') => {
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
    },
    [activeProject, deviceSwitchModal, commitActiveEdit, runCompile, initSimulator, setCenterTab, showToast]
  );

  const handleCreateProject = useCallback(async () => {
    const proj = createBlankProject(
      newProjName.trim() || 'Nový projekt',
      newProjDevice,
      newProjSpeedGrade
    );
    try {
      await saveProject(proj);
      setProjects((prev) => [...prev, proj]);
      setActiveProject(proj);
      setIsDirty(false);
      setNewProjectOpen(false);
      setCenterTab('editor');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Vytvoření projektu se nezdařilo.');
    }
  }, [newProjName, newProjDevice, newProjSpeedGrade, setCenterTab, showToast]);

  const handleDuplicateProject = useCallback(
    async (source: ProjectData) => {
      const copy: ProjectData = {
        ...JSON.parse(JSON.stringify(source)),
        id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: `${source.name} (kopie)`,
        isExample: false,
        updatedAt: Date.now(),
      };
      try {
        await saveProject(copy);
        setProjects((prev) => [...prev, copy]);
        setActiveProject(copy);
        setIsDirty(false);
        showToast(`Vytvořena kopie '${copy.name}'.`);
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Kopírování projektu se nezdařilo.');
      }
    },
    [showToast]
  );

  const handleDeleteProject = useCallback(
    async (id: string) => {
      try {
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
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Smazání projektu se nezdařilo.');
      }
    },
    [projects, activeProject?.id, showToast]
  );

  const handleImportJedec = useCallback(
    async (rawText: string) => {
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
      showToast(
        parsed.jedec.isOrientational
          ? 'Orientační CPLD JEDEC importován a připraven k simulaci rovnic.'
          : 'JEDEC importován a připraven k přímé simulaci.'
      );
    },
    [activeProject, setBottomTab, initSimulator, showToast]
  );

  const handleExportProjectJson = useCallback(() => {
    if (!activeProject) return;
    const blob = new Blob([exportProjectToJson(activeProject)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.name.replace(/\s+/g, '_')}.galstudio.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [activeProject]);

  const handleExportCupl = useCallback(() => {
    if (!activeProject) return;
    const blob = new Blob([activeProject.cuplSource], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.name.replace(/\s+/g, '_')}.pld`;
    a.click();
    URL.revokeObjectURL(url);
  }, [activeProject]);

  const handleImportProjectJsonFile = useCallback(
    (fileText: string) => {
      const res = importProjectFromJson(fileText);
      if (res.project) {
        saveProject(res.project).then(() => {
          setProjects((prev) => [...prev, res.project!]);
          setActiveProject(res.project!);
          showToast(`Projekt '${res.project!.name}' importován.`);
        }).catch((error: unknown) => {
          showToast(error instanceof Error ? error.message : 'Import projektu se nezdařil.');
        });
      } else {
        showToast(res.error ?? 'Chyba importu.');
      }
    },
    [showToast]
  );

  const allDiagnostics = useMemo<Diagnostic[]>(() => {
    return [...(compilation?.diagnostics ?? []), ...jedecDiagnostics];
  }, [compilation, jedecDiagnostics]);

  const activeJedec =
    activeProject?.simulationSourceMode === 'jedec' && importedJedecModel
      ? importedJedecModel.jedec
      : compilation?.jedec ?? null;

  return {
    projects,
    activeProject,
    loadError,
    compilation,
    importedJedecModel,
    allDiagnostics,
    activeCompiledModel,
    activeJedec,
    autosaveEnabled,
    setAutosaveEnabled,
    isDirty,
    pendingSwitchProject,
    setPendingSwitchProject,
    newProjectOpen,
    setNewProjectOpen,
    newProjName,
    setNewProjName,
    newProjDevice,
    setNewProjDevice,
    newProjSpeedGrade,
    setNewProjSpeedGrade,
    deviceSwitchModal,
    setDeviceSwitchModal,
    projectJsonInputRef,
    cuplInputRef,
    runCompile,
    commitActiveEdit,
    updateProject,
    handleCompileClick,
    handleManualSave,
    handleSelectProject,
    handleDiscardPendingSwitch,
    handleSaveAndPendingSwitch,
    handleSwitchDevice,
    handleConfirmDeviceMigration,
    handleCreateProject,
    handleDuplicateProject,
    handleDeleteProject,
    handleImportJedec,
    handleExportProjectJson,
    handleExportCupl,
    handleImportProjectJsonFile,
  };
}
