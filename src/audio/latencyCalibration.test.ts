import { describe, expect, it } from 'vitest';
import { computeCalibratedOffset, matchOnsetToBeat } from './latencyCalibration';

describe('latencyCalibration', () => {
  it('computes median offset and excellent quality for a tight cluster', () => {
    const summary = computeCalibratedOffset([42, 45, 44, 46, 43], 6);
    expect(summary).not.toBeNull();
    expect(summary!.offsetMs).toBe(44);
    expect(summary!.discardedCount).toBe(0);
    expect(summary!.usedCount).toBe(5);
    expect(summary!.quality).toBe('excellent');
  });

  it('rejects outlier taps using MAD filtering', () => {
    const summary = computeCalibratedOffset([42, 45, 44, 46, 195, 43], 6);
    expect(summary).not.toBeNull();
    expect(summary!.offsetMs).toBe(44);
    expect(summary!.discardedCount).toBe(1);
    expect(summary!.usedCount).toBe(5);
    expect(summary!.quality).toBe('excellent');
  });

  it('returns null when fewer than 3 valid samples exist', () => {
    expect(computeCalibratedOffset([40, 42], 6)).toBeNull();
    expect(computeCalibratedOffset([], 6)).toBeNull();
    expect(computeCalibratedOffset([-300, 400, 45, 48], 6)).toBeNull();
  });

  it('matches transient onsets to the closest beat within tolerance window', () => {
    const beats = [1.0, 1.6, 2.2, 2.8];
    expect(matchOnsetToBeat(1.045, beats)).toEqual({
      beatIndex: 0,
      deltaMs: expect.closeTo(45, 4),
    });
    expect(matchOnsetToBeat(2.15, beats)).toEqual({
      beatIndex: 2,
      deltaMs: expect.closeTo(-50, 4),
    });
    expect(matchOnsetToBeat(0.5, beats)).toBeNull();
  });
});
