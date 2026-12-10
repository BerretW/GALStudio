import type { DeviceId, DeviceProfile, OlmcSpec, PinSpec } from '../types';

/**
 * Explicit Device Profiles for GAL16V8D and GAL22V10D.
 *
 * Verification note:
 * Fuse geometry, macrocell capacities, and timing values are derived from published
 * Lattice Semiconductor GAL16V8D and GAL22V10D datasheets. Physical verification
 * against WinCUPL and a hardware programmer is scheduled for V1.1.
 */

function buildGal16v8Pins(): PinSpec[] {
  const pins: PinSpec[] = [
    { pin: 1, name: 'CLK/I0', role: 'clock_in', supportsClock: true },
    { pin: 2, name: 'I1', role: 'in' },
    { pin: 3, name: 'I2', role: 'in' },
    { pin: 4, name: 'I3', role: 'in' },
    { pin: 5, name: 'I4', role: 'in' },
    { pin: 6, name: 'I5', role: 'in' },
    { pin: 7, name: 'I6', role: 'in' },
    { pin: 8, name: 'I7', role: 'in' },
    { pin: 9, name: 'I8', role: 'in' },
    { pin: 10, name: 'GND', role: 'power', isPower: true, powerRail: 'GND' },
    { pin: 11, name: '/OE/I9', role: 'oe_in', supportsGlobalOE: true },
    { pin: 12, name: 'I/O7', role: 'io', olmcIndex: 7 },
    { pin: 13, name: 'I/O6', role: 'io', olmcIndex: 6 },
    { pin: 14, name: 'I/O5', role: 'io', olmcIndex: 5 },
    { pin: 15, name: 'I/O4', role: 'io', olmcIndex: 4 },
    { pin: 16, name: 'I/O3', role: 'io', olmcIndex: 3 },
    { pin: 17, name: 'I/O2', role: 'io', olmcIndex: 2 },
    { pin: 18, name: 'I/O1', role: 'io', olmcIndex: 1 },
    { pin: 19, name: 'I/O0', role: 'io', olmcIndex: 0 },
    { pin: 20, name: 'VCC', role: 'power', isPower: true, powerRail: 'VCC' },
  ];
  return pins;
}

function buildGal16v8Olmcs(): OlmcSpec[] {
  // Lattice GAL16V8 OLMC0 = Pin 19 down to OLMC7 = Pin 12
  // Each OLMC has 8 product-term rows (rows 0..7 for OLMC0, 8..15 for OLMC1, etc.)
  const pinMap = [19, 18, 17, 16, 15, 14, 13, 12];
  return pinMap.map((pin, index) => ({
    index,
    pin,
    maxDataProductTerms: 8, // 7 in Complex/Comb-within-Reg when first row is OE
    hasDedicatedOeProductTerm: false,
    supportsRegistered: true,
    supportsCombinational: true,
    supportsFeedback: true,
    andRowStart: index * 8,
    andRowCount: 8,
  }));
}

function buildGal22v10Pins(): PinSpec[] {
  const pins: PinSpec[] = [
    { pin: 1, name: 'CLK/I0', role: 'clock_in', supportsClock: true },
    { pin: 2, name: 'I1', role: 'in' },
    { pin: 3, name: 'I2', role: 'in' },
    { pin: 4, name: 'I3', role: 'in' },
    { pin: 5, name: 'I4', role: 'in' },
    { pin: 6, name: 'I5', role: 'in' },
    { pin: 7, name: 'I6', role: 'in' },
    { pin: 8, name: 'I7', role: 'in' },
    { pin: 9, name: 'I8', role: 'in' },
    { pin: 10, name: 'I9', role: 'in' },
    { pin: 11, name: 'I10', role: 'in' },
    { pin: 12, name: 'GND', role: 'power', isPower: true, powerRail: 'GND' },
    { pin: 13, name: 'I11', role: 'in' },
    { pin: 14, name: 'I/O9', role: 'io', olmcIndex: 9 },
    { pin: 15, name: 'I/O8', role: 'io', olmcIndex: 8 },
    { pin: 16, name: 'I/O7', role: 'io', olmcIndex: 7 },
    { pin: 17, name: 'I/O6', role: 'io', olmcIndex: 6 },
    { pin: 18, name: 'I/O5', role: 'io', olmcIndex: 5 },
    { pin: 19, name: 'I/O4', role: 'io', olmcIndex: 4 },
    { pin: 20, name: 'I/O3', role: 'io', olmcIndex: 3 },
    { pin: 21, name: 'I/O2', role: 'io', olmcIndex: 2 },
    { pin: 22, name: 'I/O1', role: 'io', olmcIndex: 1 },
    { pin: 23, name: 'I/O0', role: 'io', olmcIndex: 0 },
    { pin: 24, name: 'VCC', role: 'power', isPower: true, powerRail: 'VCC' },
  ];
  return pins;
}

function buildGal22v10Olmcs(): OlmcSpec[] {
  // Lattice GAL22V10: Pin 23 (OLMC0) = 8 data PTs, Pin 22 = 10, 21 = 12, 20 = 14, 19 = 16,
  // Pin 18 = 16, Pin 17 = 14, Pin 16 = 12, Pin 15 = 10, Pin 14 (OLMC9) = 8.
  // Row 0 of entire matrix is global AR. Rows 1..130 are OLMCs (1 OE PT + N data PTs). Row 131 is SP.
  const specs: Array<{ pin: number; pt: number }> = [
    { pin: 23, pt: 8 },
    { pin: 22, pt: 10 },
    { pin: 21, pt: 12 },
    { pin: 20, pt: 14 },
    { pin: 19, pt: 16 },
    { pin: 18, pt: 16 },
    { pin: 17, pt: 14 },
    { pin: 16, pt: 12 },
    { pin: 15, pt: 10 },
    { pin: 14, pt: 8 },
  ];
  let cursor = 1; // Row 0 is AR
  return specs.map((item, index) => {
    const rowCount = 1 + item.pt;
    const olmc: OlmcSpec = {
      index,
      pin: item.pin,
      maxDataProductTerms: item.pt,
      hasDedicatedOeProductTerm: true,
      supportsRegistered: true,
      supportsCombinational: true,
      supportsFeedback: true,
      andRowStart: cursor,
      andRowCount: rowCount,
    };
    cursor += rowCount;
    return olmc;
  });
}

export const GAL16V8D_PROFILE: DeviceProfile = {
  id: 'GAL16V8D',
  displayName: 'GAL16V8D-15LP',
  variant: 'GAL16V8D (Lattice-compatible 20-pin CMOS PLD)',
  revision: 'Rev D / 15ns Speed Grade',
  packageType: 'DIP20',
  pinCount: 20,
  verificationStatus: 'datasheet-reference',
  verificationNote:
    'Fuse map (2194 fuses) and global Simple/Complex/Registered modes modeled from Lattice GAL16V8D datasheet. Not yet certified against physical hardware programmer (V1.1).',
  pins: buildGal16v8Pins(),
  olmcs: buildGal16v8Olmcs(),
  matrixCols: 32,
  matrixRows: 64,
  totalFuses: 2194,
  hasGlobalModes: true,
  supportsAsyncReset: false,
  supportsSyncPreset: false,
  timing: {
    grade: '-15',
    tPD_ps: 15000,
    tCO_ps: 10000,
    tSU_ps: 12000,
    tH_ps: 0,
    tOE_ps: 15000,
    tW_ps: 8000,
    tAR_ps: 0,
  },
};

export const GAL22V10D_PROFILE: DeviceProfile = {
  id: 'GAL22V10D',
  displayName: 'GAL22V10D-15LP',
  variant: 'GAL22V10D (Lattice-compatible 24-pin CMOS PLD)',
  revision: 'Rev D / 15ns Speed Grade',
  packageType: 'DIP24',
  pinCount: 24,
  verificationStatus: 'datasheet-reference',
  verificationNote:
    'Fuse map (5892 fuses), asymmetric OLMC capacities (8-16 PTs), and global AR/SP rows modeled from Lattice GAL22V10D datasheet. Not yet certified against physical hardware programmer (V1.1).',
  pins: buildGal22v10Pins(),
  olmcs: buildGal22v10Olmcs(),
  matrixCols: 44,
  matrixRows: 132,
  totalFuses: 5892,
  hasGlobalModes: false,
  supportsAsyncReset: true,
  supportsSyncPreset: true,
  timing: {
    grade: '-15',
    tPD_ps: 15000,
    tCO_ps: 10000,
    tSU_ps: 12000,
    tH_ps: 0,
    tOE_ps: 15000,
    tW_ps: 8000,
    tAR_ps: 18000,
  },
};

function buildGal20v8Pins(): PinSpec[] {
  const pins: PinSpec[] = [
    { pin: 1, name: 'CLK/I1', role: 'clock_in', supportsClock: true },
    { pin: 2, name: 'I2', role: 'in' },
    { pin: 3, name: 'I3', role: 'in' },
    { pin: 4, name: 'I4', role: 'in' },
    { pin: 5, name: 'I5', role: 'in' },
    { pin: 6, name: 'I6', role: 'in' },
    { pin: 7, name: 'I7', role: 'in' },
    { pin: 8, name: 'I8', role: 'in' },
    { pin: 9, name: 'I9', role: 'in' },
    { pin: 10, name: 'I10', role: 'in' },
    { pin: 11, name: 'I11', role: 'in' },
    { pin: 12, name: 'GND', role: 'power', isPower: true, powerRail: 'GND' },
    { pin: 13, name: '/OE/I12', role: 'oe_in', supportsGlobalOE: true },
    { pin: 14, name: 'I/O7', role: 'io', olmcIndex: 7 },
    { pin: 15, name: 'I/O6', role: 'io', olmcIndex: 6 },
    { pin: 16, name: 'I/O5', role: 'io', olmcIndex: 5 },
    { pin: 17, name: 'I/O4', role: 'io', olmcIndex: 4 },
    { pin: 18, name: 'I/O3', role: 'io', olmcIndex: 3 },
    { pin: 19, name: 'I/O2', role: 'io', olmcIndex: 2 },
    { pin: 20, name: 'I/O1', role: 'io', olmcIndex: 1 },
    { pin: 21, name: 'I/O0', role: 'io', olmcIndex: 0 },
    { pin: 22, name: 'I13', role: 'in' },
    { pin: 23, name: 'I14', role: 'in' },
    { pin: 24, name: 'VCC', role: 'power', isPower: true, powerRail: 'VCC' },
  ];
  return pins;
}

function buildGal20v8Olmcs(): OlmcSpec[] {
  const pinMap = [21, 20, 19, 18, 17, 16, 15, 14];
  return pinMap.map((pin, index) => ({
    index,
    pin,
    maxDataProductTerms: 8,
    hasDedicatedOeProductTerm: false,
    supportsRegistered: true,
    supportsCombinational: true,
    supportsFeedback: true,
    andRowStart: index * 8,
    andRowCount: 8,
  }));
}

export const GAL20V8D_PROFILE: DeviceProfile = {
  id: 'GAL20V8D',
  displayName: 'GAL20V8D-15LP',
  variant: 'GAL20V8D (Lattice-compatible 24-pin CMOS PLD)',
  revision: 'Rev D / 15ns Speed Grade',
  packageType: 'DIP24',
  pinCount: 24,
  verificationStatus: 'datasheet-reference',
  verificationNote:
    'Fuse map (2194 fuses) and global Simple/Complex/Registered modes modeled from Lattice GAL20V8 datasheet. Not yet certified against physical hardware programmer (V1.1).',
  pins: buildGal20v8Pins(),
  olmcs: buildGal20v8Olmcs(),
  matrixCols: 32,
  matrixRows: 64,
  totalFuses: 2194,
  hasGlobalModes: true,
  supportsAsyncReset: false,
  supportsSyncPreset: false,
  timing: {
    grade: '-15',
    tPD_ps: 15000,
    tCO_ps: 10000,
    tSU_ps: 12000,
    tH_ps: 0,
    tOE_ps: 15000,
    tW_ps: 8000,
    tAR_ps: 0,
  },
};

export const DEVICE_PROFILES: Record<DeviceId, DeviceProfile> = {
  GAL16V8D: GAL16V8D_PROFILE,
  GAL22V10D: GAL22V10D_PROFILE,
  GAL20V8D: GAL20V8D_PROFILE,
};

export function getDeviceProfile(id: DeviceId, speedGrade?: string): DeviceProfile {
  const base = DEVICE_PROFILES[id] || GAL16V8D_PROFILE;
  if (!speedGrade || base.timing.grade === speedGrade) return base;

  const timing = { ...base.timing, grade: speedGrade };
  if (speedGrade === '-5') {
    timing.tPD_ps = 5000; timing.tCO_ps = 3000; timing.tSU_ps = 3000; timing.tOE_ps = 5000; timing.tW_ps = 2500;
  } else if (speedGrade === '-7') {
    timing.tPD_ps = 7500; timing.tCO_ps = 4500; timing.tSU_ps = 5000; timing.tOE_ps = 7500; timing.tW_ps = 4000;
  } else if (speedGrade === '-10') {
    timing.tPD_ps = 10000; timing.tCO_ps = 7000; timing.tSU_ps = 7000; timing.tOE_ps = 10000; timing.tW_ps = 6000;
  } else if (speedGrade === '-15') {
    timing.tPD_ps = 15000; timing.tCO_ps = 10000; timing.tSU_ps = 12000; timing.tOE_ps = 15000; timing.tW_ps = 8000;
  } else if (speedGrade === '-25') {
    timing.tPD_ps = 25000; timing.tCO_ps = 15000; timing.tSU_ps = 20000; timing.tOE_ps = 25000; timing.tW_ps = 12000;
  }
  return {
    ...base,
    displayName: `${base.id.replace('D', '')}-${speedGrade.replace('-', '')}LP`,
    revision: `Rev D / ${speedGrade.replace('-', '')}ns Speed Grade`,
    timing,
  };
}

export function resolveDeviceHintToId(hint?: string): DeviceId | null {
  if (!hint) return null;
  const norm = hint.trim().toUpperCase();
  if (norm === 'G16V8' || norm === 'GAL16V8' || norm === 'GAL16V8D' || norm === 'P16V8') {
    return 'GAL16V8D';
  }
  if (norm === 'G20V8' || norm === 'GAL20V8' || norm === 'GAL20V8D' || norm === 'P20V8') {
    return 'GAL20V8D';
  }
  if (norm === 'G22V10' || norm === 'GAL22V10' || norm === 'GAL22V10D' || norm === 'P22V10') {
    return 'GAL22V10D';
  }
  return null;
}

/**
 * GAL16V8 column pair mapping according to global mode (Lattice GAL16V8 Datasheet).
 * Returns array of 16 entries (one per true/complement pair = 32 columns).
 */
export function getGal16v8ColumnSources(
  mode: 'simple' | 'complex' | 'registered'
): Array<{ colPair: number; pin: number; kind: 'pin' | 'olmc_fb'; olmcIndex?: number }> {
  if (mode === 'simple') {
    // Simple mode:
    // Col pair 0 -> Pin 2, Col pair 1 -> Pin 1, Col pair 2 -> Pin 3, Col pair 3 -> Pin 19 (fb) ...
    // OLMC3 (Pin 16) and OLMC4 (Pin 15) have no feedback in Simple mode; Pin 1 & Pin 11 take col pairs 1 & 15.
    return [
      { colPair: 0, pin: 2, kind: 'pin' },
      { colPair: 1, pin: 1, kind: 'pin' },
      { colPair: 2, pin: 3, kind: 'pin' },
      { colPair: 3, pin: 19, kind: 'olmc_fb', olmcIndex: 0 },
      { colPair: 4, pin: 4, kind: 'pin' },
      { colPair: 5, pin: 18, kind: 'olmc_fb', olmcIndex: 1 },
      { colPair: 6, pin: 5, kind: 'pin' },
      { colPair: 7, pin: 17, kind: 'olmc_fb', olmcIndex: 2 },
      { colPair: 8, pin: 6, kind: 'pin' },
      { colPair: 9, pin: 14, kind: 'olmc_fb', olmcIndex: 5 },
      { colPair: 10, pin: 7, kind: 'pin' },
      { colPair: 11, pin: 13, kind: 'olmc_fb', olmcIndex: 6 },
      { colPair: 12, pin: 8, kind: 'pin' },
      { colPair: 13, pin: 12, kind: 'olmc_fb', olmcIndex: 7 },
      { colPair: 14, pin: 9, kind: 'pin' },
      { colPair: 15, pin: 11, kind: 'pin' },
    ];
  }
  if (mode === 'complex') {
    // Complex mode: Pins 1 & 11 are inputs (col pairs 1 & 15); OLMC0 (Pin 19) and OLMC7 (Pin 12) have no feedback.
    return [
      { colPair: 0, pin: 2, kind: 'pin' },
      { colPair: 1, pin: 1, kind: 'pin' },
      { colPair: 2, pin: 3, kind: 'pin' },
      { colPair: 3, pin: 18, kind: 'olmc_fb', olmcIndex: 1 },
      { colPair: 4, pin: 4, kind: 'pin' },
      { colPair: 5, pin: 17, kind: 'olmc_fb', olmcIndex: 2 },
      { colPair: 6, pin: 5, kind: 'pin' },
      { colPair: 7, pin: 16, kind: 'olmc_fb', olmcIndex: 3 },
      { colPair: 8, pin: 6, kind: 'pin' },
      { colPair: 9, pin: 15, kind: 'olmc_fb', olmcIndex: 4 },
      { colPair: 10, pin: 7, kind: 'pin' },
      { colPair: 11, pin: 14, kind: 'olmc_fb', olmcIndex: 5 },
      { colPair: 12, pin: 8, kind: 'pin' },
      { colPair: 13, pin: 13, kind: 'olmc_fb', olmcIndex: 6 },
      { colPair: 14, pin: 9, kind: 'pin' },
      { colPair: 15, pin: 11, kind: 'pin' },
    ];
  }
  // Registered mode: Pins 1 & 11 are dedicated CLK and /OE; all 8 OLMCs (19..12) have feedback
  return [
    { colPair: 0, pin: 2, kind: 'pin' },
    { colPair: 1, pin: 19, kind: 'olmc_fb', olmcIndex: 0 },
    { colPair: 2, pin: 3, kind: 'pin' },
    { colPair: 3, pin: 18, kind: 'olmc_fb', olmcIndex: 1 },
    { colPair: 4, pin: 4, kind: 'pin' },
    { colPair: 5, pin: 17, kind: 'olmc_fb', olmcIndex: 2 },
    { colPair: 6, pin: 5, kind: 'pin' },
    { colPair: 7, pin: 16, kind: 'olmc_fb', olmcIndex: 3 },
    { colPair: 8, pin: 6, kind: 'pin' },
    { colPair: 9, pin: 15, kind: 'olmc_fb', olmcIndex: 4 },
    { colPair: 10, pin: 7, kind: 'pin' },
    { colPair: 11, pin: 14, kind: 'olmc_fb', olmcIndex: 5 },
    { colPair: 12, pin: 8, kind: 'pin' },
    { colPair: 13, pin: 13, kind: 'olmc_fb', olmcIndex: 6 },
    { colPair: 14, pin: 9, kind: 'pin' },
    { colPair: 15, pin: 12, kind: 'olmc_fb', olmcIndex: 7 },
  ];
}

/**
 * GAL22V10 column pair mapping (22 true/complement pairs = 44 columns).
 */
export function getGal22v10ColumnSources(): Array<{
  colPair: number;
  pin: number;
  kind: 'pin' | 'olmc_fb';
  olmcIndex?: number;
}> {
  return [
    { colPair: 0, pin: 1, kind: 'pin' },
    { colPair: 1, pin: 23, kind: 'olmc_fb', olmcIndex: 0 },
    { colPair: 2, pin: 2, kind: 'pin' },
    { colPair: 3, pin: 22, kind: 'olmc_fb', olmcIndex: 1 },
    { colPair: 4, pin: 3, kind: 'pin' },
    { colPair: 5, pin: 21, kind: 'olmc_fb', olmcIndex: 2 },
    { colPair: 6, pin: 4, kind: 'pin' },
    { colPair: 7, pin: 20, kind: 'olmc_fb', olmcIndex: 3 },
    { colPair: 8, pin: 5, kind: 'pin' },
    { colPair: 9, pin: 19, kind: 'olmc_fb', olmcIndex: 4 },
    { colPair: 10, pin: 6, kind: 'pin' },
    { colPair: 11, pin: 18, kind: 'olmc_fb', olmcIndex: 5 },
    { colPair: 12, pin: 7, kind: 'pin' },
    { colPair: 13, pin: 17, kind: 'olmc_fb', olmcIndex: 6 },
    { colPair: 14, pin: 8, kind: 'pin' },
    { colPair: 15, pin: 16, kind: 'olmc_fb', olmcIndex: 7 },
    { colPair: 16, pin: 9, kind: 'pin' },
    { colPair: 17, pin: 15, kind: 'olmc_fb', olmcIndex: 8 },
    { colPair: 18, pin: 10, kind: 'pin' },
    { colPair: 19, pin: 14, kind: 'olmc_fb', olmcIndex: 9 },
    { colPair: 20, pin: 11, kind: 'pin' },
    { colPair: 21, pin: 13, kind: 'pin' },
  ];
}
