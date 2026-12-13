import { describe, expect, it } from 'vitest';
import { lexCupl } from '../cupl/lexer';
import { parseCupl } from '../cupl/parser';
import { compileCuplProject } from '../cupl/compiler';
import { formatSopTerms, minimizeSop } from '../ir/optimizer';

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
