import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findZoneForMidi, parseSf2Bank } from './sf2Parser';

describe('sf2Parser', () => {
  it('parses local sonivox.sf2 and resolves non-silent zones across E2..E5 for all 4 guitar tones', () => {
    const sf2Path = resolve(process.cwd(), 'public/soundfonts/sonivox.sf2');
    const raw = readFileSync(sf2Path);
    const arrayBuffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);

    const bank = parseSf2Bank(arrayBuffer, [24, 25, 27, 29]);

    for (const preset of [24, 25, 27, 29]) {
      const zones = bank.presets.get(preset);
      expect(zones, `Missing zones for GM preset ${preset}`).toBeDefined();
      expect(zones!.length).toBeGreaterThan(0);

      for (const midi of [40, 45, 50, 55, 59, 64, 76]) {
        const zone = findZoneForMidi(bank, preset, midi);
        expect(zone, `Missing zone for preset ${preset} midi ${midi}`).not.toBeNull();
        expect(zone!.sample.pcm.length).toBeGreaterThan(100);

        let sumSq = 0;
        for (let i = 0; i < Math.min(2048, zone!.sample.pcm.length); i += 1) {
          sumSq += zone!.sample.pcm[i] * zone!.sample.pcm[i];
        }
        const rms = Math.sqrt(sumSq / Math.min(2048, zone!.sample.pcm.length));
        expect(rms).toBeGreaterThan(0.001);
      }
    }
  });
});
