import {
  exportWaveformsToCsv,
  exportWaveformsToVcd,
  formatTimePs,
} from '../../core/sim/exporters';
import { formatFrequencyFromDeltaPs } from './waveformCanvas';
import type {
  AnalyzerChannelConfig,
  BusDefinition,
  SimulationSnapshot,
} from '../../core/types';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  ChevronLeft,
  ChevronRight,
  Download,
  Magnet,
  X,
} from 'lucide-react';

interface AnalyzerToolbarProps {
  divTimeText: string;
  snapshot: SimulationSnapshot | null;
  channels: AnalyzerChannelConfig[];
  buses: BusDefinition[];
  projectName: string;
  activeCursorMode: 'A' | 'B';
  setActiveCursorMode: (mode: 'A' | 'B') => void;
  edgeSnap: boolean;
  onToggleEdgeSnap: () => void;
  cursorAPs: number | null;
  cursorBPs: number | null;
  deltaPs: number | null;
  onClearCursors: () => void;
  onJumpEdge: (dir: 'prev' | 'next') => void;
  onZoomBy: (factor: number) => void;
  autoFollow: boolean;
  onToggleAutoFollow: () => void;
  onFitAll: () => void;
  onDownloadFile: (filename: string, content: string, mime: string) => void;
}

export function AnalyzerToolbar({
  divTimeText,
  snapshot,
  channels,
  buses,
  projectName,
  activeCursorMode,
  setActiveCursorMode,
  edgeSnap,
  onToggleEdgeSnap,
  cursorAPs,
  cursorBPs,
  deltaPs,
  onClearCursors,
  onJumpEdge,
  onZoomBy,
  autoFollow,
  onToggleAutoFollow,
  onFitAll,
  onDownloadFile,
}: AnalyzerToolbarProps) {
  return (
    <div className="flex items-center justify-between px-3 py-1 bg-[#111622] border-b border-[#1e293b] text-xs gap-3 overflow-x-auto">
      <div className="flex items-center gap-2 shrink-0">
        <span className="font-semibold text-slate-200 whitespace-nowrap">Logic Analyzer</span>
        <span className="text-slate-600">·</span>
        <span className="font-mono text-slate-400 whitespace-nowrap">{divTimeText} / div</span>
        {snapshot?.historyTruncated && (
          <span className="text-amber-400 font-medium whitespace-nowrap">
            (Záznam zkrácen na limit přechodů)
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 font-mono text-[11px] shrink-0 tabular-nums">
        <div className="flex items-center rounded border border-[#1e293b] bg-[#0b0e14] overflow-hidden">
          <button
            type="button"
            onClick={() => setActiveCursorMode('A')}
            title="Levý klik umístí kurzor A"
            className={`px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
              activeCursorMode === 'A'
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Kurzor A
          </button>
          <button
            type="button"
            onClick={() => setActiveCursorMode('B')}
            title="Levý klik umístí kurzor B (nebo kdykoli Shift+klik)"
            className={`px-1.5 py-0.5 text-[10px] font-semibold border-l border-[#1e293b] whitespace-nowrap ${
              activeCursorMode === 'B'
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Kurzor B
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleEdgeSnap}
          title="Přichytávat kurzory k nejbližší hraně signálu"
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] whitespace-nowrap ${
            edgeSnap
              ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
              : 'bg-[#161c2a] border-[#1e293b] text-slate-400 hover:text-slate-200'
          }`}
        >
          <Magnet className="w-3 h-3" />
          <span>Hrana</span>
        </button>

        <span className="text-sky-400 whitespace-nowrap">
          A: {cursorAPs !== null ? formatTimePs(cursorAPs) : '—'}
        </span>
        <span className="text-amber-400 whitespace-nowrap">
          B: {cursorBPs !== null ? formatTimePs(cursorBPs) : '—'}
        </span>
        <span className="text-slate-200 whitespace-nowrap">
          Δt: {deltaPs !== null ? formatTimePs(deltaPs) : '—'}
        </span>
        <span className="text-emerald-300 whitespace-nowrap">
          f: {deltaPs !== null && deltaPs > 0 ? formatFrequencyFromDeltaPs(deltaPs) : '—'}
        </span>

        {(cursorAPs !== null || cursorBPs !== null) && (
          <button
            type="button"
            onClick={onClearCursors}
            title="Skrýt měřicí kurzory"
            className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1e293b]"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => onJumpEdge('prev')}
          title="Předchozí hrana vybraného kanálu"
          className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onJumpEdge('next')}
          title="Další hrana vybraného kanálu"
          className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onZoomBy(0.7)}
          title="Přiblížit časovou osu"
          className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onZoomBy(1.4)}
          title="Oddálit časovou osu"
          className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onToggleAutoFollow}
          title="Automaticky posouvat osu podle běžící simulace"
          className={`px-2 py-0.5 rounded border text-[11px] whitespace-nowrap ${
            autoFollow
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              : 'bg-[#161c2a] border-[#1e293b] text-slate-400 hover:text-slate-200'
          }`}
        >
          Sledovat
        </button>
        <button
          type="button"
          onClick={onFitAll}
          title="Přizpůsobit celý záznam"
          className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={!snapshot}
          onClick={() =>
            snapshot &&
            onDownloadFile(
              `${projectName.replace(/\s+/g, '_')}.csv`,
              exportWaveformsToCsv(snapshot, channels, buses),
              'text/csv'
            )
          }
          className="ml-1 flex items-center gap-1 px-2 py-0.5 rounded border border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-slate-300 whitespace-nowrap"
        >
          <Download className="w-3 h-3" />
          <span>CSV</span>
        </button>
        <button
          type="button"
          disabled={!snapshot}
          onClick={() =>
            snapshot &&
            onDownloadFile(
              `${projectName.replace(/\s+/g, '_')}.vcd`,
              exportWaveformsToVcd(snapshot, channels, buses, projectName),
              'text/plain'
            )
          }
          className="flex items-center gap-1 px-2 py-0.5 rounded border border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-slate-300 whitespace-nowrap"
        >
          <Download className="w-3 h-3" />
          <span>VCD</span>
        </button>
      </div>
    </div>
  );
}
