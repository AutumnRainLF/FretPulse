import { describe, expect, it } from 'vitest';
import type { ChartNote } from '../chart/types';
import { applyTuningAndCapoToNotes, buildGuitarStringSpecs } from '../dsp/musicTheory';
import {
  computePracticeHeatmap,
  computePracticeStreak,
  type PracticeRecord,
} from './recordStore';

function makeRecord(daysAgo: number, durationSec: number, now: Date, id: string): PracticeRecord {
  const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 12, 0, 0);
  return {
    id,
    chartId: 'c1',
    chartTitle: 'Demo',
    trackName: 'Guitar',
    score: 1000,
    accuracyPct: 90,
    maxCombo: 5,
    speed: 1,
    rank: 'A',
    durationSec,
    playedAt: dt.toISOString(),
  };
}

describe('practice heatmap & streak', () => {
  it('computes 28-day heatmap buckets and current/best streaks accurately', () => {
    const now = new Date(2026, 11, 30, 15, 0, 0);
    const records: PracticeRecord[] = [
      makeRecord(0, 600, now, 'r1'), // today: 10 min
      makeRecord(1, 300, now, 'r2'), // yesterday: 5 min
      makeRecord(2, 900, now, 'r3'), // 2 days ago: 15 min
      makeRecord(5, 1800, now, 'r4'), // gap then old 4-day streak
      makeRecord(6, 400, now, 'r5'),
      makeRecord(7, 400, now, 'r6'),
      makeRecord(8, 400, now, 'r7'),
    ];

    const heatmap = computePracticeHeatmap(records, 28, now);
    expect(heatmap).toHaveLength(28);
    expect(heatmap[27].minutes).toBe(10);
    expect(heatmap[27].level).toBe(2);
    expect(heatmap[25].minutes).toBe(15);
    expect(heatmap[25].level).toBe(3);
    expect(heatmap[22].level).toBe(4); // 30 min

    const streak = computePracticeStreak(records, now);
    expect(streak.currentStreak).toBe(3);
    expect(streak.bestStreak).toBe(4);
    expect(streak.todayMinutes).toBe(10);
    expect(streak.totalDaysActive).toBe(7);
  });
});

describe('tuning presets & capo transposition', () => {
  it('shifts open string specs and chart notes for Drop D and Eb + Capo', () => {
    const dropDSpecs = buildGuitarStringSpecs('drop_d', 0, 440);
    expect(dropDSpecs[0].midi).toBe(38); // D2
    expect(dropDSpecs[0].noteName).toBe('D2');
    expect(dropDSpecs[1].midi).toBe(45); // A2

    const ebCapo2 = buildGuitarStringSpecs('eb_standard', 2, 440);
    expect(ebCapo2[0].midi).toBe(41); // 39 + 2 = F2
    expect(ebCapo2[0].noteName).toBe('F2');

    const notes: ChartNote[] = [
      {
        id: 'n1',
        kind: 'single',
        startTick: 0,
        durationTick: 480,
        startMs: 0,
        durationMs: 500,
        measureIndex: 0,
        beatIndex: 0,
        string: 6,
        fret: 0,
        midi: 40,
      },
      {
        id: 'c1',
        kind: 'chord',
        startTick: 480,
        durationTick: 960,
        startMs: 500,
        durationMs: 1000,
        measureIndex: 0,
        beatIndex: 1,
        chordName: 'Em',
        rootPc: 4,
        voicing: [0, 2, 2, 0, 0, 0],
        midiPitches: [40, 47, 52, 55, 59, 64],
      },
    ];

    const shifted = applyTuningAndCapoToNotes(notes, 'standard', 2);
    expect(shifted[0].kind === 'single' ? shifted[0].midi : 0).toBe(42);
    expect(shifted[1].kind === 'chord' ? shifted[1].chordName : '').toBe('F#m');
    expect(shifted[1].kind === 'chord' ? shifted[1].rootPc : -1).toBe(6);

    const dropDNotes = applyTuningAndCapoToNotes(notes, 'drop_d', 0);
    expect(dropDNotes[0].kind === 'single' ? dropDNotes[0].midi : 0).toBe(38);
  });
});
