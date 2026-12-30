import { STANDARD_TUNING_MIDI } from '../dsp/musicTheory';

export interface ChordDefinition {
  name: string;
  rootPc: number;
  pitchClasses: number[];
  /** Low E (string 6) to high e (string 1); null = muted/unplayed */
  voicing: Array<number | null>;
  midiPitches: number[];
}

const ROOT_TO_PC: Record<string, number> = {
  C: 0,
  'C#': 1,
  DB: 1,
  D: 2,
  'D#': 3,
  EB: 3,
  E: 4,
  F: 5,
  'F#': 6,
  GB: 6,
  G: 7,
  'G#': 8,
  AB: 8,
  A: 9,
  'A#': 10,
  BB: 10,
  B: 11,
};

const PC_TO_NAME = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

const QUALITY_INTERVALS: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  sus4: [0, 5, 7],
  sus2: [0, 2, 7],
  add9: [0, 4, 7, 2],
  '5': [0, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
};

/** Curated standard-tuning guitar voicings (low E to high e). */
const CURATED_VOICINGS: Record<string, Array<number | null>> = {
  C: [null, 3, 2, 0, 1, 0],
  D: [null, null, 0, 2, 3, 2],
  E: [0, 2, 2, 1, 0, 0],
  F: [1, 3, 3, 2, 1, 1],
  G: [3, 2, 0, 0, 0, 3],
  A: [null, 0, 2, 2, 2, 0],
  B: [null, 2, 4, 4, 4, 2],
  Am: [null, 0, 2, 2, 1, 0],
  Bm: [null, 2, 4, 4, 3, 2],
  Cm: [null, 3, 5, 5, 4, 3],
  Dm: [null, null, 0, 2, 3, 1],
  Em: [0, 2, 2, 0, 0, 0],
  'F#m': [2, 4, 4, 2, 2, 2],
  Gm: [3, 5, 5, 3, 3, 3],
  C7: [null, 3, 2, 3, 1, 0],
  D7: [null, null, 0, 2, 1, 2],
  E7: [0, 2, 0, 1, 0, 0],
  G7: [3, 2, 0, 0, 0, 1],
  A7: [null, 0, 2, 0, 2, 0],
  B7: [null, 2, 1, 2, 0, 2],
  Cmaj7: [null, 3, 2, 0, 0, 0],
  Fmaj7: [null, null, 3, 2, 1, 0],
  Gmaj7: [3, 2, 0, 0, 0, 2],
  Am7: [null, 0, 2, 0, 1, 0],
  Dm7: [null, null, 0, 2, 1, 1],
  Em7: [0, 2, 0, 0, 0, 0],
  Dsus4: [null, null, 0, 2, 3, 3],
  Asus4: [null, 0, 2, 2, 3, 0],
  Esus4: [0, 2, 2, 2, 0, 0],
  Cadd9: [null, 3, 2, 0, 3, 3],
  E5: [0, 2, 2, null, null, null],
  A5: [null, 0, 2, 2, null, null],
  D5: [null, null, 0, 2, 3, null],
  G5: [3, 5, 5, null, null, null],
  C5: [null, 3, 5, 5, null, null],
  F5: [1, 3, 3, null, null, null],
  B5: [null, 2, 4, 4, null, null],
};

function voicingToMidiPitches(
  voicing: ReadonlyArray<number | null>,
  tuning: readonly number[],
  capo: number,
): number[] {
  const pitches: number[] = [];
  for (let i = 0; i < Math.min(voicing.length, tuning.length); i += 1) {
    const fret = voicing[i];
    if (fret !== null && fret >= 0) {
      pitches.push(tuning[i] + fret + capo);
    }
  }
  return pitches;
}

function normalizeQuality(rawSuffix: string): string {
  const s = rawSuffix.trim();
  const lower = s.toLowerCase();
  if (lower === '' || lower === 'maj' || lower === 'major') return '';
  if (lower === 'min' || lower === 'minor' || s === '-' || lower === 'm') return 'm';
  if (lower === 'min7' || lower === 'm7' || s === '-7') return 'm7';
  if (lower === 'maj7' || s === 'M7' || s === 'Δ7' || s === '△7') return 'maj7';
  if (lower === '7' || lower === 'dom7') return '7';
  if (lower === 'sus' || lower === 'sus4') return 'sus4';
  if (lower === 'sus2') return 'sus2';
  if (lower === 'add9') return 'add9';
  if (lower === '5') return '5';
  if (lower === 'dim' || s === '°') return 'dim';
  if (lower === 'aug' || s === '+') return 'aug';
  return lower;
}

export interface ParsedChordSymbol {
  normalizedName: string;
  rootPc: number;
  quality: string;
  intervals: number[];
}

export function parseChordSymbol(rawName: string): ParsedChordSymbol | null {
  const cleaned = rawName.trim().split('/')[0]?.trim() ?? '';
  const match = /^([A-Ga-g])([#b]?)(.*)$/.exec(cleaned);
  if (!match) return null;

  const letter = match[1].toUpperCase();
  const accidental = match[2] === 'b' ? 'B' : match[2];
  const rootKey = `${letter}${accidental}`;
  const rootPc = ROOT_TO_PC[rootKey];
  if (rootPc === undefined) return null;

  const quality = normalizeQuality(match[3]);
  const intervals = QUALITY_INTERVALS[quality];
  if (!intervals) {
    // Fallback to major/minor triad if unknown extension (e.g. G13, Am9)
    const fallbackQuality = match[3].toLowerCase().startsWith('m') && !match[3].toLowerCase().startsWith('maj')
      ? 'm'
      : '';
    return {
      normalizedName: cleaned,
      rootPc,
      quality: fallbackQuality,
      intervals: QUALITY_INTERVALS[fallbackQuality],
    };
  }

  const canonicalRoot = match[2] === 'b' ? `${letter}b` : PC_TO_NAME[rootPc];
  return {
    normalizedName: `${canonicalRoot}${quality}`,
    rootPc,
    quality,
    intervals,
  };
}

function buildFallbackVoicing(
  pitchClasses: readonly number[],
  rootPc: number,
  tuning: readonly number[],
): Array<number | null> {
  const pcSet = new Set(pitchClasses);
  const voicing: Array<number | null> = [];
  let rootPlaced = false;

  for (let i = 0; i < tuning.length; i += 1) {
    const openPc = ((tuning[i] % 12) + 12) % 12;
    let chosen: number | null = null;

    if (!rootPlaced) {
      const fretToRoot = (rootPc - openPc + 12) % 12;
      if (fretToRoot <= 7) {
        chosen = fretToRoot;
        rootPlaced = true;
      }
    } else {
      for (let fret = 0; fret <= 5; fret += 1) {
        if (pcSet.has((openPc + fret) % 12)) {
          chosen = fret;
          break;
        }
      }
    }
    voicing.push(chosen);
  }

  return voicing;
}

export function lookupChordDefinition(
  rawName: string,
  tuning: readonly number[] = STANDARD_TUNING_MIDI,
  capo = 0,
): ChordDefinition | null {
  const parsed = parseChordSymbol(rawName);
  if (!parsed) return null;

  const pitchClasses = Array.from(new Set(parsed.intervals.map((iv) => (parsed.rootPc + iv) % 12)));
  const enharmonicName = `${PC_TO_NAME[parsed.rootPc]}${parsed.quality}`;
  const curated = CURATED_VOICINGS[parsed.normalizedName] ?? CURATED_VOICINGS[enharmonicName];
  const voicing = curated ? [...curated] : buildFallbackVoicing(pitchClasses, parsed.rootPc, tuning);

  return {
    name: parsed.normalizedName,
    rootPc: parsed.rootPc,
    pitchClasses,
    voicing,
    midiPitches: voicingToMidiPitches(voicing, tuning, capo),
  };
}

const IDENTIFY_QUALITIES: Array<{ suffix: string; intervals: number[] }> = [
  { suffix: '', intervals: [0, 4, 7] },
  { suffix: 'm', intervals: [0, 3, 7] },
  { suffix: '5', intervals: [0, 7] },
  { suffix: '7', intervals: [0, 4, 7, 10] },
  { suffix: 'maj7', intervals: [0, 4, 7, 11] },
  { suffix: 'm7', intervals: [0, 3, 7, 10] },
  { suffix: 'sus4', intervals: [0, 5, 7] },
  { suffix: 'sus2', intervals: [0, 2, 7] },
  { suffix: 'dim', intervals: [0, 3, 6] },
];

/**
 * Matches a collection of simultaneous MIDI pitches to the closest guitar chord name,
 * preferring the lowest sounding note as the chord root.
 */
export function identifyChordFromMidiPitches(
  midiPitches: readonly number[],
): { chordName: string; rootPc: number } | null {
  if (midiPitches.length < 2) return null;

  const sorted = [...midiPitches].sort((a, b) => a - b);
  const bassPc = ((Math.round(sorted[0]) % 12) + 12) % 12;
  const pcSet = new Set(sorted.map((m) => ((Math.round(m) % 12) + 12) % 12));

  if (pcSet.size < 2) return null;

  let bestScore = Number.NEGATIVE_INFINITY;
  let bestMatch: { chordName: string; rootPc: number } | null = null;

  const candidateRoots = Array.from(pcSet);
  for (const rootPc of candidateRoots) {
    for (const q of IDENTIFY_QUALITIES) {
      if (pcSet.size === 2 && q.suffix !== '5') continue;
      const expected = new Set(q.intervals.map((iv) => (rootPc + iv) % 12));
      let hits = 0;
      for (const pc of pcSet) {
        if (expected.has(pc)) hits += 1;
      }
      const extras = pcSet.size - hits;
      const missing = expected.size - hits;
      const score =
        hits * 2.0 -
        extras * 1.4 -
        missing * 1.2 +
        (rootPc === bassPc ? 1.1 : 0) +
        (q.suffix === '' || q.suffix === 'm' ? 0.25 : 0);

      if (score > bestScore && hits >= Math.min(2, expected.size)) {
        bestScore = score;
        bestMatch = {
          chordName: `${PC_TO_NAME[rootPc]}${q.suffix}`,
          rootPc,
        };
      }
    }
  }

  return bestMatch;
}
