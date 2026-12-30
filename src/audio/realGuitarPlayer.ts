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
  { id: 'steel', label: '钢弦木吉他', gmPreset: 25, description: '洁净去噪采样 + 温暖木箱体混响' },
  { id: 'nylon', label: '尼龙古典吉他', gmPreset: 24, description: '单层精准匹配，温润柔和' },
  { id: 'clean', label: '清音电吉他', gmPreset: 27, description: '干净通透，无叠层相位干涉' },
  { id: 'overdrive', label: '过载电吉他', gmPreset: 29, description: '原味过载 + 4x12 柔和箱体滤波' },
];

export interface ScheduleNoteOptions {
  tone?: GuitarToneId;
  whenSec?: number;
  durationSec?: number;
  volume?: number;
  panOffset?: number;
  /** MIDI-style pick velocity (1..127), defaults to 94. */
  velocity?: number;
  /** Subtle micro-detune and velocity nuance for organic playing feel. Defaults to true. */
  humanize?: boolean;
}

export interface ScheduleChordOptions extends ScheduleNoteOptions {
  strumDir?: 'down' | 'up' | 'auto';
  strumStaggerSec?: number;
}

function getTonePresetNumber(tone: GuitarToneId): number {
  return GUITAR_TONE_PRESETS.find((t) => t.id === tone)?.gmPreset ?? 25;
}

function computeStringStereoSpread(midi: number): number {
  // Subtle audience-perspective pan from low E2 (-0.24) to high E5 (+0.24)
  const norm = (midi - 52) / 24;
  return Math.max(-0.24, Math.min(0.24, norm * 0.24));
}

export class RealGuitarPlayer {
  private bank: Sf2Bank | null = null;
  private loadingPromise: Promise<boolean> | null = null;
  private bufferCache = new WeakMap<AudioContext, Map<number, AudioBuffer>>();
  private decodingInFlight = new WeakMap<AudioContext, Map<number, Promise<AudioBuffer | null>>>();
  private prewarmedContexts = new WeakSet<AudioContext>();
  private readonly mixerBus = new GuitarMixerBus();
  private humanizeSeed = 17;

  private nextHumanizeSigned(): number {
    this.humanizeSeed = (this.humanizeSeed * 1664525 + 1013904223) >>> 0;
    return (this.humanizeSeed / 0xffffffff) * 2 - 1;
  }

  async ensureLoaded(ctx?: AudioContext, tone?: GuitarToneId): Promise<boolean> {
    if (!this.bank) {
      if (!this.loadingPromise) {
        this.loadingPromise = (async () => {
          try {
            const url = `${import.meta.env.BASE_URL}soundfonts/default.sf3`;
            const resp = await fetch(url);
            if (!resp.ok) {
              throw new Error(`Failed to fetch GeneralUser GS SF3 (${resp.status})`);
            }
            const buf = await resp.arrayBuffer();
            this.bank = parseSf2Bank(buf, DEFAULT_SF2_TARGETS);
            return true;
          } catch (err) {
            console.warn('RealGuitarPlayer SF3 load fallback:', err);
            return false;
          } finally {
            this.loadingPromise = null;
          }
        })();
      }
      const ok = await this.loadingPromise;
      if (!ok) return false;
    }

    if (ctx && this.bank) {
      await this.decodeAllForTone(ctx, tone ?? 'steel');
      this.prewarmCoreZones(ctx);
    }
    return true;
  }

  /**
   * Decodes ALL unique sample zones for the given guitar tone (including every 6th-string fret)
   * and optionally the core drum kit pieces so the very first note/chord plays with zero silence.
   */
  async prepareTone(
    ctx: AudioContext,
    tone: GuitarToneId,
    includeDrums = true,
  ): Promise<void> {
    const ok = await this.ensureLoaded(ctx, tone);
    if (!ok || !this.bank) return;

    const tasks: Array<Promise<unknown>> = [this.decodeAllForTone(ctx, tone)];
    if (includeDrums) {
      for (const midi of [36, 38, 42]) {
        for (const z of findZonesForMidi(this.bank, 0, midi, 128, 96)) {
          tasks.push(this.decodeVorbisSampleAsync(ctx, z.sampleId));
        }
      }
    }
    await Promise.all(tasks);
  }

  private async decodeAllForTone(ctx: AudioContext, tone: GuitarToneId): Promise<void> {
    if (!this.bank || ctx.state === 'closed') return;
    const preset = getTonePresetNumber(tone);
    const zones = this.bank.presets.get(preset);
    if (!zones || zones.length === 0) return;

    const ids = new Set<number>();
    for (const z of zones) {
      ids.add(z.sampleId);
    }
    await Promise.all(Array.from(ids, (id) => this.decodeVorbisSampleAsync(ctx, id)));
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
    const warmVelocities = [94, 74];
    for (const preset of [24, 25, 27, 29]) {
      for (const midi of coreMidis) {
        for (const vel of warmVelocities) {
          for (const z of findZonesForMidi(this.bank, preset, midi, 0, vel)) {
            ids.add(z.sampleId);
          }
        }
      }
    }
    for (const midi of [36, 38, 42]) {
      for (const z of findZonesForMidi(this.bank, 0, midi, 128, 96)) {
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
    detuneCents: number,
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    let playbackRate = 1;
    if (!isDrum) {
      const totalSemis =
        midi - zone.rootKey + zone.coarseTune + (zone.fineTune + detuneCents) / 100;
      playbackRate = Math.pow(2, totalSemis / 12);
      src.playbackRate.setValueAtTime(playbackRate, whenSec);
    }

    // Disable looping on SF3 Ogg Vorbis guitar samples to eliminate compressed loop-boundary buzzing
    // and sampleRate resampling mismatch; only permit looping on uncompressed PCM samples.
    const origSr = zone.sample.sampleRate || buffer.sampleRate;
    const canLoop =
      !isDrum &&
      !zone.sample.isVorbis &&
      (zone.loopMode === 1 || zone.loopMode === 3) &&
      zone.sample.loopEnd > zone.sample.loopStart + 32 &&
      zone.sample.loopEnd / origSr <= buffer.duration - 0.005;

    if (canLoop) {
      src.loop = true;
      src.loopStart = zone.sample.loopStart / origSr;
      src.loopEnd = zone.sample.loopEnd / origSr;
    }

    const gain = ctx.createGain();
    const playableSec = Math.max(0.08, buffer.duration / Math.max(0.25, playbackRate));
    const attackSec = isDrum ? 0.002 : 0.007 + (detuneCents > 0 ? 0.002 : 0);
    const releaseSec = isDrum
      ? Math.max(0.08, Math.min(0.85, playableSec))
      : Math.max(0.11, Math.min(0.75, zone.releaseSec));
    const targetEnd = isDrum
      ? whenSec + Math.min(1.2, playableSec)
      : canLoop
        ? whenSec + durationSec + releaseSec
        : whenSec + Math.min(durationSec + releaseSec, Math.max(0.12, playableSec - 0.015));

    const effectiveAtten = isDrum ? zone.attenuationGain : Math.max(0.55, zone.attenuationGain);
    const peakGain = Math.min(0.84, volume * effectiveAtten);

    // Strictly continuous click-free envelope (zero mid-note setValueAtTime jumps)
    gain.gain.setValueAtTime(0.0001, whenSec);
    gain.gain.linearRampToValueAtTime(peakGain, whenSec + attackSec);

    if (!isDrum) {
      const span = Math.max(0.05, targetEnd - (whenSec + attackSec));
      const sustainPoint = whenSec + attackSec + span * 0.58;
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0005, peakGain * 0.42), sustainPoint);
      gain.gain.linearRampToValueAtTime(0.0001, targetEnd);
      gain.gain.linearRampToValueAtTime(0, targetEnd + 0.012);
    } else {
      const decayEnd = Math.max(whenSec + 0.06, targetEnd - 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0004, decayEnd);
      gain.gain.linearRampToValueAtTime(0, decayEnd + 0.012);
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
    src.stop(targetEnd + 0.025);
  }

  scheduleNote(ctx: AudioContext, midi: number, options: ScheduleNoteOptions = {}): void {
    const tone = options.tone ?? 'steel';
    const volume = Math.max(0, Math.min(1, options.volume ?? 0.72));
    if (volume <= 0.005) return;

    const whenSec = Math.max(options.whenSec ?? ctx.currentTime + 0.005, ctx.currentTime);
    const durationSec = Math.max(0.09, Math.min(3.4, options.durationSec ?? 1.35));
    const humanize = options.humanize !== false;

    const baseVel = options.velocity ?? 94;
    const velNuance = humanize ? this.nextHumanizeSigned() * 5 : 0;
    const effectiveVel = Math.max(24, Math.min(127, Math.round(baseVel + velNuance)));
    const velGainScale = 0.72 + (effectiveVel / 127) * 0.34;
    const detuneCents = humanize ? this.nextHumanizeSigned() * 2.2 : 0;

    if (!this.bank) {
      void this.ensureLoaded(ctx, tone);
      playReferenceTone(ctx, midiToFreq(midi), durationSec, volume * 0.65, whenSec);
      return;
    }

    const preset = getTonePresetNumber(tone);
    const zones = findZonesForMidi(this.bank, preset, midi, 0, effectiveVel);
    if (zones.length === 0) {
      playReferenceTone(ctx, midiToFreq(midi), durationSec, volume * 0.65, whenSec);
      return;
    }

    const busGraph = this.mixerBus.getGraph(ctx);
    const destNode = busGraph.getInputForTone(tone);
    const panOffset = options.panOffset ?? computeStringStereoSpread(midi);
    const toneTrim =
      tone === 'overdrive' ? 0.64 : tone === 'steel' ? 0.92 : tone === 'nylon' ? 0.82 : 0.76;
    const perZoneVol = (toneTrim * volume * velGainScale) / Math.sqrt(zones.length);

    let triggeredAny = false;
    for (const zone of zones) {
      const buffer = this.getOrDecodeSample(ctx, zone.sampleId);
      if (!buffer) continue;
      this.triggerZone(
        ctx,
        zone,
        buffer,
        midi,
        whenSec,
        durationSec,
        perZoneVol,
        destNode,
        panOffset,
        false,
        detuneCents,
      );
      triggeredAny = true;
    }

    if (!triggeredAny) {
      playReferenceTone(ctx, midiToFreq(midi), Math.min(0.65, durationSec), volume * 0.5, whenSec);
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

    const zones = findZonesForMidi(this.bank, 0, drumMidi, 128, 96);
    if (zones.length === 0) return false;

    const when = Math.max(whenSec ?? ctx.currentTime + 0.004, ctx.currentTime);
    const busGraph = this.mixerBus.getGraph(ctx);
    const perZoneVol = (volume * 0.72) / Math.sqrt(zones.length);

    let triggered = false;
    for (const zone of zones) {
      const buffer = this.getOrDecodeSample(ctx, zone.sampleId);
      if (!buffer) continue;
      this.triggerZone(
        ctx,
        zone,
        buffer,
        drumMidi,
        when,
        0.5,
        perZoneVol,
        busGraph.drumIn,
        0,
        true,
        0,
      );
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
    const baseStagger = options.strumStaggerSec ?? 0.019;
    const baseWhen = Math.max(options.whenSec ?? ctx.currentTime + 0.005, ctx.currentTime);
    const baseVel = options.velocity ?? 92;
    const humanize = options.humanize !== false;

    // Conservative polyphonic headroom so full 6-string chords stay crystal clean
    const polyScale = Math.min(0.76, 1.95 / Math.max(2.6, ordered.length));
    const perNoteVol = (options.volume ?? 0.72) * polyScale;

    let offsetSec = 0;
    ordered.forEach((midi, idx) => {
      if (idx > 0) {
        const accel = 1 - Math.min(0.16, idx * 0.025);
        const jitter = humanize ? this.nextHumanizeSigned() * 0.0025 : 0;
        offsetSec += Math.max(0.012, baseStagger * accel + jitter);
      }
      // Subtle bass-to-treble velocity taper (richer root string, balanced high strings)
      const strPos = idx / Math.max(1, ordered.length - 1);
      const taper = options.strumDir === 'up' ? 0.92 + strPos * 0.08 : 1.04 - strPos * 0.14;
      const noteVel = Math.max(40, Math.min(122, Math.round(baseVel * taper)));

      this.scheduleNote(ctx, midi, {
        ...options,
        volume: perNoteVol,
        velocity: noteVel,
        whenSec: baseWhen + offsetSec,
      });
    });
  }
}

export const realGuitarPlayer = new RealGuitarPlayer();
