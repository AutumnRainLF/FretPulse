import { STANDARD_TUNING_MIDI } from '../../dsp/musicTheory';
import { lookupChordDefinition } from '../chordDictionary';
import type { ChartDocument, ChartNote, SectionMarker } from '../types';

const DIRECTIVE_RE = /^\s*\{\s*([a-zA-Z_]+)\s*(?::\s*(.*?))?\s*\}\s*$/;
const CHORD_TOKEN_RE = /\[([^\]]+)\]/g;

export function parseChordProText(
  text: string,
  fileName: string,
  defaultBpm = 100,
): ChartDocument {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const ppq = 960;
  const tuning = [...STANDARD_TUNING_MIDI];

  let title = '';
  let artist: string | undefined;
  let bpm = defaultBpm;
  let timeNum = 4;
  let timeDen = 4;
  let capo = 0;

  const sections: SectionMarker[] = [];
  const notes: ChartNote[] = [];
  let cursorTick = 0;
  let noteCounter = 1;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const dirMatch = DIRECTIVE_RE.exec(line);
    if (dirMatch) {
      const key = dirMatch[1].toLowerCase();
      const val = (dirMatch[2] ?? '').trim();

      if (key === 'title' || key === 't') {
        title = val;
      } else if (key === 'artist' || key === 'a' || key === 'subtitle' || key === 'st') {
        artist = val || artist;
      } else if (key === 'tempo' || key === 'bpm') {
        const parsed = Number(val);
        if (Number.isFinite(parsed) && parsed > 0) bpm = parsed;
      } else if (key === 'time') {
        const tm = /(\d+)\s*\/\s*(\d+)/.exec(val);
        if (tm) {
          timeNum = Number(tm[1]) || 4;
          timeDen = Number(tm[2]) || 4;
        }
      } else if (key === 'capo') {
        const parsed = Number(val);
        if (Number.isFinite(parsed) && parsed >= 0) capo = Math.round(parsed);
      } else if (key === 'comment' || key === 'c' || key === 'soc' || key === 'start_of_chorus') {
        sections.push({
          label: val || (key.includes('chorus') ? 'Chorus' : 'Section'),
          startTick: cursorTick,
          startMs: 0,
        });
      }
      continue;
    }

    const barTicks = Math.round(ppq * timeNum * (4 / timeDen));
    const beatTicks = Math.round(ppq * (4 / timeDen));

    if (line.includes('|')) {
      const measures = line
        .split('|')
        .map((m) => m.trim())
        .filter((m) => m.length > 0);
      for (const mText of measures) {
        const chords = Array.from(mText.matchAll(CHORD_TOKEN_RE)).map((m) => m[1].trim());
        if (chords.length === 0) continue;
        const stepTick = Math.max(beatTicks / 2, Math.round(barTicks / chords.length));

        for (let ci = 0; ci < chords.length; ci += 1) {
          const def = lookupChordDefinition(chords[ci], tuning, capo);
          if (!def) continue;
          notes.push({
            id: `cho-c${noteCounter++}`,
            kind: 'chord',
            startTick: cursorTick + ci * stepTick,
            durationTick: stepTick,
            startMs: 0,
            durationMs: 0,
            measureIndex: 0,
            beatIndex: 0,
            chordName: def.name,
            rootPc: def.rootPc,
            midiPitches: def.midiPitches,
            voicing: def.voicing,
            strumDir: 'down',
          });
        }
        cursorTick += barTicks;
      }
    } else {
      const chords = Array.from(line.matchAll(CHORD_TOKEN_RE)).map((m) => m[1].trim());
      if (chords.length === 0) continue;
      // Default spacing without barlines: 2 beats per chord (2 chords per 4/4 bar).
      const stepTick = Math.max(beatTicks, Math.min(barTicks, beatTicks * 2));
      for (const symbol of chords) {
        const def = lookupChordDefinition(symbol, tuning, capo);
        if (!def) continue;
        notes.push({
          id: `cho-c${noteCounter++}`,
          kind: 'chord',
          startTick: cursorTick,
          durationTick: stepTick,
          startMs: 0,
          durationMs: 0,
          measureIndex: 0,
          beatIndex: 0,
          chordName: def.name,
          rootPc: def.rootPc,
          midiPitches: def.midiPitches,
          voicing: def.voicing,
          strumDir: 'down',
        });
        cursorTick += stepTick;
      }
    }
  }

  const finalTitle = title || fileName.replace(/\.[^.]+$/, '').trim() || 'ChordPro Chart';
  const safeId = finalTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  return {
    schemaVersion: '1.0',
    id: `cho-${safeId || 'chart'}-${Date.now().toString(36)}`,
    meta: {
      title: finalTitle,
      artist,
      sourceFormat: 'chordpro',
      createdAt: new Date().toISOString(),
    },
    ppq,
    tuning,
    capo,
    tempoMap: [{ tick: 0, bpm, startMs: 0 }],
    timeSignatures: [{ tick: 0, numerator: timeNum, denominator: timeDen }],
    sections,
    tracks: [
      {
        id: 'track-chordpro-1',
        name: 'Chords',
        mode: 'chord',
        difficulty: 'easy',
        notes,
      },
    ],
  };
}
