import { getDeviceProfile } from '../devices/profiles';
import { fitCpldToDevice } from './cpldFitter';
import { fitGalToDevice } from './galFitter';
import type { DeviceId, FitResult, LogicIR } from '../types';

export function fitLogicToDevice(ir: LogicIR, deviceId: DeviceId): FitResult {
  const profile = getDeviceProfile(deviceId);
  if (profile.isCpld) {
    return fitCpldToDevice(ir, deviceId);
  }
  return fitGalToDevice(ir, deviceId);
}
