import { buildTempoMap, tickToMs } from './tempoMap';
import type { ChartDocument, ChartNote, ChartTrackMode, TimeSignatureEvent } from './types';

export interface ValidationResult {
  chart: ChartDocument;
  warnings: string[];
}

export function normalizeTimeSignatures(
  timeSignatures: readonly TimeSignatureEvent[],
): TimeSignatureEvent[] {
  const cleaned = timeSignatures
    .filter(
      (ts) =>
        Number.isFinite(ts.tick) &&
        ts.tick >= 0 &&
        Number.isFinite(ts.numerator) &&
        ts.numerator > 0 &&
        Number.isFinite(ts.denominator) &&
        ts.denominator > 0,
    )
    .map((ts) => ({
      tick: Math.round(ts.tick),
      numerator: Math.round(ts.numerator),
      denominator: Math.round(ts.denominator),
    }))
    .sort((a, b) => a.tick - b.tick);

  const deduped: TimeSignatureEvent[] = [];
  for (const ts of cleaned) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.tick === ts.tick) {
      deduped[deduped.length - 1] = ts;
    } else {
      deduped.push(ts);
    }
  }

  if (deduped.length === 0 || deduped[0].tick > 0) {
    deduped.unshift({ tick: 0, numerator: 4, denominator: 4 });
  }
  return deduped;
}

export function computeMeasureAndBeat(
  tick: number,
  ppq: number,
  timeSignatures: readonly TimeSignatureEvent[],
): { measureIndex: number; beatIndex: number } {
  const safeTick = Math.max(0, tick);
  let measureIndex = 0;
  let cursorTick = 0;

  for (let i = 0; i < timeSignatures.length; i += 1) {
    const ts = timeSignatures[i];
    const barTicks = Math.max(1, Math.round(ppq * ts.numerator * (4 / ts.denominator)));
    const nextTick = i + 1 < timeSignatures.length ? timeSignatures[i + 1].tick : Number.POSITIVE_INFINITY;

    if (safeTick < nextTick) {
      const offsetTicks = safeTick - cursorTick;
      const barsInSeg = Math.floor(offsetTicks / barTicks);
      const tickInBar = offsetTicks - barsInSeg * barTicks;
      const beatTicks = Math.max(1, ppq * (4 / ts.denominator));
      return {
        measureIndex: measureIndex + barsInSeg,
        beatIndex: Math.round((tickInBar / beatTicks) * 1000) / 1000,
      };
    }

    const segTicks = Math.max(0, nextTick - cursorTick);
    measureIndex += Math.floor(segTicks / barTicks);
    cursorTick = nextTick;
  }

  return { measureIndex, beatIndex: 0 };
}

function noteDedupKey(note: ChartNote): string {
  if (note.kind === 'single') {
    return `${note.startTick}:single:${note.midi}`;
  }
  return `${note.startTick}:chord:${note.chordName}`;
}

export function validateAndFinalizeChart(doc: ChartDocument): ValidationResult {
  const warnings: string[] = [];
  const ppq = Number.isFinite(doc.ppq) && doc.ppq > 0 ? Math.round(doc.ppq) : 960;

  const tempoMap = buildTempoMap(ppq, doc.tempoMap);
  const timeSignatures = normalizeTimeSignatures(doc.timeSignatures);

  const sections = [...doc.sections]
    .filter((s) => Number.isFinite(s.startTick) && s.startTick >= 0)
    .sort((a, b) => a.startTick - b.startTick)
    .map((s) => ({
      label: s.label.trim() || 'Section',
      startTick: Math.round(s.startTick),
      startMs: tickToMs(Math.round(s.startTick), ppq, tempoMap),
    }));

  const tracks = doc.tracks.map((track) => {
    const sortedNotes = [...track.notes]
      .filter((n) => Number.isFinite(n.startTick) && n.startTick >= 0)
      .sort((a, b) => a.startTick - b.startTick);

    const seen = new Set<string>();
    const finalizedNotes: ChartNote[] = [];
    let dupCount = 0;
    let outOfRangeCount = 0;
    let hasSingle = false;
    let hasChord = false;

    for (const raw of sortedNotes) {
      const startTick = Math.max(0, Math.round(raw.startTick));
      const durationTick = Math.max(1, Math.round(raw.durationTick || ppq / 2));
      const startMs = tickToMs(startTick, ppq, tempoMap);
      const endMs = tickToMs(startTick + durationTick, ppq, tempoMap);
      const durationMs = Math.max(10, endMs - startMs);
      const { measureIndex, beatIndex } = computeMeasureAndBeat(startTick, ppq, timeSignatures);

      const note: ChartNote = {
        ...raw,
        startTick,
        durationTick,
        startMs,
        durationMs,
        measureIndex,
        beatIndex,
      };

      const key = noteDedupKey(note);
      if (seen.has(key)) {
        dupCount += 1;
        continue;
      }
      seen.add(key);

      if (note.kind === 'single') {
        hasSingle = true;
        if (note.midi < 36 || note.midi > 92) {
          outOfRangeCount += 1;
        }
      } else {
        hasChord = true;
      }

      finalizedNotes.push(note);
    }

    if (dupCount > 0) {
      warnings.push(`音轨「${track.name}」移除了 ${dupCount} 个重复音符。`);
    }
    if (outOfRangeCount > 0) {
      warnings.push(`音轨「${track.name}」包含 ${outOfRangeCount} 个超出常见吉他音域 [36, 92] 的音符。`);
    }

    const mode: ChartTrackMode = hasSingle && hasChord ? 'mixed' : hasChord ? 'chord' : 'single';
    return {
      ...track,
      mode,
      notes: finalizedNotes,
    };
  });

  if (tracks.every((t) => t.notes.length === 0)) {
    warnings.push('未能从乐谱中提取到有效音符或和弦。');
  }

  return {
    chart: {
      ...doc,
      schemaVersion: '1.0',
      ppq,
      tempoMap,
      timeSignatures,
      sections,
      tracks,
    },
    warnings,
  };
}
