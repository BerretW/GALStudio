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
  supportedSpeedGrades: ['-5', '-7', '-10', '-15', '-25'],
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
  supportedSpeedGrades: ['-5', '-7', '-10', '-15', '-25'],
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
    { pin: 13, name: '/OE/I11', role: 'oe_in', supportsGlobalOE: true },
    { pin: 14, name: 'I12', role: 'in' },
    { pin: 15, name: 'I/O7', role: 'io', olmcIndex: 7 },
    { pin: 16, name: 'I/O6', role: 'io', olmcIndex: 6 },
    { pin: 17, name: 'I/O5', role: 'io', olmcIndex: 5 },
    { pin: 18, name: 'I/O4', role: 'io', olmcIndex: 4 },
    { pin: 19, name: 'I/O3', role: 'io', olmcIndex: 3 },
    { pin: 20, name: 'I/O2', role: 'io', olmcIndex: 2 },
    { pin: 21, name: 'I/O1', role: 'io', olmcIndex: 1 },
    { pin: 22, name: 'I/O0', role: 'io', olmcIndex: 0 },
    { pin: 23, name: 'I13', role: 'in' },
    { pin: 24, name: 'VCC', role: 'power', isPower: true, powerRail: 'VCC' },
  ];
  return pins;
}

function buildGal20v8Olmcs(): OlmcSpec[] {
  // Lattice GAL20V8 OLMC0 = Pin 22 down to OLMC7 = Pin 15 (Pins 14 & 23 are dedicated inputs)
  const pinMap = [22, 21, 20, 19, 18, 17, 16, 15];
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
    'Fuse map (2706 fuses, 64×40 AND matrix) and global Simple/Complex/Registered modes modeled from Lattice GAL20V8 datasheet. Not yet certified against physical hardware programmer (V1.1).',
  pins: buildGal20v8Pins(),
  olmcs: buildGal20v8Olmcs(),
  matrixCols: 40,
  matrixRows: 64,
  totalFuses: 2706,
  hasGlobalModes: true,
  supportsAsyncReset: false,
  supportsSyncPreset: false,
  supportedSpeedGrades: ['-5', '-7', '-10', '-15', '-25'],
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

function buildAtf1504Layout(): { pins: PinSpec[]; olmcs: OlmcSpec[] } {
  const vccPins = new Set([3, 15, 23, 35]);
  const gndPins = new Set([10, 22, 30, 42]);
  const jtagMap: Record<number, 'TDI' | 'TMS' | 'TCK' | 'TDO'> = {
    7: 'TDI',
    13: 'TMS',
    32: 'TCK',
    38: 'TDO',
  };

  // 32 user I/O pins across 4 LABs (8 I/Os per LAB + 8 buried MCs per LAB = 64 MCs)
  const ioPins: number[] = [];
  for (let p = 1; p <= 44; p++) {
    if (vccPins.has(p) || gndPins.has(p) || p === 1 || p === 2 || p === 43 || p === 44) continue;
    ioPins.push(p);
  }

  const olmcs: OlmcSpec[] = [];
  const ioPinToMc = new Map<number, { mcIndex: number; labIndex: number; mcName: string }>();
  const labNames = ['A', 'B', 'C', 'D'];

  for (let lab = 0; lab < 4; lab++) {
    const labIoPins = ioPins.slice(lab * 8, lab * 8 + 8);
    for (let slot = 0; slot < 16; slot++) {
      const index = lab * 16 + slot;
      const pin = slot < 8 ? labIoPins[slot] : 0;
      const mcName = `MC${index + 1} (${labNames[lab]}${slot + 1})`;
      if (pin > 0) {
        ioPinToMc.set(pin, { mcIndex: index, labIndex: lab, mcName });
      }
      olmcs.push({
        index,
        pin,
        maxDataProductTerms: 5,
        maxCascadeProductTerms: 40,
        hasDedicatedOeProductTerm: true,
        supportsRegistered: true,
        supportsCombinational: true,
        supportsFeedback: true,
        andRowStart: index * 5,
        andRowCount: 5,
        labIndex: lab,
        macrocellName: mcName,
        isBuriedOnly: pin === 0,
      });
    }
  }

  const pins: PinSpec[] = [];
  for (let p = 1; p <= 44; p++) {
    if (p === 1) {
      pins.push({ pin: 1, name: 'GCLR', role: 'in' });
    } else if (p === 2) {
      pins.push({
        pin: 2,
        name: 'OE2/GCLK2',
        role: 'oe_in',
        supportsClock: true,
        supportsGlobalOE: true,
        globalClockNum: 2,
        globalOeNum: 2,
      });
    } else if (p === 43) {
      pins.push({
        pin: 43,
        name: 'GCLK1',
        role: 'clock_in',
        supportsClock: true,
        globalClockNum: 1,
      });
    } else if (p === 44) {
      pins.push({
        pin: 44,
        name: 'OE1',
        role: 'oe_in',
        supportsGlobalOE: true,
        globalOeNum: 1,
      });
    } else if (vccPins.has(p)) {
      pins.push({ pin: p, name: 'VCC', role: 'power', isPower: true, powerRail: 'VCC' });
    } else if (gndPins.has(p)) {
      pins.push({ pin: p, name: 'GND', role: 'power', isPower: true, powerRail: 'GND' });
    } else {
      const info = ioPinToMc.get(p)!;
      const jtag = jtagMap[p];
      const baseName = `I/O_${labNames[info.labIndex]}${(info.mcIndex % 16) + 1}`;
      pins.push({
        pin: p,
        name: jtag ? `${baseName} (${jtag})` : baseName,
        role: 'io',
        olmcIndex: info.mcIndex,
        labIndex: info.labIndex,
        jtagRole: jtag,
      });
    }
  }

  return { pins, olmcs };
}

function buildAtf1508Layout(): { pins: PinSpec[]; olmcs: OlmcSpec[] } {
  const vccPins = new Set([3, 13, 26, 38, 43, 53, 66, 78]);
  const gndPins = new Set([7, 19, 32, 42, 47, 59, 72, 82]);
  const jtagMap: Record<number, 'TDI' | 'TMS' | 'TCK' | 'TDO'> = {
    14: 'TDI',
    23: 'TMS',
    62: 'TCK',
    71: 'TDO',
  };

  // 64 user I/O pins across 8 LABs (8 I/Os per LAB + 8 buried MCs per LAB = 128 MCs)
  const ioPins: number[] = [];
  for (let p = 1; p <= 84; p++) {
    if (vccPins.has(p) || gndPins.has(p) || p === 1 || p === 2 || p === 83 || p === 84) continue;
    ioPins.push(p);
  }

  const olmcs: OlmcSpec[] = [];
  const ioPinToMc = new Map<number, { mcIndex: number; labIndex: number; mcName: string }>();
  const labNames = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

  for (let lab = 0; lab < 8; lab++) {
    const labIoPins = ioPins.slice(lab * 8, lab * 8 + 8);
    for (let slot = 0; slot < 16; slot++) {
      const index = lab * 16 + slot;
      const pin = slot < 8 ? labIoPins[slot] : 0;
      const mcName = `MC${index + 1} (${labNames[lab]}${slot + 1})`;
      if (pin > 0) {
        ioPinToMc.set(pin, { mcIndex: index, labIndex: lab, mcName });
      }
      olmcs.push({
        index,
        pin,
        maxDataProductTerms: 5,
        maxCascadeProductTerms: 40,
        hasDedicatedOeProductTerm: true,
        supportsRegistered: true,
        supportsCombinational: true,
        supportsFeedback: true,
        andRowStart: index * 5,
        andRowCount: 5,
        labIndex: lab,
        macrocellName: mcName,
        isBuriedOnly: pin === 0,
      });
    }
  }

  const pins: PinSpec[] = [];
  for (let p = 1; p <= 84; p++) {
    if (p === 1) {
      pins.push({ pin: 1, name: 'GCLR', role: 'in' });
    } else if (p === 2) {
      pins.push({
        pin: 2,
        name: 'OE2/GCLK2',
        role: 'oe_in',
        supportsClock: true,
        supportsGlobalOE: true,
        globalClockNum: 2,
        globalOeNum: 2,
      });
    } else if (p === 83) {
      pins.push({
        pin: 83,
        name: 'GCLK1',
        role: 'clock_in',
        supportsClock: true,
        globalClockNum: 1,
      });
    } else if (p === 84) {
      pins.push({
        pin: 84,
        name: 'OE1',
        role: 'oe_in',
        supportsGlobalOE: true,
        globalOeNum: 1,
      });
    } else if (vccPins.has(p)) {
      pins.push({ pin: p, name: 'VCC', role: 'power', isPower: true, powerRail: 'VCC' });
    } else if (gndPins.has(p)) {
      pins.push({ pin: p, name: 'GND', role: 'power', isPower: true, powerRail: 'GND' });
    } else {
      const info = ioPinToMc.get(p)!;
      const jtag = jtagMap[p];
      const baseName = `I/O_${labNames[info.labIndex]}${(info.mcIndex % 16) + 1}`;
      const suffix = p === 81 ? 'GCLK3' : jtag;
      pins.push({
        pin: p,
        name: suffix ? `${baseName} (${suffix})` : baseName,
        role: 'io',
        olmcIndex: info.mcIndex,
        labIndex: info.labIndex,
        jtagRole: jtag,
        supportsClock: p === 81,
        globalClockNum: p === 81 ? 3 : undefined,
      });
    }
  }

  return { pins, olmcs };
}

const atf1504Layout = buildAtf1504Layout();
const atf1508Layout = buildAtf1508Layout();

export const ATF1504AS_PROFILE: DeviceProfile = {
  id: 'ATF1504AS',
  displayName: 'ATF1504AS-10JU44',
  variant: 'ATF1504AS (Microchip/Atmel 64-MC CPLD, PLCC44)',
  revision: 'PLCC44 / 10ns Speed Grade',
  packageType: 'PLCC44',
  pinCount: 44,
  verificationStatus: 'experimental',
  verificationNote:
    'Logická architektura (4 LAB × 16 MC = 64 makrobuněk, NODE, .T/.AR/.AP/.CK/.CE) a pinout PLCC44 odpovídají datasheetu ATF1504AS. Výrobce nezveřejnil binární UIM fuse mapu — simulace běží ze syntetizovaných rovnic a exportovaný JEDEC je orientační.',
  pins: atf1504Layout.pins,
  olmcs: atf1504Layout.olmcs,
  matrixCols: 64,
  matrixRows: 320,
  totalFuses: 20480,
  hasGlobalModes: false,
  supportsAsyncReset: true,
  supportsSyncPreset: false,
  isCpld: true,
  labCount: 4,
  macrocellsPerLab: 16,
  supportsBuriedNodes: true,
  supportsTFlipFlop: true,
  supportsPerMacrocellControl: true,
  supportedSpeedGrades: ['-7', '-10', '-15', '-25'],
  timing: {
    grade: '-10',
    tPD_ps: 10000,
    tCO_ps: 5500,
    tSU_ps: 7000,
    tH_ps: 0,
    tOE_ps: 10000,
    tW_ps: 4500,
    tAR_ps: 10000,
  },
};

export const ATF1508AS_PROFILE: DeviceProfile = {
  id: 'ATF1508AS',
  displayName: 'ATF1508AS-10JU84',
  variant: 'ATF1508AS (Microchip/Atmel 128-MC CPLD, PLCC84)',
  revision: 'PLCC84 / 10ns Speed Grade',
  packageType: 'PLCC84',
  pinCount: 84,
  verificationStatus: 'experimental',
  verificationNote:
    'Logická architektura (8 LAB × 16 MC = 128 makrobuněk, NODE, .T/.AR/.AP/.CK/.CE) a pinout PLCC84 odpovídají datasheetu ATF1508AS. Výrobce nezveřejnil binární UIM fuse mapu — simulace běží ze syntetizovaných rovnic a exportovaný JEDEC je orientační.',
  pins: atf1508Layout.pins,
  olmcs: atf1508Layout.olmcs,
  matrixCols: 128,
  matrixRows: 640,
  totalFuses: 81920,
  hasGlobalModes: false,
  supportsAsyncReset: true,
  supportsSyncPreset: false,
  isCpld: true,
  labCount: 8,
  macrocellsPerLab: 16,
  supportsBuriedNodes: true,
  supportsTFlipFlop: true,
  supportsPerMacrocellControl: true,
  supportedSpeedGrades: ['-7', '-10', '-15', '-25'],
  timing: {
    grade: '-10',
    tPD_ps: 10000,
    tCO_ps: 6000,
    tSU_ps: 7500,
    tH_ps: 0,
    tOE_ps: 10000,
    tW_ps: 5000,
    tAR_ps: 11000,
  },
};

export const SPEED_GRADES = ['-5', '-7', '-10', '-15', '-25'] as const;

export const DEVICE_PROFILES: Record<DeviceId, DeviceProfile> = {
  GAL16V8D: GAL16V8D_PROFILE,
  GAL20V8D: GAL20V8D_PROFILE,
  GAL22V10D: GAL22V10D_PROFILE,
  ATF1504AS: ATF1504AS_PROFILE,
  ATF1508AS: ATF1508AS_PROFILE,
};

export function getDeviceProfile(id: DeviceId, speedGrade?: string): DeviceProfile {
  const base = DEVICE_PROFILES[id] || GAL16V8D_PROFILE;
  const effectiveGrade =
    base.isCpld && speedGrade === '-5' ? '-7' : speedGrade;
  if (!effectiveGrade || base.timing.grade === effectiveGrade) return base;

  const timing = { ...base.timing, grade: effectiveGrade };
  if (base.isCpld) {
    if (effectiveGrade === '-7') {
      timing.tPD_ps = 7500;
      timing.tCO_ps = 4500;
      timing.tSU_ps = 5000;
      timing.tOE_ps = 7500;
      timing.tW_ps = 3500;
      timing.tAR_ps = 8000;
    } else if (effectiveGrade === '-10') {
      timing.tPD_ps = 10000;
      timing.tCO_ps = id === 'ATF1508AS' ? 6000 : 5500;
      timing.tSU_ps = id === 'ATF1508AS' ? 7500 : 7000;
      timing.tOE_ps = 10000;
      timing.tW_ps = id === 'ATF1508AS' ? 5000 : 4500;
      timing.tAR_ps = id === 'ATF1508AS' ? 11000 : 10000;
    } else if (effectiveGrade === '-15') {
      timing.tPD_ps = 15000;
      timing.tCO_ps = 8500;
      timing.tSU_ps = 10000;
      timing.tOE_ps = 15000;
      timing.tW_ps = 7000;
      timing.tAR_ps = 15000;
    } else if (effectiveGrade === '-25') {
      timing.tPD_ps = 25000;
      timing.tCO_ps = 14000;
      timing.tSU_ps = 16000;
      timing.tOE_ps = 25000;
      timing.tW_ps = 11000;
      timing.tAR_ps = 25000;
    }
    const pkgSuffix = id === 'ATF1504AS' ? 'JU44' : 'JU84';
    return {
      ...base,
      displayName: `${base.id}-${effectiveGrade.replace('-', '')}${pkgSuffix}`,
      revision: `${base.packageType} / ${effectiveGrade.replace('-', '')}ns Speed Grade`,
      timing,
    };
  }

  if (effectiveGrade === '-5') {
    timing.tPD_ps = 5000; timing.tCO_ps = 3000; timing.tSU_ps = 3000; timing.tOE_ps = 5000; timing.tW_ps = 2500;
    if (timing.tAR_ps > 0) timing.tAR_ps = 7000;
  } else if (effectiveGrade === '-7') {
    timing.tPD_ps = 7500; timing.tCO_ps = 4500; timing.tSU_ps = 5000; timing.tOE_ps = 7500; timing.tW_ps = 4000;
    if (timing.tAR_ps > 0) timing.tAR_ps = 10000;
  } else if (effectiveGrade === '-10') {
    timing.tPD_ps = 10000; timing.tCO_ps = 7000; timing.tSU_ps = 7000; timing.tOE_ps = 10000; timing.tW_ps = 6000;
    if (timing.tAR_ps > 0) timing.tAR_ps = 13000;
  } else if (effectiveGrade === '-15') {
    timing.tPD_ps = 15000; timing.tCO_ps = 10000; timing.tSU_ps = 12000; timing.tOE_ps = 15000; timing.tW_ps = 8000;
    if (timing.tAR_ps > 0) timing.tAR_ps = 18000;
  } else if (effectiveGrade === '-25') {
    timing.tPD_ps = 25000; timing.tCO_ps = 15000; timing.tSU_ps = 20000; timing.tOE_ps = 25000; timing.tW_ps = 12000;
    if (timing.tAR_ps > 0) timing.tAR_ps = 28000;
  }
  return {
    ...base,
    displayName: `${base.id.replace('D', '')}-${effectiveGrade.replace('-', '')}LP`,
    revision: `Rev D / ${effectiveGrade.replace('-', '')}ns Speed Grade`,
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
  if (
    norm.startsWith('F1504') ||
    norm.startsWith('ATF1504') ||
    norm.startsWith('EPM7064')
  ) {
    return 'ATF1504AS';
  }
  if (
    norm.startsWith('F1508') ||
    norm.startsWith('ATF1508') ||
    norm.startsWith('EPM7128')
  ) {
    return 'ATF1508AS';
  }
  return null;
}

export interface PlccSideLayout {
  perSide: number;
  top: number[];    // left -> right
  left: number[];   // top -> bottom
  bottom: number[]; // left -> right
  right: number[];  // top -> bottom
}

export function getPlccSideLayout(pinCount: 44 | 84): PlccSideLayout {
  const perSide = pinCount / 4; // 11 or 21
  const halfTop = Math.floor(perSide / 2); // 5 for 44, 10 for 84
  const top: number[] = [];
  for (let p = halfTop + 1; p >= 1; p--) top.push(p);
  for (let p = pinCount; p >= pinCount - (halfTop - 1); p--) top.push(p);

  const leftStart = halfTop + 2; // 7 for 44, 12 for 84
  const left: number[] = [];
  for (let i = 0; i < perSide; i++) left.push(leftStart + i);

  const bottomStart = leftStart + perSide; // 18 for 44, 33 for 84
  const bottom: number[] = [];
  for (let i = 0; i < perSide; i++) bottom.push(bottomStart + i);

  const rightStart = bottomStart + perSide; // 29 for 44, 54 for 84
  const right: number[] = [];
  // Top-to-bottom on right edge = highest pin down to rightStart
  for (let i = perSide - 1; i >= 0; i--) right.push(rightStart + i);

  return { perSide, top, left, bottom, right };
}

/**
 * GAL20V8 column pair mapping according to global mode (Lattice GAL20V8 Datasheet).
 * Returns array of 20 entries (one per true/complement pair = 40 columns).
 */
export function getGal20v8ColumnSources(
  mode: 'simple' | 'complex' | 'registered'
): Array<{ colPair: number; pin: number; kind: 'pin' | 'olmc_fb'; olmcIndex?: number }> {
  if (mode === 'simple') {
    // Simple mode: Pins 1, 13, 14, 23 are inputs; OLMC3 (Pin 19) & OLMC4 (Pin 18) have no feedback
    return [
      { colPair: 0, pin: 2, kind: 'pin' },
      { colPair: 1, pin: 1, kind: 'pin' },
      { colPair: 2, pin: 3, kind: 'pin' },
      { colPair: 3, pin: 23, kind: 'pin' },
      { colPair: 4, pin: 4, kind: 'pin' },
      { colPair: 5, pin: 22, kind: 'olmc_fb', olmcIndex: 0 },
      { colPair: 6, pin: 5, kind: 'pin' },
      { colPair: 7, pin: 21, kind: 'olmc_fb', olmcIndex: 1 },
      { colPair: 8, pin: 6, kind: 'pin' },
      { colPair: 9, pin: 20, kind: 'olmc_fb', olmcIndex: 2 },
      { colPair: 10, pin: 7, kind: 'pin' },
      { colPair: 11, pin: 17, kind: 'olmc_fb', olmcIndex: 5 },
      { colPair: 12, pin: 8, kind: 'pin' },
      { colPair: 13, pin: 16, kind: 'olmc_fb', olmcIndex: 6 },
      { colPair: 14, pin: 9, kind: 'pin' },
      { colPair: 15, pin: 15, kind: 'olmc_fb', olmcIndex: 7 },
      { colPair: 16, pin: 10, kind: 'pin' },
      { colPair: 17, pin: 14, kind: 'pin' },
      { colPair: 18, pin: 11, kind: 'pin' },
      { colPair: 19, pin: 13, kind: 'pin' },
    ];
  }
  if (mode === 'complex') {
    // Complex mode: Pins 1, 13, 14, 23 are inputs; OLMC0 (Pin 22) & OLMC7 (Pin 15) have no feedback
    return [
      { colPair: 0, pin: 2, kind: 'pin' },
      { colPair: 1, pin: 1, kind: 'pin' },
      { colPair: 2, pin: 3, kind: 'pin' },
      { colPair: 3, pin: 23, kind: 'pin' },
      { colPair: 4, pin: 4, kind: 'pin' },
      { colPair: 5, pin: 21, kind: 'olmc_fb', olmcIndex: 1 },
      { colPair: 6, pin: 5, kind: 'pin' },
      { colPair: 7, pin: 20, kind: 'olmc_fb', olmcIndex: 2 },
      { colPair: 8, pin: 6, kind: 'pin' },
      { colPair: 9, pin: 19, kind: 'olmc_fb', olmcIndex: 3 },
      { colPair: 10, pin: 7, kind: 'pin' },
      { colPair: 11, pin: 18, kind: 'olmc_fb', olmcIndex: 4 },
      { colPair: 12, pin: 8, kind: 'pin' },
      { colPair: 13, pin: 17, kind: 'olmc_fb', olmcIndex: 5 },
      { colPair: 14, pin: 9, kind: 'pin' },
      { colPair: 15, pin: 16, kind: 'olmc_fb', olmcIndex: 6 },
      { colPair: 16, pin: 10, kind: 'pin' },
      { colPair: 17, pin: 14, kind: 'pin' },
      { colPair: 18, pin: 11, kind: 'pin' },
      { colPair: 19, pin: 13, kind: 'pin' },
    ];
  }
  // Registered mode: Pin 1=CLK, Pin 13=/OE; Pins 2..11, 14, 23 are inputs; all 8 OLMCs (22..15) have feedback
  return [
    { colPair: 0, pin: 2, kind: 'pin' },
    { colPair: 1, pin: 23, kind: 'pin' },
    { colPair: 2, pin: 3, kind: 'pin' },
    { colPair: 3, pin: 22, kind: 'olmc_fb', olmcIndex: 0 },
    { colPair: 4, pin: 4, kind: 'pin' },
    { colPair: 5, pin: 21, kind: 'olmc_fb', olmcIndex: 1 },
    { colPair: 6, pin: 5, kind: 'pin' },
    { colPair: 7, pin: 20, kind: 'olmc_fb', olmcIndex: 2 },
    { colPair: 8, pin: 6, kind: 'pin' },
    { colPair: 9, pin: 19, kind: 'olmc_fb', olmcIndex: 3 },
    { colPair: 10, pin: 7, kind: 'pin' },
    { colPair: 11, pin: 18, kind: 'olmc_fb', olmcIndex: 4 },
    { colPair: 12, pin: 8, kind: 'pin' },
    { colPair: 13, pin: 17, kind: 'olmc_fb', olmcIndex: 5 },
    { colPair: 14, pin: 9, kind: 'pin' },
    { colPair: 15, pin: 16, kind: 'olmc_fb', olmcIndex: 6 },
    { colPair: 16, pin: 10, kind: 'pin' },
    { colPair: 17, pin: 15, kind: 'olmc_fb', olmcIndex: 7 },
    { colPair: 18, pin: 11, kind: 'pin' },
    { colPair: 19, pin: 14, kind: 'pin' },
  ];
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
