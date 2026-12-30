import { scheduleClick } from './clickSynth';
import type { RawAudioFrame } from './micCapture';

export interface CalibrationBeatResult {
  beatIndex: number;
  expectedTimeSec: number;
  detectedTimeSec: number | null;
  deltaMs: number | null;
}

export interface CalibrationSummary {
  offsetMs: number;
  jitterMs: number;
  usedCount: number;
  discardedCount: number;
  totalMeasured: number;
  quality: 'excellent' | 'good' | 'noisy';
}

export interface CalibrationCallbacks {
  onBeatProgress?: (currentBeat: number, totalBeats: number, isCountIn: boolean) => void;
  onSampleCaptured?: (result: CalibrationBeatResult) => void;
  onComplete?: (summary: CalibrationSummary | null, beats: CalibrationBeatResult[]) => void;
}

export const CALIBRATION_BPM = 100;
export const CALIBRATION_BEAT_INTERVAL_SEC = 60 / CALIBRATION_BPM; // 0.6s
export const CALIBRATION_COUNT_IN_BEATS = 2;
export const CALIBRATION_MEASURED_BEATS = 6;
export const CALIBRATION_TOTAL_BEATS = CALIBRATION_COUNT_IN_BEATS + CALIBRATION_MEASURED_BEATS;

function median(sorted: readonly number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function stdDev(values: readonly number[]): number {
  if (values.length <= 1) return 0;
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Matches a detected transient onset timestamp to the closest expected calibration beat
 * within [-windowBeforeMs, +windowAfterMs].
 */
export function matchOnsetToBeat(
  onsetTimeSec: number,
  beatTimesSec: readonly number[],
  windowBeforeMs = 150,
  windowAfterMs = 240,
): { beatIndex: number; deltaMs: number } | null {
  let bestIndex = -1;
  let bestDeltaMs = Number.POSITIVE_INFINITY;

  for (let i = 0; i < beatTimesSec.length; i += 1) {
    const deltaMs = (onsetTimeSec - beatTimesSec[i]) * 1000;
    if (deltaMs < -windowBeforeMs || deltaMs > windowAfterMs) continue;
    if (Math.abs(deltaMs) < Math.abs(bestDeltaMs)) {
      bestDeltaMs = deltaMs;
      bestIndex = i;
    }
  }

  if (bestIndex < 0) return null;
  return { beatIndex: bestIndex, deltaMs: bestDeltaMs };
}

/**
 * Computes robust latency offset using median + MAD outlier rejection.
 * Requires at least 3 measured onset deltas.
 */
export function computeCalibratedOffset(
  deltasMs: readonly number[],
  totalMeasured: number = CALIBRATION_MEASURED_BEATS,
): CalibrationSummary | null {
  const finite = deltasMs.filter((d) => Number.isFinite(d) && d >= -150 && d <= 260);
  if (finite.length < 3) {
    return null;
  }

  const sorted = [...finite].sort((a, b) => a - b);
  const med = median(sorted);
  const absDevs = sorted.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
  const mad = 1.4826 * median(absDevs);
  const maxDev = Math.max(25, 2.5 * mad);

  const inliers = finite.filter((v) => Math.abs(v - med) <= maxDev).sort((a, b) => a - b);
  if (inliers.length < 3) {
    return null;
  }

  const offsetMs = Math.round(median(inliers));
  const jitterMs = Math.round(stdDev(inliers) * 10) / 10;
  const discardedCount = deltasMs.length - inliers.length;

  let quality: CalibrationSummary['quality'] = 'noisy';
  if (jitterMs <= 12) quality = 'excellent';
  else if (jitterMs <= 25) quality = 'good';

  return {
    offsetMs,
    jitterMs,
    usedCount: inliers.length,
    discardedCount,
    totalMeasured,
    quality,
  };
}

/**
 * Schedules an 8-beat click track (2 count-in + 6 measured) and listens for transient onsets
 * (plucking a muted string or clapping near the mic on every beat).
 */
export class CalibrationSession {
  private measuredBeatTimesSec: number[] = [];
  private results: CalibrationBeatResult[] = [];
  private timerIds: number[] = [];
  private active = false;
  private prevRms = 0;
  private lastOnsetTimeSec = -10;
  private callbacks: CalibrationCallbacks = {};
  private minThresholdRms = 0.02;

  start(ctx: AudioContext, callbacks: CalibrationCallbacks, minThresholdRms = 0.02): void {
    this.cancel();
    this.callbacks = callbacks;
    this.minThresholdRms = Math.max(0.012, minThresholdRms * 1.5);
    this.active = true;
    this.prevRms = 0;
    this.lastOnsetTimeSec = -10;

    const firstBeatSec = ctx.currentTime + 0.35;
    this.measuredBeatTimesSec = [];
    this.results = [];

    for (let i = 0; i < CALIBRATION_TOTAL_BEATS; i += 1) {
      const beatSec = firstBeatSec + i * CALIBRATION_BEAT_INTERVAL_SEC;
      const isCountIn = i < CALIBRATION_COUNT_IN_BEATS;
      scheduleClick(ctx, beatSec, i === 0 || i === CALIBRATION_COUNT_IN_BEATS);

      if (!isCountIn) {
        const measuredIdx = i - CALIBRATION_COUNT_IN_BEATS;
        this.measuredBeatTimesSec.push(beatSec);
        this.results.push({
          beatIndex: measuredIdx,
          expectedTimeSec: beatSec,
          detectedTimeSec: null,
          deltaMs: null,
        });
      }

      const delayMs = Math.max(0, (beatSec - ctx.currentTime) * 1000);
      const id = window.setTimeout(() => {
        if (!this.active) return;
        this.callbacks.onBeatProgress?.(i + 1, CALIBRATION_TOTAL_BEATS, isCountIn);
      }, delayMs);
      this.timerIds.push(id);
    }

    const finishAtSec = firstBeatSec + CALIBRATION_TOTAL_BEATS * CALIBRATION_BEAT_INTERVAL_SEC + 0.3;
    const finishDelayMs = Math.max(0, (finishAtSec - ctx.currentTime) * 1000);
    const finishId = window.setTimeout(() => {
      if (!this.active) return;
      this.active = false;
      const deltas = this.results
        .map((r) => r.deltaMs)
        .filter((d): d is number => d !== null);
      const summary = computeCalibratedOffset(deltas, CALIBRATION_MEASURED_BEATS);
      this.callbacks.onComplete?.(summary, [...this.results]);
    }, finishDelayMs);
    this.timerIds.push(finishId);
  }

  feedFrame(frame: RawAudioFrame): void {
    if (!this.active) return;

    const rms = frame.rms;
    const refractorySec = 0.22;
    const isTransient =
      rms >= this.minThresholdRms &&
      rms > this.prevRms * 1.65 &&
      frame.audioTimeSec - this.lastOnsetTimeSec >= refractorySec;

    this.prevRms = rms;

    if (!isTransient) return;

    const match = matchOnsetToBeat(frame.audioTimeSec, this.measuredBeatTimesSec);
    if (!match) return;

    const target = this.results[match.beatIndex];
    if (!target || target.detectedTimeSec !== null) return;

    this.lastOnsetTimeSec = frame.audioTimeSec;
    target.detectedTimeSec = frame.audioTimeSec;
    target.deltaMs = Math.round(match.deltaMs * 10) / 10;
    this.callbacks.onSampleCaptured?.({ ...target });
  }

  cancel(): void {
    this.active = false;
    for (const id of this.timerIds) {
      window.clearTimeout(id);
    }
    this.timerIds = [];
  }

  isActive(): boolean {
    return this.active;
  }
}
