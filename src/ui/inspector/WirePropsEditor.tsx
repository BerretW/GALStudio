import type { BusDefinition, Wire } from '../../core/types';

interface WirePropsEditorProps {
  selectedWire: Wire;
  buses: BusDefinition[];
  onUpdateWire: (id: string, patch: Partial<Wire>) => void;
  onAssignWireToBus: (wireName: string, busName: string, bitIndex: number) => void;
}

export function WirePropsEditor({
  selectedWire,
  buses,
  onUpdateWire,
  onAssignWireToBus,
}: WirePropsEditorProps) {
  return (
    <div className="p-3 space-y-3 border-b border-[#1e293b]">
      <div className="text-[11px] font-mono text-emerald-400">Vodič</div>
      <label className="block space-y-1">
        <span className="text-slate-400">Název signálu / sítě</span>
        <input
          type="text"
          value={selectedWire.name}
          onChange={(e) => onUpdateWire(selectedWire.id, { name: e.target.value })}
          className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
        />
      </label>
      <div className="text-[11px] text-slate-400 font-mono">
        {selectedWire.from.componentId}:{selectedWire.from.pinId} → {selectedWire.to.componentId}:
        {selectedWire.to.pinId}
      </div>
      {buses.length > 0 && (
        <div className="space-y-1">
          <span className="text-slate-400">Přiřadit do sběrnice</span>
          <div className="flex gap-1.5">
            <select
              id="wire-bus-select"
              defaultValue={buses[0].name}
              className="flex-1 bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
            >
              {buses.map((b) => (
                <option key={b.id} value={b.name}>
                  {b.name}
                </option>
              ))}
            </select>
            <input
              id="wire-bus-bit"
              type="number"
              min={0}
              max={15}
              defaultValue={0}
              className="w-12 bg-[#0b0e14] border border-[#1e293b] rounded px-1.5 py-1 text-slate-200 font-mono"
            />
            <button
              type="button"
              onClick={() => {
                const bEl = document.getElementById('wire-bus-select') as HTMLSelectElement | null;
                const bitEl = document.getElementById('wire-bus-bit') as HTMLInputElement | null;
                if (bEl && bitEl) {
                  onAssignWireToBus(selectedWire.name, bEl.value, Number(bitEl.value));
                }
              }}
              className="px-2 py-1 rounded bg-[#1e293b] hover:bg-[#334155] text-slate-200"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
