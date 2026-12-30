import { describe, expect, it } from 'vitest';
import { STANDARD_TUNING_MIDI } from '../dsp/musicTheory';
import { optimizeFingering } from './fingeringOptimizer';

describe('optimizeFingering', () => {
  it('assigns open strings 6..1 for standard EADGBE pitches', () => {
    const res = optimizeFingering([...STANDARD_TUNING_MIDI]);
    expect(res.map((r) => [r.string, r.fret])).toEqual([
      [6, 0],
      [5, 0],
      [4, 0],
      [3, 0],
      [2, 0],
      [1, 0],
    ]);
  });

  it('keeps a C major scale in low open position with minimal fret jumps', () => {
    // C3 D3 E3 F3 G3 A3 B3 C4
    const scale = [48, 50, 52, 53, 55, 57, 59, 60];
    const res = optimizeFingering(scale);
    expect(res).toHaveLength(scale.length);
    for (let i = 0; i < res.length; i += 1) {
      expect(res[i].midi).toBe(scale[i]);
      expect(res[i].fret).toBeLessThanOrEqual(5);
      // Verify tuning + fret = midi
      expect(STANDARD_TUNING_MIDI[6 - res[i].string] + res[i].fret).toBe(scale[i]);
    }
  });

  it('folds out-of-range MIDI pitches gracefully into guitar range', () => {
    const res = optimizeFingering([24, 108]);
    expect(res).toHaveLength(2);
    expect(res[0].midi).toBeGreaterThanOrEqual(40);
    expect(res[1].midi).toBeLessThanOrEqual(84);
  });
});
