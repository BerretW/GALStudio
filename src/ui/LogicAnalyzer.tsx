import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatTimePs } from '../core/sim/exporters';
import { AnalyzerToolbar } from './analyzer/AnalyzerToolbar';
import { ChannelListOverlay } from './analyzer/ChannelListOverlay';
import {
  LABEL_COL_W,
  renderLogicAnalyzerCanvas,
  snapTimeToNearestEdge,
} from './analyzer/waveformCanvas';
import type {
  AnalyzerChannelConfig,
  BusDefinition,
  SimulationSnapshot,
} from '../core/types';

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
  const [viewSpanPs, setViewSpanPs] = useState(2_500_000);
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

  useEffect(() => {
    const targetSpan =
      refClockPeriodPs && refClockPeriodPs > 0
        ? Math.max(100_000, Math.min(1_000_000_000_000_000, Math.round(refClockPeriodPs * 5)))
        : 2_500_000;
    setViewStartPs(0);
    setViewSpanPs(targetSpan);
  }, [projectId, refClockPeriodPs]);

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

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    renderLogicAnalyzerCanvas({
      canvas,
      container,
      snapshot,
      visibleChannels,
      buses,
      viewStartPs,
      viewSpanPs,
      cursorAPs,
      cursorBPs,
    });
  }, [snapshot, visibleChannels, buses, viewStartPs, viewSpanPs, cursorAPs, cursorBPs]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    if (x <= LABEL_COL_W) return;
    const waveW = Math.max(100, rect.width - LABEL_COL_W);
    const rawPs = Math.max(0, Math.round(viewStartPs + ((x - LABEL_COL_W) / waveW) * viewSpanPs));
    const snappedPs = snapTimeToNearestEdge({
      rawPs,
      waveW,
      edgeSnap,
      snapshot,
      viewStartPs,
      viewSpanPs,
      visibleChannels,
      buses,
    });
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
      <AnalyzerToolbar
        divTimeText={divTimeText}
        snapshot={snapshot}
        channels={channels}
        buses={buses}
        projectName={projectName}
        activeCursorMode={activeCursorMode}
        setActiveCursorMode={setActiveCursorMode}
        edgeSnap={edgeSnap}
        onToggleEdgeSnap={() => setEdgeSnap((v) => !v)}
        cursorAPs={cursorAPs}
        cursorBPs={cursorBPs}
        deltaPs={deltaPs}
        onClearCursors={() => {
          setCursorAPs(null);
          setCursorBPs(null);
        }}
        onJumpEdge={jumpEdge}
        onZoomBy={zoomBy}
        autoFollow={autoFollow}
        onToggleAutoFollow={() => setAutoFollow((v) => !v)}
        onFitAll={fitAll}
        onDownloadFile={downloadFile}
      />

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

        <ChannelListOverlay
          visibleChannels={visibleChannels}
          allChannels={channels}
          buses={buses}
          snapshot={snapshot}
          selectedChannelId={selectedChannelId}
          cursorAPs={cursorAPs}
          onSelectChannel={setSelectedChannelId}
          onCycleBusRadix={cycleBusRadix}
          onMoveChannel={moveChannel}
        />
      </div>
    </div>
  );
}
