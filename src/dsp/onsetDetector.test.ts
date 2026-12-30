import { describe, expect, it } from 'vitest';
import { PluckOnsetDetector } from './onsetDetector';

function synthesizeRepeatedPlucks(
  pluckTimesSec: readonly number[],
  freqHz: number,
  durationSec: number,
  sampleRate: number,
): Float32Array {
  const n = Math.round(durationSec * sampleRate);
  const out = new Float32Array(n);

  for (let pIdx = 0; pIdx < pluckTimesSec.length; pIdx += 1) {
    const start = Math.round(pluckTimesSec[pIdx] * sampleRate);
    for (let i = start; i < n; i += 1) {
      const dt = (i - start) / sampleRate;
      const env = Math.exp(-dt * 12) * Math.min(1, dt / 0.003);
      // Include pluck transient pick-noise in first 8ms
      const noise = dt < 0.008 ? Math.sin(i * 12.9898 + pIdx) * 0.45 * (1 - dt / 0.008) : 0;
      const tone =
        0.65 * Math.sin(2 * Math.PI * freqHz * dt) +
        0.28 * Math.sin(2 * Math.PI * freqHz * 2 * dt) +
        0.15 * Math.sin(2 * Math.PI * freqHz * 3 * dt);
      out[i] += (tone * 0.45 + noise) * env;
    }
  }
  return out;
}

describe('PluckOnsetDetector', () => {
  const sampleRate = 48000;
  const frameSize = 1024;
  const hopSize = 512;

  it('detects all 4 consecutive identical-pitch E2 plucks at 120 BPM without double-triggering', () => {
    const pluckTimes = [0.2, 0.45, 0.7, 0.95];
    const audio = synthesizeRepeatedPlucks(pluckTimes, 82.4069, 1.35, sampleRate);
    const detector = new PluckOnsetDetector({ fftSize: frameSize, minRms: 0.01 });

    const detectedTimes: number[] = [];
    for (let pos = 0; pos + frameSize <= audio.length; pos += hopSize) {
      const frame = audio.subarray(pos, pos + frameSize);
      const timeSec = (pos + frameSize) / sampleRate;
      const onset = detector.detect(frame, timeSec);
      if (onset) {
        detectedTimes.push(timeSec);
      }
    }

    expect(detectedTimes.length).toBe(4);
    for (let i = 0; i < pluckTimes.length; i += 1) {
      expect(Math.abs(detectedTimes[i] - pluckTimes[i])).toBeLessThan(0.045);
    }
  });

  it('produces zero false positives on silence and steady constant sustain', () => {
    const detector = new PluckOnsetDetector({ fftSize: frameSize, minRms: 0.01 });

    // Pure silence
    const silence = new Float32Array(frameSize);
    for (let i = 0; i < 20; i += 1) {
      expect(detector.detect(silence, i * 0.01)).toBeNull();
    }

    // Warm up with a few frames of the steady sine tone (the initial jump from silence is a real onset)
    const steady = new Float32Array(frameSize);
    for (let i = 0; i < frameSize; i += 1) {
      steady[i] = Math.sin((2 * Math.PI * 110 * i) / sampleRate) * 0.2;
    }
    for (let i = 20; i < 24; i += 1) {
      detector.detect(steady, i * (hopSize / sampleRate));
    }
    let steadyHits = 0;
    for (let i = 24; i < 84; i += 1) {
      const timeSec = i * (hopSize / sampleRate);
      if (detector.detect(steady, timeSec)) {
        steadyHits += 1;
      }
    }
    expect(steadyHits).toBe(0);
  });
});
