import { getDeviceProfile } from '../core/devices/profiles';
import { ComponentPropsEditor } from './inspector/ComponentPropsEditor';
import { DeviceSummaryCard } from './inspector/DeviceSummaryCard';
import { WirePropsEditor } from './inspector/WirePropsEditor';
import type {
  BusDefinition,
  CompilationOutput,
  DeviceId,
  VirtualComponent,
  Wire,
} from '../core/types';

interface PropertyInspectorProps {
  deviceId: DeviceId;
  speedGrade?: string;
  compilation: CompilationOutput | null;
  selectedComponent: VirtualComponent | null;
  selectedWire: Wire | null;
  buses: BusDefinition[];
  onUpdateComponent: (id: string, patch: Partial<VirtualComponent>) => void;
  onUpdateWire: (id: string, patch: Partial<Wire>) => void;
  onAssignWireToBus: (wireName: string, busName: string, bitIndex: number) => void;
  onSwitchProjectDevice?: (target: DeviceId) => void;
  onChangeHexValue?: (compId: string, hexStr: string) => void;
  onToggleDipBit?: (compId: string, bitIndex: number, val: '0' | '1') => void;
}

export function PropertyInspector({
  deviceId,
  speedGrade,
  compilation,
  selectedComponent,
  selectedWire,
  buses,
  onUpdateComponent,
  onUpdateWire,
  onAssignWireToBus,
  onSwitchProjectDevice,
  onChangeHexValue,
  onToggleDipBit,
}: PropertyInspectorProps) {
  const profile = getDeviceProfile(deviceId, speedGrade);

  return (
    <div className="h-full flex flex-col bg-[#0d111a] border-l border-[#1e293b] text-xs overflow-y-auto">
      <div className="px-3 py-2 border-b border-[#1e293b] bg-[#111622] font-semibold text-slate-200">
        Inspektor vlastností a čipu
      </div>

      {selectedComponent ? (
        <ComponentPropsEditor
          selectedComponent={selectedComponent}
          deviceId={deviceId}
          speedGrade={speedGrade}
          onUpdateComponent={onUpdateComponent}
          onSwitchProjectDevice={onSwitchProjectDevice}
          onChangeHexValue={onChangeHexValue}
          onToggleDipBit={onToggleDipBit}
        />
      ) : selectedWire ? (
        <WirePropsEditor
          selectedWire={selectedWire}
          buses={buses}
          onUpdateWire={onUpdateWire}
          onAssignWireToBus={onAssignWireToBus}
        />
      ) : (
        <div className="p-3 text-slate-500 border-b border-[#1e293b]">
          Klikněte na součástku nebo vodič ve schématu pro úpravu vlastností.
        </div>
      )}

      <DeviceSummaryCard profile={profile} deviceId={deviceId} compilation={compilation} />
    </div>
  );
}
