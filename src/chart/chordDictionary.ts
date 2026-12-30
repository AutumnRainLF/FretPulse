import { STANDARD_TUNING_MIDI } from '../dsp/musicTheory';

export interface ChordDefinition {
  name: string;
  rootPc: number;
  pitchClasses: number[];
  /** Low E (string 6) to high e (string 1); null = muted/unplayed */
  voicing: Array<number | null>;
  midiPitches: number[];
}

export interface ChordBarreSpec {
  fret: number;
  /** 0 = low E (string 6) .. 5 = high e (string 1) */
  fromString: number;
  toString: number;
  finger: number;
}

export interface ChordVoicingOption {
  id: string;
  label: string;
  difficulty: 'easy' | 'standard' | 'barre';
  /** Low E (string 6) to high e (string 1); null = muted/unplayed */
  voicing: Array<number | null>;
  /** Recommended left-hand finger numbers (1=index..4=pinky) aligned with voicing */
  fingers: Array<number | null>;
  barre?: ChordBarreSpec;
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

/**
 * Curated multi-voicing guitar chord catalog (low E string 6 -> high e string 1).
 * The first entry in each list is the default/canonical voicing.
 */
const MULTI_VOICINGS: Record<string, ChordVoicingOption[]> = {
  C: [
    {
      id: 'c-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, 3, 2, 0, 1, 0],
      fingers: [null, 3, 2, null, 1, null],
    },
    {
      id: 'c-easy',
      label: '简化',
      difficulty: 'easy',
      voicing: [null, null, 2, 0, 1, 0],
      fingers: [null, null, 2, null, 1, null],
    },
    {
      id: 'c-barre',
      label: '横按',
      difficulty: 'barre',
      voicing: [null, 3, 5, 5, 5, 3],
      fingers: [null, 1, 2, 3, 4, 1],
      barre: { fret: 3, fromString: 1, toString: 5, finger: 1 },
    },
  ],
  G: [
    {
      id: 'g-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [3, 2, 0, 0, 0, 3],
      fingers: [2, 1, null, null, null, 3],
    },
    {
      id: 'g-easy',
      label: '简化',
      difficulty: 'easy',
      voicing: [null, null, 0, 0, 0, 3],
      fingers: [null, null, null, null, null, 3],
    },
    {
      id: 'g-rock',
      label: '摇滚',
      difficulty: 'standard',
      voicing: [3, 2, 0, 0, 3, 3],
      fingers: [2, 1, null, null, 3, 4],
    },
    {
      id: 'g-barre',
      label: '横按',
      difficulty: 'barre',
      voicing: [3, 5, 5, 4, 3, 3],
      fingers: [1, 3, 4, 2, 1, 1],
      barre: { fret: 3, fromString: 0, toString: 5, finger: 1 },
    },
  ],
  D: [
    {
      id: 'd-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, null, 0, 2, 3, 2],
      fingers: [null, null, null, 1, 3, 2],
    },
    {
      id: 'd-easy',
      label: '简化',
      difficulty: 'easy',
      voicing: [null, null, 0, 2, 3, null],
      fingers: [null, null, null, 1, 3, null],
    },
    {
      id: 'd-barre',
      label: '高把位',
      difficulty: 'barre',
      voicing: [null, 5, 7, 7, 7, 5],
      fingers: [null, 1, 2, 3, 4, 1],
      barre: { fret: 5, fromString: 1, toString: 5, finger: 1 },
    },
  ],
  A: [
    {
      id: 'a-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, 0, 2, 2, 2, 0],
      fingers: [null, null, 1, 2, 3, null],
    },
    {
      id: 'a-easy',
      label: '简化',
      difficulty: 'easy',
      voicing: [null, 0, 2, 2, 2, null],
      fingers: [null, null, 1, 1, 1, null],
      barre: { fret: 2, fromString: 2, toString: 4, finger: 1 },
    },
    {
      id: 'a-barre',
      label: '横按',
      difficulty: 'barre',
      voicing: [5, 7, 7, 6, 5, 5],
      fingers: [1, 3, 4, 2, 1, 1],
      barre: { fret: 5, fromString: 0, toString: 5, finger: 1 },
    },
  ],
  E: [
    {
      id: 'e-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [0, 2, 2, 1, 0, 0],
      fingers: [null, 2, 3, 1, null, null],
    },
    {
      id: 'e-power',
      label: '强力',
      difficulty: 'easy',
      voicing: [0, 2, 2, null, null, null],
      fingers: [null, 1, 2, null, null, null],
    },
    {
      id: 'e-high',
      label: '高把位',
      difficulty: 'barre',
      voicing: [null, 7, 9, 9, 9, 7],
      fingers: [null, 1, 2, 3, 4, 1],
      barre: { fret: 7, fromString: 1, toString: 5, finger: 1 },
    },
  ],
  F: [
    {
      id: 'f-barre',
      label: '横按',
      difficulty: 'barre',
      voicing: [1, 3, 3, 2, 1, 1],
      fingers: [1, 3, 4, 2, 1, 1],
      barre: { fret: 1, fromString: 0, toString: 5, finger: 1 },
    },
    {
      id: 'f-easy',
      label: '简化',
      difficulty: 'easy',
      voicing: [null, null, 3, 2, 1, 1],
      fingers: [null, null, 3, 2, 1, 1],
      barre: { fret: 1, fromString: 4, toString: 5, finger: 1 },
    },
    {
      id: 'f-maj7',
      label: '开放',
      difficulty: 'easy',
      voicing: [null, null, 3, 2, 1, 0],
      fingers: [null, null, 3, 2, 1, null],
    },
  ],
  B: [
    {
      id: 'b-barre',
      label: '横按',
      difficulty: 'barre',
      voicing: [null, 2, 4, 4, 4, 2],
      fingers: [null, 1, 2, 3, 4, 1],
      barre: { fret: 2, fromString: 1, toString: 5, finger: 1 },
    },
    {
      id: 'b-easy',
      label: '简化',
      difficulty: 'easy',
      voicing: [null, null, 4, 4, 4, 2],
      fingers: [null, null, 2, 3, 4, 1],
    },
  ],
  Am: [
    {
      id: 'am-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, 0, 2, 2, 1, 0],
      fingers: [null, null, 2, 3, 1, null],
    },
    {
      id: 'am-barre',
      label: '横按',
      difficulty: 'barre',
      voicing: [5, 7, 7, 5, 5, 5],
      fingers: [1, 3, 4, 1, 1, 1],
      barre: { fret: 5, fromString: 0, toString: 5, finger: 1 },
    },
  ],
  Em: [
    {
      id: 'em-open',
      label: '开放',
      difficulty: 'easy',
      voicing: [0, 2, 2, 0, 0, 0],
      fingers: [null, 2, 3, null, null, null],
    },
    {
      id: 'em-barre',
      label: '高把位',
      difficulty: 'barre',
      voicing: [null, 7, 9, 9, 8, 7],
      fingers: [null, 1, 3, 4, 2, 1],
      barre: { fret: 7, fromString: 1, toString: 5, finger: 1 },
    },
  ],
  Dm: [
    {
      id: 'dm-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, null, 0, 2, 3, 1],
      fingers: [null, null, null, 2, 3, 1],
    },
    {
      id: 'dm-barre',
      label: '高把位',
      difficulty: 'barre',
      voicing: [null, 5, 7, 7, 6, 5],
      fingers: [null, 1, 3, 4, 2, 1],
      barre: { fret: 5, fromString: 1, toString: 5, finger: 1 },
    },
  ],
  Bm: [
    {
      id: 'bm-barre',
      label: '横按',
      difficulty: 'barre',
      voicing: [null, 2, 4, 4, 3, 2],
      fingers: [null, 1, 3, 4, 2, 1],
      barre: { fret: 2, fromString: 1, toString: 5, finger: 1 },
    },
    {
      id: 'bm-easy',
      label: '简化',
      difficulty: 'easy',
      voicing: [null, null, 4, 4, 3, 2],
      fingers: [null, null, 3, 4, 2, 1],
    },
  ],
  'F#m': [
    {
      id: 'fsm-barre',
      label: '横按',
      difficulty: 'barre',
      voicing: [2, 4, 4, 2, 2, 2],
      fingers: [1, 3, 4, 1, 1, 1],
      barre: { fret: 2, fromString: 0, toString: 5, finger: 1 },
    },
    {
      id: 'fsm-easy',
      label: '简化',
      difficulty: 'easy',
      voicing: [null, null, 4, 2, 2, 2],
      fingers: [null, null, 3, 1, 1, 1],
      barre: { fret: 2, fromString: 3, toString: 5, finger: 1 },
    },
  ],
  Gm: [
    {
      id: 'gm-barre',
      label: '横按',
      difficulty: 'barre',
      voicing: [3, 5, 5, 3, 3, 3],
      fingers: [1, 3, 4, 1, 1, 1],
      barre: { fret: 3, fromString: 0, toString: 5, finger: 1 },
    },
    {
      id: 'gm-easy',
      label: '简化',
      difficulty: 'easy',
      voicing: [null, null, 5, 3, 3, 3],
      fingers: [null, null, 3, 1, 1, 1],
      barre: { fret: 3, fromString: 3, toString: 5, finger: 1 },
    },
  ],
  Cm: [
    {
      id: 'cm-barre',
      label: '横按',
      difficulty: 'barre',
      voicing: [null, 3, 5, 5, 4, 3],
      fingers: [null, 1, 3, 4, 2, 1],
      barre: { fret: 3, fromString: 1, toString: 5, finger: 1 },
    },
    {
      id: 'cm-easy',
      label: '简化',
      difficulty: 'easy',
      voicing: [null, null, 5, 5, 4, 3],
      fingers: [null, null, 3, 4, 2, 1],
    },
  ],
  C7: [
    {
      id: 'c7-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, 3, 2, 3, 1, 0],
      fingers: [null, 3, 2, 4, 1, null],
    },
    {
      id: 'c7-barre',
      label: '横按',
      difficulty: 'barre',
      voicing: [null, 3, 5, 3, 5, 3],
      fingers: [null, 1, 3, 1, 4, 1],
      barre: { fret: 3, fromString: 1, toString: 5, finger: 1 },
    },
  ],
  D7: [
    {
      id: 'd7-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, null, 0, 2, 1, 2],
      fingers: [null, null, null, 2, 1, 3],
    },
  ],
  E7: [
    {
      id: 'e7-open',
      label: '开放',
      difficulty: 'easy',
      voicing: [0, 2, 0, 1, 0, 0],
      fingers: [null, 2, null, 1, null, null],
    },
    {
      id: 'e7-full',
      label: '饱满',
      difficulty: 'standard',
      voicing: [0, 2, 2, 1, 3, 0],
      fingers: [null, 2, 3, 1, 4, null],
    },
  ],
  G7: [
    {
      id: 'g7-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [3, 2, 0, 0, 0, 1],
      fingers: [3, 2, null, null, null, 1],
    },
    {
      id: 'g7-easy',
      label: '简化',
      difficulty: 'easy',
      voicing: [null, null, 0, 0, 0, 1],
      fingers: [null, null, null, null, null, 1],
    },
  ],
  A7: [
    {
      id: 'a7-open',
      label: '开放',
      difficulty: 'easy',
      voicing: [null, 0, 2, 0, 2, 0],
      fingers: [null, null, 2, null, 3, null],
    },
  ],
  B7: [
    {
      id: 'b7-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, 2, 1, 2, 0, 2],
      fingers: [null, 2, 1, 3, null, 4],
    },
  ],
  Cmaj7: [
    {
      id: 'cmaj7-open',
      label: '开放',
      difficulty: 'easy',
      voicing: [null, 3, 2, 0, 0, 0],
      fingers: [null, 3, 2, null, null, null],
    },
  ],
  Fmaj7: [
    {
      id: 'fmaj7-open',
      label: '开放',
      difficulty: 'easy',
      voicing: [null, null, 3, 2, 1, 0],
      fingers: [null, null, 3, 2, 1, null],
    },
  ],
  Gmaj7: [
    {
      id: 'gmaj7-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [3, 2, 0, 0, 0, 2],
      fingers: [3, 2, null, null, null, 1],
    },
  ],
  Am7: [
    {
      id: 'am7-open',
      label: '开放',
      difficulty: 'easy',
      voicing: [null, 0, 2, 0, 1, 0],
      fingers: [null, null, 2, null, 1, null],
    },
  ],
  Dm7: [
    {
      id: 'dm7-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, null, 0, 2, 1, 1],
      fingers: [null, null, null, 2, 1, 1],
      barre: { fret: 1, fromString: 4, toString: 5, finger: 1 },
    },
  ],
  Em7: [
    {
      id: 'em7-open',
      label: '开放',
      difficulty: 'easy',
      voicing: [0, 2, 0, 0, 0, 0],
      fingers: [null, 2, null, null, null, null],
    },
    {
      id: 'em7-full',
      label: '民谣',
      difficulty: 'standard',
      voicing: [0, 2, 2, 0, 3, 0],
      fingers: [null, 1, 2, null, 3, null],
    },
  ],
  Dsus4: [
    {
      id: 'dsus4-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, null, 0, 2, 3, 3],
      fingers: [null, null, null, 1, 3, 4],
    },
  ],
  Asus4: [
    {
      id: 'asus4-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, 0, 2, 2, 3, 0],
      fingers: [null, null, 1, 2, 3, null],
    },
  ],
  Esus4: [
    {
      id: 'esus4-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [0, 2, 2, 2, 0, 0],
      fingers: [null, 2, 3, 4, null, null],
    },
  ],
  Cadd9: [
    {
      id: 'cadd9-open',
      label: '开放',
      difficulty: 'standard',
      voicing: [null, 3, 2, 0, 3, 3],
      fingers: [null, 2, 1, null, 3, 4],
    },
  ],
  E5: [
    {
      id: 'e5-open',
      label: '强力',
      difficulty: 'easy',
      voicing: [0, 2, 2, null, null, null],
      fingers: [null, 1, 2, null, null, null],
    },
    {
      id: 'e5-high',
      label: '7品',
      difficulty: 'standard',
      voicing: [null, 7, 9, 9, null, null],
      fingers: [null, 1, 3, 4, null, null],
    },
  ],
  A5: [
    {
      id: 'a5-open',
      label: '强力',
      difficulty: 'easy',
      voicing: [null, 0, 2, 2, null, null],
      fingers: [null, null, 1, 2, null, null],
    },
    {
      id: 'a5-5fr',
      label: '5品',
      difficulty: 'standard',
      voicing: [5, 7, 7, null, null, null],
      fingers: [1, 3, 4, null, null, null],
    },
  ],
  D5: [
    {
      id: 'd5-open',
      label: '强力',
      difficulty: 'easy',
      voicing: [null, null, 0, 2, 3, null],
      fingers: [null, null, null, 1, 3, null],
    },
    {
      id: 'd5-5fr',
      label: '5品',
      difficulty: 'standard',
      voicing: [null, 5, 7, 7, null, null],
      fingers: [null, 1, 3, 4, null, null],
    },
  ],
  G5: [
    {
      id: 'g5-std',
      label: '强力',
      difficulty: 'standard',
      voicing: [3, 5, 5, null, null, null],
      fingers: [1, 3, 4, null, null, null],
    },
    {
      id: 'g5-easy',
      label: '双音',
      difficulty: 'easy',
      voicing: [3, 5, null, null, null, null],
      fingers: [1, 3, null, null, null, null],
    },
  ],
  C5: [
    {
      id: 'c5-std',
      label: '强力',
      difficulty: 'standard',
      voicing: [null, 3, 5, 5, null, null],
      fingers: [null, 1, 3, 4, null, null],
    },
    {
      id: 'c5-easy',
      label: '双音',
      difficulty: 'easy',
      voicing: [null, 3, 5, null, null, null],
      fingers: [null, 1, 3, null, null, null],
    },
  ],
  F5: [
    {
      id: 'f5-std',
      label: '强力',
      difficulty: 'standard',
      voicing: [1, 3, 3, null, null, null],
      fingers: [1, 3, 4, null, null, null],
    },
    {
      id: 'f5-easy',
      label: '双音',
      difficulty: 'easy',
      voicing: [1, 3, null, null, null, null],
      fingers: [1, 3, null, null, null, null],
    },
  ],
  B5: [
    {
      id: 'b5-std',
      label: '强力',
      difficulty: 'standard',
      voicing: [null, 2, 4, 4, null, null],
      fingers: [null, 1, 3, 4, null, null],
    },
    {
      id: 'b5-easy',
      label: '双音',
      difficulty: 'easy',
      voicing: [null, 2, 4, null, null, null],
      fingers: [null, 1, 3, null, null, null],
    },
  ],
};

export function computeVoicingMidiPitches(
  voicing: ReadonlyArray<number | null>,
  tuning: readonly number[] = STANDARD_TUNING_MIDI,
  capo = 0,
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
    const fallbackQuality =
      match[3].toLowerCase().startsWith('m') && !match[3].toLowerCase().startsWith('maj')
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

function inferFingersForVoicing(voicing: readonly (number | null)[]): Array<number | null> {
  const fretted = voicing.filter((f): f is number => f !== null && f > 0);
  if (fretted.length === 0) return [null, null, null, null, null, null];
  const minFret = Math.min(...fretted);
  return voicing.map((f) => {
    if (f === null || f <= 0) return null;
    return Math.max(1, Math.min(4, f - minFret + 1));
  });
}

export function lookupChordVoicingOptions(
  rawName: string,
  tuning: readonly number[] = STANDARD_TUNING_MIDI,
): ChordVoicingOption[] {
  const parsed = parseChordSymbol(rawName);
  if (!parsed) return [];

  const enharmonicName = `${PC_TO_NAME[parsed.rootPc]}${parsed.quality}`;
  const curated = MULTI_VOICINGS[parsed.normalizedName] ?? MULTI_VOICINGS[enharmonicName];
  if (curated && curated.length > 0) {
    return curated.map((opt) => ({
      ...opt,
      voicing: [...opt.voicing],
      fingers: [...opt.fingers],
      barre: opt.barre ? { ...opt.barre } : undefined,
    }));
  }

  const pitchClasses = Array.from(new Set(parsed.intervals.map((iv) => (parsed.rootPc + iv) % 12)));
  const fallbackVoicing = buildFallbackVoicing(pitchClasses, parsed.rootPc, tuning);
  return [
    {
      id: `${parsed.normalizedName.toLowerCase()}-default`,
      label: '默认',
      difficulty: 'standard',
      voicing: fallbackVoicing,
      fingers: inferFingersForVoicing(fallbackVoicing),
    },
  ];
}

export function lookupChordDefinition(
  rawName: string,
  tuning: readonly number[] = STANDARD_TUNING_MIDI,
  capo = 0,
): ChordDefinition | null {
  const parsed = parseChordSymbol(rawName);
  if (!parsed) return null;

  const pitchClasses = Array.from(new Set(parsed.intervals.map((iv) => (parsed.rootPc + iv) % 12)));
  const options = lookupChordVoicingOptions(rawName, tuning);
  const voicing = options[0]?.voicing ?? buildFallbackVoicing(pitchClasses, parsed.rootPc, tuning);

  return {
    name: parsed.normalizedName,
    rootPc: parsed.rootPc,
    pitchClasses,
    voicing,
    midiPitches: computeVoicingMidiPitches(voicing, tuning, capo),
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
