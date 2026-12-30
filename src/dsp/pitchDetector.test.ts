import { describe, expect, it } from 'vitest';
import { STANDARD_STRING_SPECS, centsBetween, midiToFreq } from './musicTheory';
import { GuitarPitchDetector } from './pitchDetector';

function synthesizeHarmonicGuitarWave(
  freqHz: number,
  sampleRate: number,
  length: number,
  amplitude = 0.35,
  dcOffset = 0,
): Float32Array {
  const buf = new Float32Array(length);
  const weights = [1.0, 0.45, 0.22, 0.12];
  const norm = weights.reduce((a, b) => a + b, 0);

  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    let sample = 0;
    for (let h = 0; h < weights.length; h += 1) {
      sample += weights[h] * Math.sin(2 * Math.PI * freqHz * (h + 1) * t);
    }
    buf[i] = (sample / norm) * amplitude + dcOffset;
  }
  return buf;
}

describe('GuitarPitchDetector', () => {
  const sampleRate = 48000;
  const frameSize = 2048;

  it('detects all 6 open strings and high E5 within ±8 cents with high clarity', () => {
    const targets = [
      ...STANDARD_STRING_SPECS.map((s) => ({ name: s.noteName, freqHz: s.freqHz })),
      { name: 'E5', freqHz: midiToFreq(76) },
    ];

    for (const target of targets) {
      const detector = new GuitarPitchDetector({ frameSize });
      const wave = synthesizeHarmonicGuitarWave(target.freqHz, sampleRate, frameSize, 0.35, 0.02);
      const result = detector.detect(wave, sampleRate);
      expect(result, `Expected pitch for ${target.name}`).not.toBeNull();
      const errCents = Math.abs(centsBetween(result!.freqHz, target.freqHz));
      expect(errCents, `${target.name} error ${errCents.toFixed(2)} cents`).toBeLessThanOrEqual(8);
      expect(result!.clarity).toBeGreaterThan(0.9);
      expect(result!.noteName).toBe(target.name);
    }
  });

  it('rejects pure silence and very low-level noise', () => {
    const detector = new GuitarPitchDetector({ frameSize, minRms: 0.008 });
    const silence = new Float32Array(frameSize);
    expect(detector.detect(silence, sampleRate)).toBeNull();

    const tinyNoise = new Float32Array(frameSize);
    for (let i = 0; i < frameSize; i += 1) {
      // Deterministic pseudo-noise below gate
      tinyNoise[i] = Math.sin(i * 12.9898) * 0.002;
    }
    expect(detector.detect(tinyNoise, sampleRate)).toBeNull();
  });

  it('guards against single-frame harmonic octave-doubling glitches', () => {
    const detector = new GuitarPitchDetector({ frameSize, medianWindow: 3 });
    const e2 = midiToFreq(40);
    const e3 = midiToFreq(52);

    const fundamentalFrame = synthesizeHarmonicGuitarWave(e2, sampleRate, frameSize, 0.3);
    const octaveGlitchFrame = synthesizeHarmonicGuitarWave(e3, sampleRate, frameSize, 0.28);

    // Establish stable E2 pitch
    expect(detector.detect(fundamentalFrame, sampleRate)?.noteName).toBe('E2');
    expect(detector.detect(fundamentalFrame, sampleRate)?.noteName).toBe('E2');

    // Inject a single octave-doubling frame; guard should hold E2
    const duringGlitch = detector.detect(octaveGlitchFrame, sampleRate);
    expect(duringGlitch).not.toBeNull();
    expect(Math.abs(centsBetween(duringGlitch!.freqHz, e2))).toBeLessThanOrEqual(10);

    // Recovery back to fundamental stays locked
    const afterGlitch = detector.detect(fundamentalFrame, sampleRate);
    expect(afterGlitch?.noteName).toBe('E2');
  });
});
