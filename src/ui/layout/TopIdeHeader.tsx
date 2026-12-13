import React from 'react';
import {
  Cpu,
  FolderOpen,
  Hammer,
  Pause,
  Play,
  LogOut,
  RotateCcw,
  Save,
  Share2,
  Square,
  Users,
} from 'lucide-react';
import { getDeviceProfile } from '../../core/devices/profiles';
import type { ProjectAccess } from '../../core/project/storage';
import { formatTimePs } from '../../core/sim/exporters';
import type {
  CompiledGalModel,
  DeviceId,
  ProjectData,
  VirtualComponent,
} from '../../core/types';
import type { SimulationSnapshot } from '../../core/workers/simClient';

interface TopIdeHeaderProps {
  activeProject: ProjectData;
  isDirty: boolean;
  autosaveEnabled: boolean;
  isRunning: boolean;
  simRunSpeed: 'auto' | 'half_cycle' | 'fast';
  runCyclesCount: number;
  runUntilNs: number;
  snapshot: SimulationSnapshot | null;
  activeRefClock: VirtualComponent | undefined;
  activeCompiledModel: CompiledGalModel | null;
  onOpenProjects: () => void;
  onSwitchDevice: (target: DeviceId) => void;
  onChangeSpeedGrade: (grade: NonNullable<ProjectData['speedGrade']>) => void;
  onManualSave: () => void;
  onToggleAutosave: () => void;
  onCompile: () => void;
  onStartRun: () => void;
  onPauseRun: () => void;
  onSimStep: (
    action:
      | 'reset'
      | 'nextEvent'
      | 'rising'
      | 'falling'
      | 'half'
      | 'full'
      | 'runN'
      | 'runUntil'
  ) => void;
  onChangeSimRunSpeed: (speed: 'auto' | 'half_cycle' | 'fast') => void;
  onChangeRunCyclesCount: (count: number) => void;
  onChangeRunUntilNs: (ns: number) => void;
  onLogout?: () => void;
  onAccount?: () => void;
  onShare?: () => void;
  projectAccess: ProjectAccess;
  onChangeSimulationMode: (mode: 'ideal' | 'timing') => void;
}

export const TopIdeHeader: React.FC<TopIdeHeaderProps> = ({
  activeProject,
  isDirty,
  autosaveEnabled,
  isRunning,
  simRunSpeed,
  runCyclesCount,
  runUntilNs,
  snapshot,
  activeRefClock,
  onOpenProjects,
  onSwitchDevice,
  onChangeSpeedGrade,
  onManualSave,
  onToggleAutosave,
  onCompile,
  onStartRun,
  onPauseRun,
  onSimStep,
  onChangeSimRunSpeed,
  onChangeRunCyclesCount,
  onChangeRunUntilNs,
  onLogout,
  onAccount,
  onShare,
  projectAccess,
  onChangeSimulationMode,
}) => {
  const profile = getDeviceProfile(activeProject.deviceId, activeProject.speedGrade);
  const supportedGrades = profile.supportedSpeedGrades ?? ['-5', '-7', '-10', '-15', '-25'];

  return (
    <header className="shrink-0 bg-[#111622] border-b border-[#1e293b] flex flex-col">
      {/* ROW 1: Brand, Projects Menu, Device/Speed, Save/Compile & Time Readout */}
      <div className="min-h-[40px] px-3 py-1.5 flex flex-wrap items-center justify-between gap-3 border-b border-[#1e293b]/80">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <Cpu className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold text-sm tracking-tight text-slate-100 whitespace-nowrap">
              GAL Studio
            </span>
          </div>

          <span className="text-slate-600 shrink-0">·</span>

          <button type="button" onClick={onOpenProjects} className="flex items-center gap-1.5 rounded border border-[#1e293b] bg-[#161c2a] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-[#1e293b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400">
            <FolderOpen className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" /> Projekty
          </button>

          <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#0b0e14] border border-[#1e293b] min-w-0">
            <span
              className="text-xs font-mono text-slate-100 truncate max-w-[200px]"
              title={activeProject.name}
            >
              {activeProject.name}
            </span>
            {isDirty && (
              <span
                className="text-[10px] font-mono text-amber-400 shrink-0"
                title="Neuložené změny"
              >
                (neuloženo)
              </span>
            )}
            {projectAccess !== 'owner' && (
              <span className="text-[10px] text-sky-300 whitespace-nowrap">
                {projectAccess === 'reader' ? 'Pouze čtení' : 'Editor'}
              </span>
            )}
          </div>

          <select
            value={activeProject.deviceId}
            disabled={projectAccess === 'reader'}
            onChange={(e) => onSwitchDevice(e.target.value as DeviceId)}
            className="bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-xs font-mono text-sky-300 shrink-0"
            title="Změnit cílový obvod GAL / CPLD projektu"
          >
            <option value="GAL16V8D">GAL16V8 | DIP20</option>
            <option value="GAL20V8D">GAL20V8 | DIP24</option>
            <option value="GAL22V10D">GAL22V10 | DIP24</option>
            <option value="ATF1504AS">ATF1504AS | PLCC44</option>
            <option value="ATF1508AS">ATF1508AS | PLCC84</option>
          </select>

          <select
            value={
              supportedGrades.includes((activeProject.speedGrade ?? '-15') as never)
                ? activeProject.speedGrade ?? '-15'
                : (supportedGrades[0] ?? '-10')
            }
            disabled={projectAccess === 'reader'}
            onChange={(e) =>
              onChangeSpeedGrade(e.target.value as NonNullable<ProjectData['speedGrade']>)
            }
            className="bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-xs font-mono text-slate-300 shrink-0"
            title="Rychlostní stupeň obvodu (tPD / tCO / tSU)"
          >
            {supportedGrades.includes('-5') && <option value="-5">-5 (5 ns)</option>}
            {supportedGrades.includes('-7') && <option value="-7">-7 (7.5 ns)</option>}
            {supportedGrades.includes('-10') && <option value="-10">-10 (10 ns)</option>}
            {supportedGrades.includes('-15') && <option value="-15">-15 (15 ns)</option>}
            {supportedGrades.includes('-25') && <option value="-25">-25 (25 ns)</option>}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onManualSave}
            disabled={projectAccess === 'reader'}
            title={isDirty ? 'Uložit neuložené změny' : 'Projekt je uložen'}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs whitespace-nowrap shrink-0 ${
              isDirty
                ? 'border-amber-500/60 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 font-medium'
                : 'border-[#1e293b] bg-[#161c2a] hover:bg-[#1e293b] text-slate-200'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isDirty ? 'Uložit *' : 'Uložit'}</span>
          </button>

          {onShare && (
            <button type="button" onClick={onShare} className="flex items-center gap-1.5 rounded border border-[#334155] px-2.5 py-1 text-xs text-slate-200 hover:bg-[#1e293b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400">
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" /> Sdílet
            </button>
          )}
          {onAccount && (
            <button type="button" onClick={onAccount} className="flex items-center gap-1.5 rounded border border-[#334155] px-2.5 py-1 text-xs text-slate-200 hover:bg-[#1e293b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400">
              <Users className="h-3.5 w-3.5" aria-hidden="true" /> Účet a správa
            </button>
          )}

          <button
            type="button"
            onClick={onToggleAutosave}
            title="Zapnout nebo vypnout automatické ukládání projektu"
            className={`px-2 py-1 rounded border text-[11px] font-mono whitespace-nowrap shrink-0 transition-colors ${
              autosaveEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                : 'border-[#1e293b] bg-[#161c2a] text-slate-400 hover:text-slate-200'
            }`}
          >
            Auto-save: {autosaveEnabled ? 'ZAP' : 'VYP'}
          </button>

          <button
            type="button"
            onClick={onCompile}
            className="flex items-center gap-1.5 px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white whitespace-nowrap shrink-0"
          >
            <Hammer className="w-3.5 h-3.5" />
            <span>Compile</span>
          </button>

          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              title="Odhlásit se"
              aria-label="Odhlásit se"
              className="p-1.5 rounded border border-[#1e293b] bg-[#161c2a] text-slate-300 hover:bg-[#1e293b]"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="h-4 w-px bg-[#1e293b] mx-0.5" />

          <div className="flex items-center gap-2 text-xs font-mono tabular-nums whitespace-nowrap">
            {activeRefClock && (
              <span className="text-emerald-400">
                {String(activeRefClock.props.frequency ?? 4)}{' '}
                {String(activeRefClock.props.unit ?? 'MHz')}
              </span>
            )}
            {activeRefClock && <span className="text-slate-600">·</span>}
            <span className="text-slate-300">
              t = {snapshot ? formatTimePs(snapshot.timePs) : '0 ps'} · Cyc{' '}
              {snapshot?.cycleCount ?? 0}
            </span>
          </div>
        </div>
      </div>

      {/* ROW 2: Simulation Transport, Stepping, Batch Run & Simulation Mode */}
      <div className="min-h-[38px] px-3 py-1 bg-[#0e131e] flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={onStartRun}
            disabled={isRunning}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] disabled:opacity-40 border border-[#1e293b] text-xs text-emerald-400 whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run</span>
          </button>
          <button
            type="button"
            onClick={onPauseRun}
            disabled={!isRunning}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] disabled:opacity-40 border border-[#1e293b] text-xs text-amber-400 whitespace-nowrap shrink-0"
          >
            <Pause className="w-3.5 h-3.5" />
            <span>Pause</span>
          </button>
          <button
            type="button"
            onClick={() => onSimStep('reset')}
            title="Stop & Reset na t=0"
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-xs text-slate-300 whitespace-nowrap shrink-0"
          >
            <Square className="w-3 h-3" />
            <span>Stop</span>
          </button>
          <button
            type="button"
            onClick={() => onSimStep('reset')}
            title="Reset"
            className="p-1.5 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-slate-300 shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-[#1e293b] mx-1 shrink-0" />

          <button
            type="button"
            onClick={() => onSimStep('rising')}
            title="Krok na náběžnou hranu (Step Rising Edge)"
            className="px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-[11px] font-mono text-slate-200 whitespace-nowrap shrink-0"
          >
            Step ↑
          </button>
          <button
            type="button"
            onClick={() => onSimStep('falling')}
            title="Krok na sestupnou hranu (Step Falling Edge)"
            className="px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-[11px] font-mono text-slate-200 whitespace-nowrap shrink-0"
          >
            Step ↓
          </button>
          <button
            type="button"
            onClick={() => onSimStep('half')}
            title="Půlcyklus (Half Cycle)"
            className="px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-[11px] font-mono text-slate-200 whitespace-nowrap shrink-0"
          >
            1/2 Cyc
          </button>
          <button
            type="button"
            onClick={() => onSimStep('full')}
            title="Celý cyklus (Full Cycle)"
            className="px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-[11px] font-mono text-slate-200 whitespace-nowrap shrink-0"
          >
            1 Cyc
          </button>
          <button
            type="button"
            onClick={() => onSimStep('nextEvent')}
            title="Další diskrétní událost (Step Next Event)"
            className="px-2 py-1 rounded bg-[#161c2a] hover:bg-[#1e293b] border border-[#1e293b] text-[11px] font-mono text-slate-200 whitespace-nowrap shrink-0"
          >
            Event
          </button>

          <div className="h-4 w-px bg-[#1e293b] mx-1 shrink-0" />

          {/* Run N Cycles */}
          <div className="flex items-center border border-[#1e293b] rounded bg-[#0b0e14] shrink-0">
            <input
              type="number"
              min={1}
              max={10000}
              value={runCyclesCount}
              onChange={(e) => onChangeRunCyclesCount(Math.max(1, Number(e.target.value)))}
              className="w-12 px-1.5 py-0.5 text-[11px] font-mono tabular-nums bg-transparent text-slate-200 outline-none"
            />
            <button
              type="button"
              onClick={() => onSimStep('runN')}
              className="px-2 py-1 bg-[#161c2a] hover:bg-[#1e293b] border-l border-[#1e293b] text-[11px] text-slate-200 whitespace-nowrap"
            >
              Run N
            </button>
          </div>

          {/* Run Until Time (ns) */}
          <div className="flex items-center border border-[#1e293b] rounded bg-[#0b0e14] shrink-0">
            <input
              type="number"
              min={10}
              value={runUntilNs}
              onChange={(e) => onChangeRunUntilNs(Math.max(1, Number(e.target.value)))}
              className="w-16 px-1.5 py-0.5 text-[11px] font-mono tabular-nums bg-transparent text-slate-200 outline-none"
            />
            <button
              type="button"
              onClick={() => onSimStep('runUntil')}
              className="px-2 py-1 bg-[#161c2a] hover:bg-[#1e293b] border-l border-[#1e293b] text-[11px] text-slate-200 whitespace-nowrap"
            >
              Do ns
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            value={simRunSpeed}
            onChange={(e) =>
              onChangeSimRunSpeed(e.target.value as 'auto' | 'half_cycle' | 'fast')
            }
            className="bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-[11px] font-mono text-slate-200"
            title="Rychlost běhu Run (Auto = 1:1 reálný čas do 20 Hz, vyšší kmitočty půlcykly)"
          >
            <option value="auto">Run: Auto (1:1)</option>
            <option value="half_cycle">Run: Půlcykly</option>
            <option value="fast">Run: Rychle</option>
          </select>

          <select
            value={activeProject.simulationMode}
            onChange={(e) => onChangeSimulationMode(e.target.value as 'ideal' | 'timing')}
            className="bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-[11px] font-mono text-slate-200"
            title="Režim simulace"
          >
            <option value="ideal">Ideal Logic</option>
            <option value="timing">Timing ({activeProject.speedGrade ?? '-15'}ns)</option>
          </select>
        </div>
      </div>
    </header>
  );
};
