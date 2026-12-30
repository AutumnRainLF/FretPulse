import { describe, expect, it } from 'vitest';
import type { SingleChartNote } from '../chart/types';
import type { NoteRuntimeState } from './judgeEngine';
import { buildLoopBounds, buildLoopRenderSlice, type MeasureTickInfo } from './loopController';

function makeState(id: string, startMs: number, durationMs = 400, status: NoteRuntimeState['status'] = 'upcoming'): NoteRuntimeState {
  const note: SingleChartNote = {
    id,
    kind: 'single',
    startTick: startMs,
    durationTick: durationMs,
    startMs,
    durationMs,
    measureIndex: Math.floor(startMs / 2000),
    beatIndex: 0,
    string: 6,
    fret: 0,
    midi: 40,
  };
  return { note, status };
}

function makeMeasures(count: number, barMs = 2000): MeasureTickInfo[] {
  return Array.from({ length: count }, (_, i) => ({
    measureIndex: i,
    startTick: i * 1920,
    endTick: (i + 1) * 1920,
    startMs: i * barMs,
    endMs: (i + 1) * barMs,
    numerator: 4,
    denominator: 4,
  }));
}

describe('buildLoopRenderSlice', () => {
  it('passes through unchanged when loop is disabled', () => {
    const notes = [makeState('m0', 0), makeState('m1', 2000), makeState('m2', 4000)];
    const measures = makeMeasures(3);
    const bounds = buildLoopBounds(measures, 1, 1, false);
    const slice = buildLoopRenderSlice(notes, measures, bounds, 0, 3000, 400);
    expect(slice.noteStates).toBe(notes);
    expect(slice.measures).toBe(measures);
  });

  it('filters out notes outside [startMs, endMs) and preserves lead-in measure without M(A-1) notes', () => {
    const notes = [
      makeState('before', 500),
      makeState('in1', 2000, 400, 'hit'),
      makeState('in2', 3000, 1500), // duration clips to endMs=4000
      makeState('after', 4000),
    ];
    const leadBar: MeasureTickInfo = {
      measureIndex: -1,
      startTick: -1,
      endTick: 0,
      startMs: 0,
      endMs: 2000,
      numerator: 4,
      denominator: 4,
    };
    const measures = [leadBar, ...makeMeasures(3)];
    const bounds = buildLoopBounds(measures.slice(1), 1, 1, true); // 2000..4000

    const slice = buildLoopRenderSlice(notes, measures, bounds, 200, 3200, 400);
    const ids = slice.noteStates.map((s) => s.note.id);
    expect(ids).not.toContain('before');
    expect(ids).not.toContain('after');
    expect(ids).toContain('in1');
    expect(ids).toContain('in2');
    // k=0 preserves original hit status
    expect(slice.noteStates.find((s) => s.note.id === 'in1')?.status).toBe('hit');
    // k=0 clips duration to loop endMs
    expect(slice.noteStates.find((s) => s.note.id === 'in2')?.note.durationMs).toBe(1000);
    // Lead-in bar is kept
    expect(slice.measures.some((m) => m.measureIndex === -1)).toBe(true);
  });

  it('tiles virtual upcoming cycles seamlessly across lookahead for short loops', () => {
    const notes = [makeState('a', 0, 300, 'hit'), makeState('b', 500, 300, 'upcoming')];
    const measures = makeMeasures(1, 1000);
    const bounds = buildLoopBounds(measures, 0, 0, true); // 0..1000

    const slice = buildLoopRenderSlice(notes, measures, bounds, 400, 2500, 400);
    const ids = slice.noteStates.map((s) => s.note.id);
    expect(ids).toContain('a');
    expect(ids).toContain('b');
    expect(ids).toContain('a__loop1');
    expect(ids).toContain('b__loop1');
    expect(ids).toContain('a__loop2');
    expect(slice.noteStates.find((s) => s.note.id === 'a')?.status).toBe('hit');
    expect(slice.noteStates.find((s) => s.note.id === 'a__loop1')?.status).toBe('upcoming');
    expect(slice.noteStates.find((s) => s.note.id === 'a__loop1')?.note.startMs).toBe(1000);
    expect(slice.noteStates.find((s) => s.note.id === 'b__loop1')?.note.startMs).toBe(1500);
  });
});
