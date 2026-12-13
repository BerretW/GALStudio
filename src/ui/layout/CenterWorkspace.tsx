import React from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { getDeviceProfile } from '../../core/devices/profiles';
import { createExampleProjects } from '../../core/project/examples';
import { createBlankProject, getProjectAccess } from '../../core/project/storage';
import { compareOriginalVsSynthesized } from '../../core/synth/comparator';
import type {
  CompilationOutput,
  ComparisonReport,
  CompiledGalModel,
  DeviceId,
  Diagnostic,
  JedecData,
  LogicValue,
  ProjectData,
  SynthesisResult,
  VirtualComponent,
  VirtualComponentType,
  Wire,
} from '../../core/types';
import type { SimulationSnapshot } from '../../core/workers/simClient';
import { CompilationReportView } from '../CompilationReportView';
import { ComparisonView } from '../ComparisonView';
import { CuplEditor } from '../CuplEditor';
import { FuseMapView } from '../FuseMapView';
import { PinoutView } from '../PinoutView';
import { ResourceViewer } from '../ResourceViewer';
import { TestSequencesView } from '../TestSequencesView';
import { VirtualLab, type BulkWireRequest } from '../VirtualLab';
import type { CenterTab } from './workspaceTypes';

interface CenterWorkspaceProps {
  centerTab: CenterTab;
  onSelectCenterTab: (tab: CenterTab) => void;
  activeProject: ProjectData;
  compilation: CompilationOutput | null;
  allDiagnostics: Diagnostic[];
  activeCompiledModel: CompiledGalModel | null;
  activeJedec: JedecData | null;
  importedJedecModel: { jedec: JedecData; model: CompiledGalModel } | null;
  snapshot: SimulationSnapshot | null;
  selectedComponentIds: string[];
  selectedWireId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  synthesisResult: SynthesisResult | null;
  comparisonReport: ComparisonReport | null;
  jumpToLoc: { line: number; column: number; nonce: number } | null;
  onUndo: () => void;
  onRedo: () => void;
  onSelectComponents: (ids: string[]) => void;
  onSelectWire: (id: string | null) => void;
  onUpdateProject: (updater: (prev: ProjectData) => ProjectData) => void;
  onCommitActiveEdit: (updated: ProjectData) => void;
  onRunCompile: (proj: ProjectData) => CompilationOutput;
  onInitSimulator: (proj: ProjectData, model: CompiledGalModel | null) => Promise<void>;
  onMoveComponent: (id: string, x: number, y: number) => void;
  onMoveComponentCommit: (id: string, origX: number, origY: number) => void;
  onAddComponent: (
    type: VirtualComponentType,
    x: number,
    y: number,
    extraProps?: Record<string, unknown>
  ) => void;
  onAddWire: (
    from: { componentId: string; pinId: string },
    to: { componentId: string; pinId: string }
  ) => void;
  onAddBulkWires: (req: BulkWireRequest) => void;
  onDeleteWire: (wireId: string) => void;
  onDeleteComponent: (compId: string) => void;
  onDeleteComponents: (compIds: string[]) => void;
  onSynthesizeSelection: (targetDeviceId: DeviceId) => void;
  onAddSynthesizedGal: (synth: SynthesisResult) => void;
  onToggleSwitch: (compId: string, val: LogicValue) => Promise<void>;
  onToggleDipBit: (compId: string, bitIndex: number, val: '0' | '1') => Promise<void>;
  onTriggerButton: (compId: string) => Promise<void>;
  onChangeHexValue: (compId: string, hexStr: string) => Promise<void>;
  onImportJedecText: (rawText: string) => Promise<void>;
  onRunTestSequence: (cycles: number) => Promise<void>;
  onJumpToAnalyzerTime: (timePs: number) => void;
  onSetComparisonReport: (report: ComparisonReport | null) => void;
  showToast: (msg: string) => void;
}

const CENTER_TABS: Array<[CenterTab, string]> = [
  ['editor', 'Source Editor'],
  ['simulation', 'Simulation'],
  ['compare', 'Compare (V2)'],
  ['pinout', 'Pinout'],
  ['resources', 'Resource Viewer'],
  ['fusemap', 'Fuse Map'],
  ['tests', 'Test Sequences'],
  ['report', 'Compilation Report'],
];

export const CenterWorkspace: React.FC<CenterWorkspaceProps> = ({
  centerTab,
  onSelectCenterTab,
  activeProject,
  compilation,
  allDiagnostics,
  activeCompiledModel,
  activeJedec,
  importedJedecModel,
  snapshot,
  selectedComponentIds,
  selectedWireId,
  canUndo,
  canRedo,
  synthesisResult,
  comparisonReport,
  jumpToLoc,
  onUndo,
  onRedo,
  onSelectComponents,
  onSelectWire,
  onUpdateProject,
  onCommitActiveEdit,
  onRunCompile,
  onInitSimulator,
  onMoveComponent,
  onMoveComponentCommit,
  onAddComponent,
  onAddWire,
  onAddBulkWires,
  onDeleteWire,
  onDeleteComponent,
  onDeleteComponents,
  onSynthesizeSelection,
  onAddSynthesizedGal,
  onToggleSwitch,
  onToggleDipBit,
  onTriggerButton,
  onChangeHexValue,
  onImportJedecText,
  onRunTestSequence,
  onJumpToAnalyzerTime,
  onSetComparisonReport,
  showToast,
}) => {
  const profile = getDeviceProfile(activeProject.deviceId, activeProject.speedGrade);
  const readOnly = getProjectAccess(activeProject.id) === 'reader';

  return (
    <>
      {/* Center Workspace Tab Bar */}
      <div className="h-9 shrink-0 bg-[#111622] border-b border-[#1e293b] px-2 flex items-center gap-1 overflow-x-auto">
        {CENTER_TABS.map(([tabKey, label]) => (
          <button
            key={tabKey}
            type="button"
            onClick={() => onSelectCenterTab(tabKey)}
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
            readOnly={readOnly}
            onChange={(val) => onUpdateProject((p) => ({ ...p, cuplSource: val }))}
            diagnostics={allDiagnostics}
            deviceId={activeProject.deviceId}
            jumpToLocation={jumpToLoc}
            onInsertTemplate={readOnly ? undefined : (dev) => {
              const ex = createExampleProjects().find((e) => e.deviceId === dev);
              const src = ex ? ex.cuplSource : createBlankProject(activeProject.name, dev).cuplSource;
              onUpdateProject((p) => ({ ...p, cuplSource: src }));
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
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={onUndo}
            onRedo={onRedo}
            onSelectComponents={onSelectComponents}
            onSelectWire={onSelectWire}
            onSynthesizeSelection={onSynthesizeSelection}
            onMoveComponent={onMoveComponent}
            onMoveComponentCommit={onMoveComponentCommit}
            onAddComponent={onAddComponent}
            onAddWire={onAddWire}
            onAddBulkWires={onAddBulkWires}
            onDeleteWire={onDeleteWire}
            onDeleteComponent={onDeleteComponent}
            onDeleteComponents={onDeleteComponents}
            onToggleSwitch={onToggleSwitch}
            onToggleDipBit={onToggleDipBit}
            onTriggerButton={onTriggerButton}
            onChangeHexValue={onChangeHexValue}
          />
        )}

        {centerTab === 'pinout' && (
          <PinoutView
            deviceId={activeProject.deviceId}
            speedGrade={activeProject.speedGrade}
            compilation={compilation}
          />
        )}

        {centerTab === 'resources' && (
          <ResourceViewer
            deviceId={activeProject.deviceId}
            speedGrade={activeProject.speedGrade}
            compilation={compilation}
          />
        )}

        {centerTab === 'fusemap' && (
          <FuseMapView
            deviceId={activeProject.deviceId}
            speedGrade={activeProject.speedGrade}
            jedec={activeJedec}
            compiledModel={activeCompiledModel}
            simulationSourceMode={activeProject.simulationSourceMode}
            onImportJedecText={onImportJedecText}
            onSwitchSimulationSource={async (mode) => {
              const updated = { ...activeProject, simulationSourceMode: mode };
              onCommitActiveEdit(updated);
              const model =
                mode === 'jedec' && importedJedecModel
                  ? importedJedecModel.model
                  : compilation?.compiledModel ?? null;
              await onInitSimulator(updated, model);
            }}
            onOpenDecompiledInEditor={(cuplCode) => {
              const updated = {
                ...activeProject,
                cuplSource: cuplCode,
                simulationSourceMode: 'cupl' as const,
              };
              onCommitActiveEdit(updated);
              const out = onRunCompile(updated);
              onInitSimulator(updated, out.compiledModel ?? null);
              onSelectCenterTab('editor');
              showToast('Dekompilovaný CUPL kód vložen do editoru.');
            }}
          />
        )}

        {centerTab === 'tests' && (
          <TestSequencesView
            components={activeProject.components}
            steps={activeProject.testSteps}
            assertions={activeProject.assertions}
            snapshot={snapshot}
            onChangeSteps={(next) => onUpdateProject((p) => ({ ...p, testSteps: next }))}
            onChangeAssertions={(next) => onUpdateProject((p) => ({ ...p, assertions: next }))}
            onRunSequence={onRunTestSequence}
            onJumpToTime={onJumpToAnalyzerTime}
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
                onSetComparisonReport(rep);
                showToast(rep.summary);
              }
            }}
            onAddSynthesizedGal={onAddSynthesizedGal}
            onOpenCuplInEditor={(cupl, dev) => {
              const updated = { ...activeProject, cuplSource: cupl, deviceId: dev };
              onCommitActiveEdit(updated);
              const out = onRunCompile(updated);
              onInitSimulator(updated, out.compiledModel ?? null);
              onSelectCenterTab('editor');
            }}
          />
        )}

        {centerTab === 'report' && (
          <CompilationReportView
            deviceId={activeProject.deviceId}
            speedGrade={activeProject.speedGrade}
            compilation={compilation}
            compiledModel={activeCompiledModel}
          />
        )}
      </div>
    </>
  );
};
