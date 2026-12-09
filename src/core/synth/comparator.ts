import { getComponentPins } from '../sim/components';
import { DigitalSimulationEngine } from '../sim/engine';
import type {
  ComparisonReport,
  ComparisonVectorResult,
  DeviceId,
  LogicTransition,
  LogicValue,
  SynthesisResult,
  VirtualComponent,
  Wire,
} from '../types';

const STEP_WINDOW_PS = 200_000; // 200 ns window per vector in timing comparison

function findBoundaryNetMap(
  components: VirtualComponent[],
  wires: Wire[],
  deviceId: DeviceId
): Map<string, string[]> {
  // Returns netRoot -> array of `${compId}:${pinId}`
  const parent = new Map<string, string>();
  for (const c of components) {
    for (const p of getComponentPins(c, deviceId, null)) {
      const k = `${c.id}:${p.id}`;
      parent.set(k, k);
    }
  }
  const find = (x: string): string => {
    if (!parent.has(x)) parent.set(x, x);
    let cur = x;
    while (parent.get(cur) !== cur) cur = parent.get(cur)!;
    return cur;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };
  for (const w of wires) {
    union(`${w.from.componentId}:${w.from.pinId}`, `${w.to.componentId}:${w.to.pinId}`);
  }
  const groups = new Map<string, string[]>();
  for (const k of parent.keys()) {
    const r = find(k);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(k);
  }
  const epToGroup = new Map<string, string[]>();
  for (const members of groups.values()) {
    for (const m of members) {
      epToGroup.set(m, members);
    }
  }
  return epToGroup;
}

function generateInputVectors(
  inputNames: string[],
  clockName: string | null,
  customVectors?: Array<Record<string, LogicValue>>
): Array<Record<string, LogicValue>> {
  if (customVectors && customVectors.length > 0) {
    return customVectors;
  }

  if (clockName) {
    // Generate deterministic sequential clock + data sequence
    const vecs: Array<Record<string, LogicValue>> = [];
    const totalCycles = Math.min(16, Math.max(8, inputNames.length * 4));
    for (let c = 0; c < totalCycles; c++) {
      const dataRow: Record<string, LogicValue> = {};
      for (let i = 0; i < inputNames.length; i++) {
        dataRow[inputNames[i]] = ((c >> (i % 4)) & 1) === 1 ? '1' : '0';
      }
      vecs.push({ ...dataRow, [clockName]: '0' });
      vecs.push({ ...dataRow, [clockName]: '1' });
    }
    return vecs;
  }

  // Combinational vectors
  if (inputNames.length === 0) {
    return [{}];
  }
  if (inputNames.length <= 5) {
    // Exhaustive Gray-code order so every single input bit transition is cleanly timed
    const count = 1 << inputNames.length;
    const vecs: Array<Record<string, LogicValue>> = [];
    for (let g = 0; g < count; g++) {
      const gray = g ^ (g >> 1);
      const row: Record<string, LogicValue> = {};
      for (let i = 0; i < inputNames.length; i++) {
        row[inputNames[i]] = ((gray >> i) & 1) === 1 ? '1' : '0';
      }
      vecs.push(row);
    }
    return vecs;
  }

  // Larger input counts (e.g. 74HCT688 17 inputs): deterministic corner & pairwise coverage (24 vectors)
  const vecs: Array<Record<string, LogicValue>> = [];
  const makeFilled = (fn: (idx: number) => LogicValue) => {
    const row: Record<string, LogicValue> = {};
    for (let i = 0; i < inputNames.length; i++) row[inputNames[i]] = fn(i);
    return row;
  };
  // Enable/all-zeros & equal pairs (useful for comparators where even/odd indices form pairs after enable pin 0)
  vecs.push(makeFilled(() => '0'));
  vecs.push(makeFilled((i) => (i === 0 ? '0' : '1')));
  vecs.push(makeFilled((i) => (i === 0 ? '1' : '0')));
  vecs.push(makeFilled(() => '1'));
  vecs.push(makeFilled((i) => (i % 2 === 0 ? '0' : '1')));
  vecs.push(makeFilled((i) => (i % 2 === 1 ? '0' : '1')));
  // Equal adjacent pairs (e.g. /G=0 and P_k == Q_k)
  vecs.push(makeFilled((i) => (i === 0 ? '0' : Math.floor((i - 1) / 2) % 2 === 0 ? '1' : '0')));
  vecs.push(makeFilled((i) => (i === 0 ? '0' : Math.floor((i - 1) / 2) % 2 === 1 ? '1' : '0')));
  // Walking single-bit changes from all-zero (with pin 0 = '0')
  for (let bit = 0; bit < Math.min(16, inputNames.length); bit++) {
    vecs.push(makeFilled((i) => (i === bit ? '1' : '0')));
  }
  return vecs;
}

function measureTransitionDelayPs(
  history: LogicTransition[] | undefined,
  tStartPs: number,
  tEndPs: number
): number | null {
  if (!history || history.length === 0) return null;
  let lastT: number | null = null;
  for (const tr of history) {
    if (tr.timePs >= tStartPs && tr.timePs <= tEndPs) {
      lastT = tr.timePs;
    }
  }
  return lastT !== null ? lastT - tStartPs : null;
}

export function compareOriginalVsSynthesized(params: {
  synthResult: SynthesisResult;
  components: VirtualComponent[];
  wires: Wire[];
  customInputVectors?: Array<Record<string, LogicValue>>;
}): ComparisonReport {
  const { synthResult, components, wires, customInputVectors } = params;
  const compiledModel = synthResult.compilation?.compiledModel;
  if (!synthResult.success || !compiledModel) {
    return {
      targetDeviceId: synthResult.targetDeviceId,
      totalVectors: 0,
      functionalMatch: false,
      functionalMatchesCount: 0,
      timingMatch: false,
      timingMatchesCount: 0,
      maxOriginalDelayPs: 0,
      maxSynthDelayPs: 0,
      vectors: [],
      summary: 'Nelze porovnat: syntéza do GAL neproběhla úspěšně.',
    };
  }

  const selectedSet = new Set(synthResult.selectedComponentIds);
  const selectedComps = components
    .filter((c) => selectedSet.has(c.id))
    .map((c) => ({ ...c, props: { ...c.props } }));

  // Include external 'constant' components wired to selected components so fixed 0/1 ties remain driven
  const constIds = new Set<string>();
  for (const w of wires) {
    const fComp = components.find((c) => c.id === w.from.componentId);
    const tComp = components.find((c) => c.id === w.to.componentId);
    if (fComp?.type === 'constant' && selectedSet.has(w.to.componentId)) constIds.add(fComp.id);
    if (tComp?.type === 'constant' && selectedSet.has(w.from.componentId)) constIds.add(tComp.id);
  }
  const origConstComps = components
    .filter((c) => constIds.has(c.id))
    .map((c) => ({ ...c, props: { ...c.props } }));

  const internalWires = wires
    .filter(
      (w) =>
        (selectedSet.has(w.from.componentId) && selectedSet.has(w.to.componentId)) ||
        (constIds.has(w.from.componentId) && selectedSet.has(w.to.componentId)) ||
        (selectedSet.has(w.from.componentId) && constIds.has(w.to.componentId))
    )
    .map((w) => ({ ...w, from: { ...w.from }, to: { ...w.to } }));

  const epToGroup = findBoundaryNetMap(components, wires, synthResult.targetDeviceId);

  const inputPins = synthResult.boundaryPins.filter(
    (bp) => bp.direction === 'input' || bp.direction === 'clock'
  );
  const outputPins = synthResult.boundaryPins.filter((bp) => bp.direction === 'output');

  // Testbench 1: Original Subgraph
  const origComps: VirtualComponent[] = [...selectedComps, ...origConstComps];
  const origWires: Wire[] = [...internalWires];
  let wIdx = 0;

  for (const bp of inputPins) {
    const swId = `tb_in_${bp.signalName}`;
    origComps.push({
      id: swId,
      type: 'switch',
      label: bp.signalName,
      x: 0,
      y: 0,
      props: { value: '0', allowZ: false },
    });
    const group = epToGroup.get(`${bp.externalEndpoint.componentId}:${bp.externalEndpoint.pinId}`) ?? [];
    for (const epStr of group) {
      const [componentId, pinId] = epStr.split(':');
      if (!selectedSet.has(componentId)) continue;
      const pins = getComponentPins(
        selectedComps.find((c) => c.id === componentId)!,
        synthResult.targetDeviceId,
        null
      );
      const pinDef = pins.find((p) => p.id === pinId);
      if (pinDef?.direction === 'input') {
        origWires.push({
          id: `tb_w_${wIdx++}`,
          name: bp.signalName,
          from: { componentId: swId, pinId: 'OUT' },
          to: { componentId, pinId },
        });
      }
    }
  }

  for (const bp of outputPins) {
    if (!bp.originalOutputEndpoint) continue;
    const probeId = `tb_out_${bp.signalName}`;
    origComps.push({
      id: probeId,
      type: 'logic_probe',
      label: bp.signalName,
      x: 0,
      y: 0,
      props: {},
    });
    origWires.push({
      id: `tb_w_${wIdx++}`,
      name: `OUT_${bp.signalName}`,
      from: { ...bp.originalOutputEndpoint },
      to: { componentId: probeId, pinId: 'IN' },
    });
  }

  // Testbench 2: Synthesized GAL
  const synthComps: VirtualComponent[] = [
    {
      id: 'tb_synth_gal',
      type: 'gal_chip',
      label: synthResult.targetDeviceId,
      x: 0,
      y: 0,
      props: { deviceId: synthResult.targetDeviceId, compiledModel },
    },
  ];
  const synthWires: Wire[] = [];
  let swIdx = 0;

  for (const bp of inputPins) {
    const swId = `tb_in_${bp.signalName}`;
    synthComps.push({
      id: swId,
      type: 'switch',
      label: bp.signalName,
      x: 0,
      y: 0,
      props: { value: '0', allowZ: false },
    });
    synthWires.push({
      id: `tb_sw_${swIdx++}`,
      name: bp.signalName,
      from: { componentId: swId, pinId: 'OUT' },
      to: { componentId: 'tb_synth_gal', pinId: String(bp.pin) },
    });
  }

  for (const bp of outputPins) {
    const probeId = `tb_out_${bp.signalName}`;
    synthComps.push({
      id: probeId,
      type: 'logic_probe',
      label: bp.signalName,
      x: 0,
      y: 0,
      props: {},
    });
    synthWires.push({
      id: `tb_sw_${swIdx++}`,
      name: `OUT_${bp.signalName}`,
      from: { componentId: 'tb_synth_gal', pinId: String(bp.pin) },
      to: { componentId: probeId, pinId: 'IN' },
    });
  }

  // GAL16V8D Registered mode uses Pin 11 as global active-low /OE: tie to GND ('0') if not explicitly wired
  if (
    synthResult.targetDeviceId === 'GAL16V8D' &&
    compiledModel.globalMode === 'registered' &&
    !inputPins.some((bp) => bp.pin === 11)
  ) {
    synthComps.push({
      id: 'tb_oe_gnd',
      type: 'constant',
      label: 'OE_GND',
      x: 0,
      y: 0,
      props: { value: '0' },
    });
    synthWires.push({
      id: `tb_sw_${swIdx++}`,
      name: 'OE_N',
      from: { componentId: 'tb_oe_gnd', pinId: 'OUT' },
      to: { componentId: 'tb_synth_gal', pinId: '11' },
    });
  }

  const origIdeal = new DigitalSimulationEngine({
    deviceId: synthResult.targetDeviceId,
    compiledModel: null,
    components: origComps.map((c) => ({ ...c, props: { ...c.props } })),
    wires: origWires,
    buses: [],
    mode: 'ideal',
    referenceClockId: null,
    testSteps: [],
    assertions: [],
  });

  const synthIdeal = new DigitalSimulationEngine({
    deviceId: synthResult.targetDeviceId,
    compiledModel,
    components: synthComps.map((c) => ({ ...c, props: { ...c.props } })),
    wires: synthWires,
    buses: [],
    mode: 'ideal',
    referenceClockId: null,
    testSteps: [],
    assertions: [],
  });

  const origTiming = new DigitalSimulationEngine({
    deviceId: synthResult.targetDeviceId,
    compiledModel: null,
    components: origComps.map((c) => ({ ...c, props: { ...c.props } })),
    wires: origWires,
    buses: [],
    mode: 'timing',
    referenceClockId: null,
    testSteps: [],
    assertions: [],
  });

  const synthTiming = new DigitalSimulationEngine({
    deviceId: synthResult.targetDeviceId,
    compiledModel,
    components: synthComps.map((c) => ({ ...c, props: { ...c.props } })),
    wires: synthWires,
    buses: [],
    mode: 'timing',
    referenceClockId: null,
    testSteps: [],
    assertions: [],
  });

  const clockPin = inputPins.find((bp) => bp.direction === 'clock') ?? null;
  const dataNames = inputPins.filter((bp) => bp.direction === 'input').map((bp) => bp.signalName);
  const vectors = generateInputVectors(dataNames, clockPin?.signalName ?? null, customInputVectors);

  const vectorResults: ComparisonVectorResult[] = [];
  let functionalMatchesCount = 0;
  let timingMatchesCount = 0;
  let maxOriginalDelayPs = 0;
  let maxSynthDelayPs = 0;

  for (let i = 0; i < vectors.length; i++) {
    const vec = vectors[i];
    const tStartPs = (i + 1) * STEP_WINDOW_PS;
    const tEndPs = tStartPs + STEP_WINDOW_PS - 5_000;

    // Advance timing engines cleanly to vector start time
    origTiming.runUntilTime(tStartPs);
    synthTiming.runUntilTime(tStartPs);

    // Apply identical inputs to all 4 engines
    for (const [sigName, val] of Object.entries(vec)) {
      const swId = `tb_in_${sigName}`;
      origIdeal.setSwitchValue(swId, val, false);
      synthIdeal.setSwitchValue(swId, val, false);
      origTiming.setSwitchValue(swId, val, false);
      synthTiming.setSwitchValue(swId, val, false);
    }

    // Let timing propagation settle inside window
    origTiming.runUntilTime(tEndPs);
    synthTiming.runUntilTime(tEndPs);

    const snapOrigIdeal = origIdeal.getSnapshot();
    const snapSynthIdeal = synthIdeal.getSnapshot();
    const snapOrigTiming = origTiming.getSnapshot();
    const snapSynthTiming = synthTiming.getSnapshot();

    const rowOutputs: ComparisonVectorResult['outputs'] = [];
    let vecFuncMatch = true;
    let vecTimeMatch = true;

    for (const bp of outputPins) {
      const probePinKey = `tb_out_${bp.signalName}:IN`;
      const probeNetName = `OUT_${bp.signalName}`;
      const oIdeal = snapOrigIdeal.pinStates[probePinKey] ?? 'X';
      const sIdeal = snapSynthIdeal.pinStates[probePinKey] ?? 'X';
      const funcEq = oIdeal === sIdeal;
      if (!funcEq) vecFuncMatch = false;

      const oTiming = snapOrigTiming.pinStates[probePinKey] ?? 'X';
      const sTiming = snapSynthTiming.pinStates[probePinKey] ?? 'X';
      const oDelay = measureTransitionDelayPs(snapOrigTiming.history[probeNetName], tStartPs, tEndPs);
      const sDelay = measureTransitionDelayPs(snapSynthTiming.history[probeNetName], tStartPs, tEndPs);

      if (oDelay !== null && oDelay > maxOriginalDelayPs) maxOriginalDelayPs = oDelay;
      if (sDelay !== null && sDelay > maxSynthDelayPs) maxSynthDelayPs = sDelay;

      let timeEq = oTiming === sTiming;
      if (timeEq) {
        if (oDelay !== null && sDelay !== null) {
          timeEq = Math.abs(oDelay - sDelay) <= 1000; // 1 ns tolerance
        } else if (oDelay !== null || sDelay !== null) {
          timeEq = false;
        }
      }
      if (!timeEq) vecTimeMatch = false;

      rowOutputs.push({
        signalName: bp.signalName,
        originalIdeal: oIdeal,
        synthIdeal: sIdeal,
        functionalEqual: funcEq,
        originalTiming: oTiming,
        synthTiming: sTiming,
        originalDelayPs: oDelay,
        synthDelayPs: sDelay,
        timingEqual: timeEq,
      });
    }

    if (vecFuncMatch) functionalMatchesCount++;
    if (vecTimeMatch) timingMatchesCount++;

    vectorResults.push({
      index: i,
      timePs: tStartPs,
      inputs: vec,
      outputs: rowOutputs,
    });
  }

  const functionalMatch = functionalMatchesCount === vectorResults.length;
  const timingMatch = timingMatchesCount === vectorResults.length;

  let summary = '';
  if (functionalMatch && timingMatch) {
    summary = `Plná shoda: funkčně i časově ekvivalentní na všech ${vectorResults.length} vektorech.`;
  } else if (functionalMatch && !timingMatch) {
    summary = `Funkční shoda (${functionalMatchesCount}/${vectorResults.length}), ale rozdílné časování (původní max ${(maxOriginalDelayPs / 1000).toFixed(1)} ns vs. ${synthResult.targetDeviceId} ${(maxSynthDelayPs / 1000).toFixed(1)} ns).`;
  } else {
    summary = `Funkční neshoda (${functionalMatchesCount}/${vectorResults.length} vektorů shodných).`;
  }

  return {
    targetDeviceId: synthResult.targetDeviceId,
    totalVectors: vectorResults.length,
    functionalMatch,
    functionalMatchesCount,
    timingMatch,
    timingMatchesCount,
    maxOriginalDelayPs,
    maxSynthDelayPs,
    vectors: vectorResults,
    summary,
  };
}
