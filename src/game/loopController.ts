import { tickToMs } from '../chart/tempoMap';
import type { TempoEvent, TimeSignatureEvent } from '../chart/types';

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
