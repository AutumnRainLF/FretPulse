/**
 * Studio Guitar Mixing Bus built on Web Audio API.
 *
 * Provides separate signal chains for:
 *  - Acoustic guitar (HPF 75Hz -> body mud cut -3dB@480Hz -> presence shelf +2.5dB@5kHz -> compressor)
 *  - Clean electric guitar (subtle warmth + gentle compression + stereo room)
 *  - Overdrive electric guitar (asymmetric tube WaveShaper -> 4x12 cabinet EQ curve -> compressor)
 *  - Drum kit bus (punchy parallel bus with light room reverb send)
 *
 * Uses a procedurally synthesized stereo Impulse Response (acoustic guitar body resonance +
 * warm wooden studio room reflections) routed through a ConvolverNode.
 */

import type { GuitarToneId } from './realGuitarPlayer';

export type ReverbPresetId = 'dry' | 'wood' | 'live';

export interface MixOptions {
  reverbPreset?: ReverbPresetId;
  reverbMix?: number;
}

const REVERB_PRESET_PARAMS: Record<
  ReverbPresetId,
  { durationSec: number; decay: number; preDelaySec: number; toneHz: number; wetScale: number }
> = {
  dry: { durationSec: 0.35, decay: 5.5, preDelaySec: 0.004, toneHz: 3200, wetScale: 0.16 },
  wood: { durationSec: 1.35, decay: 2.8, preDelaySec: 0.012, toneHz: 4600, wetScale: 0.65 },
  live: { durationSec: 2.35, decay: 1.9, preDelaySec: 0.022, toneHz: 5800, wetScale: 0.92 },
};

function makeAsymmetricTubeCurve(drive = 14): Float32Array<ArrayBuffer> {
  const n = 512;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i += 1) {
    const x = (i * 2) / n - 1;
    // Asymmetric soft clip introduces even-order tube harmonics for warmer guitar grit
    const pos = Math.tanh(x * (drive * 0.92));
    const neg = Math.tanh(x * (drive * 1.18)) * 0.94;
    curve[i] = x >= 0 ? pos : neg;
  }
  return curve;
}

function buildStudioIrBuffer(ctx: AudioContext, preset: ReverbPresetId): AudioBuffer {
  const cfg = REVERB_PRESET_PARAMS[preset];
  const sr = ctx.sampleRate;
  const length = Math.max(256, Math.floor(sr * cfg.durationSec));
  const buffer = ctx.createBuffer(2, length, sr);

  // Deterministic pseudo-random generator so tone stays consistent across sessions
  let seed = preset === 'dry' ? 1337 : preset === 'wood' ? 4242 : 9001;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x7fffffff - 1;
  };

  // Early reflections tuned like a small wooden tracking room + acoustic guitar body modes
  const bodyModesHz = [108, 198, 285, 412, 620];
  const reflectionsMs = [6.5, 11.2, 16.8, 23.4, 31.1, 41.7, 53.0];

  for (let ch = 0; ch < 2; ch += 1) {
    const data = buffer.getChannelData(ch);
    const chDelaySamples = Math.floor((cfg.preDelaySec + ch * 0.0032) * sr);
    let lpState = 0;
    const alpha = Math.min(0.92, (2 * Math.PI * cfg.toneHz) / (sr + 2 * Math.PI * cfg.toneHz));

    // Diffuse tail with gentle damping
    for (let i = chDelaySamples; i < length; i += 1) {
      const t = (i - chDelaySamples) / sr;
      const env = Math.pow(1 - t / cfg.durationSec, cfg.decay);
      const raw = nextRand() * env * 0.42;
      // Add subtle acoustic body resonance during first 65ms
      let body = 0;
      if (t < 0.065) {
        const bEnv = Math.exp(-t * 48) * 0.08;
        for (let m = 0; m < bodyModesHz.length; m += 1) {
          body += Math.sin(2 * Math.PI * bodyModesHz[m] * t + ch * 0.7 + m * 0.4) * bEnv;
        }
      }
      lpState += alpha * (raw + body - lpState);
      data[i] = lpState;
    }

    // Distinct wooden early reflection taps (slightly offset L/R for width)
    for (let r = 0; r < reflectionsMs.length; r += 1) {
      const tapMs = reflectionsMs[r] + (ch === 0 ? 0 : 1.7 * (r % 2 === 0 ? 1 : -0.6));
      const idx = Math.floor((cfg.preDelaySec + tapMs / 1000) * sr);
      if (idx >= 0 && idx < length) {
        data[idx] += (0.38 / (r + 1)) * (r % 2 === 0 ? 1 : -0.82);
      }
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

    // Master bus: subtle bus limiter/compressor to prevent clipping on loud chord strums
    const masterComp = ctx.createDynamicsCompressor();
    masterComp.threshold.setValueAtTime(-10, ctx.currentTime);
    masterComp.knee.setValueAtTime(12, ctx.currentTime);
    masterComp.ratio.setValueAtTime(3.2, ctx.currentTime);
    masterComp.attack.setValueAtTime(0.008, ctx.currentTime);
    masterComp.release.setValueAtTime(0.14, ctx.currentTime);

    this.masterOut = ctx.createGain();
    this.masterOut.gain.setValueAtTime(0.95, ctx.currentTime);
    this.masterOut.connect(masterComp);
    masterComp.connect(ctx.destination);

    this.masterDry = ctx.createGain();
    this.masterDry.connect(this.masterOut);

    this.reverbSend = ctx.createGain();
    this.convolver = ctx.createConvolver();
    this.convolver.normalize = true;
    const irFilter = ctx.createBiquadFilter();
    irFilter.type = 'lowpass';
    irFilter.frequency.setValueAtTime(6200, ctx.currentTime);
    this.reverbWet = ctx.createGain();

    this.reverbSend.connect(this.convolver);
    this.convolver.connect(irFilter);
    irFilter.connect(this.reverbWet);
    this.reverbWet.connect(this.masterOut);

    // 1. Acoustic Guitar Bus (Steel & Nylon)
    this.acousticIn = ctx.createGain();
    const acHpf = ctx.createBiquadFilter();
    acHpf.type = 'highpass';
    acHpf.frequency.setValueAtTime(75, ctx.currentTime);
    const acMudCut = ctx.createBiquadFilter();
    acMudCut.type = 'peaking';
    acMudCut.frequency.setValueAtTime(480, ctx.currentTime);
    acMudCut.Q.setValueAtTime(1.4, ctx.currentTime);
    acMudCut.gain.setValueAtTime(-3.0, ctx.currentTime);
    const acPresence = ctx.createBiquadFilter();
    acPresence.type = 'highshelf';
    acPresence.frequency.setValueAtTime(5000, ctx.currentTime);
    acPresence.gain.setValueAtTime(2.5, ctx.currentTime);
    const acComp = ctx.createDynamicsCompressor();
    acComp.threshold.setValueAtTime(-18, ctx.currentTime);
    acComp.ratio.setValueAtTime(2.6, ctx.currentTime);
    acComp.attack.setValueAtTime(0.012, ctx.currentTime);
    acComp.release.setValueAtTime(0.16, ctx.currentTime);
    const acVerbSend = ctx.createGain();
    acVerbSend.gain.setValueAtTime(0.95, ctx.currentTime);

    this.acousticIn.connect(acHpf);
    acHpf.connect(acMudCut);
    acMudCut.connect(acPresence);
    acPresence.connect(acComp);
    acComp.connect(this.masterDry);
    acComp.connect(acVerbSend);
    acVerbSend.connect(this.reverbSend);

    // 2. Clean Electric Bus
    this.cleanIn = ctx.createGain();
    const clHpf = ctx.createBiquadFilter();
    clHpf.type = 'highpass';
    clHpf.frequency.setValueAtTime(85, ctx.currentTime);
    const clBody = ctx.createBiquadFilter();
    clBody.type = 'peaking';
    clBody.frequency.setValueAtTime(220, ctx.currentTime);
    clBody.Q.setValueAtTime(1.1, ctx.currentTime);
    clBody.gain.setValueAtTime(1.5, ctx.currentTime);
    const clSparkle = ctx.createBiquadFilter();
    clSparkle.type = 'highshelf';
    clSparkle.frequency.setValueAtTime(3800, ctx.currentTime);
    clSparkle.gain.setValueAtTime(2.0, ctx.currentTime);
    const clComp = ctx.createDynamicsCompressor();
    clComp.threshold.setValueAtTime(-16, ctx.currentTime);
    clComp.ratio.setValueAtTime(3.0, ctx.currentTime);
    clComp.attack.setValueAtTime(0.008, ctx.currentTime);
    clComp.release.setValueAtTime(0.12, ctx.currentTime);
    const clVerbSend = ctx.createGain();
    clVerbSend.gain.setValueAtTime(0.85, ctx.currentTime);

    this.cleanIn.connect(clHpf);
    clHpf.connect(clBody);
    clBody.connect(clSparkle);
    clSparkle.connect(clComp);
    clComp.connect(this.masterDry);
    clComp.connect(clVerbSend);
    clVerbSend.connect(this.reverbSend);

    // 3. Overdrive Electric Bus (Asymmetric Tube + 4x12 Cabinet EQ)
    this.overdriveIn = ctx.createGain();
    const odPreHpf = ctx.createBiquadFilter();
    odPreHpf.type = 'highpass';
    odPreHpf.frequency.setValueAtTime(110, ctx.currentTime);
    const odShaper = ctx.createWaveShaper();
    odShaper.curve = makeAsymmetricTubeCurve(3.6);
    odShaper.oversample = '2x';
    // 4x12 speaker cabinet EQ approximation
    const cabLow = ctx.createBiquadFilter();
    cabLow.type = 'peaking';
    cabLow.frequency.setValueAtTime(135, ctx.currentTime);
    cabLow.Q.setValueAtTime(1.2, ctx.currentTime);
    cabLow.gain.setValueAtTime(2.8, ctx.currentTime);
    const cabMid = ctx.createBiquadFilter();
    cabMid.type = 'peaking';
    cabMid.frequency.setValueAtTime(1850, ctx.currentTime);
    cabMid.Q.setValueAtTime(1.0, ctx.currentTime);
    cabMid.gain.setValueAtTime(2.2, ctx.currentTime);
    const cabCut = ctx.createBiquadFilter();
    cabCut.type = 'lowpass';
    cabCut.frequency.setValueAtTime(4200, ctx.currentTime);
    cabCut.Q.setValueAtTime(1.1, ctx.currentTime);
    const odTrim = ctx.createGain();
    odTrim.gain.setValueAtTime(0.56, ctx.currentTime);
    const odVerbSend = ctx.createGain();
    odVerbSend.gain.setValueAtTime(0.42, ctx.currentTime);

    this.overdriveIn.connect(odPreHpf);
    odPreHpf.connect(odShaper);
    odShaper.connect(cabLow);
    cabLow.connect(cabMid);
    cabMid.connect(cabCut);
    cabCut.connect(odTrim);
    odTrim.connect(this.masterDry);
    odTrim.connect(odVerbSend);
    odVerbSend.connect(this.reverbSend);

    // 4. Real Drum Kit Bus
    this.drumIn = ctx.createGain();
    const drumShelf = ctx.createBiquadFilter();
    drumShelf.type = 'lowshelf';
    drumShelf.frequency.setValueAtTime(110, ctx.currentTime);
    drumShelf.gain.setValueAtTime(2.2, ctx.currentTime);
    const drumSnap = ctx.createBiquadFilter();
    drumSnap.type = 'highshelf';
    drumSnap.frequency.setValueAtTime(6000, ctx.currentTime);
    drumSnap.gain.setValueAtTime(1.8, ctx.currentTime);
    const drumVerbSend = ctx.createGain();
    drumVerbSend.gain.setValueAtTime(0.32, ctx.currentTime);

    this.drumIn.connect(drumShelf);
    drumShelf.connect(drumSnap);
    drumSnap.connect(this.masterDry);
    drumSnap.connect(drumVerbSend);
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
    const wetGain = preset === 'dry' ? safeMix * cfg.wetScale : safeMix * cfg.wetScale * 0.95;
    const dryGain = 1 - Math.min(0.32, wetGain * 0.35);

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
  private reverbMix = 0.32;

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
