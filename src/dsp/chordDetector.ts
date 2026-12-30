import { parseChordSymbol } from '../chart/chordDictionary';
import { DEFAULT_A4_HZ } from './musicTheory';
import { computeRmsAndPeak } from './preprocess';
import type { ChordEstimate } from './types';

export const CORE_CHORD_NAMES = [
  'C',
  'G',
  'D',
  'A',
  'E',
  'F',
  'Am',
  'Em',
  'Dm',
  'Bm',
  'G7',
  'E7',
  'A7',
  'D7',
  'C7',
  'Am7',
  'Em7',
  'Dm7',
  'E5',
  'A5',
  'D5',
  'G5',
  'C5',
  'F5',
  'B5',
] as const;

const MIN_CHORD_MIDI = 40; // E2 (~82.4 Hz)
const MAX_CHORD_MIDI = 76; // E5 (~659.3 Hz)
const BASS_MAX_MIDI = 50; // D3 (~146.8 Hz) — covers 6th/5th/open-4th guitar bass strings

export interface ChordTemplate {
  name: string;
  rootPc: number;
  noteCount: number;
  pcSet: Set<number>;
  vector: Float32Array;
}

export interface GuitarChordDetectorOptions {
  fftSize?: number;
  sampleRate?: number;
  a4Hz?: number;
  minRms?: number;
  minConfidence?: number;
  evalHop?: number;
  smoothingAlpha?: number;
  chordNames?: readonly string[];
}

function normalizeL2(vec: Float32Array): Float32Array {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i += 1) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 1e-8) {
    for (let i = 0; i < vec.length; i += 1) {
      vec[i] /= norm;
    }
  }
  return vec;
}

function buildChordTemplate(name: string): ChordTemplate | null {
  const parsed = parseChordSymbol(name);
  if (!parsed) return null;

  const vec = new Float32Array(12);
  const pcSet = new Set<number>();

  // Weight chord tones by perceptual salience on guitar (root & third separate major/minor).
  for (let i = 0; i < parsed.intervals.length; i += 1) {
    const iv = parsed.intervals[i];
    const pc = (parsed.rootPc + iv) % 12;
    pcSet.add(pc);
    let weight = 0.72;
    if (iv === 0) weight = 1.0;
    else if (iv === 3 || iv === 4) weight = 0.95;
    else if (iv === 7) weight = 0.72;
    else if (iv === 10 || iv === 11) weight = 0.65;
    if (weight > vec[pc]) vec[pc] = weight;
  }

  normalizeL2(vec);
  return {
    name: parsed.normalizedName,
    rootPc: parsed.rootPc,
    noteCount: pcSet.size,
    pcSet,
    vector: vec,
  };
}

/**
 * Exact Hann-windowed semitone DFT chromagram (E2..E5) with mild 2nd/3rd harmonic bleed suppression
 * and steeply weighted bass chroma (E2..D3). Eliminates low-frequency bin-smearing caused by
 * raw 4096-point FFT spacing (11.7 Hz/bin at 48 kHz).
 */
export function extractChroma(
  samples: Float32Array,
  sampleRate: number,
  a4Hz: number = DEFAULT_A4_HZ,
): { chroma: Float32Array; bassChroma: Float32Array } {
  const n = samples.length;
  const windowed = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    windowed[i] = samples[i] * w;
  }

  const noteMag = new Float32Array(MAX_CHORD_MIDI + 1);
  const scale = 2 / n;

  for (let midi = MIN_CHORD_MIDI; midi <= MAX_CHORD_MIDI; midi += 1) {
    const freqHz = a4Hz * Math.pow(2, (midi - 69) / 12);
    const omega = (2 * Math.PI * freqHz) / sampleRate;
    let re = 0;
    let im = 0;
    for (let i = 0; i < n; i += 1) {
      const ang = omega * i;
      const x = windowed[i];
      re += x * Math.cos(ang);
      im += x * Math.sin(ang);
    }
    noteMag[midi] = Math.hypot(re, im) * scale;
  }

  return noteMagnitudesToChroma(noteMag);
}

function noteMagnitudesToChroma(noteMag: Float32Array): {
  chroma: Float32Array;
  bassChroma: Float32Array;
} {
  const chroma = new Float32Array(12);
  const bassChroma = new Float32Array(12);

  for (let midi = MIN_CHORD_MIDI; midi <= MAX_CHORD_MIDI; midi += 1) {
    let mag = noteMag[midi];
    // Mildly suppress 3rd-harmonic (octave+fifth, +19 semitones) and 2nd-harmonic (+12) bleed.
    if (midi - 19 >= MIN_CHORD_MIDI) {
      mag = Math.max(0, mag - 0.18 * noteMag[midi - 19]);
    }
    if (midi - 12 >= MIN_CHORD_MIDI) {
      mag = Math.max(0, mag - 0.12 * noteMag[midi - 12]);
    }
    const power = mag * mag;
    const pc = midi % 12;
    chroma[pc] += power;

    if (midi <= BASS_MAX_MIDI) {
      const bassWeight = Math.exp(-0.08 * (midi - MIN_CHORD_MIDI));
      bassChroma[pc] += power * bassWeight;
    }
  }

  for (let pc = 0; pc < 12; pc += 1) {
    chroma[pc] = Math.sqrt(chroma[pc]);
    bassChroma[pc] = Math.sqrt(bassChroma[pc]);
  }

  normalizeL2(chroma);
  normalizeL2(bassChroma);
  return { chroma, bassChroma };
}

export class GuitarChordDetector {
  private readonly windowSize: number;
  private readonly ring: Float32Array;
  private readonly hann: Float32Array;
  private templates: ChordTemplate[];
  private readonly evalHop: number;
  private readonly smoothingAlpha: number;
  private readonly minConfidence: number;
  private minRms: number;
  private a4Hz: number;

  // Cached cos/sin basis tables keyed by sampleRate & a4Hz for ultra-fast streaming evaluation.
  private cachedSampleRate = 0;
  private cachedA4Hz = 0;
  private cosBasis: Float32Array[] = [];
  private sinBasis: Float32Array[] = [];

  private writeIndex = 0;
  private samplesSinceEval = 0;
  private totalSamples = 0;
  private hasSmooth = false;
  private smoothChroma = new Float32Array(12);
  private smoothBass = new Float32Array(12);
  private lastEstimate: ChordEstimate | null = null;
  private readonly noteMagScratch = new Float32Array(MAX_CHORD_MIDI + 1);
  private readonly orderedScratch: Float32Array;
  private readonly windowedScratch: Float32Array;

  constructor(options: GuitarChordDetectorOptions = {}) {
    this.windowSize = options.fftSize ?? 4096;
    this.ring = new Float32Array(this.windowSize);
    this.hann = new Float32Array(this.windowSize);
    this.orderedScratch = new Float32Array(this.windowSize);
    this.windowedScratch = new Float32Array(this.windowSize);

    for (let i = 0; i < this.windowSize; i += 1) {
      this.hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (this.windowSize - 1)));
    }

    this.a4Hz = options.a4Hz ?? DEFAULT_A4_HZ;
    this.minRms = options.minRms ?? 0.01;
    this.minConfidence = options.minConfidence ?? 0.54;
    this.evalHop = Math.max(128, options.evalHop ?? 512);
    this.smoothingAlpha = options.smoothingAlpha ?? 0.45;

    this.templates = [];
    this.setChordNames(options.chordNames ?? CORE_CHORD_NAMES);

    if (options.sampleRate) {
      this.ensureBasis(options.sampleRate);
    }
  }

  setChordNames(names: readonly string[]): void {
    const seen = new Set<string>();
    const built: ChordTemplate[] = [];
    for (const raw of names) {
      const tmpl = buildChordTemplate(raw);
      if (!tmpl || seen.has(tmpl.name)) continue;
      seen.add(tmpl.name);
      built.push(tmpl);
    }
    this.templates = built;
  }

  private ensureBasis(sampleRate: number): void {
    if (this.cachedSampleRate === sampleRate && this.cachedA4Hz === this.a4Hz) {
      return;
    }
    this.cachedSampleRate = sampleRate;
    this.cachedA4Hz = this.a4Hz;
    this.cosBasis = [];
    this.sinBasis = [];
    const n = this.windowSize;

    for (let midi = MIN_CHORD_MIDI; midi <= MAX_CHORD_MIDI; midi += 1) {
      const freqHz = this.a4Hz * Math.pow(2, (midi - 69) / 12);
      const omega = (2 * Math.PI * freqHz) / sampleRate;
      const cosArr = new Float32Array(n);
      const sinArr = new Float32Array(n);
      for (let i = 0; i < n; i += 1) {
        const ang = omega * i;
        cosArr[i] = Math.cos(ang);
        sinArr[i] = Math.sin(ang);
      }
      this.cosBasis.push(cosArr);
      this.sinBasis.push(sinArr);
    }
  }

  private computeChromaFast(
    samples: Float32Array,
    sampleRate: number,
  ): { chroma: Float32Array; bassChroma: Float32Array } {
    this.ensureBasis(sampleRate);
    const n = this.windowSize;
    const w = this.windowedScratch;
    const hann = this.hann;
    const srcLen = Math.min(n, samples.length);
    const padStart = n - srcLen;

    for (let i = 0; i < n; i += 1) {
      const x = i < padStart ? 0 : samples[i - padStart];
      w[i] = x * hann[i];
    }

    const scaleFull = 2 / n;
    const noteMag = this.noteMagScratch;
    noteMag.fill(0);

    for (let idx = 0; idx <= MAX_CHORD_MIDI - MIN_CHORD_MIDI; idx += 1) {
      const midi = MIN_CHORD_MIDI + idx;
      // Full 4096-sample Hann window preserves sharp semitone resolution across E2..E5
      const cosArr = this.cosBasis[idx];
      const sinArr = this.sinBasis[idx];
      let re = 0;
      let im = 0;
      for (let i = 0; i < n; i += 1) {
        const x = w[i];
        re += x * cosArr[i];
        im += x * sinArr[i];
      }
      noteMag[midi] = Math.hypot(re, im) * scaleFull;
    }

    return noteMagnitudesToChroma(noteMag);
  }

  private evaluateChroma(
    chroma: Float32Array,
    bassChroma: Float32Array,
    alphaOverride?: number,
  ): ChordEstimate | null {
    if (!this.hasSmooth) {
      this.smoothChroma.set(chroma);
      this.smoothBass.set(bassChroma);
      this.hasSmooth = true;
    } else {
      const a = alphaOverride ?? this.smoothingAlpha;
      for (let i = 0; i < 12; i += 1) {
        this.smoothChroma[i] = this.smoothChroma[i] * (1 - a) + chroma[i] * a;
        this.smoothBass[i] = this.smoothBass[i] * (1 - a) + bassChroma[i] * a;
      }
      normalizeL2(this.smoothChroma);
      normalizeL2(this.smoothBass);
    }

    const scored: Array<{ chordName: string; rootPc: number; score: number }> = [];

    for (const tmpl of this.templates) {
      let cosSim = 0;
      let nonChordEnergy = 0;
      for (let pc = 0; pc < 12; pc += 1) {
        cosSim += this.smoothChroma[pc] * tmpl.vector[pc];
        if (!tmpl.pcSet.has(pc)) {
          nonChordEnergy += this.smoothChroma[pc] * this.smoothChroma[pc];
        }
      }

      const bassRoot = this.smoothBass[tmpl.rootPc];
      const parsimonyPenalty =
        tmpl.noteCount >= 4 ? 0.035 : tmpl.noteCount === 2 ? 0.065 : 0;
      const rawScore = cosSim * 0.88 + 0.22 * bassRoot - 0.1 * nonChordEnergy - parsimonyPenalty;
      const score = Math.max(0, Math.min(1, rawScore));

      scored.push({
        chordName: tmpl.name,
        rootPc: tmpl.rootPc,
        score,
      });
    }

    scored.sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (!best || best.score < this.minConfidence) {
      return null;
    }

    return {
      chordName: best.chordName,
      rootPc: best.rootPc,
      confidence: Math.round(best.score * 1000) / 1000,
      candidates: scored.slice(0, 3).map((c) => ({
        chordName: c.chordName,
        score: Math.round(c.score * 1000) / 1000,
      })),
    };
  }

  detectBuffer(
    samples: Float32Array,
    sampleRate: number,
    precomputedRms?: number,
  ): ChordEstimate | null {
    const rms = precomputedRms ?? computeRmsAndPeak(samples).rms;
    if (rms < this.minRms) {
      return null;
    }
    const { chroma, bassChroma } = this.computeChromaFast(samples, sampleRate);
    const est = this.evaluateChroma(chroma, bassChroma);
    this.lastEstimate = est;
    return est;
  }

  pushFrame(
    samples: Float32Array,
    hopSize: number,
    sampleRate: number,
    rms: number,
    hasOnset = false,
  ): ChordEstimate | null {
    const n = this.windowSize;
    const take = Math.min(samples.length, Math.max(1, hopSize));
    const startIdx = samples.length - take;

    for (let i = 0; i < take; i += 1) {
      this.ring[this.writeIndex] = samples[startIdx + i];
      this.writeIndex += 1;
      if (this.writeIndex >= n) this.writeIndex = 0;
    }

    this.totalSamples += take;
    this.samplesSinceEval += take;

    if (rms < this.minRms) {
      // Clear stale chord spectrum on silence so the next strum snaps cleanly with zero bleed
      this.hasSmooth = false;
      this.smoothChroma.fill(0);
      this.smoothBass.fill(0);
      this.lastEstimate = null;
      return null;
    }

    const shouldEval =
      this.totalSamples >= n && (hasOnset || this.samplesSinceEval >= this.evalHop);

    if (shouldEval) {
      this.samplesSinceEval = 0;
      const ordered = this.orderedScratch;
      const start = this.writeIndex;
      for (let i = 0; i < n; i += 1) {
        const idx = start + i;
        ordered[i] = this.ring[idx >= n ? idx - n : idx];
      }
      const { chroma, bassChroma } = this.computeChromaFast(ordered, sampleRate);
      // Fast-attack EMA on detected strum onsets so chord changes register without sluggishness
      this.lastEstimate = this.evaluateChroma(chroma, bassChroma, hasOnset ? 0.82 : undefined);
    }

    return this.lastEstimate;
  }

  getLastChroma(): Float32Array {
    return new Float32Array(this.smoothChroma);
  }

  setA4Hz(a4Hz: number): void {
    if (Number.isFinite(a4Hz) && a4Hz >= 415 && a4Hz <= 466) {
      this.a4Hz = a4Hz;
    }
  }

  setMinRms(minRms: number): void {
    this.minRms = Math.max(0.0005, minRms);
  }

  reset(): void {
    this.ring.fill(0);
    this.writeIndex = 0;
    this.samplesSinceEval = 0;
    this.totalSamples = 0;
    this.hasSmooth = false;
    this.smoothChroma.fill(0);
    this.smoothBass.fill(0);
    this.lastEstimate = null;
  }
}
