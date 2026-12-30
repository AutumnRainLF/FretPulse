export function computeRmsAndPeak(samples: ArrayLike<number>): { rms: number; peak: number } {
  const n = samples.length;
  if (n === 0) return { rms: 0, peak: 0 };

  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < n; i += 1) {
    const v = samples[i];
    sumSq += v * v;
    const absV = v < 0 ? -v : v;
    if (absV > peak) peak = absV;
  }
  return { rms: Math.sqrt(sumSq / n), peak };
}

export function rmsToDbFs(rms: number): number {
  const db = 20 * Math.log10(Math.max(rms, 1e-6));
  return Math.max(-96, Math.min(0, db));
}

export function dbFsToRms(dbFs: number): number {
  return Math.pow(10, dbFs / 20);
}

/**
 * Removes mean DC bias from a frame into `out` (or a newly allocated Float32Array).
 */
export function removeDcOffset(input: Float32Array, out?: Float32Array): Float32Array {
  const n = input.length;
  const target = out && out.length === n ? out : new Float32Array(n);
  if (n === 0) return target;

  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    sum += input[i];
  }
  const mean = sum / n;
  for (let i = 0; i < n; i += 1) {
    target[i] = input[i] - mean;
  }
  return target;
}

export interface AdaptiveNoiseGateOptions {
  minGateRms?: number;
  noiseMultiplier?: number;
  floorAlpha?: number;
  manualGateRms?: number | null;
}

export interface NoiseGateResult {
  isSilent: boolean;
  thresholdRms: number;
  noiseFloorRms: number;
  dbFs: number;
}

/**
 * Tracks ambient room noise floor during quiet frames and gates out non-musical background hum.
 */
export class AdaptiveNoiseGate {
  private readonly minGateRms: number;
  private readonly noiseMultiplier: number;
  private readonly floorAlpha: number;
  private manualGateRms: number | null;
  private noiseFloorRms: number;

  constructor(options: AdaptiveNoiseGateOptions = {}) {
    this.minGateRms = options.minGateRms ?? 0.008;
    this.noiseMultiplier = options.noiseMultiplier ?? 3.0;
    this.floorAlpha = options.floorAlpha ?? 0.04;
    this.manualGateRms = options.manualGateRms ?? null;
    this.noiseFloorRms = this.minGateRms / this.noiseMultiplier;
  }

  evaluate(rms: number): NoiseGateResult {
    const adaptiveThreshold = Math.max(this.minGateRms, this.noiseFloorRms * this.noiseMultiplier);
    const thresholdRms = this.manualGateRms !== null ? this.manualGateRms : adaptiveThreshold;

    // Only adapt the noise floor when the signal is near or below the quiet threshold
    // so sustained guitar notes never inflate the ambient floor estimate.
    if (rms <= adaptiveThreshold * 1.15) {
      this.noiseFloorRms =
        this.noiseFloorRms * (1 - this.floorAlpha) + Math.max(rms, 1e-5) * this.floorAlpha;
    }

    return {
      isSilent: rms < thresholdRms,
      thresholdRms,
      noiseFloorRms: this.noiseFloorRms,
      dbFs: rmsToDbFs(rms),
    };
  }

  setManualGateRms(rms: number | null): void {
    this.manualGateRms = rms === null ? null : Math.max(0.001, rms);
  }

  getNoiseFloorRms(): number {
    return this.noiseFloorRms;
  }

  reset(): void {
    this.noiseFloorRms = this.minGateRms / this.noiseMultiplier;
  }
}
