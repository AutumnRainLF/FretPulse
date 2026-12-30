import { midiToFreq } from '../dsp/musicTheory';
import { playReferenceTone } from './clickSynth';
import { findZoneForMidi, parseSf2Bank, type Sf2Bank } from './sf2Parser';

export type GuitarToneId = 'steel' | 'nylon' | 'clean' | 'overdrive';

export interface GuitarToneSpec {
  id: GuitarToneId;
  label: string;
  gmPreset: number;
  description: string;
}

export const GUITAR_TONE_PRESETS: readonly GuitarToneSpec[] = [
  { id: 'steel', label: '钢弦木吉他', gmPreset: 25, description: '明亮清脆，适合民谣与流行' },
  { id: 'nylon', label: '尼龙古典吉他', gmPreset: 24, description: '温润柔和，适合指弹与分解' },
  { id: 'clean', label: '清音电吉他', gmPreset: 27, description: '干净通透，适合音阶与伴奏' },
  { id: 'overdrive', label: '过载电吉他', gmPreset: 29, description: '摇滚失真感，适合强力和弦 Riff' },
];

export interface ScheduleNoteOptions {
  tone?: GuitarToneId;
  whenSec?: number;
  durationSec?: number;
  volume?: number;
}

export interface ScheduleChordOptions extends ScheduleNoteOptions {
  strumDir?: 'down' | 'up' | 'auto';
  strumStaggerSec?: number;
}

function getTonePresetNumber(tone: GuitarToneId): number {
  return GUITAR_TONE_PRESETS.find((t) => t.id === tone)?.gmPreset ?? 25;
}

function makeOverdriveCurve(amount = 18): Float32Array<ArrayBuffer> {
  const samples = 256;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const deg = Math.PI / 180;
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

export class RealGuitarPlayer {
  private bank: Sf2Bank | null = null;
  private loadingPromise: Promise<boolean> | null = null;
  private bufferCache = new WeakMap<AudioContext, Map<number, AudioBuffer>>();
  private overdriveCurve = makeOverdriveCurve(18);

  async ensureLoaded(ctx?: AudioContext): Promise<boolean> {
    if (this.bank) {
      if (ctx) this.getContextCache(ctx);
      return true;
    }
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = (async () => {
      try {
        const url = `${import.meta.env.BASE_URL}soundfonts/sonivox.sf2`;
        const resp = await fetch(url);
        if (!resp.ok) {
          throw new Error(`Failed to fetch SF2 (${resp.status})`);
        }
        const buf = await resp.arrayBuffer();
        this.bank = parseSf2Bank(buf, [24, 25, 27, 29]);
        if (ctx) this.getContextCache(ctx);
        return true;
      } catch (err) {
        console.warn('RealGuitarPlayer SF2 load fallback:', err);
        return false;
      } finally {
        this.loadingPromise = null;
      }
    })();

    return this.loadingPromise;
  }

  isLoaded(): boolean {
    return this.bank !== null;
  }

  private getContextCache(ctx: AudioContext): Map<number, AudioBuffer> {
    let cache = this.bufferCache.get(ctx);
    if (!cache) {
      cache = new Map();
      this.bufferCache.set(ctx, cache);
    }
    return cache;
  }

  private getDecodedBuffer(ctx: AudioContext, sampleId: number): AudioBuffer | null {
    if (!this.bank) return null;
    const sample = this.bank.samples.get(sampleId);
    if (!sample) return null;

    const cache = this.getContextCache(ctx);
    const existing = cache.get(sampleId);
    if (existing) return existing;

    const audioBuf = ctx.createBuffer(1, sample.pcm.length, sample.sampleRate);
    audioBuf.copyToChannel(new Float32Array(sample.pcm), 0);
    cache.set(sampleId, audioBuf);
    return audioBuf;
  }

  scheduleNote(ctx: AudioContext, midi: number, options: ScheduleNoteOptions = {}): void {
    const tone = options.tone ?? 'steel';
    const volume = Math.max(0, Math.min(1, options.volume ?? 0.75));
    if (volume <= 0.005) return;

    const whenSec = Math.max(options.whenSec ?? ctx.currentTime + 0.005, ctx.currentTime);
    const durationSec = Math.max(0.08, Math.min(3.5, options.durationSec ?? 1.2));

    // Kick off lazy load if not yet ready, and use synthesized fallback for this instant trigger.
    if (!this.bank) {
      void this.ensureLoaded(ctx);
      playReferenceTone(ctx, midiToFreq(midi), durationSec, volume);
      return;
    }

    const preset = getTonePresetNumber(tone);
    const zone = findZoneForMidi(this.bank, preset, midi);
    if (!zone) {
      playReferenceTone(ctx, midiToFreq(midi), durationSec, volume);
      return;
    }

    const buffer = this.getDecodedBuffer(ctx, zone.sampleId);
    if (!buffer) {
      playReferenceTone(ctx, midiToFreq(midi), durationSec, volume);
      return;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const totalSemis = midi - zone.rootKey + zone.coarseTune + zone.fineTune / 100;
    src.playbackRate.setValueAtTime(Math.pow(2, totalSemis / 12), whenSec);

    if (
      (zone.loopMode === 1 || zone.loopMode === 3) &&
      zone.sample.loopEnd > zone.sample.loopStart + 32
    ) {
      src.loop = true;
      src.loopStart = zone.sample.loopStart / zone.sample.sampleRate;
      src.loopEnd = zone.sample.loopEnd / zone.sample.sampleRate;
    }

    const gain = ctx.createGain();
    const releaseSec = Math.max(0.08, Math.min(0.6, zone.releaseSec));
    const peakGain = (tone === 'overdrive' ? 0.5 : 0.72) * volume;
    const stopTime = whenSec + durationSec + releaseSec;

    gain.gain.setValueAtTime(0.0001, whenSec);
    gain.gain.linearRampToValueAtTime(peakGain, whenSec + 0.008);
    gain.gain.setValueAtTime(peakGain * 0.88, whenSec + Math.max(0.03, durationSec * 0.65));
    gain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

    if (tone === 'overdrive') {
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.overdriveCurve;
      shaper.oversample = '2x';
      const toneFilter = ctx.createBiquadFilter();
      toneFilter.type = 'lowpass';
      toneFilter.frequency.setValueAtTime(4200, whenSec);
      src.connect(shaper);
      shaper.connect(toneFilter);
      toneFilter.connect(gain);
    } else {
      src.connect(gain);
    }

    gain.connect(ctx.destination);
    src.start(whenSec);
    src.stop(stopTime + 0.02);
  }

  scheduleChordStrum(
    ctx: AudioContext,
    midiPitches: readonly number[],
    options: ScheduleChordOptions = {},
  ): void {
    if (midiPitches.length === 0) return;
    const sorted = [...midiPitches].sort((a, b) => a - b);
    const ordered = options.strumDir === 'up' ? sorted.reverse() : sorted;
    const stagger = options.strumStaggerSec ?? 0.018;
    const baseWhen = Math.max(options.whenSec ?? ctx.currentTime + 0.005, ctx.currentTime);
    const perNoteVol = (options.volume ?? 0.75) * Math.min(0.85, 2.1 / Math.max(2.5, ordered.length));

    ordered.forEach((midi, idx) => {
      this.scheduleNote(ctx, midi, {
        ...options,
        volume: perNoteVol,
        whenSec: baseWhen + idx * stagger,
      });
    });
  }
}

export const realGuitarPlayer = new RealGuitarPlayer();
