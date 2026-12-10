import React, { useMemo, useRef, useState } from 'react';
import { getDeviceProfile } from '../core/devices/profiles';
import { decompileJedecToCupl } from '../core/jedec/jedec';
import type { CompiledGalModel, DeviceId, JedecData } from '../core/types';
import { Download, Upload, Play, FileCode2, Copy, Check } from 'lucide-react';

interface FuseMapViewProps {
  deviceId: DeviceId;
  speedGrade?: string;
  jedec: JedecData | null;
  compiledModel?: CompiledGalModel | null;
  simulationSourceMode: 'cupl' | 'jedec';
  onImportJedecText: (rawText: string) => void;
  onSwitchSimulationSource: (mode: 'cupl' | 'jedec') => void;
  onOpenDecompiledInEditor?: (cuplCode: string) => void;
}

export function FuseMapView({
  deviceId,
  speedGrade,
  jedec,
  compiledModel,
  simulationSourceMode,
  onImportJedecText,
  onSwitchSimulationSource,
  onOpenDecompiledInEditor,
}: FuseMapViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedDecomp, setCopiedDecomp] = useState(false);
  const [selectedLab, setSelectedLab] = useState(0);
  const profile = getDeviceProfile(deviceId, speedGrade);
  const labNames = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

  const decompiledCupl = useMemo(() => {
    if (!jedec) return '';
    return decompileJedecToCupl(jedec, compiledModel ?? undefined);
  }, [jedec, compiledModel]);

  const matrixStats = useMemo(() => {
    if (!jedec) return { intact: 0, blown: 0 };
    let intact = 0;
    for (let i = 0; i < jedec.fuses.length; i++) {
      if (jedec.fuses[i] === 0) intact++;
    }
    return { intact, blown: jedec.fuses.length - intact };
  }, [jedec]);

  const rowsPerPage = profile.isCpld ? 80 : profile.matrixRows;
  const activeLab = profile.isCpld ? Math.min(selectedLab, (profile.labCount ?? 4) - 1) : 0;
  const rowStart = profile.isCpld ? activeLab * rowsPerPage : 0;
  const rowEnd = Math.min(profile.matrixRows, rowStart + rowsPerPage);
  const visibleRowCount = Math.max(0, rowEnd - rowStart);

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
                {profile.isCpld
                  ? 'Orientační strukturní JEDEC (binární UIM mapa výrobce není veřejná)'
                  : profile.verificationStatus === 'datasheet-reference'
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

        {(profile.isCpld || jedec?.isOrientational) && (
          <div className="p-3.5 border border-amber-500/40 bg-amber-500/10 rounded-md text-xs space-y-1">
            <div className="font-semibold text-amber-300">
              Orientační / strukturní JEDEC pro CPLD ({profile.id})
            </div>
            <p className="text-slate-300 leading-relaxed">
              Atmel / Microchip nezveřejnil přesnou binární fuse mapu interní matice UIM pro obvody ATF1504AS/ATF1508AS.
              Tento JEDEC reprezentuje logické obsazení LAB/MC a nese metadata syntetizovaných rovnic pro dokumentaci a zpětné načtení v GAL Studio — není určen pro přímé vypálení v hardware programátoru (k tomu použijte ATMEL/Microchip ProChip / POF2JED).
            </p>
          </div>
        )}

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
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
                  <span className="font-semibold text-slate-200">
                    Grafická mapa matice ({profile.matrixRows} × {profile.matrixCols})
                  </span>
                  {profile.isCpld ? (
                    <div className="flex items-center gap-1">
                      {Array.from({ length: profile.labCount ?? 4 }, (_, lIdx) => (
                        <button
                          key={lIdx}
                          type="button"
                          onClick={() => setSelectedLab(lIdx)}
                          className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                            activeLab === lIdx
                              ? 'border-sky-500/60 bg-sky-500/20 text-sky-300'
                              : 'border-[#1e293b] bg-[#090d14] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          LAB {labNames[lIdx]}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="font-mono text-slate-400">
                      Zelená = 0 (spojeno) · Tmavá = 1 (přepáleno)
                    </span>
                  )}
                </div>
                <div className="max-h-96 overflow-auto border border-[#1e293b] bg-[#090d14] p-2">
                  <div className="space-y-[2px]">
                    {Array.from({ length: visibleRowCount }, (_, offset) => {
                      const row = rowStart + offset;
                      const base = row * profile.matrixCols;
                      return (
                        <div key={row} className="flex items-center gap-1">
                          <span className="w-8 text-[9px] font-mono text-slate-500 text-right shrink-0">
                            {row}
                          </span>
                          <div className="flex gap-[1px]">
                            {Array.from({ length: profile.matrixCols }, (__, col) => {
                              const bit = jedec.fuses[base + col];
                              return (
                                <span
                                  key={col}
                                  title={`Řádek ${row}, Sloupec ${col} (pojistka ${base + col}): ${bit}`}
                                  className={`w-1.5 h-1.5 inline-block ${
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

            {/* JEDEC Decompilation Preview */}
            <div className="border border-[#1e293b] rounded-md bg-[#111622] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-slate-200">
                    Dekompilační náhled (CUPL rovnice z mapy pojistek)
                  </span>
                  <span className="text-slate-400 ml-2">
                    Zpětný překlad aktivních řádků AND/OR matice a polarity OLMC
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(decompiledCupl);
                      setCopiedDecomp(true);
                      setTimeout(() => setCopiedDecomp(false), 1800);
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#1e293b] bg-[#090d14] hover:bg-[#1e293b] text-slate-300 whitespace-nowrap"
                  >
                    {copiedDecomp ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedDecomp ? 'Zkopírováno' : 'Kopírovat CUPL'}</span>
                  </button>
                  {onOpenDecompiledInEditor && (
                    <button
                      type="button"
                      onClick={() => onOpenDecompiledInEditor(decompiledCupl)}
                      className="flex items-center gap-1.5 px-3 py-1 rounded border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 font-medium whitespace-nowrap"
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      <span>Vložit dekompilovaný kód do editoru</span>
                    </button>
                  )}
                </div>
              </div>
              <pre className="max-h-72 overflow-auto p-3 bg-[#090d14] border border-[#1e293b] rounded font-mono text-[11px] text-emerald-300/95 leading-relaxed">
                {decompiledCupl}
              </pre>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
