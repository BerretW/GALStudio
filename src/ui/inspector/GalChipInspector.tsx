import { compileCuplProject } from '../../core/cupl/compiler';
import { getDeviceProfile } from '../../core/devices/profiles';
import {
  buildCompiledModelFromJedec,
  decompileJedecToCupl,
  parseJedecText,
} from '../../core/jedec/jedec';
import type { DeviceId, VirtualComponent } from '../../core/types';

interface GalChipInspectorProps {
  selectedComponent: VirtualComponent;
  deviceId: DeviceId;
  speedGrade?: string;
  onUpdateComponent: (id: string, patch: Partial<VirtualComponent>) => void;
  onSwitchProjectDevice?: (target: DeviceId) => void;
  updateProp: (key: string, value: unknown) => void;
}

export function GalChipInspector({
  selectedComponent,
  deviceId,
  speedGrade,
  onUpdateComponent,
  onSwitchProjectDevice,
  updateProp,
}: GalChipInspectorProps) {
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
    selectedComponent.props.speedGrade ?? speedGrade ?? (chipProf.isCpld ? '-10' : '-15')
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
            const recompiled = customCupl ? compileCuplProject(customCupl, nextDev) : null;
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
          {supportedGrades.includes('-5') && <option value="-5">-5 (5ns - Ultrafast)</option>}
          {supportedGrades.includes('-7') && <option value="-7">-7 (7.5ns - Fast)</option>}
          {supportedGrades.includes('-10') && <option value="-10">-10 (10ns - Medium)</option>}
          {supportedGrades.includes('-15') && <option value="-15">-15 (15ns - Standard)</option>}
          {supportedGrades.includes('-25') && <option value="-25">-25 (25ns - Slow)</option>}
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
                      alert(
                        'Import JEDEC pro čip selhal: ' +
                          (parsed.diagnostics[0]?.message ?? 'Neplatný soubor')
                      );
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
        {selectedComponent.props.customJedecText ? (
          (() => {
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
                  <span>
                    Nahraný JEDEC aktivní ({String(selectedComponent.props.deviceId)})
                  </span>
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
          })()
        ) : (
          <div className="text-[10px] text-slate-500">
            Umožňuje nahrát vlastní JEDEC soubor přímo do tohoto obvodu.
          </div>
        )}
      </div>
    </div>
  );
}
