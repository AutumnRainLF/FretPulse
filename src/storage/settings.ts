import { DEFAULT_OFFSET_MS_ANDROID, DEFAULT_OFFSET_MS_DESKTOP } from '../audio/micCapture';
import type { ReverbPresetId } from '../audio/guitarMixerBus';
import type { GuitarToneId } from '../audio/realGuitarPlayer';
import type { TuningPresetId } from '../dsp/musicTheory';
import type { MetronomeStyle } from '../game/metronomeScheduler';
import type { CameraAnglePreset } from '../render/highway3dRenderer';

export type ThemeId = 'frosted' | 'acrylic' | 'neon' | 'studio';
export type RenderEngineMode = '3d' | '2d';
export type GraphicsQuality = 'high' | 'eco';

export const STORAGE_KEYS = {
  calibratedOffsetMs: 'fretpulse.calibratedOffsetMs',
  preferredSpeed: 'fretpulse.preferredSpeed',
  noiseGateRms: 'fretpulse.noiseGateRms',
  a4Hz: 'fretpulse.a4Hz',
  preferredDeviceId: 'fretpulse.preferredDeviceId',
  guitarTone: 'fretpulse.guitarTone',
  reverbPreset: 'fretpulse.reverbPreset',
  reverbMix: 'fretpulse.reverbMix',
  metronomeStyle: 'fretpulse.metronomeStyle',
  backingEnabled: 'fretpulse.backingEnabled',
  backingVolume: 'fretpulse.backingVolume',
  metronomeVolume: 'fretpulse.metronomeVolume',
  sfxVolume: 'fretpulse.sfxVolume',
  renderEngine: 'fretpulse.renderEngine',
  graphicsQuality: 'fretpulse.graphicsQuality',
  cameraPreset: 'fretpulse.cameraPreset',
  immersivePlay: 'fretpulse.immersivePlay',
  tuningPreset: 'fretpulse.tuningPreset',
  capoFret: 'fretpulse.capoFret',
  dailyGoalMin: 'fretpulse.dailyGoalMin',
  theme: 'fretpulse.theme',
  glassBlurPx: 'fretpulse.glassBlurPx',
  glassOpacity: 'fretpulse.glassOpacity',
} as const;

export interface UserAudioSettings {
  calibratedOffsetMs: number;
  noiseGateRms: number;
  a4Hz: number;
  preferredDeviceId: string | null;
  guitarTone: GuitarToneId;
  reverbPreset: ReverbPresetId;
  reverbMix: number;
  metronomeStyle: MetronomeStyle;
  backingEnabled: boolean;
  backingVolume: number;
  metronomeVolume: number;
  sfxVolume: number;
  renderEngine: RenderEngineMode;
  graphicsQuality: GraphicsQuality;
  cameraPreset: CameraAnglePreset;
  immersivePlay: boolean;
  tuningPreset: TuningPresetId;
  capoFret: number;
  dailyGoalMin: number;
  theme: ThemeId;
  glassBlurPx: number;
  glassOpacity: number;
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

function clamp(v: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function defaultSettings(): UserAudioSettings {
  return {
    calibratedOffsetMs: getDefaultOffsetMs(),
    noiseGateRms: 0.008,
    a4Hz: 440,
    preferredDeviceId: null,
    guitarTone: 'steel',
    reverbPreset: 'wood',
    reverbMix: 0.28,
    metronomeStyle: 'drums',
    backingEnabled: true,
    backingVolume: 0.65,
    metronomeVolume: 0.7,
    sfxVolume: 0.45,
    renderEngine: '3d',
    graphicsQuality: 'high',
    cameraPreset: 'standard',
    immersivePlay: true,
    tuningPreset: 'standard',
    capoFret: 0,
    dailyGoalMin: 20,
    theme: 'frosted',
    glassBlurPx: 18,
    glassOpacity: 0.68,
  };
}

export function loadAudioSettings(): UserAudioSettings {
  const storage = getStorage();
  const defaults = defaultSettings();
  if (!storage) return defaults;

  const rawOffset = Number(storage.getItem(STORAGE_KEYS.calibratedOffsetMs));
  const rawGate = Number(storage.getItem(STORAGE_KEYS.noiseGateRms));
  const rawA4 = Number(storage.getItem(STORAGE_KEYS.a4Hz));
  const deviceId = storage.getItem(STORAGE_KEYS.preferredDeviceId);

  const rawTone = storage.getItem(STORAGE_KEYS.guitarTone);
  const guitarTone: GuitarToneId =
    rawTone === 'steel' || rawTone === 'nylon' || rawTone === 'clean' || rawTone === 'overdrive'
      ? rawTone
      : defaults.guitarTone;

  const rawReverbPreset = storage.getItem(STORAGE_KEYS.reverbPreset);
  const reverbPreset: ReverbPresetId =
    rawReverbPreset === 'dry' || rawReverbPreset === 'wood' || rawReverbPreset === 'live'
      ? rawReverbPreset
      : defaults.reverbPreset;

  const rawReverbMix = storage.getItem(STORAGE_KEYS.reverbMix);
  const rawMetroStyle = storage.getItem(STORAGE_KEYS.metronomeStyle);
  const metronomeStyle: MetronomeStyle =
    rawMetroStyle === 'click' || rawMetroStyle === 'drums' ? rawMetroStyle : defaults.metronomeStyle;

  const rawBackingEnabled = storage.getItem(STORAGE_KEYS.backingEnabled);
  const rawBackingVol = storage.getItem(STORAGE_KEYS.backingVolume);
  const rawMetroVol = storage.getItem(STORAGE_KEYS.metronomeVolume);
  const rawSfxVol = storage.getItem(STORAGE_KEYS.sfxVolume);

  const rawEngine = storage.getItem(STORAGE_KEYS.renderEngine);
  const renderEngine: RenderEngineMode = rawEngine === '2d' || rawEngine === '3d' ? rawEngine : defaults.renderEngine;

  const rawQuality = storage.getItem(STORAGE_KEYS.graphicsQuality);
  const graphicsQuality: GraphicsQuality =
    rawQuality === 'high' || rawQuality === 'eco' ? rawQuality : defaults.graphicsQuality;

  const rawCam = storage.getItem(STORAGE_KEYS.cameraPreset);
  const cameraPreset: CameraAnglePreset =
    rawCam === 'standard' || rawCam === 'overhead' || rawCam === 'pov'
      ? rawCam
      : defaults.cameraPreset;

  const rawImmersive = storage.getItem(STORAGE_KEYS.immersivePlay);
  const rawTuning = storage.getItem(STORAGE_KEYS.tuningPreset);
  const tuningPreset: TuningPresetId =
    rawTuning === 'standard' || rawTuning === 'drop_d' || rawTuning === 'eb_standard'
      ? rawTuning
      : defaults.tuningPreset;
  const rawCapo = storage.getItem(STORAGE_KEYS.capoFret);
  const rawGoal = storage.getItem(STORAGE_KEYS.dailyGoalMin);

  const rawTheme = storage.getItem(STORAGE_KEYS.theme);
  const theme: ThemeId =
    rawTheme === 'frosted' || rawTheme === 'acrylic' || rawTheme === 'neon' || rawTheme === 'studio'
      ? rawTheme
      : defaults.theme;

  const rawBlur = storage.getItem(STORAGE_KEYS.glassBlurPx);
  const rawOpacity = storage.getItem(STORAGE_KEYS.glassOpacity);

  return {
    calibratedOffsetMs: Number.isFinite(rawOffset) ? rawOffset : defaults.calibratedOffsetMs,
    noiseGateRms: Number.isFinite(rawGate) && rawGate > 0 ? rawGate : defaults.noiseGateRms,
    a4Hz: Number.isFinite(rawA4) && rawA4 >= 415 && rawA4 <= 466 ? rawA4 : defaults.a4Hz,
    preferredDeviceId: deviceId && deviceId.length > 0 ? deviceId : null,
    guitarTone,
    reverbPreset,
    reverbMix: rawReverbMix !== null ? clamp(Number(rawReverbMix), 0, 0.85, defaults.reverbMix) : defaults.reverbMix,
    metronomeStyle,
    backingEnabled: rawBackingEnabled === null ? defaults.backingEnabled : rawBackingEnabled === '1',
    backingVolume: rawBackingVol !== null ? clamp(Number(rawBackingVol), 0, 1, defaults.backingVolume) : defaults.backingVolume,
    metronomeVolume: rawMetroVol !== null ? clamp(Number(rawMetroVol), 0, 1, defaults.metronomeVolume) : defaults.metronomeVolume,
    sfxVolume: rawSfxVol !== null ? clamp(Number(rawSfxVol), 0, 1, defaults.sfxVolume) : defaults.sfxVolume,
    renderEngine,
    graphicsQuality,
    cameraPreset,
    immersivePlay: rawImmersive === null ? defaults.immersivePlay : rawImmersive === '1',
    tuningPreset,
    capoFret: rawCapo !== null ? Math.round(clamp(Number(rawCapo), 0, 7, defaults.capoFret)) : defaults.capoFret,
    dailyGoalMin: rawGoal !== null ? Math.round(clamp(Number(rawGoal), 5, 180, defaults.dailyGoalMin)) : defaults.dailyGoalMin,
    theme,
    glassBlurPx: rawBlur !== null ? clamp(Number(rawBlur), 4, 32, defaults.glassBlurPx) : defaults.glassBlurPx,
    glassOpacity: rawOpacity !== null ? clamp(Number(rawOpacity), 0.35, 0.92, defaults.glassOpacity) : defaults.glassOpacity,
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
    storage.setItem(STORAGE_KEYS.guitarTone, next.guitarTone);
    storage.setItem(STORAGE_KEYS.reverbPreset, next.reverbPreset);
    storage.setItem(STORAGE_KEYS.reverbMix, String(next.reverbMix));
    storage.setItem(STORAGE_KEYS.metronomeStyle, next.metronomeStyle);
    storage.setItem(STORAGE_KEYS.backingEnabled, next.backingEnabled ? '1' : '0');
    storage.setItem(STORAGE_KEYS.backingVolume, String(next.backingVolume));
    storage.setItem(STORAGE_KEYS.metronomeVolume, String(next.metronomeVolume));
    storage.setItem(STORAGE_KEYS.sfxVolume, String(next.sfxVolume));
    storage.setItem(STORAGE_KEYS.renderEngine, next.renderEngine);
    storage.setItem(STORAGE_KEYS.graphicsQuality, next.graphicsQuality);
    storage.setItem(STORAGE_KEYS.cameraPreset, next.cameraPreset);
    storage.setItem(STORAGE_KEYS.immersivePlay, next.immersivePlay ? '1' : '0');
    storage.setItem(STORAGE_KEYS.tuningPreset, next.tuningPreset);
    storage.setItem(STORAGE_KEYS.capoFret, String(Math.round(next.capoFret)));
    storage.setItem(STORAGE_KEYS.dailyGoalMin, String(Math.round(next.dailyGoalMin)));
    storage.setItem(STORAGE_KEYS.theme, next.theme);
    storage.setItem(STORAGE_KEYS.glassBlurPx, String(next.glassBlurPx));
    storage.setItem(STORAGE_KEYS.glassOpacity, String(next.glassOpacity));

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
