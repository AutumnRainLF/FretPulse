import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SF2_TARGETS,
  findZonesForMidi,
  makePresetKey,
  parseSf2Bank,
} from './sf2Parser';

function hasValidSamplePayload(zone: { sample: { isVorbis: boolean; encodedOgg: Uint8Array | null; pcm: Float32Array | null } }): boolean {
  if (zone.sample.isVorbis) {
    const ogg = zone.sample.encodedOgg;
    if (!ogg || ogg.length < 32) return false;
    const magic = String.fromCharCode(ogg[0], ogg[1], ogg[2], ogg[3]);
    return magic === 'OggS';
  }
  const pcm = zone.sample.pcm;
  if (!pcm || pcm.length < 100) return false;
  let sumSq = 0;
  const n = Math.min(2048, pcm.length);
  for (let i = 0; i < n; i += 1) {
    sumSq += pcm[i] * pcm[i];
  }
  return Math.sqrt(sumSq / n) > 0.001;
}

describe('sf2Parser (GeneralUser GS SF3)', () => {
  it('parses local default.sf3 guitar presets (24/25/27/29) across E2..E5 and Standard Drum Kit (bank 128 prog 0)', () => {
    const sf3Path = resolve(process.cwd(), 'public/soundfonts/default.sf3');
    const raw = readFileSync(sf3Path);
    const arrayBuffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);

    const bank = parseSf2Bank(arrayBuffer, DEFAULT_SF2_TARGETS);

    for (const preset of [24, 25, 27, 29]) {
      const zones = bank.presets.get(makePresetKey(0, preset));
      expect(zones, `Missing zones for GM guitar preset ${preset}`).toBeDefined();
      expect(zones!.length).toBeGreaterThan(0);

      for (const midi of [40, 45, 50, 55, 59, 64, 76]) {
        const matched = findZonesForMidi(bank, preset, midi, 0, 96);
        expect(matched.length, `Missing zones for preset ${preset} midi ${midi}`).toBeGreaterThan(0);
        for (const z of matched) {
          expect(
            hasValidSamplePayload(z),
            `Invalid sample payload for preset ${preset} midi ${midi} sample ${z.sample.name}`,
          ).toBe(true);
        }
      }
    }

    // Verify velocity-layer filtering & deduplication prevent 4x stacking on Nylon (24) and Clean (27)
    for (const preset of [24, 27]) {
      const matched = findZonesForMidi(bank, preset, 50, 0, 96);
      expect(matched.length).toBeGreaterThanOrEqual(1);
      expect(matched.length).toBeLessThanOrEqual(2);
      for (const z of matched) {
        expect(z.velLow).toBeLessThanOrEqual(96);
        expect(z.velHigh).toBeGreaterThanOrEqual(96);
      }
    }

    // Standard 1 Drum Kit (bank 128, preset 0): Kick 36, Snare 38, Closed Hi-Hat 42
    const drumZones = bank.presets.get(makePresetKey(128, 0));
    expect(drumZones, 'Missing zones for GM Standard Drum Kit').toBeDefined();
    expect(drumZones!.length).toBeGreaterThan(10);

    for (const midi of [36, 38, 42]) {
      const matched = findZonesForMidi(bank, 0, midi, 128, 96);
      expect(matched.length, `Missing drum zone for MIDI ${midi}`).toBeGreaterThan(0);
      expect(hasValidSamplePayload(matched[0]), `Invalid drum payload for MIDI ${midi}`).toBe(true);
    }
  });
});
