import { useState } from 'react';
import { getDeviceProfile } from '../core/devices/profiles';
import type { CompilationOutput, DeviceId, FittedOlmcConfig } from '../core/types';

interface ResourceViewerProps {
  deviceId: DeviceId;
  speedGrade?: string;
  compilation: CompilationOutput | null;
}

export function ResourceViewer({ deviceId, speedGrade, compilation }: ResourceViewerProps) {
  const profile = getDeviceProfile(deviceId, speedGrade);
  const fit = compilation?.fitResult;
  const [showUnusedMcs, setShowUnusedMcs] = useState(false);

  if (!fit) {
    return (
      <div className="h-full flex items-center justify-center bg-[#0b0e14] text-slate-400 text-sm">
        Zkompilujte CUPL projekt pro zobrazení obsazení makrobuněk a produktových členů.
      </div>
    );
  }

  const renderControlTags = (o: FittedOlmcConfig) => {
    const tags: string[] = [];
    if (o.registerType && o.registerType !== 'NONE') tags.push(`${o.registerType}-FF`);
    if (o.cpldCkTerms && o.cpldCkTerms.length > 0) tags.push('.CK');
    if (o.cpldCeTerms && o.cpldCeTerms.length > 0) tags.push('.CE');
    if (o.cpldArTerms && o.cpldArTerms.length > 0) tags.push('.AR');
    if (o.cpldApTerms && o.cpldApTerms.length > 0) tags.push('.AP');
    if (o.oeProductTerms.length > 0) tags.push('.OE');
    return tags;
  };

  if (fit.isCpld && fit.labUtilization && fit.labUtilization.length > 0) {
    const usedNodes = fit.utilization.usedNodes ?? 0;
    const totalCascades = fit.olmcs.reduce((acc, o) => acc + (o.cascadeExpandersUsed ?? 0), 0);

    return (
      <div className="h-full overflow-y-auto p-6 bg-[#0b0e14] text-slate-200">
        <div className="max-w-6xl mx-auto space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#1e293b] pb-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-100">
                Resource Viewer · {profile.displayName}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                CPLD architektura {profile.labCount} LAB × {profile.macrocellsPerLab} MC ={' '}
                {profile.olmcs.length} makrobuněk ·{' '}
                {fit.success ? 'Fitting úspěšný' : 'Fitting selhal'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-5 text-xs font-mono tabular-nums">
              <div>
                <span className="text-slate-400">Makrobuňky: </span>
                <span className="text-emerald-400 font-semibold">
                  {fit.utilization.usedOlmcs}/{fit.utilization.totalOlmcs}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Interní NODE: </span>
                <span className="text-sky-300 font-semibold">{usedNodes}</span>
              </div>
              <div>
                <span className="text-slate-400">Produktové členy: </span>
                <span className="text-sky-400 font-semibold">
                  {fit.utilization.usedProductTerms}/{fit.utilization.totalProductTerms}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Kaskádové expandéry: </span>
                <span className="text-amber-300 font-semibold">{totalCascades}</span>
              </div>
              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer font-sans">
                <input
                  type="checkbox"
                  checked={showUnusedMcs}
                  onChange={(e) => setShowUnusedMcs(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>Zobrazit i volné MC</span>
              </label>
            </div>
          </div>

          <div className="space-y-4">
            {fit.labUtilization.map((lab) => {
              const labOlmcs = fit.olmcs.filter((o) => o.labIndex === lab.labIndex);
              const visibleOlmcs = showUnusedMcs
                ? labOlmcs
                : labOlmcs.filter((o) => o.mode !== 'unused');
              const labRatio = Math.min(100, (lab.usedProductTerms / lab.maxProductTerms) * 100);

              return (
                <div
                  key={lab.labIndex}
                  className="border border-[#1e293b] rounded-md overflow-hidden bg-[#0e131d]"
                >
                  <div className="px-4 py-2.5 bg-[#111622] border-b border-[#1e293b] flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-sky-400">{lab.labName}</span>
                      <span className="font-mono text-slate-300">
                        {lab.usedMacrocells}/{lab.totalMacrocells} MC
                      </span>
                      {lab.usedNodes > 0 && (
                        <span className="font-mono text-emerald-400">
                          {lab.usedNodes}× NODE
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                      <span className="text-slate-400">PT v LAB:</span>
                      <div className="w-24 h-1.5 bg-[#1e293b] rounded overflow-hidden">
                        <div
                          className={`h-full ${
                            lab.usedProductTerms > lab.maxProductTerms
                              ? 'bg-rose-500'
                              : labRatio > 80
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${labRatio}%` }}
                        />
                      </div>
                      <span className="text-slate-300">
                        {lab.usedProductTerms}/{lab.maxProductTerms}
                      </span>
                    </div>
                  </div>

                  {visibleOlmcs.length === 0 ? (
                    <div className="px-4 py-2.5 text-xs text-slate-500 font-mono">
                      Všechny makrobuňky v {lab.labName} jsou volné (16 volných MC).
                    </div>
                  ) : (
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#111622]/60 text-slate-400 border-b border-[#1e293b]">
                        <tr>
                          <th className="px-3 py-1.5 font-medium">Makrobuňka</th>
                          <th className="px-3 py-1.5 font-medium">Pin / NODE</th>
                          <th className="px-3 py-1.5 font-medium">Signál</th>
                          <th className="px-3 py-1.5 font-medium">Režim &amp; řízení</th>
                          <th className="px-3 py-1.5 font-medium">PT (+ kaskáda)</th>
                          <th className="px-3 py-1.5 font-medium">Rovnice</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#141d2e]">
                        {visibleOlmcs.map((o) => {
                          const ptCount = o.dataProductTerms.length;
                          const maxSingle = o.maxDataProductTerms;
                          const maxCasc = profile.olmcs[o.olmcIndex]?.maxCascadeProductTerms ?? 40;
                          const overflow = ptCount > maxCasc;
                          const ratio = Math.min(100, (ptCount / Math.max(maxSingle, 5)) * 100);
                          const tags = renderControlTags(o);
                          return (
                            <tr key={o.olmcIndex} className="hover:bg-[#111622]/70">
                              <td className="px-3 py-1.5 font-mono text-slate-300">
                                {o.macrocellName ?? `MC${o.olmcIndex + 1}`}
                              </td>
                              <td className="px-3 py-1.5 font-mono">
                                {o.pin > 0 ? (
                                  <span className="text-slate-300">Pin {o.pin}</span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[10px]">
                                    NODE
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-1.5 font-mono font-semibold text-emerald-400">
                                {o.signalName ? `${o.declaredActiveLow ? '!' : ''}${o.signalName}` : '—'}
                              </td>
                              <td className="px-3 py-1.5 font-mono text-[11px]">
                                <span className="text-slate-300 mr-1.5">{o.mode}</span>
                                {tags.map((t) => (
                                  <span
                                    key={t}
                                    className="inline-block mr-1 px-1 rounded bg-[#1e293b] text-sky-300 text-[10px]"
                                  >
                                    {t}
                                  </span>
                                ))}
                              </td>
                              <td className="px-3 py-1.5 font-mono tabular-nums">
                                <div className="flex items-center gap-2">
                                  <div className="w-16 h-1.5 bg-[#1e293b] rounded overflow-hidden">
                                    <div
                                      className={`h-full ${
                                        overflow
                                          ? 'bg-rose-500'
                                          : o.cascadeExpandersUsed
                                            ? 'bg-amber-400'
                                            : 'bg-emerald-500'
                                      }`}
                                      style={{ width: `${ratio}%` }}
                                    />
                                  </div>
                                  <span className={overflow ? 'text-rose-400' : 'text-slate-300'}>
                                    {ptCount}/{maxSingle}
                                    {o.cascadeExpandersUsed ? ` (+${o.cascadeExpandersUsed})` : ''}
                                  </span>
                                </div>
                              </td>
                              <td
                                className="px-3 py-1.5 font-mono text-slate-300 max-w-xs truncate"
                                title={o.equationSummary}
                              >
                                {o.equationSummary}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              );
            })}
          </div>
        </div>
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
                ? `Globální režim ${deviceId === 'GAL20V8D' ? 'GAL20V8' : 'GAL16V8'}: ${fit.globalMode.toUpperCase()}`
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
