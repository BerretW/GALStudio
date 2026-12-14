import { getIc74xxProfile } from '../../core/devices/ic74xx';
import { getDeviceProfile } from '../../core/devices/profiles';
import {
  clampWidth,
  getDipSwitchConfig,
  getEffectiveGalConfig,
  getLedBarConfig,
  MAX_HEX_WIDTH,
} from '../../core/sim/components';
import type {
  CompiledGalModel,
  ComponentPinDef,
  DeviceId,
  LogicValue,
  VirtualComponent,
} from '../../core/types';

export const GRID_SIZE = 20;

export function snap(val: number): number {
  return Math.round(val / GRID_SIZE) * GRID_SIZE;
}

export function getComponentRotation(comp: VirtualComponent): 0 | 90 | 180 | 270 {
  const value = Number(comp.props.rotation);
  const normalized = ((value % 360) + 360) % 360;
  return normalized === 90 || normalized === 180 || normalized === 270 ? normalized : 0;
}

export function getOrientedPinSide(
  side: ComponentPinDef['side'],
  rotation: 0 | 90 | 180 | 270
): ComponentPinDef['side'] {
  const sides: ComponentPinDef['side'][] = ['left', 'top', 'right', 'bottom'];
  const index = sides.indexOf(side);
  return sides[(index + rotation / 90) % sides.length];
}

export function getComponentBaseSize(
  comp: VirtualComponent,
  deviceId: DeviceId,
  compiledModel?: CompiledGalModel | null
): { w: number; h: number } {
  switch (comp.type) {
    case 'gal_chip': {
      const eff = getEffectiveGalConfig(comp, deviceId, compiledModel);
      const profile = getDeviceProfile(eff.deviceId);
      if (profile.packageType === 'PLCC44') {
        return { w: 380, h: 380 };
      }
      if (profile.packageType === 'PLCC84') {
        return { w: 540, h: 540 };
      }
      const half = profile.pinCount / 2;
      return { w: 200, h: Math.max(240, half * 24 + 44) };
    }
    case 'ic_74xx': {
      const icProf = getIc74xxProfile(String(comp.props.icId ?? '74HCT00'));
      const half = icProf.pinCount / 2;
      return { w: 184, h: Math.max(180, half * 24 + 44) };
    }
    case 'gate_and':
    case 'gate_or':
    case 'gate_nand':
    case 'gate_nor':
    case 'gate_xor':
    case 'gate_not':
    case 'gate_dff':
      return { w: 84, h: 52 };
    case 'hex_generator': {
      const width = clampWidth(Number(comp.props.width ?? 4), 1, MAX_HEX_WIDTH);
      return { w: 170, h: Math.max(76, width * 16 + 34) };
    }
    case 'hex_display': {
      const width = clampWidth(Number(comp.props.width ?? 4), 1, MAX_HEX_WIDTH);
      return { w: 145, h: Math.max(76, width * 16 + 34) };
    }
    case 'binary_counter': {
      const width = clampWidth(Number(comp.props.width ?? 4), 1, 8);
      return { w: 150, h: Math.max(88, Math.max(3, width) * 18 + 36) };
    }
    case 'clock':
    case 'switch':
    case 'button':
    case 'constant':
    case 'led':
    case 'logic_probe':
      return { w: 148, h: 58 };
    case 'led_bar': {
      const cfg = getLedBarConfig(comp.props);
      const maxLen = cfg.labels.reduce((m, s) => Math.max(m, s.length), 2);
      const w = Math.min(236, Math.max(168, Math.round(92 + maxLen * 6.5)));
      return { w, h: Math.max(66, cfg.count * 20 + 34) };
    }
    case 'dip_switch': {
      const cfg = getDipSwitchConfig(comp.props);
      const maxLen = cfg.labels.reduce((m, s) => Math.max(m, s.length), 3);
      const w = Math.min(220, Math.max(156, Math.round(96 + maxLen * 6.5)));
      return { w, h: Math.max(66, cfg.width * 20 + 34) };
    }
    case 'seven_segment':
      return { w: 152, h: 174 };
  }
}

export function getComponentSize(
  comp: VirtualComponent,
  deviceId: DeviceId,
  compiledModel?: CompiledGalModel | null
): { w: number; h: number } {
  const size = getComponentBaseSize(comp, deviceId, compiledModel);
  const rotation = getComponentRotation(comp);
  return rotation === 90 || rotation === 270
    ? { w: size.h, h: size.w }
    : size;
}

export function getPinPosition(
  comp: VirtualComponent,
  pin: ComponentPinDef,
  deviceId: DeviceId,
  compiledModel?: CompiledGalModel | null
): { x: number; y: number } {
  const rotation = getComponentRotation(comp);
  const size = getComponentBaseSize(comp, deviceId, compiledModel);
  const orientedSize = getComponentSize(comp, deviceId, compiledModel);
  const renderComp =
    rotation === 0
      ? comp
      : {
          ...comp,
          x: comp.x + (orientedSize.w - size.w) / 2,
          y: comp.y + (orientedSize.h - size.h) / 2,
          props: { ...comp.props, rotation: 0 },
        };
  const pos = getUnrotatedPinPosition(renderComp, pin, deviceId, compiledModel);
  if (rotation === 0) return pos;

  const centerX = comp.x + orientedSize.w / 2;
  const centerY = comp.y + orientedSize.h / 2;
  const dx = pos.x - centerX;
  const dy = pos.y - centerY;
  if (rotation === 90) return { x: centerX - dy, y: centerY + dx };
  if (rotation === 180) return { x: centerX - dx, y: centerY - dy };
  if (rotation === 270) return { x: centerX + dy, y: centerY - dx };
  return {
    x: pos.x,
    y: pos.y,
  };
}

function getUnrotatedPinPosition(
  comp: VirtualComponent,
  pin: ComponentPinDef,
  deviceId: DeviceId,
  compiledModel?: CompiledGalModel | null
): { x: number; y: number } {
  const size = getComponentSize(comp, deviceId, compiledModel);
  if (comp.type === 'gal_chip' || comp.type === 'ic_74xx') {
    if (comp.type === 'gal_chip') {
      const eff = getEffectiveGalConfig(comp, deviceId, compiledModel);
      const profile = getDeviceProfile(eff.deviceId);
      if (profile.packageType === 'PLCC44' || profile.packageType === 'PLCC84') {
        const edgeMargin = 70;
        const step = profile.pinCount === 44 ? 24 : 20;
        if (pin.side === 'top') {
          return { x: comp.x + edgeMargin + pin.index * step, y: comp.y };
        }
        if (pin.side === 'bottom') {
          return { x: comp.x + edgeMargin + pin.index * step, y: comp.y + size.h };
        }
        if (pin.side === 'left') {
          return { x: comp.x, y: comp.y + edgeMargin + pin.index * step };
        }
        return { x: comp.x + size.w, y: comp.y + edgeMargin + pin.index * step };
      }
    }
    const startY = comp.y + 34;
    const stepY = 24;
    return {
      x: pin.side === 'left' ? comp.x : comp.x + size.w,
      y: startY + pin.index * stepY,
    };
  }
  if (
    comp.type === 'gate_and' ||
    comp.type === 'gate_or' ||
    comp.type === 'gate_nand' ||
    comp.type === 'gate_nor' ||
    comp.type === 'gate_xor' ||
    comp.type === 'gate_dff'
  ) {
    if (pin.side === 'right') {
      return { x: comp.x + size.w, y: comp.y + size.h / 2 };
    }
    return {
      x: comp.x,
      y: comp.y + (pin.index === 0 ? 16 : 36),
    };
  }
  if (comp.type === 'gate_not') {
    return {
      x: pin.side === 'left' ? comp.x : comp.x + size.w,
      y: comp.y + size.h / 2,
    };
  }
  if (comp.type === 'hex_generator' || comp.type === 'hex_display' || comp.type === 'binary_counter') {
    const startY = comp.y + 34;
    const stepY = 16;
    const index = comp.type === 'hex_generator' && comp.props.reverseOutputs === true
      ? clampWidth(Number(comp.props.width ?? 4), 1, MAX_HEX_WIDTH) - 1 - pin.index
      : pin.index;
    return {
      x: pin.side === 'left' ? comp.x : comp.x + size.w,
      y: startY + index * stepY,
    };
  }
  if (comp.type === 'led_bar') {
    const startY = comp.y + 34;
    const stepY = 20;
    return {
      x: comp.x,
      y: startY + pin.index * stepY,
    };
  }
  if (comp.type === 'dip_switch') {
    const startY = comp.y + 34;
    const stepY = 20;
    return {
      x: comp.x + size.w,
      y: startY + pin.index * stepY,
    };
  }
  if (comp.type === 'seven_segment') {
    const startY = comp.y + 32;
    const stepY = 18;
    return {
      x: comp.x,
      y: startY + pin.index * stepY,
    };
  }
  return {
    x: pin.side === 'left' ? comp.x : comp.x + size.w,
    y: comp.y + size.h / 2,
  };
}

export function stateColor(val: LogicValue | undefined): string {
  switch (val) {
    case '1':
      return '#22c55e';
    case '0':
      return '#475569';
    case 'Z':
      return '#94a3b8';
    case 'X':
    default:
      return '#f59e0b';
  }
}

export function buildOrthogonalPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  side1?: ComponentPinDef['side'],
  side2?: ComponentPinDef['side']
): string {
  const hasVerticalPin =
    side1 === 'top' || side1 === 'bottom' || side2 === 'top' || side2 === 'bottom';
  if (!hasVerticalPin) {
    const midX = Math.round((x1 + x2) / 2);
    return `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
  }
  const lead = 16;
  const p1 =
    side1 === 'top'
      ? { x: x1, y: y1 - lead }
      : side1 === 'bottom'
        ? { x: x1, y: y1 + lead }
        : side1 === 'left'
          ? { x: x1 - lead, y: y1 }
          : side1 === 'right'
            ? { x: x1 + lead, y: y1 }
            : { x: x1, y: y1 };
  const p2 =
    side2 === 'top'
      ? { x: x2, y: y2 - lead }
      : side2 === 'bottom'
        ? { x: x2, y: y2 + lead }
        : side2 === 'left'
          ? { x: x2 - lead, y: y2 }
          : side2 === 'right'
            ? { x: x2 + lead, y: y2 }
            : { x: x2, y: y2 };
  const midX = Math.round((p1.x + p2.x) / 2);
  return `M ${x1} ${y1} L ${p1.x} ${p1.y} L ${midX} ${p1.y} L ${midX} ${p2.y} L ${p2.x} ${p2.y} L ${x2} ${y2}`;
}
