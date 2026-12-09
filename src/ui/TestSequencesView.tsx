import type {
  SimulationSnapshot,
  TestAssertion,
  TestStimulusStep,
  VirtualComponent,
} from '../core/types';
import { Plus, Trash2, Play, AlertTriangle, CheckCircle2 } from 'lucide-react';

interface TestSequencesViewProps {
  components: VirtualComponent[];
  steps: TestStimulusStep[];
  assertions: TestAssertion[];
  snapshot: SimulationSnapshot | null;
  onChangeSteps: (next: TestStimulusStep[]) => void;
  onChangeAssertions: (next: TestAssertion[]) => void;
  onRunSequence: (cycles: number) => void;
  onJumpToTime: (timePs: number) => void;
}

export function TestSequencesView({
  components,
  steps,
  assertions,
  snapshot,
  onChangeSteps,
  onChangeAssertions,
  onRunSequence,
  onJumpToTime,
}: TestSequencesViewProps) {
  const inputComponents = components.filter(
    (c) => c.type === 'switch' || c.type === 'hex_generator' || c.type === 'button' || c.type === 'constant'
  );

  const addStep = () => {
    const firstTarget = inputComponents[0]?.id ?? '';
    const lastCycle = steps.reduce((m, s) => Math.max(m, s.triggerValue), 0);
    onChangeSteps([
      ...steps,
      {
        id: `ts_${Date.now()}`,
        triggerType: 'cycle',
        triggerValue: lastCycle + 5,
        targetComponentId: firstTarget,
        value: '0',
        comment: '',
      },
    ]);
  };

  const addAssertion = () => {
    onChangeAssertions([
      ...assertions,
      {
        id: `as_${Date.now()}`,
        name: 'Nová kontrola',
        enabled: true,
        mode: 'settled',
        expression: '!(ROM_CS == 0 && RAM_CS == 0)',
      },
    ]);
  };

  const assertionViolations =
    snapshot?.violations.filter((v) => v.kind === 'assertion') ?? [];

  const maxStepCycle = steps.reduce(
    (max, s) => (s.triggerType === 'cycle' ? Math.max(max, s.triggerValue + 5) : max),
    40
  );

  return (
    <div className="h-full overflow-y-auto p-6 bg-[#0b0e14] text-slate-200">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1e293b] pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Testovací sekvence a Assertions
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Definujte změny vstupů podle čísla cyklu, času (ns) nebo hrany hodin a ověřte invarianty obvodu.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onRunSequence(maxStepCycle)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Spustit sekvenci ({maxStepCycle} cyklů)</span>
          </button>
        </div>

        {/* Stimulus Steps */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-200">Kroky testovací sekvence</h3>
            <button
              type="button"
              onClick={addStep}
              className="flex items-center gap-1 px-2.5 py-1 rounded border border-[#1e293b] bg-[#111622] hover:bg-[#1e293b] text-xs text-slate-200"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Přidat krok</span>
            </button>
          </div>

          <div className="border border-[#1e293b] rounded-md overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#111622] text-slate-400 border-b border-[#1e293b]">
                <tr>
                  <th className="px-3 py-2 font-medium">Spouštěč</th>
                  <th className="px-3 py-2 font-medium">Hodnota (cyklus / ns)</th>
                  <th className="px-3 py-2 font-medium">Cílový zdroj</th>
                  <th className="px-3 py-2 font-medium">Nastavit hodnotu</th>
                  <th className="px-3 py-2 font-medium">Poznámka</th>
                  <th className="px-3 py-2 font-medium w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141d2e]">
                {steps.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-center text-slate-500">
                      Žádné testovací kroky. Přidejte krok pro automatické řízení vstupů.
                    </td>
                  </tr>
                ) : (
                  steps.map((s) => (
                    <tr key={s.id} className="hover:bg-[#111622]/50">
                      <td className="px-3 py-1.5">
                        <select
                          value={s.triggerType}
                          onChange={(e) =>
                            onChangeSteps(
                              steps.map((x) =>
                                x.id === s.id
                                  ? { ...x, triggerType: e.target.value as TestStimulusStep['triggerType'] }
                                  : x
                              )
                            )
                          }
                          className="bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                        >
                          <option value="cycle">Cyklus</option>
                          <option value="time_ns">Čas (ns)</option>
                          <option value="rising_edge">Náběžná hrana</option>
                          <option value="falling_edge">Sestupná hrana</option>
                        </select>
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="number"
                          value={s.triggerValue}
                          onChange={(e) =>
                            onChangeSteps(
                              steps.map((x) =>
                                x.id === s.id
                                  ? { ...x, triggerValue: Number(e.target.value) }
                                  : x
                              )
                            )
                          }
                          className="w-24 bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <select
                          value={s.targetComponentId}
                          onChange={(e) =>
                            onChangeSteps(
                              steps.map((x) =>
                                x.id === s.id ? { ...x, targetComponentId: e.target.value } : x
                              )
                            )
                          }
                          className="bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200 font-mono"
                        >
                          {inputComponents.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label} ({c.type})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="text"
                          value={s.value}
                          onChange={(e) =>
                            onChangeSteps(
                              steps.map((x) =>
                                x.id === s.id ? { ...x, value: e.target.value } : x
                              )
                            )
                          }
                          className="w-28 bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-emerald-400 font-mono"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="text"
                          value={s.comment ?? ''}
                          onChange={(e) =>
                            onChangeSteps(
                              steps.map((x) =>
                                x.id === s.id ? { ...x, comment: e.target.value } : x
                              )
                            )
                          }
                          className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-300"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <button
                          type="button"
                          onClick={() => onChangeSteps(steps.filter((x) => x.id !== s.id))}
                          className="p-1 text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Assertions */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-200">
              Assertions (podmínky platnosti a breakpointy)
            </h3>
            <button
              type="button"
              onClick={addAssertion}
              className="flex items-center gap-1 px-2.5 py-1 rounded border border-[#1e293b] bg-[#111622] hover:bg-[#1e293b] text-xs text-slate-200"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Přidat assertion</span>
            </button>
          </div>

          <div className="border border-[#1e293b] rounded-md overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#111622] text-slate-400 border-b border-[#1e293b]">
                <tr>
                  <th className="px-3 py-2 font-medium w-14">Aktivní</th>
                  <th className="px-3 py-2 font-medium">Název</th>
                  <th className="px-3 py-2 font-medium">Kdy kontrolovat</th>
                  <th className="px-3 py-2 font-medium">Logický výraz</th>
                  <th className="px-3 py-2 font-medium">Stav</th>
                  <th className="px-3 py-2 font-medium w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141d2e]">
                {assertions.map((a) => {
                  const viol = assertionViolations.find((v) => v.assertionId === a.id);
                  return (
                    <tr key={a.id} className="hover:bg-[#111622]/50">
                      <td className="px-3 py-1.5">
                        <input
                          type="checkbox"
                          checked={a.enabled}
                          onChange={(e) =>
                            onChangeAssertions(
                              assertions.map((x) =>
                                x.id === a.id ? { ...x, enabled: e.target.checked } : x
                              )
                            )
                          }
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="text"
                          value={a.name}
                          onChange={(e) =>
                            onChangeAssertions(
                              assertions.map((x) =>
                                x.id === a.id ? { ...x, name: e.target.value } : x
                              )
                            )
                          }
                          className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-200"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <select
                          value={a.mode}
                          onChange={(e) =>
                            onChangeAssertions(
                              assertions.map((x) =>
                                x.id === a.id
                                  ? { ...x, mode: e.target.value as 'settled' | 'always' }
                                  : x
                              )
                            )
                          }
                          className="bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-slate-300 font-mono"
                        >
                          <option value="settled">Po ustálení</option>
                          <option value="always">Všechny události</option>
                        </select>
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          type="text"
                          value={a.expression}
                          onChange={(e) =>
                            onChangeAssertions(
                              assertions.map((x) =>
                                x.id === a.id ? { ...x, expression: e.target.value } : x
                              )
                            )
                          }
                          className="w-full bg-[#0b0e14] border border-[#1e293b] rounded px-2 py-1 text-sky-300 font-mono"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        {viol ? (
                          <button
                            type="button"
                            onClick={() => onJumpToTime(viol.timePs)}
                            className="flex items-center gap-1 text-rose-400 hover:underline font-mono"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Porušeno ({(viol.timePs / 1000).toFixed(1)} ns)</span>
                          </button>
                        ) : (
                          <span className="flex items-center gap-1 text-emerald-400 font-mono">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>OK</span>
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onChangeAssertions(assertions.filter((x) => x.id !== a.id))
                          }
                          className="p-1 text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
