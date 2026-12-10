import { compileCuplProject } from '../core/cupl/compiler';
import { getIc74xxProfile, IC_74XX_PROFILES } from '../core/devices/ic74xx';
import { getDeviceProfile } from '../core/devices/profiles';
import {
  clampWidth,
  getDipSwitchConfig,
  getHexCoarseStep,
  getLedBarConfig,
  getSevenSegmentConfig,
  stepHexValue,
} from '../core/sim/components';
import { parseJedecText, buildCompiledModelFromJedec, decompileJedecToCupl } from '../core/jedec/jedec';
import type {
  BusDefinition,
  CompilationOutput,
  DeviceId,
  Ic74xxId,
  VirtualComponent,
  Wire,
} from '../core/types';

interface PropertyInspectorProps {
  deviceId: DeviceId;
  speedGrade?: string;
  compilation: CompilationOutput | null;
  selectedComponent: VirtualComponent | null;
  selectedWire: Wire | null;
  buses: BusDefinition[];
  onUpdateComponent: (id: string, patch: Partial<VirtualComponent>) => void;
  onUpdateWire: (id: string, patch: Partial<Wire>) => void;
  onAssignWireToBus: (wireName: string, busName: string, bitIndex: number) => void;
  onSwitchProjectDevice?: (target: DeviceId) => void;
  onChangeHexValue?: (compId: string, hexStr: string) => void;
  onToggleDipBit?: (compId: string, bitIndex: number, val: '0' | '1') => void;
}

export function PropertyInspector({
  deviceId,
  speedGrade,
  compilation,
  selectedComponent,
  selectedWire,
  buses,
  onUpdateComponent,
  onUpdateWire,
  onAssignWireToBus,
  onSwitchProjectDevice,
  onChangeHexValue,
  onToggleDipBit,
}: PropertyInspectorProps) {
  const profile = getDeviceProfile(deviceId, speedGrade);

  const updateProp = (key: string, value: unknown) => {
    if (!selectedComponent) return;
    onUpdateComponent(selectedComponent.id, {
      props: { ...selectedComponent.props, [key]: value },
    });
  };

  return (
    <div className="h-full flex flex-col bg-[#0d111a] border-l border-[#1e293b] text-xs overflow-y-auto">
      <div className="px-3 py-2 border-b border-[#1e293b] bg-[#111622] font-semibold text-slate-200">
        Inspektor vlastností a čipu
      </div>

      {/* Selected Component Inspector */}
      {selectedComponent ? (
        <div className="p-3 space-y-3 border-b border-[#1e293b]">
          <div className="text-[11px] font-mono text-sky-400">
            Součástka · {selectedComponent.type}
          </div>

          <label className="block space-y-1">
            <span className="text-slate-400">Název / popisek</span>
            <input
              type="text"
              value={selectedComponent.label}
              onChange={(e) =>
                onUpdateComponent(selectedComponent.id, { label: e.target.value })
              }
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
            />
          </label>

          {selectedComponent.type === 'ic_74xx' && (() => {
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

          {selectedComponent.type === 'gal_chip' && (() => {
            const customCupl =
              typeof selectedComponent.props.cuplSource === 'string'
                ? selectedComponent.props.cuplSource
                : null;
            const chipDev =
              customCupl !== null &&
              (selectedComponent.props.deviceId === 'GAL16V8D' ||
                selectedComponent.props.deviceId === 'GAL20V8D' ||
                selectedComponent.props.deviceId === 'GAL22V10D' ||
                selectedComponent.props.deviceId === 'ATF1504AS' ||
                selectedComponent.props.deviceId === 'ATF1508AS')
                ? (selectedComponent.props.deviceId as DeviceId)
                : deviceId;
            const chipProf = getDeviceProfile(chipDev);
            const supportedGrades = chipProf.supportedSpeedGrades ?? ['-5', '-7', '-10', '-15', '-25'];
            const currentChipGrade = String(
              selectedComponent.props.speedGrade ??
                speedGrade ??
                (chipProf.isCpld ? '-10' : '-15')
            );
            return (
              <div className="space-y-2 pt-1 border-t border-[#141d2e]">
                <label className="block space-y-1">
                  <span className="text-slate-400">
                    {customCupl !== null ? 'Typ tohoto PLD/CPLD čipu' : 'Obvod GAL / CPLD projektu'}
                  </span>
                  <select
                    value={chipDev}
                    onChange={(e) => {
                      const nextDev = e.target.value as DeviceId;
                      if (customCupl === null && onSwitchProjectDevice) {
                        onSwitchProjectDevice(nextDev);
                        return;
                      }
                      const recompiled = customCupl
                        ? compileCuplProject(customCupl, nextDev)
                        : null;
                      onUpdateComponent(selectedComponent.id, {
                        props: {
                          ...selectedComponent.props,
                          deviceId: nextDev,
                          compiledModel: recompiled?.compiledModel ?? undefined,
                        },
                      });
                    }}
                    className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                  >
                    <option value="GAL16V8D">GAL16V8D (DIP20)</option>
                    <option value="GAL20V8D">GAL20V8D (DIP24)</option>
                    <option value="GAL22V10D">GAL22V10D (DIP24)</option>
                    <option value="ATF1504AS">ATF1504AS (PLCC44 · 64 MC)</option>
                    <option value="ATF1508AS">ATF1508AS (PLCC84 · 128 MC)</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-slate-400">Rychlostní stupeň (Speed Grade)</span>
                  <select
                    value={
                      supportedGrades.includes(currentChipGrade as never)
                        ? currentChipGrade
                        : supportedGrades[0]
                    }
                    onChange={(e) => {
                      const grade = e.target.value;
                      onUpdateComponent(selectedComponent.id, {
                        props: {
                          ...selectedComponent.props,
                          speedGrade: grade,
                        },
                      });
                    }}
                    className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                  >
                    {supportedGrades.includes('-5') && (
                      <option value="-5">-5 (5ns - Ultrafast)</option>
                    )}
                    {supportedGrades.includes('-7') && (
                      <option value="-7">-7 (7.5ns - Fast)</option>
                    )}
                    {supportedGrades.includes('-10') && (
                      <option value="-10">-10 (10ns - Medium)</option>
                    )}
                    {supportedGrades.includes('-15') && (
                      <option value="-15">-15 (15ns - Standard)</option>
                    )}
                    {supportedGrades.includes('-25') && (
                      <option value="-25">-25 (25ns - Slow)</option>
                    )}
                  </select>
                </label>

                {customCupl !== null ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Vlastní CUPL tohoto čipu</span>
                      <button
                        type="button"
                        onClick={() => {
                          const res = compileCuplProject(customCupl, chipDev);
                          onUpdateComponent(selectedComponent.id, {
                            props: {
                              ...selectedComponent.props,
                              compiledModel: res.compiledModel ?? undefined,
                            },
                          });
                        }}
                        className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px]"
                      >
                        Kompilovat
                      </button>
                    </div>
                    <textarea
                      rows={6}
                      value={customCupl}
                      onChange={(e) => updateProp('cuplSource', e.target.value)}
                      className="w-full bg-[#0b0e14] border border-[#1e293b] rounded p-1.5 font-mono text-[10px] text-slate-200"
                    />
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 leading-snug">
                    Používá hlavní projektový CUPL. Pro nezávislý kód zkopírujte nebo syntetizujte nový GAL blok.
                    <button
                      type="button"
                      onClick={() => {
                        const shortDev =
                          chipDev === 'GAL16V8D'
                            ? 'g16v8'
                            : chipDev === 'GAL20V8D'
                              ? 'g20v8'
                              : chipDev === 'GAL22V10D'
                                ? 'g22v10'
                                : chipDev === 'ATF1504AS'
                                  ? 'f1504as'
                                  : 'f1508as';
                        const inPin = chipDev === 'ATF1504AS' || chipDev === 'ATF1508AS' ? '4' : '2';
                        const outPin =
                          chipDev === 'GAL16V8D'
                            ? '19'
                            : chipDev === 'GAL20V8D'
                              ? '22'
                              : chipDev === 'GAL22V10D'
                                ? '23'
                                : chipDev === 'ATF1504AS'
                                  ? '41'
                                  : '80';
                        const starter = `Name ${selectedComponent.label};\nDevice ${shortDev};\nPIN ${inPin} = A;\nPIN ${outPin} = Y;\nY = !A;\n`;
                        const res = compileCuplProject(starter, chipDev);
                        onUpdateComponent(selectedComponent.id, {
                          props: {
                            ...selectedComponent.props,
                            deviceId: chipDev,
                            cuplSource: starter,
                            compiledModel: res.compiledModel ?? undefined,
                          },
                        });
                      }}
                      className="mt-1.5 block w-full py-1 rounded bg-[#1e293b] hover:bg-[#334155] text-slate-200 text-center"
                    >
                      Přiřadit vlastní CUPL pro tento čip
                    </button>
                  </div>
                )}

                <div className="pt-2 border-t border-[#141d2e] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">JEDEC soubor čipu</span>
                    <label className="cursor-pointer px-2 py-0.5 rounded bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-600/50 text-emerald-300 text-[11px] flex items-center gap-1 font-medium">
                      <span>Nahrát .JED</span>
                      <input
                        type="file"
                        accept=".jed,.txt"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            if (typeof reader.result === 'string') {
                              const parsed = parseJedecText(reader.result, chipDev);
                              if (!parsed.jedec) {
                                alert('Import JEDEC pro čip selhal: ' + (parsed.diagnostics[0]?.message ?? 'Neplatný soubor'));
                                return;
                              }
                              const model = buildCompiledModelFromJedec(parsed.jedec);
                              onUpdateComponent(selectedComponent.id, {
                                props: {
                                  ...selectedComponent.props,
                                  deviceId: parsed.jedec.deviceId,
                                  compiledModel: model,
                                  customJedecText: reader.result,
                                  cuplSource: undefined,
                                },
                              });
                            }
                          };
                          reader.readAsText(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  {selectedComponent.props.customJedecText ? (() => {
                    const jedStr = String(selectedComponent.props.customJedecText);
                    const parsedJed = parseJedecText(jedStr);
                    const decompPreview = parsedJed.jedec
                      ? decompileJedecToCupl(
                          parsedJed.jedec,
                          selectedComponent.props.compiledModel as never,
                          selectedComponent.label
                        )
                      : '';
                    return (
                      <div className="space-y-1.5">
                        <div className="text-[10px] text-emerald-400 bg-emerald-950/30 border border-emerald-900/50 rounded p-1.5 flex items-center justify-between">
                          <span>Nahraný JEDEC aktivní ({String(selectedComponent.props.deviceId)})</span>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateComponent(selectedComponent.id, {
                                props: {
                                  ...selectedComponent.props,
                                  customJedecText: undefined,
                                  compiledModel: undefined,
                                },
                              });
                            }}
                            className="text-slate-400 hover:text-slate-200 underline"
                          >
                            Odstranit
                          </button>
                        </div>
                        {decompPreview && (
                          <details className="bg-[#0b0e14] border border-[#1e293b] rounded p-1.5">
                            <summary className="cursor-pointer text-[10px] text-sky-300 font-medium">
                              Dekompilované rovnice
                            </summary>
                            <pre className="mt-1.5 max-h-40 overflow-auto font-mono text-[10px] text-emerald-300/90 leading-snug">
                              {decompPreview}
                            </pre>
                          </details>
                        )}
                      </div>
                    );
                  })() : (
                    <div className="text-[10px] text-slate-500">
                      Umožňuje nahrát vlastní JEDEC soubor přímo do tohoto obvodu.
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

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

          {selectedComponent.type === 'hex_generator' && (() => {
            const width = clampWidth(Number(selectedComponent.props.width ?? 4), 1, 16);
            const coarse = getHexCoarseStep(width);
            const curHex = String(selectedComponent.props.valueHex ?? '0');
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
                    <span className="text-slate-400">Šířka (1–16 bitů)</span>
                    <input
                      type="number"
                      min={1}
                      max={16}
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
              <label className="block space-y-1">
                <span className="text-slate-400">Sekvence (čárkou oddělené HEX)</span>
                <input
                  type="text"
                  value={
                    Array.isArray(selectedComponent.props.sequence)
                      ? (selectedComponent.props.sequence as string[]).join(', ')
                      : ''
                  }
                  onChange={(e) =>
                    updateProp(
                      'sequence',
                      e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                    )
                  }
                  placeholder="0000, 4000, 8000, FFFF"
                  className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-slate-300">
                <span>Krokovat sekvenci s hodinami</span>
                <input
                  type="checkbox"
                  checked={Boolean(selectedComponent.props.autoSequence)}
                  onChange={(e) => updateProp('autoSequence', e.target.checked)}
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
                max={selectedComponent.type === 'binary_counter' ? 8 : 16}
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

          {selectedComponent.type === 'led_bar' && (() => {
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
          {selectedComponent.type === 'dip_switch' && (() => {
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
                        props: { ...selectedComponent.props, width: nextW, values: nextVals, labels: nextLbls },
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

          {selectedComponent.type === 'seven_segment' && (() => {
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
      ) : selectedWire ? (
        <div className="p-3 space-y-3 border-b border-[#1e293b]">
          <div className="text-[11px] font-mono text-emerald-400">Vodič</div>
          <label className="block space-y-1">
            <span className="text-slate-400">Název signálu / sítě</span>
            <input
              type="text"
              value={selectedWire.name}
              onChange={(e) => onUpdateWire(selectedWire.id, { name: e.target.value })}
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
            />
          </label>
          <div className="text-[11px] text-slate-400 font-mono">
            {selectedWire.from.componentId}:{selectedWire.from.pinId} →{' '}
            {selectedWire.to.componentId}:{selectedWire.to.pinId}
          </div>
          {buses.length > 0 && (
            <div className="space-y-1">
              <span className="text-slate-400">Přiřadit do sběrnice</span>
              <div className="flex gap-1.5">
                <select
                  id="wire-bus-select"
                  defaultValue={buses[0].name}
                  className="flex-1 bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                >
                  {buses.map((b) => (
                    <option key={b.id} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <input
                  id="wire-bus-bit"
                  type="number"
                  min={0}
                  max={15}
                  defaultValue={0}
                  className="w-12 bg-[#0b0e14] border border-[#1e293b] rounded px-1.5 py-1 text-slate-200 font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    const bEl = document.getElementById('wire-bus-select') as HTMLSelectElement | null;
                    const bitEl = document.getElementById('wire-bus-bit') as HTMLInputElement | null;
                    if (bEl && bitEl) {
                      onAssignWireToBus(selectedWire.name, bEl.value, Number(bitEl.value));
                    }
                  }}
                  className="px-2 py-1 rounded bg-[#1e293b] hover:bg-[#334155] text-slate-200"
                >
                  OK
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="p-3 text-slate-500 border-b border-[#1e293b]">
          Klikněte na součástku nebo vodič ve schématu pro úpravu vlastností.
        </div>
      )}

      {/* Chip Profile Summary */}
      <div className="p-3 space-y-2.5">
        <div className="font-semibold text-slate-300">Profil obvodu</div>
        <div className="space-y-1 font-mono text-[11px] text-slate-400">
          <div className="flex justify-between">
            <span>Typ:</span>
            <span className="text-slate-200">{profile.displayName}</span>
          </div>
          <div className="flex justify-between">
            <span>Pouzdro:</span>
            <span className="text-slate-200">{profile.packageType}</span>
          </div>
          <div className="flex justify-between">
            <span>Pojistky:</span>
            <span className="text-slate-200">{profile.totalFuses}</span>
          </div>
          <div className="flex justify-between">
            <span>tPD / tCO:</span>
            <span className="text-slate-200">
              {profile.timing.tPD_ps / 1000} / {profile.timing.tCO_ps / 1000} ns
            </span>
          </div>
          <div className="flex justify-between">
            <span>tSU / tW:</span>
            <span className="text-slate-200">
              {profile.timing.tSU_ps / 1000} / {profile.timing.tW_ps / 1000} ns
            </span>
          </div>
          <div className="flex justify-between">
            <span>Režim:</span>
            <span className="text-sky-400">
              {profile.isCpld
                ? `CPLD (${profile.labCount} LAB × ${profile.macrocellsPerLab} MC)`
                : compilation?.fitResult?.globalMode?.toUpperCase() ??
                  (deviceId === 'GAL22V10D' ? 'GAL22V10' : '—')}
            </span>
          </div>
          {compilation?.fitResult && (
            <>
              <div className="flex justify-between">
                <span>Makrobuňky:</span>
                <span className="text-emerald-400">
                  {compilation.fitResult.utilization.usedOlmcs}/
                  {compilation.fitResult.utilization.totalOlmcs}
                </span>
              </div>
              {compilation.fitResult.utilization.usedNodes !== undefined &&
                compilation.fitResult.utilization.usedNodes > 0 && (
                  <div className="flex justify-between">
                    <span>Interní NODE:</span>
                    <span className="text-sky-300">
                      {compilation.fitResult.utilization.usedNodes}
                    </span>
                  </div>
                )}
              <div className="flex justify-between">
                <span>Produktové členy:</span>
                <span className="text-emerald-400">
                  {compilation.fitResult.utilization.usedProductTerms}/
                  {compilation.fitResult.utilization.totalProductTerms}
                </span>
              </div>
            </>
          )}
        </div>
        <div className="pt-2 border-t border-[#141d2e] text-[11px] text-amber-400/90 leading-snug">
          {profile.isCpld
            ? 'Architektura LAB/MC a pinout PLCC odpovídají datasheetu; simulace běží ze syntetizovaných rovnic, JEDEC je orientační.'
            : 'Profil ověřen vůči datasheetu; fyzické ověření mapy pojistek proběhne v V1.1.'}
        </div>
      </div>
    </div>
  );
}
