import React from 'react';
import { getComponentPins } from '../../core/sim/components';
import { Cable, X } from 'lucide-react';
import type { CompiledGalModel, DeviceId, VirtualComponent } from '../../core/types';

export interface BulkWireRequest {
  pairs: Array<{
    from: { componentId: string; pinId: string };
    to: { componentId: string; pinId: string };
    wireName: string;
    bitIndex: number;
  }>;
  createBus: boolean;
  busName: string;
  addToAnalyzer: boolean;
}

interface BulkWireModalProps {
  components: VirtualComponent[];
  deviceId: DeviceId;
  compiledModel: CompiledGalModel | null;
  bulkSrcCompId: string;
  setBulkSrcCompId: (v: string) => void;
  bulkSrcPinId: string;
  setBulkSrcPinId: (v: string) => void;
  bulkTgtCompId: string;
  setBulkTgtCompId: (v: string) => void;
  bulkTgtPinId: string;
  setBulkTgtPinId: (v: string) => void;
  bulkCount: number;
  setBulkCount: (v: number) => void;
  bulkReverseTgt: boolean;
  setBulkReverseTgt: (v: boolean) => void;
  bulkPrefix: string;
  setBulkPrefix: (v: string) => void;
  bulkCreateBus: boolean;
  setBulkCreateBus: (v: boolean) => void;
  bulkBusName: string;
  setBulkBusName: (v: string) => void;
  bulkAddToAnalyzer: boolean;
  setBulkAddToAnalyzer: (v: boolean) => void;
  onClose: () => void;
  onAddBulkWires: (req: BulkWireRequest) => void;
}

export function BulkWireModal({
  components,
  deviceId,
  compiledModel,
  bulkSrcCompId,
  setBulkSrcCompId,
  bulkSrcPinId,
  setBulkSrcPinId,
  bulkTgtCompId,
  setBulkTgtCompId,
  bulkTgtPinId,
  setBulkTgtPinId,
  bulkCount,
  setBulkCount,
  bulkReverseTgt,
  setBulkReverseTgt,
  bulkPrefix,
  setBulkPrefix,
  bulkCreateBus,
  setBulkCreateBus,
  bulkBusName,
  setBulkBusName,
  bulkAddToAnalyzer,
  setBulkAddToAnalyzer,
  onClose,
  onAddBulkWires,
}: BulkWireModalProps) {
  const srcComp = components.find((c) => c.id === bulkSrcCompId) ?? components[0];
  const tgtComp = components.find((c) => c.id === bulkTgtCompId) ?? components[0];
  const srcPins = srcComp
    ? getComponentPins(srcComp, deviceId, compiledModel).filter((p) => p.direction !== 'power')
    : [];
  const tgtPins = tgtComp
    ? getComponentPins(tgtComp, deviceId, compiledModel).filter((p) => p.direction !== 'power')
    : [];

  const srcStartIdx = Math.max(
    0,
    srcPins.findIndex((p) => p.id === bulkSrcPinId)
  );
  const tgtStartIdx = Math.max(
    0,
    tgtPins.findIndex((p) => p.id === bulkTgtPinId)
  );

  const maxPossible = Math.max(
    0,
    Math.min(srcPins.length - srcStartIdx, tgtPins.length - tgtStartIdx)
  );
  const effCount = Math.max(0, Math.min(bulkCount, maxPossible));
  const srcSlice = srcPins.slice(srcStartIdx, srcStartIdx + effCount);
  const tgtSliceRaw = tgtPins.slice(tgtStartIdx, tgtStartIdx + effCount);
  const tgtSlice = bulkReverseTgt ? [...tgtSliceRaw].reverse() : tgtSliceRaw;

  const cleanPrefix = (bulkPrefix.trim() || 'NET').replace(/[^A-Za-z0-9_]/g, '_');

  const rawNums = srcSlice.map((sp) => {
    const m = sp.label.match(/(\d+)$/) ?? sp.id.match(/(\d+)$/);
    return m ? Number(m[1]) : null;
  });
  const validZeroBased =
    rawNums.every((n): n is number => n !== null) &&
    new Set(rawNums).size === srcSlice.length &&
    Math.min(...rawNums) === 0;

  const previewPairs = srcSlice.map((sp, i) => {
    const tp = tgtSlice[i];
    const bitIdx = validZeroBased ? (rawNums[i] as number) : i;
    return {
      fromPin: sp,
      toPin: tp,
      bitIndex: bitIdx,
      wireName: `${cleanPrefix}${bitIdx}`,
    };
  });

  const sameCompSamePin =
    srcComp && tgtComp && srcComp.id === tgtComp.id && bulkSrcPinId === bulkTgtPinId;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-[#111622] border border-[#2d3a54] rounded-lg p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cable className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Hromadné propojení pinů (sběrnice)
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-100 hover:bg-[#1e293b]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-slate-400">Zdrojová součástka</span>
            <select
              value={srcComp?.id ?? ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setBulkSrcCompId(nextId);
                const c = components.find((item) => item.id === nextId);
                const pins = c
                  ? getComponentPins(c, deviceId, compiledModel).filter(
                      (p) => p.direction !== 'power'
                    )
                  : [];
                setBulkSrcPinId(pins[0]?.id ?? '');
              }}
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200"
            >
              {components.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({c.type})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-400">Počáteční zdrojový pin</span>
            <select
              value={srcPins[srcStartIdx]?.id ?? ''}
              onChange={(e) => setBulkSrcPinId(e.target.value)}
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200"
            >
              {srcPins.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id} · {p.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-400">Cílová součástka</span>
            <select
              value={tgtComp?.id ?? ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setBulkTgtCompId(nextId);
                const c = components.find((item) => item.id === nextId);
                const pins = c
                  ? getComponentPins(c, deviceId, compiledModel).filter(
                      (p) => p.direction !== 'power'
                    )
                  : [];
                setBulkTgtPinId(pins[0]?.id ?? '');
              }}
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200"
            >
              {components.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({c.type})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-slate-400">Počáteční cílový pin</span>
            <select
              value={tgtPins[tgtStartIdx]?.id ?? ''}
              onChange={(e) => setBulkTgtPinId(e.target.value)}
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200"
            >
              {tgtPins.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id} · {p.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-3 gap-3 items-end">
          <label className="space-y-1">
            <span className="text-slate-400">Počet vodičů (max {maxPossible})</span>
            <input
              type="number"
              min={1}
              max={Math.max(1, maxPossible)}
              value={bulkCount}
              onChange={(e) => setBulkCount(Math.max(1, Math.min(16, Number(e.target.value) || 1)))}
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200 tabular-nums"
            />
          </label>

          <label className="space-y-1">
            <span className="text-slate-400">Prefix signálů</span>
            <input
              type="text"
              value={bulkPrefix}
              onChange={(e) => setBulkPrefix(e.target.value)}
              className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1.5 font-mono text-slate-200"
            />
          </label>

          <label className="flex items-center gap-2 py-1.5 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={bulkReverseTgt}
              onChange={(e) => setBulkReverseTgt(e.target.checked)}
              className="accent-sky-500"
            />
            <span>Obrátit cílové piny</span>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3 items-center bg-[#0b0e14] border border-[#1e293b] rounded p-2.5">
          <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={bulkCreateBus}
              onChange={(e) => setBulkCreateBus(e.target.checked)}
              className="accent-sky-500"
            />
            <span>Vytvořit sběrnici (Bus)</span>
          </label>
          {bulkCreateBus && (
            <input
              type="text"
              value={bulkBusName}
              onChange={(e) => setBulkBusName(e.target.value)}
              placeholder="Název sběrnice"
              className="bg-[#111622] border border-[#1e293b] rounded px-2 py-1 font-mono text-slate-200"
            />
          )}
          <label className="flex items-center gap-2 text-slate-300 cursor-pointer col-span-2">
            <input
              type="checkbox"
              checked={bulkAddToAnalyzer}
              onChange={(e) => setBulkAddToAnalyzer(e.target.checked)}
              className="accent-sky-500"
            />
            <span>Přidat do Logic Analyzeru</span>
          </label>
        </div>

        <div className="space-y-1">
          <div className="text-[11px] text-slate-400">
            Náhled propojení ({previewPairs.length} vodičů):
          </div>
          <div className="max-h-36 overflow-y-auto bg-[#0b0e14] border border-[#1e293b] rounded p-2 font-mono text-[11px] space-y-0.5 tabular-nums">
            {previewPairs.length === 0 ? (
              <div className="text-slate-500">
                Nedostatečný počet dostupných pinů od zvolené pozice.
              </div>
            ) : (
              previewPairs.map((pair, idx) => (
                <div key={idx} className="flex items-center justify-between text-slate-300">
                  <span>
                    {srcComp?.label}.{pair.fromPin.label} ({pair.fromPin.id})
                  </span>
                  <span className="text-sky-400">── {pair.wireName} ──▶</span>
                  <span>
                    {tgtComp?.label}.{pair.toPin.label} ({pair.toPin.id})
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded border border-[#1e293b] text-slate-300 hover:bg-[#1e293b]"
          >
            Zrušit
          </button>
          <button
            type="button"
            disabled={previewPairs.length === 0 || Boolean(sameCompSamePin)}
            onClick={() => {
              if (!srcComp || !tgtComp || previewPairs.length === 0) return;
              onAddBulkWires({
                pairs: previewPairs.map((p) => ({
                  from: { componentId: srcComp.id, pinId: p.fromPin.id },
                  to: { componentId: tgtComp.id, pinId: p.toPin.id },
                  wireName: p.wireName,
                  bitIndex: p.bitIndex,
                })),
                createBus: bulkCreateBus,
                busName: bulkBusName.trim().replace(/\s+/g, '_') || 'DATA_BUS',
                addToAnalyzer: bulkAddToAnalyzer,
              });
              onClose();
            }}
            className="px-4 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-medium"
          >
            Propojit ({previewPairs.length})
          </button>
        </div>
      </div>
    </div>
  );
}
