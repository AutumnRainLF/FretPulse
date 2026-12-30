import type { TempoEvent } from './types';

export interface TempoPointInput {
  tick: number;
  bpm: number;
}

export const DEFAULT_BPM = 120;
export const MIN_BPM = 20;
export const MAX_BPM = 300;
export const MIN_SPEED = 0.5;
export const MAX_SPEED = 1.5;

function assertValidPpq(ppq: number): void {
  if (!Number.isFinite(ppq) || ppq <= 0) {
    throw new RangeError(`ppq must be a positive finite number, received ${ppq}`);
  }
}

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) {
    throw new RangeError(`bpm must be a finite number, received ${bpm}`);
  }
  return Math.min(MAX_BPM, Math.max(MIN_BPM, bpm));
}

export function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) {
    throw new RangeError(`speed must be a positive finite number, received ${speed}`);
  }
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed));
}

/**
 * Normalizes raw tempo change points into a sorted, deduplicated TempoEvent list
 * starting at tick 0 with precomputed 1.0x cumulative startMs values.
 */
export function buildTempoMap(ppq: number, points: readonly TempoPointInput[]): TempoEvent[] {
  assertValidPpq(ppq);

  const sorted = points
    .filter((p) => Number.isFinite(p.tick) && p.tick >= 0)
    .map((p) => ({ tick: Math.round(p.tick), bpm: clampBpm(p.bpm) }))
    .sort((a, b) => a.tick - b.tick);

  // Deduplicate same-tick points by keeping the last entry.
  const deduped: TempoPointInput[] = [];
  for (const point of sorted) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.tick === point.tick) {
      prev.bpm = point.bpm;
    } else {
      deduped.push({ ...point });
    }
  }

  if (deduped.length === 0 || deduped[0].tick > 0) {
    deduped.unshift({ tick: 0, bpm: DEFAULT_BPM });
  }

  const events: TempoEvent[] = [];
  let cumulativeMs = 0;

  for (let i = 0; i < deduped.length; i += 1) {
    const curr = deduped[i];
    if (i > 0) {
      const prev = deduped[i - 1];
      const deltaTicks = curr.tick - prev.tick;
      cumulativeMs += (deltaTicks / ppq) * (60000 / prev.bpm);
    }
    events.push({
      tick: curr.tick,
      bpm: curr.bpm,
      startMs: cumulativeMs,
    });
  }

  return events;
}

export function tickToMs(tick: number, ppq: number, tempoMap: readonly TempoEvent[]): number {
  assertValidPpq(ppq);
  if (!Number.isFinite(tick) || tick < 0) {
    throw new RangeError(`tick must be a non-negative finite number, received ${tick}`);
  }
  if (tempoMap.length === 0) {
    return (tick / ppq) * (60000 / DEFAULT_BPM);
  }

  let lo = 0;
  let hi = tempoMap.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tempoMap[mid].tick <= tick) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const seg = tempoMap[lo];
  return seg.startMs + ((tick - seg.tick) / ppq) * (60000 / seg.bpm);
}

export function msToTick(ms: number, ppq: number, tempoMap: readonly TempoEvent[]): number {
  assertValidPpq(ppq);
  if (!Number.isFinite(ms) || ms < 0) {
    throw new RangeError(`ms must be a non-negative finite number, received ${ms}`);
  }
  if (tempoMap.length === 0) {
    return (ms * DEFAULT_BPM * ppq) / 60000;
  }

  let lo = 0;
  let hi = tempoMap.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tempoMap[mid].startMs <= ms) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const seg = tempoMap[lo];
  return seg.tick + ((ms - seg.startMs) * seg.bpm * ppq) / 60000;
}

/** Converts a 1.0x chart timestamp (ms) into real-time playback time under speed multiplier. */
export function scaleMsBySpeed(baseMs: number, speed: number): number {
  if (!Number.isFinite(baseMs) || baseMs < 0) {
    throw new RangeError(`baseMs must be a non-negative finite number, received ${baseMs}`);
  }
  return baseMs / clampSpeed(speed);
}
