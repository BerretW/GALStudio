import React from 'react';
import { getIc74xxProfile } from '../../core/devices/ic74xx';
import { getDeviceProfile } from '../../core/devices/profiles';
import { getEffectiveGalConfig } from '../../core/sim/components';
import { getPinPosition, stateColor } from './geometry';
import type {
  CompiledGalModel,
  ComponentPinDef,
  DeviceId,
  SimulationSnapshot,
  VirtualComponent,
} from '../../core/types';

export function GalChipBody({
  comp,
  size,
  deviceId,
  compiledModel,
  isSelected,
}: {
  comp: VirtualComponent;
  size: { w: number; h: number };
  deviceId: DeviceId;
  compiledModel: CompiledGalModel | null;
  isSelected: boolean;
}) {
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
          <circle cx={comp.x + size.w / 2} cy={comp.y + 12} r={3} fill="#f59e0b" />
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
}

export function Ic74xxBody({
  comp,
  size,
  isSelected,
}: {
  comp: VirtualComponent;
  size: { w: number; h: number };
  isSelected: boolean;
}) {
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
}

export function LogicGateBody({
  comp,
  size,
  pins,
  deviceId,
  compiledModel,
  isSelected,
}: {
  comp: VirtualComponent;
  size: { w: number; h: number };
  pins: ComponentPinDef[];
  deviceId: DeviceId;
  compiledModel: CompiledGalModel | null;
  isSelected: boolean;
}) {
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
}

export function ComponentPinsLayer({
  comp,
  size,
  pins,
  deviceId,
  compiledModel,
  snapshot,
  wiringFrom,
  isDipIc,
  isGate,
  onPinClick,
}: {
  comp: VirtualComponent;
  size: { w: number; h: number };
  pins: ComponentPinDef[];
  deviceId: DeviceId;
  compiledModel: CompiledGalModel | null;
  snapshot: SimulationSnapshot | null;
  wiringFrom: { componentId: string; pinId: string; x: number; y: number } | null;
  isDipIc: boolean;
  isGate: boolean;
  onPinClick: (
    e: React.MouseEvent,
    comp: VirtualComponent,
    pin: ComponentPinDef,
    pos: { x: number; y: number }
  ) => void;
}) {
  return (
    <>
      {pins.map((pin) => {
        const pos = getPinPosition(comp, pin, deviceId, compiledModel);
        const val = snapshot?.pinStates[`${comp.id}:${pin.id}`];
        const isPower = pin.direction === 'power';
        const isSource =
          wiringFrom?.componentId === comp.id && wiringFrom?.pinId === pin.id;
        const isVertical = pin.side === 'top' || pin.side === 'bottom';
        const plccCompact = comp.type === 'gal_chip' && size.w >= 380;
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
            onClick={(e) => onPinClick(e, comp, pin, pos)}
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
    </>
  );
}
