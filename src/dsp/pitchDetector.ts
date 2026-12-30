import { PitchDetector } from 'pitchy';
import { DEFAULT_A4_HZ, centsBetween, freqToMidi, midiToNoteName } from './musicTheory';
import { computeRmsAndPeak, removeDcOffset } from './preprocess';
import type { PitchEstimate } from './types';

export interface GuitarPitchDetectorOptions {
  frameSize?: number;
  minFreqHz?: number;
  maxFreqHz?: number;
  clarityThreshold?: number;
  minRms?: number;
  medianWindow?: number;
  a4Hz?: number;
}

function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Real-time single-note guitar pitch detector using MPM (pitchy),
 * DC offset removal, octave-jump glitch protection, and median smoothing.
 */
export class GuitarPitchDetector {
  private readonly frameSize: number;
  private readonly minFreqHz: number;
  private readonly maxFreqHz: number;
  private readonly clarityThreshold: number;
  private readonly medianWindow: number;
  private minRms: number;
  private a4Hz: number;

  private readonly detector: PitchDetector<Float32Array>;
  private readonly cleanBuffer: Float32Array;
  private history: number[] = [];
  private silentStreak = 0;
  private lastAcceptedFreqHz: number | null = null;
  private lastAcceptedRms = 0;
  private pendingOctaveFreqHz: number | null = null;

  constructor(options: GuitarPitchDetectorOptions = {}) {
    this.frameSize = options.frameSize ?? 2048;
    this.minFreqHz = options.minFreqHz ?? 70;
    this.maxFreqHz = options.maxFreqHz ?? 1350;
    this.clarityThreshold = options.clarityThreshold ?? 0.85;
    this.minRms = options.minRms ?? 0.008;
    this.medianWindow = Math.max(1, options.medianWindow ?? 3);
    this.a4Hz = options.a4Hz ?? DEFAULT_A4_HZ;

    this.detector = PitchDetector.forFloat32Array(this.frameSize);
    this.detector.clarityThreshold = 0.8;
    this.detector.minVolumeAbsolute = this.minRms;
    this.cleanBuffer = new Float32Array(this.frameSize);
  }

  detect(samples: Float32Array, sampleRate: number, precomputedRms?: number): PitchEstimate | null {
    if (samples.length !== this.frameSize) {
      throw new RangeError(
        `Expected frame of length ${this.frameSize}, received ${samples.length}`,
      );
    }

    removeDcOffset(samples, this.cleanBuffer);
    const rms = precomputedRms ?? computeRmsAndPeak(this.cleanBuffer).rms;

    if (rms < this.minRms) {
      this.silentStreak += 1;
      if (this.silentStreak >= 3) {
        this.reset();
      }
      return null;
    }

    this.silentStreak = 0;
    const [freqHz, clarity] = this.detector.findPitch(this.cleanBuffer, sampleRate);

    if (
      !Number.isFinite(freqHz) ||
      clarity < this.clarityThreshold ||
      freqHz < this.minFreqHz ||
      freqHz > this.maxFreqHz
    ) {
      return null;
    }

    // Guard against single-frame harmonic octave-doubling/halving glitches during sustain.
    if (this.lastAcceptedFreqHz !== null) {
      const ratio = freqHz / this.lastAcceptedFreqHz;
      const isNearDouble = Math.abs(centsBetween(ratio, 2)) <= 65;
      const isNearHalf = Math.abs(centsBetween(ratio, 0.5)) <= 65;
      const isSoftSustain = this.lastAcceptedRms > 0 && rms / this.lastAcceptedRms < 1.8;

      if ((isNearDouble || isNearHalf) && isSoftSustain) {
        if (
          this.pendingOctaveFreqHz !== null &&
          Math.abs(centsBetween(freqHz, this.pendingOctaveFreqHz)) <= 50
        ) {
          // Confirmed on 2 consecutive frames: accept the octave transition.
          this.history = [];
          this.pendingOctaveFreqHz = null;
        } else {
          this.pendingOctaveFreqHz = freqHz;
          return this.buildEstimate(medianOf(this.history), clarity);
        }
      } else {
        this.pendingOctaveFreqHz = null;
      }
    }

    this.lastAcceptedFreqHz = freqHz;
    this.lastAcceptedRms = rms;
    this.history.push(freqHz);
    if (this.history.length > this.medianWindow) {
      this.history.shift();
    }

    const stableFreqHz = medianOf(this.history);
    return this.buildEstimate(stableFreqHz, clarity);
  }

  private buildEstimate(freqHz: number, clarity: number): PitchEstimate {
    const midiFloat = freqToMidi(freqHz, this.a4Hz);
    return {
      freqHz,
      clarity,
      midiFloat,
      noteName: midiToNoteName(midiFloat),
    };
  }

  setA4Hz(a4Hz: number): void {
    if (Number.isFinite(a4Hz) && a4Hz >= 415 && a4Hz <= 466) {
      this.a4Hz = a4Hz;
    }
  }

  setMinRms(minRms: number): void {
    this.minRms = Math.max(0.0005, minRms);
    this.detector.minVolumeAbsolute = this.minRms;
  }

  reset(): void {
    this.history = [];
    this.silentStreak = 0;
    this.lastAcceptedFreqHz = null;
    this.lastAcceptedRms = 0;
    this.pendingOctaveFreqHz = null;
  }
}
