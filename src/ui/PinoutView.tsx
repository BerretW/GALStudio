import { getDeviceProfile, getPlccSideLayout } from '../core/devices/profiles';
import type { CompilationOutput, DeviceId } from '../core/types';

interface PinoutViewProps {
  deviceId: DeviceId;
  speedGrade?: string;
  compilation: CompilationOutput | null;
}

const LAB_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export function PinoutView({ deviceId, speedGrade, compilation }: PinoutViewProps) {
  const profile = getDeviceProfile(deviceId, speedGrade);
  const fit = compilation?.fitResult;
  const isPlcc = profile.packageType === 'PLCC44' || profile.packageType === 'PLCC84';

  const half = profile.pinCount / 2;
  const leftPins = profile.pins.slice(0, half);
  const rightPins = profile.pins.slice(half).reverse();

  const plccLayout = isPlcc ? getPlccSideLayout(profile.pinCount as 44 | 84) : null;
  const pinMap = new Map(profile.pins.map((p) => [p.pin, p]));
  const paMap = new Map((fit?.pinAssignments ?? []).map((a) => [a.pin, a]));
  const buriedNodes = fit?.olmcs.filter((o) => (o.isBuriedNode || o.pin === 0) && o.signalName) ?? [];

  const getPinLabel = (pinNum: number) => {
    const p = pinMap.get(pinNum);
    const pa = paMap.get(pinNum);
    if (!p) return String(pinNum);
    if (pa && !p.isPower && pa.signalName !== 'NC') {
      return `${pa.activeLow ? '!' : ''}${pa.signalName}`;
    }
    return p.name;
  };

  const getPinColor = (pinNum: number) => {
    const p = pinMap.get(pinNum);
    const pa = paMap.get(pinNum);
    if (!p) return 'text-slate-400';
    if (p.isPower) {
      return p.powerRail === 'VCC' ? 'text-rose-400/80' : 'text-slate-500';
    }
    if (pa && pa.signalName !== 'NC') {
      return 'text-emerald-400 font-semibold';
    }
    if (p.supportsClock || p.pin === 1 || p.supportsGlobalOE) {
      return 'text-sky-400/90';
    }
    if (p.jtagRole) {
      return 'text-amber-300/80';
    }
    return 'text-slate-400';
  };

  return (
    <div className="h-full overflow-y-auto p-6 bg-[#0b0e14] text-slate-200">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#1e293b] pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Rozložení pinů · {profile.displayName}
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {profile.variant} · Pouzdro {profile.packageType} · {profile.revision}
            </p>
          </div>
          {fit?.globalMode ? (
            <div className="text-xs font-mono text-sky-400">
              Globální režim: {fit.globalMode.toUpperCase()}
            </div>
          ) : profile.isCpld ? (
            <div className="text-xs font-mono text-sky-400">
              {profile.labCount} LAB × {profile.macrocellsPerLab} MC = {profile.olmcs.length} makrobuněk
              {buriedNodes.length > 0 ? ` · ${buriedNodes.length}× NODE` : ''}
            </div>
          ) : null}
        </div>

        {/* Visual Package Diagram */}
        {isPlcc && plccLayout ? (
          <div className="overflow-x-auto py-2">
            <div className="min-w-[680px] flex flex-col items-center">
              {/* Top pins */}
              <div
                className="grid gap-0.5 mb-1"
                style={{
                  gridTemplateColumns: `repeat(${plccLayout.perSide}, minmax(0, 1fr))`,
                  width: profile.pinCount === 44 ? '360px' : '540px',
                }}
              >
                {plccLayout.top.map((pinNum) => (
                  <div key={`t_${pinNum}`} className="flex flex-col items-center justify-end gap-1">
                    <div
                      className={`h-24 flex items-center justify-center font-mono text-[10px] whitespace-nowrap [writing-mode:vertical-rl] rotate-180 ${getPinColor(pinNum)}`}
                      title={`Pin ${pinNum}: ${getPinLabel(pinNum)}`}
                    >
                      {getPinLabel(pinNum)}
                    </div>
                    <span className="w-[2px] h-3 bg-[#334155]" />
                  </div>
                ))}
              </div>

              {/* Middle Row: Left labels + Square PLCC Body + Right labels */}
              <div className="flex items-stretch">
                {/* Left labels */}
                <div
                  className="flex flex-col justify-between py-2 pr-1 text-right font-mono text-[10px]"
                  style={{ height: profile.pinCount === 44 ? '360px' : '540px' }}
                >
                  {plccLayout.left.map((pinNum) => (
                    <div key={`l_${pinNum}`} className="flex items-center justify-end gap-1.5 flex-1">
                      <span className={`truncate max-w-[130px] ${getPinColor(pinNum)}`}>
                        {getPinLabel(pinNum)}
                      </span>
                      <span className="w-3 h-[2px] bg-[#334155] shrink-0" />
                    </div>
                  ))}
                </div>

                {/* Square PLCC Package Body */}
                <div
                  className="relative bg-[#121826] border border-[#2d3a54] rounded-md flex flex-col justify-between p-2 shrink-0"
                  style={{
                    width: profile.pinCount === 44 ? '360px' : '540px',
                    height: profile.pinCount === 44 ? '360px' : '540px',
                  }}
                >
                  {/* Top-left PLCC chamfer accent & Top-center Pin 1 dot */}
                  <div
                    className="w-3 h-3 border-r border-b border-[#2d3a54] bg-[#0b0e14] absolute top-0 left-0"
                    title="Zkosení pouzdra PLCC"
                  />
                  <div
                    className="grid gap-0.5 text-center font-mono text-[9.5px] text-slate-300"
                    style={{ gridTemplateColumns: `repeat(${plccLayout.perSide}, minmax(0, 1fr))` }}
                  >
                    {plccLayout.top.map((pinNum) => (
                      <div key={`tb_${pinNum}`} className="flex flex-col items-center">
                        <span>{pinNum}</span>
                        {pinNum === 1 && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-amber-400 mt-0.5"
                            title="Pin 1 (GCLR)"
                          />
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Left + Center + Right inside body */}
                  <div className="flex-1 flex items-stretch justify-between my-1 min-h-0">
                    <div className="flex flex-col justify-between font-mono text-[9.5px] text-slate-300">
                      {plccLayout.left.map((pinNum) => (
                        <div key={`lb_${pinNum}`} className="flex items-center flex-1">
                          <span>{pinNum}</span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-col items-center justify-center text-center px-4 select-none">
                      <div className="text-base font-bold text-slate-100 tracking-wide">
                        {profile.id}
                      </div>
                      <div className="text-xs font-mono text-slate-400 mt-0.5">
                        {profile.packageType} · {profile.pinCount} pinů
                      </div>
                      <div className="text-[11px] font-mono text-sky-400 mt-2">
                        {profile.labCount} LAB × {profile.macrocellsPerLab} MC
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 mt-1">
                        Pin 1 = horní střed (●)
                      </div>
                      <div className="mt-3 flex flex-wrap justify-center gap-2 text-[10px] font-mono">
                        <span className="text-emerald-400">■ signál</span>
                        <span className="text-sky-400">■ GCLK/OE</span>
                        <span className="text-amber-300">■ JTAG</span>
                        <span className="text-rose-400">■ VCC</span>
                      </div>
                    </div>

                    <div className="flex flex-col justify-between font-mono text-[9.5px] text-slate-300 text-right">
                      {plccLayout.right.map((pinNum) => (
                        <div key={`rb_${pinNum}`} className="flex items-center justify-end flex-1">
                          <span>{pinNum}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div
                    className="grid gap-0.5 text-center font-mono text-[9.5px] text-slate-300"
                    style={{ gridTemplateColumns: `repeat(${plccLayout.perSide}, minmax(0, 1fr))` }}
                  >
                    {plccLayout.bottom.map((pinNum) => (
                      <div key={`bb_${pinNum}`}>{pinNum}</div>
                    ))}
                  </div>
                </div>

                {/* Right labels */}
                <div
                  className="flex flex-col justify-between py-2 pl-1 text-left font-mono text-[10px]"
                  style={{ height: profile.pinCount === 44 ? '360px' : '540px' }}
                >
                  {plccLayout.right.map((pinNum) => (
                    <div key={`r_${pinNum}`} className="flex items-center justify-start gap-1.5 flex-1">
                      <span className="w-3 h-[2px] bg-[#334155] shrink-0" />
                      <span className={`truncate max-w-[130px] ${getPinColor(pinNum)}`}>
                        {getPinLabel(pinNum)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Bottom pins */}
              <div
                className="grid gap-0.5 mt-1"
                style={{
                  gridTemplateColumns: `repeat(${plccLayout.perSide}, minmax(0, 1fr))`,
                  width: profile.pinCount === 44 ? '360px' : '540px',
                }}
              >
                {plccLayout.bottom.map((pinNum) => (
                  <div key={`b_${pinNum}`} className="flex flex-col items-center justify-start gap-1">
                    <span className="w-[2px] h-3 bg-[#334155]" />
                    <div
                      className={`h-24 flex items-center justify-center font-mono text-[10px] whitespace-nowrap [writing-mode:vertical-rl] rotate-180 ${getPinColor(pinNum)}`}
                      title={`Pin ${pinNum}: ${getPinLabel(pinNum)}`}
                    >
                      {getPinLabel(pinNum)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* Visual DIP diagram */
          <div className="flex justify-center py-4">
            <div className="flex items-stretch gap-0">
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
        )}

        {/* Buried NODE Table for CPLDs */}
        {buriedNodes.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-200">
              Přiřazené interní uzly (NODE / Buried Macrocells · {buriedNodes.length})
            </h3>
            <div className="border border-[#1e293b] rounded-md overflow-hidden">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#111622] text-slate-400 border-b border-[#1e293b]">
                  <tr>
                    <th className="px-3 py-2 font-medium">LAB</th>
                    <th className="px-3 py-2 font-medium">Makrobuňka</th>
                    <th className="px-3 py-2 font-medium">Interní uzel (NODE)</th>
                    <th className="px-3 py-2 font-medium">Typ / FF</th>
                    <th className="px-3 py-2 font-medium">Produktové členy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#141d2e] font-mono">
                  {buriedNodes.map((o) => {
                    const labLabel =
                      o.labIndex !== undefined ? `LAB ${LAB_LETTERS[o.labIndex] ?? o.labIndex}` : '—';
                    return (
                      <tr key={o.olmcIndex} className="hover:bg-[#111622]/70">
                        <td className="px-3 py-1.5 text-sky-400">{labLabel}</td>
                        <td className="px-3 py-1.5 text-slate-300">
                          {o.macrocellName ?? `MC${o.olmcIndex + 1}`}
                        </td>
                        <td className="px-3 py-1.5 text-emerald-400 font-semibold">
                          {o.declaredActiveLow ? '!' : ''}
                          {o.signalName}
                        </td>
                        <td className="px-3 py-1.5 text-slate-300">
                          {o.registerType ? `${o.registerType}-FF` : o.mode}
                        </td>
                        <td className="px-3 py-1.5 text-slate-400">
                          {o.dataProductTerms.length}/5 PT
                          {o.cascadeExpandersUsed ? ` (+${o.cascadeExpandersUsed} kask.)` : ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Pin Details Table */}
        <div className="border border-[#1e293b] rounded-md overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#111622] text-slate-400 border-b border-[#1e293b]">
              <tr>
                <th className="px-3 py-2 font-medium">Pin</th>
                <th className="px-3 py-2 font-medium">Hardware funkce</th>
                <th className="px-3 py-2 font-medium">Signál z CUPL</th>
                <th className="px-3 py-2 font-medium">Směr</th>
                <th className="px-3 py-2 font-medium">
                  {profile.isCpld ? 'LAB / MC / PT' : 'OLMC / PT'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#141d2e] font-mono">
              {profile.pins.map((p) => {
                const pa = fit?.pinAssignments.find((a) => a.pin === p.pin);
                const olmc =
                  p.olmcIndex !== undefined
                    ? fit?.olmcs.find((o) => o.olmcIndex === p.olmcIndex)
                    : undefined;
                const labPrefix =
                  p.labIndex !== undefined ? `LAB ${LAB_LETTERS[p.labIndex] ?? p.labIndex} · ` : '';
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
                        ? `${labPrefix}${olmc.macrocellName ?? `OLMC${olmc.olmcIndex}`} · ${olmc.dataProductTerms.length}/${olmc.maxDataProductTerms} PT (${olmc.registerType ? `${olmc.registerType}-FF` : olmc.mode})`
                        : p.labIndex !== undefined
                          ? `${labPrefix}MC${(p.olmcIndex ?? 0) + 1}`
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
