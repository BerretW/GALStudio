import type { DeviceId, DeviceProfile } from '../types';
import {
  GAL16V8D_PROFILE,
  GAL20V8D_PROFILE,
  GAL22V10D_PROFILE,
  getGal16v8ColumnSources,
  getGal20v8ColumnSources,
  getGal22v10ColumnSources,
} from './galProfiles';
import {
  ATF1504AS_PROFILE,
  ATF1508AS_PROFILE,
  getPlccSideLayout,
  type PlccSideLayout,
} from './cpldProfiles';

export {
  GAL16V8D_PROFILE,
  GAL20V8D_PROFILE,
  GAL22V10D_PROFILE,
  ATF1504AS_PROFILE,
  ATF1508AS_PROFILE,
  getGal16v8ColumnSources,
  getGal20v8ColumnSources,
  getGal22v10ColumnSources,
  getPlccSideLayout,
};
export type { PlccSideLayout };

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
  if (norm.startsWith('F1504') || norm.startsWith('ATF1504') || norm.startsWith('EPM7064')) {
    return 'ATF1504AS';
  }
  if (norm.startsWith('F1508') || norm.startsWith('ATF1508') || norm.startsWith('EPM7128')) {
    return 'ATF1508AS';
  }
  return null;
}
