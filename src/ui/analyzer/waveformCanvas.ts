import {
  evaluateBusAt,
  formatTimePs,
  sampleChannelAt,
} from '../../core/sim/exporters';
import type {
  AnalyzerChannelConfig,
  BusDefinition,
  SimulationSnapshot,
} from '../../core/types';

export const LABEL_COL_W = 172;
export const ROW_H = 30;
export const HEADER_H = 26;

export function formatFrequencyFromDeltaPs(deltaPs: number): string {
  if (deltaPs <= 0) return '—';
  const hz = 1e12 / deltaPs;
  if (hz >= 1e9) return `${(hz / 1e9).toFixed(2)} GHz`;
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(3).replace(/\.?0+$/, '')} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(2).replace(/\.?0+$/, '')} kHz`;
  return `${hz.toFixed(1).replace(/\.0$/, '')} Hz`;
}

export function renderLogicAnalyzerCanvas(params: {
  canvas: HTMLCanvasElement;
  container: HTMLDivElement;
  snapshot: SimulationSnapshot | null;
  visibleChannels: AnalyzerChannelConfig[];
  buses: BusDefinition[];
  viewStartPs: number;
  viewSpanPs: number;
  cursorAPs: number | null;
  cursorBPs: number | null;
}): void {
  const {
    canvas,
    container,
    snapshot,
    visibleChannels,
    buses,
    viewStartPs,
    viewSpanPs,
    cursorAPs,
    cursorBPs,
  } = params;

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
}

export function snapTimeToNearestEdge(params: {
  rawPs: number;
  waveW: number;
  edgeSnap: boolean;
  snapshot: SimulationSnapshot | null;
  viewStartPs: number;
  viewSpanPs: number;
  visibleChannels: AnalyzerChannelConfig[];
  buses: BusDefinition[];
}): number {
  const { rawPs, waveW, edgeSnap, snapshot, viewStartPs, viewSpanPs, visibleChannels, buses } =
    params;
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
}
