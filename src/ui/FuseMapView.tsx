import React, { useMemo, useRef } from 'react';
import { getDeviceProfile } from '../core/devices/profiles';
import type { DeviceId, JedecData } from '../core/types';
import { Download, Upload, Play } from 'lucide-react';

interface FuseMapViewProps {
  deviceId: DeviceId;
  jedec: JedecData | null;
  simulationSourceMode: 'cupl' | 'jedec';
  onImportJedecText: (rawText: string) => void;
  onSwitchSimulationSource: (mode: 'cupl' | 'jedec') => void;
}

export function FuseMapView({
  deviceId,
  jedec,
  simulationSourceMode,
  onImportJedecText,
  onSwitchSimulationSource,
}: FuseMapViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const profile = getDeviceProfile(deviceId);

  const matrixStats = useMemo(() => {
    if (!jedec) return { intact: 0, blown: 0 };
    let intact = 0;
    for (let i = 0; i < jedec.fuses.length; i++) {
      if (jedec.fuses[i] === 0) intact++;
    }
    return { intact, blown: jedec.fuses.length - intact };
  }, [jedec]);

  const handleExportJedec = () => {
    if (!jedec) return;
    const blob = new Blob([jedec.rawText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${deviceId.toLowerCase()}_output.jed`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJedecText(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="h-full overflow-y-auto p-6 bg-[#0b0e14] text-slate-200">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1e293b] pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Fuse Map & JEDEC · {profile.displayName}
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {profile.matrixRows} řádků × {profile.matrixCols} sloupců · Celkem {profile.totalFuses} pojistek · Status:{' '}
              <span className="text-amber-400">
                {profile.verificationStatus === 'datasheet-reference'
                  ? 'Datasheet reference (experimentální pro fyzické programování do V1.1)'
                  : 'Experimentální'}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <input
              ref={fileInputRef}
              type="file"
              accept=".jed,.txt"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#1e293b] bg-[#111622] hover:bg-[#1e293b] text-slate-200 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Importovat .JED</span>
            </button>
            <button
              type="button"
              disabled={!jedec}
              onClick={handleExportJedec}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-emerald-600/40 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 text-emerald-300 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportovat .JED</span>
            </button>
            <button
              type="button"
              disabled={!jedec}
              onClick={() =>
                onSwitchSimulationSource(
                  simulationSourceMode === 'jedec' ? 'cupl' : 'jedec'
                )
              }
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded border whitespace-nowrap ${
                simulationSourceMode === 'jedec'
                  ? 'border-sky-500/50 bg-sky-500/20 text-sky-300'
                  : 'border-[#1e293b] bg-[#111622] hover:bg-[#1e293b] text-slate-300'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              <span>
                {simulationSourceMode === 'jedec'
                  ? 'Režim: Importovaný JEDEC'
                  : 'Simulovat z JEDEC'}
              </span>
            </button>
          </div>
        </div>

        {!jedec ? (
          <div className="p-8 border border-[#1e293b] rounded-md text-center text-sm text-slate-400">
            Žádný JEDEC soubor není načten ani zkompilován. Zkompilujte CUPL nebo importujte .JED soubor.
          </div>
        ) : (
          <>
            {/* Summary strip */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs font-mono">
              <div className="p-3 bg-[#111622] border border-[#1e293b] rounded">
                <div className="text-slate-400">Počet pojistek (QF)</div>
                <div className="text-base font-semibold text-slate-100 mt-0.5">{jedec.totalFuses}</div>
              </div>
              <div className="p-3 bg-[#111622] border border-[#1e293b] rounded">
                <div className="text-slate-400">Spojené (0)</div>
                <div className="text-base font-semibold text-emerald-400 mt-0.5">{matrixStats.intact}</div>
              </div>
              <div className="p-3 bg-[#111622] border border-[#1e293b] rounded">
                <div className="text-slate-400">Přepálené (1)</div>
                <div className="text-base font-semibold text-slate-300 mt-0.5">{matrixStats.blown}</div>
              </div>
              <div className="p-3 bg-[#111622] border border-[#1e293b] rounded">
                <div className="text-slate-400">Fuse Checksum (C)</div>
                <div className="text-base font-semibold text-sky-400 mt-0.5">
                  {jedec.fuseChecksum.toString(16).toUpperCase().padStart(4, '0')}
                </div>
              </div>
              <div className="p-3 bg-[#111622] border border-[#1e293b] rounded">
                <div className="text-slate-400">Výchozí stav (F)</div>
                <div className="text-base font-semibold text-slate-200 mt-0.5">F{jedec.defaultFuseState}</div>
              </div>
            </div>

            {/* Graphical Fuse Matrix + Raw JEDEC ASCII */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="border border-[#1e293b] rounded-md bg-[#111622] p-3">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-semibold text-slate-200">
                    Grafická mapa AND matice ({profile.matrixRows} × {profile.matrixCols})
                  </span>
                  <span className="font-mono text-slate-400">
                    Zelená = 0 (spojeno) · Tmavá = 1 (přepáleno)
                  </span>
                </div>
                <div className="max-h-96 overflow-auto border border-[#1e293b] bg-[#090d14] p-2">
                  <div className="space-y-[2px]">
                    {Array.from({ length: profile.matrixRows }, (_, row) => {
                      const base = row * profile.matrixCols;
                      return (
                        <div key={row} className="flex items-center gap-1">
                          <span className="w-7 text-[9px] font-mono text-slate-500 text-right shrink-0">
                            {row}
                          </span>
                          <div className="flex gap-[1px]">
                            {Array.from({ length: profile.matrixCols }, (__, col) => {
                              const bit = jedec.fuses[base + col];
                              return (
                                <span
                                  key={col}
                                  title={`Řádek ${row}, Sloupec ${col} (pojistka ${base + col}): ${bit}`}
                                  className={`w-2 h-2 inline-block ${
                                    bit === 0 ? 'bg-emerald-500' : 'bg-[#1a2234]'
                                  }`}
                                />
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="border border-[#1e293b] rounded-md bg-[#111622] p-3 flex flex-col">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-semibold text-slate-200">JEDEC ASCII výstup</span>
                  <span className="font-mono text-slate-400">
                    {jedec.notes[0] ?? ''}
                  </span>
                </div>
                <pre className="flex-1 max-h-96 overflow-auto p-3 bg-[#090d14] border border-[#1e293b] rounded font-mono text-[11px] text-slate-300 leading-relaxed">
                  {jedec.rawText.replace(/\x02/g, '<STX>').replace(/\x03/g, '<ETX>')}
                </pre>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
