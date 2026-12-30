import { tickToMs } from '../chart/tempoMap';
import type { TempoEvent, TimeSignatureEvent } from '../chart/types';
import type { NoteRuntimeState } from './judgeEngine';

export interface LoopBounds {
  enabled: boolean;
  /** 0-based inclusive start measure */
  startMeasure: number;
  /** 0-based inclusive end measure */
  endMeasure: number;
  startMs: number;
  endMs: number;
}

export interface MeasureTickInfo {
  measureIndex: number;
  startTick: number;
  endTick: number;
  startMs: number;
  endMs: number;
  numerator: number;
  denominator: number;
}

export function buildMeasureTimeline(
  ppq: number,
  tempoMap: readonly TempoEvent[],
  timeSignatures: readonly TimeSignatureEvent[],
  totalMeasures: number,
): MeasureTickInfo[] {
  const safeTs: TimeSignatureEvent[] =
    timeSignatures.length > 0 ? [...timeSignatures] : [{ tick: 0, numerator: 4, denominator: 4 }];
  const measures: MeasureTickInfo[] = [];
  let cursorTick = 0;
  let tsIdx = 0;

  for (let m = 0; m < Math.max(1, totalMeasures); m += 1) {
    while (tsIdx + 1 < safeTs.length && safeTs[tsIdx + 1].tick <= cursorTick) {
      tsIdx += 1;
    }
    const ts = safeTs[tsIdx];
    const barTicks = Math.max(1, Math.round(ppq * ts.numerator * (4 / ts.denominator)));
    const endTick = cursorTick + barTicks;
    measures.push({
      measureIndex: m,
      startTick: cursorTick,
      endTick,
      startMs: tickToMs(cursorTick, ppq, tempoMap),
      endMs: tickToMs(endTick, ppq, tempoMap),
      numerator: ts.numerator,
      denominator: ts.denominator,
    });
    cursorTick = endTick;
  }

  return measures;
}

export function buildLoopBounds(
  measures: readonly MeasureTickInfo[],
  startMeasure: number,
  endMeasure: number,
  enabled: boolean,
): LoopBounds {
  if (measures.length === 0) {
    return { enabled: false, startMeasure: 0, endMeasure: 0, startMs: 0, endMs: 0 };
  }
  const safeStart = Math.max(0, Math.min(measures.length - 1, Math.floor(startMeasure)));
  const safeEnd = Math.max(safeStart, Math.min(measures.length - 1, Math.floor(endMeasure)));
  return {
    enabled,
    startMeasure: safeStart,
    endMeasure: safeEnd,
    startMs: measures[safeStart].startMs,
    endMs: measures[safeEnd].endMs,
  };
}

export interface LoopRenderSlice {
  noteStates: readonly NoteRuntimeState[];
  measures: readonly MeasureTickInfo[];
}

export function buildLoopRenderSlice(
  allNoteStates: readonly NoteRuntimeState[],
  allMeasures: readonly MeasureTickInfo[],
  loopBounds: LoopBounds | null,
  songTimeMs: number,
  lookaheadSongMs: number,
  pastSongMs: number,
): LoopRenderSlice {
  if (!loopBounds || !loopBounds.enabled || loopBounds.endMs <= loopBounds.startMs + 50) {
    return { noteStates: allNoteStates, measures: allMeasures };
  }

  const loopLen = loopBounds.endMs - loopBounds.startMs;
  const winStart = songTimeMs - pastSongMs;
  const winEnd = songTimeMs + lookaheadSongMs;

  const loopNotes = allNoteStates.filter(
    (s) => s.note.startMs >= loopBounds.startMs - 1 && s.note.startMs < loopBounds.endMs - 1,
  );
  const loopMeasures = allMeasures.filter(
    (m) => m.measureIndex >= loopBounds.startMeasure && m.measureIndex <= loopBounds.endMeasure,
  );

  const outMeasures: MeasureTickInfo[] = [];
  for (const m of allMeasures) {
    if (m.measureIndex < 0 && m.startMs >= winStart - 50 && m.startMs < loopBounds.startMs - 1) {
      outMeasures.push(m);
    }
  }

  const outNotes: NoteRuntimeState[] = [];
  const maxK = Math.min(8, Math.max(0, Math.ceil((winEnd - loopBounds.startMs) / loopLen)));

  for (let k = 0; k <= maxK; k += 1) {
    const offsetMs = k * loopLen;
    if (loopBounds.startMs + offsetMs > winEnd + 50) break;

    for (const m of loopMeasures) {
      const mStart = m.startMs + offsetMs;
      if (mStart >= winStart - 50 && mStart <= winEnd + 50) {
        outMeasures.push(
          k === 0
            ? m
            : {
                ...m,
                startMs: mStart,
                endMs: m.endMs + offsetMs,
              },
        );
      }
    }

    for (const s of loopNotes) {
      const shiftedStart = s.note.startMs + offsetMs;
      const clippedDur = Math.min(
        s.note.durationMs,
        Math.max(60, loopBounds.endMs - s.note.startMs),
      );
      const shiftedEnd = shiftedStart + clippedDur;
      if (shiftedEnd < winStart || shiftedStart > winEnd) continue;

      if (k === 0) {
        outNotes.push(
          s.note.durationMs === clippedDur
            ? s
            : { ...s, note: { ...s.note, durationMs: clippedDur } },
        );
      } else {
        outNotes.push({
          note: {
            ...s.note,
            id: `${s.note.id}__loop${k}`,
            startMs: shiftedStart,
            durationMs: clippedDur,
          },
          status: 'upcoming',
        });
      }
    }
  }

  return { noteStates: outNotes, measures: outMeasures };
}
