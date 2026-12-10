import {
  FileCode2,
  Cpu,
  Network,
  Grid,
  Binary,
  ListChecks,
  FileText,
  GitCompare,
} from 'lucide-react';
import type { CompilationOutput, ProjectData } from '../core/types';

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
  activeProject: ProjectData;
  compilation: CompilationOutput | null;
  hasImportedJedec: boolean;
  activeTab: ProjectViewTab;
  onSelectTab: (tab: ProjectViewTab) => void;
  onImportCupl: () => void;
  onExportCupl: () => void;
}

export function ProjectExplorer({
  activeProject,
  compilation,
  hasImportedJedec,
  activeTab,
  onSelectTab,
  onImportCupl,
  onExportCupl,
}: ProjectExplorerProps) {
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

  return (
    <div className="shrink-0 p-2.5 bg-[#0f1522] border-b border-[#1e293b] space-y-2">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Soubory projektu
        </span>
        <span className="text-[10px] font-mono text-slate-500">
          {activeProject.deviceId === 'GAL16V8D'
            ? 'GAL16V8'
            : activeProject.deviceId === 'GAL20V8D'
              ? 'GAL20V8'
              : 'GAL22V10'}
        </span>
      </div>

      <div className="space-y-0.5">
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
                className={`text-[10px] font-mono tabular-nums shrink-0 ${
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

      <div className="flex items-center gap-1.5 text-[11px] pt-0.5">
        <button
          type="button"
          onClick={onImportCupl}
          className="flex-1 px-2 py-1 rounded border border-[#1e293b] bg-[#111622] hover:bg-[#1e293b] text-slate-300 truncate"
        >
          Import .pld
        </button>
        <button
          type="button"
          onClick={onExportCupl}
          className="flex-1 px-2 py-1 rounded border border-[#1e293b] bg-[#111622] hover:bg-[#1e293b] text-slate-300 truncate"
        >
          Export .pld
        </button>
      </div>
    </div>
  );
}

