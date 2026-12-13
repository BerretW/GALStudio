import { describe, expect, it } from 'vitest';
import { compileCuplProject } from '../cupl/compiler';
import { generateTruthTable } from '../ir/truthTable';
import { buildCompiledModelFromJedec, decompileJedecToCupl, parseJedecText } from '../jedec/jedec';
import { DigitalSimulationEngine } from '../sim/engine';
import { getComponentPins } from '../sim/components';
import { getDeviceProfile, getPlccSideLayout } from '../devices/profiles';
import { createExampleProjects } from '../project/examples';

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
