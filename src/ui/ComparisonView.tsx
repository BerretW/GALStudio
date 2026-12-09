import type { ComparisonReport, DeviceId, SynthesisResult } from '../core/types';
import { CheckCircle2, XCircle, Clock, Cpu, FileCode2, RefreshCw } from 'lucide-react';

interface ComparisonViewProps {
  synthesisResult: SynthesisResult | null;
  comparisonReport: ComparisonReport | null;
  onRerunComparison: () => void;
  onAddSynthesizedGal: (synth: SynthesisResult) => void;
  onOpenCuplInEditor: (cuplSource: string, deviceId: DeviceId) => void;
}

export function ComparisonView({
  synthesisResult,
  comparisonReport,
  onRerunComparison,
  onAddSynthesizedGal,
  onOpenCuplInEditor,
}: ComparisonViewProps) {
  if (!synthesisResult) {
    return (
      <div className="h-full flex items-center justify-center bg-[#090d14] p-6 text-center">
        <div className="max-w-md space-y-3 border border-[#1e293b] bg-[#111622] rounded-lg p-6">
          <Cpu className="w-8 h-8 text-sky-400 mx-auto" />
          <h3 className="text-sm font-semibold text-slate-100">
            Syntéza schématu do GAL &amp; Porovnání ekvivalence (V2)
          </h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            V záložce <strong className="text-slate-200">Simulation</strong> vyberte část
            schématu obsahující hradla nebo obvody 74HCTxx (pomocí{' '}
            <span className="font-mono text-sky-300">Shift+klik</span> nebo režimu{' '}
            <span className="font-mono text-sky-300">Výběr bloku</span>) a klikněte na{' '}
            <span className="font-mono text-emerald-400">Syntetizovat</span>.
          </p>
          <p className="text-[11px] text-slate-500">
            Jádro převede vybraný podgraf na rovnice CUPL, zkontroluje architektonické limity
            cílového GALu a odděleně vyhodnotí funkční i časovou shodu na identických vstupech.
          </p>
        </div>
      </div>
    );
  }

  const fit = synthesisResult.compilation?.fitResult;

  return (
    <div className="h-full overflow-y-auto bg-[#090d14] p-4 space-y-4 text-xs">
      {/* Top Action & Status Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-[#1e293b] bg-[#111622] rounded-md px-4 py-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            {synthesisResult.success ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
            )}
            <span className="font-semibold text-sm text-slate-100">
              {synthesisResult.success
                ? `Syntéza do ${synthesisResult.targetDeviceId} úspěšná`
                : `Syntéza do ${synthesisResult.targetDeviceId} zamítnuta architekturou`}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 font-mono">
            Vybraných součástek: {synthesisResult.selectedComponentIds.length} · Hranice:{' '}
            {synthesisResult.boundaryPins.length} pinů
            {fit ? ` · Režim: ${fit.globalMode?.toUpperCase() ?? 'GAL22V10'} · ${fit.utilization.usedProductTerms}/${fit.utilization.totalProductTerms} PT` : ''}
          </div>
        </div>

        {synthesisResult.success && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRerunComparison}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-slate-200 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Znovu porovnat</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenCuplInEditor(synthesisResult.cuplSource, synthesisResult.targetDeviceId)
              }
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-sky-300 whitespace-nowrap"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Otevřít CUPL v editoru</span>
            </button>
            <button
              type="button"
              onClick={() => onAddSynthesizedGal(synthesisResult)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium whitespace-nowrap"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>Přidat GAL do schématu</span>
            </button>
          </div>
        )}
      </div>

      {/* Diagnostics on failure or warnings */}
      {synthesisResult.diagnostics.length > 0 && (
        <div className="border border-[#1e293b] bg-[#111622] rounded-md p-3 space-y-1.5">
          <div className="font-semibold text-slate-200">Diagnostika syntézy a fitteru</div>
          {synthesisResult.diagnostics.map((d, i) => (
            <div
              key={i}
              className={`font-mono text-[11px] px-2.5 py-1.5 rounded border ${
                d.severity === 'error'
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                  : d.severity === 'warning'
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                    : 'border-[#1e293b] bg-[#0b0e14] text-slate-300'
              }`}
            >
              [{d.stage.toUpperCase()}] {d.message}
            </div>
          ))}
        </div>
      )}

      {/* Independent Functional vs Timing Evaluation Cards */}
      {comparisonReport && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div
            className={`border rounded-md p-4 space-y-1.5 ${
              comparisonReport.functionalMatch
                ? 'border-emerald-500/30 bg-emerald-500/5'
                : 'border-rose-500/30 bg-rose-500/5'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200">
                1. Funkční shoda (Ideal Logic)
              </span>
              <span
                className={`font-mono text-xs font-bold ${
                  comparisonReport.functionalMatch ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {comparisonReport.functionalMatch ? 'SHODA' : 'NESHODA'}
              </span>
            </div>
            <div className="font-mono text-lg font-bold text-slate-100 tabular-nums">
              {comparisonReport.functionalMatchesCount} / {comparisonReport.totalVectors} vektorů
            </div>
            <div className="text-[11px] text-slate-400">
              Vyhodnocuje ustálené 4-stavové logické hodnoty (0 / 1 / Z / X) bez vlivu zpoždění.
            </div>
          </div>

          <div
            className={`border rounded-md p-4 space-y-1.5 ${
              comparisonReport.timingMatch
                ? 'border-emerald-500/30 bg-emerald-500/5'
                : 'border-amber-500/30 bg-amber-500/5'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                <span>2. Časová shoda (Timing Simulation)</span>
              </span>
              <span
                className={`font-mono text-xs font-bold ${
                  comparisonReport.timingMatch ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {comparisonReport.timingMatch ? 'SHODA' : 'ODLIŠNÉ ZPOŽDĚNÍ'}
              </span>
            </div>
            <div className="font-mono text-lg font-bold text-slate-100 tabular-nums">
              Původní max {(comparisonReport.maxOriginalDelayPs / 1000).toFixed(1)} ns vs. GAL max{' '}
              {(comparisonReport.maxSynthDelayPs / 1000).toFixed(1)} ns
            </div>
            <div className="text-[11px] text-slate-400">
              Shoda časování na {comparisonReport.timingMatchesCount} /{' '}
              {comparisonReport.totalVectors} vektorů (tolerance ±1.0 ns).
            </div>
          </div>
        </div>
      )}

      {/* Generated CUPL + Boundary Pinout */}
      {synthesisResult.cuplSource && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="border border-[#1e293b] bg-[#111622] rounded-md overflow-hidden">
            <div className="px-3 py-2 border-b border-[#1e293b] bg-[#141a28] font-semibold text-slate-200">
              Vygenerovaný zdrojový kód CUPL
            </div>
            <pre className="p-3 font-mono text-[11px] text-emerald-300 overflow-x-auto max-h-60 leading-relaxed">
              {synthesisResult.cuplSource}
            </pre>
          </div>

          <div className="border border-[#1e293b] bg-[#111622] rounded-md overflow-hidden">
            <div className="px-3 py-2 border-b border-[#1e293b] bg-[#141a28] font-semibold text-slate-200">
              Rozhraní syntetizovaného obvodu ({synthesisResult.boundaryPins.length} pinů)
            </div>
            <div className="max-h-60 overflow-y-auto">
              <table className="w-full text-left font-mono text-[11px]">
                <thead className="bg-[#0d121c] text-slate-400 border-b border-[#1e293b]">
                  <tr>
                    <th className="px-3 py-1.5">Pin</th>
                    <th className="px-3 py-1.5">Signál</th>
                    <th className="px-3 py-1.5">Směr</th>
                    <th className="px-3 py-1.5">Původní uzel</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1a2234]">
                  {synthesisResult.boundaryPins.map((bp) => (
                    <tr key={`${bp.pin}_${bp.signalName}`} className="text-slate-200">
                      <td className="px-3 py-1 text-sky-400">{bp.pin}</td>
                      <td className="px-3 py-1 font-semibold">{bp.signalName}</td>
                      <td className="px-3 py-1 text-slate-400">{bp.direction}</td>
                      <td className="px-3 py-1 text-slate-500">
                        {bp.externalEndpoint.componentId}:{bp.externalEndpoint.pinId}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Vector-by-vector comparison table */}
      {comparisonReport && comparisonReport.vectors.length > 0 && (
        <div className="border border-[#1e293b] bg-[#111622] rounded-md overflow-hidden">
          <div className="px-3 py-2 border-b border-[#1e293b] bg-[#141a28] flex items-center justify-between">
            <span className="font-semibold text-slate-200">
              Vektorové porovnání ({comparisonReport.totalVectors} testovacích kroků)
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {comparisonReport.summary}
            </span>
          </div>
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="bg-[#0d121c] text-slate-400 border-b border-[#1e293b] sticky top-0">
                <tr>
                  <th className="px-2.5 py-1.5">#</th>
                  <th className="px-2.5 py-1.5">Vstupy</th>
                  <th className="px-2.5 py-1.5">Výstup</th>
                  <th className="px-2.5 py-1.5">Původní (Ideal)</th>
                  <th className="px-2.5 py-1.5">GAL (Ideal)</th>
                  <th className="px-2.5 py-1.5">Funkce</th>
                  <th className="px-2.5 py-1.5">Původní tPD</th>
                  <th className="px-2.5 py-1.5">GAL tPD</th>
                  <th className="px-2.5 py-1.5">Časování</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a2234]">
                {comparisonReport.vectors.flatMap((vec) => {
                  const inSummary = Object.entries(vec.inputs)
                    .map(([k, v]) => `${k}=${v}`)
                    .join(' ');
                  return vec.outputs.map((out, oIdx) => (
                    <tr key={`${vec.index}_${out.signalName}`} className="hover:bg-[#161e2e]">
                      <td className="px-2.5 py-1 text-slate-500 tabular-nums">
                        {oIdx === 0 ? vec.index : ''}
                      </td>
                      <td className="px-2.5 py-1 text-slate-300 max-w-xs truncate" title={inSummary}>
                        {oIdx === 0 ? inSummary : ''}
                      </td>
                      <td className="px-2.5 py-1 text-sky-300">{out.signalName}</td>
                      <td className="px-2.5 py-1 text-slate-200">{out.originalIdeal}</td>
                      <td className="px-2.5 py-1 text-slate-200">{out.synthIdeal}</td>
                      <td
                        className={`px-2.5 py-1 font-semibold ${
                          out.functionalEqual ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {out.functionalEqual ? 'OK' : 'DIFF'}
                      </td>
                      <td className="px-2.5 py-1 text-slate-400 tabular-nums">
                        {out.originalDelayPs !== null
                          ? `${(out.originalDelayPs / 1000).toFixed(1)} ns`
                          : '—'}
                      </td>
                      <td className="px-2.5 py-1 text-slate-400 tabular-nums">
                        {out.synthDelayPs !== null
                          ? `${(out.synthDelayPs / 1000).toFixed(1)} ns`
                          : '—'}
                      </td>
                      <td
                        className={`px-2.5 py-1 font-semibold ${
                          out.timingEqual ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {out.timingEqual ? 'OK' : 'DIFF'}
                      </td>
                    </tr>
                  ));
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
