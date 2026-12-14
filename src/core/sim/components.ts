import { getIc74xxProfile } from '../devices/ic74xx';
import { getDeviceProfile, getPlccSideLayout } from '../devices/profiles';
import type {
  ComponentPinDef,
  CompiledGalModel,
  DeviceId,
  VirtualComponent,
} from '../types';

export const MAX_HEX_WIDTH = 24;

export interface HexSequenceStep {
  hex: string;
  clk: number;
}

export function getHexSequenceSteps(sequence: unknown): HexSequenceStep[] {
  if (!Array.isArray(sequence)) return [];

  return sequence.map((entry) => {
    if (typeof entry === 'string') return { hex: entry, clk: 1 };
    if (typeof entry !== 'object' || entry === null) return { hex: '', clk: 1 };

    const step = entry as { hex?: unknown; clk?: unknown };
    const cycles = Number(step.clk);
    return {
      hex: typeof step.hex === 'string' ? step.hex : '',
      clk: Number.isSafeInteger(cycles) && cycles > 0 ? cycles : 1,
    };
  });
}

export function getEffectiveGalConfig(
  comp: VirtualComponent,
  defaultDeviceId: DeviceId,
  defaultCompiledModel?: CompiledGalModel | null
): { deviceId: DeviceId; compiledModel: CompiledGalModel | null; speedGrade?: string } {
  const propDev = comp.props.deviceId;
  const deviceId: DeviceId =
    propDev === 'GAL16V8D' ||
    propDev === 'GAL22V10D' ||
    propDev === 'GAL20V8D' ||
    propDev === 'ATF1504AS' ||
    propDev === 'ATF1508AS'
      ? propDev
      : defaultDeviceId;
  const speedGrade = typeof comp.props.speedGrade === 'string' ? comp.props.speedGrade : undefined;
  const propModel = comp.props.compiledModel as CompiledGalModel | undefined;
  if (propModel && propModel.deviceId === deviceId) {
    return { deviceId, compiledModel: propModel, speedGrade };
  }
  if (defaultCompiledModel && defaultCompiledModel.deviceId === deviceId) {
    return { deviceId, compiledModel: defaultCompiledModel, speedGrade };
  }
  return { deviceId, compiledModel: null, speedGrade };
}

export function getComponentPins(
  comp: VirtualComponent,
  deviceId: DeviceId,
  compiledModel?: CompiledGalModel | null
): ComponentPinDef[] {
  switch (comp.type) {
    case 'gal_chip': {
      const eff = getEffectiveGalConfig(comp, deviceId, compiledModel);
      const profile = getDeviceProfile(eff.deviceId);
      const pins: ComponentPinDef[] = [];

      if (profile.packageType === 'PLCC44' || profile.packageType === 'PLCC84') {
        const layout = getPlccSideLayout(profile.pinCount as 44 | 84);
        const sideMap = new Map<number, { side: ComponentPinDef['side']; index: number }>();
        layout.top.forEach((p, idx) => sideMap.set(p, { side: 'top', index: idx }));
        layout.left.forEach((p, idx) => sideMap.set(p, { side: 'left', index: idx }));
        layout.bottom.forEach((p, idx) => sideMap.set(p, { side: 'bottom', index: idx }));
        layout.right.forEach((p, idx) => sideMap.set(p, { side: 'right', index: idx }));

        for (const p of profile.pins) {
          const pos = sideMap.get(p.pin) ?? { side: 'left' as const, index: 0 };
          const customName = eff.compiledModel?.pinNames[p.pin];
          const label =
            customName && customName !== 'NC' && !p.isPower ? customName : p.name;
          let direction: ComponentPinDef['direction'] = 'input';
          if (p.isPower) direction = 'power';
          else if (p.role === 'io') direction = 'bidirectional';
          pins.push({
            id: String(p.pin),
            label,
            direction,
            side: pos.side,
            index: pos.index,
          });
        }
        return pins;
      }

      const half = profile.pinCount / 2;
      for (let i = 0; i < profile.pins.length; i++) {
        const p = profile.pins[i];
        const side: 'left' | 'right' = p.pin <= half ? 'left' : 'right';
        const index = side === 'left' ? p.pin - 1 : profile.pinCount - p.pin;
        const customName = eff.compiledModel?.pinNames[p.pin];
        const label =
          customName && customName !== 'NC' && !p.isPower ? customName : p.name;
        let direction: ComponentPinDef['direction'] = 'input';
        if (p.isPower) direction = 'power';
        else if (p.role === 'io') direction = 'bidirectional';
        pins.push({
          id: String(p.pin),
          label,
          direction,
          side,
          index,
        });
      }
      return pins;
    }

    case 'ic_74xx': {
      const icProfile = getIc74xxProfile(String(comp.props.icId ?? '74HCT00'));
      const half = icProfile.pinCount / 2;
      const pins: ComponentPinDef[] = [];
      for (const p of icProfile.pins) {
        const side: 'left' | 'right' = p.pin <= half ? 'left' : 'right';
        const index = side === 'left' ? p.pin - 1 : icProfile.pinCount - p.pin;
        pins.push({
          id: String(p.pin),
          label: p.name,
          direction: p.direction,
          side,
          index,
        });
      }
      return pins;
    }

    case 'gate_and':
    case 'gate_or':
    case 'gate_nand':
    case 'gate_nor':
    case 'gate_xor':
      return [
        { id: 'A', label: 'A', direction: 'input', side: 'left', index: 0 },
        { id: 'B', label: 'B', direction: 'input', side: 'left', index: 1 },
        { id: 'Y', label: 'Y', direction: 'output', side: 'right', index: 0 },
      ];

    case 'gate_not':
      return [
        { id: 'A', label: 'A', direction: 'input', side: 'left', index: 0 },
        { id: 'Y', label: 'Y', direction: 'output', side: 'right', index: 0 },
      ];

    case 'gate_dff':
      return [
        { id: 'D', label: 'D', direction: 'input', side: 'left', index: 0 },
        { id: 'CLK', label: 'CLK', direction: 'input', side: 'left', index: 1 },
        { id: 'Q', label: 'Q', direction: 'output', side: 'right', index: 0 },
      ];

    case 'switch':
    case 'button':
    case 'clock':
    case 'constant':
      return [{ id: 'OUT', label: 'OUT', direction: 'output', side: 'right', index: 0 }];

    case 'led':
    case 'logic_probe':
      return [{ id: 'IN', label: 'IN', direction: 'input', side: 'left', index: 0 }];

    case 'led_bar': {
      const cfg = getLedBarConfig(comp.props);
      return cfg.labels.map((lbl, i) => ({
        id: `IN${i}`,
        label: lbl,
        direction: 'input' as const,
        side: 'left' as const,
        index: i,
      }));
    }

    case 'dip_switch': {
      const cfg = getDipSwitchConfig(comp.props);
      return cfg.labels.map((lbl, i) => ({
        id: `D${i}`,
        label: lbl,
        direction: 'output' as const,
        side: 'right' as const,
        index: i,
      }));
    }

    case 'seven_segment': {
      const segs = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'];
      return segs.map((seg, i) => ({
        id: seg,
        label: seg,
        direction: 'input' as const,
        side: 'left' as const,
        index: i,
      }));
    }

    case 'hex_generator': {
      const width = clampWidth(Number(comp.props.width ?? 4), 1, MAX_HEX_WIDTH);
      const pins: ComponentPinDef[] = [];
      // MSB at top (index 0) down to LSB so wiring to DIP pins is intuitive
      for (let i = 0; i < width; i++) {
        const bit = width - 1 - i;
        pins.push({
          id: `B${bit}`,
          label: `B${bit}`,
          direction: 'output',
          side: 'right',
          index: i,
        });
      }
      return pins;
    }

    case 'hex_display': {
      const width = clampWidth(Number(comp.props.width ?? 4), 1, MAX_HEX_WIDTH);
      const pins: ComponentPinDef[] = [];
      for (let i = 0; i < width; i++) {
        const bit = width - 1 - i;
        pins.push({
          id: `D${bit}`,
          label: `D${bit}`,
          direction: 'input',
          side: 'left',
          index: i,
        });
      }
      return pins;
    }

    case 'binary_counter': {
      const width = clampWidth(Number(comp.props.width ?? 4), 1, 8);
      const pins: ComponentPinDef[] = [
        { id: 'CLK', label: 'CLK', direction: 'input', side: 'left', index: 0 },
        { id: 'EN', label: 'EN', direction: 'input', side: 'left', index: 1 },
        { id: 'RST', label: 'RST', direction: 'input', side: 'left', index: 2 },
      ];
      for (let i = 0; i < width; i++) {
        const bit = width - 1 - i;
        pins.push({
          id: `Q${bit}`,
          label: `Q${bit}`,
          direction: 'output',
          side: 'right',
          index: i,
        });
      }
      return pins;
    }
  }
}

export function clampWidth(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function getLedBarConfig(props: Record<string, unknown>): {
  count: number;
  activeLevel: '0' | '1';
  color: 'green' | 'cyan' | 'amber' | 'red';
  labels: string[];
} {
  const count = clampWidth(Number(props.count ?? 8), 1, 16);
  const activeLevel = props.activeLevel === '0' ? '0' : '1';
  const rawColor = String(props.color ?? 'green');
  const color =
    rawColor === 'red' || rawColor === 'amber' || rawColor === 'cyan' || rawColor === 'green'
      ? rawColor
      : 'green';
  const rawLabels = Array.isArray(props.labels) ? props.labels : [];
  const labels = Array.from({ length: count }, (_, i) => {
    const val = typeof rawLabels[i] === 'string' ? rawLabels[i].trim() : '';
    return val || `L${i}`;
  });
  return { count, activeLevel, color, labels };
}

export function getDipSwitchConfig(props: Record<string, unknown>): {
  width: number;
  values: Array<'0' | '1'>;
  labels: string[];
} {
  const width = clampWidth(Number(props.width ?? 4), 1, 8);
  const rawValues = Array.isArray(props.values) ? props.values : [];
  const values: Array<'0' | '1'> = Array.from({ length: width }, (_, i) =>
    rawValues[i] === '1' ? '1' : '0'
  );
  const rawLabels = Array.isArray(props.labels) ? props.labels : [];
  const labels = Array.from({ length: width }, (_, i) => {
    const val = typeof rawLabels[i] === 'string' ? rawLabels[i].trim() : '';
    return val || `SW${i}`;
  });
  return { width, values, labels };
}

export function getSevenSegmentConfig(props: Record<string, unknown>): {
  polarity: 'cathode' | 'anode';
  color: 'red' | 'green' | 'amber' | 'cyan';
} {
  const polarity = props.polarity === 'anode' ? 'anode' : 'cathode';
  const rawColor = String(props.color ?? 'red');
  const color =
    rawColor === 'red' || rawColor === 'amber' || rawColor === 'cyan' || rawColor === 'green'
      ? rawColor
      : 'red';
  return { polarity, color };
}

export function getHexCoarseStep(width: number): number {
  const w = clampWidth(width, 1, MAX_HEX_WIDTH);
  if (w >= 12) return 0x100;
  if (w >= 8) return 0x10;
  return 4;
}

export function stepHexValue(currentHex: string, width: number, delta: number): string {
  const w = clampWidth(width, 1, MAX_HEX_WIDTH);
  const mod = 1 << w;
  const parsed = parseInt(String(currentHex || '0').replace(/[^0-9a-fA-F]/g, '') || '0', 16);
  const base = Number.isFinite(parsed) ? parsed : 0;
  const next = (((base + delta) % mod) + mod) % mod;
  const digits = Math.ceil(w / 4);
  return next.toString(16).toUpperCase().padStart(digits, '0');
}

export function getClockTimingPs(props: Record<string, unknown>): {
  periodPs: number;
  highPs: number;
  lowPs: number;
  initialLevel: '0' | '1';
  enabled: boolean;
} {
  const freq = Math.max(0.001, Number(props.frequency ?? 4));
  const unit = String(props.unit ?? 'MHz');
  let freqHz = freq;
  if (unit === 'kHz') freqHz = freq * 1_000;
  else if (unit === 'MHz') freqHz = freq * 1_000_000;

  const periodPs = Math.max(100, Math.round(1_000_000_000_000 / freqHz));
  const duty = Math.max(5, Math.min(95, Number(props.dutyCycle ?? 50)));
  const highPs = Math.max(50, Math.round((periodPs * duty) / 100));
  const lowPs = Math.max(50, periodPs - highPs);
  const initialLevel = props.initialLevel === '1' ? '1' : '0';
  const enabled = props.enabled !== false;
  return { periodPs, highPs, lowPs, initialLevel, enabled };
}
