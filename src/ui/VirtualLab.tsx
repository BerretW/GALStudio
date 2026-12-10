import React, { useMemo, useRef, useState } from 'react';
import { getIc74xxProfile } from '../core/devices/ic74xx';
import { getDeviceProfile } from '../core/devices/profiles';
import {
  clampWidth,
  getComponentPins,
  getEffectiveGalConfig,
  getHexCoarseStep,
  getLedBarConfig,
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
import { ZoomIn, ZoomOut, Maximize2, Trash2, Unlink, BoxSelect, Cpu } from 'lucide-react';

interface VirtualLabProps {
  deviceId: DeviceId;
  compiledModel: CompiledGalModel | null;
  components: VirtualComponent[];
  wires: Wire[];
  buses: BusDefinition[];
  snapshot: SimulationSnapshot | null;
  selectedComponentIds: string[];
  selectedWireId: string | null;
  onSelectComponents: (ids: string[]) => void;
  onSelectWire: (id: string | null) => void;
  onMoveComponent: (id: string, x: number, y: number) => void;
  onAddComponent: (
    type: VirtualComponentType,
    x: number,
    y: number,
    extraProps?: Record<string, unknown>
  ) => void;
  onAddWire: (from: { componentId: string; pinId: string }, to: { componentId: string; pinId: string }) => void;
  onDeleteWire: (wireId: string) => void;
  onDeleteComponent: (compId: string) => void;
  onDeleteComponents?: (compIds: string[]) => void;
  onToggleSwitch: (compId: string, val: LogicValue) => void;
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
  onSelectComponents,
  onSelectWire,
  onMoveComponent,
  onAddComponent,
  onAddWire,
  onDeleteWire,
  onDeleteComponent,
  onDeleteComponents,
  onToggleSwitch,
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

  const [draggingComp, setDraggingComp] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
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

  const buildOrthogonalPath = (x1: number, y1: number, x2: number, y2: number): string => {
    const midX = Math.round((x1 + x2) / 2);
    return `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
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
              <option value="GAL22V10D">GAL22V10</option>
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

            const pathD = buildOrthogonalPath(pFrom.x, pFrom.y, pTo.x, pTo.y);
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
                  });
                }}
                className="cursor-move"
              >
                {/* Component Body */}
                {comp.type === 'gal_chip' ? (() => {
                  const eff = getEffectiveGalConfig(comp, deviceId, compiledModel);
                  const chipProfile = getDeviceProfile(eff.deviceId);
                  return (
                    <g>
                      <rect
                        x={comp.x}
                        y={comp.y}
                        width={size.w}
                        height={size.h}
                        rx={8}
                        fill="#121826"
                        stroke={isSelected ? '#38bdf8' : '#2d3a54'}
                        strokeWidth={isSelected ? 2 : 1.5}
                      />
                      <path
                        d={`M ${comp.x + size.w / 2 - 14} ${comp.y} A 14 14 0 0 0 ${comp.x + size.w / 2 + 14} ${comp.y}`}
                        fill="#090d14"
                        stroke="#2d3a54"
                        strokeWidth={1.5}
                      />
                      <text
                        x={comp.x + size.w / 2}
                        y={comp.y + size.h / 2 - 16}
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
                        fontSize={16}
                        fontWeight={700}
                      >
                        {chipProfile.id === 'GAL16V8D' ? 'GAL16V8' : 'GAL22V10'}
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
                            ? 'JEDEC LOADED'
                            : eff.compiledModel.globalMode
                              ? eff.compiledModel.globalMode.toUpperCase()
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

                  return (
                    <g
                      key={pin.id}
                      onClick={(e) => handlePinClick(e, comp, pin, pos)}
                      className={isPower ? 'cursor-not-allowed' : 'cursor-crosshair'}
                    >
                      <line
                        x1={pin.side === 'left' ? pos.x - 10 : pos.x}
                        y1={pos.y}
                        x2={pin.side === 'left' ? pos.x : pos.x + 10}
                        y2={pos.y}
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
                        <>
                          <text
                            x={pin.side === 'left' ? pos.x + 10 : pos.x - 10}
                            y={pos.y + 3.5}
                            textAnchor={pin.side === 'left' ? 'start' : 'end'}
                            fill={isPower ? '#64748b' : '#cbd5e1'}
                            fontSize={10}
                            className="font-mono"
                          >
                            {pin.id} {pin.label}
                          </text>
                          {!isPower && (
                            <text
                              x={pin.side === 'left' ? pos.x - 16 : pos.x + 16}
                              y={pos.y + 3.5}
                              textAnchor={pin.side === 'left' ? 'end' : 'start'}
                              fill={stateColor(val)}
                              fontSize={9.5}
                              className="font-mono"
                            >
                              {val ?? 'X'}
                            </text>
                          )}
                        </>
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
    </div>
  );
}
