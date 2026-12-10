import { describe, expect, it } from 'vitest';
import { lexCupl } from '../cupl/lexer';
import { parseCupl } from '../cupl/parser';
import { compileCuplProject } from '../cupl/compiler';
import { formatSopTerms, minimizeSop } from '../ir/optimizer';
import { formatTruthTableAsCupl, generateTruthTable } from '../ir/truthTable';
import { buildCompiledModelFromJedec, decompileJedecToCupl, parseJedecText } from '../jedec/jedec';
import { DigitalSimulationEngine } from '../sim/engine';
import { getComponentPins, stepHexValue } from '../sim/components';
import { getDeviceProfile, getPlccSideLayout } from '../devices/profiles';
import { evalIcOutputRule, getIc74xxProfile } from '../devices/ic74xx';
import { createExampleProjects } from '../project/examples';
import { formatTimePs } from '../sim/exporters';
import {
  checkDeviceSwitchCompatibility,
  exportProjectToJson,
  importProjectFromJson,
  migrateProjectDevice,
} from '../project/storage';
import { synthesizeSubgraphToGal } from '../synth/schematicSynth';
import { compareOriginalVsSynthesized } from '../synth/comparator';
import type { VirtualComponent, Wire } from '../types';

describe('CUPL Lexer & Parser', () => {
  it('tokenizes radix numbers, comments, and ranges accurately', () => {
    const src = `
      /* Block comment */
      // Line comment
      PIN [2..5] = [A0..A3] ;
      Y = A0 & 'h'01 # 'b'0 ;
    `;
    const lex = lexCupl(src);
    expect(lex.diagnostics).toHaveLength(0);
    expect(lex.tokens.some((t) => t.kind === 'RADIX_NUMBER' && t.value === 1)).toBe(true);
    expect(lex.tokens.some((t) => t.kind === 'RANGE')).toBe(true);
  });

  it('rejects unsupported CUPL statements explicitly with line/col', () => {
    const src = `
      Device g16v8 ;
      PIN 2 = A ;
      PIN 19 = Y ;
      SEQUENCE Y { PRESENT 0 NEXT 1 ; }
    `;
    const parsed = parseCupl(src);
    expect(parsed.diagnostics.some((d) => d.severity === 'error' && d.location?.line === 5)).toBe(
      true
    );
  });

  it('rejects reserved CUPL keywords as pin names and hints on missing PIN space', () => {
    const reservedPin = compileCuplProject('Device g22v10 ;\nPIN 23 = OUT ;\n', 'GAL22V10D');
    expect(reservedPin.success).toBe(false);
    expect(reservedPin.diagnostics.some((d) => /rezervované klíčové slovo/i.test(d.message))).toBe(true);

    const missingSpace = compileCuplProject('Device g22v10 ;\nPin23 = Y ;\n', 'GAL22V10D');
    expect(missingSpace.success).toBe(false);
    expect(missingSpace.diagnostics.some((d) => /Chybí mezera za klíčovým slovem PIN/i.test(d.message))).toBe(true);

    const invertedClk = compileCuplProject(
      'Device g22v10 ;\nPIN 1 = CLK ;\nPIN 23 = NCLK ;\nNCLK = !CLK ;\n',
      'GAL22V10D'
    );
    expect(invertedClk.success).toBe(true);
  });

  it('parses TABLE mappings into combinational equations', () => {
    const src = `
      Device g16v8 ;
      PIN [2..3] = [I1, I0] ;
      PIN [19..18] = [O1, O0] ;
      FIELD INP = [I1, I0] ;
      FIELD OUTP = [O1, O0] ;
      TABLE INP => OUTP {
        'b'00 => 'b'11 ;
        'b'01 => 'b'10 ;
        'b'10 => 'b'01 ;
        'b'11 => 'b'00 ;
      }
    `;
    const res = compileCuplProject(src, 'GAL16V8D');
    expect(res.success).toBe(true);
    expect(res.optimizedIr?.equations).toHaveLength(2);
  });
});

describe('Boolean Optimizer', () => {
  it('minimizes redundant terms and merges distance-1 cubes', () => {
    // A & B # A & !B -> A
    const min1 = minimizeSop([
      { literals: { A: true, B: true } },
      { literals: { A: true, B: false } },
    ]);
    expect(formatSopTerms(min1)).toBe('A');

    // Consensus: A & B # !A & C # B & C -> A & B # !A & C
    const min2 = minimizeSop([
      { literals: { A: true, B: true } },
      { literals: { A: false, C: true } },
      { literals: { B: true, C: true } },
    ]);
    expect(min2).toHaveLength(2);
  });
});

describe('Semantic & Fitter Constraints', () => {
  it('detects pin conflicts, duplicate declarations, power pins, and nonexistent pins', () => {
    const src = `
      Device g16v8 ;
      PIN 2 = A ;
      PIN 2 = B ;
      PIN 3 = A ;
      PIN 10 = BAD_GND ;
      PIN 25 = BAD_PIN ;
      PIN 19 = Y ;
      Y = A & UNDECLARED ;
    `;
    const res = compileCuplProject(src, 'GAL16V8D');
    expect(res.success).toBe(false);
    expect(res.diagnostics.filter((d) => d.severity === 'error').length).toBeGreaterThanOrEqual(5);
  });

  it('selects Simple, Complex, and Registered modes on GAL16V8 and enforces mode rules', () => {
    const simpleRes = compileCuplProject(
      `
      Device g16v8 ;
      PIN 1 = I0 ;
      PIN 11 = I1 ;
      PIN 19 = Y ;
      Y = I0 & I1 ;
    `,
      'GAL16V8D'
    );
    expect(simpleRes.success).toBe(true);
    expect(simpleRes.fitResult?.globalMode).toBe('simple');

    const complexRes = compileCuplProject(
      `
      Device g16v8 ;
      PIN 2 = A ;
      PIN 3 = EN ;
      PIN 18 = Y ;
      Y = A ;
      Y.OE = EN ;
    `,
      'GAL16V8D'
    );
    expect(complexRes.success).toBe(true);
    expect(complexRes.fitResult?.globalMode).toBe('complex');

    // Registered mode forbids using pin 1 in combinational equations
    const badRegRes = compileCuplProject(
      `
      Device g16v8 ;
      PIN 1 = CLK ;
      PIN 19 = Q ;
      Q.D = CLK ;
    `,
      'GAL16V8D'
    );
    expect(badRegRes.success).toBe(false);
  });

  it('enforces GAL22V10 asymmetric product term limits (8 PTs on pin 23 vs 16 PTs on pin 19)', () => {
    // Construct 9-minterm parity-like function of 4 variables (needs 8 PTs: 2^(4-1) = 8, 5 vars parity needs 16 PTs!)
    const make5VarXor = (pin: number) => `
      Device g22v10 ;
      PIN [2..6] = [A, B, C, D, E] ;
      PIN ${pin} = Y ;
      Y = A $ B $ C $ D $ E ;
    `;
    // Pin 23 only has 8 data PTs -> MUST fail (needs 16 PTs)
    const failPin23 = compileCuplProject(make5VarXor(23), 'GAL22V10D');
    expect(failPin23.success).toBe(false);
    expect(failPin23.jedec).toBeUndefined(); // Never emit fake JEDEC on failure!

    // Pin 19 has 16 data PTs -> MUST succeed
    const okPin19 = compileCuplProject(make5VarXor(19), 'GAL22V10D');
    expect(okPin19.success).toBe(true);
    expect(okPin19.fitResult?.olmcs.find((o) => o.pin === 19)?.dataProductTerms.length).toBe(16);
  });
});

describe('JEDEC Codec & Checksum Verification', () => {
  it('encodes, parses, verifies checksum, and detects fuse corruption', () => {
    const compiled = compileCuplProject(
      `
      Device g16v8 ;
      PIN 2 = A ;
      PIN 3 = B ;
      PIN 19 = !Y ;
      Y = A & B ;
    `,
      'GAL16V8D'
    );
    expect(compiled.success).toBe(true);
    const jedText = compiled.jedec!.rawText;

    const reparsed = parseJedecText(jedText, 'GAL16V8D');
    expect(reparsed.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(reparsed.jedec?.fuseChecksum).toBe(compiled.jedec?.fuseChecksum);

    // Reconstruct executable model from parsed JEDEC and simulate directly
    const model = buildCompiledModelFromJedec(reparsed.jedec!);
    expect(model.origin).toBe('imported-jedec');

    // Corrupt checksum in JEDEC text -> must produce error
    const corrupted = jedText.replace(/C[0-9A-F]{4}\*/, 'CDEAD*');
    const badParse = parseJedecText(corrupted, 'GAL16V8D');
    expect(badParse.diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });
});

describe('Simulation Engine (Combinational, Registered, Z/X, Contention, Loops, Timing)', () => {
  it('keeps unconnected inputs as X (never silently 0) and propagates active-low outputs', () => {
    const compiled = compileCuplProject(
      `
      Device g16v8 ;
      PIN 2 = A ;
      PIN 3 = B ;
      PIN 19 = !Y ;
      Y = A & B ;
    `,
      'GAL16V8D'
    );
    expect(compiled.success).toBe(true);

    // Leave B unconnected -> A=1, B=unconnected(X) -> Y must be X!
    const engine = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D',
      compiledModel: compiled.compiledModel!,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'U1', x: 0, y: 0, props: {} },
        { id: 'sw_a', type: 'switch', label: 'A', x: 0, y: 0, props: { value: '1' } },
      ],
      wires: [{ id: 'w1', name: 'A', from: { componentId: 'sw_a', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '2' } }],
      buses: [],
      mode: 'ideal',
      referenceClockId: null,
      testSteps: [],
      assertions: [],
    });

    const snap = engine.getSnapshot();
    expect(snap.pinStates['gal_1:3']).toBe('X'); // unconnected
    expect(snap.pinStates['gal_1:19']).toBe('X'); // A=1 & B=X -> X

    // Set A=0 -> short-circuit AND (0 & X = 0), active-low Y becomes 1!
    engine.setSwitchValue('sw_a', '0');
    expect(engine.getSnapshot().pinStates['gal_1:19']).toBe('1');
  });

  it('models tristate OE -> Z and bus driver contention (0 vs 1 -> X + violation)', () => {
    const compiled = compileCuplProject(
      `
      Device g16v8 ;
      PIN 2 = A ;
      PIN 3 = EN ;
      PIN 18 = Y ;
      Y = A ;
      Y.OE = EN ;
    `,
      'GAL16V8D'
    );
    expect(compiled.success).toBe(true);

    const engine = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D',
      compiledModel: compiled.compiledModel!,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'U1', x: 0, y: 0, props: {} },
        { id: 'sw_a', type: 'switch', label: 'A', x: 0, y: 0, props: { value: '1' } },
        { id: 'sw_en', type: 'switch', label: 'EN', x: 0, y: 0, props: { value: '0' } },
        { id: 'sw_ext', type: 'switch', label: 'EXT', x: 0, y: 0, props: { value: '0' } },
      ],
      wires: [
        { id: 'w1', name: 'A', from: { componentId: 'sw_a', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '2' } },
        { id: 'w2', name: 'EN', from: { componentId: 'sw_en', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '3' } },
        { id: 'w3', name: 'BUS', from: { componentId: 'gal_1', pinId: '18' }, to: { componentId: 'sw_ext', pinId: 'OUT' } },
      ],
      buses: [],
      mode: 'ideal',
      referenceClockId: null,
      testSteps: [],
      assertions: [],
    });

    // When EN=0, GAL pin 18 is Z, so external switch '0' wins cleanly with no contention
    expect(engine.getSnapshot().wireStates['BUS']).toBe('0');
    expect(engine.getSnapshot().violations.filter((v) => v.kind === 'contention')).toHaveLength(0);

    // Enable GAL OE=1 (drives 1) while EXT drives 0 -> contention X + violation!
    engine.setSwitchValue('sw_en', '1');
    const snap = engine.getSnapshot();
    expect(snap.wireStates['BUS']).toBe('X');
    expect(snap.violations.some((v) => v.kind === 'contention')).toBe(true);
  });

  it('detects unstable combinational feedback loops (oscillator Y = !Y & EN)', () => {
    const compiled = compileCuplProject(
      `
      Device g16v8 ;
      PIN 2 = EN ;
      PIN 19 = Y ;
      Y = !Y & EN ;
    `,
      'GAL16V8D'
    );
    expect(compiled.success).toBe(true);

    const engine = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D',
      compiledModel: compiled.compiledModel!,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'U1', x: 0, y: 0, props: {} },
        { id: 'sw_en', type: 'switch', label: 'EN', x: 0, y: 0, props: { value: '0' } },
        { id: 'probe', type: 'logic_probe', label: 'P', x: 0, y: 0, props: {} },
      ],
      wires: [
        { id: 'w0', name: 'EN', from: { componentId: 'sw_en', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '2' } },
        { id: 'w1', name: 'Y', from: { componentId: 'gal_1', pinId: '19' }, to: { componentId: 'probe', pinId: 'IN' } },
      ],
      buses: [],
      mode: 'ideal',
      referenceClockId: null,
      testSteps: [],
      assertions: [],
    });

    // Enable ring oscillator -> triggers immediate combinational loop detection
    engine.setSwitchValue('sw_en', '1');
    const snap = engine.getSnapshot();
    expect(snap.violations.some((v) => v.kind === 'loop')).toBe(true);
    expect(snap.wireStates['Y']).toBe('X');
  });

  it('models timing propagation (tPD=15ns) and detects tSU violation in Timing mode', () => {
    const compiled = compileCuplProject(
      `
      Device g16v8 ;
      PIN 1 = CLK ;
      PIN 2 = D_IN ;
      PIN 11 = !OE ;
      PIN 19 = Q ;
      Q.D = D_IN ;
    `,
      'GAL16V8D'
    );
    expect(compiled.success).toBe(true);

    const engine = new DigitalSimulationEngine({
      deviceId: 'GAL16V8D',
      compiledModel: compiled.compiledModel!,
      components: [
        { id: 'gal_1', type: 'gal_chip', label: 'U1', x: 0, y: 0, props: {} },
        { id: 'clk_1', type: 'clock', label: 'CLK', x: 0, y: 0, props: { frequency: 10, unit: 'MHz', dutyCycle: 50, initialLevel: '0', enabled: true } }, // 100ns period, rising edge at 50ns
        { id: 'sw_d', type: 'switch', label: 'D_IN', x: 0, y: 0, props: { value: '0' } },
        { id: 'sw_oe', type: 'switch', label: 'OE', x: 0, y: 0, props: { value: '0' } },
      ],
      wires: [
        { id: 'w1', name: 'CLK', from: { componentId: 'clk_1', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '1' } },
        { id: 'w2', name: 'D_IN', from: { componentId: 'sw_d', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '2' } },
        { id: 'w3', name: 'OE', from: { componentId: 'sw_oe', pinId: 'OUT' }, to: { componentId: 'gal_1', pinId: '11' } },
      ],
      buses: [],
      mode: 'timing',
      referenceClockId: 'clk_1',
      testSteps: [
        // Change D_IN at 45 ns (5 ns before rising edge at 50 ns -> violates tSU=12ns!)
        { id: 'ts1', triggerType: 'time_ns', triggerValue: 45, targetComponentId: 'sw_d', value: '1' },
      ],
      assertions: [],
    });

    engine.runUntilTime(80_000);
    const snap = engine.getSnapshot();
    expect(snap.violations.some((v) => v.kind === 'timing')).toBe(true);
    // Q should become 1 after tCO (10ns -> at 60ns)
    expect(snap.pinStates['gal_1:19']).toBe('1');
  });
});

describe('All Example Projects & Project Persistence', () => {
  it('compiles all 9 examples and passes all test sequences & assertions', () => {
    const examples = createExampleProjects();
    expect(examples).toHaveLength(9);

    for (const ex of examples) {
      const compiled = compileCuplProject(ex.cuplSource, ex.deviceId);
      expect(compiled.success).toBe(true);
      expect(compiled.compiledModel).toBeDefined();

      const engine = new DigitalSimulationEngine({
        deviceId: ex.deviceId,
        compiledModel: compiled.compiledModel!,
        components: ex.components,
        wires: ex.wires,
        buses: ex.buses,
        mode: ex.simulationMode,
        referenceClockId: ex.referenceClockId,
        testSteps: ex.testSteps,
        assertions: ex.assertions,
      });

      const res = engine.runCycles(40);
      expect(res.haltedOnViolation).toBe(false);
      expect(engine.getSnapshot().violations).toHaveLength(0);
    }
  });

  it('verifies 6502 4 MHz memory decoder outputs and assertions across address map', () => {
    const m6502 = createExampleProjects().find((p) => p.id === 'example-6502-4mhz')!;
    const compiled = compileCuplProject(m6502.cuplSource, m6502.deviceId);
    expect(compiled.success).toBe(true);

    const engine = new DigitalSimulationEngine({
      deviceId: m6502.deviceId,
      compiledModel: compiled.compiledModel!,
      components: m6502.components,
      wires: m6502.wires,
      buses: m6502.buses,
      mode: 'timing',
      referenceClockId: m6502.referenceClockId,
      testSteps: m6502.testSteps,
      assertions: m6502.assertions,
    });

    // At cycle 0: ADDRESS=0000 -> RAM_CS should be 0 (active), ROM_CS=1, IO_CS=1
    expect(engine.getSnapshot().wireStates['RAM_CS']).toBe('0');
    expect(engine.getSnapshot().wireStates['ROM_CS']).toBe('1');

    // Run 12 cycles (passes cycle 10 ADDRESS=8000) -> ROM_CS=0, RAM_CS=1
    engine.runCycles(12);
    expect(engine.getSnapshot().wireStates['ROM_CS']).toBe('0');
    expect(engine.getSnapshot().wireStates['RAM_CS']).toBe('1');
    // 1st rising edge at 125ns, 12th rising edge at 125ns + 11*250ns = 2875ns (+15ns tPD)
    expect(engine.getSnapshot().timePs).toBeGreaterThanOrEqual(2_875_000);
  });

  it('exports/imports versioned JSON and blocks incompatible device switches', () => {
    const m6502 = createExampleProjects().find((p) => p.id === 'example-6502-4mhz')!;
    const json = exportProjectToJson(m6502);
    const reimported = importProjectFromJson(json);
    expect(reimported.project?.name).toBe(m6502.name);

    const compat = checkDeviceSwitchCompatibility(m6502, 'GAL16V8D');
    expect(compat.compatible).toBe(false);
    expect(compat.issues.length).toBeGreaterThan(0);
  });
});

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

  it('imports real WinCUPL p22v10 JEDEC (QF5828) with preamble, verifies checksum 71D7, and simulates identically to QF5892', () => {
    const winCuplJedec = `\x02
CUPL(WM)        5.0a  Serial# MW-10400000
Device          p22v10  Library DLIB-h-40-17
Created         Wed Dec 09 21:40:26 2026
Name            p65.pld
Partno          
Revision        
Date            
Designer        
Company         
Assembly        
Location        
*QP24 
*QF5828 
*G0 
*F0 
*L00032 00000000000011111111111111111111
*L00064 11111111111111111111111111111111
*L00096 11111111111111111111111110111111
*L00128 11110000000000000000000000000000
*L00416 00000000000000000000000011111111
*L00448 11111111111111111111111111111111
*L00480 11111111111111111111111111111011
*L00512 10110111111111110000000000000000
*L00896 00000000000000000000000000001111
*L00928 11111111111111111111111111111111
*L00960 11111111111111111111111111111111
*L00992 01111011011111111111000000000000
*L01472 00000000000000000000000011111111
*L01504 11111111111111111111111111111111
*L01536 11111111111111111111111111110111
*L01568 01110111111111111111111111111111
*L01600 11110111111101110111111111111111
*L01632 11111111111101111111111101110111
*L01664 11111111111111111111011111111111
*L01696 11110111011111111111111101111111
*L01728 11111111111111110111011111111111
*L01760 11111111011111111111111111110111
*L01792 01111111111100000000000000000000
*L02144 00000000000011111111111111111111
*L02176 11111111111111111111111111111011
*L02208 10111011101110111011011101111111
*L02240 11110000000000000000000000000000
*L02880 00000000000000000000000011111111
*L02912 11111111111111111111111111111111
*L02944 11110111111111111111111111111111
*L02976 11111111011111110000000000000000
*L03648 00001111111111111111111111111111
*L03680 11111111111111110111111111111111
*L03712 11111111111111111111101111110000
*L04288 00000000000000000000000011111111
*L04320 11111111111111111111111111111111
*L04352 11110111111111111111111111111111
*L04384 11111111101110010000000000000000
*L05792 00000000000000000101010101010101
*C71D7
*\x037529`;

    const galStudioJedec = `NOTE GAL Studio GAL22V10D-15LP JEDEC (datasheet-reference)*
NOTE Design: p65 . pld*
QP24*
QF5892*
G0*
F0*
L0044 11111111111111111111111111111111111111111111*
L0088 11111111111111111111111111111111101111111111*
L0440 11111111111111111111111111111111111111111111*
L0484 11111111111111111111111110111011011111111111*
L0924 11111111111111111111111111111111111111111111*
L0968 11111111111111111111111101111011011111111111*
L1496 11111111111111111111111111111111111111111111*
L1540 11111111111101111111111111110111011111111111*
L1584 11111111111111110111111111110111011111111111*
L1628 11111111111111111111011111110111011111111111*
L1672 11111111111111111111111101110111011111111111*
L1716 11110111111111111111111111110111011111111111*
L1760 11111111011111111111111111110111011111111111*
L2156 11111111111111111111111111111111111111111111*
L2200 11111011101110111011101110110111011111111111*
L2904 11111111111111111111111111111111111111111111*
L2948 01111111111111111111111111111111111101111111*
L3652 11111111111111111111111111111111111111111111*
L3696 01111111111111111111111111111111111110111111*
L4312 11111111111111111111111111111111111111111111*
L4356 01111111111111111111111111111111111110111001*
L5808 01010101010101011111000011100110110010101100*
L5852 0000010001110100000001000000111000110110*
C7492*`;

    const parsedWin = parseJedecText(winCuplJedec, 'GAL22V10D');
    expect(parsedWin.diagnostics).toHaveLength(0);
    expect(parsedWin.jedec?.deviceId).toBe('GAL22V10D');
    expect(parsedWin.jedec?.totalFuses).toBe(5828);
    expect(parsedWin.jedec?.fuseChecksum).toBe(0x71d7);

    const parsedGal = parseJedecText(galStudioJedec, 'GAL22V10D');
    expect(parsedGal.diagnostics).toHaveLength(0);
    expect(parsedGal.jedec?.totalFuses).toBe(5892);

    const modelWin = buildCompiledModelFromJedec(parsedWin.jedec!);
    const modelGal = buildCompiledModelFromJedec(parsedGal.jedec!);

    // Compare OLMC modes and fuse rows across all 8 used OLMCs (pins 23..16)
    for (let idx = 0; idx < 8; idx++) {
      expect(modelWin.olmcs[idx].mode).toBe(modelGal.olmcs[idx].mode);
      expect(modelWin.olmcs[idx].invertOutput).toBe(modelGal.olmcs[idx].invertOutput);
      expect(modelWin.olmcs[idx].dataRowActive).toEqual(modelGal.olmcs[idx].dataRowActive);
      expect(modelWin.olmcs[idx].oeRowActive).toEqual(modelGal.olmcs[idx].oeRowActive);
    }
  });
});

describe('V3 Features: GAL20V8D, Speed Grades, JEDEC Decompiler, FIELD, Truth Table & New Components', () => {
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

  it('decompiles JEDEC fuse maps back into CUPL with round-trip truth table equivalence', () => {
    const src = `
      Name     ROUNDTRIP;
      Device   g16v8;
      PIN 2    = A;
      PIN 3    = B;
      PIN 4    = C;
      PIN 19   = !Y_LOW;
      PIN 18   = Y_XOR;
      Y_LOW = A & B # C;
      Y_XOR = A $ B;
    `;
    const c1 = compileCuplProject(src, 'GAL16V8D');
    expect(c1.success).toBe(true);

    const decompiled = decompileJedecToCupl(c1.jedec!, c1.compiledModel!, 'ROUNDTRIP');
    expect(decompiled).toContain('Device   g16v8;');
    expect(decompiled).toContain('!Y_LOW =');

    const c2 = compileCuplProject(decompiled, 'GAL16V8D');
    expect(c2.success).toBe(true);

    const tt1 = generateTruthTable(c1.compiledModel!);
    const tt2 = generateTruthTable(c2.compiledModel!);
    expect(tt2.rows).toEqual(tt1.rows);

    const cuplTableText = formatTruthTableAsCupl(tt1);
    expect(cuplTableText).toContain('TABLE TT_IN => TT_OUT');
  });

  it('decompiles GAL22V10D registered JEDEC with active-low pin and .AR cleanly', () => {
    const src = `
      Name     REG22;
      Device   g22v10;
      PIN 1    = CLK;
      PIN 2    = RST;
      PIN 3    = D;
      PIN 23   = !Q;
      Q.D = D;
      Q.AR = RST;
    `;
    const c1 = compileCuplProject(src, 'GAL22V10D');
    expect(c1.success).toBe(true);

    const decompiled = decompileJedecToCupl(c1.jedec!, c1.compiledModel!, 'REG22');
    expect(decompiled).toContain('.AR =');
    const c2 = compileCuplProject(decompiled, 'GAL22V10D');
    expect(c2.success).toBe(true);

    const tt1 = generateTruthTable(c1.compiledModel!);
    const tt2 = generateTruthTable(c2.compiledModel!);
    expect(tt2.rows).toEqual(tt1.rows);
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

describe('V4 Features: ATF1504AS (PLCC44) & ATF1508AS (PLCC84) CPLDs', () => {
  it('defines ATF1504AS (PLCC44) and ATF1508AS (PLCC84) profiles, LAB geometry, speed grades (-7/-10/-15/-25), and 4-sided pin layouts', () => {
    const p1504 = getDeviceProfile('ATF1504AS');
    expect(p1504.packageType).toBe('PLCC44');
    expect(p1504.pinCount).toBe(44);
    expect(p1504.olmcs).toHaveLength(64);
    expect(p1504.labCount).toBe(4);
    expect(p1504.macrocellsPerLab).toBe(16);
    expect(p1504.isCpld).toBe(true);
    expect(p1504.supportedSpeedGrades).toEqual(['-7', '-10', '-15', '-25']);
    expect(p1504.totalFuses).toBe(20480);

    const p1508 = getDeviceProfile('ATF1508AS', '-7');
    expect(p1508.packageType).toBe('PLCC84');
    expect(p1508.pinCount).toBe(84);
    expect(p1508.olmcs).toHaveLength(128);
    expect(p1508.labCount).toBe(8);
    expect(p1508.timing.tPD_ps).toBe(7500);
    expect(getDeviceProfile('ATF1504AS', '-25').timing.tPD_ps).toBe(25000);
    // Clamping unsupported -5 grade on CPLD to -7
    expect(getDeviceProfile('ATF1504AS', '-5').timing.grade).toBe('-7');

    // PLCC44 counter-clockwise layout check (44 unique pins, 11 per side, pin 1 top-center)
    const layout44 = getPlccSideLayout(44);
    expect(layout44.top).toHaveLength(11);
    expect(layout44.top[5]).toBe(1);
    const all44 = new Set([...layout44.top, ...layout44.left, ...layout44.bottom, ...layout44.right]);
    expect(all44.size).toBe(44);

    // PLCC84 counter-clockwise layout check (84 unique pins, 21 per side, pin 1 top-center)
    const layout84 = getPlccSideLayout(84);
    expect(layout84.top).toHaveLength(21);
    expect(layout84.top[10]).toBe(1);
    const all84 = new Set([...layout84.top, ...layout84.left, ...layout84.bottom, ...layout84.right]);
    expect(all84.size).toBe(84);

    // 4-sided VirtualLab component pins for ATF1504AS
    const plccPins = getComponentPins(
      { id: 'u1', type: 'gal_chip', label: 'CPLD', x: 0, y: 0, props: {} },
      'ATF1504AS'
    );
    expect(plccPins).toHaveLength(44);
    expect(new Set(plccPins.map((p) => p.side))).toEqual(new Set(['top', 'left', 'bottom', 'right']));
  });

  it('compiles CPLD extensions (NODE, .T, .AR, .AP, .CK, .CE, cascade expanders) and enforces GAL vs CPLD semantic rules', () => {
    const cpldSrc = `
      Name     CPLD_TEST ;
      Device   f1504as ;
      PIN 43 = CLK ;
      PIN 4  = EN ;
      PIN 5  = RST ;
      PIN 6  = SET ;
      PIN 8  = AUX_CLK ;
      PIN [9,11,12,14] = [A0..A3] ;
      NODE MID ;
      PIN 41 = Q0 ;
      PIN 40 = Q1 ;
      PIN 39 = Q2 ;
      PIN 37 = XOR4 ;

      MID.D  = A0 & A1 ;
      MID.AR = RST ;
      Q0.T   = 'b'1 ;
      Q0.CE  = EN ;
      Q0.AR  = RST ;
      Q1.D   = MID ;
      Q1.AP  = SET ;
      Q2.D   = A2 ;
      Q2.CK  = AUX_CLK ;
      /* 4-variable XOR expands to 8 product terms -> uses cascade expander (>5 direct PTs) */
      XOR4   = A0 $ A1 $ A2 $ A3 ;
    `;
    const res = compileCuplProject(cpldSrc, 'ATF1504AS');
    expect(res.success).toBe(true);
    expect(res.compiledModel?.isCpld).toBe(true);
    expect(res.compiledModel?.olmcs.some((o) => o.isBuriedNode && o.signalName === 'MID')).toBe(true);
    expect(res.fitResult?.olmcs.some((o) => o.isBuriedNode && o.signalName === 'MID')).toBe(true);
    const xorFit = res.fitResult?.olmcs.find((o) => o.signalName === 'XOR4');
    expect(xorFit).toBeDefined();
    expect(xorFit!.dataProductTerms.length).toBe(8);
    expect((xorFit!.cascadeExpandersUsed ?? 0)).toBeGreaterThan(0);

    // Reject CPLD-only extensions on GAL16V8D
    const badGalNode = compileCuplProject(`Device g16v8;\nPIN 2 = A;\nPIN 19 = Y;\nNODE N1;\nN1 = A;\nY = N1;`, 'GAL16V8D');
    expect(badGalNode.success).toBe(false);
    expect(badGalNode.diagnostics.some((d) => /NODE/i.test(d.message))).toBe(true);

    const badGalT = compileCuplProject(`Device g22v10;\nPIN 1 = CLK;\nPIN 23 = Q;\nQ.T = 'b'1;`, 'GAL22V10D');
    expect(badGalT.success).toBe(false);
    expect(badGalT.diagnostics.some((d) => /\.T/i.test(d.message))).toBe(true);

    // Reject .SP on ATF1504AS with hint for .AP
    const badCpldSp = compileCuplProject(`Device f1504as;\nPIN 43 = CLK;\nPIN 4 = S;\nPIN 41 = Q;\nQ.D = 'b'1;\nQ.SP = S;`, 'ATF1504AS');
    expect(badCpldSp.success).toBe(false);
    expect(badCpldSp.diagnostics.some((d) => /\.AP/i.test(d.message))).toBe(true);
  });

  it('simulates CPLD NODE, .T toggle, .CE clock enable, .AR/.AP, custom .CK, and truth tables', () => {
    const src = `
      Device f1504as ;
      PIN 43 = CLK ;
      PIN 4  = EN ;
      PIN 5  = RST ;
      PIN 6  = SET ;
      PIN 8  = ALT_CLK ;
      PIN 9  = D_ALT ;
      NODE MID ;
      PIN 41 = QT ;
      PIN 40 = QP ;
      PIN 39 = QALT ;

      MID.D   = !MID ;
      MID.AR  = RST ;
      QT.T    = MID ;
      QT.CE   = EN ;
      QT.AR   = RST ;
      QP.D    = 'b'0 ;
      QP.AP   = SET ;
      QALT.D  = D_ALT ;
      QALT.CK = ALT_CLK ;
    `;
    const compiled = compileCuplProject(src, 'ATF1504AS');
    expect(compiled.success).toBe(true);

    const engine = new DigitalSimulationEngine({
      deviceId: 'ATF1504AS',
      speedGrade: '-10',
      compiledModel: compiled.compiledModel!,
      components: [
        { id: 'u1', type: 'gal_chip', label: 'CPLD1', x: 0, y: 0, props: {} },
        { id: 'clk', type: 'clock', label: 'CLK', x: 0, y: 0, props: { frequency: 10, unit: 'MHz', initialLevel: '0', enabled: true } },
        { id: 'sw_en', type: 'switch', label: 'EN', x: 0, y: 0, props: { value: '1' } },
        { id: 'sw_rst', type: 'switch', label: 'RST', x: 0, y: 0, props: { value: '0' } },
        { id: 'sw_set', type: 'switch', label: 'SET', x: 0, y: 0, props: { value: '0' } },
        { id: 'sw_aclk', type: 'switch', label: 'ALT_CLK', x: 0, y: 0, props: { value: '0' } },
        { id: 'sw_dalt', type: 'switch', label: 'D_ALT', x: 0, y: 0, props: { value: '1' } },
      ],
      wires: [
        { id: 'w1', name: 'CLK', from: { componentId: 'clk', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '43' } },
        { id: 'w2', name: 'EN', from: { componentId: 'sw_en', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '4' } },
        { id: 'w3', name: 'RST', from: { componentId: 'sw_rst', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '5' } },
        { id: 'w4', name: 'SET', from: { componentId: 'sw_set', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '6' } },
        { id: 'w5', name: 'ALT_CLK', from: { componentId: 'sw_aclk', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '8' } },
        { id: 'w6', name: 'D_ALT', from: { componentId: 'sw_dalt', pinId: 'OUT' }, to: { componentId: 'u1', pinId: '9' } },
        { id: 'w7', name: 'QT', from: { componentId: 'u1', pinId: '41' }, to: { componentId: 'u1', pinId: '41' } },
      ],
      buses: [],
      mode: 'ideal',
      referenceClockId: 'clk',
      testSteps: [],
      assertions: [],
    });

    // Cycle 1: MID 0 -> 1, QT sees old MID=0 -> stays 0
    engine.stepRisingEdge();
    expect(engine.getSnapshot().wireStates['MID']).toBe('1');
    expect(engine.getSnapshot().pinStates['u1:41']).toBe('0');

    // Cycle 2: MID 1 -> 0, QT sees old MID=1 & EN=1 -> toggles 0 -> 1
    engine.stepRisingEdge();
    expect(engine.getSnapshot().wireStates['MID']).toBe('0');
    expect(engine.getSnapshot().pinStates['u1:41']).toBe('1');

    // Disable EN=0, advance 2 edges -> QT stays latched at 1 even when MID=1
    engine.setSwitchValue('sw_en', '0');
    engine.runCycles(2);
    expect(engine.getSnapshot().pinStates['u1:41']).toBe('1');

    // Async .AP sets QP=1 immediately
    engine.setSwitchValue('sw_set', '1');
    expect(engine.getSnapshot().pinStates['u1:40']).toBe('1');

    // Async .AR resets QT=0 immediately
    engine.setSwitchValue('sw_rst', '1');
    expect(engine.getSnapshot().pinStates['u1:41']).toBe('0');
    expect(engine.getSnapshot().wireStates['MID']).toBe('0');

    // Custom .CK on ALT_CLK latches D_ALT=1 into QALT on rising edge of ALT_CLK
    engine.setSwitchValue('sw_aclk', '1');
    expect(engine.getSnapshot().pinStates['u1:39']).toBe('1');

    // Truth table generator works on CPLD model including NODE columns
    const tt = generateTruthTable(compiled.compiledModel!);
    expect(tt.rows.length).toBeGreaterThan(0);
    expect(tt.outputs.some((o) => o.label === 'MID')).toBe(true);
  });

  it('exports orientational CPLD JEDEC with @CPLD_META round-trip and rejects external binary ATF JEDEC', () => {
    const src = `
      Name     META_1504 ;
      Device   f1504as ;
      PIN 43 = CLK ;
      PIN 4  = A ;
      NODE B_REG ;
      PIN 41 = Y ;
      B_REG.D = A ;
      Y = B_REG ;
    `;
    const compiled = compileCuplProject(src, 'ATF1504AS');
    expect(compiled.success).toBe(true);
    expect(compiled.jedec?.isOrientational).toBe(true);
    expect(compiled.jedec?.totalFuses).toBe(20480);
    expect(compiled.jedec?.rawText).toContain('ORIENTACNI_JEDEC');
    expect(compiled.jedec?.rawText).toContain('@CPLD_META');

    const parsed = parseJedecText(compiled.jedec!.rawText, 'ATF1504AS');
    expect(parsed.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(parsed.jedec?.isOrientational).toBe(true);
    expect(parsed.jedec?.notes.some((n) => n.includes('B_REG'))).toBe(true);

    const restored = buildCompiledModelFromJedec(parsed.jedec!);
    expect(restored.isCpld).toBe(true);
    expect(restored.olmcs.some((o) => o.isBuriedNode && o.signalName === 'B_REG')).toBe(true);

    const decompiled = decompileJedecToCupl(parsed.jedec!, restored, 'META_1504');
    expect(decompiled).toContain('NODE');
    expect(decompiled).toContain('B_REG.D = A');

    // External binary ATF1504 JEDEC without @CPLD_META should produce an explicit explanatory error
    const externalBinaryJedec = `
      NOTE Atmel Fitter ATF1504AS*
      QP44*
      QF20480*
      L00000 11111111111111111111111111111111*
      C0000*
    `;
    const badExternal = parseJedecText(externalBinaryJedec, 'ATF1504AS');
    expect(badExternal.diagnostics.some((d) => d.severity === 'error' && /nezveřejnil/i.test(d.message))).toBe(true);
  });

  it('verifies ATF1504AS counter and ATF1508AS bus/FSM example runtime behavior', () => {
    const examples = createExampleProjects();
    const ex1504 = examples.find((p) => p.id === 'example-atf1504-counter')!;
    const c1504 = compileCuplProject(ex1504.cuplSource, ex1504.deviceId);
    expect(c1504.success).toBe(true);

    const eng1504 = new DigitalSimulationEngine({
      deviceId: ex1504.deviceId,
      speedGrade: ex1504.speedGrade,
      compiledModel: c1504.compiledModel!,
      components: ex1504.components,
      wires: ex1504.wires,
      buses: ex1504.buses,
      mode: 'timing',
      referenceClockId: ex1504.referenceClockId,
      testSteps: ex1504.testSteps,
      assertions: ex1504.assertions,
    });
    const res1504 = eng1504.runCycles(8);
    expect(res1504.haltedOnViolation).toBe(false);
    expect(eng1504.getSnapshot().violations).toHaveLength(0);
    // After 8 cycles (with initial 0 -> 8 mod 16 = 8 -> Q3=1, Q2=0, Q1=0, Q0=0)
    expect(eng1504.getSnapshot().wireStates['Q3']).toBe('1');
    expect(eng1504.getSnapshot().wireStates['Q2']).toBe('0');

    const ex1508 = examples.find((p) => p.id === 'example-atf1508-bus-fsm')!;
    const c1508 = compileCuplProject(ex1508.cuplSource, ex1508.deviceId);
    expect(c1508.success).toBe(true);

    const eng1508 = new DigitalSimulationEngine({
      deviceId: ex1508.deviceId,
      speedGrade: ex1508.speedGrade,
      compiledModel: c1508.compiledModel!,
      components: ex1508.components,
      wires: ex1508.wires,
      buses: ex1508.buses,
      mode: 'timing',
      referenceClockId: ex1508.referenceClockId,
      testSteps: ex1508.testSteps,
      assertions: ex1508.assertions,
    });
    const res1508 = eng1508.runCycles(6);
    expect(res1508.haltedOnViolation).toBe(false);
    expect(eng1508.getSnapshot().violations).toHaveLength(0);
    expect(eng1508.getSnapshot().wireStates['ROM_CS']).toBe('0');
  });
});


