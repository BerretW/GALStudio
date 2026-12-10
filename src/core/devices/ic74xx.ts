import type { Ic74xxId, IcModelProfile, IcOutputRule, IcPinModel, LogicValue } from '../types';

function makeQuad2InPins(): IcPinModel[] {
  return [
    { pin: 1, name: '1A', direction: 'input' },
    { pin: 2, name: '1B', direction: 'input' },
    { pin: 3, name: '1Y', direction: 'output' },
    { pin: 4, name: '2A', direction: 'input' },
    { pin: 5, name: '2B', direction: 'input' },
    { pin: 6, name: '2Y', direction: 'output' },
    { pin: 7, name: 'GND', direction: 'power', powerRail: 'GND' },
    { pin: 8, name: '3Y', direction: 'output' },
    { pin: 9, name: '3A', direction: 'input' },
    { pin: 10, name: '3B', direction: 'input' },
    { pin: 11, name: '4Y', direction: 'output' },
    { pin: 12, name: '4A', direction: 'input' },
    { pin: 13, name: '4B', direction: 'input' },
    { pin: 14, name: 'VCC', direction: 'power', powerRail: 'VCC' },
  ];
}

function makeQuad2InOutputs(op: 'AND' | 'OR' | 'NAND' | 'NOR' | 'XOR'): IcOutputRule[] {
  return [
    { kind: 'gate', outputPin: 3, op, inputs: [1, 2] },
    { kind: 'gate', outputPin: 6, op, inputs: [4, 5] },
    { kind: 'gate', outputPin: 8, op, inputs: [9, 10] },
    { kind: 'gate', outputPin: 11, op, inputs: [12, 13] },
  ];
}

export const IC_74XX_PROFILES: Record<Ic74xxId, IcModelProfile> = {
  '74HCT00': {
    id: '74HCT00',
    name: '74HCT00',
    description: 'Quad 2-Input NAND Gate (DIP14)',
    packageType: 'DIP14',
    pinCount: 14,
    tPD_ps: 10_000,
    tOE_ps: 0,
    pins: makeQuad2InPins(),
    outputs: makeQuad2InOutputs('NAND'),
  },
  '74HCT08': {
    id: '74HCT08',
    name: '74HCT08',
    description: 'Quad 2-Input AND Gate (DIP14)',
    packageType: 'DIP14',
    pinCount: 14,
    tPD_ps: 10_000,
    tOE_ps: 0,
    pins: makeQuad2InPins(),
    outputs: makeQuad2InOutputs('AND'),
  },
  '74HCT32': {
    id: '74HCT32',
    name: '74HCT32',
    description: 'Quad 2-Input OR Gate (DIP14)',
    packageType: 'DIP14',
    pinCount: 14,
    tPD_ps: 10_000,
    tOE_ps: 0,
    pins: makeQuad2InPins(),
    outputs: makeQuad2InOutputs('OR'),
  },
  '74HCT86': {
    id: '74HCT86',
    name: '74HCT86',
    description: 'Quad 2-Input XOR Gate (DIP14)',
    packageType: 'DIP14',
    pinCount: 14,
    tPD_ps: 12_000,
    tOE_ps: 0,
    pins: makeQuad2InPins(),
    outputs: makeQuad2InOutputs('XOR'),
  },
  '74HCT04': {
    id: '74HCT04',
    name: '74HCT04',
    description: 'Hex Inverter (DIP14)',
    packageType: 'DIP14',
    pinCount: 14,
    tPD_ps: 9_000,
    tOE_ps: 0,
    pins: [
      { pin: 1, name: '1A', direction: 'input' },
      { pin: 2, name: '1Y', direction: 'output' },
      { pin: 3, name: '2A', direction: 'input' },
      { pin: 4, name: '2Y', direction: 'output' },
      { pin: 5, name: '3A', direction: 'input' },
      { pin: 6, name: '3Y', direction: 'output' },
      { pin: 7, name: 'GND', direction: 'power', powerRail: 'GND' },
      { pin: 8, name: '4Y', direction: 'output' },
      { pin: 9, name: '4A', direction: 'input' },
      { pin: 10, name: '5Y', direction: 'output' },
      { pin: 11, name: '5A', direction: 'input' },
      { pin: 12, name: '6Y', direction: 'output' },
      { pin: 13, name: '6A', direction: 'input' },
      { pin: 14, name: 'VCC', direction: 'power', powerRail: 'VCC' },
    ],
    outputs: [
      { kind: 'gate', outputPin: 2, op: 'NOT', inputs: [1] },
      { kind: 'gate', outputPin: 4, op: 'NOT', inputs: [3] },
      { kind: 'gate', outputPin: 6, op: 'NOT', inputs: [5] },
      { kind: 'gate', outputPin: 8, op: 'NOT', inputs: [9] },
      { kind: 'gate', outputPin: 10, op: 'NOT', inputs: [11] },
      { kind: 'gate', outputPin: 12, op: 'NOT', inputs: [13] },
    ],
  },
  '74HCT138': {
    id: '74HCT138',
    name: '74HCT138',
    description: '3-to-8 Line Decoder / Demultiplexer (DIP16)',
    packageType: 'DIP16',
    pinCount: 16,
    tPD_ps: 18_000,
    tOE_ps: 0,
    pins: [
      { pin: 1, name: 'A0', direction: 'input' },
      { pin: 2, name: 'A1', direction: 'input' },
      { pin: 3, name: 'A2', direction: 'input' },
      { pin: 4, name: '/E1', direction: 'input' },
      { pin: 5, name: '/E2', direction: 'input' },
      { pin: 6, name: 'E3', direction: 'input' },
      { pin: 7, name: '/Y7', direction: 'output' },
      { pin: 8, name: 'GND', direction: 'power', powerRail: 'GND' },
      { pin: 9, name: '/Y6', direction: 'output' },
      { pin: 10, name: '/Y5', direction: 'output' },
      { pin: 11, name: '/Y4', direction: 'output' },
      { pin: 12, name: '/Y3', direction: 'output' },
      { pin: 13, name: '/Y2', direction: 'output' },
      { pin: 14, name: '/Y1', direction: 'output' },
      { pin: 15, name: '/Y0', direction: 'output' },
      { pin: 16, name: 'VCC', direction: 'power', powerRail: 'VCC' },
    ],
    outputs: [
      { kind: 'decoder', outputPin: 15, activeLowOutput: true, enables: [{ pin: 4, activeHigh: false }, { pin: 5, activeHigh: false }, { pin: 6, activeHigh: true }], selectPins: [1, 2, 3], matchCode: 0 },
      { kind: 'decoder', outputPin: 14, activeLowOutput: true, enables: [{ pin: 4, activeHigh: false }, { pin: 5, activeHigh: false }, { pin: 6, activeHigh: true }], selectPins: [1, 2, 3], matchCode: 1 },
      { kind: 'decoder', outputPin: 13, activeLowOutput: true, enables: [{ pin: 4, activeHigh: false }, { pin: 5, activeHigh: false }, { pin: 6, activeHigh: true }], selectPins: [1, 2, 3], matchCode: 2 },
      { kind: 'decoder', outputPin: 12, activeLowOutput: true, enables: [{ pin: 4, activeHigh: false }, { pin: 5, activeHigh: false }, { pin: 6, activeHigh: true }], selectPins: [1, 2, 3], matchCode: 3 },
      { kind: 'decoder', outputPin: 11, activeLowOutput: true, enables: [{ pin: 4, activeHigh: false }, { pin: 5, activeHigh: false }, { pin: 6, activeHigh: true }], selectPins: [1, 2, 3], matchCode: 4 },
      { kind: 'decoder', outputPin: 10, activeLowOutput: true, enables: [{ pin: 4, activeHigh: false }, { pin: 5, activeHigh: false }, { pin: 6, activeHigh: true }], selectPins: [1, 2, 3], matchCode: 5 },
      { kind: 'decoder', outputPin: 9, activeLowOutput: true, enables: [{ pin: 4, activeHigh: false }, { pin: 5, activeHigh: false }, { pin: 6, activeHigh: true }], selectPins: [1, 2, 3], matchCode: 6 },
      { kind: 'decoder', outputPin: 7, activeLowOutput: true, enables: [{ pin: 4, activeHigh: false }, { pin: 5, activeHigh: false }, { pin: 6, activeHigh: true }], selectPins: [1, 2, 3], matchCode: 7 },
    ],
  },
  '74HCT139': {
    id: '74HCT139',
    name: '74HCT139',
    description: 'Dual 2-to-4 Line Decoder / Demultiplexer (DIP16)',
    packageType: 'DIP16',
    pinCount: 16,
    tPD_ps: 17_000,
    tOE_ps: 0,
    pins: [
      { pin: 1, name: '1/E', direction: 'input' },
      { pin: 2, name: '1A0', direction: 'input' },
      { pin: 3, name: '1A1', direction: 'input' },
      { pin: 4, name: '1/Y0', direction: 'output' },
      { pin: 5, name: '1/Y1', direction: 'output' },
      { pin: 6, name: '1/Y2', direction: 'output' },
      { pin: 7, name: '1/Y3', direction: 'output' },
      { pin: 8, name: 'GND', direction: 'power', powerRail: 'GND' },
      { pin: 9, name: '2/Y3', direction: 'output' },
      { pin: 10, name: '2/Y2', direction: 'output' },
      { pin: 11, name: '2/Y1', direction: 'output' },
      { pin: 12, name: '2/Y0', direction: 'output' },
      { pin: 13, name: '2A1', direction: 'input' },
      { pin: 14, name: '2A0', direction: 'input' },
      { pin: 15, name: '2/E', direction: 'input' },
      { pin: 16, name: 'VCC', direction: 'power', powerRail: 'VCC' },
    ],
    outputs: [
      { kind: 'decoder', outputPin: 4, activeLowOutput: true, enables: [{ pin: 1, activeHigh: false }], selectPins: [2, 3], matchCode: 0 },
      { kind: 'decoder', outputPin: 5, activeLowOutput: true, enables: [{ pin: 1, activeHigh: false }], selectPins: [2, 3], matchCode: 1 },
      { kind: 'decoder', outputPin: 6, activeLowOutput: true, enables: [{ pin: 1, activeHigh: false }], selectPins: [2, 3], matchCode: 2 },
      { kind: 'decoder', outputPin: 7, activeLowOutput: true, enables: [{ pin: 1, activeHigh: false }], selectPins: [2, 3], matchCode: 3 },
      { kind: 'decoder', outputPin: 12, activeLowOutput: true, enables: [{ pin: 15, activeHigh: false }], selectPins: [14, 13], matchCode: 0 },
      { kind: 'decoder', outputPin: 11, activeLowOutput: true, enables: [{ pin: 15, activeHigh: false }], selectPins: [14, 13], matchCode: 1 },
      { kind: 'decoder', outputPin: 10, activeLowOutput: true, enables: [{ pin: 15, activeHigh: false }], selectPins: [14, 13], matchCode: 2 },
      { kind: 'decoder', outputPin: 9, activeLowOutput: true, enables: [{ pin: 15, activeHigh: false }], selectPins: [14, 13], matchCode: 3 },
    ],
  },
  '74HCT244': {
    id: '74HCT244',
    name: '74HCT244',
    description: 'Octal 3-State Buffer/Line Driver (DIP20)',
    packageType: 'DIP20',
    pinCount: 20,
    tPD_ps: 11_000,
    tOE_ps: 14_000,
    pins: [
      { pin: 1, name: '1/OE', direction: 'input' },
      { pin: 2, name: '1A0', direction: 'input' },
      { pin: 3, name: '2Y0', direction: 'output' },
      { pin: 4, name: '1A1', direction: 'input' },
      { pin: 5, name: '2Y1', direction: 'output' },
      { pin: 6, name: '1A2', direction: 'input' },
      { pin: 7, name: '2Y2', direction: 'output' },
      { pin: 8, name: '1A3', direction: 'input' },
      { pin: 9, name: '2Y3', direction: 'output' },
      { pin: 10, name: 'GND', direction: 'power', powerRail: 'GND' },
      { pin: 11, name: '2A3', direction: 'input' },
      { pin: 12, name: '1Y3', direction: 'output' },
      { pin: 13, name: '2A2', direction: 'input' },
      { pin: 14, name: '1Y2', direction: 'output' },
      { pin: 15, name: '2A1', direction: 'input' },
      { pin: 16, name: '1Y1', direction: 'output' },
      { pin: 17, name: '2A0', direction: 'input' },
      { pin: 18, name: '1Y0', direction: 'output' },
      { pin: 19, name: '2/OE', direction: 'input' },
      { pin: 20, name: 'VCC', direction: 'power', powerRail: 'VCC' },
    ],
    outputs: [
      { kind: 'gate', outputPin: 18, op: 'BUF', inputs: [2], oePin: 1, oeActiveLow: true },
      { kind: 'gate', outputPin: 16, op: 'BUF', inputs: [4], oePin: 1, oeActiveLow: true },
      { kind: 'gate', outputPin: 14, op: 'BUF', inputs: [6], oePin: 1, oeActiveLow: true },
      { kind: 'gate', outputPin: 12, op: 'BUF', inputs: [8], oePin: 1, oeActiveLow: true },
      { kind: 'gate', outputPin: 3, op: 'BUF', inputs: [17], oePin: 19, oeActiveLow: true },
      { kind: 'gate', outputPin: 5, op: 'BUF', inputs: [15], oePin: 19, oeActiveLow: true },
      { kind: 'gate', outputPin: 7, op: 'BUF', inputs: [13], oePin: 19, oeActiveLow: true },
      { kind: 'gate', outputPin: 9, op: 'BUF', inputs: [11], oePin: 19, oeActiveLow: true },
    ],
  },
  '74HCT688': {
    id: '74HCT688',
    name: '74HCT688',
    description: '8-Bit Identity Comparator P=Q (DIP20)',
    packageType: 'DIP20',
    pinCount: 20,
    tPD_ps: 18_000,
    tOE_ps: 0,
    pins: [
      { pin: 1, name: '/G', direction: 'input' },
      { pin: 2, name: 'P0', direction: 'input' },
      { pin: 3, name: 'Q0', direction: 'input' },
      { pin: 4, name: 'P1', direction: 'input' },
      { pin: 5, name: 'Q1', direction: 'input' },
      { pin: 6, name: 'P2', direction: 'input' },
      { pin: 7, name: 'Q2', direction: 'input' },
      { pin: 8, name: 'P3', direction: 'input' },
      { pin: 9, name: 'Q3', direction: 'input' },
      { pin: 10, name: 'GND', direction: 'power', powerRail: 'GND' },
      { pin: 11, name: 'P4', direction: 'input' },
      { pin: 12, name: 'Q4', direction: 'input' },
      { pin: 13, name: 'P5', direction: 'input' },
      { pin: 14, name: 'Q5', direction: 'input' },
      { pin: 15, name: 'P6', direction: 'input' },
      { pin: 16, name: 'Q6', direction: 'input' },
      { pin: 17, name: 'P7', direction: 'input' },
      { pin: 18, name: 'Q7', direction: 'input' },
      { pin: 19, name: '/P=Q', direction: 'output' },
      { pin: 20, name: 'VCC', direction: 'power', powerRail: 'VCC' },
    ],
    outputs: [
      {
        kind: 'eq_comparator',
        outputPin: 19,
        activeLowOutput: true,
        enablePin: 1,
        enableActiveLow: true,
        pairs: [
          [2, 3],
          [4, 5],
          [6, 7],
          [8, 9],
          [11, 12],
          [13, 14],
          [15, 16],
          [17, 18],
        ],
      },
    ],
  },
  '74HCT74': {
    id: '74HCT74',
    name: '74HCT74',
    description: 'Dual D Flip-Flop w/ Preset & Clear (DIP14)',
    packageType: 'DIP14',
    pinCount: 14,
    tPD_ps: 14_000,
    tOE_ps: 0,
    pins: [
      { pin: 1, name: '1/CLR', direction: 'input' },
      { pin: 2, name: '1D', direction: 'input' },
      { pin: 3, name: '1CLK', direction: 'input' },
      { pin: 4, name: '1/PRE', direction: 'input' },
      { pin: 5, name: '1Q', direction: 'output' },
      { pin: 6, name: '1/Q', direction: 'output' },
      { pin: 7, name: 'GND', direction: 'power', powerRail: 'GND' },
      { pin: 8, name: '2/Q', direction: 'output' },
      { pin: 9, name: '2Q', direction: 'output' },
      { pin: 10, name: '2/PRE', direction: 'input' },
      { pin: 11, name: '2CLK', direction: 'input' },
      { pin: 12, name: '2D', direction: 'input' },
      { pin: 13, name: '2/CLR', direction: 'input' },
      { pin: 14, name: 'VCC', direction: 'power', powerRail: 'VCC' },
    ],
    outputs: [],
  },
  '74HCT151': {
    id: '74HCT151',
    name: '74HCT151',
    description: '8-to-1 Line Multiplexer (DIP16)',
    packageType: 'DIP16',
    pinCount: 16,
    tPD_ps: 16_000,
    tOE_ps: 0,
    pins: [
      { pin: 1, name: 'D3', direction: 'input' },
      { pin: 2, name: 'D2', direction: 'input' },
      { pin: 3, name: 'D1', direction: 'input' },
      { pin: 4, name: 'D0', direction: 'input' },
      { pin: 5, name: 'Y', direction: 'output' },
      { pin: 6, name: '/W', direction: 'output' },
      { pin: 7, name: '/E', direction: 'input' },
      { pin: 8, name: 'GND', direction: 'power', powerRail: 'GND' },
      { pin: 9, name: 'S2', direction: 'input' },
      { pin: 10, name: 'S1', direction: 'input' },
      { pin: 11, name: 'S0', direction: 'input' },
      { pin: 12, name: 'D7', direction: 'input' },
      { pin: 13, name: 'D6', direction: 'input' },
      { pin: 14, name: 'D5', direction: 'input' },
      { pin: 15, name: 'D4', direction: 'input' },
      { pin: 16, name: 'VCC', direction: 'power', powerRail: 'VCC' },
    ],
    outputs: [
      {
        kind: 'mux8',
        outputPin: 5,
        inverted: false,
        enablePin: 7,
        enableActiveLow: true,
        selectPins: [11, 10, 9],
        dataPins: [4, 3, 2, 1, 15, 14, 13, 12],
      },
      {
        kind: 'mux8',
        outputPin: 6,
        inverted: true,
        enablePin: 7,
        enableActiveLow: true,
        selectPins: [11, 10, 9],
        dataPins: [4, 3, 2, 1, 15, 14, 13, 12],
      },
    ],
  },
  '74HCT161': {
    id: '74HCT161',
    name: '74HCT161',
    description: '4-Bit Synchronous Binary Counter (DIP16)',
    packageType: 'DIP16',
    pinCount: 16,
    tPD_ps: 18_000,
    tOE_ps: 0,
    pins: [
      { pin: 1, name: '/MR', direction: 'input' },
      { pin: 2, name: 'CP', direction: 'input' },
      { pin: 3, name: 'D0', direction: 'input' },
      { pin: 4, name: 'D1', direction: 'input' },
      { pin: 5, name: 'D2', direction: 'input' },
      { pin: 6, name: 'D3', direction: 'input' },
      { pin: 7, name: 'CEP', direction: 'input' },
      { pin: 8, name: 'GND', direction: 'power', powerRail: 'GND' },
      { pin: 9, name: '/PE', direction: 'input' },
      { pin: 10, name: 'CET', direction: 'input' },
      { pin: 11, name: 'Q3', direction: 'output' },
      { pin: 12, name: 'Q2', direction: 'output' },
      { pin: 13, name: 'Q1', direction: 'output' },
      { pin: 14, name: 'Q0', direction: 'output' },
      { pin: 15, name: 'TC', direction: 'output' },
      { pin: 16, name: 'VCC', direction: 'power', powerRail: 'VCC' },
    ],
    outputs: [],
  },
  '74HCT573': {
    id: '74HCT573',
    name: '74HCT573',
    description: 'Octal D-Type Transparent Latch 3-State (DIP20)',
    packageType: 'DIP20',
    pinCount: 20,
    tPD_ps: 14_000,
    tOE_ps: 15_000,
    pins: [
      { pin: 1, name: '/OE', direction: 'input' },
      { pin: 2, name: 'D0', direction: 'input' },
      { pin: 3, name: 'D1', direction: 'input' },
      { pin: 4, name: 'D2', direction: 'input' },
      { pin: 5, name: 'D3', direction: 'input' },
      { pin: 6, name: 'D4', direction: 'input' },
      { pin: 7, name: 'D5', direction: 'input' },
      { pin: 8, name: 'D6', direction: 'input' },
      { pin: 9, name: 'D7', direction: 'input' },
      { pin: 10, name: 'GND', direction: 'power', powerRail: 'GND' },
      { pin: 11, name: 'LE', direction: 'input' },
      { pin: 12, name: 'Q7', direction: 'output' },
      { pin: 13, name: 'Q6', direction: 'output' },
      { pin: 14, name: 'Q5', direction: 'output' },
      { pin: 15, name: 'Q4', direction: 'output' },
      { pin: 16, name: 'Q3', direction: 'output' },
      { pin: 17, name: 'Q2', direction: 'output' },
      { pin: 18, name: 'Q1', direction: 'output' },
      { pin: 19, name: 'Q0', direction: 'output' },
      { pin: 20, name: 'VCC', direction: 'power', powerRail: 'VCC' },
    ],
    outputs: [],
  },
};

export function getIc74xxProfile(id: string): IcModelProfile {
  return IC_74XX_PROFILES[id as Ic74xxId] ?? IC_74XX_PROFILES['74HCT00'];
}

/**
 * 4-state IEEE-1164 style gate evaluation.
 */
export function evalLogicGate4State(
  op: 'AND' | 'OR' | 'NAND' | 'NOR' | 'XOR' | 'NOT' | 'BUF',
  inputs: LogicValue[]
): LogicValue {
  const norm = inputs.map((v) => (v === 'Z' ? 'X' : v));
  if (op === 'BUF') return norm[0] ?? 'X';
  if (op === 'NOT') {
    const v = norm[0] ?? 'X';
    return v === '1' ? '0' : v === '0' ? '1' : 'X';
  }
  if (op === 'AND' || op === 'NAND') {
    if (norm.some((v) => v === '0')) return op === 'AND' ? '0' : '1';
    if (norm.some((v) => v === 'X')) return 'X';
    return op === 'AND' ? '1' : '0';
  }
  if (op === 'OR' || op === 'NOR') {
    if (norm.some((v) => v === '1')) return op === 'OR' ? '1' : '0';
    if (norm.some((v) => v === 'X')) return 'X';
    return op === 'OR' ? '0' : '1';
  }
  // XOR
  if (norm.some((v) => v === 'X')) return 'X';
  const ones = norm.filter((v) => v === '1').length;
  return ones % 2 === 1 ? '1' : '0';
}

export function evalIcOutputRule(
  rule: IcOutputRule,
  readPin: (pin: number) => LogicValue
): { value: LogicValue; isOeTransition: boolean } {
  if (rule.kind === 'gate') {
    let oeEnabled: LogicValue = '1';
    if (rule.oePin !== undefined) {
      const oeRaw = readPin(rule.oePin);
      if (oeRaw === 'X' || oeRaw === 'Z') oeEnabled = 'X';
      else oeEnabled = rule.oeActiveLow ? (oeRaw === '0' ? '1' : '0') : oeRaw;
    }
    if (oeEnabled === '0') {
      return { value: 'Z', isOeTransition: true };
    }
    if (oeEnabled === 'X') {
      return { value: 'X', isOeTransition: true };
    }
    const inVals = rule.inputs.map(readPin);
    return { value: evalLogicGate4State(rule.op, inVals), isOeTransition: false };
  }

  if (rule.kind === 'decoder') {
    let anyUnknown = false;
    for (const en of rule.enables) {
      const raw = readPin(en.pin);
      if (raw === 'X' || raw === 'Z') {
        anyUnknown = true;
      } else {
        const expected = en.activeHigh ? '1' : '0';
        if (raw !== expected) {
          return { value: rule.activeLowOutput ? '1' : '0', isOeTransition: false };
        }
      }
    }
    for (let bit = 0; bit < rule.selectPins.length; bit++) {
      const raw = readPin(rule.selectPins[bit]);
      const expectedBit = ((rule.matchCode >> bit) & 1) === 1 ? '1' : '0';
      if (raw === 'X' || raw === 'Z') {
        anyUnknown = true;
      } else if (raw !== expectedBit) {
        return { value: rule.activeLowOutput ? '1' : '0', isOeTransition: false };
      }
    }
    if (anyUnknown) return { value: 'X', isOeTransition: false };
    return { value: rule.activeLowOutput ? '0' : '1', isOeTransition: false };
  }

  if (rule.kind === 'mux8') {
    const enRaw = readPin(rule.enablePin);
    if (enRaw === 'X' || enRaw === 'Z') {
      return { value: 'X', isOeTransition: false };
    }
    const enabled = rule.enableActiveLow ? enRaw === '0' : enRaw === '1';
    if (!enabled) {
      return { value: rule.inverted ? '1' : '0', isOeTransition: false };
    }
    let idx = 0;
    for (let b = 0; b < 3; b++) {
      const sv = readPin(rule.selectPins[b]);
      if (sv === 'X' || sv === 'Z') {
        return { value: 'X', isOeTransition: false };
      }
      if (sv === '1') idx |= 1 << b;
    }
    const dVal = readPin(rule.dataPins[idx]);
    if (dVal === 'X' || dVal === 'Z') {
      return { value: 'X', isOeTransition: false };
    }
    const out = rule.inverted ? (dVal === '1' ? '0' : '1') : dVal;
    return { value: out, isOeTransition: false };
  }

  // eq_comparator (74HCT688)
  const enRaw = readPin(rule.enablePin);
  if (enRaw === 'X' || enRaw === 'Z') {
    return { value: 'X', isOeTransition: false };
  }
  const enabled = rule.enableActiveLow ? enRaw === '0' : enRaw === '1';
  if (!enabled) {
    // Disabled: /P=Q stays HIGH (1) when activeLowOutput
    return { value: rule.activeLowOutput ? '1' : '0', isOeTransition: false };
  }
  let anyUnknown = false;
  for (const [pPin, qPin] of rule.pairs) {
    const pv = readPin(pPin);
    const qv = readPin(qPin);
    if (pv === 'X' || pv === 'Z' || qv === 'X' || qv === 'Z') {
      anyUnknown = true;
    } else if (pv !== qv) {
      // Mismatch -> not equal -> /P=Q is HIGH (1)
      return { value: rule.activeLowOutput ? '1' : '0', isOeTransition: false };
    }
  }
  if (anyUnknown) return { value: 'X', isOeTransition: false };
  // All 8 bits equal -> /P=Q is LOW (0)
  return { value: rule.activeLowOutput ? '0' : '1', isOeTransition: false };
}
