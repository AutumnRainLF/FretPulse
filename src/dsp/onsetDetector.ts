import { RealFft } from './fft';
import { computeRmsAndPeak } from './preprocess';
import type { OnsetEvent } from './types';

export interface PluckOnsetDetectorOptions {
  fftSize?: number;
  minRms?: number;
  sensitivity?: number;
  refractoryMs?: number;
  historySize?: number;
  minScore?: number;
}

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Guitar pluck onset detector combining Spectral Flux, High-Frequency Content (HFC) delta,
 * and RMS envelope delta with an adaptive median threshold and refractory lockout window.
 */
export class PluckOnsetDetector {
  private readonly fft: RealFft;
  private readonly prevMag: Float32Array;
  private readonly historySize: number;
  private readonly sensitivity: number;
  private readonly refractorySec: number;
  private readonly minScore: number;
  private minRms: number;

  private prevHfc = 0;
  private prevRms = 0;
  private hasPrevFrame = false;
  private lastOnsetTimeSec = -10;
  private scoreHistory: number[] = [];

  constructor(options: PluckOnsetDetectorOptions = {}) {
    const fftSize = options.fftSize ?? 1024;
    this.fft = new RealFft(fftSize);
    this.prevMag = new Float32Array(fftSize >> 1);
    this.minRms = options.minRms ?? 0.01;
    this.sensitivity = options.sensitivity ?? 1.55;
    this.refractorySec = (options.refractoryMs ?? 60) / 1000;
    this.historySize = Math.max(4, options.historySize ?? 12);
    this.minScore = options.minScore ?? 0.08;
  }

  detect(
    samples: Float32Array,
    audioTimeSec: number,
    precomputedRms?: number,
  ): OnsetEvent | null {
    const rms =
      precomputedRms ??
      computeRmsAndPeak(
        samples.length > this.fft.size ? samples.subarray(samples.length - this.fft.size) : samples,
      ).rms;

    const mag = this.fft.computeMagnitudeSpectrum(samples);
    const bins = mag.length;

    let flux = 0;
    let hfc = 0;
    if (this.hasPrevFrame) {
      for (let k = 1; k < bins; k += 1) {
        const diff = mag[k] - this.prevMag[k];
        if (diff > 0) flux += diff;
        hfc += (k / bins) * mag[k];
      }
    } else {
      for (let k = 1; k < bins; k += 1) {
        hfc += (k / bins) * mag[k];
      }
    }

    const hfcDelta = this.hasPrevFrame ? Math.max(0, hfc - this.prevHfc) : 0;
    const rmsDelta = this.hasPrevFrame ? Math.max(0, rms - this.prevRms) : 0;

    // Normalize magnitudes into comparable ranges for weighted combination
    const normFlux = flux / 4.0;
    const normHfc = hfcDelta / 2.0;
    const normRms = rmsDelta * 4.0;
    const score = 0.45 * normFlux + 0.35 * normHfc + 0.2 * normRms;

    // Update previous spectrum & envelope
    this.prevMag.set(mag);
    this.prevHfc = hfc;
    this.prevRms = rms;
    this.hasPrevFrame = true;

    const baseline = medianOf(this.scoreHistory);
    const threshold = Math.max(this.minScore, baseline * this.sensitivity + 0.03);

    // Update adaptive history slowly (cap extreme spikes so one loud pluck doesn't blind the next)
    const clippedScore = Math.min(score, Math.max(baseline * 2.0, this.minScore * 1.2));
    this.scoreHistory.push(clippedScore);
    if (this.scoreHistory.length > this.historySize) {
      this.scoreHistory.shift();
    }

    const canTrigger =
      rms >= this.minRms &&
      score >= threshold &&
      audioTimeSec - this.lastOnsetTimeSec >= this.refractorySec;

    if (!canTrigger) {
      return null;
    }

    this.lastOnsetTimeSec = audioTimeSec;
    return {
      strength: score,
      spectralFlux: flux,
      hfc: hfcDelta,
      rmsDelta,
    };
  }

  setMinRms(rms: number): void {
    this.minRms = Math.max(0.001, rms);
  }

  reset(): void {
    this.prevMag.fill(0);
    this.prevHfc = 0;
    this.prevRms = 0;
    this.hasPrevFrame = false;
    this.lastOnsetTimeSec = -10;
    this.scoreHistory = [];
  }
}
