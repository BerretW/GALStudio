import { useState } from 'react';
import {
  FileCode2,
  Cpu,
  Network,
  Grid,
  Binary,
  ListChecks,
  FileText,
  GitCompare,
  FolderOpen,
  FolderPlus,
  Upload,
  Download,
  Trash2,
  Pencil,
  Check,
  X,
  Copy,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import type { CompilationOutput, DeviceId, ProjectData } from '../core/types';

export type ProjectViewTab =
  | 'editor'
  | 'simulation'
  | 'pinout'
  | 'resources'
  | 'fusemap'
  | 'tests'
  | 'report'
  | 'compare';

interface ProjectExplorerProps {
  projects: ProjectData[];
  activeProject: ProjectData;
  compilation: CompilationOutput | null;
  hasImportedJedec: boolean;
  isDirty: boolean;
  autosaveEnabled: boolean;
  activeTab: ProjectViewTab;
  onSelectTab: (tab: ProjectViewTab) => void;
  onSelectProject: (project: ProjectData) => void;
  onRenameActiveProject: (newName: string) => void;
  onDuplicateProject: (project: ProjectData) => void;
  onDeleteProject: (id: string) => void;
  onOpenNewModal: () => void;
  onImportProjectJson: () => void;
  onExportProjectJson: () => void;
  onImportCupl: () => void;
  onExportCupl: () => void;
  onSwitchDevice: (target: DeviceId) => void;
}

export function ProjectExplorer({
  projects,
  activeProject,
  compilation,
  hasImportedJedec,
  isDirty,
  autosaveEnabled,
  activeTab,
  onSelectTab,
  onSelectProject,
  onRenameActiveProject,
  onDuplicateProject,
  onDeleteProject,
  onOpenNewModal,
  onImportProjectJson,
  onExportProjectJson,
  onImportCupl,
  onExportCupl,
  onSwitchDevice,
}: ProjectExplorerProps) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(activeProject.name);
  const [projectsExpanded, setProjectsExpanded] = useState(true);

  const cuplLines = activeProject.cuplSource.split('\n').length;
  const usedPt = compilation?.fitResult?.utilization.usedProductTerms;
  const totalPt = compilation?.fitResult?.utilization.totalProductTerms;
  const galCount = activeProject.components.filter((c) => c.type === 'gal_chip').length;
  const icCount = activeProject.components.filter((c) => c.type === 'ic_74xx').length;
  const gateCount = activeProject.components.filter((c) => c.type.startsWith('gate_')).length;

  const projectFiles: Array<{
    tab: ProjectViewTab;
    filename: string;
    meta: string;
    icon: typeof FileCode2;
    statusTone?: 'ok' | 'err' | 'accent';
  }> = [
    {
      tab: 'editor',
      filename: 'design.pld',
      meta: `${cuplLines} ř. · ${compilation?.success ? 'OK' : 'Chyba'}`,
      icon: FileCode2,
      statusTone: compilation?.success ? 'ok' : 'err',
    },
    {
      tab: 'simulation',
      filename: 'schematic.net',
      meta: `${activeProject.components.length} souč. · ${activeProject.wires.length} vod.`,
      icon: Network,
    },
    {
      tab: 'pinout',
      filename: 'pinout.map',
      meta: activeProject.deviceId === 'GAL16V8D' ? 'DIP20' : 'DIP24',
      icon: Cpu,
    },
    {
      tab: 'resources',
      filename: 'fitter.rpt',
      meta: usedPt !== undefined && totalPt !== undefined ? `${usedPt}/${totalPt} PT` : 'Nezkomp.',
      icon: Grid,
    },
    {
      tab: 'fusemap',
      filename: hasImportedJedec ? 'imported.jed' : 'output.jed',
      meta:
        activeProject.simulationSourceMode === 'jedec'
          ? 'JEDEC aktivní'
          : compilation?.jedec
            ? `${compilation.jedec.totalFuses} poj.`
            : 'Bez JEDEC',
      icon: Binary,
      statusTone: activeProject.simulationSourceMode === 'jedec' ? 'accent' : undefined,
    },
    {
      tab: 'tests',
      filename: 'testbench.seq',
      meta: `${activeProject.testSteps.length} kr. · ${activeProject.assertions.length} ass.`,
      icon: ListChecks,
    },
    {
      tab: 'report',
      filename: 'compile.log',
      meta: `${compilation?.diagnostics.length ?? 0} zpráv`,
      icon: FileText,
    },
    {
      tab: 'compare',
      filename: 'compare.v2',
      meta: `${galCount} GAL · ${icCount} IC · ${gateCount} hradel`,
      icon: GitCompare,
    },
  ];

  const commitRename = () => {
    const trimmed = nameDraft.trim();
    if (trimmed) {
      onRenameActiveProject(trimmed);
    }
    setEditingName(false);
  };

  return (
    <div className="border-b border-[#1e293b] flex flex-col max-h-[54%] overflow-hidden">
      {/* Open Project Card & File Tree */}
      <div className="p-2.5 bg-[#0f1522] border-b border-[#1e293b] space-y-2">
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <FolderOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
              Otevřený projekt
            </span>
          </div>
          <span
            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
              isDirty
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
            }`}
            title={
              autosaveEnabled
                ? 'Automatické ukládání je zapnuto'
                : 'Automatické ukládání je vypnuto — uložte ručně'
            }
          >
            {isDirty ? '● Neuloženo' : '✓ Uloženo'}
          </span>
        </div>

        {/* Active Project Title + Rename + Device Switch */}
        {editingName ? (
          <div className="flex items-center gap-1">
            <input
              autoFocus
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') setEditingName(false);
              }}
              className="flex-1 min-w-0 bg-[#0b0e14] border border-sky-500/60 rounded px-1.5 py-0.5 text-xs text-slate-100 outline-none"
            />
            <button
              type="button"
              onClick={commitRename}
              className="p-1 rounded bg-emerald-600/30 text-emerald-300 hover:bg-emerald-600/50"
              title="Potvrdit název"
            >
              <Check className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setEditingName(false)}
              className="p-1 rounded bg-slate-700/40 text-slate-300 hover:bg-slate-700"
              title="Zrušit"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-1.5">
            <div className="min-w-0">
              <div
                className="text-xs font-semibold text-slate-100 truncate"
                title={activeProject.description || activeProject.name}
              >
                {activeProject.name}
              </div>
              <div className="text-[10px] text-slate-500 truncate">
                {activeProject.isExample ? 'Ukázkový projekt' : 'Vlastní lokální projekt'}
              </div>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setNameDraft(activeProject.name);
                  setEditingName(true);
                }}
                title="Přejmenovat projekt"
                className="p-1 rounded hover:bg-[#1e293b] text-slate-400 hover:text-slate-200"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onDuplicateProject(activeProject)}
                title="Vytvořit kopii projektu"
                className="p-1 rounded hover:bg-[#1e293b] text-slate-400 hover:text-slate-200"
              >
                <Copy className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Project Primary GAL Chip Selector */}
        <div className="flex items-center justify-between gap-2 text-[11px] bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1">
          <span className="text-slate-400 shrink-0">Obvod GAL:</span>
          <select
            value={activeProject.deviceId}
            onChange={(e) => onSwitchDevice(e.target.value as DeviceId)}
            className="bg-transparent text-sky-300 font-mono text-[11px] outline-none cursor-pointer text-right"
            title="Změnit cílový obvod GAL tohoto projektu"
          >
            <option value="GAL16V8D" className="bg-[#0b0e14]">
              GAL16V8D (DIP20)
            </option>
            <option value="GAL22V10D" className="bg-[#0b0e14]">
              GAL22V10D (DIP24)
            </option>
          </select>
        </div>

        {/* Project Files Tree */}
        <div className="space-y-0.5 pt-0.5 max-h-[176px] overflow-y-auto pr-0.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 px-1 pb-0.5">
            Soubory projektu
          </div>
          {projectFiles.map((f) => {
            const Icon = f.icon;
            const isSel = activeTab === f.tab;
            return (
              <button
                key={f.tab}
                type="button"
                onClick={() => onSelectTab(f.tab)}
                className={`w-full flex items-center justify-between gap-1.5 px-1.5 py-1 rounded text-[11px] transition-colors ${
                  isSel
                    ? 'bg-[#1a263d] text-slate-100 border border-[#2d4066]'
                    : 'text-slate-300 hover:bg-[#141c2c] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-1.5 min-w-0 font-mono">
                  <Icon className="w-3 h-3 text-sky-400 shrink-0" />
                  <span className="truncate">{f.filename}</span>
                </span>
                <span
                  className={`text-[10px] font-mono shrink-0 ${
                    f.statusTone === 'ok'
                      ? 'text-emerald-400'
                      : f.statusTone === 'err'
                        ? 'text-rose-400'
                        : f.statusTone === 'accent'
                          ? 'text-sky-300'
                          : 'text-slate-500'
                  }`}
                >
                  {f.meta}
                </span>
              </button>
            );
          })}
        </div>

        {/* File Import / Export Actions */}
        <div className="flex items-center gap-1 text-[10px]">
          <button
            type="button"
            onClick={onImportCupl}
            className="flex-1 px-1.5 py-1 rounded border border-[#1e293b] bg-[#111622] hover:bg-[#1e293b] text-slate-300 truncate"
          >
            Import .pld
          </button>
          <button
            type="button"
            onClick={onExportCupl}
            className="flex-1 px-1.5 py-1 rounded border border-[#1e293b] bg-[#111622] hover:bg-[#1e293b] text-slate-300 truncate"
          >
            Export .pld
          </button>
        </div>
      </div>

      {/* All Projects List */}
      <div className="p-2 flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between pb-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setProjectsExpanded((v) => !v)}
            className="flex items-center gap-1 text-[11px] font-semibold text-slate-300 hover:text-white"
          >
            {projectsExpanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
            <span>Všechny projekty ({projects.length})</span>
          </button>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onOpenNewModal}
              title="Nový projekt"
              className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onImportProjectJson}
              title="Importovat JSON projekt"
              className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onExportProjectJson}
              title="Exportovat otevřený projekt jako JSON"
              className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {projectsExpanded && (
          <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
            {projects.map((p) => {
              const isSel = p.id === activeProject.id;
              return (
                <div
                  key={p.id}
                  onClick={() => onSelectProject(p)}
                  className={`group flex items-center justify-between px-2 py-1.5 rounded text-xs cursor-pointer ${
                    isSel
                      ? 'bg-[#162033] text-slate-100 border border-[#2d4066]'
                      : 'text-slate-400 hover:bg-[#131926] hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-medium">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-500">
                      <span>{p.deviceId === 'GAL16V8D' ? 'GAL16V8' : 'GAL22V10'}</span>
                      {isSel && <span className="text-sky-400">· otevřený</span>}
                    </div>
                  </div>
                  {!p.isExample && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteProject(p.id);
                      }}
                      title="Smazat projekt"
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
