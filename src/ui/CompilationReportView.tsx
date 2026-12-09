import { getDeviceProfile } from '../core/devices/profiles';
import { formatSopTerms } from '../core/ir/optimizer';
import type { CompilationOutput, DeviceId } from '../core/types';

interface CompilationReportViewProps {
  deviceId: DeviceId;
  compilation: CompilationOutput | null;
}

export function CompilationReportView({
  deviceId,
  compilation,
}: CompilationReportViewProps) {
  const profile = getDeviceProfile(deviceId);

  return (
    <div className="h-full overflow-y-auto p-6 bg-[#0b0e14] text-slate-200">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="border-b border-[#1e293b] pb-4">
          <h2 className="text-lg font-semibold text-slate-100">
            Zpráva o kompilaci & Dokumentace architektury
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Cílový obvod: {profile.displayName} ({profile.packageType}) ·{' '}
            {compilation
              ? compilation.success
                ? 'Kompilace úspěšná'
                : 'Kompilace selhala'
              : 'Zatím nekompilováno'}
          </p>
        </div>

        {/* Device Verification Notice */}
        <div className="p-4 border border-amber-500/30 bg-amber-500/10 rounded-md text-xs space-y-1">
          <div className="font-semibold text-amber-300">
            Stav ověření mapy pojistek: {profile.verificationStatus}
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
              Podporovaná podmnožina CUPL (V1)
            </h3>
            <ul className="list-disc pl-4 space-y-1 text-slate-300">
              <li>
                Hlavička: <code>Name, Partno, Date, Rev, Designer, Company, Assembly, Location, Device</code>
              </li>
              <li>
                Deklarace: <code>PIN N = [!]sig;</code>, rozsahy <code>PIN [2..5] = [A0..A3];</code>, <code>FIELD</code>, <code>TABLE</code>
              </li>
              <li>
                Operátory: <code>!</code> (NOT), <code>&amp;</code> (AND), <code>#</code> (OR), <code>$</code> (XOR), porovnání polí <code>ADDR:[&apos;h&apos;8000..&apos;h&apos;FFFF]</code>
              </li>
              <li>
                Přípony: <code>.D</code> (registr), <code>.OE</code> (výstupní povolení), <code>.AR</code> / <code>.SP</code> (pouze GAL22V10)
              </li>
              <li>
                Nepodporované konstrukce (<code>NODE</code>, <code>SEQUENCE</code>, <code>PRESENT</code>, <code>IF</code>, <code>CONDITION</code>) jsou explicitně odmítnuty chybou.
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
                <strong>Timing Simulation</strong>: digitální aproximace podle datasheetu (-15: tPD={profile.timing.tPD_ps / 1000} ns, tCO={profile.timing.tCO_ps / 1000} ns, tSU={profile.timing.tSU_ps / 1000} ns, tW={profile.timing.tW_ps / 1000} ns).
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
