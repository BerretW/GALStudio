import React from 'react';
import { formatTimePs } from '../../core/sim/exporters';
import type {
  AnalyzerChannelConfig,
  BusDefinition,
  Diagnostic,
  ProjectData,
} from '../../core/types';
import type { SimulationSnapshot } from '../../core/workers/simClient';
import { LogicAnalyzer } from '../LogicAnalyzer';
import type { BottomTab } from './workspaceTypes';

interface BottomDockProps {
  height: number;
  bottomTab: BottomTab;
  onSelectBottomTab: (tab: BottomTab) => void;
  activeProject: ProjectData;
  snapshot: SimulationSnapshot | null;
  allDiagnostics: Diagnostic[];
  focusAnalyzerTimePs: number | null;
  refClockPeriodPs: number | null;
  isRunning: boolean;
  onChangeChannels: (next: AnalyzerChannelConfig[]) => void;
  onChangeBuses: (next: BusDefinition[]) => void;
  onJumpToDiagnosticLocation: (line: number, column: number) => void;
  onJumpToViolationTime: (timePs: number) => void;
}

export const BottomDock: React.FC<BottomDockProps> = ({
  height,
  bottomTab,
  onSelectBottomTab,
  activeProject,
  snapshot,
  allDiagnostics,
  focusAnalyzerTimePs,
  refClockPeriodPs,
  isRunning,
  onChangeChannels,
  onChangeBuses,
  onJumpToDiagnosticLocation,
  onJumpToViolationTime,
}) => {
  return (
    <div style={{ height }} className="shrink-0 flex flex-col bg-[#090d14]">
      <div className="h-8 shrink-0 bg-[#111622] border-b border-[#1e293b] px-3 flex items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => onSelectBottomTab('analyzer')}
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
          onClick={() => onSelectBottomTab('diagnostics')}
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
            onChangeChannels={onChangeChannels}
            onChangeBuses={onChangeBuses}
            focusTimePs={focusAnalyzerTimePs}
            projectName={activeProject.name}
            projectId={activeProject.id}
            refClockPeriodPs={refClockPeriodPs}
            isRunning={isRunning}
          />
        ) : (
          <div className="h-full overflow-y-auto p-3 font-mono text-xs space-y-1.5">
            {allDiagnostics.length === 0 && (snapshot?.violations.length ?? 0) === 0 && (
              <div className="text-slate-500">
                Žádné chyby ani varování. Připraveno k simulaci.
              </div>
            )}
            {allDiagnostics.map((d, i) => (
              <div
                key={`diag_${i}`}
                onClick={() => {
                  if (d.location) {
                    onJumpToDiagnosticLocation(d.location.line, d.location.column);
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
                onClick={() => onJumpToViolationTime(v.timePs)}
                className="px-2.5 py-1.5 rounded border border-rose-500/30 bg-rose-500/10 flex items-center justify-between cursor-pointer hover:bg-rose-500/20"
              >
                <div>
                  <span className="text-rose-400 mr-2">[SIM:{v.kind.toUpperCase()}]</span>
                  <span className="text-slate-100">{v.message}</span>
                </div>
                <span className="text-rose-300 shrink-0 ml-3">{formatTimePs(v.timePs)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
