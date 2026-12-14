import React from 'react';
import {
  clampWidth,
  getDipSwitchConfig,
  getHexCoarseStep,
  getLedBarConfig,
  getSevenSegmentConfig,
  MAX_HEX_WIDTH,
  stepHexValue,
} from '../../core/sim/components';
import { stateColor } from './geometry';
import type { LogicValue, SimulationSnapshot, VirtualComponent } from '../../core/types';

interface PeripheralWidgetsProps {
  comp: VirtualComponent;
  size: { w: number; h: number };
  snapshot: SimulationSnapshot | null;
  editingHexId: string | null;
  hexDraft: string;
  setEditingHexId: (id: string | null) => void;
  setHexDraft: (val: string) => void;
  onFocusCanvas: () => void;
  onSelectWire: (id: string | null) => void;
  onSelectComponents: (ids: string[]) => void;
  onToggleSwitch: (compId: string, val: LogicValue) => void;
  onToggleDipBit?: (compId: string, bitIndex: number, val: '0' | '1') => void;
  onTriggerButton: (compId: string) => void;
  onChangeHexValue: (compId: string, hexStr: string) => void;
}

export function PeripheralWidgets({
  comp,
  size,
  snapshot,
  editingHexId,
  hexDraft,
  setEditingHexId,
  setHexDraft,
  onFocusCanvas,
  onSelectWire,
  onSelectComponents,
  onToggleSwitch,
  onToggleDipBit,
  onTriggerButton,
  onChangeHexValue,
}: PeripheralWidgetsProps) {
  return (
    <>
      {comp.type === 'clock' &&
        (() => {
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
            Pulz ({String(comp.props.pulseValue ?? comp.props.pulseNs ?? 100)}{' '}
            {String(comp.props.pulseUnit ?? 'ns')})
          </text>
        </g>
      )}

      {comp.type === 'hex_generator' &&
        (() => {
          const width = clampWidth(Number(comp.props.width ?? 4), 1, MAX_HEX_WIDTH);
          const coarse = getHexCoarseStep(width);
          let outputValue = 0;
          let outputKnown = true;
          for (let bit = 0; bit < width; bit++) {
            const value = snapshot?.pinStates[`${comp.id}:B${bit}`];
            if (value === '1') outputValue += 2 ** bit;
            else if (value !== '0') outputKnown = false;
          }
          const curHex = snapshot
            ? outputKnown
              ? outputValue.toString(16).toUpperCase().padStart(Math.ceil(width / 4), '0')
              : 'X'
            : String(comp.props.valueHex ?? '0');
          const handleStep = (e: React.MouseEvent, dir: 1 | -1) => {
            e.stopPropagation();
            onFocusCanvas();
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
                        onFocusCanvas();
                      } else if (ev.key === 'Escape') {
                        setEditingHexId(null);
                        onFocusCanvas();
                      } else if (
                        ev.key === 'ArrowUp' ||
                        ev.key === 'ArrowDown' ||
                        ev.key === 'PageUp' ||
                        ev.key === 'PageDown'
                      ) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        const dir = ev.key === 'ArrowUp' || ev.key === 'PageUp' ? 1 : -1;
                        const step =
                          ev.shiftKey || ev.key === 'PageUp' || ev.key === 'PageDown'
                            ? coarse
                            : 1;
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

              <g
                onMouseDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => handleStep(e, 1)}
                className="cursor-pointer"
              >
                <title>
                  Zvýšit (+1, Shift+klik +{coarse.toString(16).toUpperCase()}h) · klávesa ↑
                </title>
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
                <title>
                  Snížit (-1, Shift+klik -{coarse.toString(16).toUpperCase()}h) · klávesa ↓
                </title>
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

      {comp.type === 'led' &&
        (() => {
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

      {comp.type === 'led_bar' &&
        (() => {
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
                        isOn ? ledColor : pinVal === 'X' ? '#f59e0b80' : '#475569'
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

      {comp.type === 'logic_probe' &&
        (() => {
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

      {comp.type === 'dip_switch' &&
        (() => {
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

      {comp.type === 'seven_segment' &&
        (() => {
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
          const segFill = (pinId: string) => (segIsOn(pinId) ? onCol : '#1a2234');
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
              <polygon
                points={`${bx + 22},${by + 14} ${bx + 62},${by + 14} ${bx + 56},${by + 22} ${bx + 28},${by + 22}`}
                fill={segFill('A')}
                stroke={segStroke('A')}
                strokeWidth={0.8}
              />
              <polygon
                points={`${bx + 64},${by + 16} ${bx + 68},${by + 22} ${bx + 65},${by + 58} ${bx + 58},${by + 53} ${bx + 60},${by + 23}`}
                fill={segFill('B')}
                stroke={segStroke('B')}
                strokeWidth={0.8}
              />
              <polygon
                points={`${bx + 58},${by + 69} ${bx + 64},${by + 64} ${bx + 61},${by + 102} ${bx + 56},${by + 107} ${bx + 53},${by + 99}`}
                fill={segFill('C')}
                stroke={segStroke('C')}
                strokeWidth={0.8}
              />
              <polygon
                points={`${bx + 18},${by + 101} ${bx + 52},${by + 101} ${bx + 56},${by + 109} ${bx + 12},${by + 109}`}
                fill={segFill('D')}
                stroke={segStroke('D')}
                strokeWidth={0.8}
              />
              <polygon
                points={`${bx + 14},${by + 64} ${bx + 21},${by + 69} ${bx + 18},${by + 99} ${bx + 11},${by + 107} ${bx + 9},${by + 101}`}
                fill={segFill('E')}
                stroke={segStroke('E')}
                strokeWidth={0.8}
              />
              <polygon
                points={`${bx + 19},${by + 16} ${bx + 26},${by + 23} ${bx + 23},${by + 53} ${bx + 15},${by + 58} ${bx + 14},${by + 22}`}
                fill={segFill('F')}
                stroke={segStroke('F')}
                strokeWidth={0.8}
              />
              <polygon
                points={`${bx + 20},${by + 58} ${bx + 57},${by + 58} ${bx + 61},${by + 62} ${bx + 56},${by + 66} ${bx + 19},${by + 66} ${bx + 15},${by + 62}`}
                fill={segFill('G')}
                stroke={segStroke('G')}
                strokeWidth={0.8}
              />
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

      {comp.type === 'hex_display' &&
        (() => {
          const width = clampWidth(Number(comp.props.width ?? 4), 1, MAX_HEX_WIDTH);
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
    </>
  );
}
