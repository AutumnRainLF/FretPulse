import type { GuitarStringSpec } from './types';

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

/** Standard EADGBE tuning from low E (string 6) to high e (string 1). */
export const STANDARD_TUNING_MIDI = [40, 45, 50, 55, 59, 64] as const;

export const DEFAULT_A4_HZ = 440;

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
