/**
 * Clean, hiss-free Studio Guitar Mixing Bus built on Web Audio API.
 *
 * Designed specifically for GeneralUser GS SF3 guitar & drum samples:
 *  - Acoustic bus (Steel & Nylon): HPF 80Hz -> mud cut -2.5dB@380Hz -> warm body +1.2dB@165Hz
 *    -> smooth anti-hiss LPF 7200Hz -> gentle glue compressor.
 *  - Clean electric bus: HPF 90Hz -> warm body +1.2dB@210Hz -> clean LPF 6400Hz -> compressor.
 *  - Overdrive electric bus: NO double WaveShaper (Preset 29 is already overdriven) ->
 *    HPF 115Hz -> 4x12 cabinet warmth -> smooth cab LPF 3800Hz -> clean trim.
 *  - Drum bus: HPF 35Hz -> punchy low +1.4dB@95Hz -> smooth LPF 10500Hz.
 *  - Velvet-noise + wooden early-reflection stereo ConvolverNode IR with progressive two-pole
 *    low-pass damping and manual RMS normalization (convolver.normalize = false) for zero hiss.
 */

import type { GuitarToneId } from './realGuitarPlayer';

export type ReverbPresetId = 'dry' | 'wood' | 'live';

export interface MixOptions {
  reverbPreset?: ReverbPresetId;
  reverbMix?: number;
}

const REVERB_PRESET_PARAMS: Record<
  ReverbPresetId,
  {
    durationSec: number;
    decay: number;
    preDelaySec: number;
    startCutoffHz: number;
    endCutoffHz: number;
    wetScale: number;
    tapDensity: number;
  }
> = {
  dry: {
    durationSec: 0.34,
    decay: 4.5,
    preDelaySec: 0.005,
    startCutoffHz: 2800,
    endCutoffHz: 1100,
    wetScale: 0.22,
    tapDensity: 0.018,
  },
  wood: {
    durationSec: 1.25,
    decay: 3.1,
    preDelaySec: 0.014,
    startCutoffHz: 3400,
    endCutoffHz: 1150,
    wetScale: 0.56,
    tapDensity: 0.024,
  },
  live: {
    durationSec: 2.1,
    decay: 2.2,
    preDelaySec: 0.022,
    startCutoffHz: 3800,
    endCutoffHz: 1200,
    wetScale: 0.78,
    tapDensity: 0.028,
  },
};

/**
 * Generates a warm, static-free stereo studio IR using sparse velvet noise impulses
 * and two-pole progressive damping so high frequencies decay naturally before any grit occurs.
 */
function buildStudioIrBuffer(ctx: AudioContext, preset: ReverbPresetId): AudioBuffer {
  const cfg = REVERB_PRESET_PARAMS[preset];
  const sr = ctx.sampleRate;
  const length = Math.max(512, Math.floor(sr * cfg.durationSec));
  const buffer = ctx.createBuffer(2, length, sr);

  // Deterministic PRNG for consistent tone
  let seed = preset === 'dry' ? 1337 : preset === 'wood' ? 4242 : 9001;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  // Distinct wooden studio early reflections (ms)
  const reflectionsMs = [7.5, 12.8, 18.9, 25.6, 33.4, 42.1, 52.8, 66.2];
  const bodyModesHz = [112, 198, 294];

  let peak = 0;
  let sumSq = 0;

  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    const chDelay = Math.floor((cfg.preDelaySec + ch * 0.0028) * sr);

    // Sparse velvet-noise excitation grid (much smoother & cleaner than dense white noise)
    const gridSamples = Math.max(12, Math.floor(1 / Math.max(0.005, cfg.tapDensity)));
    for (let pos = chDelay; pos < length; pos += gridSamples) {
      const jitter = Math.floor(nextRand() * Math.max(1, gridSamples - 1));
      const idx = pos + jitter;
      if (idx >= length) break;
      const tNorm = (idx - chDelay) / Math.max(1, length - chDelay);
      const env = Math.pow(1 - tNorm, cfg.decay);
      const sign = nextRand() >= 0.5 ? 1 : -1;
      data[idx] += sign * env * (0.45 + 0.35 * nextRand());
    }

    // Add gentle wooden early reflection taps
    for (let r = 0; r < reflectionsMs.length; r += 1) {
      const offsetMs = reflectionsMs[r] + (ch === 0 ? 0 : (r % 2 === 0 ? 1.8 : -1.2));
      const idx = Math.floor((cfg.preDelaySec + offsetMs / 1000) * sr);
      if (idx >= 0 && idx < length) {
        data[idx] += (0.42 / (r + 1.2)) * (r % 2 === 0 ? 1 : -0.78);
      }
    }

    // Add subtle warm wooden box resonance in first 45 ms
    const bodyLen = Math.min(length, chDelay + Math.floor(0.045 * sr));
    for (let i = chDelay; i < bodyLen; i += 1) {
      const t = (i - chDelay) / sr;
      const bEnv = Math.exp(-t * 62) * 0.025;
      let res = 0;
      for (let m = 0; m < bodyModesHz.length; m += 1) {
        res += Math.sin(2 * Math.PI * bodyModesHz[m] * t + ch * 0.65 + m * 0.5);
      }
      data[i] += res * bEnv;
    }

    // Two-pole progressive low-pass damping (cutoff rolls down smoothly across the tail)
    let lp1 = 0;
    let lp2 = 0;
    for (let i = 0; i < length; i += 1) {
      const tNorm = i / Math.max(1, length - 1);
      const fc = cfg.startCutoffHz * Math.pow(cfg.endCutoffHz / cfg.startCutoffHz, tNorm);
      const alpha = Math.min(0.85, (2 * Math.PI * fc) / (sr + 2 * Math.PI * fc));
      lp1 += alpha * (data[i] - lp1);
      lp2 += alpha * (lp1 - lp2);
      // Smooth 40ms fade-out at end to guarantee zero tail truncation click
      const fadeSamples = Math.min(length >> 2, Math.floor(0.04 * sr));
      const fade = i >= length - fadeSamples ? (length - 1 - i) / Math.max(1, fadeSamples) : 1;
      const sample = lp2 * fade;
      data[i] = sample;
      const absVal = Math.abs(sample);
      if (absVal > peak) peak = absVal;
      sumSq += sample * sample;
    }
  }

  // Manual RMS + peak-safe normalization (avoids convolver.normalize over-amplifying quiet tails)
  const rms = Math.sqrt(sumSq / Math.max(1, length * 2));
  const targetRms = 0.022;
  let scale = rms > 1e-6 ? targetRms / rms : 1;
  if (peak * scale > 0.14) {
    scale = 0.14 / peak;
  }

  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      data[i] *= scale;
    }
  }

  return buffer;
}

class ContextMixerGraph {
  readonly acousticIn: GainNode;
  readonly cleanIn: GainNode;
  readonly overdriveIn: GainNode;
  readonly drumIn: GainNode;

  private readonly masterDry: GainNode;
  private readonly reverbSend: GainNode;
  private readonly convolver: ConvolverNode;
  private readonly reverbWet: GainNode;
  private readonly masterOut: GainNode;
  private readonly irCache = new Map<ReverbPresetId, AudioBuffer>();

  private preset: ReverbPresetId;
  private mix: number;

  constructor(ctx: AudioContext, initialPreset: ReverbPresetId, initialMix: number) {
    this.preset = initialPreset;
    this.mix = initialMix;

    // Master bus: generous headroom + smooth soft limiter
    const masterComp = ctx.createDynamicsCompressor();
    masterComp.threshold.setValueAtTime(-8, ctx.currentTime);
    masterComp.knee.setValueAtTime(14, ctx.currentTime);
    masterComp.ratio.setValueAtTime(4.0, ctx.currentTime);
    masterComp.attack.setValueAtTime(0.006, ctx.currentTime);
    masterComp.release.setValueAtTime(0.14, ctx.currentTime);

    this.masterOut = ctx.createGain();
    this.masterOut.gain.setValueAtTime(0.85, ctx.currentTime);
    this.masterOut.connect(masterComp);
    masterComp.connect(ctx.destination);

    this.masterDry = ctx.createGain();
    this.masterDry.connect(this.masterOut);

    // Warm studio reverb return (normalize=false for predictable, noise-free headroom)
    this.reverbSend = ctx.createGain();
    this.convolver = ctx.createConvolver();
    this.convolver.normalize = false;
    const irFilter = ctx.createBiquadFilter();
    irFilter.type = 'lowpass';
    irFilter.frequency.setValueAtTime(3600, ctx.currentTime);
    irFilter.Q.setValueAtTime(0.55, ctx.currentTime);
    this.reverbWet = ctx.createGain();

    this.reverbSend.connect(this.convolver);
    this.convolver.connect(irFilter);
    irFilter.connect(this.reverbWet);
    this.reverbWet.connect(this.masterOut);

    // 1. Acoustic Guitar Bus (Steel & Nylon) — HPF 55Hz keeps 6th-string E2 (82.4Hz) full & warm
    this.acousticIn = ctx.createGain();
    const acHpf = ctx.createBiquadFilter();
    acHpf.type = 'highpass';
    acHpf.frequency.setValueAtTime(55, ctx.currentTime);
    const acWarmBody = ctx.createBiquadFilter();
    acWarmBody.type = 'peaking';
    acWarmBody.frequency.setValueAtTime(125, ctx.currentTime);
    acWarmBody.Q.setValueAtTime(0.85, ctx.currentTime);
    acWarmBody.gain.setValueAtTime(1.6, ctx.currentTime);
    const acMudCut = ctx.createBiquadFilter();
    acMudCut.type = 'peaking';
    acMudCut.frequency.setValueAtTime(380, ctx.currentTime);
    acMudCut.Q.setValueAtTime(1.2, ctx.currentTime);
    acMudCut.gain.setValueAtTime(-2.5, ctx.currentTime);
    const acAntiHiss = ctx.createBiquadFilter();
    acAntiHiss.type = 'lowpass';
    acAntiHiss.frequency.setValueAtTime(7200, ctx.currentTime);
    acAntiHiss.Q.setValueAtTime(0.55, ctx.currentTime);
    const acComp = ctx.createDynamicsCompressor();
    acComp.threshold.setValueAtTime(-20, ctx.currentTime);
    acComp.ratio.setValueAtTime(2.2, ctx.currentTime);
    acComp.attack.setValueAtTime(0.015, ctx.currentTime);
    acComp.release.setValueAtTime(0.18, ctx.currentTime);
    const acVerbSend = ctx.createGain();
    acVerbSend.gain.setValueAtTime(0.9, ctx.currentTime);

    this.acousticIn.connect(acHpf);
    acHpf.connect(acWarmBody);
    acWarmBody.connect(acMudCut);
    acMudCut.connect(acAntiHiss);
    acAntiHiss.connect(acComp);
    acComp.connect(this.masterDry);
    acComp.connect(acVerbSend);
    acVerbSend.connect(this.reverbSend);

    // 2. Clean Electric Bus — HPF 58Hz preserves full 6th-string fundamental
    this.cleanIn = ctx.createGain();
    const clHpf = ctx.createBiquadFilter();
    clHpf.type = 'highpass';
    clHpf.frequency.setValueAtTime(58, ctx.currentTime);
    const clBody = ctx.createBiquadFilter();
    clBody.type = 'peaking';
    clBody.frequency.setValueAtTime(145, ctx.currentTime);
    clBody.Q.setValueAtTime(0.9, ctx.currentTime);
    clBody.gain.setValueAtTime(1.5, ctx.currentTime);
    const clAntiHiss = ctx.createBiquadFilter();
    clAntiHiss.type = 'lowpass';
    clAntiHiss.frequency.setValueAtTime(6400, ctx.currentTime);
    clAntiHiss.Q.setValueAtTime(0.6, ctx.currentTime);
    const clComp = ctx.createDynamicsCompressor();
    clComp.threshold.setValueAtTime(-18, ctx.currentTime);
    clComp.ratio.setValueAtTime(2.5, ctx.currentTime);
    clComp.attack.setValueAtTime(0.012, ctx.currentTime);
    clComp.release.setValueAtTime(0.15, ctx.currentTime);
    const clVerbSend = ctx.createGain();
    clVerbSend.gain.setValueAtTime(0.82, ctx.currentTime);

    this.cleanIn.connect(clHpf);
    clHpf.connect(clBody);
    clBody.connect(clAntiHiss);
    clAntiHiss.connect(clComp);
    clComp.connect(this.masterDry);
    clComp.connect(clVerbSend);
    clVerbSend.connect(this.reverbSend);

    // 3. Overdrive Electric Bus — HPF 65Hz preserves 6th-string E2/F2/G2/A2 power chords
    this.overdriveIn = ctx.createGain();
    const odHpf = ctx.createBiquadFilter();
    odHpf.type = 'highpass';
    odHpf.frequency.setValueAtTime(65, ctx.currentTime);
    const cabLow = ctx.createBiquadFilter();
    cabLow.type = 'peaking';
    cabLow.frequency.setValueAtTime(140, ctx.currentTime);
    cabLow.Q.setValueAtTime(1.1, ctx.currentTime);
    cabLow.gain.setValueAtTime(2.0, ctx.currentTime);
    const cabMid = ctx.createBiquadFilter();
    cabMid.type = 'peaking';
    cabMid.frequency.setValueAtTime(1600, ctx.currentTime);
    cabMid.Q.setValueAtTime(1.0, ctx.currentTime);
    cabMid.gain.setValueAtTime(1.2, ctx.currentTime);
    const cabCut = ctx.createBiquadFilter();
    cabCut.type = 'lowpass';
    cabCut.frequency.setValueAtTime(3800, ctx.currentTime);
    cabCut.Q.setValueAtTime(0.75, ctx.currentTime);
    const odTrim = ctx.createGain();
    odTrim.gain.setValueAtTime(0.68, ctx.currentTime);
    const odVerbSend = ctx.createGain();
    odVerbSend.gain.setValueAtTime(0.38, ctx.currentTime);

    this.overdriveIn.connect(odHpf);
    odHpf.connect(cabLow);
    cabLow.connect(cabMid);
    cabMid.connect(cabCut);
    cabCut.connect(odTrim);
    odTrim.connect(this.masterDry);
    odTrim.connect(odVerbSend);
    odVerbSend.connect(this.reverbSend);

    // 4. Real Drum Kit Bus — clean punch without high-end hiss
    this.drumIn = ctx.createGain();
    const drumHpf = ctx.createBiquadFilter();
    drumHpf.type = 'highpass';
    drumHpf.frequency.setValueAtTime(35, ctx.currentTime);
    const drumPunch = ctx.createBiquadFilter();
    drumPunch.type = 'peaking';
    drumPunch.frequency.setValueAtTime(95, ctx.currentTime);
    drumPunch.Q.setValueAtTime(0.9, ctx.currentTime);
    drumPunch.gain.setValueAtTime(1.4, ctx.currentTime);
    const drumLpf = ctx.createBiquadFilter();
    drumLpf.type = 'lowpass';
    drumLpf.frequency.setValueAtTime(10500, ctx.currentTime);
    drumLpf.Q.setValueAtTime(0.55, ctx.currentTime);
    const drumVerbSend = ctx.createGain();
    drumVerbSend.gain.setValueAtTime(0.28, ctx.currentTime);

    this.drumIn.connect(drumHpf);
    drumHpf.connect(drumPunch);
    drumPunch.connect(drumLpf);
    drumLpf.connect(this.masterDry);
    drumLpf.connect(drumVerbSend);
    drumVerbSend.connect(this.reverbSend);

    this.applyReverb(ctx, initialPreset, initialMix);
  }

  getInputForTone(tone: GuitarToneId): AudioNode {
    if (tone === 'overdrive') return this.overdriveIn;
    if (tone === 'clean') return this.cleanIn;
    return this.acousticIn;
  }

  applyReverb(ctx: AudioContext, preset: ReverbPresetId, mix: number): void {
    const safeMix = Math.max(0, Math.min(0.85, mix));
    if (this.preset !== preset || !this.convolver.buffer) {
      let ir = this.irCache.get(preset);
      if (!ir) {
        ir = buildStudioIrBuffer(ctx, preset);
        this.irCache.set(preset, ir);
      }
      this.convolver.buffer = ir;
      this.preset = preset;
    }
    this.mix = safeMix;

    const cfg = REVERB_PRESET_PARAMS[preset];
    const wetGain = safeMix * cfg.wetScale * 0.9;
    const dryGain = 1 - Math.min(0.26, wetGain * 0.3);

    this.reverbWet.gain.setTargetAtTime(wetGain, ctx.currentTime, 0.04);
    this.masterDry.gain.setTargetAtTime(dryGain, ctx.currentTime, 0.04);
  }

  getPreset(): ReverbPresetId {
    return this.preset;
  }

  getMix(): number {
    return this.mix;
  }
}

export class GuitarMixerBus {
  private graphs = new WeakMap<AudioContext, ContextMixerGraph>();
  private reverbPreset: ReverbPresetId = 'wood';
  private reverbMix = 0.28;

  setMixOptions(options: MixOptions, ctx?: AudioContext): void {
    if (options.reverbPreset) this.reverbPreset = options.reverbPreset;
    if (typeof options.reverbMix === 'number' && Number.isFinite(options.reverbMix)) {
      this.reverbMix = Math.max(0, Math.min(0.85, options.reverbMix));
    }
    if (ctx && ctx.state !== 'closed') {
      const g = this.graphs.get(ctx);
      if (g) {
        g.applyReverb(ctx, this.reverbPreset, this.reverbMix);
      }
    }
  }

  getGraph(ctx: AudioContext): ContextMixerGraph {
    let g = this.graphs.get(ctx);
    if (!g) {
      g = new ContextMixerGraph(ctx, this.reverbPreset, this.reverbMix);
      this.graphs.set(ctx, g);
    } else if (g.getPreset() !== this.reverbPreset || Math.abs(g.getMix() - this.reverbMix) > 0.005) {
      g.applyReverb(ctx, this.reverbPreset, this.reverbMix);
    }
    return g;
  }
}
