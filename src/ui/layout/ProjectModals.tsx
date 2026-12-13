import React from 'react';
import { getDeviceProfile } from '../../core/devices/profiles';
import type { DeviceId, ProjectData } from '../../core/types';

interface NewProjectModalProps {
  open: boolean;
  name: string;
  deviceId: DeviceId;
  speedGrade: NonNullable<ProjectData['speedGrade']>;
  onChangeName: (name: string) => void;
  onChangeDevice: (deviceId: DeviceId) => void;
  onChangeSpeedGrade: (grade: NonNullable<ProjectData['speedGrade']>) => void;
  onClose: () => void;
  onCreate: () => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  open,
  name,
  deviceId,
  speedGrade,
  onChangeName,
  onChangeDevice,
  onChangeSpeedGrade,
  onClose,
  onCreate,
}) => {
  if (!open) return null;
  const supported = getDeviceProfile(deviceId).supportedSpeedGrades ?? [
    '-5',
    '-7',
    '-10',
    '-15',
    '-25',
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#111622] border border-[#2d3a54] rounded-lg p-5 space-y-4">
        <h3 className="text-base font-semibold text-slate-100">Nový projekt GAL Studio</h3>
        <label className="block space-y-1 text-xs">
          <span className="text-slate-400">Název projektu</span>
          <input
            type="text"
            value={name}
            onChange={(e) => onChangeName(e.target.value)}
            className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-3 py-2 text-slate-100"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-slate-400">Cílový programovatelný obvod</span>
          <select
            value={deviceId}
            onChange={(e) => {
              const nextDev = e.target.value as DeviceId;
              onChangeDevice(nextDev);
              const nextProf = getDeviceProfile(nextDev);
              if (!nextProf.supportedSpeedGrades?.includes(speedGrade)) {
                onChangeSpeedGrade(nextProf.isCpld ? '-10' : '-15');
              }
            }}
            className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-3 py-2 text-slate-100 font-mono"
          >
            <option value="GAL16V8D">GAL16V8D (DIP20, 8 OLMC)</option>
            <option value="GAL20V8D">GAL20V8D (DIP24, 8 OLMC)</option>
            <option value="GAL22V10D">GAL22V10D (DIP24, 10 OLMC, AR/SP)</option>
            <option value="ATF1504AS">ATF1504AS (PLCC44, 64 MC, 4 LAB, NODE)</option>
            <option value="ATF1508AS">ATF1508AS (PLCC84, 128 MC, 8 LAB, NODE)</option>
          </select>
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-slate-400">Rychlostní stupeň (Speed Grade)</span>
          <select
            value={speedGrade}
            onChange={(e) =>
              onChangeSpeedGrade(e.target.value as NonNullable<ProjectData['speedGrade']>)
            }
            className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-3 py-2 text-slate-100 font-mono"
          >
            {supported.includes('-5') && (
              <option value="-5">-5 (5 ns — Ultrafast)</option>
            )}
            <option value="-7">-7 (7.5 ns — Fast)</option>
            <option value="-10">-10 (10 ns — Medium)</option>
            <option value="-15">-15 (15 ns — Standard)</option>
            <option value="-25">-25 (25 ns — Slow)</option>
          </select>
        </label>
        <div className="flex justify-end gap-2 pt-2 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded border border-[#1e293b] text-slate-300 hover:bg-[#1e293b]"
          >
            Zrušit
          </button>
          <button
            type="button"
            onClick={onCreate}
            className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
          >
            Vytvořit projekt
          </button>
        </div>
      </div>
    </div>
  );
};

interface DeviceMigrationModalProps {
  modal: { target: DeviceId; issues: string[] } | null;
  currentDeviceId: DeviceId;
  onCancel: () => void;
  onConfirm: (mode: 'keep_cupl_strip_bad_wires' | 'reset_to_template') => void;
}

export const DeviceMigrationModal: React.FC<DeviceMigrationModalProps> = ({
  modal,
  currentDeviceId,
  onCancel,
  onConfirm,
}) => {
  if (!modal) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-[#111622] border border-amber-500/40 rounded-lg p-5 space-y-3">
        <h3 className="text-base font-semibold text-amber-300">
          Změna obvodu projektu na {modal.target}
        </h3>
        <p className="text-xs text-slate-300">
          GAL Studio neprovádí tiché přemapování pinů ani rovnic. Následující položky vyžadují úpravu pro nový obvod:
        </p>
        <ul className="list-disc pl-4 space-y-1 text-xs text-rose-200 font-mono max-h-40 overflow-y-auto">
          {modal.issues.map((err, i) => (
            <li key={i}>{err}</li>
          ))}
        </ul>
        <div className="flex flex-wrap justify-end gap-2 pt-2 text-xs">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded border border-[#1e293b] text-slate-300 hover:bg-[#1e293b]"
          >
            Zrušit (ponechat {currentDeviceId})
          </button>
          <button
            type="button"
            onClick={() => onConfirm('keep_cupl_strip_bad_wires')}
            className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium"
          >
            Přepnout a odpojit neplatné piny
          </button>
          <button
            type="button"
            onClick={() => onConfirm('reset_to_template')}
            className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-medium"
          >
            Přepnout s čistou šablonou {modal.target}
          </button>
        </div>
      </div>
    </div>
  );
};

interface UnsavedSwitchModalProps {
  pendingProject: ProjectData | null;
  activeProjectName: string;
  onCancel: () => void;
  onDiscard: () => void;
  onSaveAndSwitch: () => void;
}

export const UnsavedSwitchModal: React.FC<UnsavedSwitchModalProps> = ({
  pendingProject,
  activeProjectName,
  onCancel,
  onDiscard,
  onSaveAndSwitch,
}) => {
  if (!pendingProject) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#111622] border border-amber-500/40 rounded-lg p-5 space-y-3">
        <h3 className="text-base font-semibold text-amber-300">
          Neuložené změny v projektu
        </h3>
        <p className="text-xs text-slate-300">
          Automatické ukládání je vypnuto a v projektu{' '}
          <span className="font-mono text-slate-100">{activeProjectName}</span> máte neuložené úpravy.
        </p>
        <div className="flex flex-wrap justify-end gap-2 pt-2 text-xs">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded border border-[#1e293b] text-slate-300 hover:bg-[#1e293b]"
          >
            Zrušit
          </button>
          <button
            type="button"
            onClick={onDiscard}
            className="px-3 py-1.5 rounded bg-rose-600/80 hover:bg-rose-500 text-white"
          >
            Zahodit změny
          </button>
          <button
            type="button"
            onClick={onSaveAndSwitch}
            className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
          >
            Uložit a přepnout
          </button>
        </div>
      </div>
    </div>
  );
};
