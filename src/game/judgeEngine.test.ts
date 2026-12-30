import { describe, expect, it } from 'vitest';
import type { SingleChartNote } from '../chart/types';
import { midiToFreq } from '../dsp/musicTheory';
import type { DspFrame } from '../dsp/types';
import { RhythmJudgeEngine } from './judgeEngine';

function makeNote(id: string, startMs: number, midi: number, string: 1 | 2 | 3 | 4 | 5 | 6 = 6, fret = 0): SingleChartNote {
  return {
    id,
    kind: 'single',
    startTick: startMs,
    durationTick: 480,
    startMs,
    durationMs: 300,
    measureIndex: 0,
    beatIndex: 0,
    string,
    fret,
    midi,
  };
}

function makeFrame(
  audioTimeSec: number,
  midi: number | null,
  hasOnset = false,
  isSilent = false,
): DspFrame {
  return {
    audioTimeSec,
    rms: isSilent ? 0 : 0.15,
    isSilent,
    pitch:
      midi === null || isSilent
        ? null
        : {
            freqHz: midiToFreq(midi),
            clarity: 0.96,
            midiFloat: midi,
            noteName: 'E2',
          },
    onset: hasOnset ? { strength: 0.5, spectralFlux: 2, hfc: 1, rmsDelta: 0.1 } : null,
    chord: null,
  };
}

describe('RhythmJudgeEngine', () => {
  it('grades Perfect, Great, Good, and Miss accurately across timing windows', () => {
    const notes = [
      makeNote('n1', 1000, 40),
      makeNote('n2', 2000, 45),
      makeNote('n3', 3000, 50),
      makeNote('n4', 4000, 55),
    ];
    const engine = new RhythmJudgeEngine(notes, 'standard', false);

    // Perfect (+20ms)
    expect(engine.processFrame(makeFrame(1.02, 40, true), 1020, 1.0).events[0]?.grade).toBe('perfect');
    // Great (-70ms)
    expect(engine.processFrame(makeFrame(1.93, 45, true), 1930, 1.0).events[0]?.grade).toBe('great');
    // Good (+130ms)
    expect(engine.processFrame(makeFrame(3.13, 50, true), 3130, 1.0).events[0]?.grade).toBe('good');
    // Miss (past +150ms)
    expect(engine.processFrame(makeFrame(4.2, null, false, true), 4200, 1.0).events[0]?.grade).toBe('miss');

    const snap = engine.getSnapshot();
    expect(snap.counts).toEqual({ perfect: 1, great: 1, good: 1, miss: 1 });
    expect(snap.maxCombo).toBe(3);
    expect(snap.combo).toBe(0);
    expect(snap.isFinished).toBe(true);
    expect(snap.accuracyPct).toBeCloseTo(55, 1);
  });

  it('prevents sustained hold from auto-hitting repeated identical notes without onset', () => {
    const notes = [makeNote('r1', 1000, 40), makeNote('r2', 1400, 40)];
    const engine = new RhythmJudgeEngine(notes, 'standard', false);

    // Hit first E2 with fresh onset
    expect(engine.processFrame(makeFrame(1.0, 40, true), 1000, 1.0).events[0]?.grade).toBe('perfect');

    // Sustained E2 without silence or onset must NOT hit r2
    expect(engine.processFrame(makeFrame(1.4, 40, false), 1400, 1.0).events).toHaveLength(0);

    // Fresh pluck onset DOES hit r2
    expect(engine.processFrame(makeFrame(1.42, 40, true), 1420, 1.0).events[0]?.grade).toBe('perfect');
  });

  it('freezes clock in Wait Mode and advances after 2 consecutive matching frames', () => {
    const notes = [makeNote('w1', 1000, 40), makeNote('w2', 2000, 45)];
    const engine = new RhythmJudgeEngine(notes, 'standard', true);

    // Before reaching note -> not frozen
    expect(engine.processFrame(makeFrame(0.5, null, false, true), 500, 1.0).shouldFreezeClock).toBe(false);

    // Reached note with silence -> freeze
    const freezeRes = engine.processFrame(makeFrame(1.05, null, false, true), 1050, 1.0);
    expect(freezeRes.shouldFreezeClock).toBe(true);
    expect(freezeRes.frozenAtSongMs).toBe(1000);

    // 1st matching frame -> still waiting for confirmation
    const match1 = engine.processFrame(makeFrame(1.1, 40, true), 1050, 1.0);
    expect(match1.shouldFreezeClock).toBe(true);
    expect(match1.events).toHaveLength(0);

    // 2nd consecutive matching frame -> clears note and unfreezes!
    const match2 = engine.processFrame(makeFrame(1.12, 40, false), 1050, 1.0);
    expect(match2.shouldFreezeClock).toBe(false);
    expect(match2.events[0]?.grade).toBe('perfect');
  });

  it('scales timing windows consistently under 0.5x slow practice speed', () => {
    const notes = [makeNote('s1', 1000, 40)];
    const engine = new RhythmJudgeEngine(notes, 'standard', false);

    // At 0.5x speed, 20 songMs difference = 40 realMs (still Perfect <= 45ms)
    const res = engine.processFrame(makeFrame(2.04, 40, true), 1020, 0.5);
    expect(res.events[0]?.grade).toBe('perfect');
    expect(res.events[0]?.deltaMs).toBeCloseTo(40, 1);
  });

  it('rewinds notes within range cleanly for A-B loop practice', () => {
    const notes = [makeNote('a1', 500, 40), makeNote('a2', 1500, 45)];
    const engine = new RhythmJudgeEngine(notes, 'standard', false);

    engine.processFrame(makeFrame(0.5, 40, true), 500, 1.0);
    engine.processFrame(makeFrame(1.5, 45, true), 1500, 1.0);
    expect(engine.getSnapshot().isFinished).toBe(true);

    engine.resetRange(1000, 2000);
    const snap = engine.getSnapshot();
    expect(snap.isFinished).toBe(false);
    expect(snap.noteStates[0].status).toBe('hit');
    expect(snap.noteStates[1].status).toBe('upcoming');
  });
});
