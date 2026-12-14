import { useEffect, useState } from 'react';
import { getIc74xxProfile, IC_74XX_PROFILES } from '../../core/devices/ic74xx';
import {
  clampWidth,
  getDipSwitchConfig,
  getHexCoarseStep,
  getHexSequenceSteps,
  getLedBarConfig,
  getSevenSegmentConfig,
  MAX_HEX_WIDTH,
  stepHexValue,
} from '../../core/sim/components';
import { getComponentRotation } from '../virtualLab/geometry';
import { GalChipInspector } from './GalChipInspector';
import type { DeviceId, Ic74xxId, VirtualComponent } from '../../core/types';

function SequenceCyclesInput({
  value,
  label,
  onCommit,
}: {
  value: number;
  label: string;
  onCommit: (cycles: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => setDraft(String(value)), [value]);

  const commit = () => {
    const cycles = Number(draft);
    if (Number.isSafeInteger(cycles) && cycles > 0) {
      onCommit(cycles);
      setDraft(String(cycles));
    } else {
      setDraft(String(value));
    }
  };

  return (
    <input
      type="number"
      min={1}
      step={1}
      value={draft}
      aria-label={label}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      className="w-full min-w-0 bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono focus-visible:outline focus-visible:outline-1 focus-visible:outline-sky-500"
    />
  );
}

interface ComponentPropsEditorProps {
  selectedComponent: VirtualComponent;
  deviceId: DeviceId;
  speedGrade?: string;
  onUpdateComponent: (id: string, patch: Partial<VirtualComponent>) => void;
  onSwitchProjectDevice?: (target: DeviceId) => void;
  onChangeHexValue?: (compId: string, hexStr: string) => void;
  onToggleDipBit?: (compId: string, bitIndex: number, val: '0' | '1') => void;
}

export function ComponentPropsEditor({
  selectedComponent,
  deviceId,
  speedGrade,
  onUpdateComponent,
  onSwitchProjectDevice,
  onChangeHexValue,
  onToggleDipBit,
}: ComponentPropsEditorProps) {
  const updateProp = (key: string, value: unknown) => {
    onUpdateComponent(selectedComponent.id, {
      props: { ...selectedComponent.props, [key]: value },
    });
  };

  return (
    <div className="p-3 space-y-3 border-b border-[#1e293b]">
      <div className="text-[11px] font-mono text-sky-400">
        Součástka · {selectedComponent.type}
      </div>

      <label className="block space-y-1">
        <span className="text-slate-400">Otočení součástky</span>
        <select
          value={getComponentRotation(selectedComponent)}
          onChange={(e) => updateProp('rotation', Number(e.target.value))}
          className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
        >
          <option value={0}>0°</option>
          <option value={90}>90°</option>
          <option value={180}>180°</option>
          <option value={270}>270°</option>
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-slate-400">Název / popisek</span>
        <input
          type="text"
          value={selectedComponent.label}
          onChange={(e) => onUpdateComponent(selectedComponent.id, { label: e.target.value })}
          className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
        />
      </label>

      {selectedComponent.type === 'ic_74xx' &&
        (() => {
          const icId = String(selectedComponent.props.icId ?? '74HCT00') as Ic74xxId;
          const icProf = getIc74xxProfile(icId);
          return (
            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="text-slate-400">Typ obvodu 74HCTxx</span>
                <select
                  value={icId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    onUpdateComponent(selectedComponent.id, {
                      label: nextId,
                      props: { ...selectedComponent.props, icId: nextId },
                    });
                  }}
                  className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-sky-300 font-mono"
                >
                  {Object.values(IC_74XX_PROFILES).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {p.packageType}
                    </option>
                  ))}
                </select>
              </label>
              <div className="text-[11px] text-slate-400 space-y-0.5 font-mono">
                <div>{icProf.description}</div>
                <div>
                  tPD: {icProf.tPD_ps / 1000} ns
                  {icProf.tOE_ps > 0 ? ` · tOE: ${icProf.tOE_ps / 1000} ns` : ''}
                </div>
              </div>
            </div>
          );
        })()}

      {(selectedComponent.type === 'gate_and' ||
        selectedComponent.type === 'gate_or' ||
        selectedComponent.type === 'gate_nand' ||
        selectedComponent.type === 'gate_nor' ||
        selectedComponent.type === 'gate_xor' ||
        selectedComponent.type === 'gate_not') && (
        <label className="block space-y-1">
          <span className="text-slate-400">Propagační zpoždění tPD (ns)</span>
          <input
            type="number"
            min={0}
            max={200}
            value={Number(selectedComponent.props.tPD_ps ?? 8000) / 1000}
            onChange={(e) => updateProp('tPD_ps', Math.max(0, Number(e.target.value) * 1000))}
            className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
          />
        </label>
      )}

      {selectedComponent.type === 'gate_dff' && (
        <label className="block space-y-1">
          <span className="text-slate-400">Clock-to-Output tCO (ns)</span>
          <input
            type="number"
            min={0}
            max={200}
            value={Number(selectedComponent.props.tCO_ps ?? 10000) / 1000}
            onChange={(e) => updateProp('tCO_ps', Math.max(0, Number(e.target.value) * 1000))}
            className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
          />
        </label>
      )}

      {selectedComponent.type === 'gal_chip' && (
        <GalChipInspector
          selectedComponent={selectedComponent}
          deviceId={deviceId}
          speedGrade={speedGrade}
          onUpdateComponent={onUpdateComponent}
          onSwitchProjectDevice={onSwitchProjectDevice}
          updateProp={updateProp}
        />
      )}

      {selectedComponent.type === 'switch' && (
        <label className="flex items-center justify-between gap-2 text-slate-300">
          <span>Povolit stav Z (třístavový)</span>
          <input
            type="checkbox"
            checked={Boolean(selectedComponent.props.allowZ)}
            onChange={(e) => updateProp('allowZ', e.target.checked)}
          />
        </label>
      )}

      {selectedComponent.type === 'constant' && (
        <label className="block space-y-1">
          <span className="text-slate-400">Úroveň konstanty</span>
          <select
            value={String(selectedComponent.props.value ?? '0')}
            onChange={(e) => updateProp('value', e.target.value)}
            className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
          >
            <option value="0">0 (LOW)</option>
            <option value="1">1 (HIGH)</option>
          </select>
        </label>
      )}

      {selectedComponent.type === 'button' && (
        <>
          <label className="block space-y-1">
            <span className="text-slate-400">Aktivní úroveň</span>
            <select
              value={String(selectedComponent.props.activeLevel ?? '1')}
              onChange={(e) => updateProp('activeLevel', e.target.value)}
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
            >
              <option value="1">1 (Active High)</option>
              <option value="0">0 (Active Low)</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-slate-400">Délka impulzu</span>
              <input
                type="number"
                min={1}
                value={Number(selectedComponent.props.pulseValue ?? selectedComponent.props.pulseNs ?? 100)}
                onChange={(e) => updateProp('pulseValue', Number(e.target.value))}
                className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-400">Jednotka</span>
              <select
                value={String(selectedComponent.props.pulseUnit ?? 'ns')}
                onChange={(e) => updateProp('pulseUnit', e.target.value)}
                className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
              >
                <option value="ns">ns</option>
                <option value="us">µs</option>
                <option value="ms">ms</option>
                <option value="s">s</option>
              </select>
            </label>
          </div>
        </>
      )}

      {selectedComponent.type === 'clock' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-slate-400">Frekvence</span>
              <input
                type="number"
                min={0.01}
                step={0.5}
                value={Number(selectedComponent.props.frequency ?? 4)}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (Number.isFinite(val) && val > 0) {
                    updateProp('frequency', val);
                  }
                }}
                className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-400">Jednotka</span>
              <select
                value={String(selectedComponent.props.unit ?? 'MHz')}
                onChange={(e) => updateProp('unit', e.target.value)}
                className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
              >
                <option value="Hz">Hz</option>
                <option value="kHz">kHz</option>
                <option value="MHz">MHz</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-slate-400">Střída (%)</span>
              <input
                type="number"
                min={5}
                max={95}
                value={Number(selectedComponent.props.dutyCycle ?? 50)}
                onChange={(e) => updateProp('dutyCycle', Number(e.target.value))}
                className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-slate-400">Počátek</span>
              <select
                value={String(selectedComponent.props.initialLevel ?? '0')}
                onChange={(e) => updateProp('initialLevel', e.target.value)}
                className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
              >
                <option value="0">0 (LOW)</option>
                <option value="1">1 (HIGH)</option>
              </select>
            </label>
          </div>
        </>
      )}

      {selectedComponent.type === 'hex_generator' &&
        (() => {
          const width = clampWidth(Number(selectedComponent.props.width ?? 4), 1, MAX_HEX_WIDTH);
          const coarse = getHexCoarseStep(width);
          const curHex = String(selectedComponent.props.valueHex ?? '0');
          const sequence = getHexSequenceSteps(selectedComponent.props.sequence);
          const applyHex = (nextHex: string) => {
            if (onChangeHexValue) {
              onChangeHexValue(selectedComponent.id, nextHex);
            } else {
              updateProp('valueHex', nextHex);
            }
          };
          return (
            <>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-slate-400">Šířka (1–{MAX_HEX_WIDTH} bitů)</span>
                  <input
                    type="number"
                    min={1}
                    max={MAX_HEX_WIDTH}
                    value={width}
                    onChange={(e) => updateProp('width', Number(e.target.value))}
                    className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-400">HEX hodnota (↑/↓)</span>
                  <div className="flex items-stretch gap-1">
                    <input
                      type="text"
                      value={curHex}
                      onChange={(e) => applyHex(e.target.value.toUpperCase())}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp' || e.key === 'PageUp') {
                          e.preventDefault();
                          const step = e.shiftKey || e.key === 'PageUp' ? coarse : 1;
                          applyHex(stepHexValue(curHex, width, step));
                        } else if (e.key === 'ArrowDown' || e.key === 'PageDown') {
                          e.preventDefault();
                          const step = e.shiftKey || e.key === 'PageDown' ? coarse : 1;
                          applyHex(stepHexValue(curHex, width, -step));
                        }
                      }}
                      className="w-full min-w-0 bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-emerald-400 font-mono"
                    />
                    <div className="flex flex-col shrink-0 gap-0.5">
                      <button
                        type="button"
                        onClick={(e) =>
                          applyHex(stepHexValue(curHex, width, e.shiftKey ? coarse : 1))
                        }
                        title={`Zvýšit (+1, Shift +${coarse.toString(16).toUpperCase()}h)`}
                        className="px-1.5 leading-none flex-1 rounded bg-[#1e293b] hover:bg-[#334155] text-slate-200 text-[9px]"
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        onClick={(e) =>
                          applyHex(stepHexValue(curHex, width, -(e.shiftKey ? coarse : 1)))
                        }
                        title={`Snížit (-1, Shift -${coarse.toString(16).toUpperCase()}h)`}
                        className="px-1.5 leading-none flex-1 rounded bg-[#1e293b] hover:bg-[#334155] text-slate-200 text-[9px]"
                      >
                        ▼
                      </button>
                    </div>
                  </div>
                </label>
              </div>
              <label className="flex items-center justify-between gap-2 text-slate-300">
                <span>Obrátit pořadí výstupů (pouze vzhled)</span>
                <input
                  type="checkbox"
                  checked={selectedComponent.props.reverseOutputs === true}
                  onChange={(e) => updateProp('reverseOutputs', e.target.checked)}
                />
              </label>
              <div className="space-y-1">
                <span className="text-slate-300">Sekvence výstupu</span>
                <span className="block text-[11px] text-slate-500">
                  Každá hodnota se drží po zadaný počet taktů.
                </span>
                <div className="overflow-hidden rounded border border-[#1e293b]">
                  <table className="w-full table-fixed text-left">
                    <thead className="bg-[#111722] text-[10px] text-slate-400">
                      <tr>
                        <th className="w-[52%] px-2 py-1 font-medium">HEX</th>
                        <th className="w-[34%] px-2 py-1 font-medium">CLK</th>
                        <th className="w-[14%] px-1 py-1" aria-label="Akce" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1e293b]">
                      {sequence.map((step, index) => (
                        <tr key={index}>
                          <td className="p-1">
                            <input
                              type="text"
                              value={step.hex}
                              aria-label={`HEX, řádek ${index + 1}`}
                              onChange={(e) => {
                                const next = sequence.map((row, rowIndex) =>
                                  rowIndex === index
                                    ? { ...row, hex: e.target.value.toUpperCase() }
                                    : row
                                );
                                updateProp('sequence', next);
                              }}
                              className="w-full min-w-0 bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-emerald-400 font-mono focus-visible:outline focus-visible:outline-1 focus-visible:outline-sky-500"
                            />
                          </td>
                          <td className="p-1">
                            <SequenceCyclesInput
                              value={step.clk}
                              label={`CLK, řádek ${index + 1}`}
                              onCommit={(clk) => {
                                const next = sequence.map((row, rowIndex) =>
                                  rowIndex === index ? { ...row, clk } : row
                                );
                                updateProp('sequence', next);
                              }}
                            />
                          </td>
                          <td className="p-1 text-center">
                            <button
                              type="button"
                              aria-label={`Odebrat řádek ${index + 1}`}
                              title="Odebrat řádek"
                              onClick={() =>
                                updateProp(
                                  'sequence',
                                  sequence.filter((_, rowIndex) => rowIndex !== index)
                                )
                              }
                              className="rounded px-1 text-slate-500 hover:bg-[#1e293b] hover:text-rose-300 focus-visible:outline focus-visible:outline-1 focus-visible:outline-sky-500"
                            >
                              ×
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <button
                    type="button"
                    onClick={() => updateProp('sequence', [...sequence, { hex: '0', clk: 1 }])}
                    className="w-full border-t border-[#1e293b] px-2 py-1.5 text-left text-[11px] text-sky-300 hover:bg-[#111722] focus-visible:outline focus-visible:outline-1 focus-visible:outline-sky-500"
                  >
                    + Přidat řádek
                  </button>
                </div>
              </div>
              <label className="flex items-center justify-between gap-2 text-slate-300">
                <span>Krokovat sekvenci s hodinami</span>
                <input
                  type="checkbox"
                  checked={Boolean(selectedComponent.props.autoSequence)}
                  onChange={(e) => updateProp('autoSequence', e.target.checked)}
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-slate-300">
                <span>Opakovat sekvenci (loop)</span>
                <input
                  type="checkbox"
                  checked={selectedComponent.props.loop !== false}
                  onChange={(e) => updateProp('loop', e.target.checked)}
                />
              </label>
            </>
          );
        })()}

      {(selectedComponent.type === 'hex_display' ||
        selectedComponent.type === 'binary_counter') && (
        <label className="block space-y-1">
          <span className="text-slate-400">Šířka bitů</span>
          <input
            type="number"
            min={1}
            max={selectedComponent.type === 'binary_counter' ? 8 : MAX_HEX_WIDTH}
            value={Number(selectedComponent.props.width ?? 4)}
            onChange={(e) => updateProp('width', Number(e.target.value))}
            className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
          />
        </label>
      )}

      {selectedComponent.type === 'led' && (
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-slate-400">Aktivní úroveň</span>
            <select
              value={String(selectedComponent.props.activeLevel ?? '1')}
              onChange={(e) => updateProp('activeLevel', e.target.value)}
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
            >
              <option value="1">1 (Active High)</option>
              <option value="0">0 (Active Low)</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-slate-400">Barva</span>
            <select
              value={String(selectedComponent.props.color ?? 'green')}
              onChange={(e) => updateProp('color', e.target.value)}
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
            >
              <option value="green">Zelená</option>
              <option value="cyan">Modrá/Cyan</option>
              <option value="amber">Oranžová</option>
              <option value="red">Červená</option>
            </select>
          </label>
        </div>
      )}

      {selectedComponent.type === 'led_bar' &&
        (() => {
          const cfg = getLedBarConfig(selectedComponent.props);
          const storedLabels = Array.isArray(selectedComponent.props.labels)
            ? [...(selectedComponent.props.labels as string[])]
            : [...cfg.labels];
          const setCount = (nextRaw: number) => {
            const nextCount = clampWidth(nextRaw, 1, 16);
            const nextLabels = Array.from(
              { length: Math.max(nextCount, storedLabels.length) },
              (_, i) => storedLabels[i] ?? `L${i}`
            );
            onUpdateComponent(selectedComponent.id, {
              props: {
                ...selectedComponent.props,
                count: nextCount,
                labels: nextLabels,
              },
            });
          };
          const setLedLabel = (idx: number, value: string) => {
            const nextLabels = Array.from(
              { length: Math.max(cfg.count, storedLabels.length) },
              (_, i) => (i === idx ? value : storedLabels[i] ?? `L${i}`)
            );
            updateProp('labels', nextLabels);
          };
          return (
            <div className="space-y-2.5">
              <div className="space-y-1">
                <span className="text-slate-400">Počet LED (1–16)</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCount(cfg.count - 1)}
                    disabled={cfg.count <= 1}
                    className="px-2.5 py-1 rounded bg-[#1e293b] hover:bg-[#334155] disabled:opacity-40 text-slate-200 font-mono"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    value={cfg.count}
                    onChange={(e) => setCount(Number(e.target.value))}
                    className="flex-1 min-w-0 text-center bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setCount(cfg.count + 1)}
                    disabled={cfg.count >= 16}
                    className="px-2.5 py-1 rounded bg-[#1e293b] hover:bg-[#334155] disabled:opacity-40 text-slate-200 font-mono"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-slate-400">Aktivní úroveň</span>
                  <select
                    value={cfg.activeLevel}
                    onChange={(e) => updateProp('activeLevel', e.target.value)}
                    className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                  >
                    <option value="1">1 (Active High)</option>
                    <option value="0">0 (Active Low)</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-400">Barva</span>
                  <select
                    value={cfg.color}
                    onChange={(e) => updateProp('color', e.target.value)}
                    className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                  >
                    <option value="green">Zelená</option>
                    <option value="cyan">Modrá/Cyan</option>
                    <option value="amber">Oranžová</option>
                    <option value="red">Červená</option>
                  </select>
                </label>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Názvy jednotlivých LED</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateProp(
                        'labels',
                        Array.from({ length: cfg.count }, (_, i) => `L${i}`)
                      )
                    }
                    className="text-[10px] text-slate-500 hover:text-slate-300"
                  >
                    Výchozí L0..
                  </button>
                </div>
                <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
                  {Array.from({ length: cfg.count }, (_, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <span className="w-8 shrink-0 text-[10px] font-mono text-slate-500">
                        IN{i}
                      </span>
                      <input
                        type="text"
                        value={storedLabels[i] ?? `L${i}`}
                        onChange={(e) => setLedLabel(i, e.target.value)}
                        placeholder={`L${i}`}
                        className="flex-1 min-w-0 bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-0.5 text-slate-200 font-mono text-[11px]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}

      {selectedComponent.type === 'dip_switch' &&
        (() => {
          const cfg = getDipSwitchConfig(selectedComponent.props);
          return (
            <div className="space-y-2.5">
              <label className="block space-y-1">
                <span className="text-slate-400">Počet přepínačů</span>
                <select
                  value={cfg.width}
                  onChange={(e) => {
                    const nextW = clampWidth(Number(e.target.value), 1, 8);
                    const nextVals = Array.from({ length: nextW }, (_, i) => cfg.values[i] ?? '0');
                    const nextLbls = Array.from({ length: nextW }, (_, i) => cfg.labels[i] ?? `SW${i}`);
                    onUpdateComponent(selectedComponent.id, {
                      props: {
                        ...selectedComponent.props,
                        width: nextW,
                        values: nextVals,
                        labels: nextLbls,
                      },
                    });
                  }}
                  className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                >
                  <option value={4}>4-bitový DIP</option>
                  <option value={8}>8-bitový DIP</option>
                </select>
              </label>
              <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
                <span className="text-slate-400 block">Jednotlivé bity</span>
                {cfg.labels.map((lbl, i) => {
                  const v = cfg.values[i];
                  return (
                    <div key={i} className="flex items-center gap-1.5">
                      <span className="w-7 text-[10px] font-mono text-slate-500">D{i}</span>
                      <input
                        type="text"
                        value={lbl}
                        onChange={(e) => {
                          const nextLbls = [...cfg.labels];
                          nextLbls[i] = e.target.value;
                          updateProp('labels', nextLbls);
                        }}
                        className="flex-1 min-w-0 bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-0.5 text-slate-200 font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const nextBit: '0' | '1' = v === '1' ? '0' : '1';
                          if (onToggleDipBit) {
                            onToggleDipBit(selectedComponent.id, i, nextBit);
                          } else {
                            const nextVals = [...cfg.values];
                            nextVals[i] = nextBit;
                            updateProp('values', nextVals);
                          }
                        }}
                        className={`w-8 py-0.5 rounded font-mono text-[11px] font-bold border ${
                          v === '1'
                            ? 'bg-emerald-600/25 border-emerald-500/50 text-emerald-300'
                            : 'bg-[#0b0e14] border-[#1e293b] text-slate-400'
                        }`}
                      >
                        {v}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

      {selectedComponent.type === 'seven_segment' &&
        (() => {
          const cfg = getSevenSegmentConfig(selectedComponent.props);
          return (
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-slate-400">Typ zapojení</span>
                <select
                  value={cfg.polarity}
                  onChange={(e) => updateProp('polarity', e.target.value)}
                  className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                >
                  <option value="cathode">Společná katoda (1=ON)</option>
                  <option value="anode">Společná anoda (0=ON)</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-slate-400">Barva segmentů</span>
                <select
                  value={cfg.color}
                  onChange={(e) => updateProp('color', e.target.value)}
                  className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                >
                  <option value="red">Červená</option>
                  <option value="green">Zelená</option>
                  <option value="amber">Oranžová</option>
                  <option value="cyan">Modrá/Cyan</option>
                </select>
              </label>
            </div>
          );
        })()}
    </div>
  );
}
