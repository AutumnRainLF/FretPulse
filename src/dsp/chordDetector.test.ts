import { describe, expect, it } from 'vitest';
import { lookupChordDefinition } from '../chart/chordDictionary';
import { GuitarChordDetector } from './chordDetector';
import { midiToFreq } from './musicTheory';

const TWELVE_CORE_CHORDS = [
  'C',
  'G',
  'D',
  'A',
  'E',
  'F',
  'Am',
  'Em',
  'Dm',
  'Bm',
  'G7',
  'E7',
] as const;

function synthesizeChordBuffer(chordName: string, sampleRate: number, length: number): Float32Array {
  const def = lookupChordDefinition(chordName);
  if (!def) throw new Error(`Unknown chord: ${chordName}`);

  const buf = new Float32Array(length);
  const weights = [1.0, 0.48, 0.25, 0.14];
  const noteCount = def.midiPitches.length;

  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    let sum = 0;
    for (let p = 0; p < noteCount; p += 1) {
      const f = midiToFreq(def.midiPitches[p]);
      // Emphasize lower bass strings slightly to mirror acoustic guitar body resonance
      const stringWeight = p === 0 ? 1.25 : 1.0;
      for (let h = 0; h < weights.length; h += 1) {
        sum += stringWeight * weights[h] * Math.sin(2 * Math.PI * f * (h + 1) * t);
      }
    }
    const noise = Math.sin(i * 12.9898) * 0.01;
    buf[i] = (sum / (noteCount * 2.1)) * 0.45 + noise;
  }
  return buf;
}

describe('GuitarChordDetector', () => {
  const sampleRate = 48000;
  const fftSize = 4096;

  it('achieves >= 91% Top-1 accuracy across the 12 core open/basic guitar chords', () => {
    let correct = 0;
    const misses: string[] = [];

    for (const chordName of TWELVE_CORE_CHORDS) {
      const detector = new GuitarChordDetector({ fftSize });
      const buf = synthesizeChordBuffer(chordName, sampleRate, fftSize);
      const est = detector.detectBuffer(buf, sampleRate);
      if (est?.chordName === chordName) {
        correct += 1;
      } else {
        misses.push(`${chordName} -> ${est?.chordName ?? 'null'} (${est?.confidence ?? 0})`);
      }
    }

    const accuracy = correct / TWELVE_CORE_CHORDS.length;
    expect(accuracy, `Misses: ${misses.join(', ')}`).toBeGreaterThanOrEqual(11 / 12);
  });

  it('cleanly disambiguates relative major/minor pairs (C vs Am, G vs Em)', () => {
    for (const chordName of ['C', 'Am', 'G', 'Em']) {
      const detector = new GuitarChordDetector({ fftSize });
      const buf = synthesizeChordBuffer(chordName, sampleRate, fftSize);
      const est = detector.detectBuffer(buf, sampleRate);
      expect(est?.chordName).toBe(chordName);
      expect(est!.confidence).toBeGreaterThan(0.65);
    }
  });

  it('detects chords via streaming pushFrame with 512-sample hops', () => {
    const detector = new GuitarChordDetector({ fftSize, evalHop: 1024 });
    // Provide enough chunks so >= 4096 new samples are pushed via 512-sample hops.
    const full = synthesizeChordBuffer('Em', sampleRate, fftSize + 4096);

    let last = null;
    for (let pos = 0; pos + 2048 <= full.length; pos += 512) {
      const chunk = full.subarray(pos, pos + 2048);
      last = detector.pushFrame(chunk, 512, sampleRate, 0.2);
    }
    expect(last?.chordName).toBe('Em');
  });

  it('returns null on pure silence', () => {
    const detector = new GuitarChordDetector({ fftSize, minRms: 0.01 });
    expect(detector.detectBuffer(new Float32Array(fftSize), sampleRate)).toBeNull();
  });
});
