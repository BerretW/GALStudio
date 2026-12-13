import { describe, expect, it } from 'vitest';
import { compileCuplProject } from '../cupl/compiler';
import { generateTruthTable } from '../ir/truthTable';
import { buildCompiledModelFromJedec, parseJedecText } from '../jedec/jedec';
import { DigitalSimulationEngine } from '../sim/engine';
import { getComponentPins, stepHexValue } from '../sim/components';
import { getDeviceProfile } from '../devices/profiles';
import { evalIcOutputRule, getIc74xxProfile } from '../devices/ic74xx';
import { createExampleProjects } from '../project/examples';
import { formatTimePs } from '../sim/exporters';
import { migrateProjectDevice } from '../project/storage';
import { synthesizeSubgraphToGal } from '../synth/schematicSynth';
import { compareOriginalVsSynthesized } from '../synth/comparator';
import type { VirtualComponent, Wire } from '../types';

describe('V2 General Digital Lab: 74HCTxx, Multi-Chip, Gate Synthesis & Comparison', () => {
  it('evaluates 74HCT00/04/08/32/86/244/688 models with 4-state logic, tristate Z, and propagation delays', () => {
    const comps: VirtualComponent[] = [
      { id: 'sw_a', type: 'switch', label: 'A', x: 0, y: 0, props: { value: '1' } },
      { id: 'sw_b', type: 'switch', label: 'B', x: 0, y: 0, props: { value: '1' } },
      { id: 'sw_oe', type: 'switch', label: 'OE_N', x: 0, y: 0, props: { value: '0' } },
      { id: 'const0', type: 'constant', label: 'GND', x: 0, y: 0, props: { value: '0' } },
      { id: 'u_00', type: 'ic_74xx', label: 'U00', x: 0, y: 0, props: { icId: '74HCT00' } },
      { id: 'u_244', type: 'ic_74xx', label: 'U244', x: 0, y: 0, props: { icId: '74HCT244' } },
      { id: 'u_688', type: 'ic_74xx', label: 'U688', x: 0, y: 0, props: { icId: '74HCT688' } },
      { id: 'p_nand', type: 'logic_probe', label: 'PNAND', x: 0, y: 0, props: {} },
      { id: 'p_buf', type: 'logic_probe', label: 'PBUF', x: 0, y: 0, props: {} },
      { id: 'p_eq', type: 'logic_probe', label: 'PEQ', x: 0, y: 0, props: {} },
    ];
    const wires: Wire[] = [
      { id: 'w1', name: 'A', from: { componentId: 'sw_a', pinId: 'OUT' }, to: { componentId: 'u_00', pinId: '1' } },
      { id: 'w2', name: 'B', from: { componentId: 'sw_b', pinId: 'OUT' }, to: { componentId: 'u_00', pinId: '2' } },
      { id: 'w3', name: 'NAND_Y', from: { componentId: 'u_00', pinId: '3' }, to: { componentId: 'p_nand', pinId: 'IN' } },
      { id: 'w4', name: 'OE_N', from: { componentId: 'sw_oe', pinId: 'OUT' }, to: { componentId: 'u_244', pinId: '1' } },
      { id: 'w5', name: 'A', from: { componentId: 'sw_a', pinId: 'OUT' }, to: { componentId: 'u_244', pinId: '2' } },
      { id: 'w6', name: 'BUF_Y', from: { componentId: 'u_244', pinId: '18' }, to: { componentId: 'p_buf', pinId: 'IN' } },
      // 74HCT688: /G=0, P0=A, Q0=B, P1..P7 & Q1..Q7 = 0
      { id: 'w7', name: 'GND', from: { componentId: 'const0', pinId: 'OUT' }, to: { componentId: 'u_688', pinId: '1' } },
      { id: 'w8', name: 'A', from: { componentId: 'sw_a', pinId: 'OUT' }, to: { componentId: 'u_688', pinId: '2' } },
      { id: 'w9', name: 'B', from: { componentId: 'sw_b', pinId: 'OUT' }, to: { componentId: 'u_688', pinId: '3' } },
      ...([4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18] as number[]).map((pin, idx) => ({
        id: `w_cmp_${idx}`,
        name: 'GND',
        from: { componentId: 'const0', pinId: 'OUT' },
        to: { componentId: 'u_688', pinId: String(pin) },
      })),
      { id: 'w10', name: 'EQ_N', from: { componentId: 'u_688', pinId: '19' }, to: { componentId: 'p_eq', pinId: 'IN' } },
    ];

    const eng = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D',
      compiledModel: null,
      components: comps,
      wires,
      buses: [],
      mode: 'timing',
      referenceClockId: null,
      testSteps: [],
      assertions: [],
    });

    eng.runUntilTime(30_000);
    let snap = eng.getSnapshot();
    expect(snap.pinStates['p_nand:IN']).toBe('0'); // !(1 & 1) = 0
    expect(snap.pinStates['p_buf:IN']).toBe('1'); // /OE=0, A=1 -> 1
    expect(snap.pinStates['p_eq:IN']).toBe('0'); // P==Q -> /P=Q is 0

    // Disable 74HCT244 -> Z after tOE (14ns), and make A!=B -> /P=Q becomes 1
    eng.setSwitchValue('sw_oe', '1');
    eng.setSwitchValue('sw_b', '0');
    eng.runUntilTime(60_000);
    snap = eng.getSnapshot();
    expect(snap.pinStates['p_buf:IN']).toBe('Z');
    expect(snap.pinStates['p_nand:IN']).toBe('1');
    expect(snap.pinStates['p_eq:IN']).toBe('1');
  });

  it('supports multiple independent GAL chips in a single schematic', () => {
    const gal1Compile = compileCuplProject(
      `Device g16v8;\nPIN 2 = X;\nPIN 19 = Y;\nY = !X;`,
      'GAL16V8D'
    );
    const gal2Compile = compileCuplProject(
      `Device g22v10;\nPIN 2 = IN1;\nPIN 23 = OUT1;\nOUT1 = !IN1;`,
      'GAL22V10D'
    );
    expect(gal1Compile.success && gal2Compile.success).toBe(true);

    const eng = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D',
      compiledModel: gal1Compile.compiledModel!,
      components: [
        { id: 'sw', type: 'switch', label: 'X', x: 0, y: 0, props: { value: '1' } },
        { id: 'gal_a', type: 'gal_chip', label: 'GAL_A', x: 0, y: 0, props: { deviceId: 'GAL16V8D', compiledModel: gal1Compile.compiledModel } },
        { id: 'gal_b', type: 'gal_chip', label: 'GAL_B', x: 0, y: 0, props: { deviceId: 'GAL22V10D', compiledModel: gal2Compile.compiledModel } },
        { id: 'prb', type: 'logic_probe', label: 'OUT', x: 0, y: 0, props: {} },
      ],
      wires: [
        { id: 'w1', name: 'X', from: { componentId: 'sw', pinId: 'OUT' }, to: { componentId: 'gal_a', pinId: '2' } },
        { id: 'w2', name: 'MID', from: { componentId: 'gal_a', pinId: '19' }, to: { componentId: 'gal_b', pinId: '2' } },
        { id: 'w3', name: 'OUT', from: { componentId: 'gal_b', pinId: '23' }, to: { componentId: 'prb', pinId: 'IN' } },
      ],
      buses: [],
      mode: 'ideal',
      referenceClockId: null,
      testSteps: [],
      assertions: [],
    });

    // Double inversion: X=1 -> MID=0 -> OUT=1
    expect(eng.getSnapshot().pinStates['prb:IN']).toBe('1');
    eng.setSwitchValue('sw', '0');
    expect(eng.getSnapshot().pinStates['prb:IN']).toBe('0');
  });

  it('synthesizes gate subgraphs to GAL16V8D and separates functional match from timing differences', () => {
    const gateExample = createExampleProjects().find((p) => p.id === 'example-v2-gate-synth')!;
    const gateIds = gateExample.components
      .filter((c) => c.type.startsWith('gate_'))
      .map((c) => c.id);

    const synth = synthesizeSubgraphToGal({
      selectedIds: gateIds,
      components: gateExample.components,
      wires: gateExample.wires,
      targetDeviceId: 'GAL16V8D',
    });

    expect(synth.success).toBe(true);
    expect(synth.compilation?.compiledModel).toBeDefined();

    const cmp = compareOriginalVsSynthesized({
      synthResult: synth,
      components: gateExample.components,
      wires: gateExample.wires,
    });

    expect(cmp.totalVectors).toBe(8); // 3 inputs = 2^3 exhaustive vectors
    expect(cmp.functionalMatch).toBe(true);
    expect(cmp.functionalMatchesCount).toBe(8);
    // Original 2/3-stage gate cascade takes 20ns/30ns vs single GAL16V8 15ns -> timing differs!
    expect(cmp.maxOriginalDelayPs).toBeGreaterThan(cmp.maxSynthDelayPs);
    expect(cmp.timingMatch).toBe(false);
  });

  it('rejects full 17-input 74HCT688 synthesis due to architectural limits while fitting 4-bit 74HCT688 and 74HCT244 OE', () => {
    // 1) Full 17-input 74HCT688 exceeds GAL16V8D pins (18 > 16) and GAL22V10D product terms (17 > 16)
    const compsFull: VirtualComponent[] = [
      { id: 'en', type: 'switch', label: 'EN_N', x: 0, y: 0, props: { value: '0' } },
      { id: 'ic', type: 'ic_74xx', label: 'CMP', x: 0, y: 0, props: { icId: '74HCT688' } },
      { id: 'prb', type: 'logic_probe', label: 'EQ', x: 0, y: 0, props: {} },
    ];
    const wiresFull: Wire[] = [
      { id: 'w_en', name: 'EN_N', from: { componentId: 'en', pinId: 'OUT' }, to: { componentId: 'ic', pinId: '1' } },
      { id: 'w_out', name: 'EQ_N', from: { componentId: 'ic', pinId: '19' }, to: { componentId: 'prb', pinId: 'IN' } },
    ];
    const dataPins = [2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18];
    dataPins.forEach((p, idx) => {
      const swId = `sw_${idx}`;
      compsFull.push({ id: swId, type: 'switch', label: `IN_${idx}`, x: 0, y: 0, props: { value: '0' } });
      wiresFull.push({ id: `w_${idx}`, name: `IN_${idx}`, from: { componentId: swId, pinId: 'OUT' }, to: { componentId: 'ic', pinId: String(p) } });
    });

    const fail16 = synthesizeSubgraphToGal({
      selectedIds: ['ic'],
      components: compsFull,
      wires: wiresFull,
      targetDeviceId: 'GAL16V8D',
    });
    expect(fail16.success).toBe(false);
    expect(fail16.diagnostics.some((d) => d.severity === 'error')).toBe(true);

    const fail22PtLimit = synthesizeSubgraphToGal({
      selectedIds: ['ic'],
      components: compsFull,
      wires: wiresFull,
      targetDeviceId: 'GAL22V10D',
    });
    expect(fail22PtLimit.success).toBe(false);

    // 2) 4-bit 74HCT688 (unused upper 4 pairs tied to GND constant) + 74HCT244 tristate buffer fits in GAL16V8D/GAL22V10D
    const comps4bit: VirtualComponent[] = [
      { id: 'en', type: 'switch', label: 'EN_N', x: 0, y: 0, props: { value: '0' } },
      { id: 'gnd', type: 'constant', label: 'GND', x: 0, y: 0, props: { value: '0' } },
      { id: 'ic688', type: 'ic_74xx', label: 'CMP4', x: 0, y: 0, props: { icId: '74HCT688' } },
      { id: 'ic244', type: 'ic_74xx', label: 'BUF', x: 0, y: 0, props: { icId: '74HCT244' } },
      { id: 'oe', type: 'switch', label: 'BUF_OE', x: 0, y: 0, props: { value: '0' } },
      { id: 'prb', type: 'logic_probe', label: 'OUT_Z', x: 0, y: 0, props: {} },
    ];
    const wires4bit: Wire[] = [
      { id: 'w_en', name: 'EN_N', from: { componentId: 'en', pinId: 'OUT' }, to: { componentId: 'ic688', pinId: '1' } },
      // Connect P0..P1 and Q0..Q1 (2-bit live comparison) and tie P2..P7/Q2..Q7 to GND
      ...[2, 3, 4, 5].map((p, idx) => {
        const swId = `b_${idx}`;
        comps4bit.push({ id: swId, type: 'switch', label: `B_${idx}`, x: 0, y: 0, props: { value: '0' } });
        return { id: `wb_${idx}`, name: `B_${idx}`, from: { componentId: swId, pinId: 'OUT' }, to: { componentId: 'ic688', pinId: String(p) } };
      }),
      ...[6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18].map((p, idx) => ({
        id: `wg_${idx}`,
        name: 'GND',
        from: { componentId: 'gnd', pinId: 'OUT' },
        to: { componentId: 'ic688', pinId: String(p) },
      })),
      { id: 'w_link', name: 'EQ_INT', from: { componentId: 'ic688', pinId: '19' }, to: { componentId: 'ic244', pinId: '2' } },
      { id: 'w_oe', name: 'BUF_OE', from: { componentId: 'oe', pinId: 'OUT' }, to: { componentId: 'ic244', pinId: '1' } },
      { id: 'w_out', name: 'OUT_Z', from: { componentId: 'ic244', pinId: '18' }, to: { componentId: 'prb', pinId: 'IN' } },
    ];

    const ok16 = synthesizeSubgraphToGal({
      selectedIds: ['ic688', 'ic244'],
      components: comps4bit,
      wires: wires4bit,
      targetDeviceId: 'GAL16V8D',
    });
    expect(ok16.success).toBe(true);
    expect(ok16.compilation?.fitResult?.globalMode).toBe('complex');

    const cmp = compareOriginalVsSynthesized({
      synthResult: ok16,
      components: comps4bit,
      wires: wires4bit,
    });
    expect(cmp.functionalMatch).toBe(true);
  });

  it('synthesizes sequential gate_dff + combinational gate subgraph into registered GAL16V8D', () => {
    const comps: VirtualComponent[] = [
      { id: 'clk', type: 'clock', label: 'CLK', x: 0, y: 0, props: { frequency: 4, unit: 'MHz' } },
      { id: 'sw_a', type: 'switch', label: 'A', x: 0, y: 0, props: { value: '0' } },
      { id: 'g_not', type: 'gate_not', label: 'INV', x: 0, y: 0, props: {} },
      { id: 'g_dff', type: 'gate_dff', label: 'FF', x: 0, y: 0, props: {} },
      { id: 'prb', type: 'logic_probe', label: 'Q', x: 0, y: 0, props: {} },
    ];
    const wires: Wire[] = [
      { id: 'w1', name: 'A', from: { componentId: 'sw_a', pinId: 'OUT' }, to: { componentId: 'g_not', pinId: 'A' } },
      { id: 'w2', name: 'D_INT', from: { componentId: 'g_not', pinId: 'Y' }, to: { componentId: 'g_dff', pinId: 'D' } },
      { id: 'w3', name: 'CLK', from: { componentId: 'clk', pinId: 'OUT' }, to: { componentId: 'g_dff', pinId: 'CLK' } },
      { id: 'w4', name: 'Q_OUT', from: { componentId: 'g_dff', pinId: 'Q' }, to: { componentId: 'prb', pinId: 'IN' } },
    ];

    const synth = synthesizeSubgraphToGal({
      selectedIds: ['g_not', 'g_dff'],
      components: comps,
      wires,
      targetDeviceId: 'GAL16V8D',
    });
    expect(synth.success).toBe(true);
    expect(synth.compilation?.fitResult?.globalMode).toBe('registered');

    const cmp = compareOriginalVsSynthesized({
      synthResult: synth,
      components: comps,
      wires,
    });
    expect(cmp.functionalMatch).toBe(true);
  });

  it('simulates 1 Hz clock across real-time intervals (0 -> 1 at 0.5s, 1 -> 0 at 1.0s) and formats seconds', () => {
    expect(formatTimePs(500_000_000_000)).toBe('500.000 ms');
    expect(formatTimePs(1_000_000_000_000)).toBe('1.000 s');

    const engine = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D',
      compiledModel: null,
      components: [
        {
          id: 'clk_1hz',
          type: 'clock',
          label: 'CLK_1HZ',
          x: 0,
          y: 0,
          props: { frequency: 1, unit: 'Hz', dutyCycle: 50, initialLevel: '0', enabled: true },
        },
        { id: 'led_clk', type: 'led', label: 'LED', x: 0, y: 0, props: { activeLevel: '1' } },
      ],
      wires: [
        { id: 'w1', name: 'CLK', from: { componentId: 'clk_1hz', pinId: 'OUT' }, to: { componentId: 'led_clk', pinId: 'IN' } },
      ],
      buses: [],
      mode: 'ideal',
      referenceClockId: null, // Verify fallback detects clk_1hz automatically
      testSteps: [],
      assertions: [],
    });

    expect(engine.getSnapshot().wireStates['CLK']).toBe('0');
    // Advance to 250 ms -> still 0
    engine.runUntilTime(250_000_000_000);
    expect(engine.getSnapshot().wireStates['CLK']).toBe('0');
    // Advance past 500 ms rising edge -> becomes 1 and cycleCount = 1
    engine.runUntilTime(550_000_000_000);
    expect(engine.getSnapshot().wireStates['CLK']).toBe('1');
    expect(engine.getSnapshot().cycleCount).toBe(1);
    // Advance past 1.0 s falling edge -> becomes 0
    engine.runUntilTime(1_050_000_000_000);
    expect(engine.getSnapshot().wireStates['CLK']).toBe('0');
  });

  it('migrates project GAL device explicitly without silent pin remapping', () => {
    const m6502 = createExampleProjects().find((p) => p.id === 'example-6502-4mhz')!;
    const stripped = migrateProjectDevice(m6502, 'GAL16V8D', 'keep_cupl_strip_bad_wires');
    expect(stripped.deviceId).toBe('GAL16V8D');
    expect(stripped.cuplSource).toMatch(/Device\s+g16v8\s*;/i);
    // Wires on pins > 20 or power pin 20 must be stripped rather than silently remapped
    expect(
      stripped.wires.some(
        (w) =>
          w.from.componentId === 'gal_1' &&
          ['20', '21', '22', '23'].includes(w.from.pinId)
      )
    ).toBe(false);

    const templated = migrateProjectDevice(m6502, 'GAL16V8D', 'reset_to_template');
    expect(templated.deviceId).toBe('GAL16V8D');
    const compRes = compileCuplProject(templated.cuplSource, templated.deviceId);
    expect(compRes.success).toBe(true);
  });

  it('steps hex_generator address values up/down with bit-width wrapping', () => {
    expect(stepHexValue('0000', 16, 1)).toBe('0001');
    expect(stepHexValue('0000', 16, -1)).toBe('FFFF');
    expect(stepHexValue('FFFF', 16, 1)).toBe('0000');
    expect(stepHexValue('8000', 16, 0x100)).toBe('8100');
    expect(stepHexValue('F', 4, 1)).toBe('0');
    expect(stepHexValue('FFFFFF', 24, 1)).toBe('000000');
    expect(stepHexValue('000000', 24, -1)).toBe('FFFFFF');
    expect(stepHexValue('00FFFF', 24, 1)).toBe('010000');
    expect(stepHexValue('1FFFF', 17, 1)).toBe('00000');
  });

  it('evaluates 74HCT138 and 74HCT139 decoders, synthesizes 74HCT138 to GAL, and renders named led_bar pins', () => {
    const ic138 = getIc74xxProfile('74HCT138');
    expect(ic138.pinCount).toBe(16);
    // Select A2,A1,A0 = 1,0,1 (code 5 -> pin 10 /Y5 active low), enables /E1=0, /E2=0, E3=1
    const pinVals138: Record<number, '0' | '1' | 'X'> = {
      1: '1', 2: '0', 3: '1',
      4: '0', 5: '0', 6: '1',
    };
    const out138 = Object.fromEntries(
      ic138.outputs.map((r) => [r.outputPin, evalIcOutputRule(r, (p) => pinVals138[p] ?? 'X').value])
    );
    expect(out138[10]).toBe('0'); // /Y5 = 0
    expect(out138[15]).toBe('1'); // /Y0 = 1
    expect(out138[7]).toBe('1');  // /Y7 = 1

    // Disabled /E1=1 forces all outputs HIGH even if A0 is X
    pinVals138[4] = '1';
    pinVals138[1] = 'X';
    expect(evalIcOutputRule(ic138.outputs[5], (p) => pinVals138[p] ?? 'X').value).toBe('1');

    // Dual 74HCT139 independent halves
    const ic139 = getIc74xxProfile('74HCT139');
    const pinVals139: Record<number, '0' | '1' | 'X'> = {
      1: '0', 2: '0', 3: '1',     // Decoder 1 code 2 -> pin 6 (1/Y2) = 0
      15: '0', 14: '1', 13: '1',  // Decoder 2 code 3 -> pin 9 (2/Y3) = 0
    };
    expect(evalIcOutputRule(ic139.outputs.find((r) => r.outputPin === 6)!, (p) => pinVals139[p] ?? 'X').value).toBe('0');
    expect(evalIcOutputRule(ic139.outputs.find((r) => r.outputPin === 4)!, (p) => pinVals139[p] ?? 'X').value).toBe('1');
    expect(evalIcOutputRule(ic139.outputs.find((r) => r.outputPin === 9)!, (p) => pinVals139[p] ?? 'X').value).toBe('0');

    // LED Bar custom count + named pins + live wire simulation
    const ledBar: VirtualComponent = {
      id: 'bar1',
      type: 'led_bar',
      label: 'STATUS',
      x: 300,
      y: 0,
      props: { count: 3, activeLevel: '0', color: 'cyan', labels: ['/Y0', '/Y5', 'EN'] },
    };
    const barPins = getComponentPins(ledBar, 'GAL16V8D');
    expect(barPins.map((p) => `${p.id}:${p.label}`)).toEqual(['IN0:/Y0', 'IN1:/Y5', 'IN2:EN']);

    const components: VirtualComponent[] = [
      { id: 'u1', type: 'ic_74xx', label: 'U1', x: 100, y: 0, props: { icId: '74HCT138' } },
      { id: 'sw_a0', type: 'switch', label: 'A0', x: 0, y: 0, props: { value: '1' } },
      { id: 'sw_a1', type: 'switch', label: 'A1', x: 0, y: 20, props: { value: '0' } },
      { id: 'sw_a2', type: 'switch', label: 'A2', x: 0, y: 40, props: { value: '1' } },
      { id: 'sw_e1', type: 'constant', label: 'GND', x: 0, y: 60, props: { value: '0' } },
      { id: 'sw_e2', type: 'constant', label: 'GND2', x: 0, y: 80, props: { value: '0' } },
      { id: 'sw_e3', type: 'constant', label: 'VCC', x: 0, y: 100, props: { value: '1' } },
      ledBar,
    ];
    const wires: Wire[] = [
      { id: 'w1', name: 'A0', from: { componentId: 'sw_a0', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '1' } },
      { id: 'w2', name: 'A1', from: { componentId: 'sw_a1', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '2' } },
      { id: 'w3', name: 'A2', from: { componentId: 'sw_a2', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '3' } },
      { id: 'w4', name: 'E1', from: { componentId: 'sw_e1', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '4' } },
      { id: 'w5', name: 'E2', from: { componentId: 'sw_e2', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '5' } },
      { id: 'w6', name: 'E3', from: { componentId: 'sw_e3', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '6' } },
      { id: 'w7', name: 'Y0_N', from: { componentId: 'u1', pinId: '15' }, to: { componentId: 'bar1', pinId: 'IN0' } },
      { id: 'w8', name: 'Y5_N', from: { componentId: 'u1', pinId: '10' }, to: { componentId: 'bar1', pinId: 'IN1' } },
    ];

    const engine = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D',
      compiledModel: null,
      components,
      wires,
      buses: [],
      mode: 'ideal',
      referenceClockId: null,
      testSteps: [],
      assertions: [],
    });
    expect(engine.getSnapshot().pinStates['bar1:IN0']).toBe('1');
    expect(engine.getSnapshot().pinStates['bar1:IN1']).toBe('0');

    // Synthesizing 74HCT138 (Y0_N and Y5_N) into a GAL16V8D compiles cleanly
    const synth = synthesizeSubgraphToGal({
      selectedIds: ['u1'],
      components,
      wires,
      targetDeviceId: 'GAL16V8D',
    });
    expect(synth.success).toBe(true);
    expect(synth.compilation?.compiledModel).toBeDefined();
  });
});

describe('V3 Features: GAL20V8D, Speed Grades, FIELD, Truth Table & New Components', () => {
  it('compiles, encodes, parses, and simulates GAL20V8D in registered mode with global /OE pin 13 and speed grades', () => {
    const src = `
      Name    TEST_20V8;
      Device  g20v8;
      PIN 1   = CLK;
      PIN 2   = D0;
      PIN 13  = !OE;
      PIN 22  = Q0;
      Q0.D = !D0;
    `;
    const compiled = compileCuplProject(src, 'GAL20V8D');
    expect(compiled.success).toBe(true);
    expect(compiled.fitResult?.globalMode).toBe('registered');
    expect(compiled.jedec?.totalFuses).toBe(2706);

    const reparsed = parseJedecText(compiled.jedec!.rawText, 'GAL20V8D');
    expect(reparsed.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
    const modelFromJedec = buildCompiledModelFromJedec(reparsed.jedec!, compiled.compiledModel!.pinNames);
    expect(modelFromJedec.globalMode).toBe('registered');

    // Verify speed grades (-5 vs -25) propagate exact tPD_ps and tCO_ps
    expect(getDeviceProfile('GAL20V8D', '-5').timing.tPD_ps).toBe(5000);
    expect(getDeviceProfile('GAL20V8D', '-25').timing.tPD_ps).toBe(25000);

    const engFast = new DigitalSimulationEngine({
      deviceId: 'GAL20V8D',
      speedGrade: '-5',
      compiledModel: modelFromJedec,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'U20', x: 0, y: 0, props: {} },
        { id: 'clk', type: 'clock', label: 'CLK', x: 0, y: 0, props: { frequency: 10, unit: 'MHz', initialLevel: '0' } },
        { id: 'd0', type: 'switch', label: 'D0', x: 0, y: 0, props: { value: '0' } },
        { id: 'oe', type: 'switch', label: 'OE', x: 0, y: 0, props: { value: '0' } },
      ],
      wires: [
        { id: 'w1', name: 'CLK', from: { componentId: 'clk', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '1' } },
        { id: 'w2', name: 'D0', from: { componentId: 'd0', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '2' } },
        { id: 'w3', name: 'OE', from: { componentId: 'oe', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '13' } },
      ],
      buses: [],
      mode: 'timing',
      referenceClockId: 'clk',
      testSteps: [],
      assertions: [],
    });

    // At 54 ns (rising edge at 50ns + tCO 3ns for -5), Q0=!D0 becomes '1'
    engFast.runUntilTime(54_000);
    expect(engFast.getSnapshot().pinStates['gal_1:22']).toBe('1');

    // Pin 13 high disables outputs -> 'Z'
    engFast.setSwitchValue('oe', '1');
    engFast.runUntilTime(65_000);
    expect(engFast.getSnapshot().pinStates['gal_1:22']).toBe('Z');
  });

  it('expands vector FIELD equations (bitwise + scalar broadcast) and rejects width mismatches', () => {
    const okSrc = `
      Device g20v8;
      PIN [2..5]   = [A0..A3];
      PIN [6..9]   = [B0..B3];
      PIN 10       = EN;
      PIN [22..19] = [Y0..Y3];
      FIELD INA = [A0..A3];
      FIELD INB = [B0..B3];
      FIELD Y_OUT = [Y0..Y3];
      Y_OUT = (INA & INB) & EN;
    `;
    const okRes = compileCuplProject(okSrc, 'GAL20V8D');
    expect(okRes.success).toBe(true);
    expect(okRes.optimizedIr?.equations).toHaveLength(4);

    const tt = generateTruthTable(okRes.compiledModel!, 9);
    expect(tt.truncated).toBe(false);
    expect(tt.rows.length).toBe(512);
    // Check last row where all A=1, B=1, EN=1 -> all Y=1
    const lastRow = tt.rows[tt.rows.length - 1];
    expect(lastRow.outputs).toEqual(['1', '1', '1', '1']);

    // Width mismatch error
    const badSrc = `
      Device g16v8;
      PIN [2..4] = [A0..A2];
      PIN [19..18] = [Y0..Y1];
      FIELD F_IN = [A0..A2];
      FIELD F_OUT = [Y0..Y1];
      F_OUT = F_IN;
    `;
    const badRes = compileCuplProject(badSrc, 'GAL16V8D');
    expect(badRes.success).toBe(false);
    expect(badRes.diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });

  it('simulates new 74HCT74, 74HCT161, 74HCT573, 74HCT151, dip_switch, and seven_segment components', () => {
    // 1) 74HCT151 8-to-1 MUX rule check
    const ic151 = getIc74xxProfile('74HCT151');
    const muxPins: Record<number, '0' | '1' | 'X'> = {
      7: '0', // /E = 0
      9: '1', 10: '0', 11: '1', // S2..S0 = 101 -> selects D5 (pin 14)
      14: '1',
    };
    const muxY = evalIcOutputRule(ic151.outputs.find((r) => r.outputPin === 5)!, (p) => muxPins[p] ?? '0');
    const muxW = evalIcOutputRule(ic151.outputs.find((r) => r.outputPin === 6)!, (p) => muxPins[p] ?? '0');
    expect(muxY.value).toBe('1');
    expect(muxW.value).toBe('0');

    // 2) Full engine test with dip_switch -> 74HCT161 -> 74HCT573 -> seven_segment + 74HCT74
    const comps: VirtualComponent[] = [
      { id: 'clk', type: 'clock', label: 'CLK', x: 0, y: 0, props: { frequency: 10, unit: 'MHz', initialLevel: '0' } },
      { id: 'dip', type: 'dip_switch', label: 'DIP4', x: 0, y: 0, props: { width: 4, values: ['0', '1', '0', '1'], labels: ['D0', 'D1', 'D2', 'D3'] } },
      { id: 'mr', type: 'switch', label: 'MR', x: 0, y: 0, props: { value: '1' } },
      { id: 'pe', type: 'switch', label: 'PE', x: 0, y: 0, props: { value: '0' } }, // Parallel load active
      { id: 'c1', type: 'constant', label: 'VCC', x: 0, y: 0, props: { value: '1' } },
      { id: 'c0', type: 'constant', label: 'GND', x: 0, y: 0, props: { value: '0' } },
      { id: 'cnt', type: 'ic_74xx', label: 'CNT161', x: 0, y: 0, props: { icId: '74HCT161' } },
      { id: 'lat', type: 'ic_74xx', label: 'LATCH573', x: 0, y: 0, props: { icId: '74HCT573' } },
      { id: 'ff', type: 'ic_74xx', label: 'FF74', x: 0, y: 0, props: { icId: '74HCT74' } },
      { id: 'seg', type: 'seven_segment', label: 'SEG', x: 0, y: 0, props: { polarity: 'cathode', color: 'red' } },
    ];
    const wires: Wire[] = [
      // 74HCT161 wiring (1=/MR, 2=CP, 3..6=D0..D3, 7=CEP, 9=/PE, 10=CET, 14..11=Q0..Q3)
      { id: 'w1', name: 'MR', from: { componentId: 'mr', pinId: 'OUT' }, to: { componentId: 'cnt', pinId: '1' } },
      { id: 'w2', name: 'CLK', from: { componentId: 'clk', pinId: 'OUT' }, to: { componentId: 'cnt', pinId: '2' } },
      { id: 'w3', name: 'D0', from: { componentId: 'dip', pinId: 'D0' }, to: { componentId: 'cnt', pinId: '3' } },
      { id: 'w4', name: 'D1', from: { componentId: 'dip', pinId: 'D1' }, to: { componentId: 'cnt', pinId: '4' } },
      { id: 'w5', name: 'D2', from: { componentId: 'dip', pinId: 'D2' }, to: { componentId: 'cnt', pinId: '5' } },
      { id: 'w6', name: 'D3', from: { componentId: 'dip', pinId: 'D3' }, to: { componentId: 'cnt', pinId: '6' } },
      { id: 'w7', name: 'VCC', from: { componentId: 'c1', pinId: 'OUT' }, to: { componentId: 'cnt', pinId: '7' } },
      { id: 'w8', name: 'PE', from: { componentId: 'pe', pinId: 'OUT' }, to: { componentId: 'cnt', pinId: '9' } },
      { id: 'w9', name: 'VCC2', from: { componentId: 'c1', pinId: 'OUT' }, to: { componentId: 'cnt', pinId: '10' } },
      // 74HCT573: /OE=0 (pin 1), LE=1 (pin 11), D0=cnt.Q0 (pin 14 -> 2), Q0 (pin 19 -> seg.A)
      { id: 'w10', name: 'GND_OE', from: { componentId: 'c0', pinId: 'OUT' }, to: { componentId: 'lat', pinId: '1' } },
      { id: 'w11', name: 'VCC_LE', from: { componentId: 'c1', pinId: 'OUT' }, to: { componentId: 'lat', pinId: '11' } },
      { id: 'w12', name: 'Q0', from: { componentId: 'cnt', pinId: '14' }, to: { componentId: 'lat', pinId: '2' } },
      { id: 'w13', name: 'SEG_A', from: { componentId: 'lat', pinId: '19' }, to: { componentId: 'seg', pinId: 'A' } },
      // 74HCT74: 1/CLR=1, 1/PRE=1, 1CLK=CLK, 1D=DIP.D1 ('1'), 1Q=pin 5, 1/Q=pin 6
      { id: 'w14', name: 'VCC_CLR', from: { componentId: 'c1', pinId: 'OUT' }, to: { componentId: 'ff', pinId: '1' } },
      { id: 'w15', name: 'D1', from: { componentId: 'dip', pinId: 'D1' }, to: { componentId: 'ff', pinId: '2' } },
      { id: 'w16', name: 'CLK', from: { componentId: 'clk', pinId: 'OUT' }, to: { componentId: 'ff', pinId: '3' } },
      { id: 'w17', name: 'VCC_PRE', from: { componentId: 'c1', pinId: 'OUT' }, to: { componentId: 'ff', pinId: '4' } },
    ];

    const eng = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D',
      compiledModel: null,
      components: comps,
      wires,
      buses: [],
      mode: 'ideal',
      referenceClockId: 'clk',
      testSteps: [],
      assertions: [],
    });

    // Step 1 rising edge loads DIP 1010 (D3=1, D2=0, D1=1, D0=0) into 74HCT161 & latches 1D='1' into 74HCT74
    eng.stepRisingEdge();
    let snap = eng.getSnapshot();
    expect(snap.pinStates['cnt:14']).toBe('0'); // Q0 = 0
    expect(snap.pinStates['cnt:13']).toBe('1'); // Q1 = 1
    expect(snap.pinStates['cnt:12']).toBe('0'); // Q2 = 0
    expect(snap.pinStates['cnt:11']).toBe('1'); // Q3 = 1
    expect(snap.pinStates['ff:5']).toBe('1');   // 1Q = 1
    expect(snap.pinStates['ff:6']).toBe('0');   // 1/Q = 0

    // Toggle DIP bit 0 to '1' -> next rising edge with /PE=0 loads Q0='1', propagating through 74HCT573 to 7-seg A
    eng.setDipSwitchBit('dip', 0, '1');
    eng.stepRisingEdge();
    snap = eng.getSnapshot();
    expect(snap.pinStates['cnt:14']).toBe('1');
    expect(snap.pinStates['seg:A']).toBe('1');

    // Release /PE=1 and advance 4 clocks (from 11 -> 15) -> TC (pin 15) must go HIGH
    eng.setSwitchValue('pe', '1');
    eng.runCycles(4);
    snap = eng.getSnapshot();
    expect(snap.pinStates['cnt:15']).toBe('1'); // TC = 1 at 15 with CET=1
  });
});
