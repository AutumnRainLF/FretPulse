import { DEFAULT_OFFSET_MS_ANDROID, DEFAULT_OFFSET_MS_DESKTOP } from '../audio/micCapture';

export const STORAGE_DB_NAME = 'fretpulse-db';
export const STORAGE_DB_VERSION = 1;

export const STORAGE_KEYS = {
  calibratedOffsetMs: 'fretpulse.calibratedOffsetMs',
  preferredSpeed: 'fretpulse.preferredSpeed',
  noiseGateRms: 'fretpulse.noiseGateRms',
  a4Hz: 'fretpulse.a4Hz',
  preferredDeviceId: 'fretpulse.preferredDeviceId',
} as const;

export interface UserAudioSettings {
  calibratedOffsetMs: number;
  noiseGateRms: number;
  a4Hz: number;
  preferredDeviceId: string | null;
}

export function getDefaultOffsetMs(): number {
  if (typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)) {
    return DEFAULT_OFFSET_MS_ANDROID;
  }
  return DEFAULT_OFFSET_MS_DESKTOP;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted webviews.
  }
  return null;
}

export function loadAudioSettings(): UserAudioSettings {
  const storage = getStorage();
  const defaultOffset = getDefaultOffsetMs();
  if (!storage) {
    return {
      calibratedOffsetMs: defaultOffset,
      noiseGateRms: 0.008,
      a4Hz: 440,
      preferredDeviceId: null,
    };
  }

  const rawOffset = Number(storage.getItem(STORAGE_KEYS.calibratedOffsetMs));
  const rawGate = Number(storage.getItem(STORAGE_KEYS.noiseGateRms));
  const rawA4 = Number(storage.getItem(STORAGE_KEYS.a4Hz));
  const deviceId = storage.getItem(STORAGE_KEYS.preferredDeviceId);

  return {
    calibratedOffsetMs: Number.isFinite(rawOffset) ? rawOffset : defaultOffset,
    noiseGateRms: Number.isFinite(rawGate) && rawGate > 0 ? rawGate : 0.008,
    a4Hz: Number.isFinite(rawA4) && rawA4 >= 415 && rawA4 <= 466 ? rawA4 : 440,
    preferredDeviceId: deviceId && deviceId.length > 0 ? deviceId : null,
  };
}

export function saveAudioSettings(partial: Partial<UserAudioSettings>): UserAudioSettings {
  const next: UserAudioSettings = {
    ...loadAudioSettings(),
    ...partial,
  };
  const storage = getStorage();
  if (!storage) return next;

  try {
    storage.setItem(STORAGE_KEYS.calibratedOffsetMs, String(Math.round(next.calibratedOffsetMs)));
    storage.setItem(STORAGE_KEYS.noiseGateRms, String(next.noiseGateRms));
    storage.setItem(STORAGE_KEYS.a4Hz, String(next.a4Hz));
    if (next.preferredDeviceId) {
      storage.setItem(STORAGE_KEYS.preferredDeviceId, next.preferredDeviceId);
    } else {
      storage.removeItem(STORAGE_KEYS.preferredDeviceId);
    }
  } catch {
    // Ignore quota errors.
  }

  return next;
}
