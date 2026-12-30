import { describe, expect, it } from 'vitest';
import type { ChordChartNote, SingleChartNote } from '../chart/types';
import { midiToFreq } from '../dsp/musicTheory';
import type { ChordEstimate, DspFrame } from '../dsp/types';
import { RhythmJudgeEngine } from './judgeEngine';

function makeNote(
  id: string,
  startMs: number,
  midi: number,
  string: 1 | 2 | 3 | 4 | 5 | 6 = 6,
  fret = 0,
): SingleChartNote {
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

function makeChord(id: string, startMs: number, chordName: string, rootPc: number): ChordChartNote {
  return {
    id,
    kind: 'chord',
    startTick: startMs,
    durationTick: 960,
    startMs,
    durationMs: 500,
    measureIndex: 0,
    beatIndex: 0,
    chordName,
    rootPc,
    midiPitches: [48, 52, 55, 60],
    voicing: [null, 3, 2, 0, 1, 0],
    strumDir: 'down',
  };
}

function makeFrame(
  audioTimeSec: number,
  midi: number | null,
  hasOnset = false,
  isSilent = false,
  chord: ChordEstimate | null = null,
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
    chord,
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

    expect(engine.processFrame(makeFrame(1.02, 40, true), 1020, 1.0).events[0]?.grade).toBe('perfect');
    expect(engine.processFrame(makeFrame(1.93, 45, true), 1930, 1.0).events[0]?.grade).toBe('great');
    expect(engine.processFrame(makeFrame(3.13, 50, true), 3130, 1.0).events[0]?.grade).toBe('good');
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

    expect(engine.processFrame(makeFrame(1.0, 40, true), 1000, 1.0).events[0]?.grade).toBe('perfect');
    expect(engine.processFrame(makeFrame(1.4, 40, false), 1400, 1.0).events).toHaveLength(0);
    expect(engine.processFrame(makeFrame(1.42, 40, true), 1420, 1.0).events[0]?.grade).toBe('perfect');
  });

  it('freezes clock in Wait Mode and advances after 2 consecutive matching frames', () => {
    const notes = [makeNote('w1', 1000, 40), makeNote('w2', 2000, 45)];
    const engine = new RhythmJudgeEngine(notes, 'standard', true);

    expect(engine.processFrame(makeFrame(0.5, null, false, true), 500, 1.0).shouldFreezeClock).toBe(false);
    const freezeRes = engine.processFrame(makeFrame(1.05, null, false, true), 1050, 1.0);
    expect(freezeRes.shouldFreezeClock).toBe(true);
    expect(freezeRes.frozenAtSongMs).toBe(1000);

    const match1 = engine.processFrame(makeFrame(1.1, 40, true), 1050, 1.0);
    expect(match1.shouldFreezeClock).toBe(true);
    expect(match1.events).toHaveLength(0);

    const match2 = engine.processFrame(makeFrame(1.12, 40, false), 1050, 1.0);
    expect(match2.shouldFreezeClock).toBe(false);
    expect(match2.events[0]?.grade).toBe('perfect');
  });

  it('scales timing windows consistently under 0.5x slow practice speed', () => {
    const notes = [makeNote('s1', 1000, 40)];
    const engine = new RhythmJudgeEngine(notes, 'standard', false);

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

  it('judges chord notes with Top-1, Top-2 root fallback, wrong chord rejection, and repeat onset guard', () => {
    const chords = [makeChord('c1', 1000, 'C', 0), makeChord('c2', 1500, 'C', 0)];
    const engine = new RhythmJudgeEngine(chords, 'standard', false);

    // Wrong chord (Am) is ignored
    const wrongChord: ChordEstimate = {
      chordName: 'Am',
      rootPc: 9,
      confidence: 0.9,
      candidates: [{ chordName: 'Am', score: 0.9 }, { chordName: 'C', score: 0.72 }],
    };
    expect(engine.processFrame(makeFrame(1.0, null, true, false, wrongChord), 1000, 1.0).events).toHaveLength(0);

    // Top-1 high-confidence C in Perfect window -> perfect
    const top1C: ChordEstimate = {
      chordName: 'C',
      rootPc: 0,
      confidence: 0.88,
      candidates: [{ chordName: 'C', score: 0.88 }],
    };
    expect(engine.processFrame(makeFrame(1.01, null, true, false, top1C), 1010, 1.0).events[0]?.grade).toBe('perfect');

    // Sustained C without onset does NOT hit repeated c2
    expect(engine.processFrame(makeFrame(1.5, null, false, false, top1C), 1500, 1.0).events).toHaveLength(0);

    // Top-2 C with matching rootPc and fresh onset in Good window -> good
    const top2C: ChordEstimate = {
      chordName: 'C7',
      rootPc: 0,
      confidence: 0.8,
      candidates: [
        { chordName: 'C7', score: 0.8 },
        { chordName: 'C', score: 0.78 },
      ],
    };
    expect(engine.processFrame(makeFrame(1.51, null, true, false, top2C), 1510, 1.0).events[0]?.grade).toBe('good');
  });

  it('freezes Wait Mode on chord notes until 2 consecutive Top-1 chord frames arrive', () => {
    const engine = new RhythmJudgeEngine([makeChord('cw1', 1000, 'C', 0)], 'standard', true);
    const matchC: ChordEstimate = {
      chordName: 'C',
      rootPc: 0,
      confidence: 0.86,
      candidates: [{ chordName: 'C', score: 0.86 }],
    };

    expect(engine.processFrame(makeFrame(1.0, null, false, true, null), 1000, 1.0).shouldFreezeClock).toBe(true);
    expect(engine.processFrame(makeFrame(1.05, null, true, false, matchC), 1000, 1.0).shouldFreezeClock).toBe(true);
    const done = engine.processFrame(makeFrame(1.1, null, false, false, matchC), 1000, 1.0);
    expect(done.shouldFreezeClock).toBe(false);
    expect(done.events[0]?.grade).toBe('perfect');
  });

  it('returns fresh noteStates array references on getSnapshot so UI memos always update', () => {
    const engine = new RhythmJudgeEngine([makeChord('s1', 1000, 'C', 0), makeChord('s2', 2000, 'G', 7)], 'standard', false);
    const snap1 = engine.getSnapshot();
    const matchC: ChordEstimate = {
      chordName: 'C',
      rootPc: 0,
      confidence: 0.9,
      candidates: [{ chordName: 'C', score: 0.9 }],
    };
    engine.processFrame(makeFrame(1.0, null, true, false, matchC), 1000, 1.0);
    const snap2 = engine.getSnapshot();

    expect(snap2.noteStates).not.toBe(snap1.noteStates);
    expect(snap1.noteStates[0].status).toBe('upcoming');
    expect(snap2.noteStates[0].status).toBe('hit');
  });

  it('scopes judgment and wait mode to activeRange and excludes endMs boundary', () => {
    const notes = [makeNote('p1', 0, 40), makeNote('l1', 1000, 45), makeNote('n1', 2000, 50)];
    const engine = new RhythmJudgeEngine(notes, 'standard', false);
    engine.setActiveRange({ startMs: 1000, endMs: 2000 });

    // Time past p1 (0) should NOT auto-miss p1
    const res1 = engine.processFrame(makeFrame(1.0, null, false, true), 1000, 1.0);
    expect(res1.events).toHaveLength(0);
    expect(engine.getSnapshot().noteStates[0].status).toBe('upcoming');

    // Hitting l1 works and finishes the scoped loop range (n1 at exact endMs=2000 is excluded)
    const res2 = engine.processFrame(makeFrame(1.0, 45, true), 1000, 1.0);
    expect(res2.events[0]?.noteId).toBe('l1');
    expect(engine.getSnapshot().isFinished).toBe(true);

    // Wait mode ignores p1 outside range
    engine.resetAll();
    engine.setWaitMode(true);
    const waitRes = engine.processFrame(makeFrame(0.5, null, false, true), 500, 1.0);
    expect(waitRes.shouldFreezeClock).toBe(false);
    expect(waitRes.activeTargetNoteId).toBe('l1');

    // resetRange(1000, 2000) resets l1 but not n1 at exact endMs=2000
    engine.setWaitMode(false);
    engine.setActiveRange(null);
    engine.processFrame(makeFrame(2.0, 50, true), 2000, 1.0);
    expect(engine.getSnapshot().noteStates[2].status).toBe('hit');
    engine.resetRange(1000, 2000);
    expect(engine.getSnapshot().noteStates[1].status).toBe('upcoming');
    expect(engine.getSnapshot().noteStates[2].status).toBe('hit');
  });

  it('updates chord voicing in place without resetting score, combo, or status', () => {
    const chords = [makeChord('c1', 1000, 'C', 0), makeChord('c2', 2000, 'G', 7)];
    const engine = new RhythmJudgeEngine(chords, 'standard', false);
    const matchC: ChordEstimate = {
      chordName: 'C',
      rootPc: 0,
      confidence: 0.9,
      candidates: [{ chordName: 'C', score: 0.9 }],
    };
    engine.processFrame(makeFrame(1.0, null, true, false, matchC), 1000, 1.0);
    const before = engine.getSnapshot();
    expect(before.score).toBeGreaterThan(0);
    expect(before.combo).toBe(1);

    const updated = chords.map((c) =>
      c.chordName === 'G' ? { ...c, voicing: [3, 5, 5, 4, 3, 3], midiPitches: [43, 50, 55, 59, 62, 67] } : c,
    );
    expect(engine.updateNotesInPlace(updated)).toBe(true);
    const after = engine.getSnapshot();
    expect(after.score).toBe(before.score);
    expect(after.combo).toBe(1);
    expect(after.noteStates[0].status).toBe('hit');
    expect((after.noteStates[1].note as ChordChartNote).voicing).toEqual([3, 5, 5, 4, 3, 3]);

    // Mismatched IDs return false
    expect(engine.updateNotesInPlace([makeChord('other', 1000, 'C', 0)])).toBe(false);
  });
});
