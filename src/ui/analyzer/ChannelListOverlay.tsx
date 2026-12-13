import { evaluateBusAt, sampleChannelAt } from '../../core/sim/exporters';
import { LABEL_COL_W, ROW_H } from './waveformCanvas';
import type {
  AnalyzerChannelConfig,
  BusDefinition,
  SimulationSnapshot,
} from '../../core/types';
import { ArrowDown, ArrowUp } from 'lucide-react';

interface ChannelListOverlayProps {
  visibleChannels: AnalyzerChannelConfig[];
  allChannels: AnalyzerChannelConfig[];
  buses: BusDefinition[];
  snapshot: SimulationSnapshot | null;
  selectedChannelId: string | null;
  cursorAPs: number | null;
  onSelectChannel: (id: string) => void;
  onCycleBusRadix: (busName: string) => void;
  onMoveChannel: (fullIdx: number, dir: -1 | 1) => void;
}

export function ChannelListOverlay({
  visibleChannels,
  allChannels,
  buses,
  snapshot,
  selectedChannelId,
  cursorAPs,
  onSelectChannel,
  onCycleBusRadix,
  onMoveChannel,
}: ChannelListOverlayProps) {
  return (
    <div
      className="absolute left-0 top-[26px] pointer-events-auto"
      style={{ width: LABEL_COL_W }}
    >
      {visibleChannels.map((ch) => {
        const fullIdx = allChannels.findIndex((c) => c.id === ch.id);
        const isSel = selectedChannelId === ch.id;
        const bus = ch.kind === 'bus' ? buses.find((b) => b.name === ch.target) : null;
        const curSample =
          snapshot && ch.kind === 'signal'
            ? sampleChannelAt(snapshot.history[ch.target], cursorAPs ?? snapshot.timePs)
            : snapshot && bus
              ? evaluateBusAt(bus, snapshot.history, cursorAPs ?? snapshot.timePs).text
              : '—';

        return (
          <div
            key={ch.id}
            onClick={() => onSelectChannel(ch.id)}
            className={`flex items-center justify-between px-2 border-b border-[#141d2e] text-[11px] cursor-pointer ${
              isSel ? 'bg-[#162033]' : 'bg-[#0d121d]'
            }`}
            style={{ height: ROW_H }}
          >
            <div className="flex items-center gap-1 min-w-0">
              <span
                className={`font-mono truncate ${
                  ch.kind === 'bus' ? 'text-sky-300' : 'text-slate-200'
                }`}
              >
                {ch.label}
              </span>
              {bus && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCycleBusRadix(bus.name);
                  }}
                  className="text-[9px] font-mono px-1 rounded bg-[#1e293b] text-sky-400 hover:text-white shrink-0"
                >
                  {bus.radix}
                </button>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span className="font-mono text-[10px] text-emerald-400">{curSample}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveChannel(fullIdx, -1);
                }}
                className="text-slate-600 hover:text-slate-300"
                title="Posunout nahoru"
              >
                <ArrowUp className="w-2.5 h-2.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveChannel(fullIdx, 1);
                }}
                className="text-slate-600 hover:text-slate-300"
                title="Posunout dolů"
              >
                <ArrowDown className="w-2.5 h-2.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
