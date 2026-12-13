import React, { useCallback, useMemo, useState } from 'react';
import { getDeviceProfile } from './core/devices/profiles';
import { getProjectAccess } from './core/project/storage';
import { getClockTimingPs } from './core/sim/components';
import type { ComparisonReport, LogicValue, ProjectData, SynthesisResult } from './core/types';
import { PropertyInspector } from './ui/PropertyInspector';
import { useProjectWorkspace } from './ui/hooks/useProjectWorkspace';
import { useSchematicActions } from './ui/hooks/useSchematicActions';
import { useSchematicUndoRedo } from './ui/hooks/useSchematicUndoRedo';
import { useSimulationRunLoop, useSimulationRunner } from './ui/hooks/useSimulationRunner';
import { BottomDock } from './ui/layout/BottomDock';
import { CenterWorkspace } from './ui/layout/CenterWorkspace';
import { PaletteSidebar } from './ui/layout/PaletteSidebar';
import {
  DeviceMigrationModal,
  NewProjectModal,
  UnsavedSwitchModal,
} from './ui/layout/ProjectModals';
import { TopIdeHeader } from './ui/layout/TopIdeHeader';
import { AccountPanel } from './ui/AccountPanel';
import { SharingPanel } from './ui/SharingPanel';
import { ProjectsPage } from './ui/ProjectsPage';
import type { CurrentUser } from './AuthGate';
import type { BottomTab, CenterTab } from './ui/layout/workspaceTypes';

export default function App({ onLogout, user, initialProjectId }: { onLogout?: () => void; user?: CurrentUser; initialProjectId?: string | null } = {}) {
  const [accountOpen, setAccountOpen] = useState(false);
  const [sharingOpen, setSharingOpen] = useState(false);
  const [showProjects, setShowProjects] = useState(true);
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
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const handleViolationFocus = useCallback(
    (timePs: number, message: string) => {
      setFocusAnalyzerTimePs(timePs);
      showToast(message);
    },
    [showToast]
  );

  const sim = useSimulationRunner({
    onViolationFocus: handleViolationFocus,
    showToast,
  });

  const clearSelectionAndUndoRef = useRefResetSelection();

  const workspace = useProjectWorkspace({
    initialProjectId,
    initSimulator: sim.initSimulator,
    onResetWorkspaceSelection: useCallback(() => {
      setSelectedComponentIds([]);
      setSelectedWireId(null);
      setSynthesisResult(null);
      setComparisonReport(null);
      clearSelectionAndUndoRef.current();
    }, [clearSelectionAndUndoRef]),
    setCenterTab,
    setBottomTab,
    showToast,
  });

  const { activeProject } = workspace;

  const activeRefClock = useMemo(() => {
    if (!activeProject) return undefined;
    const clocks = activeProject.components.filter((c) => c.type === 'clock');
    return clocks.find((c) => c.id === activeProject.referenceClockId) ?? clocks[0];
  }, [activeProject]);

  const activeRefClockPeriodPs = useMemo(() => {
    if (!activeRefClock) return null;
    return getClockTimingPs(activeRefClock.props).periodPs;
  }, [activeRefClock]);

  useSimulationRunLoop({
    simClientRef: sim.simClientRef,
    latestSimTimeRef: sim.latestSimTimeRef,
    isRunning: sim.isRunning,
    simRunSpeed: sim.simRunSpeed,
    activeRefClockPeriodPs,
    setSnapshot: sim.setSnapshot,
    setIsRunning: sim.setIsRunning,
    onViolationFocus: handleViolationFocus,
  });

  const undoRedo = useSchematicUndoRedo({
    activeProject,
    activeCompiledModel: workspace.activeCompiledModel,
    centerTab,
    commitActiveEdit: workspace.commitActiveEdit,
    initSimulator: sim.initSimulator,
    setSelectedComponentIds,
    setSelectedWireId,
  });
  clearSelectionAndUndoRef.current = undoRedo.clearUndoHistory;

  const schematic = useSchematicActions({
    activeProject,
    activeCompiledModel: workspace.activeCompiledModel,
    selectedComponentIds,
    setSelectedComponentIds,
    pushUndoSnapshot: undoRedo.pushUndoSnapshot,
    pushExplicitUndoSnapshot: undoRedo.pushExplicitUndoSnapshot,
    commitActiveEdit: workspace.commitActiveEdit,
    updateProject: workspace.updateProject,
    initSimulator: sim.initSimulator,
    setSynthesisResult,
    setComparisonReport,
    setCenterTab,
    showToast,
  });

  if (!activeProject) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#0b0e14] text-slate-300 text-sm">
        {workspace.loadError ? (
          <div className="max-w-lg px-6 text-center">
            <p className="mb-3 text-rose-300">Projekty se nepodařilo načíst: {workspace.loadError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded border border-slate-600 px-3 py-1.5 hover:bg-slate-800"
            >
              Zkusit znovu
            </button>
          </div>
        ) : 'Načítání pracovního prostředí GAL Studio…'}
      </div>
    );
  }

  const clocks = activeProject.components.filter((c) => c.type === 'clock');
  const selectedComp =
    selectedComponentIds.length === 1
      ? activeProject.components.find((c) => c.id === selectedComponentIds[0]) ?? null
      : null;
  const selectedWire =
    activeProject.wires.find((w) => w.id === selectedWireId) ?? null;

  const startResize = (axis: 'left' | 'right' | 'bottom', e: React.MouseEvent) => {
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

  const resizeWithKeyboard = (axis: 'left' | 'right' | 'bottom', event: React.KeyboardEvent) => {
    const forward = axis === 'bottom' ? 'ArrowDown' : 'ArrowRight';
    const backward = axis === 'bottom' ? 'ArrowUp' : 'ArrowLeft';
    if (event.key !== forward && event.key !== backward) return;
    event.preventDefault();
    const delta = event.key === forward ? 10 : -10;
    if (axis === 'left') setLeftWidth((value) => Math.max(180, Math.min(380, value + delta)));
    if (axis === 'right') setRightWidth((value) => Math.max(200, Math.min(380, value - delta)));
    if (axis === 'bottom') setBottomHeight((value) => Math.max(140, Math.min(460, value - delta)));
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0e14] text-slate-200 overflow-hidden">
      {/* Hidden file inputs for imports */}
      <input
        ref={workspace.projectJsonInputRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const r = new FileReader();
          r.onload = () => {
            if (typeof r.result === 'string') {
              void workspace.handleImportProjectJsonFile(r.result).then((opened) => {
                if (opened) setShowProjects(false);
              });
            }
          };
          r.readAsText(f);
          e.target.value = '';
        }}
      />
      <input
        ref={workspace.cuplInputRef}
        type="file"
        accept=".pld,.cupl,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const r = new FileReader();
          r.onload = () => {
            if (typeof r.result === 'string') {
              workspace.updateProject((p) => ({ ...p, cuplSource: r.result as string }));
              showToast('CUPL soubor načten do editoru.');
            }
          };
          r.readAsText(f);
          e.target.value = '';
        }}
      />

      {showProjects ? (
        <ProjectsPage
          projects={workspace.projects}
          activeProject={activeProject}
          initialProjectId={initialProjectId}
          isDirty={workspace.isDirty}
          userName={user?.username}
          onOpen={(project) => {
            workspace.handleSelectProject(project);
            if (!workspace.isDirty || project.id === activeProject.id) setShowProjects(false);
          }}
          onCreate={() => workspace.setNewProjectOpen(true)}
          onImport={() => workspace.projectJsonInputRef.current?.click()}
          onExport={workspace.handleExportProjectJson}
          onRename={(name) => workspace.updateProject((project) => ({ ...project, name }))}
          onDuplicate={(project) => { void workspace.handleDuplicateProject(project).then((opened) => { if (opened) setShowProjects(false); }); }}
          onDelete={workspace.handleDeleteProject}
          onAccount={user ? () => setAccountOpen(true) : undefined}
          onLogout={onLogout}
        />
      ) : <>
      <TopIdeHeader
        activeProject={activeProject}
        projectAccess={getProjectAccess(activeProject.id)}
        onAccount={user ? () => setAccountOpen(true) : undefined}
        onShare={user && getProjectAccess(activeProject.id) === 'owner' ? () => setSharingOpen(true) : undefined}
        isDirty={workspace.isDirty}
        autosaveEnabled={workspace.autosaveEnabled}
        isRunning={sim.isRunning}
        simRunSpeed={sim.simRunSpeed}
        runCyclesCount={sim.runCyclesCount}
        runUntilNs={sim.runUntilNs}
        snapshot={sim.snapshot}
        activeRefClock={activeRefClock}
        activeCompiledModel={workspace.activeCompiledModel}
        onOpenProjects={() => { sim.setIsRunning(false); setShowProjects(true); }}
        onSwitchDevice={workspace.handleSwitchDevice}
        onChangeSpeedGrade={(grade) => {
          const updated = { ...activeProject, speedGrade: grade };
          workspace.commitActiveEdit(updated);
          sim.initSimulator(updated, workspace.activeCompiledModel);
          showToast(
            `Rychlostní stupeň projektu nastaven na ${grade} (${getDeviceProfile(activeProject.deviceId, grade).timing.tPD_ps / 1000} ns).`
          );
        }}
        onManualSave={workspace.handleManualSave}
        onToggleAutosave={() => workspace.setAutosaveEnabled((v) => !v)}
        onCompile={workspace.handleCompileClick}
        onStartRun={() => sim.setIsRunning(true)}
        onPauseRun={() => sim.setIsRunning(false)}
        onSimStep={(action) => sim.handleSimStep(activeProject, action)}
        onChangeSimRunSpeed={sim.setSimRunSpeed}
        onChangeRunCyclesCount={sim.setRunCyclesCount}
        onChangeRunUntilNs={sim.setRunUntilNs}
        onLogout={onLogout}
        onChangeSimulationMode={(mode) => {
          const updated = { ...activeProject, simulationMode: mode };
          workspace.commitActiveEdit(updated);
          sim.initSimulator(updated, workspace.activeCompiledModel);
        }}
      />

      {sharingOpen && <SharingPanel projectId={activeProject.id} projectName={activeProject.name} onClose={() => setSharingOpen(false)} />}

      {/* MAIN WORKSPACE BODY */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <PaletteSidebar
          width={leftWidth}
          activeProject={activeProject}
          compilation={workspace.compilation}
          clocks={clocks}
          centerTab={centerTab}
          onSelectTab={setCenterTab}
          onImportCupl={() => workspace.cuplInputRef.current?.click()}
          onExportCupl={workspace.handleExportCupl}
          onAddComponent={schematic.handleAddComponent}
          onChangeReferenceClock={(clockId) =>
            workspace.updateProject((p) => ({ ...p, referenceClockId: clockId }))
          }
        />

        {/* Left Splitter */}
        <div
          onMouseDown={(e) => startResize('left', e)}
          onKeyDown={(e) => resizeWithKeyboard('left', e)}
          role="separator" aria-label="Šířka levého panelu" aria-orientation="vertical"
          aria-valuemin={180} aria-valuemax={380} aria-valuenow={leftWidth} tabIndex={0}
          className="w-1 cursor-col-resize bg-[#1e293b]/40 hover:bg-sky-500/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 transition-colors shrink-0"
        />

        {/* CENTER + BOTTOM WORKSPACE */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <CenterWorkspace
            centerTab={centerTab}
            onSelectCenterTab={setCenterTab}
            activeProject={activeProject}
            compilation={workspace.compilation}
            allDiagnostics={workspace.allDiagnostics}
            activeCompiledModel={workspace.activeCompiledModel}
            activeJedec={workspace.activeJedec}
            importedJedecModel={workspace.importedJedecModel}
            snapshot={sim.snapshot}
            selectedComponentIds={selectedComponentIds}
            selectedWireId={selectedWireId}
            canUndo={undoRedo.canUndo}
            canRedo={undoRedo.canRedo}
            synthesisResult={synthesisResult}
            comparisonReport={comparisonReport}
            jumpToLoc={jumpToLoc}
            onUndo={undoRedo.handleUndo}
            onRedo={undoRedo.handleRedo}
            onSelectComponents={setSelectedComponentIds}
            onSelectWire={setSelectedWireId}
            onUpdateProject={workspace.updateProject}
            onCommitActiveEdit={workspace.commitActiveEdit}
            onRunCompile={workspace.runCompile}
            onInitSimulator={sim.initSimulator}
            onMoveComponent={schematic.handleMoveComponent}
            onMoveComponentCommit={schematic.handleMoveComponentCommit}
            onAddComponent={schematic.handleAddComponent}
            onAddWire={schematic.handleAddWire}
            onAddBulkWires={schematic.handleAddBulkWires}
            onDeleteWire={schematic.handleDeleteWire}
            onDeleteComponent={schematic.handleDeleteComponent}
            onDeleteComponents={schematic.handleDeleteComponents}
            onSynthesizeSelection={schematic.handleSynthesizeSelection}
            onAddSynthesizedGal={schematic.handleAddSynthesizedGal}
            onToggleSwitch={async (compId, val: LogicValue) => {
              workspace.updateProject((p) => ({
                ...p,
                components: p.components.map((c) =>
                  c.id === compId ? { ...c, props: { ...c.props, value: val } } : c
                ),
              }));
              await sim.setSimSwitch(compId, val);
            }}
            onToggleDipBit={async (compId, bitIndex, val) => {
              workspace.updateProject((p) => ({
                ...p,
                components: p.components.map((c) => {
                  if (c.id !== compId) return c;
                  const prevVals = Array.isArray(c.props.values)
                    ? [...(c.props.values as string[])]
                    : ['0', '0', '0', '0'];
                  prevVals[bitIndex] = val;
                  return { ...c, props: { ...c.props, values: prevVals } };
                }),
              }));
              await sim.setSimDipBit(compId, bitIndex, val);
            }}
            onTriggerButton={sim.triggerSimButton}
            onChangeHexValue={async (compId, hexStr) => {
              workspace.updateProject((p) => ({
                ...p,
                components: p.components.map((c) =>
                  c.id === compId
                    ? { ...c, props: { ...c.props, valueHex: hexStr.toUpperCase() } }
                    : c
                ),
              }));
              await sim.setSimHex(compId, hexStr);
            }}
            onImportJedecText={workspace.handleImportJedec}
            onRunTestSequence={(cycles) =>
              sim.handleRunTestSequence(activeProject, workspace.activeCompiledModel, cycles)
            }
            onJumpToAnalyzerTime={(tPs) => {
              setFocusAnalyzerTimePs(tPs);
              setBottomTab('analyzer');
            }}
            onSetComparisonReport={setComparisonReport}
            showToast={showToast}
          />

          {/* Bottom Splitter */}
          <div
            onMouseDown={(e) => startResize('bottom', e)}
            onKeyDown={(e) => resizeWithKeyboard('bottom', e)}
            role="separator" aria-label="Výška spodního panelu" aria-orientation="horizontal"
            aria-valuemin={140} aria-valuemax={460} aria-valuenow={bottomHeight} tabIndex={0}
            className="h-1 cursor-row-resize bg-[#1e293b]/60 hover:bg-sky-500/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 transition-colors shrink-0"
          />

          <BottomDock
            height={bottomHeight}
            bottomTab={bottomTab}
            onSelectBottomTab={setBottomTab}
            activeProject={activeProject}
            snapshot={sim.snapshot}
            allDiagnostics={workspace.allDiagnostics}
            focusAnalyzerTimePs={focusAnalyzerTimePs}
            refClockPeriodPs={activeRefClockPeriodPs}
            isRunning={sim.isRunning}
            onChangeChannels={(next) =>
              workspace.updateProject((p) => ({ ...p, analyzerChannels: next }))
            }
            onChangeBuses={(next) => workspace.updateProject((p) => ({ ...p, buses: next }))}
            onJumpToDiagnosticLocation={(line, column) => {
              setCenterTab('editor');
              setJumpToLoc({ line, column, nonce: Date.now() });
            }}
            onJumpToViolationTime={(timePs) => {
              setFocusAnalyzerTimePs(timePs);
              setBottomTab('analyzer');
            }}
          />
        </div>

        {/* Right Splitter */}
        <div
          onMouseDown={(e) => startResize('right', e)}
          onKeyDown={(e) => resizeWithKeyboard('right', e)}
          role="separator" aria-label="Šířka pravého panelu" aria-orientation="vertical"
          aria-valuemin={200} aria-valuemax={380} aria-valuenow={rightWidth} tabIndex={0}
          className="w-1 cursor-col-resize bg-[#1e293b]/40 hover:bg-sky-500/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 transition-colors shrink-0"
        />

        {/* RIGHT SIDEBAR: Property & Chip Inspector */}
        <aside style={{ width: rightWidth }} className="shrink-0 overflow-hidden">
          <PropertyInspector
            deviceId={activeProject.deviceId}
            speedGrade={activeProject.speedGrade}
            compilation={workspace.compilation}
            selectedComponent={selectedComp}
            selectedWire={selectedWire}
            buses={activeProject.buses}
            onUpdateComponent={schematic.handleUpdateComponent}
            onUpdateWire={schematic.handleUpdateWire}
            onAssignWireToBus={schematic.handleAssignWireToBus}
            onSwitchProjectDevice={workspace.handleSwitchDevice}
            onToggleDipBit={async (compId, bitIndex, val) => {
              workspace.updateProject((p) => ({
                ...p,
                components: p.components.map((c) => {
                  if (c.id !== compId) return c;
                  const prevVals = Array.isArray(c.props.values)
                    ? [...(c.props.values as string[])]
                    : ['0', '0', '0', '0'];
                  prevVals[bitIndex] = val;
                  return { ...c, props: { ...c.props, values: prevVals } };
                }),
              }));
              await sim.setSimDipBit(compId, bitIndex, val);
            }}
            onChangeHexValue={async (compId, hexStr) => {
              workspace.updateProject((p) => ({
                ...p,
                components: p.components.map((c) =>
                  c.id === compId
                    ? { ...c, props: { ...c.props, valueHex: hexStr.toUpperCase() } }
                    : c
                ),
              }));
              await sim.setSimHex(compId, hexStr);
            }}
          />
        </aside>
      </div>
      </>}

      {accountOpen && user && <AccountPanel user={user} onClose={() => setAccountOpen(false)} />}

      <NewProjectModal
        open={workspace.newProjectOpen}
        name={workspace.newProjName}
        deviceId={workspace.newProjDevice}
        speedGrade={workspace.newProjSpeedGrade}
        onChangeName={workspace.setNewProjName}
        onChangeDevice={workspace.setNewProjDevice}
        onChangeSpeedGrade={workspace.setNewProjSpeedGrade}
        onClose={() => workspace.setNewProjectOpen(false)}
        onCreate={() => { void workspace.handleCreateProject().then((opened) => { if (opened) setShowProjects(false); }); }}
      />

      <DeviceMigrationModal
        modal={workspace.deviceSwitchModal}
        currentDeviceId={activeProject.deviceId}
        onCancel={() => workspace.setDeviceSwitchModal(null)}
        onConfirm={workspace.handleConfirmDeviceMigration}
      />

      <UnsavedSwitchModal
        pendingProject={workspace.pendingSwitchProject}
        activeProjectName={activeProject.name}
        onCancel={() => workspace.setPendingSwitchProject(null)}
        onDiscard={() => { workspace.handleDiscardPendingSwitch(); setShowProjects(false); }}
        onSaveAndSwitch={() => { void workspace.handleSaveAndPendingSwitch().then((switched) => { if (switched) setShowProjects(false); }); }}
      />

      {/* TOAST NOTIFICATION */}
      {toastMsg && (
        <div role="status" aria-live="polite" className="fixed bottom-4 right-4 z-50 px-4 py-2 rounded-md bg-[#161e2e] border border-[#2d3a54] text-xs text-slate-100 shadow-lg max-w-md">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

function useRefResetSelection() {
  return React.useRef<() => void>(() => {});
}
