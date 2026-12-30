import { describe, expect, it } from 'vitest';
import {
  STANDARD_STRING_SPECS,
  STANDARD_TUNING_MIDI,
  centsBetween,
  findNearestGuitarString,
  freqToMidi,
  midiToFreq,
  midiToNoteName,
} from './musicTheory';

describe('musicTheory', () => {
  it('converts MIDI and frequency accurately for A4 and low E2', () => {
    expect(STANDARD_TUNING_MIDI).toEqual([40, 45, 50, 55, 59, 64]);
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
    expect(freqToMidi(440)).toBeCloseTo(69, 6);
    expect(midiToFreq(40)).toBeCloseTo(82.4069, 3);
    expect(freqToMidi(82.4069)).toBeCloseTo(40, 3);
  });

  it('computes cents differences accurately', () => {
    expect(centsBetween(440, 440)).toBeCloseTo(0, 6);
    expect(centsBetween(midiToFreq(70), midiToFreq(69))).toBeCloseTo(100, 6);
    expect(centsBetween(midiToFreq(68), midiToFreq(69))).toBeCloseTo(-100, 6);
  });

  it('formats MIDI note names correctly', () => {
    expect(midiToNoteName(40)).toBe('E2');
    expect(midiToNoteName(45)).toBe('A2');
    expect(midiToNoteName(50)).toBe('D3');
    expect(midiToNoteName(55)).toBe('G3');
    expect(midiToNoteName(59)).toBe('B3');
    expect(midiToNoteName(64)).toBe('E4');
    expect(midiToNoteName(69)).toBe('A4');
  });

  it('matches all 6 open strings accurately including slight detuning', () => {
    for (const spec of STANDARD_STRING_SPECS) {
      const detunedHz = spec.freqHz * Math.pow(2, 12 / 1200);
      const match = findNearestGuitarString(detunedHz);
      expect(match.string.stringNumber).toBe(spec.stringNumber);
      expect(match.centsOff).toBeCloseTo(12, 4);
    }
  });
});
