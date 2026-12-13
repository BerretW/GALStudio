import type { CompilationOutput, DeviceId, DeviceProfile } from '../../core/types';

interface DeviceSummaryCardProps {
  profile: DeviceProfile;
  deviceId: DeviceId;
  compilation: CompilationOutput | null;
}

export function DeviceSummaryCard({ profile, deviceId, compilation }: DeviceSummaryCardProps) {
  return (
    <div className="p-3 space-y-2.5">
      <div className="font-semibold text-slate-300">Profil obvodu</div>
      <div className="space-y-1 font-mono text-[11px] text-slate-400">
        <div className="flex justify-between">
          <span>Typ:</span>
          <span className="text-slate-200">{profile.displayName}</span>
        </div>
        <div className="flex justify-between">
          <span>Pouzdro:</span>
          <span className="text-slate-200">{profile.packageType}</span>
        </div>
        <div className="flex justify-between">
          <span>Pojistky:</span>
          <span className="text-slate-200">{profile.totalFuses}</span>
        </div>
        <div className="flex justify-between">
          <span>tPD / tCO:</span>
          <span className="text-slate-200">
            {profile.timing.tPD_ps / 1000} / {profile.timing.tCO_ps / 1000} ns
          </span>
        </div>
        <div className="flex justify-between">
          <span>tSU / tW:</span>
          <span className="text-slate-200">
            {profile.timing.tSU_ps / 1000} / {profile.timing.tW_ps / 1000} ns
          </span>
        </div>
        <div className="flex justify-between">
          <span>Režim:</span>
          <span className="text-sky-400">
            {profile.isCpld
              ? `CPLD (${profile.labCount} LAB × ${profile.macrocellsPerLab} MC)`
              : compilation?.fitResult?.globalMode?.toUpperCase() ??
                (deviceId === 'GAL22V10D' ? 'GAL22V10' : '—')}
          </span>
        </div>
        {compilation?.fitResult && (
          <>
            <div className="flex justify-between">
              <span>Makrobuňky:</span>
              <span className="text-emerald-400">
                {compilation.fitResult.utilization.usedOlmcs}/
                {compilation.fitResult.utilization.totalOlmcs}
              </span>
            </div>
            {compilation.fitResult.utilization.usedNodes !== undefined &&
              compilation.fitResult.utilization.usedNodes > 0 && (
                <div className="flex justify-between">
                  <span>Interní NODE:</span>
                  <span className="text-sky-300">
                    {compilation.fitResult.utilization.usedNodes}
                  </span>
                </div>
              )}
            <div className="flex justify-between">
              <span>Produktové členy:</span>
              <span className="text-emerald-400">
                {compilation.fitResult.utilization.usedProductTerms}/
                {compilation.fitResult.utilization.totalProductTerms}
              </span>
            </div>
          </>
        )}
      </div>
      <div className="pt-2 border-t border-[#141d2e] text-[11px] text-amber-400/90 leading-snug">
        {profile.isCpld
          ? 'Architektura LAB/MC a pinout PLCC odpovídají datasheetu; simulace běží ze syntetizovaných rovnic, JEDEC je orientační.'
          : 'Profil ověřen vůči datasheetu; fyzické ověření mapy pojistek proběhne v V1.1.'}
      </div>
    </div>
  );
}
