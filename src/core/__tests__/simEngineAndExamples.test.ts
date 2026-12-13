import { describe, expect, it } from 'vitest';
import { compileCuplProject } from '../cupl/compiler';
import { DigitalSimulationEngine } from '../sim/engine';
import { createExampleProjects } from '../project/examples';
import {
  checkDeviceSwitchCompatibility,
  exportProjectToJson,
  importProjectFromJson,
} from '../project/storage';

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
