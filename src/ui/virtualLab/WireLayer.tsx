import React from 'react';
import { buildOrthogonalPath } from './geometry';
import type {
  ComponentPinDef,
  LogicValue,
  SimulationSnapshot,
  Wire,
} from '../../core/types';

interface WireLayerProps {
  wires: Wire[];
  pinCoords: Map<string, { x: number; y: number; pin: ComponentPinDef }>;
  snapshot: SimulationSnapshot | null;
  contentionNets: Set<string>;
  selectedWireId: string | null;
  busByWireName: Map<string, string>;
  wiringFrom: { componentId: string; pinId: string; x: number; y: number } | null;
  mouseWorld: { x: number; y: number };
  marqueeBox: { startX: number; startY: number; curX: number; curY: number } | null;
  onFocusCanvas: () => void;
  onSelectWire: (id: string | null) => void;
  onSelectComponents: (ids: string[]) => void;
  onDeleteWire: (wireId: string) => void;
}

export function WireLayer({
  wires,
  pinCoords,
  snapshot,
  contentionNets,
  selectedWireId,
  busByWireName,
  wiringFrom,
  mouseWorld,
  marqueeBox,
  onFocusCanvas,
  onSelectWire,
  onSelectComponents,
  onDeleteWire,
}: WireLayerProps) {
  return (
    <>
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
              onFocusCanvas();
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
    </>
  );
}
