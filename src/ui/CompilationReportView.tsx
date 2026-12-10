import { useMemo, useState } from 'react';
import { Check, Copy, Table2 } from 'lucide-react';
import { getDeviceProfile } from '../core/devices/profiles';
import { formatSopTerms } from '../core/ir/optimizer';
import { formatTruthTableAsCupl, generateTruthTable } from '../core/ir/truthTable';
import type { CompilationOutput, CompiledGalModel, DeviceId } from '../core/types';

interface CompilationReportViewProps {
  deviceId: DeviceId;
  speedGrade?: string;
  compilation: CompilationOutput | null;
  compiledModel?: CompiledGalModel | null;
}

export function CompilationReportView({
  deviceId,
  speedGrade,
  compilation,
  compiledModel,
}: CompilationReportViewProps) {
  const profile = getDeviceProfile(deviceId, speedGrade);
  const [filterText, setFilterText] = useState('');
  const [copiedTable, setCopiedTable] = useState(false);

  const effectiveModel = compiledModel ?? compilation?.compiledModel ?? null;

  const truthTable = useMemo(() => {
    if (!effectiveModel) return null;
    return generateTruthTable(effectiveModel, 8);
  }, [effectiveModel]);

  const filteredRows = useMemo(() => {
    if (!truthTable) return [];
    const q = filterText.trim().toUpperCase();
    if (!q) return truthTable.rows;
    return truthTable.rows.filter((r) => {
      const inStr = r.inputs.join('');
      const outStr = r.outputs.join('');
      return inStr.includes(q) || outStr.includes(q);
    });
  }, [truthTable, filterText]);

  return (
    <div className="h-full overflow-y-auto p-6 bg-[#0b0e14] text-slate-200">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="border-b border-[#1e293b] pb-4">
          <h2 className="text-lg font-semibold text-slate-100">
            Zpráva o kompilaci &amp; Pravdivostní tabulka
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Cílový obvod: {profile.displayName} ({profile.packageType}) ·{' '}
            {compilation
              ? compilation.success
                ? 'Kompilace úspěšná'
                : 'Kompilace selhala'
              : effectiveModel?.origin === 'imported-jedec'
                ? 'Aktivní importovaný JEDEC'
                : 'Zatím nekompilováno'}
          </p>
        </div>

        {/* Device Verification Notice */}
        <div className="p-4 border border-amber-500/30 bg-amber-500/10 rounded-md text-xs space-y-1">
          <div className="font-semibold text-amber-300">
            Stav ověření mapy pojistek: {profile.verificationStatus}
            {profile.isCpld ? ' · Orientační JEDEC / CPLD rovnicová simulace' : ''}
          </div>
          <p className="text-slate-300 leading-relaxed">{profile.verificationNote}</p>
        </div>

        {/* Minimized Equations */}
        {compilation?.optimizedIr && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-200">
              Minimalizované logické rovnice (Sum of Products)
            </h3>
            <div className="border border-[#1e293b] rounded-md bg-[#111622] p-4 font-mono text-xs space-y-2">
              {compilation.optimizedIr.equations.map((eq, i) => (
                <div key={i} className="text-slate-200">
                  <span className="text-emerald-400">
                    {eq.target}
                    {eq.extension === 'COMB' ? '' : `.${eq.extension}`}
                  </span>{' '}
                  ={' '}
                  <span className="text-sky-300">{formatSopTerms(eq.sopTerms)}</span> ;{' '}
                  <span className="text-slate-500">
                    ({eq.sopTerms.length} PT)
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Truth Table Generator */}
        {truthTable && truthTable.outputs.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Table2 className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-200">
                  Pravdivostní tabulka ({truthTable.rows.length} kombinací)
                </h3>
                {truthTable.truncated && (
                  <span className="text-[11px] font-mono text-amber-400">
                    Zobrazeno prvních 8 z {truthTable.totalInputs} vstupů
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs">
                <input
                  type="text"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filtrovat bity (např. 101)…"
                  className="bg-[#111622] border border-[#1e293b] rounded px-2.5 py-1 text-xs font-mono text-slate-200 w-44"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(formatTruthTableAsCupl(truthTable));
                    setCopiedTable(true);
                    setTimeout(() => setCopiedTable(false), 1800);
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#1e293b] bg-[#111622] hover:bg-[#1e293b] text-slate-200 whitespace-nowrap"
                >
                  {copiedTable ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedTable ? 'Zkopírováno' : 'Kopírovat jako CUPL TABLE'}</span>
                </button>
              </div>
            </div>

            <div className="border border-[#1e293b] rounded-md bg-[#111622] max-h-80 overflow-auto">
              <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
                <thead className="sticky top-0 bg-[#161e2e] border-b border-[#1e293b] text-[11px]">
                  <tr>
                    <th className="px-2.5 py-1.5 text-slate-500 border-r border-[#1e293b]">#</th>
                    {truthTable.inputs.map((inp) => (
                      <th key={inp.key} className="px-2.5 py-1.5 text-sky-300 text-center">
                        <div>{inp.label}</div>
                        <div className="text-[9px] text-slate-500 font-normal">Pin {inp.pin}</div>
                      </th>
                    ))}
                    <th className="px-1 bg-[#1e293b]/50" />
                    {truthTable.outputs.map((out) => (
                      <th key={out.olmcIndex} className="px-2.5 py-1.5 text-emerald-300 text-center">
                        <div>
                          {out.label}
                          {out.isRegistered ? '+' : ''}
                        </div>
                        <div className="text-[9px] text-slate-500 font-normal">
                          Pin {out.pin} {out.isRegistered ? '(Reg)' : ''}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#141d2e]">
                  {filteredRows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-[#161f30]">
                      <td className="px-2.5 py-1 text-slate-500 border-r border-[#1e293b]">
                        {rIdx}
                      </td>
                      {row.inputs.map((v, cIdx) => (
                        <td
                          key={cIdx}
                          className={`px-2.5 py-1 text-center ${
                            v === '1' ? 'text-slate-100 font-semibold' : 'text-slate-500'
                          }`}
                        >
                          {v}
                        </td>
                      ))}
                      <td className="px-1 bg-[#1e293b]/30" />
                      {row.outputs.map((v, cIdx) => (
                        <td
                          key={cIdx}
                          className={`px-2.5 py-1 text-center font-semibold ${
                            v === '1'
                              ? 'text-emerald-400'
                              : v === 'Z'
                                ? 'text-amber-400'
                                : v === 'X'
                                  ? 'text-rose-400'
                                  : 'text-slate-500'
                          }`}
                        >
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Diagnostics List */}
        {compilation && compilation.diagnostics.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-200">Diagnostika kompilátoru</h3>
            <div className="border border-[#1e293b] rounded-md divide-y divide-[#141d2e] bg-[#111622] text-xs font-mono">
              {compilation.diagnostics.map((d, idx) => (
                <div key={idx} className="px-3 py-2 flex items-start gap-3">
                  <span
                    className={
                      d.severity === 'error'
                        ? 'text-rose-400 font-semibold'
                        : d.severity === 'warning'
                          ? 'text-amber-400 font-semibold'
                          : 'text-sky-400 font-semibold'
                    }
                  >
                    [{d.severity.toUpperCase()}/{d.stage}]
                  </span>
                  <span className="text-slate-200 flex-1">{d.message}</span>
                  {d.location && (
                    <span className="text-slate-500">
                      ř.{d.location.line}:{d.location.column}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Documented CUPL Subset & Timing Model */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="border border-[#1e293b] rounded-md bg-[#111622] p-4 space-y-2">
            <h3 className="text-sm font-semibold text-slate-200">
              Podporovaná podmnožina CUPL
            </h3>
            <ul className="list-disc pl-4 space-y-1 text-slate-300">
              <li>
                Hlavička: <code>Name, Partno, Date, Rev, Designer, Company, Assembly, Location, Device</code>
              </li>
              <li>
                Deklarace: <code>PIN N = [!]sig;</code>, rozsahy <code>PIN [2..5] = [A0..A3];</code>, <code>NODE</code> (CPLD), <code>FIELD</code>, <code>TABLE</code>
              </li>
              <li>
                Vektorové operace <code>FIELD</code>: bitové rovnice <code>OUT = IN_A &amp; IN_B # !EN;</code>, <code>OUT.D</code>, <code>OUT.OE</code> a porovnání polí <code>ADDR:[&apos;h&apos;8000..&apos;h&apos;FFFF]</code>
              </li>
              <li>
                Operátory: <code>!</code> (NOT), <code>&amp;</code> (AND), <code>#</code> (OR), <code>$</code> (XOR)
              </li>
              <li>
                Přípony: <code>.D</code> (D-klop), <code>.T</code> (T-klop, CPLD), <code>.OE</code>, <code>.AR</code> (22V10/CPLD), <code>.SP</code> (22V10), <code>.AP .CK .CE</code> (ATF1504/1508)
              </li>
              <li>
                Nepodporované konstrukce (<code>SEQUENCE</code>, <code>PRESENT</code>, <code>IF</code>, <code>CONDITION</code>) jsou explicitně odmítnuty chybou.
              </li>
            </ul>
          </div>

          <div className="border border-[#1e293b] rounded-md bg-[#111622] p-4 space-y-2">
            <h3 className="text-sm font-semibold text-slate-200">
              Model časování a omezení simulátoru
            </h3>
            <ul className="list-disc pl-4 space-y-1 text-slate-300">
              <li>
                <strong>Ideal Logic</strong>: deterministická logika s 1 ps delta zpožděním bez setup/hold kontrol.
              </li>
              <li>
                <strong>Timing Simulation</strong>: digitální aproximace podle datasheetu ({profile.timing.grade}: tPD={profile.timing.tPD_ps / 1000} ns, tCO={profile.timing.tCO_ps / 1000} ns, tSU={profile.timing.tSU_ps / 1000} ns, tW={profile.timing.tW_ps / 1000} ns).
              </li>
              <li>
                Inerciální filtr ruší budicí změny kratší než propagační zpoždění; porušení setup času a šířky pulzu vyvolá varování.
              </li>
              <li>
                Simulace není SPICE: nemodeluje analogové hrany, přeslechy, teplotní drift ani metastabilitu skutečného křemíku.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
