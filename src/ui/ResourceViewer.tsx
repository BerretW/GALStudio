import { getDeviceProfile } from '../core/devices/profiles';
import type { CompilationOutput, DeviceId } from '../core/types';

interface ResourceViewerProps {
  deviceId: DeviceId;
  compilation: CompilationOutput | null;
}

export function ResourceViewer({ deviceId, compilation }: ResourceViewerProps) {
  const profile = getDeviceProfile(deviceId);
  const fit = compilation?.fitResult;

  if (!fit) {
    return (
      <div className="h-full flex items-center justify-center bg-[#0b0e14] text-slate-400 text-sm">
        Zkompilujte CUPL projekt pro zobrazení obsazení makrobuněk a produktových členů.
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-6 bg-[#0b0e14] text-slate-200">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#1e293b] pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Resource Viewer · {profile.displayName}
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {fit.globalMode
                ? `Globální režim GAL16V8: ${fit.globalMode.toUpperCase()}`
                : 'GAL22V10 individuální konfigurace S0/S1 na makrobuňku'}
              {' · '}
              {fit.success ? 'Fitting úspěšný' : 'Fitting selhal'}
            </p>
          </div>
          <div className="flex items-center gap-6 text-xs font-mono">
            <div>
              <span className="text-slate-400">Makrobuňky: </span>
              <span className="text-emerald-400 font-semibold">
                {fit.utilization.usedOlmcs}/{fit.utilization.totalOlmcs}
              </span>
            </div>
            <div>
              <span className="text-slate-400">Produktové členy: </span>
              <span className="text-sky-400 font-semibold">
                {fit.utilization.usedProductTerms}/{fit.utilization.totalProductTerms}
              </span>
            </div>
            <div>
              <span className="text-slate-400">Logické piny: </span>
              <span className="text-slate-200 font-semibold">
                {fit.utilization.usedPins}/{fit.utilization.totalLogicPins}
              </span>
            </div>
          </div>
        </div>

        <div className="border border-[#1e293b] rounded-md overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#111622] text-slate-400 border-b border-[#1e293b]">
              <tr>
                <th className="px-3 py-2 font-medium">OLMC</th>
                <th className="px-3 py-2 font-medium">Pin</th>
                <th className="px-3 py-2 font-medium">Signál</th>
                <th className="px-3 py-2 font-medium">Režim</th>
                <th className="px-3 py-2 font-medium">Polarita</th>
                <th className="px-3 py-2 font-medium">OE</th>
                <th className="px-3 py-2 font-medium">FB</th>
                <th className="px-3 py-2 font-medium">Produktové členy</th>
                <th className="px-3 py-2 font-medium">Rovnice</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#141d2e]">
              {fit.olmcs.map((o) => {
                const ratio =
                  o.maxDataProductTerms > 0
                    ? Math.min(100, (o.dataProductTerms.length / o.maxDataProductTerms) * 100)
                    : 0;
                const overflow = o.dataProductTerms.length > o.maxDataProductTerms;
                return (
                  <tr key={o.olmcIndex} className="hover:bg-[#111622]/60">
                    <td className="px-3 py-2 font-mono text-slate-300">OLMC{o.olmcIndex}</td>
                    <td className="px-3 py-2 font-mono text-slate-300">{o.pin}</td>
                    <td className="px-3 py-2 font-mono font-semibold text-emerald-400">
                      {o.signalName ? `${o.declaredActiveLow ? '!' : ''}${o.signalName}` : '—'}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-300">{o.mode}</td>
                    <td className="px-3 py-2 font-mono text-slate-300">{o.polarity}</td>
                    <td className="px-3 py-2 font-mono text-slate-400">{o.oeMode}</td>
                    <td className="px-3 py-2 font-mono text-slate-400">
                      {o.hasFeedback ? 'Ano' : 'Ne'}
                    </td>
                    <td className="px-3 py-2 font-mono">
                      <div className="flex items-center gap-2">
                        <div className="w-20 h-1.5 bg-[#1e293b] rounded overflow-hidden">
                          <div
                            className={`h-full ${
                              overflow
                                ? 'bg-rose-500'
                                : ratio > 80
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500'
                            }`}
                            style={{ width: `${ratio}%` }}
                          />
                        </div>
                        <span className={overflow ? 'text-rose-400' : 'text-slate-300'}>
                          {o.dataProductTerms.length}/{o.maxDataProductTerms}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-300 max-w-xs truncate" title={o.equationSummary}>
                      {o.equationSummary}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {(fit.arProductTerms.length > 0 || fit.spProductTerms.length > 0) && (
          <div className="border border-[#1e293b] rounded-md p-4 bg-[#111622] text-xs font-mono space-y-1">
            <div className="text-slate-300 font-semibold">Globální řídicí členy GAL22V10</div>
            <div className="text-slate-400">
              AR (Asynchronous Reset): {fit.arProductTerms.length}/1 PT
            </div>
            <div className="text-slate-400">
              SP (Synchronous Preset): {fit.spProductTerms.length}/1 PT
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
