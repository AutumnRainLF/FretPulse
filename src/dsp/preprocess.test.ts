import { describe, expect, it } from 'vitest';
import {
  AdaptiveNoiseGate,
  computeRmsAndPeak,
  dbFsToRms,
  removeDcOffset,
  rmsToDbFs,
} from './preprocess';

describe('preprocess', () => {
  it('computes RMS and peak accurately for a full-scale sine wave', () => {
    const n = 4800;
    const wave = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      wave[i] = Math.sin((2 * Math.PI * 440 * i) / 48000);
    }
    const { rms, peak } = computeRmsAndPeak(wave);
    expect(rms).toBeCloseTo(Math.SQRT1_2, 3);
    expect(peak).toBeCloseTo(1, 3);
  });

  it('removes DC offset cleanly', () => {
    const input = new Float32Array([0.5, 0.7, 0.3, 0.5]);
    const out = removeDcOffset(input);
    const mean = out.reduce((acc, v) => acc + v, 0) / out.length;
    expect(mean).toBeCloseTo(0, 6);
    expect(out[1]).toBeCloseTo(0.2, 6);
  });

  it('converts between RMS and dBFS symmetrically', () => {
    expect(rmsToDbFs(1)).toBeCloseTo(0, 6);
    expect(rmsToDbFs(0)).toBe(-96);
    expect(rmsToDbFs(dbFsToRms(-24))).toBeCloseTo(-24, 5);
  });

  it('gates room noise without letting loud sustain inflate the floor', () => {
    const gate = new AdaptiveNoiseGate({ minGateRms: 0.008, noiseMultiplier: 3.0, floorAlpha: 0.1 });
    for (let i = 0; i < 10; i += 1) {
      const r = gate.evaluate(0.002);
      expect(r.isSilent).toBe(true);
    }
    const quietFloor = gate.getNoiseFloorRms();

    const loud = gate.evaluate(0.25);
    expect(loud.isSilent).toBe(false);
    expect(gate.getNoiseFloorRms()).toBeCloseTo(quietFloor, 6);

    gate.setManualGateRms(0.1);
    expect(gate.evaluate(0.05).isSilent).toBe(true);
    expect(gate.evaluate(0.12).isSilent).toBe(false);
  });
});
