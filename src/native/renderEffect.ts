import { registerPlugin } from '@capacitor/core';
import type { ThemeId } from '../storage/settings';

export interface RenderEffectCapabilities {
  available: boolean;
  sdkInt: number;
  supportsContentBlur: boolean;
  supportsWindowBlur: boolean;
  crossWindowBlurEnabled: boolean;
}

interface NativeRenderEffectPlugin {
  getCapabilities(): Promise<RenderEffectCapabilities>;
  setWindowBackdropBlur(options: { enabled: boolean; radiusPx: number }): Promise<void>;
  setContentBlur(options: { radiusPx: number }): Promise<void>;
}

const NativeRenderEffect = registerPlugin<NativeRenderEffectPlugin>('RenderEffect');

const WEB_FALLBACK_CAPS: RenderEffectCapabilities = {
  available: false,
  sdkInt: 0,
  supportsContentBlur: false,
  supportsWindowBlur: false,
  crossWindowBlurEnabled: false,
};

function isNativeAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }).Capacitor;
  return Boolean(cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android');
}

export async function getNativeRenderEffectCapabilities(): Promise<RenderEffectCapabilities> {
  if (!isNativeAndroid()) return WEB_FALLBACK_CAPS;
  try {
    return await NativeRenderEffect.getCapabilities();
  } catch {
    return WEB_FALLBACK_CAPS;
  }
}

export async function applyThemeRenderEffect(
  theme: ThemeId,
  blurPx: number,
): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    const enabled = theme === 'frosted' || theme === 'acrylic';
    const clampedRadius = enabled ? Math.max(0, Math.min(80, Math.round(blurPx * 1.6))) : 0;
    await NativeRenderEffect.setWindowBackdropBlur({ enabled, radiusPx: clampedRadius });
  } catch {
    // Gracefully ignore on older Android APIs or unpatched runtimes.
  }
}

export async function setNativeContentBlur(radiusPx: number): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await NativeRenderEffect.setContentBlur({
      radiusPx: Math.max(0, Math.min(48, Math.round(radiusPx))),
    });
  } catch {
    // Ignore on unsupported devices.
  }
}
