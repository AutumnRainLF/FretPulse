import { describe, expect, it } from 'vitest';
import { buildTempoMap, msToTick, scaleMsBySpeed, tickToMs } from './tempoMap';

describe('tempoMap', () => {
  const ppq = 960;

  it('converts ticks to ms accurately at constant 120 BPM', () => {
    const map = buildTempoMap(ppq, [{ tick: 0, bpm: 120 }]);
    expect(map).toEqual([{ tick: 0, bpm: 120, startMs: 0 }]);
    expect(tickToMs(960, ppq, map)).toBeCloseTo(500, 6);
    expect(tickToMs(3840, ppq, map)).toBeCloseTo(2000, 6);
  });

  it('handles mid-song tempo changes, cross-tempo durations, and round-trips', () => {
    const map = buildTempoMap(ppq, [
      { tick: 1920, bpm: 130 },
      { tick: 0, bpm: 100 },
    ]);

    // First 2 quarter notes at 100 BPM = 1200 ms
    expect(map[0]).toEqual({ tick: 0, bpm: 100, startMs: 0 });
    expect(map[1].tick).toBe(1920);
    expect(map[1].bpm).toBe(130);
    expect(map[1].startMs).toBeCloseTo(1200, 6);

    // Next quarter note at 130 BPM = 60000 / 130 ms
    const at2880 = tickToMs(2880, ppq, map);
    expect(at2880).toBeCloseTo(1200 + 60000 / 130, 6);

    // Cross-tempo duration from tick 1440 (beat 1.5) to tick 2400 (beat 2.5)
    const crossDuration = tickToMs(2400, ppq, map) - tickToMs(1440, ppq, map);
    const expectedCross = 300 + 30000 / 130;
    expect(crossDuration).toBeCloseTo(expectedCross, 6);

    // Round-trip msToTick(tickToMs(t))
    for (const tick of [0, 480, 1440, 1920, 2400, 3840]) {
      const ms = tickToMs(tick, ppq, map);
      expect(Math.abs(msToTick(ms, ppq, map) - tick)).toBeLessThan(0.001);
    }
  });

  it('deduplicates same-tick points keeping last and ensures tick 0 default', () => {
    const map = buildTempoMap(ppq, [
      { tick: 960, bpm: 90 },
      { tick: 960, bpm: 150 },
    ]);
    expect(map[0]).toEqual({ tick: 0, bpm: 120, startMs: 0 });
    expect(map[1]).toEqual({ tick: 960, bpm: 150, startMs: 500 });
  });

  it('clamps BPM and scales playback ms by speed multiplier', () => {
    const map = buildTempoMap(ppq, [{ tick: 0, bpm: 999 }]);
    expect(map[0].bpm).toBe(300);

    expect(scaleMsBySpeed(1200, 0.5)).toBeCloseTo(2400, 6);
    expect(scaleMsBySpeed(1200, 1.0)).toBeCloseTo(1200, 6);
    expect(scaleMsBySpeed(1200, 1.5)).toBeCloseTo(800, 6);
    expect(scaleMsBySpeed(1200, 0.2)).toBeCloseTo(2400, 6);
    expect(scaleMsBySpeed(1200, 3.0)).toBeCloseTo(800, 6);
  });
});
