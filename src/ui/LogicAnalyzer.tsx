import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  evaluateBusAt,
  exportWaveformsToCsv,
  exportWaveformsToVcd,
  formatTimePs,
  sampleChannelAt,
} from '../core/sim/exporters';
import type {
  AnalyzerChannelConfig,
  BusDefinition,
  SimulationSnapshot,
} from '../core/types';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  ChevronLeft,
  ChevronRight,
  Download,
  ArrowUp,
  ArrowDown,
  Magnet,
  X,
} from 'lucide-react';

function formatFrequencyFromDeltaPs(deltaPs: number): string {
  if (deltaPs <= 0) return '—';
  const hz = 1e12 / deltaPs;
  if (hz >= 1e9) return `${(hz / 1e9).toFixed(2)} GHz`;
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(3).replace(/\.?0+$/, '')} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(2).replace(/\.?0+$/, '')} kHz`;
  return `${hz.toFixed(1).replace(/\.0$/, '')} Hz`;
}

interface LogicAnalyzerProps {
  snapshot: SimulationSnapshot | null;
  channels: AnalyzerChannelConfig[];
  buses: BusDefinition[];
  onChangeChannels: (next: AnalyzerChannelConfig[]) => void;
  onChangeBuses: (next: BusDefinition[]) => void;
  focusTimePs?: number | null;
  projectName: string;
  projectId?: string;
  refClockPeriodPs?: number | null;
  isRunning?: boolean;
}

const LABEL_COL_W = 172;
const ROW_H = 30;
const HEADER_H = 26;

export function LogicAnalyzer({
  snapshot,
  channels,
  buses,
  onChangeChannels,
  onChangeBuses,
  focusTimePs,
  projectName,
  projectId,
  refClockPeriodPs,
  isRunning,
}: LogicAnalyzerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [viewStartPs, setViewStartPs] = useState(0);
  const [viewSpanPs, setViewSpanPs] = useState(2_500_000); // 2.5 us default (10 divs * 250 ns)
  const [autoFollow, setAutoFollow] = useState(true);
  const [cursorAPs, setCursorAPs] = useState<number | null>(null);
  const [cursorBPs, setCursorBPs] = useState<number | null>(null);
  const [activeCursorMode, setActiveCursorMode] = useState<'A' | 'B'>('A');
  const [edgeSnap, setEdgeSnap] = useState(true);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(
    channels[0]?.id ?? null
  );
  const [draggingPan, setDraggingPan] = useState<{ startX: number; origStart: number } | null>(
    null
  );

  const visibleChannels = useMemo(() => channels.filter((c) => c.visible), [channels]);

  const maxTimePs = useMemo(() => {
    if (!snapshot) return 2_500_000;
    return Math.max(250_000, snapshot.timePs);
  }, [snapshot]);

  // Auto-adapt time scale when project or reference clock frequency changes
  useEffect(() => {
    const targetSpan =
      refClockPeriodPs && refClockPeriodPs > 0
        ? Math.max(100_000, Math.min(1_000_000_000_000_000, Math.round(refClockPeriodPs * 5)))
        : 2_500_000;
    setViewStartPs(0);
    setViewSpanPs(targetSpan);
  }, [projectId, refClockPeriodPs]);

  // Keep live simulation time in view when autoFollow is active
  useEffect(() => {
    if (!autoFollow || !snapshot) return;
    if (snapshot.timePs === 0) {
      setViewStartPs(0);
      return;
    }
    if (isRunning && snapshot.timePs > viewStartPs + viewSpanPs) {
      setViewStartPs(Math.max(0, Math.round(snapshot.timePs - viewSpanPs * 0.85)));
    }
  }, [autoFollow, isRunning, snapshot, viewStartPs, viewSpanPs]);

  // Jump to violation timestamp when requested
  useEffect(() => {
    if (focusTimePs === undefined || focusTimePs === null) return;
    setCursorAPs(focusTimePs);
    setViewStartPs(Math.max(0, focusTimePs - Math.round(viewSpanPs / 2)));
  }, [focusTimePs, viewSpanPs]);

  const fitAll = () => {
    setViewStartPs(0);
    setViewSpanPs(Math.max(100_000, Math.round(maxTimePs * 1.05)));
  };

  const zoomBy = (factor: number) => {
    const center = viewStartPs + viewSpanPs / 2;
    const nextSpan = Math.max(
      10_000,
      Math.min(1_000_000_000_000_000, Math.round(viewSpanPs * factor))
    );
    setViewSpanPs(nextSpan);
    setViewStartPs(Math.max(0, Math.round(center - nextSpan / 2)));
  };

  const jumpEdge = (dir: 'prev' | 'next') => {
    if (!snapshot || !selectedChannelId) return;
    const ch = channels.find((c) => c.id === selectedChannelId);
    if (!ch || ch.kind !== 'signal') return;
    const trs = snapshot.history[ch.target] ?? [];
    const refTime = cursorAPs ?? viewStartPs;
    if (dir === 'next') {
      const found = trs.find((t) => t.timePs > refTime);
      if (found) {
        setCursorAPs(found.timePs);
        if (found.timePs < viewStartPs || found.timePs > viewStartPs + viewSpanPs) {
          setViewStartPs(Math.max(0, found.timePs - Math.round(viewSpanPs / 2)));
        }
      }
    } else {
      const reversed = [...trs].reverse();
      const found = reversed.find((t) => t.timePs < refTime);
      if (found) {
        setCursorAPs(found.timePs);
        if (found.timePs < viewStartPs || found.timePs > viewStartPs + viewSpanPs) {
          setViewStartPs(Math.max(0, found.timePs - Math.round(viewSpanPs / 2)));
        }
      }
    }
  };

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Draw Canvas Waveforms
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const width = container.clientWidth;
    const height = Math.max(140, HEADER_H + visibleChannels.length * ROW_H + 8);

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, width, height);

    const waveW = Math.max(100, width - LABEL_COL_W);
    const timeToX = (t: number) => LABEL_COL_W + ((t - viewStartPs) / viewSpanPs) * waveW;

    // Header strip & grid divisions (10 divs)
    ctx.fillStyle = '#0f1420';
    ctx.fillRect(0, 0, width, HEADER_H);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, HEADER_H);
    ctx.lineTo(width, HEADER_H);
    ctx.stroke();

    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#64748b';
    for (let d = 0; d <= 10; d++) {
      const x = LABEL_COL_W + (d / 10) * waveW;
      ctx.strokeStyle = d === 0 ? '#334155' : '#141d2e';
      ctx.beginPath();
      ctx.moveTo(x, HEADER_H);
      ctx.lineTo(x, height);
      ctx.stroke();
      if (d < 10) {
        const t = viewStartPs + (d / 10) * viewSpanPs;
        ctx.fillText(formatTimePs(Math.round(t)), x + 4, 17);
      }
    }

    // Draw rows
    visibleChannels.forEach((ch, idx) => {
      const yTop = HEADER_H + idx * ROW_H;
      const yHigh = yTop + 6;
      const yMid = yTop + ROW_H / 2;
      const yLow = yTop + ROW_H - 6;

      // Subtle row separator
      ctx.strokeStyle = '#141d2e';
      ctx.beginPath();
      ctx.moveTo(0, yTop + ROW_H);
      ctx.lineTo(width, yTop + ROW_H);
      ctx.stroke();

      if (!snapshot) return;

      if (ch.kind === 'signal') {
        const trs = snapshot.history[ch.target] ?? [];
        const viewEndPs = viewStartPs + viewSpanPs;
        const startVal = sampleChannelAt(trs, viewStartPs);

        // Build visible segments
        const visibleTrs = trs.filter((t) => t.timePs > viewStartPs && t.timePs <= viewEndPs);
        const segments: Array<{ t0: number; t1: number; val: string }> = [];
        let curT = viewStartPs;
        let curVal = startVal;
        for (const tr of visibleTrs) {
          segments.push({ t0: curT, t1: tr.timePs, val: curVal });
          curT = tr.timePs;
          curVal = tr.value;
        }
        const drawEnd = Math.min(viewEndPs, Math.max(viewStartPs, snapshot.timePs));
        if (drawEnd > curT) {
          segments.push({ t0: curT, t1: drawEnd, val: curVal });
        }

        // Draw waveform segments
        let prevY: number | null = null;
        for (const seg of segments) {
          const x0 = Math.max(LABEL_COL_W, timeToX(seg.t0));
          const x1 = Math.min(width, timeToX(seg.t1));
          if (x1 <= x0) continue;

          if (seg.val === 'X') {
            ctx.fillStyle = 'rgba(245, 158, 11, 0.18)';
            ctx.fillRect(x0, yHigh, x1 - x0, yLow - yHigh);
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(x0, yHigh);
            ctx.lineTo(x1, yHigh);
            ctx.moveTo(x0, yLow);
            ctx.lineTo(x1, yLow);
            ctx.stroke();
            prevY = yMid;
          } else if (seg.val === 'Z') {
            ctx.strokeStyle = '#64748b';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(x0, yMid);
            ctx.lineTo(x1, yMid);
            ctx.stroke();
            ctx.setLineDash([]);
            prevY = yMid;
          } else {
            const y = seg.val === '1' ? yHigh : yLow;
            ctx.strokeStyle = '#22c55e';
            ctx.lineWidth = 1.75;
            ctx.beginPath();
            if (prevY !== null && prevY !== y) {
              ctx.moveTo(x0, prevY);
              ctx.lineTo(x0, y);
            } else {
              ctx.moveTo(x0, y);
            }
            ctx.lineTo(x1, y);
            ctx.stroke();
            prevY = y;
          }
        }
      } else {
        // Bus channel
        const bus = buses.find((b) => b.name === ch.target);
        if (!bus) return;
        const viewEndPs = viewStartPs + viewSpanPs;
        const changeTimes = new Set<number>([viewStartPs]);
        for (const m of bus.members) {
          for (const tr of snapshot.history[m.wireName] ?? []) {
            if (tr.timePs > viewStartPs && tr.timePs <= viewEndPs) {
              changeTimes.add(tr.timePs);
            }
          }
        }
        const sorted = Array.from(changeTimes).sort((a, b) => a - b);
        const drawEnd = Math.min(viewEndPs, Math.max(viewStartPs, snapshot.timePs));

        for (let i = 0; i < sorted.length; i++) {
          const t0 = sorted[i];
          const t1 = i + 1 < sorted.length ? sorted[i + 1] : drawEnd;
          if (t1 <= t0) continue;
          const x0 = Math.max(LABEL_COL_W, timeToX(t0));
          const x1 = Math.min(width, timeToX(t1));
          const w = x1 - x0;
          if (w < 2) continue;

          const decoded = evaluateBusAt(bus, snapshot.history, t0);
          const stroke = decoded.hasX ? '#f59e0b' : decoded.hasZ ? '#64748b' : '#38bdf8';
          const fill = decoded.hasX
            ? 'rgba(245, 158, 11, 0.14)'
            : 'rgba(56, 189, 248, 0.10)';

          ctx.fillStyle = fill;
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1.4;
          const slant = Math.min(4, w / 4);
          ctx.beginPath();
          ctx.moveTo(x0, yMid);
          ctx.lineTo(x0 + slant, yHigh);
          ctx.lineTo(x1 - slant, yHigh);
          ctx.lineTo(x1, yMid);
          ctx.lineTo(x1 - slant, yLow);
          ctx.lineTo(x0 + slant, yLow);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          if (w > 28) {
            ctx.fillStyle = decoded.hasX ? '#fbbf24' : '#7dd3fc';
            ctx.font = '10px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(decoded.text, (x0 + x1) / 2, yMid + 3.5, w - 10);
            ctx.textAlign = 'left';
          }
        }
      }
    });

    // Violation markers
    if (snapshot) {
      for (const v of snapshot.violations) {
        if (v.timePs >= viewStartPs && v.timePs <= viewStartPs + viewSpanPs) {
          const vx = timeToX(v.timePs);
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(vx, HEADER_H);
          ctx.lineTo(vx, height);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    // Measurement Cursors A & B + shaded span
    if (cursorAPs !== null && cursorBPs !== null) {
      const rawAx = timeToX(cursorAPs);
      const rawBx = timeToX(cursorBPs);
      const leftX = Math.max(LABEL_COL_W, Math.min(rawAx, rawBx));
      const rightX = Math.min(width, Math.max(rawAx, rawBx));
      if (rightX > leftX && rightX > LABEL_COL_W && leftX < width) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.fillRect(leftX, HEADER_H, rightX - leftX, height - HEADER_H);

        const dimY = HEADER_H + 11;
        if (rightX - leftX > 16) {
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(leftX, dimY);
          ctx.lineTo(rightX, dimY);
          ctx.moveTo(leftX, dimY - 4);
          ctx.lineTo(leftX, dimY + 4);
          ctx.moveTo(rightX, dimY - 4);
          ctx.lineTo(rightX, dimY + 4);
          ctx.stroke();

          const dPs = Math.abs(cursorBPs - cursorAPs);
          const dimText =
            dPs > 0
              ? `Δt ${formatTimePs(dPs)} · ${formatFrequencyFromDeltaPs(dPs)}`
              : 'Δt 0 ps';
          ctx.font = '10px "JetBrains Mono", monospace';
          const textW = ctx.measureText(dimText).width;
          if (rightX - leftX > textW + 14) {
            const midX = (leftX + rightX) / 2;
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(midX - textW / 2 - 4, dimY - 7, textW + 8, 14);
            ctx.fillStyle = '#e2e8f0';
            ctx.textAlign = 'center';
            ctx.fillText(dimText, midX, dimY + 3.5);
            ctx.textAlign = 'left';
          }
        }
      }
    }

    if (cursorAPs !== null && cursorAPs >= viewStartPs && cursorAPs <= viewStartPs + viewSpanPs) {
      const cx = timeToX(cursorAPs);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, height);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.fillText('A', cx + 3, 12);
    }
    if (cursorBPs !== null && cursorBPs >= viewStartPs && cursorBPs <= viewStartPs + viewSpanPs) {
      const cx = timeToX(cursorBPs);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, height);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.fillText('B', cx + 3, 12);
    }

    // Left label column overlay
    ctx.fillStyle = '#0d121d';
    ctx.fillRect(0, HEADER_H, LABEL_COL_W, height - HEADER_H);
    ctx.strokeStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(LABEL_COL_W, 0);
    ctx.lineTo(LABEL_COL_W, height);
    ctx.stroke();
  }, [snapshot, visibleChannels, buses, viewStartPs, viewSpanPs, cursorAPs, cursorBPs]);

  const snapTimeToNearestEdge = (rawPs: number, waveW: number): number => {
    if (!edgeSnap || !snapshot) return rawPs;
    const tolPs = Math.max(1, Math.round((12 / waveW) * viewSpanPs));
    let bestTime = rawPs;
    let bestDist = tolPs + 1;
    const viewEndPs = viewStartPs + viewSpanPs;

    const considerSignal = (sigName: string) => {
      const trs = snapshot.history[sigName];
      if (!trs) return;
      for (const tr of trs) {
        if (tr.timePs < viewStartPs - tolPs || tr.timePs > viewEndPs + tolPs) continue;
        const dist = Math.abs(tr.timePs - rawPs);
        if (dist < bestDist) {
          bestDist = dist;
          bestTime = tr.timePs;
        }
      }
    };

    for (const ch of visibleChannels) {
      if (ch.kind === 'signal') {
        considerSignal(ch.target);
      } else {
        const bus = buses.find((b) => b.name === ch.target);
        if (bus) {
          for (const m of bus.members) {
            considerSignal(m.wireName);
          }
        }
      }
    }
    return bestTime;
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    if (x <= LABEL_COL_W) return;
    const waveW = Math.max(100, rect.width - LABEL_COL_W);
    const rawPs = Math.max(0, Math.round(viewStartPs + ((x - LABEL_COL_W) / waveW) * viewSpanPs));
    const snappedPs = snapTimeToNearestEdge(rawPs, waveW);
    if (e.shiftKey || activeCursorMode === 'B') {
      setCursorBPs(snappedPs);
    } else {
      setCursorAPs(snappedPs);
    }
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
      zoomBy(e.deltaY < 0 ? 0.8 : 1.25);
    } else {
      setViewStartPs((s) => Math.max(0, Math.round(s + (e.deltaX / 300) * viewSpanPs)));
    }
  };

  const moveChannel = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= channels.length) return;
    const copy = [...channels];
    const [item] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, item);
    onChangeChannels(copy);
  };

  const cycleBusRadix = (busName: string) => {
    const order: Array<'hex' | 'bin' | 'dec'> = ['hex', 'bin', 'dec'];
    onChangeBuses(
      buses.map((b) => {
        if (b.name !== busName) return b;
        const next = order[(order.indexOf(b.radix) + 1) % order.length];
        return { ...b, radix: next };
      })
    );
  };

  const divTimeText = formatTimePs(Math.round(viewSpanPs / 10));
  const deltaPs =
    cursorAPs !== null && cursorBPs !== null ? Math.abs(cursorBPs - cursorAPs) : null;

  return (
    <div className="flex flex-col h-full bg-[#090d14]">
      {/* Toolbar */}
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

        {/* Cursor Measurements & Controls */}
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
            onClick={() => setEdgeSnap((v) => !v)}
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
              onClick={() => {
                setCursorAPs(null);
                setCursorBPs(null);
              }}
              title="Skrýt měřicí kurzory"
              className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1e293b]"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Zoom & Edge & Export */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => jumpEdge('prev')}
            title="Předchozí hrana vybraného kanálu"
            className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => jumpEdge('next')}
            title="Další hrana vybraného kanálu"
            className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(0.7)}
            title="Přiblížit časovou osu"
            className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1.4)}
            title="Oddálit časovou osu"
            className="p-1 rounded hover:bg-[#1e293b] text-slate-300"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setAutoFollow((v) => !v)}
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
            onClick={fitAll}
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
              downloadFile(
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
              downloadFile(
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

      {/* Scrollable Waveform Canvas + Interactive Channel Labels Overlay */}
      <div
        ref={containerRef}
        className="relative flex-1 overflow-y-auto overflow-x-hidden"
        onMouseDown={(e) => {
          const rect = containerRef.current?.getBoundingClientRect();
          if (rect && e.clientX - rect.left > LABEL_COL_W && e.button === 1) {
            setDraggingPan({ startX: e.clientX, origStart: viewStartPs });
          }
        }}
        onMouseMove={(e) => {
          if (draggingPan && containerRef.current) {
            const waveW = Math.max(100, containerRef.current.clientWidth - LABEL_COL_W);
            const dx = e.clientX - draggingPan.startX;
            setViewStartPs(Math.max(0, Math.round(draggingPan.origStart - (dx / waveW) * viewSpanPs)));
          }
        }}
        onMouseUp={() => setDraggingPan(null)}
      >
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClick}
          onWheel={handleCanvasWheel}
          className="block cursor-crosshair"
        />

        {/* Channel labels column positioned over left strip */}
        <div
          className="absolute left-0 top-[26px] pointer-events-auto"
          style={{ width: LABEL_COL_W }}
        >
          {visibleChannels.map((ch) => {
            const fullIdx = channels.findIndex((c) => c.id === ch.id);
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
                onClick={() => setSelectedChannelId(ch.id)}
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
                        cycleBusRadix(bus.name);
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
                      moveChannel(fullIdx, -1);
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
                      moveChannel(fullIdx, 1);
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
      </div>
    </div>
  );
}
