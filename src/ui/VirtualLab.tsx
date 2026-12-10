import React, { useMemo, useRef, useState } from 'react';
import { getIc74xxProfile } from '../core/devices/ic74xx';
import { getDeviceProfile } from '../core/devices/profiles';
import {
  clampWidth,
  getComponentPins,
  getDipSwitchConfig,
  getEffectiveGalConfig,
  getHexCoarseStep,
  getLedBarConfig,
  getSevenSegmentConfig,
  stepHexValue,
} from '../core/sim/components';
import { isSynthesizableComponent } from '../core/synth/schematicSynth';
import type {
  BusDefinition,
  CompiledGalModel,
  ComponentPinDef,
  DeviceId,
  LogicValue,
  SimulationSnapshot,
  VirtualComponent,
  VirtualComponentType,
  Wire,
} from '../core/types';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Trash2,
  Unlink,
  BoxSelect,
  Cpu,
  Undo2,
  Redo2,
  Cable,
  X,
} from 'lucide-react';

export interface BulkWireRequest {
  pairs: Array<{
    from: { componentId: string; pinId: string };
    to: { componentId: string; pinId: string };
    wireName: string;
    bitIndex: number;
  }>;
  createBus: boolean;
  busName: string;
  addToAnalyzer: boolean;
}

interface VirtualLabProps {
  deviceId: DeviceId;
  compiledModel: CompiledGalModel | null;
  components: VirtualComponent[];
  wires: Wire[];
  buses: BusDefinition[];
  snapshot: SimulationSnapshot | null;
  selectedComponentIds: string[];
  selectedWireId: string | null;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onSelectComponents: (ids: string[]) => void;
  onSelectWire: (id: string | null) => void;
  onMoveComponent: (id: string, x: number, y: number) => void;
  onMoveComponentCommit?: (id: string, origX: number, origY: number) => void;
  onAddComponent: (
    type: VirtualComponentType,
    x: number,
    y: number,
    extraProps?: Record<string, unknown>
  ) => void;
  onAddWire: (from: { componentId: string; pinId: string }, to: { componentId: string; pinId: string }) => void;
  onAddBulkWires?: (req: BulkWireRequest) => void;
  onDeleteWire: (wireId: string) => void;
  onDeleteComponent: (compId: string) => void;
  onDeleteComponents?: (compIds: string[]) => void;
  onToggleSwitch: (compId: string, val: LogicValue) => void;
  onToggleDipBit?: (compId: string, bitIndex: number, val: '0' | '1') => void;
  onTriggerButton: (compId: string) => void;
  onChangeHexValue: (compId: string, hexStr: string) => void;
  onSynthesizeSelection: (targetDeviceId: DeviceId) => void;
}

const GRID_SIZE = 20;

function snap(val: number): number {
  return Math.round(val / GRID_SIZE) * GRID_SIZE;
}

function getComponentSize(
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
      const width = clampWidth(Number(comp.props.width ?? 4), 1, 16);
      return { w: 170, h: Math.max(76, width * 16 + 34) };
    }
    case 'hex_display': {
      const width = clampWidth(Number(comp.props.width ?? 4), 1, 16);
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

function getPinPosition(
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
    return {
      x: pin.side === 'left' ? comp.x : comp.x + size.w,
      y: startY + pin.index * stepY,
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

function stateColor(val: LogicValue | undefined): string {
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

export function VirtualLab({
  deviceId,
  compiledModel,
  components,
  wires,
  buses,
  snapshot,
  selectedComponentIds,
  selectedWireId,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onSelectComponents,
  onSelectWire,
  onMoveComponent,
  onMoveComponentCommit,
  onAddComponent,
  onAddWire,
  onAddBulkWires,
  onDeleteWire,
  onDeleteComponent,
  onDeleteComponents,
  onToggleSwitch,
  onToggleDipBit,
  onTriggerButton,
  onChangeHexValue,
  onSynthesizeSelection,
}: VirtualLabProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [pan, setPan] = useState({ x: 30, y: 20 });
  const [zoom, setZoom] = useState(1);
  const [marqueeMode, setMarqueeMode] = useState(false);
  const [synthTargetDevice, setSynthTargetDevice] = useState<DeviceId>(deviceId);

  // Bulk bus auto-wiring modal state
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkSrcCompId, setBulkSrcCompId] = useState('');
  const [bulkSrcPinId, setBulkSrcPinId] = useState('');
  const [bulkTgtCompId, setBulkTgtCompId] = useState('');
  const [bulkTgtPinId, setBulkTgtPinId] = useState('');
  const [bulkCount, setBulkCount] = useState(4);
  const [bulkReverseTgt, setBulkReverseTgt] = useState(false);
  const [bulkPrefix, setBulkPrefix] = useState('BUS');
  const [bulkCreateBus, setBulkCreateBus] = useState(true);
  const [bulkBusName, setBulkBusName] = useState('DATA_BUS');
  const [bulkAddToAnalyzer, setBulkAddToAnalyzer] = useState(true);

  const [draggingComp, setDraggingComp] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [panning, setPanning] = useState<{
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);

  const [marqueeBox, setMarqueeBox] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);

  const [wiringFrom, setWiringFrom] = useState<{
    componentId: string;
    pinId: string;
    x: number;
    y: number;
  } | null>(null);

  const [mouseWorld, setMouseWorld] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [editingHexId, setEditingHexId] = useState<string | null>(null);
  const [hexDraft, setHexDraft] = useState('');

  const selectedSet = useMemo(() => new Set(selectedComponentIds), [selectedComponentIds]);
  const primarySelectedId = selectedComponentIds[0] ?? null;

  const selectedSynthesizableCount = useMemo(
    () =>
      components.filter((c) => selectedSet.has(c.id) && isSynthesizableComponent(c)).length,
    [components, selectedSet]
  );

  const galCount = useMemo(
    () => components.filter((c) => c.type === 'gal_chip').length,
    [components]
  );

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  // Precompute pin coordinates map
  const pinCoords = useMemo(() => {
    const map = new Map<string, { x: number; y: number; pin: ComponentPinDef }>();
    for (const comp of components) {
      const pins = getComponentPins(comp, deviceId, compiledModel);
      for (const pin of pins) {
        const pos = getPinPosition(comp, pin, deviceId, compiledModel);
        map.set(`${comp.id}:${pin.id}`, { ...pos, pin });
      }
    }
    return map;
  }, [components, deviceId, compiledModel]);

  const contentionNets = useMemo(() => {
    const set = new Set<string>();
    if (!snapshot) return set;
    for (const v of snapshot.violations) {
      if (v.kind === 'contention' && v.signalName) {
        set.add(v.signalName);
      }
    }
    return set;
  }, [snapshot]);

  const busByWireName = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of buses) {
      for (const m of b.members) {
        map.set(m.wireName, b.name);
      }
    }
    return map;
  }, [buses]);

  const handleSvgMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    wrapperRef.current?.focus();
    if (e.target === svgRef.current || (e.target as SVGElement).dataset.bg === 'true') {
      if (wiringFrom) {
        setWiringFrom(null);
        return;
      }
      onSelectWire(null);
      if (e.shiftKey || marqueeMode) {
        const world = screenToWorld(e.clientX, e.clientY);
        setMarqueeBox({
          startX: world.x,
          startY: world.y,
          curX: world.x,
          curY: world.y,
        });
        return;
      }
      onSelectComponents([]);
      setPanning({
        startX: e.clientX,
        startY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      });
    }
  };

  const handleSvgMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const world = screenToWorld(e.clientX, e.clientY);
    setMouseWorld(world);

    if (marqueeBox) {
      setMarqueeBox((prev) => (prev ? { ...prev, curX: world.x, curY: world.y } : null));
      return;
    }

    if (panning) {
      setPan({
        x: panning.origPanX + (e.clientX - panning.startX),
        y: panning.origPanY + (e.clientY - panning.startY),
      });
      return;
    }

    if (draggingComp) {
      onMoveComponent(
        draggingComp.id,
        snap(world.x - draggingComp.offsetX),
        snap(world.y - draggingComp.offsetY)
      );
    }
  };

  const handleSvgMouseUp = () => {
    if (marqueeBox) {
      const minX = Math.min(marqueeBox.startX, marqueeBox.curX);
      const maxX = Math.max(marqueeBox.startX, marqueeBox.curX);
      const minY = Math.min(marqueeBox.startY, marqueeBox.curY);
      const maxY = Math.max(marqueeBox.startY, marqueeBox.curY);
      if (maxX - minX > 6 || maxY - minY > 6) {
        const hits = components
          .filter((c) => {
            const sz = getComponentSize(c, deviceId, compiledModel);
            return !(c.x + sz.w < minX || c.x > maxX || c.y + sz.h < minY || c.y > maxY);
          })
          .map((c) => c.id);
        onSelectComponents(hits);
      }
      setMarqueeBox(null);
    }
    if (draggingComp && onMoveComponentCommit) {
      const moved = components.find((c) => c.id === draggingComp.id);
      if (moved && (moved.x !== draggingComp.origX || moved.y !== draggingComp.origY)) {
        onMoveComponentCommit(draggingComp.id, draggingComp.origX, draggingComp.origY);
      }
    }
    setDraggingComp(null);
    setPanning(null);
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.max(0.4, Math.min(2.2, zoom * factor));
    setZoom(nextZoom);
  };

  const handleDropFromPalette = (e: React.DragEvent<SVGSVGElement>) => {
    e.preventDefault();
    const compType = e.dataTransfer.getData('application/gal-component') as VirtualComponentType;
    if (!compType) return;
    const icId = e.dataTransfer.getData('application/gal-icid');
    const extraProps = icId ? { icId } : undefined;
    const world = screenToWorld(e.clientX, e.clientY);
    onAddComponent(compType, snap(world.x - 60), snap(world.y - 25), extraProps);
  };

  const handlePinClick = (
    e: React.MouseEvent,
    comp: VirtualComponent,
    pin: ComponentPinDef,
    pos: { x: number; y: number }
  ) => {
    e.stopPropagation();
    if (pin.direction === 'power') return;

    if (!wiringFrom) {
      setWiringFrom({ componentId: comp.id, pinId: pin.id, x: pos.x, y: pos.y });
      return;
    }

    if (wiringFrom.componentId === comp.id && wiringFrom.pinId === pin.id) {
      setWiringFrom(null);
      return;
    }

    onAddWire(
      { componentId: wiringFrom.componentId, pinId: wiringFrom.pinId },
      { componentId: comp.id, pinId: pin.id }
    );
    setWiringFrom(null);
  };

  const buildOrthogonalPath = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    side1?: ComponentPinDef['side'],
    side2?: ComponentPinDef['side']
  ): string => {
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
  };

  const primarySelectedComp =
    selectedComponentIds.length === 1
      ? components.find((item) => item.id === primarySelectedId) ?? null
      : null;

  const deletableSelectedIds = useMemo(() => {
    let remainingGal = galCount;
    const out: string[] = [];
    for (const id of selectedComponentIds) {
      const c = components.find((item) => item.id === id);
      if (!c) continue;
      if (c.type === 'gal_chip') {
        if (remainingGal <= 1) continue;
        remainingGal--;
      }
      out.push(id);
    }
    return out;
  }, [components, selectedComponentIds, galCount]);

  const canDeleteSelected = deletableSelectedIds.length > 0;

  const triggerDeleteSelected = () => {
    if (selectedWireId) {
      onDeleteWire(selectedWireId);
      onSelectWire(null);
      return true;
    }
    if (deletableSelectedIds.length > 0) {
      if (onDeleteComponents) {
        onDeleteComponents(deletableSelectedIds);
      } else {
        onDeleteComponent(deletableSelectedIds[0]);
      }
      onSelectComponents(selectedComponentIds.filter((id) => !deletableSelectedIds.includes(id)));
      return true;
    }
    return false;
  };

  const handleCanvasKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;

    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (triggerDeleteSelected()) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }

    if (e.key === 'Escape' && wiringFrom) {
      e.preventDefault();
      setWiringFrom(null);
      return;
    }

    if (!primarySelectedComp || primarySelectedComp.type !== 'hex_generator') return;

    const width = clampWidth(Number(primarySelectedComp.props.width ?? 4), 1, 16);
    const coarse = getHexCoarseStep(width);
    const curHex = String(primarySelectedComp.props.valueHex ?? '0');

    let delta = 0;
    if (e.key === 'ArrowUp' || e.key === '+' || e.key === '=') {
      delta = e.shiftKey ? coarse : 1;
    } else if (e.key === 'ArrowDown' || e.key === '-') {
      delta = -(e.shiftKey ? coarse : 1);
    } else if (e.key === 'PageUp') {
      delta = coarse;
    } else if (e.key === 'PageDown') {
      delta = -coarse;
    }

    if (delta !== 0) {
      e.preventDefault();
      e.stopPropagation();
      onChangeHexValue(primarySelectedComp.id, stepHexValue(curHex, width, delta));
    }
  };

  return (
    <div
      ref={wrapperRef}
      tabIndex={0}
      onKeyDown={handleCanvasKeyDown}
      className="relative w-full h-full bg-[#090d14] select-none overflow-hidden outline-none"
    >
      {/* Top-right floating canvas controls */}
      <div className="absolute top-3 right-3 z-20 flex flex-wrap items-center gap-1.5 bg-[#111622]/95 border border-[#1e293b] rounded-md px-2 py-1 text-xs">
        {(onUndo || onRedo) && (
          <div className="flex items-center gap-0.5 pr-1.5 border-r border-[#1e293b]">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Zpět (Ctrl+Z)"
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-slate-300 hover:text-white hover:bg-[#1e293b] disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Zpět</span>
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Vpřed (Ctrl+Y / Ctrl+Shift+Z)"
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-slate-300 hover:text-white hover:bg-[#1e293b] disabled:opacity-35 disabled:pointer-events-none whitespace-nowrap shrink-0"
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span>Vpřed</span>
            </button>
          </div>
        )}

        {onAddBulkWires && components.length >= 2 && (
          <button
            type="button"
            onClick={() => {
              const nonPowerComps = components.filter(
                (c) => getComponentPins(c, deviceId, compiledModel).some((p) => p.direction !== 'power')
              );
              const defSrc =
                nonPowerComps.find((c) => selectedSet.has(c.id)) ??
                nonPowerComps.find((c) => c.type === 'hex_generator' || c.type === 'dip_switch') ??
                nonPowerComps[0];
              const defTgt =
                nonPowerComps.find((c) => c.id !== defSrc?.id && c.type === 'gal_chip') ??
                nonPowerComps.find((c) => c.id !== defSrc?.id) ??
                defSrc;
              if (defSrc) {
                const sPins = getComponentPins(defSrc, deviceId, compiledModel).filter(
                  (p) => p.direction !== 'power'
                );
                setBulkSrcCompId(defSrc.id);
                setBulkSrcPinId(sPins[0]?.id ?? '');
                const defaultCnt = Math.max(1, Math.min(8, sPins.length));
                setBulkCount(defaultCnt);
              }
              if (defTgt) {
                const tPins = getComponentPins(defTgt, deviceId, compiledModel).filter(
                  (p) => p.direction !== 'power'
                );
                setBulkTgtCompId(defTgt.id);
                setBulkTgtPinId(tPins[0]?.id ?? '');
              }
              setBulkOpen(true);
            }}
            title="Hromadné propojení sběrnice nebo více pinů najednou"
            className="flex items-center gap-1 px-2 py-0.5 rounded border border-[#1e293b] bg-[#0b0e14] text-sky-300 hover:bg-[#1e293b] whitespace-nowrap shrink-0"
          >
            <Cable className="w-3.5 h-3.5" />
            <span>Hromadné dráty</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setMarqueeMode((v) => !v)}
          title="Režim výběru podgrafu (nebo Shift+tažení)"
          className={`flex items-center gap-1 px-2 py-0.5 rounded whitespace-nowrap shrink-0 border ${
            marqueeMode
              ? 'bg-sky-600/25 border-sky-500 text-sky-300'
              : 'border-transparent text-slate-300 hover:bg-[#1e293b]'
          }`}
        >
          <BoxSelect className="w-3.5 h-3.5" />
          <span>Výběr bloku</span>
        </button>

        {selectedSynthesizableCount > 0 && (
          <div className="flex items-center gap-1 pl-1.5 border-l border-[#1e293b]">
            <select
              value={synthTargetDevice}
              onChange={(e) => setSynthTargetDevice(e.target.value as DeviceId)}
              className="bg-[#0b0e14] border border-[#1e293b] rounded px-1.5 py-0.5 text-[11px] font-mono text-slate-200"
            >
              <option value="GAL16V8D">GAL16V8</option>
              <option value="GAL20V8D">GAL20V8</option>
              <option value="GAL22V10D">GAL22V10</option>
              <option value="ATF1504AS">ATF1504AS</option>
              <option value="ATF1508AS">ATF1508AS</option>
            </select>
            <button
              type="button"
              onClick={() => onSynthesizeSelection(synthTargetDevice)}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium whitespace-nowrap shrink-0"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>Syntetizovat ({selectedSynthesizableCount})</span>
            </button>
          </div>
        )}

        <div className="flex items-center gap-1 pl-1 border-l border-[#1e293b]">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, z + 0.15))}
            title="Přiblížit"
            className="p-1 text-slate-300 hover:text-white hover:bg-[#1e293b] rounded"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-slate-400 w-11 text-center tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.4, z - 0.15))}
            title="Oddálit"
            className="p-1 text-slate-300 hover:text-white hover:bg-[#1e293b] rounded"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 30, y: 20 });
            }}
            title="Vycentrovat schéma"
            className="p-1 text-slate-300 hover:text-white hover:bg-[#1e293b] rounded"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {selectedWireId && (
          <button
            type="button"
            onClick={() => {
              onDeleteWire(selectedWireId);
              onSelectWire(null);
            }}
            className="ml-1 flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 border border-rose-500/30 whitespace-nowrap shrink-0"
          >
            <Unlink className="w-3 h-3" />
            <span>Smazat vodič</span>
          </button>
        )}
        {canDeleteSelected && (
          <button
            type="button"
            onClick={() => triggerDeleteSelected()}
            title="Smazat vybranou součástku (klávesa Delete)"
            className="ml-1 flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 border border-rose-500/30 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3 h-3" />
            <span>
              {deletableSelectedIds.length > 1
                ? `Smazat (${deletableSelectedIds.length})`
                : 'Smazat součástku'}
            </span>
          </button>
        )}
      </div>

      {/* Wiring hint */}
      <div className="absolute bottom-3 left-3 z-20 px-2.5 py-1 rounded bg-[#111622]/90 border border-[#1e293b] text-[11px] text-slate-400 pointer-events-none">
        {wiringFrom
          ? 'Klikněte na cílový pin pro propojení vodiče (pravý klik nebo Esc zruší)'
          : primarySelectedComp?.type === 'hex_generator'
            ? 'Generátor: ↑ / ↓ (±1) · Shift+↑/↓ (velký skok) · 2× klik HEX · Delete smaže prvek'
            : 'Pin→pin propojí · Pravý klik na vodič ho odpojí · Delete smaže vybrané · Shift+tažení vybere blok'}
      </div>

      <svg
        ref={svgRef}
        className={`w-full h-full ${marqueeMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
        onMouseDown={handleSvgMouseDown}
        onMouseMove={handleSvgMouseMove}
        onMouseUp={handleSvgMouseUp}
        onContextMenu={(e) => {
          if (wiringFrom) {
            e.preventDefault();
            setWiringFrom(null);
          }
        }}
        onWheel={handleWheel}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDropFromPalette}
      >
        <defs>
          <pattern
            id="lab-grid"
            width={GRID_SIZE * zoom}
            height={GRID_SIZE * zoom}
            patternUnits="userSpaceOnUse"
            x={pan.x % (GRID_SIZE * zoom)}
            y={pan.y % (GRID_SIZE * zoom)}
          >
            <path
              d={`M ${GRID_SIZE * zoom} 0 L 0 0 0 ${GRID_SIZE * zoom}`}
              fill="none"
              stroke="#141b29"
              strokeWidth="1"
            />
          </pattern>
        </defs>

        <rect width="100%" height="100%" fill="url(#lab-grid)" data-bg="true" />

        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* Wires */}
          {wires.map((w) => {
            const pFrom = pinCoords.get(`${w.from.componentId}:${w.from.pinId}`);
            const pTo = pinCoords.get(`${w.to.componentId}:${w.to.pinId}`);
            if (!pFrom || !pTo) return null;

            const wireVal: LogicValue = snapshot?.wireStates[w.name] ?? 'X';
            const hasConflict = contentionNets.has(w.name);
            const isSelected = selectedWireId === w.id;
            const isBusMember = busByWireName.has(w.name);

            const stroke = hasConflict
              ? '#ef4444'
              : isSelected
                ? '#f8fafc'
                : wireVal === '1'
                  ? '#22c55e'
                  : wireVal === 'Z'
                    ? '#64748b'
                    : wireVal === 'X'
                      ? '#f59e0b'
                      : isBusMember
                        ? '#38bdf8'
                        : '#2f6f4e';

            const pathD = buildOrthogonalPath(
              pFrom.x,
              pFrom.y,
              pTo.x,
              pTo.y,
              pFrom.pin.side,
              pTo.pin.side
            );
            const labelX = (pFrom.x + pTo.x) / 2;
            const labelY = (pFrom.y + pTo.y) / 2 - 6;

            return (
              <g
                key={w.id}
                onMouseDown={(e) => {
                  if (e.button === 2) {
                    e.stopPropagation();
                  }
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  wrapperRef.current?.focus();
                  onSelectWire(w.id);
                  onSelectComponents([]);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onDeleteWire(w.id);
                  if (selectedWireId === w.id) {
                    onSelectWire(null);
                  }
                }}
                className="cursor-pointer"
              >
                <title>{`${w.name} (${wireVal}) — levý klik: vybrat · pravý klik: odpojit vodič`}</title>
                <path d={pathD} fill="none" stroke="transparent" strokeWidth={14} />
                <path
                  d={pathD}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={isSelected ? 3 : isBusMember ? 2.5 : 2}
                  strokeDasharray={wireVal === 'Z' ? '5 4' : undefined}
                />
                {isSelected && (
                  <text
                    x={labelX}
                    y={labelY}
                    textAnchor="middle"
                    fill="#e2e8f0"
                    fontSize={10}
                    className="font-mono"
                  >
                    {w.name} ({wireVal})
                  </text>
                )}
              </g>
            );
          })}

          {/* Active wire being drawn */}
          {wiringFrom && (
            <path
              d={buildOrthogonalPath(wiringFrom.x, wiringFrom.y, mouseWorld.x, mouseWorld.y)}
              fill="none"
              stroke="#38bdf8"
              strokeWidth={2}
              strokeDasharray="4 3"
              pointerEvents="none"
            />
          )}

          {/* Marquee selection rectangle */}
          {marqueeBox && (
            <rect
              x={Math.min(marqueeBox.startX, marqueeBox.curX)}
              y={Math.min(marqueeBox.startY, marqueeBox.curY)}
              width={Math.abs(marqueeBox.curX - marqueeBox.startX)}
              height={Math.abs(marqueeBox.curY - marqueeBox.startY)}
              fill="rgba(56, 189, 248, 0.12)"
              stroke="#38bdf8"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              pointerEvents="none"
            />
          )}

          {/* Components */}
          {components.map((comp) => {
            const size = getComponentSize(comp, deviceId, compiledModel);
            const pins = getComponentPins(comp, deviceId, compiledModel);
            const isSelected = selectedSet.has(comp.id);
            const isDipIc = comp.type === 'gal_chip' || comp.type === 'ic_74xx';
            const isGate = comp.type.startsWith('gate_');

            return (
              <g
                key={comp.id}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  wrapperRef.current?.focus();
                  const world = screenToWorld(e.clientX, e.clientY);
                  onSelectWire(null);
                  if (e.shiftKey) {
                    const next = isSelected
                      ? selectedComponentIds.filter((id) => id !== comp.id)
                      : [...selectedComponentIds, comp.id];
                    onSelectComponents(next);
                  } else {
                    onSelectComponents([comp.id]);
                  }
                  setDraggingComp({
                    id: comp.id,
                    offsetX: world.x - comp.x,
                    offsetY: world.y - comp.y,
                    origX: comp.x,
                    origY: comp.y,
                  });
                }}
                className="cursor-move"
              >
                {/* Component Body */}
                {comp.type === 'gal_chip' ? (() => {
                  const eff = getEffectiveGalConfig(comp, deviceId, compiledModel);
                  const chipProfile = getDeviceProfile(eff.deviceId);
                  const isPlcc =
                    chipProfile.packageType === 'PLCC44' || chipProfile.packageType === 'PLCC84';
                  const buriedCount =
                    eff.compiledModel?.olmcs.filter((o) => o.isBuriedNode && o.signalName).length ?? 0;
                  const shortChipTitle =
                    chipProfile.id === 'GAL16V8D'
                      ? 'GAL16V8'
                      : chipProfile.id === 'GAL20V8D'
                        ? 'GAL20V8'
                        : chipProfile.id === 'GAL22V10D'
                          ? 'GAL22V10'
                          : chipProfile.id;
                  return (
                    <g>
                      <rect
                        x={comp.x}
                        y={comp.y}
                        width={size.w}
                        height={size.h}
                        rx={isPlcc ? 6 : 8}
                        fill="#121826"
                        stroke={isSelected ? '#38bdf8' : '#2d3a54'}
                        strokeWidth={isSelected ? 2 : 1.5}
                      />
                      {isPlcc ? (
                        <>
                          <polygon
                            points={`${comp.x},${comp.y + 18} ${comp.x + 18},${comp.y} ${comp.x},${comp.y}`}
                            fill="#090d14"
                            stroke="#2d3a54"
                            strokeWidth={1.2}
                          />
                          <circle
                            cx={comp.x + size.w / 2}
                            cy={comp.y + 12}
                            r={3}
                            fill="#f59e0b"
                          />
                        </>
                      ) : (
                        <path
                          d={`M ${comp.x + size.w / 2 - 14} ${comp.y} A 14 14 0 0 0 ${comp.x + size.w / 2 + 14} ${comp.y}`}
                          fill="#090d14"
                          stroke="#2d3a54"
                          strokeWidth={1.5}
                        />
                      )}
                      <text
                        x={comp.x + size.w / 2}
                        y={comp.y + size.h / 2 - 18}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize={10}
                        className="font-mono"
                      >
                        {comp.label}
                      </text>
                      <text
                        x={comp.x + size.w / 2}
                        y={comp.y + size.h / 2 + 2}
                        textAnchor="middle"
                        fill="#f1f5f9"
                        fontSize={isPlcc ? 18 : 16}
                        fontWeight={700}
                      >
                        {shortChipTitle}
                      </text>
                      <text
                        x={comp.x + size.w / 2}
                        y={comp.y + size.h / 2 + 20}
                        textAnchor="middle"
                        fill="#64748b"
                        fontSize={11}
                        className="font-mono"
                      >
                        {chipProfile.packageType}
                        {chipProfile.isCpld ? ` · ${chipProfile.olmcs.length} MC` : ''}
                      </text>
                      <text
                        x={comp.x + size.w / 2}
                        y={comp.y + size.h / 2 + 38}
                        textAnchor="middle"
                        fill={eff.compiledModel ? '#22c55e' : '#f59e0b'}
                        fontSize={10}
                        className="font-mono"
                      >
                        {eff.compiledModel
                          ? eff.compiledModel.origin === 'imported-jedec'
                            ? eff.compiledModel.isOrientational
                              ? 'JEDEC ORIENT.'
                              : 'JEDEC LOADED'
                            : eff.compiledModel.globalMode
                              ? eff.compiledModel.globalMode.toUpperCase()
                              : chipProfile.isCpld
                                ? `CPLD OK${buriedCount > 0 ? ` · ${buriedCount} NODE` : ''}`
                                : 'COMPILED'
                          : 'NEZKOMPILOVÁNO'}
                      </text>
                    </g>
                  );
                })() : comp.type === 'ic_74xx' ? (() => {
                  const icProf = getIc74xxProfile(String(comp.props.icId ?? '74HCT00'));
                  return (
                    <g>
                      <rect
                        x={comp.x}
                        y={comp.y}
                        width={size.w}
                        height={size.h}
                        rx={6}
                        fill="#111a28"
                        stroke={isSelected ? '#38bdf8' : '#334155'}
                        strokeWidth={isSelected ? 2 : 1.5}
                      />
                      <path
                        d={`M ${comp.x + size.w / 2 - 12} ${comp.y} A 12 12 0 0 0 ${comp.x + size.w / 2 + 12} ${comp.y}`}
                        fill="#090d14"
                        stroke="#334155"
                        strokeWidth={1.5}
                      />
                      <text
                        x={comp.x + size.w / 2}
                        y={comp.y + size.h / 2 - 14}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize={10}
                        className="font-mono"
                      >
                        {comp.label}
                      </text>
                      <text
                        x={comp.x + size.w / 2}
                        y={comp.y + size.h / 2 + 4}
                        textAnchor="middle"
                        fill="#38bdf8"
                        fontSize={14}
                        fontWeight={700}
                        className="font-mono"
                      >
                        {icProf.name}
                      </text>
                      <text
                        x={comp.x + size.w / 2}
                        y={comp.y + size.h / 2 + 20}
                        textAnchor="middle"
                        fill="#64748b"
                        fontSize={10}
                        className="font-mono"
                      >
                        {icProf.packageType} · {icProf.tPD_ps / 1000} ns
                      </text>
                    </g>
                  );
                })() : isGate ? (() => {
                  const gx = comp.x;
                  const gy = comp.y;
                  const strokeCol = isSelected ? '#38bdf8' : '#475569';
                  const sw = isSelected ? 2 : 1.5;
                  return (
                    <g>
                      <rect
                        x={gx}
                        y={gy}
                        width={size.w}
                        height={size.h}
                        rx={4}
                        fill="rgba(17,22,34,0.65)"
                        stroke={isSelected ? '#38bdf8' : 'transparent'}
                        strokeDasharray="3 2"
                      />
                      {(comp.type === 'gate_and' || comp.type === 'gate_nand') && (
                        <>
                          <path
                            d={`M ${gx + 16} ${gy + 8} L ${gx + 42} ${gy + 8} A 18 18 0 0 1 ${gx + 42} ${gy + 44} L ${gx + 16} ${gy + 44} Z`}
                            fill="#161e2e"
                            stroke={strokeCol}
                            strokeWidth={sw}
                          />
                          {comp.type === 'gate_nand' && (
                            <circle
                              cx={gx + 64}
                              cy={gy + 26}
                              r={4}
                              fill="#161e2e"
                              stroke={strokeCol}
                              strokeWidth={sw}
                            />
                          )}
                        </>
                      )}
                      {(comp.type === 'gate_or' || comp.type === 'gate_nor') && (
                        <>
                          <path
                            d={`M ${gx + 14} ${gy + 8} Q ${gx + 24} ${gy + 26} ${gx + 14} ${gy + 44} Q ${gx + 44} ${gy + 44} ${gx + 60} ${gy + 26} Q ${gx + 44} ${gy + 8} ${gx + 14} ${gy + 8} Z`}
                            fill="#161e2e"
                            stroke={strokeCol}
                            strokeWidth={sw}
                          />
                          {comp.type === 'gate_nor' && (
                            <circle
                              cx={gx + 64}
                              cy={gy + 26}
                              r={4}
                              fill="#161e2e"
                              stroke={strokeCol}
                              strokeWidth={sw}
                            />
                          )}
                        </>
                      )}
                      {comp.type === 'gate_xor' && (
                        <>
                          <path
                            d={`M ${gx + 10} ${gy + 8} Q ${gx + 20} ${gy + 26} ${gx + 10} ${gy + 44}`}
                            fill="none"
                            stroke={strokeCol}
                            strokeWidth={sw}
                          />
                          <path
                            d={`M ${gx + 17} ${gy + 8} Q ${gx + 27} ${gy + 26} ${gx + 17} ${gy + 44} Q ${gx + 46} ${gy + 44} ${gx + 62} ${gy + 26} Q ${gx + 46} ${gy + 8} ${gx + 17} ${gy + 8} Z`}
                            fill="#161e2e"
                            stroke={strokeCol}
                            strokeWidth={sw}
                          />
                        </>
                      )}
                      {comp.type === 'gate_not' && (
                        <>
                          <path
                            d={`M ${gx + 18} ${gy + 10} L ${gx + 56} ${gy + 26} L ${gx + 18} ${gy + 42} Z`}
                            fill="#161e2e"
                            stroke={strokeCol}
                            strokeWidth={sw}
                          />
                          <circle
                            cx={gx + 60}
                            cy={gy + 26}
                            r={4}
                            fill="#161e2e"
                            stroke={strokeCol}
                            strokeWidth={sw}
                          />
                        </>
                      )}
                      {comp.type === 'gate_dff' && (
                        <>
                          <rect
                            x={gx + 16}
                            y={gy + 6}
                            width={52}
                            height={40}
                            rx={3}
                            fill="#161e2e"
                            stroke={strokeCol}
                            strokeWidth={sw}
                          />
                          <path
                            d={`M ${gx + 16} ${gy + 31} L ${gx + 24} ${gy + 36} L ${gx + 16} ${gy + 41}`}
                            fill="none"
                            stroke="#38bdf8"
                            strokeWidth={1.3}
                          />
                          <text
                            x={gx + 42}
                            y={gy + 29}
                            textAnchor="middle"
                            fill="#e2e8f0"
                            fontSize={10}
                            fontWeight={700}
                            className="font-mono"
                          >
                            DFF
                          </text>
                        </>
                      )}
                      {/* Gate input/output stub wires inside component box */}
                      {pins.map((pin) => {
                        const pos = getPinPosition(comp, pin, deviceId, compiledModel);
                        return (
                          <line
                            key={`stub_${pin.id}`}
                            x1={pos.x}
                            y1={pos.y}
                            x2={pin.side === 'left' ? gx + 18 : gx + size.w - 18}
                            y2={pos.y}
                            stroke="#475569"
                            strokeWidth={1.5}
                          />
                        );
                      })}
                      <text
                        x={gx + size.w / 2}
                        y={gy - 4}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize={9.5}
                        className="font-mono"
                      >
                        {comp.label}
                      </text>
                    </g>
                  );
                })() : (
                  <g>
                    <rect
                      x={comp.x}
                      y={comp.y}
                      width={size.w}
                      height={size.h}
                      rx={6}
                      fill="#161e2e"
                      stroke={isSelected ? '#38bdf8' : '#263248'}
                      strokeWidth={isSelected ? 2 : 1.2}
                    />
                    <text
                      x={comp.x + 10}
                      y={comp.y + 18}
                      fill="#94a3b8"
                      fontSize={11}
                      fontWeight={600}
                    >
                      {comp.label}
                    </text>
                  </g>
                )}

                {/* Component-specific live interactive widgets */}
                {comp.type === 'clock' && (() => {
                  const clkVal = snapshot?.pinStates[`${comp.id}:OUT`] ?? '0';
                  const isHigh = clkVal === '1';
                  return (
                    <g>
                      <circle
                        cx={comp.x + size.w - 22}
                        cy={comp.y + 15}
                        r={4.5}
                        fill={isHigh ? '#22c55e' : '#1e293b'}
                        stroke={isHigh ? '#4ade80' : '#475569'}
                        strokeWidth={1.2}
                      />
                      <text
                        x={comp.x + 10}
                        y={comp.y + 42}
                        fill={isHigh ? '#4ade80' : '#94a3b8'}
                        fontSize={13}
                        fontWeight={600}
                        className="font-mono"
                      >
                        {String(comp.props.frequency ?? 4)} {String(comp.props.unit ?? 'MHz')}
                      </text>
                      <text
                        x={comp.x + size.w - 14}
                        y={comp.y + 42}
                        textAnchor="end"
                        fill={stateColor(clkVal)}
                        fontSize={11}
                        fontWeight={700}
                        className="font-mono"
                      >
                        ={clkVal}
                      </text>
                    </g>
                  );
                })()}

                {comp.type === 'switch' && (
                  <g
                    onClick={(e) => {
                      e.stopPropagation();
                      const cur = (comp.props.value as LogicValue) ?? '0';
                      const allowZ = Boolean(comp.props.allowZ);
                      const next: LogicValue =
                        cur === '0' ? '1' : cur === '1' ? (allowZ ? 'Z' : '0') : '0';
                      onToggleSwitch(comp.id, next);
                    }}
                    className="cursor-pointer"
                  >
                    <rect
                      x={comp.x + 10}
                      y={comp.y + 26}
                      width={64}
                      height={22}
                      rx={4}
                      fill={comp.props.value === '1' ? '#14532d' : '#1e293b'}
                      stroke={comp.props.value === '1' ? '#22c55e' : '#334155'}
                    />
                    <text
                      x={comp.x + 42}
                      y={comp.y + 41}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize={12}
                      fontWeight={700}
                      className="font-mono"
                    >
                      {String(comp.props.value ?? '0')}
                    </text>
                  </g>
                )}

                {comp.type === 'constant' && (
                  <text
                    x={comp.x + 12}
                    y={comp.y + 42}
                    fill="#38bdf8"
                    fontSize={14}
                    fontWeight={700}
                    className="font-mono"
                  >
                    CONST {String(comp.props.value ?? '0')}
                  </text>
                )}

                {comp.type === 'button' && (
                  <g
                    onClick={(e) => {
                      e.stopPropagation();
                      onTriggerButton(comp.id);
                    }}
                    className="cursor-pointer"
                  >
                    <rect
                      x={comp.x + 10}
                      y={comp.y + 26}
                      width={86}
                      height={22}
                      rx={4}
                      fill="#1e293b"
                      stroke="#38bdf8"
                    />
                    <text
                      x={comp.x + 53}
                      y={comp.y + 41}
                      textAnchor="middle"
                      fill="#e2e8f0"
                      fontSize={11}
                      fontWeight={600}
                    >
                      Pulz ({String(comp.props.pulseValue ?? comp.props.pulseNs ?? 100)} {String(comp.props.pulseUnit ?? 'ns')})
                    </text>
                  </g>
                )}

                {comp.type === 'hex_generator' && (() => {
                  const width = clampWidth(Number(comp.props.width ?? 4), 1, 16);
                  const coarse = getHexCoarseStep(width);
                  const curHex = String(comp.props.valueHex ?? '0');
                  const handleStep = (e: React.MouseEvent, dir: 1 | -1) => {
                    e.stopPropagation();
                    wrapperRef.current?.focus();
                    onSelectWire(null);
                    onSelectComponents([comp.id]);
                    const delta = dir * (e.shiftKey ? coarse : 1);
                    onChangeHexValue(comp.id, stepHexValue(curHex, width, delta));
                  };
                  return (
                    <g
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setEditingHexId(comp.id);
                        setHexDraft(curHex);
                      }}
                    >
                      <rect
                        x={comp.x + 10}
                        y={comp.y + 28}
                        width={82}
                        height={28}
                        rx={4}
                        fill="#0b0e14"
                        stroke="#334155"
                      />
                      {editingHexId === comp.id ? (
                        <foreignObject x={comp.x + 10} y={comp.y + 28} width={82} height={28}>
                          <input
                            autoFocus
                            value={hexDraft}
                            onChange={(ev) => setHexDraft(ev.target.value)}
                            onBlur={() => {
                              onChangeHexValue(comp.id, hexDraft);
                              setEditingHexId(null);
                            }}
                            onKeyDown={(ev) => {
                              if (ev.key === 'Enter') {
                                onChangeHexValue(comp.id, hexDraft);
                                setEditingHexId(null);
                                wrapperRef.current?.focus();
                              } else if (ev.key === 'Escape') {
                                setEditingHexId(null);
                                wrapperRef.current?.focus();
                              } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown' || ev.key === 'PageUp' || ev.key === 'PageDown') {
                                ev.preventDefault();
                                ev.stopPropagation();
                                const dir = ev.key === 'ArrowUp' || ev.key === 'PageUp' ? 1 : -1;
                                const step = ev.shiftKey || ev.key === 'PageUp' || ev.key === 'PageDown' ? coarse : 1;
                                const nextHex = stepHexValue(hexDraft, width, dir * step);
                                setHexDraft(nextHex);
                                onChangeHexValue(comp.id, nextHex);
                              }
                            }}
                            className="w-full h-full bg-[#0b0e14] text-emerald-400 font-mono text-sm px-1.5 outline-none"
                          />
                        </foreignObject>
                      ) : (
                        <text
                          x={comp.x + 51}
                          y={comp.y + 47}
                          textAnchor="middle"
                          fill="#22c55e"
                          fontSize={14}
                          fontWeight={700}
                          className="font-mono cursor-text"
                        >
                          {curHex}
                        </text>
                      )}

                      {/* Up / Down Stepper Buttons */}
                      <g
                        onMouseDown={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onClick={(e) => handleStep(e, 1)}
                        className="cursor-pointer"
                      >
                        <title>Zvýšit (+1, Shift+klik +{coarse.toString(16).toUpperCase()}h) · klávesa ↑</title>
                        <rect
                          x={comp.x + 96}
                          y={comp.y + 28}
                          width={22}
                          height={13}
                          rx={2.5}
                          fill="#1e293b"
                          stroke="#475569"
                          strokeWidth={1}
                        />
                        <path
                          d={`M ${comp.x + 103} ${comp.y + 37} L ${comp.x + 107} ${comp.y + 32} L ${comp.x + 111} ${comp.y + 37} Z`}
                          fill="#e2e8f0"
                        />
                      </g>
                      <g
                        onMouseDown={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onClick={(e) => handleStep(e, -1)}
                        className="cursor-pointer"
                      >
                        <title>Snížit (-1, Shift+klik -{coarse.toString(16).toUpperCase()}h) · klávesa ↓</title>
                        <rect
                          x={comp.x + 96}
                          y={comp.y + 43}
                          width={22}
                          height={13}
                          rx={2.5}
                          fill="#1e293b"
                          stroke="#475569"
                          strokeWidth={1}
                        />
                        <path
                          d={`M ${comp.x + 103} ${comp.y + 47} L ${comp.x + 107} ${comp.y + 52} L ${comp.x + 111} ${comp.y + 47} Z`}
                          fill="#e2e8f0"
                        />
                      </g>

                      <text
                        x={comp.x + 10}
                        y={comp.y + 70}
                        fill="#64748b"
                        fontSize={10}
                        className="font-mono"
                      >
                        {String(width)}b · ↑/↓ / 2× klik
                      </text>
                    </g>
                  );
                })()}

                {comp.type === 'led' && (() => {
                  const pinVal = snapshot?.pinStates[`${comp.id}:IN`] ?? 'X';
                  const activeLevel = comp.props.activeLevel === '0' ? '0' : '1';
                  const isOn = pinVal === activeLevel;
                  const ledColor =
                    comp.props.color === 'red'
                      ? '#ef4444'
                      : comp.props.color === 'amber'
                        ? '#f59e0b'
                        : comp.props.color === 'cyan'
                          ? '#38bdf8'
                          : '#22c55e';
                  return (
                    <g>
                      <circle
                        cx={comp.x + 28}
                        cy={comp.y + 39}
                        r={8}
                        fill={isOn ? ledColor : '#1e293b'}
                        stroke={isOn ? ledColor : '#475569'}
                        strokeWidth={1.5}
                      />
                      <text
                        x={comp.x + 46}
                        y={comp.y + 43}
                        fill={isOn ? '#f8fafc' : '#64748b'}
                        fontSize={11}
                        className="font-mono"
                      >
                        {pinVal} ({isOn ? 'ON' : 'OFF'})
                      </text>
                    </g>
                  );
                })()}

                {comp.type === 'led_bar' && (() => {
                  const cfg = getLedBarConfig(comp.props);
                  const ledColor =
                    cfg.color === 'red'
                      ? '#ef4444'
                      : cfg.color === 'amber'
                        ? '#f59e0b'
                        : cfg.color === 'cyan'
                          ? '#38bdf8'
                          : '#22c55e';
                  return (
                    <g>
                      <text
                        x={comp.x + size.w - 10}
                        y={comp.y + 17}
                        textAnchor="end"
                        fill="#64748b"
                        fontSize={9.5}
                        className="font-mono"
                      >
                        {cfg.count}× · act={cfg.activeLevel}
                      </text>
                      {cfg.labels.map((_, i) => {
                        const rowY = comp.y + 34 + i * 20;
                        const pinVal = snapshot?.pinStates[`${comp.id}:IN${i}`] ?? 'X';
                        const isOn = pinVal === cfg.activeLevel;
                        return (
                          <g key={`led_${i}`}>
                            <rect
                              x={comp.x + size.w - 46}
                              y={rowY - 6}
                              width={18}
                              height={12}
                              rx={3}
                              fill={isOn ? ledColor : '#0f172a'}
                              stroke={
                                isOn
                                  ? ledColor
                                  : pinVal === 'X'
                                    ? '#f59e0b80'
                                    : '#475569'
                              }
                              strokeWidth={1.3}
                            />
                            <text
                              x={comp.x + size.w - 12}
                              y={rowY + 3.5}
                              textAnchor="end"
                              fill={isOn ? '#f8fafc' : stateColor(pinVal)}
                              fontSize={10}
                              fontWeight={isOn ? 700 : 500}
                              className="font-mono"
                            >
                              {pinVal}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  );
                })()}

                {comp.type === 'logic_probe' && (() => {
                  const pinVal = snapshot?.pinStates[`${comp.id}:IN`] ?? 'X';
                  return (
                    <text
                      x={comp.x + 18}
                      y={comp.y + 43}
                      fill={stateColor(pinVal)}
                      fontSize={15}
                      fontWeight={700}
                      className="font-mono"
                    >
                      IN = {pinVal}
                    </text>
                  );
                })()}

                {comp.type === 'dip_switch' && (() => {
                  const cfg = getDipSwitchConfig(comp.props);
                  return (
                    <g>
                      <text
                        x={comp.x + size.w - 10}
                        y={comp.y + 17}
                        textAnchor="end"
                        fill="#64748b"
                        fontSize={9.5}
                        className="font-mono"
                      >
                        {cfg.width}-bit DIP
                      </text>
                      {cfg.values.map((bitVal, i) => {
                        const rowY = comp.y + 34 + i * 20;
                        const isHigh = bitVal === '1';
                        return (
                          <g
                            key={`dip_${i}`}
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              const nextBit: '0' | '1' = isHigh ? '0' : '1';
                              if (onToggleDipBit) onToggleDipBit(comp.id, i, nextBit);
                            }}
                            className="cursor-pointer"
                          >
                            <rect
                              x={comp.x + 10}
                              y={rowY - 7}
                              width={42}
                              height={14}
                              rx={2.5}
                              fill={isHigh ? '#14532d' : '#0f172a'}
                              stroke={isHigh ? '#22c55e' : '#334155'}
                              strokeWidth={1.1}
                            />
                            <rect
                              x={isHigh ? comp.x + 33 : comp.x + 12}
                              y={rowY - 5}
                              width={17}
                              height={10}
                              rx={1.5}
                              fill={isHigh ? '#4ade80' : '#64748b'}
                            />
                            <text
                              x={comp.x + 60}
                              y={rowY + 3.5}
                              fill={isHigh ? '#4ade80' : '#94a3b8'}
                              fontSize={10}
                              fontWeight={600}
                              className="font-mono"
                            >
                              {bitVal}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  );
                })()}

                {comp.type === 'seven_segment' && (() => {
                  const cfg = getSevenSegmentConfig(comp.props);
                  const activeLevel = cfg.polarity === 'anode' ? '0' : '1';
                  const onCol =
                    cfg.color === 'green'
                      ? '#22c55e'
                      : cfg.color === 'amber'
                        ? '#f59e0b'
                        : cfg.color === 'cyan'
                          ? '#38bdf8'
                          : '#ef4444';
                  const segIsOn = (pinId: string) =>
                    (snapshot?.pinStates[`${comp.id}:${pinId}`] ?? 'X') === activeLevel;
                  const segIsUnk = (pinId: string) =>
                    (snapshot?.pinStates[`${comp.id}:${pinId}`] ?? 'X') === 'X';
                  const segFill = (pinId: string) =>
                    segIsOn(pinId) ? onCol : '#1a2234';
                  const segStroke = (pinId: string) =>
                    segIsOn(pinId) ? onCol : segIsUnk(pinId) ? '#f59e0b55' : '#263248';

                  const bx = comp.x + 48;
                  const by = comp.y + 30;
                  return (
                    <g>
                      <text
                        x={comp.x + size.w - 10}
                        y={comp.y + 17}
                        textAnchor="end"
                        fill="#64748b"
                        fontSize={9.5}
                        className="font-mono"
                      >
                        {cfg.polarity === 'anode' ? 'CA' : 'CC'}
                      </text>
                      <rect
                        x={bx}
                        y={by}
                        width={88}
                        height={128}
                        rx={5}
                        fill="#090d14"
                        stroke="#263248"
                        strokeWidth={1.2}
                      />
                      {/* Segment A */}
                      <polygon
                        points={`${bx + 22},${by + 14} ${bx + 62},${by + 14} ${bx + 56},${by + 22} ${bx + 28},${by + 22}`}
                        fill={segFill('A')}
                        stroke={segStroke('A')}
                        strokeWidth={0.8}
                      />
                      {/* Segment B */}
                      <polygon
                        points={`${bx + 64},${by + 16} ${bx + 68},${by + 22} ${bx + 65},${by + 58} ${bx + 58},${by + 53} ${bx + 60},${by + 23}`}
                        fill={segFill('B')}
                        stroke={segStroke('B')}
                        strokeWidth={0.8}
                      />
                      {/* Segment C */}
                      <polygon
                        points={`${bx + 58},${by + 69} ${bx + 64},${by + 64} ${bx + 61},${by + 102} ${bx + 56},${by + 107} ${bx + 53},${by + 99}`}
                        fill={segFill('C')}
                        stroke={segStroke('C')}
                        strokeWidth={0.8}
                      />
                      {/* Segment D */}
                      <polygon
                        points={`${bx + 18},${by + 101} ${bx + 52},${by + 101} ${bx + 56},${by + 109} ${bx + 12},${by + 109}`}
                        fill={segFill('D')}
                        stroke={segStroke('D')}
                        strokeWidth={0.8}
                      />
                      {/* Segment E */}
                      <polygon
                        points={`${bx + 14},${by + 64} ${bx + 21},${by + 69} ${bx + 18},${by + 99} ${bx + 11},${by + 107} ${bx + 9},${by + 101}`}
                        fill={segFill('E')}
                        stroke={segStroke('E')}
                        strokeWidth={0.8}
                      />
                      {/* Segment F */}
                      <polygon
                        points={`${bx + 19},${by + 16} ${bx + 26},${by + 23} ${bx + 23},${by + 53} ${bx + 15},${by + 58} ${bx + 14},${by + 22}`}
                        fill={segFill('F')}
                        stroke={segStroke('F')}
                        strokeWidth={0.8}
                      />
                      {/* Segment G */}
                      <polygon
                        points={`${bx + 20},${by + 58} ${bx + 57},${by + 58} ${bx + 61},${by + 62} ${bx + 56},${by + 66} ${bx + 19},${by + 66} ${bx + 15},${by + 62}`}
                        fill={segFill('G')}
                        stroke={segStroke('G')}
                        strokeWidth={0.8}
                      />
                      {/* Decimal Point DP */}
                      <circle
                        cx={bx + 75}
                        cy={by + 105}
                        r={4.5}
                        fill={segFill('DP')}
                        stroke={segStroke('DP')}
                        strokeWidth={0.8}
                      />
                    </g>
                  );
                })()}

                {comp.type === 'hex_display' && (() => {
                  const width = clampWidth(Number(comp.props.width ?? 4), 1, 16);
                  let acc = 0;
                  let valid = true;
                  let hasX = false;
                  for (let b = 0; b < width; b++) {
                    const v = snapshot?.pinStates[`${comp.id}:D${b}`] ?? 'X';
                    if (v === 'X') {
                      hasX = true;
                      valid = false;
                    } else if (v === 'Z') {
                      valid = false;
                    } else if (v === '1') {
                      acc |= 1 << b;
                    }
                  }
                  const digits = Math.ceil(width / 4);
                  const disp = valid
                    ? acc.toString(16).toUpperCase().padStart(digits, '0')
                    : hasX
                      ? 'X'
                      : 'Z';
                  return (
                    <text
                      x={comp.x + 86}
                      y={comp.y + 52}
                      textAnchor="middle"
                      fill={valid ? '#38bdf8' : '#f59e0b'}
                      fontSize={20}
                      fontWeight={700}
                      className="font-mono"
                    >
                      {disp}
                    </text>
                  );
                })()}

                {/* Component Pins */}
                {pins.map((pin) => {
                  const pos = getPinPosition(comp, pin, deviceId, compiledModel);
                  const val = snapshot?.pinStates[`${comp.id}:${pin.id}`];
                  const isPower = pin.direction === 'power';
                  const isSource =
                    wiringFrom?.componentId === comp.id && wiringFrom?.pinId === pin.id;
                  const isVertical = pin.side === 'top' || pin.side === 'bottom';
                  const plccCompact =
                    comp.type === 'gal_chip' &&
                    (size.w >= 380);
                  const leadCoords =
                    pin.side === 'top'
                      ? { x1: pos.x, y1: pos.y - 10, x2: pos.x, y2: pos.y }
                      : pin.side === 'bottom'
                        ? { x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y + 10 }
                        : pin.side === 'left'
                          ? { x1: pos.x - 10, y1: pos.y, x2: pos.x, y2: pos.y }
                          : { x1: pos.x, y1: pos.y, x2: pos.x + 10, y2: pos.y };

                  return (
                    <g
                      key={pin.id}
                      onClick={(e) => handlePinClick(e, comp, pin, pos)}
                      className={isPower ? 'cursor-not-allowed' : 'cursor-crosshair'}
                    >
                      <line
                        x1={leadCoords.x1}
                        y1={leadCoords.y1}
                        x2={leadCoords.x2}
                        y2={leadCoords.y2}
                        stroke={isPower ? '#475569' : stateColor(val)}
                        strokeWidth={2}
                      />
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={isSource ? 5.5 : 4}
                        fill={isPower ? '#1e293b' : isSource ? '#38bdf8' : stateColor(val)}
                        stroke="#090d14"
                        strokeWidth={1}
                      />
                      {isDipIc ? (
                        isVertical ? (
                          <>
                            <text
                              x={pos.x + 3}
                              y={pin.side === 'top' ? pos.y + 10 : pos.y - 10}
                              transform={`rotate(-90 ${pos.x + 3} ${
                                pin.side === 'top' ? pos.y + 10 : pos.y - 10
                              })`}
                              textAnchor={pin.side === 'top' ? 'end' : 'start'}
                              fill={isPower ? '#64748b' : '#cbd5e1'}
                              fontSize={plccCompact ? 8.5 : 9.5}
                              className="font-mono"
                            >
                              {pin.id} {pin.label}
                            </text>
                            {!isPower && (
                              <text
                                x={pos.x}
                                y={pin.side === 'top' ? pos.y - 14 : pos.y + 21}
                                textAnchor="middle"
                                fill={stateColor(val)}
                                fontSize={8.5}
                                className="font-mono"
                              >
                                {val ?? 'X'}
                              </text>
                            )}
                          </>
                        ) : (
                          <>
                            <text
                              x={pin.side === 'left' ? pos.x + 10 : pos.x - 10}
                              y={pos.y + 3.5}
                              textAnchor={pin.side === 'left' ? 'start' : 'end'}
                              fill={isPower ? '#64748b' : '#cbd5e1'}
                              fontSize={plccCompact ? 8.5 : 10}
                              className="font-mono"
                            >
                              {pin.id} {pin.label}
                            </text>
                            {!isPower && (
                              <text
                                x={pin.side === 'left' ? pos.x - 15 : pos.x + 15}
                                y={pos.y + 3.5}
                                textAnchor={pin.side === 'left' ? 'end' : 'start'}
                                fill={stateColor(val)}
                                fontSize={9}
                                className="font-mono"
                              >
                                {val ?? 'X'}
                              </text>
                            )}
                          </>
                        )
                      ) : !isGate ? (
                        <text
                          x={pin.side === 'left' ? pos.x + 8 : pos.x - 8}
                          y={pos.y + 3}
                          textAnchor={pin.side === 'left' ? 'start' : 'end'}
                          fill="#94a3b8"
                          fontSize={9}
                          className="font-mono"
                        >
                          {pin.label}
                        </text>
                      ) : null}
                    </g>
                  );
                })}
              </g>
            );
          })}
        </g>
      </svg>

      {/* BULK BUS AUTO-WIRING MODAL */}
      {bulkOpen && onAddBulkWires && (() => {
        const srcComp = components.find((c) => c.id === bulkSrcCompId) ?? components[0];
        const tgtComp = components.find((c) => c.id === bulkTgtCompId) ?? components[0];
        const srcPins = srcComp
          ? getComponentPins(srcComp, deviceId, compiledModel).filter((p) => p.direction !== 'power')
          : [];
        const tgtPins = tgtComp
          ? getComponentPins(tgtComp, deviceId, compiledModel).filter((p) => p.direction !== 'power')
          : [];

        const srcStartIdx = Math.max(
          0,
          srcPins.findIndex((p) => p.id === bulkSrcPinId)
        );
        const tgtStartIdx = Math.max(
          0,
          tgtPins.findIndex((p) => p.id === bulkTgtPinId)
        );

        const maxPossible = Math.max(
          0,
          Math.min(srcPins.length - srcStartIdx, tgtPins.length - tgtStartIdx)
        );
        const effCount = Math.max(0, Math.min(bulkCount, maxPossible));
        const srcSlice = srcPins.slice(srcStartIdx, srcStartIdx + effCount);
        const tgtSliceRaw = tgtPins.slice(tgtStartIdx, tgtStartIdx + effCount);
        const tgtSlice = bulkReverseTgt ? [...tgtSliceRaw].reverse() : tgtSliceRaw;

        const cleanPrefix = (bulkPrefix.trim() || 'NET').replace(/[^A-Za-z0-9_]/g, '_');

        const rawNums = srcSlice.map((sp) => {
          const m = sp.label.match(/(\d+)$/) ?? sp.id.match(/(\d+)$/);
          return m ? Number(m[1]) : null;
        });
        const validZeroBased =
          rawNums.every((n): n is number => n !== null) &&
          new Set(rawNums).size === srcSlice.length &&
          Math.min(...rawNums) === 0;

        const previewPairs = srcSlice.map((sp, i) => {
          const tp = tgtSlice[i];
          const bitIdx = validZeroBased ? (rawNums[i] as number) : i;
          return {
            fromPin: sp,
            toPin: tp,
            bitIndex: bitIdx,
            wireName: `${cleanPrefix}${bitIdx}`,
          };
        });

        const sameCompSamePin =
          srcComp && tgtComp && srcComp.id === tgtComp.id && bulkSrcPinId === bulkTgtPinId;

        return (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div className="w-full max-w-xl bg-[#111622] border border-[#2d3a54] rounded-lg p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cable className="w-4 h-4 text-sky-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    Hromadné propojení pinů (sběrnice)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setBulkOpen(false)}
                  className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1e293b]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-400">Zdrojová součástka</span>
                  <select
                    value={srcComp?.id ?? ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setBulkSrcCompId(nextId);
                      const c = components.find((item) => item.id === nextId);
                      const pins = c
                        ? getComponentPins(c, deviceId, compiledModel).filter(
                            (p) => p.direction !== 'power'
                          )
                        : [];
                      setBulkSrcPinId(pins[0]?.id ?? '');
                    }}
                    className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200"
                  >
                    {components.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} ({c.type})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">Počáteční zdrojový pin</span>
                  <select
                    value={srcPins[srcStartIdx]?.id ?? ''}
                    onChange={(e) => setBulkSrcPinId(e.target.value)}
                    className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200"
                  >
                    {srcPins.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id} · {p.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">Cílová součástka</span>
                  <select
                    value={tgtComp?.id ?? ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setBulkTgtCompId(nextId);
                      const c = components.find((item) => item.id === nextId);
                      const pins = c
                        ? getComponentPins(c, deviceId, compiledModel).filter(
                            (p) => p.direction !== 'power'
                          )
                        : [];
                      setBulkTgtPinId(pins[0]?.id ?? '');
                    }}
                    className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200"
                  >
                    {components.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} ({c.type})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">Počáteční cílový pin</span>
                  <select
                    value={tgtPins[tgtStartIdx]?.id ?? ''}
                    onChange={(e) => setBulkTgtPinId(e.target.value)}
                    className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200"
                  >
                    {tgtPins.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id} · {p.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3 items-end">
                <label className="space-y-1">
                  <span className="text-slate-400">Počet vodičů (max {maxPossible})</span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, maxPossible)}
                    value={bulkCount}
                    onChange={(e) => setBulkCount(Math.max(1, Math.min(16, Number(e.target.value) || 1)))}
                    className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200 tabular-nums"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-slate-400">Prefix signálů</span>
                  <input
                    type="text"
                    value={bulkPrefix}
                    onChange={(e) => setBulkPrefix(e.target.value)}
                    className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200"
                  />
                </label>

                <label className="flex items-center gap-2 py-1.5 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkReverseTgt}
                    onChange={(e) => setBulkReverseTgt(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>Obrátit cílové piny</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 items-center bg-[#0b0e14] border border-[#1e293b] rounded p-2.5">
                <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkCreateBus}
                    onChange={(e) => setBulkCreateBus(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>Vytvořit sběrnici (Bus)</span>
                </label>
                {bulkCreateBus && (
                  <input
                    type="text"
                    value={bulkBusName}
                    onChange={(e) => setBulkBusName(e.target.value)}
                    placeholder="Název sběrnice"
                    className="bg-[#111622] border border-[#1e293b] rounded px-2 py-1 font-mono text-slate-200"
                  />
                )}
                <label className="flex items-center gap-2 text-slate-300 cursor-pointer col-span-2">
                  <input
                    type="checkbox"
                    checked={bulkAddToAnalyzer}
                    onChange={(e) => setBulkAddToAnalyzer(e.target.checked)}
                    className="accent-sky-500"
                  />
                  <span>Přidat do Logic Analyzeru</span>
                </label>
              </div>

              <div className="space-y-1">
                <div className="text-[11px] text-slate-400">
                  Náhled propojení ({previewPairs.length} vodičů):
                </div>
                <div className="max-h-36 overflow-y-auto bg-[#0b0e14] border border-[#1e293b] rounded p-2 font-mono text-[11px] space-y-0.5 tabular-nums">
                  {previewPairs.length === 0 ? (
                    <div className="text-slate-500">Nedostatečný počet dostupných pinů od zvolené pozice.</div>
                  ) : (
                    previewPairs.map((pair, idx) => (
                      <div key={idx} className="flex items-center justify-between text-slate-300">
                        <span>
                          {srcComp?.label}.{pair.fromPin.label} ({pair.fromPin.id})
                        </span>
                        <span className="text-sky-400">── {pair.wireName} ──▶</span>
                        <span>
                          {tgtComp?.label}.{pair.toPin.label} ({pair.toPin.id})
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setBulkOpen(false)}
                  className="px-3 py-1.5 rounded border border-[#1e293b] text-slate-300 hover:bg-[#1e293b]"
                >
                  Zrušit
                </button>
                <button
                  type="button"
                  disabled={previewPairs.length === 0 || Boolean(sameCompSamePin)}
                  onClick={() => {
                    if (!srcComp || !tgtComp || previewPairs.length === 0) return;
                    onAddBulkWires({
                      pairs: previewPairs.map((p) => ({
                        from: { componentId: srcComp.id, pinId: p.fromPin.id },
                        to: { componentId: tgtComp.id, pinId: p.toPin.id },
                        wireName: p.wireName,
                        bitIndex: p.bitIndex,
                      })),
                      createBus: bulkCreateBus,
                      busName: bulkBusName.trim().replace(/\s+/g, '_') || 'DATA_BUS',
                      addToAnalyzer: bulkAddToAnalyzer,
                    });
                    setBulkOpen(false);
                  }}
                  className="px-4 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-medium"
                >
                  Propojit ({previewPairs.length})
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
