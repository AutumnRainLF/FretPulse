import { STANDARD_TUNING_MIDI } from '../../dsp/musicTheory';
import { identifyChordFromMidiPitches } from '../chordDictionary';
import type {
  ChartDocument,
  ChartNote,
  GuitarStringNumber,
  NoteTechnique,
  TimeSignatureEvent,
} from '../types';

const STRING_LINE_RE = /^\s*([A-Ga-g][#b]?)\s*\|(.*)\|\s*$/;
const STRING_LINE_LOOSE_RE = /^\s*([A-Ga-g][#b]?)\s*\|(.*)$/;

interface HeaderMeta {
  title?: string;
  artist?: string;
  bpm?: number;
  timeNum: number;
  timeDen: number;
  capo: number;
}

function parseHeader(lines: readonly string[], defaultBpm: number): HeaderMeta {
  const meta: HeaderMeta = {
    bpm: defaultBpm,
    timeNum: 4,
    timeDen: 4,
    capo: 0,
  };

  for (const line of lines) {
    if (STRING_LINE_LOOSE_RE.test(line)) break;
    const titleMatch = /^\s*(?:title|song)\s*[:=]\s*(.+)$/i.exec(line);
    if (titleMatch) meta.title = titleMatch[1].trim();

    const artistMatch = /^\s*(?:artist|author)\s*[:=]\s*(.+)$/i.exec(line);
    if (artistMatch) meta.artist = artistMatch[1].trim();

    const bpmMatch = /^\s*(?:bpm|tempo)\s*[:=]\s*(\d+(?:\.\d+)?)/i.exec(line);
    if (bpmMatch) meta.bpm = Number(bpmMatch[1]);

    const timeMatch = /^\s*time\s*[:=]\s*(\d+)\s*\/\s*(\d+)/i.exec(line);
    if (timeMatch) {
      meta.timeNum = Number(timeMatch[1]) || 4;
      meta.timeDen = Number(timeMatch[2]) || 4;
    }

    const capoMatch = /^\s*capo\s*[:=]\s*(\d+)/i.exec(line);
    if (capoMatch) meta.capo = Number(capoMatch[1]) || 0;
  }

  return meta;
}

function extractTabBody(line: string): string | null {
  const strict = STRING_LINE_RE.exec(line);
  if (strict) return strict[2];
  const loose = STRING_LINE_LOOSE_RE.exec(line);
  if (loose) return loose[2];
  return null;
}

function mapTechChar(ch: string | undefined): NoteTechnique {
  if (!ch) return 'normal';
  if (ch === 'h' || ch === 'H') return 'hammer';
  if (ch === 'p' || ch === 'P') return 'pull';
  if (ch === '/' || ch === '\\') return 'slide';
  if (ch === 'b' || ch === 'B') return 'bend';
  if (ch === 'x' || ch === 'X') return 'mute';
  return 'normal';
}

interface ParsedColumnNote {
  stringNum: GuitarStringNumber;
  fret: number;
  midi: number;
  technique: NoteTechnique;
}

export function parseAsciiTabText(
  text: string,
  fileName: string,
  defaultBpm = 100,
): ChartDocument {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const meta = parseHeader(lines, defaultBpm);
  const ppq = 960;
  const tuning = [...STANDARD_TUNING_MIDI];
  const barTicks = Math.round(ppq * meta.timeNum * (4 / meta.timeDen));

  // Collect contiguous 6-line tab blocks.
  const blocks: string[][] = [];
  let i = 0;
  while (i + 5 < lines.length) {
    const candidate: string[] = [];
    for (let k = 0; k < 6; k += 1) {
      const body = extractTabBody(lines[i + k]);
      if (body === null) break;
      candidate.push(body);
    }
    if (candidate.length === 6) {
      blocks.push(candidate);
      i += 6;
    } else {
      i += 1;
    }
  }

  const notes: ChartNote[] = [];
  let measureOffset = 0;
  let noteCounter = 1;

  for (const block of blocks) {
    const splitStrings = block.map((row) =>
      row
        .split('|')
        .map((seg) => seg)
        .filter((seg) => seg.trim().length > 0),
    );
    const numMeasures = Math.min(...splitStrings.map((s) => s.length));

    for (let m = 0; m < numMeasures; m += 1) {
      const measureRows = splitStrings.map((s) => s[m]);
      const colLen = Math.max(...measureRows.map((r) => r.length));
      if (colLen <= 0) continue;

      // Map column index -> struck notes
      const colMap = new Map<number, ParsedColumnNote[]>();

      for (let rowIdx = 0; rowIdx < 6; rowIdx += 1) {
        // rowIdx 0 = high e (string 1), rowIdx 5 = low E (string 6)
        const stringNum = (rowIdx + 1) as GuitarStringNumber;
        const row = measureRows[rowIdx];

        let col = 0;
        while (col < row.length) {
          const ch = row[col];
          if (/\d/.test(ch)) {
            let digits = ch;
            if (col + 1 < row.length && /\d/.test(row[col + 1])) {
              digits += row[col + 1];
            }
            const fret = Number(digits);
            if (fret >= 0 && fret <= 24) {
              const afterIdx = col + digits.length;
              const technique = mapTechChar(row[afterIdx]);
              const openMidi = tuning[6 - stringNum];
              const list = colMap.get(col) ?? [];
              list.push({
                stringNum,
                fret,
                midi: openMidi + fret + meta.capo,
                technique,
              });
              colMap.set(col, list);
            }
            col += digits.length;
          } else {
            col += 1;
          }
        }
      }

      const sortedCols = Array.from(colMap.keys()).sort((a, b) => a - b);
      for (let ci = 0; ci < sortedCols.length; ci += 1) {
        const col = sortedCols[ci];
        const struck = colMap.get(col)!;
        const tickInBar = Math.round((col / colLen) * barTicks);
        const startTick = measureOffset * barTicks + tickInBar;

        const nextCol = ci + 1 < sortedCols.length ? sortedCols[ci + 1] : colLen;
        const durationTick = Math.max(120, Math.round(((nextCol - col) / colLen) * barTicks));

        if (struck.length >= 3) {
          const voicing: Array<number | null> = new Array(6).fill(null);
          const midiPitches: number[] = [];
          for (const item of struck) {
            voicing[6 - item.stringNum] = item.fret;
            midiPitches.push(item.midi);
          }
          midiPitches.sort((a, b) => a - b);
          const detected = identifyChordFromMidiPitches(midiPitches);
          notes.push({
            id: `tab-c${noteCounter++}`,
            kind: 'chord',
            startTick,
            durationTick,
            startMs: 0,
            durationMs: 0,
            measureIndex: measureOffset,
            beatIndex: 0,
            chordName: detected?.chordName ?? 'Chord',
            rootPc: detected?.rootPc ?? (((midiPitches[0] % 12) + 12) % 12),
            midiPitches,
            voicing,
            strumDir: 'down',
          });
        } else {
          for (const item of struck) {
            notes.push({
              id: `tab-n${noteCounter++}`,
              kind: 'single',
              startTick,
              durationTick,
              startMs: 0,
              durationMs: 0,
              measureIndex: measureOffset,
              beatIndex: 0,
              string: item.stringNum,
              fret: item.fret,
              midi: item.midi,
              technique: item.technique,
            });
          }
        }
      }

      measureOffset += 1;
    }
  }

  const baseTitle = fileName.replace(/\.[^.]+$/, '').trim() || 'ASCII Tab Chart';
  const title = meta.title || baseTitle;
  const safeId = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  const timeSignatures: TimeSignatureEvent[] = [
    { tick: 0, numerator: meta.timeNum, denominator: meta.timeDen },
  ];

  return {
    schemaVersion: '1.0',
    id: `tab-${safeId || 'chart'}-${Date.now().toString(36)}`,
    meta: {
      title,
      artist: meta.artist,
      sourceFormat: 'ascii_tab',
      createdAt: new Date().toISOString(),
    },
    ppq,
    tuning,
    capo: meta.capo,
    tempoMap: [{ tick: 0, bpm: meta.bpm ?? defaultBpm, startMs: 0 }],
    timeSignatures,
    sections: [],
    tracks: [
      {
        id: 'track-tab-1',
        name: 'Guitar Tab',
        mode: 'mixed',
        difficulty: 'normal',
        notes,
      },
    ],
  };
}
