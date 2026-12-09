import type { AnalyzerChannelConfig, BusDefinition, LogicTransition, LogicValue, SimulationSnapshot } from '../types';

export function formatTimePs(ps: number): string {
  if (ps >= 1_000_000_000_000) return `${(ps / 1_000_000_000_000).toFixed(3)} s`;
  if (ps >= 1_000_000_000) return `${(ps / 1_000_000_000).toFixed(3)} ms`;
  if (ps >= 1_000_000) return `${(ps / 1_000_000).toFixed(3)} us`;
  if (ps >= 1_000) return `${(ps / 1_000).toFixed(2)} ns`;
  return `${ps} ps`;
}

export function sampleChannelAt(transitions: LogicTransition[] | undefined, timePs: number): LogicValue {
  if (!transitions || transitions.length === 0) return 'X';
  // Binary search for last transition <= timePs
  let lo = 0;
  let hi = transitions.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (transitions[mid].timePs <= timePs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (transitions[ans].timePs > timePs) return 'X';
  return transitions[ans].value;
}

export function evaluateBusAt(
  bus: BusDefinition,
  history: Record<string, LogicTransition[]>,
  timePs: number
): { text: string; hasX: boolean; hasZ: boolean } {
  const sorted = [...bus.members].sort((a, b) => b.bitIndex - a.bitIndex);
  let bitsStr = '';
  let hasX = false;
  let hasZ = false;
  let numeric = 0;

  for (const m of sorted) {
    const v = sampleChannelAt(history[m.wireName], timePs);
    bitsStr += v;
    if (v === 'X') hasX = true;
    else if (v === 'Z') hasZ = true;
    else if (v === '1') numeric |= 1 << m.bitIndex;
  }

  if (hasX || hasZ) {
    return { text: hasX ? 'X' : 'Z', hasX, hasZ };
  }

  if (bus.radix === 'bin') {
    return { text: bitsStr, hasX: false, hasZ: false };
  }
  if (bus.radix === 'dec') {
    return { text: String(numeric), hasX: false, hasZ: false };
  }
  const hexDigits = Math.ceil(sorted.length / 4);
  return {
    text: numeric.toString(16).toUpperCase().padStart(hexDigits, '0'),
    hasX: false,
    hasZ: false,
  };
}

export function exportWaveformsToCsv(
  snapshot: SimulationSnapshot,
  channels: AnalyzerChannelConfig[],
  buses: BusDefinition[]
): string {
  const visibleChannels = channels.filter((c) => c.visible);
  const timeSet = new Set<number>([0]);
  for (const ch of visibleChannels) {
    if (ch.kind === 'signal') {
      for (const tr of snapshot.history[ch.target] ?? []) {
        timeSet.add(tr.timePs);
      }
    } else {
      const bus = buses.find((b) => b.name === ch.target);
      if (bus) {
        for (const m of bus.members) {
          for (const tr of snapshot.history[m.wireName] ?? []) {
            timeSet.add(tr.timePs);
          }
        }
      }
    }
  }
  const times = Array.from(timeSet).sort((a, b) => a - b);
  const header = ['time_ps', 'time_ns', ...visibleChannels.map((c) => c.label)].join(',');
  const rows = times.map((t) => {
    const cols = visibleChannels.map((ch) => {
      if (ch.kind === 'signal') {
        return sampleChannelAt(snapshot.history[ch.target], t);
      }
      const bus = buses.find((b) => b.name === ch.target);
      if (!bus) return 'X';
      return evaluateBusAt(bus, snapshot.history, t).text;
    });
    return [String(t), (t / 1000).toFixed(3), ...cols].join(',');
  });
  return [header, ...rows].join('\n');
}

export function exportWaveformsToVcd(
  snapshot: SimulationSnapshot,
  channels: AnalyzerChannelConfig[],
  buses: BusDefinition[],
  designName = 'GAL_Studio'
): string {
  const lines: string[] = [];
  lines.push(`$date ${new Date().toISOString()} $end`);
  lines.push(`$version GAL Studio V1.0 $end`);
  lines.push(`$timescale 1ps $end`);
  lines.push(`$scope module ${designName.replace(/\s+/g, '_')} $end`);

  const visibleSignals = channels.filter((c) => c.visible && c.kind === 'signal');
  const idMap = new Map<string, string>();
  visibleSignals.forEach((ch, idx) => {
    const code = String.fromCharCode(33 + (idx % 90)) + (idx >= 90 ? String(idx) : '');
    idMap.set(ch.target, code);
    lines.push(`$var wire 1 ${code} ${ch.label.replace(/\s+/g, '_')} $end`);
  });

  // Also include bus bit wires if not already listed
  for (const bus of buses) {
    for (const m of bus.members) {
      if (!idMap.has(m.wireName)) {
        const idx = idMap.size;
        const code = String.fromCharCode(33 + (idx % 90)) + (idx >= 90 ? String(idx) : '');
        idMap.set(m.wireName, code);
        lines.push(`$var wire 1 ${code} ${m.wireName.replace(/\s+/g, '_')} $end`);
      }
    }
  }

  lines.push(`$upscope $end`);
  lines.push(`$enddefinitions $end`);

  // Collect all timestamps
  const eventsByTime = new Map<number, Array<{ code: string; val: string }>>();
  for (const [target, code] of idMap.entries()) {
    for (const tr of snapshot.history[target] ?? []) {
      if (!eventsByTime.has(tr.timePs)) eventsByTime.set(tr.timePs, []);
      eventsByTime.get(tr.timePs)!.push({
        code,
        val: tr.value.toLowerCase(),
      });
    }
  }

  const sortedTimes = Array.from(eventsByTime.keys()).sort((a, b) => a - b);
  for (const t of sortedTimes) {
    lines.push(`#${t}`);
    for (const ev of eventsByTime.get(t)!) {
      lines.push(`${ev.val}${ev.code}`);
    }
  }
  return lines.join('\n');
}
