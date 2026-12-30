import type { ChartNote } from '../chart/types';
import type { GuitarStringSpec } from './types';

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

/** Standard EADGBE tuning from low E (string 6) to high e (string 1). */
export const STANDARD_TUNING_MIDI = [40, 45, 50, 55, 59, 64] as const;

export const DEFAULT_A4_HZ = 440;

export type TuningPresetId = 'standard' | 'drop_d' | 'eb_standard';

export interface TuningPresetSpec {
  id: TuningPresetId;
  label: string;
  shortLabel: string;
  /** Open-string MIDI pitches from low 6th string to high 1st string. */
  midi: readonly [number, number, number, number, number, number];
  /** Semitone shift relative to standard EADGBE for chord transposition. */
  globalShift: number;
}

export const TUNING_PRESETS: readonly TuningPresetSpec[] = [
  {
    id: 'standard',
    label: '标准调弦 (EADGBE)',
    shortLabel: 'EADGBE',
    midi: [40, 45, 50, 55, 59, 64],
    globalShift: 0,
  },
  {
    id: 'drop_d',
    label: 'Drop D (DADGBE)',
    shortLabel: 'Drop D',
    midi: [38, 45, 50, 55, 59, 64],
    globalShift: 0,
  },
  {
    id: 'eb_standard',
    label: '降半音 Eb (D#G#C#F#A#d#)',
    shortLabel: 'Eb 降半音',
    midi: [39, 44, 49, 54, 58, 63],
    globalShift: -1,
  },
];

export function getTuningPreset(tuningId: TuningPresetId): TuningPresetSpec {
  return TUNING_PRESETS.find((t) => t.id === tuningId) ?? TUNING_PRESETS[0];
}

export function midiToFreq(midi: number, a4Hz: number = DEFAULT_A4_HZ): number {
  return a4Hz * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freqHz: number, a4Hz: number = DEFAULT_A4_HZ): number {
  if (!Number.isFinite(freqHz) || freqHz <= 0) {
    throw new RangeError(`freqHz must be a positive finite number, received ${freqHz}`);
  }
  return 69 + 12 * Math.log2(freqHz / a4Hz);
}

export function centsBetween(freqHz: number, targetFreqHz: number): number {
  if (!Number.isFinite(freqHz) || freqHz <= 0 || !Number.isFinite(targetFreqHz) || targetFreqHz <= 0) {
    throw new RangeError('Both frequencies must be positive finite numbers');
  }
  return 1200 * Math.log2(freqHz / targetFreqHz);
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const pc = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  return `${NOTE_NAMES[pc]}${octave}`;
}

export function transposePitchClass(pc: number, semitones: number): number {
  return (((pc + Math.round(semitones)) % 12) + 12) % 12;
}

const ROOT_LETTER_PC: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

export function transposeChordSymbol(chordName: string, semitones: number): string {
  if (Math.round(semitones) === 0) return chordName;
  const match = /^([A-Ga-g])([#b]?)(.*)$/.exec(chordName.trim());
  if (!match) return chordName;
  const base = ROOT_LETTER_PC[match[1].toUpperCase()];
  if (base === undefined) return chordName;
  const acc = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  const nextPc = transposePitchClass(base + acc, semitones);
  return `${NOTE_NAMES[nextPc]}${match[3]}`;
}

export function buildGuitarStringSpecs(
  tuningId: TuningPresetId = 'standard',
  capoFret = 0,
  a4Hz: number = DEFAULT_A4_HZ,
): GuitarStringSpec[] {
  const preset = getTuningPreset(tuningId);
  const safeCapo = Math.max(0, Math.min(7, Math.round(capoFret)));
  return preset.midi.map((baseMidi, idx) => {
    const stringNumber = (6 - idx) as 1 | 2 | 3 | 4 | 5 | 6;
    const midi = baseMidi + safeCapo;
    const noteName = midiToNoteName(midi);
    const letter = noteName.replace(/\d+$/, '');
    return {
      stringNumber,
      label: `${stringNumber}弦 ${letter}`,
      noteName,
      midi,
      freqHz: midiToFreq(midi, a4Hz),
    };
  });
}

export function applyTuningAndCapoToNotes(
  notes: readonly ChartNote[],
  tuningId: TuningPresetId,
  capoFret: number,
): ChartNote[] {
  const safeCapo = Math.max(0, Math.min(7, Math.round(capoFret)));
  if (tuningId === 'standard' && safeCapo === 0) {
    return [...notes];
  }
  const preset = getTuningPreset(tuningId);
  const chordShift = safeCapo + preset.globalShift;

  return notes.map((note) => {
    if (note.kind === 'single') {
      const openMidi = preset.midi[6 - note.string] ?? STANDARD_TUNING_MIDI[6 - note.string];
      return {
        ...note,
        midi: openMidi + note.fret + safeCapo,
      };
    }

    const nextMidiPitches =
      note.voicing && note.voicing.length === 6
        ? note.voicing
            .map((fret, idx) => (fret !== null && fret >= 0 ? preset.midi[idx] + fret + safeCapo : null))
            .filter((p): p is number => p !== null)
        : note.midiPitches.map((p) => p + chordShift);

    return {
      ...note,
      chordName: transposeChordSymbol(note.chordName, chordShift),
      rootPc: transposePitchClass(note.rootPc, chordShift),
      midiPitches: nextMidiPitches,
    };
  });
}

export const STANDARD_STRING_SPECS: readonly GuitarStringSpec[] = [
  { stringNumber: 6, label: '6弦 E', noteName: 'E2', midi: 40, freqHz: midiToFreq(40) },
  { stringNumber: 5, label: '5弦 A', noteName: 'A2', midi: 45, freqHz: midiToFreq(45) },
  { stringNumber: 4, label: '4弦 D', noteName: 'D3', midi: 50, freqHz: midiToFreq(50) },
  { stringNumber: 3, label: '3弦 G', noteName: 'G3', midi: 55, freqHz: midiToFreq(55) },
  { stringNumber: 2, label: '2弦 B', noteName: 'B3', midi: 59, freqHz: midiToFreq(59) },
  { stringNumber: 1, label: '1弦 e', noteName: 'E4', midi: 64, freqHz: midiToFreq(64) },
];

export interface NearestStringMatch {
  string: GuitarStringSpec;
  centsOff: number;
}

export function findNearestGuitarString(
  freqHz: number,
  strings: readonly GuitarStringSpec[] = STANDARD_STRING_SPECS,
): NearestStringMatch {
  let best = strings[0];
  let bestCents = centsBetween(freqHz, best.freqHz);

  for (let i = 1; i < strings.length; i += 1) {
    const candidate = strings[i];
    const cents = centsBetween(freqHz, candidate.freqHz);
    if (Math.abs(cents) < Math.abs(bestCents)) {
      best = candidate;
      bestCents = cents;
    }
  }

  return { string: best, centsOff: bestCents };
}
