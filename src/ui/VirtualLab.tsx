import React, { useMemo, useRef, useState } from 'react';
import {
  clampWidth,
  getComponentPins,
  getHexCoarseStep,
  MAX_HEX_WIDTH,
  stepHexValue,
} from '../core/sim/components';
import { isSynthesizableComponent } from '../core/synth/schematicSynth';
import {
  GRID_SIZE,
  getComponentBaseSize,
  getComponentRotation,
  getComponentSize,
  getOrientedPinSide,
  getPinPosition,
  snap,
} from './virtualLab/geometry';
import { WireLayer } from './virtualLab/WireLayer';
import {
  ComponentPinsLayer,
  GalChipBody,
  Ic74xxBody,
  LogicGateBody,
} from './virtualLab/ChipRenderers';
import { PeripheralWidgets } from './virtualLab/PeripheralRenderers';
import { BulkWireModal, type BulkWireRequest } from './virtualLab/BulkWireModal';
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
} from 'lucide-react';

export type { BulkWireRequest };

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
  onAddWire: (
    from: { componentId: string; pinId: string },
    to: { componentId: string; pinId: string }
  ) => void;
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
    () => components.filter((c) => selectedSet.has(c.id) && isSynthesizableComponent(c)).length,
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

  const pinCoords = useMemo(() => {
    const map = new Map<string, { x: number; y: number; pin: ComponentPinDef }>();
    for (const comp of components) {
      const pins = getComponentPins(comp, deviceId, compiledModel);
      for (const pin of pins) {
        const pos = getPinPosition(comp, pin, deviceId, compiledModel);
        map.set(`${comp.id}:${pin.id}`, {
          ...pos,
          pin: { ...pin, side: getOrientedPinSide(pin.side, getComponentRotation(comp)) },
        });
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

    const width = clampWidth(Number(primarySelectedComp.props.width ?? 4), 1, MAX_HEX_WIDTH);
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

  const focusCanvas = () => wrapperRef.current?.focus();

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
              const nonPowerComps = components.filter((c) =>
                getComponentPins(c, deviceId, compiledModel).some((p) => p.direction !== 'power')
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
                setBulkCount(Math.max(1, Math.min(8, sPins.length)));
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
          <WireLayer
            wires={wires}
            pinCoords={pinCoords}
            snapshot={snapshot}
            contentionNets={contentionNets}
            selectedWireId={selectedWireId}
            busByWireName={busByWireName}
            wiringFrom={wiringFrom}
            mouseWorld={mouseWorld}
            marqueeBox={marqueeBox}
            onFocusCanvas={focusCanvas}
            onSelectWire={onSelectWire}
            onSelectComponents={onSelectComponents}
            onDeleteWire={onDeleteWire}
          />

          {components.map((comp) => {
            const size = getComponentBaseSize(comp, deviceId, compiledModel);
            const bounds = getComponentSize(comp, deviceId, compiledModel);
            const rotation = getComponentRotation(comp);
            const centerX = comp.x + bounds.w / 2;
            const centerY = comp.y + bounds.h / 2;
            const renderComp =
              rotation === 0
                ? comp
                : {
                    ...comp,
                    x: centerX - size.w / 2,
                    y: centerY - size.h / 2,
                    props: { ...comp.props, rotation: 0 },
                  };
            const pins = getComponentPins(comp, deviceId, compiledModel);
            const isSelected = selectedSet.has(comp.id);
            const isDipIc = comp.type === 'gal_chip' || comp.type === 'ic_74xx';
            const isGate = comp.type.startsWith('gate_');

            return (
              <g
                key={comp.id}
                transform={rotation ? `rotate(${rotation} ${centerX} ${centerY})` : undefined}
                style={
                  rotation
                    ? ({ '--component-counter-rotation': `${-rotation}deg` } as React.CSSProperties)
                    : undefined
                }
                onMouseDown={(e) => {
                  e.stopPropagation();
                  focusCanvas();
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
                className={`cursor-move${rotation ? ' component-rotated-text' : ''}`}
              >
                {comp.type === 'gal_chip' ? (
                  <GalChipBody
                    comp={renderComp}
                    size={size}
                    deviceId={deviceId}
                    compiledModel={compiledModel}
                    isSelected={isSelected}
                  />
                ) : comp.type === 'ic_74xx' ? (
                  <Ic74xxBody comp={renderComp} size={size} isSelected={isSelected} />
                ) : isGate ? (
                  <LogicGateBody
                    comp={renderComp}
                    size={size}
                    pins={pins}
                    deviceId={deviceId}
                    compiledModel={compiledModel}
                    isSelected={isSelected}
                  />
                ) : (
                  <g>
                    <rect
                      x={renderComp.x}
                      y={renderComp.y}
                      width={size.w}
                      height={size.h}
                      rx={6}
                      fill="#161e2e"
                      stroke={isSelected ? '#38bdf8' : '#263248'}
                      strokeWidth={isSelected ? 2 : 1.2}
                    />
                    <text
                      x={renderComp.x + 10}
                      y={renderComp.y + 18}
                      fill="#94a3b8"
                      fontSize={11}
                      fontWeight={600}
                    >
                      {comp.label}
                    </text>
                  </g>
                )}

                <PeripheralWidgets
                  comp={renderComp}
                  size={size}
                  snapshot={snapshot}
                  editingHexId={editingHexId}
                  hexDraft={hexDraft}
                  setEditingHexId={setEditingHexId}
                  setHexDraft={setHexDraft}
                  onFocusCanvas={focusCanvas}
                  onSelectWire={onSelectWire}
                  onSelectComponents={onSelectComponents}
                  onToggleSwitch={onToggleSwitch}
                  onToggleDipBit={onToggleDipBit}
                  onTriggerButton={onTriggerButton}
                  onChangeHexValue={onChangeHexValue}
                />

                <ComponentPinsLayer
                  comp={renderComp}
                  size={size}
                  pins={pins}
                  deviceId={deviceId}
                  compiledModel={compiledModel}
                  snapshot={snapshot}
                  wiringFrom={wiringFrom}
                  isDipIc={isDipIc}
                  isGate={isGate}
                  onPinClick={(_e, _comp, pin, pos) =>
                    handlePinClick(
                      _e,
                      comp,
                      pin,
                      pinCoords.get(`${comp.id}:${pin.id}`) ?? pos
                    )
                  }
                />
              </g>
            );
          })}
        </g>
      </svg>

      {bulkOpen && onAddBulkWires && (
        <BulkWireModal
          components={components}
          deviceId={deviceId}
          compiledModel={compiledModel}
          bulkSrcCompId={bulkSrcCompId}
          setBulkSrcCompId={setBulkSrcCompId}
          bulkSrcPinId={bulkSrcPinId}
          setBulkSrcPinId={setBulkSrcPinId}
          bulkTgtCompId={bulkTgtCompId}
          setBulkTgtCompId={setBulkTgtCompId}
          bulkTgtPinId={bulkTgtPinId}
          setBulkTgtPinId={setBulkTgtPinId}
          bulkCount={bulkCount}
          setBulkCount={setBulkCount}
          bulkReverseTgt={bulkReverseTgt}
          setBulkReverseTgt={setBulkReverseTgt}
          bulkPrefix={bulkPrefix}
          setBulkPrefix={setBulkPrefix}
          bulkCreateBus={bulkCreateBus}
          setBulkCreateBus={setBulkCreateBus}
          bulkBusName={bulkBusName}
          setBulkBusName={setBulkBusName}
          bulkAddToAnalyzer={bulkAddToAnalyzer}
          setBulkAddToAnalyzer={setBulkAddToAnalyzer}
          onClose={() => setBulkOpen(false)}
          onAddBulkWires={onAddBulkWires}
        />
      )}
    </div>
  );
}
