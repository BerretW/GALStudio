import type { DeviceProfile, OlmcSpec, PinSpec } from '../types';

function buildAtf1504Layout(): { pins: PinSpec[]; olmcs: OlmcSpec[] } {
  const vccPins = new Set([3, 15, 23, 35]);
  const gndPins = new Set([10, 22, 30, 42]);
  const jtagMap: Record<number, 'TDI' | 'TMS' | 'TCK' | 'TDO'> = {
    7: 'TDI',
    13: 'TMS',
    32: 'TCK',
    38: 'TDO',
  };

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

export interface PlccSideLayout {
  perSide: number;
  top: number[];
  left: number[];
  bottom: number[];
  right: number[];
}

export function getPlccSideLayout(pinCount: 44 | 84): PlccSideLayout {
  const perSide = pinCount / 4;
  const halfTop = Math.floor(perSide / 2);
  const top: number[] = [];
  for (let p = halfTop + 1; p >= 1; p--) top.push(p);
  for (let p = pinCount; p >= pinCount - (halfTop - 1); p--) top.push(p);

  const leftStart = halfTop + 2;
  const left: number[] = [];
  for (let i = 0; i < perSide; i++) left.push(leftStart + i);

  const bottomStart = leftStart + perSide;
  const bottom: number[] = [];
  for (let i = 0; i < perSide; i++) bottom.push(bottomStart + i);

  const rightStart = bottomStart + perSide;
  const right: number[] = [];
  for (let i = perSide - 1; i >= 0; i--) right.push(rightStart + i);

  return { perSide, top, left, bottom, right };
}
