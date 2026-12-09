import { getDeviceProfile } from '../core/devices/profiles';
import type { CompilationOutput, DeviceId } from '../core/types';

interface PinoutViewProps {
  deviceId: DeviceId;
  compilation: CompilationOutput | null;
}

export function PinoutView({ deviceId, compilation }: PinoutViewProps) {
  const profile = getDeviceProfile(deviceId);
  const half = profile.pinCount / 2;
  const leftPins = profile.pins.slice(0, half);
  const rightPins = profile.pins.slice(half).reverse();

  const fit = compilation?.fitResult;

  return (
    <div className="h-full overflow-y-auto p-6 bg-[#0b0e14] text-slate-200">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-baseline justify-between border-b border-[#1e293b] pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Rozložení pinů · {profile.displayName}
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {profile.variant} · Pouzdro {profile.packageType} · {profile.revision}
            </p>
          </div>
          {fit?.globalMode && (
            <div className="text-xs font-mono text-sky-400">
              Globální režim: {fit.globalMode.toUpperCase()}
            </div>
          )}
        </div>

        {/* Visual DIP diagram */}
        <div className="flex justify-center py-4">
          <div className="flex items-stretch gap-0">
            {/* Left labels */}
            <div className="flex flex-col justify-between py-3 pr-3 text-right font-mono text-xs">
              {leftPins.map((p) => {
                const pa = fit?.pinAssignments.find((a) => a.pin === p.pin);
                return (
                  <div key={p.pin} className="h-7 flex items-center justify-end gap-2">
                    <span className="text-slate-400 text-[11px]">{pa?.direction ?? p.role}</span>
                    <span
                      className={
                        p.isPower
                          ? 'text-slate-500'
                          : pa && pa.signalName !== 'NC'
                            ? 'text-emerald-400 font-semibold'
                            : 'text-slate-400'
                      }
                    >
                      {pa && !p.isPower
                        ? `${pa.activeLow ? '!' : ''}${pa.signalName}`
                        : p.name}
                    </span>
                    <span className="w-4 h-[2px] bg-[#334155]" />
                  </div>
                );
              })}
            </div>

            {/* IC Package body */}
            <div className="w-52 bg-[#121826] border border-[#2d3a54] rounded-md py-3 px-4 flex flex-col justify-between relative">
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-3 rounded-b-full bg-[#0b0e14] border-x border-b border-[#2d3a54]" />
              {leftPins.map((lp, idx) => {
                const rp = rightPins[idx];
                return (
                  <div
                    key={lp.pin}
                    className="h-7 flex items-center justify-between font-mono text-xs text-slate-300"
                  >
                    <span>{lp.pin}</span>
                    {idx === Math.floor(half / 2) - 1 && (
                      <span className="text-[11px] font-bold text-slate-500 tracking-wider">
                        {profile.packageType}
                      </span>
                    )}
                    <span>{rp.pin}</span>
                  </div>
                );
              })}
            </div>

            {/* Right labels */}
            <div className="flex flex-col justify-between py-3 pl-3 text-left font-mono text-xs">
              {rightPins.map((p) => {
                const pa = fit?.pinAssignments.find((a) => a.pin === p.pin);
                return (
                  <div key={p.pin} className="h-7 flex items-center justify-start gap-2">
                    <span className="w-4 h-[2px] bg-[#334155]" />
                    <span
                      className={
                        p.isPower
                          ? 'text-slate-500'
                          : pa && pa.signalName !== 'NC'
                            ? 'text-emerald-400 font-semibold'
                            : 'text-slate-400'
                      }
                    >
                      {pa && !p.isPower
                        ? `${pa.activeLow ? '!' : ''}${pa.signalName}`
                        : p.name}
                    </span>
                    <span className="text-slate-400 text-[11px]">{pa?.direction ?? p.role}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Pin Details Table */}
        <div className="border border-[#1e293b] rounded-md overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#111622] text-slate-400 border-b border-[#1e293b]">
              <tr>
                <th className="px-3 py-2 font-medium">Pin</th>
                <th className="px-3 py-2 font-medium">Hardware funkce</th>
                <th className="px-3 py-2 font-medium">Signál z CUPL</th>
                <th className="px-3 py-2 font-medium">Směr</th>
                <th className="px-3 py-2 font-medium">OLMC / PT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#141d2e] font-mono">
              {profile.pins.map((p) => {
                const pa = fit?.pinAssignments.find((a) => a.pin === p.pin);
                const olmc =
                  p.olmcIndex !== undefined
                    ? fit?.olmcs.find((o) => o.olmcIndex === p.olmcIndex)
                    : undefined;
                return (
                  <tr key={p.pin} className="hover:bg-[#111622]/70">
                    <td className="px-3 py-1.5 text-slate-300">{p.pin}</td>
                    <td className="px-3 py-1.5 text-slate-400">{p.name}</td>
                    <td className="px-3 py-1.5 text-emerald-400">
                      {pa ? `${pa.activeLow ? '!' : ''}${pa.signalName}` : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-slate-300">{pa?.direction ?? p.role}</td>
                    <td className="px-3 py-1.5 text-slate-400">
                      {olmc
                        ? `OLMC${olmc.olmcIndex} · ${olmc.dataProductTerms.length}/${olmc.maxDataProductTerms} PT (${olmc.mode})`
                        : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
