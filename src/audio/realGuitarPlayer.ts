import { midiToFreq } from '../dsp/musicTheory';
import { playReferenceTone } from './clickSynth';
import { GuitarMixerBus, type MixOptions, type ReverbPresetId } from './guitarMixerBus';
import {
  DEFAULT_SF2_TARGETS,
  findZonesForMidi,
  parseSf2Bank,
  type Sf2Bank,
  type Sf2SampleZone,
} from './sf2Parser';

export type GuitarToneId = 'steel' | 'nylon' | 'clean' | 'overdrive';

export interface GuitarToneSpec {
  id: GuitarToneId;
  label: string;
  gmPreset: number;
  description: string;
}

export const GUITAR_TONE_PRESETS: readonly GuitarToneSpec[] = [
  { id: 'steel', label: '钢弦木吉他', gmPreset: 25, description: 'GeneralUser GS 采样 + 木箱体混响' },
  { id: 'nylon', label: '尼龙古典吉他', gmPreset: 24, description: '温润柔和，适合指弹与分解' },
  { id: 'clean', label: '清音电吉他', gmPreset: 27, description: '干净通透，适合音阶与伴奏' },
  { id: 'overdrive', label: '过载电吉他', gmPreset: 29, description: '电子管失真 + 4x12 箱体 EQ' },
];

export interface ScheduleNoteOptions {
  tone?: GuitarToneId;
  whenSec?: number;
  durationSec?: number;
  volume?: number;
  panOffset?: number;
}

export interface ScheduleChordOptions extends ScheduleNoteOptions {
  strumDir?: 'down' | 'up' | 'auto';
  strumStaggerSec?: number;
}

function getTonePresetNumber(tone: GuitarToneId): number {
  return GUITAR_TONE_PRESETS.find((t) => t.id === tone)?.gmPreset ?? 25;
}

function computeStringStereoSpread(midi: number): number {
  // Subtle audience-perspective pan from low E2 (-0.28) to high E5 (+0.28)
  const norm = (midi - 52) / 24;
  return Math.max(-0.28, Math.min(0.28, norm * 0.28));
}

export class RealGuitarPlayer {
  private bank: Sf2Bank | null = null;
  private loadingPromise: Promise<boolean> | null = null;
  private bufferCache = new WeakMap<AudioContext, Map<number, AudioBuffer>>();
  private decodingInFlight = new WeakMap<AudioContext, Map<number, Promise<AudioBuffer | null>>>();
  private prewarmedContexts = new WeakSet<AudioContext>();
  private readonly mixerBus = new GuitarMixerBus();

  async ensureLoaded(ctx?: AudioContext): Promise<boolean> {
    if (this.bank) {
      if (ctx) this.prewarmCoreZones(ctx);
      return true;
    }
    if (this.loadingPromise) return this.loadingPromise;

    this.loadingPromise = (async () => {
      try {
        const url = `${import.meta.env.BASE_URL}soundfonts/default.sf3`;
        const resp = await fetch(url);
        if (!resp.ok) {
          throw new Error(`Failed to fetch GeneralUser GS SF3 (${resp.status})`);
        }
        const buf = await resp.arrayBuffer();
        this.bank = parseSf2Bank(buf, DEFAULT_SF2_TARGETS);
        if (ctx) this.prewarmCoreZones(ctx);
        return true;
      } catch (err) {
        console.warn('RealGuitarPlayer SF3 load fallback:', err);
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

  setMixOptions(options: MixOptions, ctx?: AudioContext): void {
    this.mixerBus.setMixOptions(options, ctx);
  }

  setReverbPreset(preset: ReverbPresetId, mix: number, ctx?: AudioContext): void {
    this.mixerBus.setMixOptions({ reverbPreset: preset, reverbMix: mix }, ctx);
  }

  private getContextCache(ctx: AudioContext): Map<number, AudioBuffer> {
    let cache = this.bufferCache.get(ctx);
    if (!cache) {
      cache = new Map();
      this.bufferCache.set(ctx, cache);
    }
    return cache;
  }

  private getInFlightCache(ctx: AudioContext): Map<number, Promise<AudioBuffer | null>> {
    let map = this.decodingInFlight.get(ctx);
    if (!map) {
      map = new Map();
      this.decodingInFlight.set(ctx, map);
    }
    return map;
  }

  private getOrDecodeSample(ctx: AudioContext, sampleId: number): AudioBuffer | null {
    if (!this.bank) return null;
    const sample = this.bank.samples.get(sampleId);
    if (!sample) return null;

    const cache = this.getContextCache(ctx);
    const existing = cache.get(sampleId);
    if (existing) return existing;

    if (!sample.isVorbis && sample.pcm) {
      const audioBuf = ctx.createBuffer(1, sample.pcm.length, sample.sampleRate);
      audioBuf.copyToChannel(new Float32Array(sample.pcm), 0);
      cache.set(sampleId, audioBuf);
      return audioBuf;
    }

    if (sample.isVorbis && sample.encodedOgg) {
      this.decodeVorbisSampleAsync(ctx, sampleId);
    }
    return null;
  }

  private decodeVorbisSampleAsync(ctx: AudioContext, sampleId: number): Promise<AudioBuffer | null> {
    if (!this.bank || ctx.state === 'closed') return Promise.resolve(null);
    const cache = this.getContextCache(ctx);
    const existing = cache.get(sampleId);
    if (existing) return Promise.resolve(existing);

    const inFlight = this.getInFlightCache(ctx);
    const pending = inFlight.get(sampleId);
    if (pending) return pending;

    const sample = this.bank.samples.get(sampleId);
    if (!sample || !sample.encodedOgg) return Promise.resolve(null);

    const copy = sample.encodedOgg.slice().buffer;
    const p = ctx
      .decodeAudioData(copy)
      .then((decoded) => {
        cache.set(sampleId, decoded);
        inFlight.delete(sampleId);
        return decoded;
      })
      .catch((err) => {
        console.warn(`SF3 Vorbis decode failed for sample ${sample.name}:`, err);
        inFlight.delete(sampleId);
        return null;
      });

    inFlight.set(sampleId, p);
    return p;
  }

  private prewarmCoreZones(ctx: AudioContext): void {
    if (!this.bank || this.prewarmedContexts.has(ctx)) return;
    this.prewarmedContexts.add(ctx);

    const ids = new Set<number>();
    const coreMidis = [40, 45, 50, 55, 59, 64, 69, 76];
    for (const preset of [24, 25, 27, 29]) {
      for (const midi of coreMidis) {
        for (const z of findZonesForMidi(this.bank, preset, midi, 0)) {
          ids.add(z.sampleId);
        }
      }
    }
    for (const midi of [36, 38, 42]) {
      for (const z of findZonesForMidi(this.bank, 0, midi, 128)) {
        ids.add(z.sampleId);
      }
    }

    for (const id of ids) {
      void this.decodeVorbisSampleAsync(ctx, id);
    }
  }

  private triggerZone(
    ctx: AudioContext,
    zone: Sf2SampleZone,
    buffer: AudioBuffer,
    midi: number,
    whenSec: number,
    durationSec: number,
    volume: number,
    destNode: AudioNode,
    panOffset: number,
    isDrum: boolean,
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    if (!isDrum) {
      const totalSemis = midi - zone.rootKey + zone.coarseTune + zone.fineTune / 100;
      src.playbackRate.setValueAtTime(Math.pow(2, totalSemis / 12), whenSec);
    }

    const canLoop =
      !isDrum &&
      (zone.loopMode === 1 || zone.loopMode === 3) &&
      zone.sample.loopEnd > zone.sample.loopStart + 32 &&
      zone.sample.loopEnd <= buffer.length;

    if (canLoop) {
      src.loop = true;
      src.loopStart = zone.sample.loopStart / buffer.sampleRate;
      src.loopEnd = zone.sample.loopEnd / buffer.sampleRate;
    }

    const gain = ctx.createGain();
    const releaseSec = isDrum
      ? Math.max(0.08, Math.min(0.9, buffer.duration))
      : Math.max(0.09, Math.min(0.75, zone.releaseSec));
    const peakGain = Math.min(0.92, volume * zone.attenuationGain);
    const stopTime = isDrum ? whenSec + Math.min(1.4, buffer.duration + 0.05) : whenSec + durationSec + releaseSec;

    gain.gain.setValueAtTime(0.0001, whenSec);
    gain.gain.linearRampToValueAtTime(peakGain, whenSec + (isDrum ? 0.002 : 0.007));
    if (!isDrum) {
      gain.gain.setValueAtTime(peakGain * 0.86, whenSec + Math.max(0.03, durationSec * 0.65));
      gain.gain.exponentialRampToValueAtTime(0.0001, stopTime);
    } else {
      gain.gain.exponentialRampToValueAtTime(0.0001, Math.max(whenSec + 0.08, stopTime));
    }

    const panValue = Math.max(-1, Math.min(1, zone.pan + panOffset));
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(panValue, whenSec);
      src.connect(gain);
      gain.connect(panner);
      panner.connect(destNode);
    } else {
      src.connect(gain);
      gain.connect(destNode);
    }

    src.start(whenSec);
    src.stop(stopTime + 0.03);
  }

  scheduleNote(ctx: AudioContext, midi: number, options: ScheduleNoteOptions = {}): void {
    const tone = options.tone ?? 'steel';
    const volume = Math.max(0, Math.min(1, options.volume ?? 0.75));
    if (volume <= 0.005) return;

    const whenSec = Math.max(options.whenSec ?? ctx.currentTime + 0.005, ctx.currentTime);
    const durationSec = Math.max(0.08, Math.min(3.5, options.durationSec ?? 1.25));

    if (!this.bank) {
      void this.ensureLoaded(ctx);
      playReferenceTone(ctx, midiToFreq(midi), durationSec, volume);
      return;
    }

    const preset = getTonePresetNumber(tone);
    const zones = findZonesForMidi(this.bank, preset, midi, 0);
    if (zones.length === 0) {
      playReferenceTone(ctx, midiToFreq(midi), durationSec, volume);
      return;
    }

    const busGraph = this.mixerBus.getGraph(ctx);
    const destNode = busGraph.getInputForTone(tone);
    const panOffset = options.panOffset ?? computeStringStereoSpread(midi);
    const perZoneVol = (tone === 'overdrive' ? 0.54 : 0.74) * volume / Math.sqrt(zones.length);

    let triggeredAny = false;
    for (const zone of zones) {
      const buffer = this.getOrDecodeSample(ctx, zone.sampleId);
      if (!buffer) continue;
      this.triggerZone(ctx, zone, buffer, midi, whenSec, durationSec, perZoneVol, destNode, panOffset, false);
      triggeredAny = true;
    }

    if (!triggeredAny) {
      playReferenceTone(ctx, midiToFreq(midi), Math.min(0.65, durationSec), volume * 0.55);
    }
  }

  scheduleDrumHit(
    ctx: AudioContext,
    drumMidi: number,
    whenSec?: number,
    volume = 0.7,
  ): boolean {
    if (!this.bank || volume <= 0.005) {
      if (!this.bank) void this.ensureLoaded(ctx);
      return false;
    }

    const zones = findZonesForMidi(this.bank, 0, drumMidi, 128);
    if (zones.length === 0) return false;

    const when = Math.max(whenSec ?? ctx.currentTime + 0.004, ctx.currentTime);
    const busGraph = this.mixerBus.getGraph(ctx);
    const perZoneVol = volume * 0.78 / Math.sqrt(zones.length);

    let triggered = false;
    for (const zone of zones) {
      const buffer = this.getOrDecodeSample(ctx, zone.sampleId);
      if (!buffer) continue;
      this.triggerZone(ctx, zone, buffer, drumMidi, when, 0.5, perZoneVol, busGraph.drumIn, 0, true);
      triggered = true;
    }
    return triggered;
  }

  scheduleChordStrum(
    ctx: AudioContext,
    midiPitches: readonly number[],
    options: ScheduleChordOptions = {},
  ): void {
    if (midiPitches.length === 0) return;
    const sorted = [...midiPitches].sort((a, b) => a - b);
    const ordered = options.strumDir === 'up' ? sorted.reverse() : sorted;
    const stagger = options.strumStaggerSec ?? 0.019;
    const baseWhen = Math.max(options.whenSec ?? ctx.currentTime + 0.005, ctx.currentTime);
    const perNoteVol = (options.volume ?? 0.75) * Math.min(0.84, 2.05 / Math.max(2.5, ordered.length));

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
