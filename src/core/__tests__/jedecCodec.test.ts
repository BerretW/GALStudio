import { describe, expect, it } from 'vitest';
import { compileCuplProject } from '../cupl/compiler';
import { formatTruthTableAsCupl, generateTruthTable } from '../ir/truthTable';
import { buildCompiledModelFromJedec, decompileJedecToCupl, parseJedecText } from '../jedec/jedec';

describe('JEDEC Codec, WinCUPL Import & Decompiler', () => {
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
});
