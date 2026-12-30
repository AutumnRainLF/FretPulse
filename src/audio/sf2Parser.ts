/**
 * Pure TypeScript SoundFont 2/3 (SF2 / SF3 Ogg Vorbis) RIFF parser tailored for offline guitar
 * and drum kit playback. Zero DOM dependencies so it can be unit-tested directly in Node.
 */

export interface Sf2SampleData {
  id: number;
  name: string;
  sampleRate: number;
  originalPitch: number;
  pitchCorrectionCents: number;
  loopStart: number;
  loopEnd: number;
  isVorbis: boolean;
  /** Present for uncompressed SF2 PCM samples. */
  pcm: Float32Array | null;
  /** Present for SF3 Ogg Vorbis compressed samples (full OggS stream). */
  encodedOgg: Uint8Array | null;
}

export interface Sf2SampleZone {
  preset: number;
  bank: number;
  sampleId: number;
  keyLow: number;
  keyHigh: number;
  velLow: number;
  velHigh: number;
  rootKey: number;
  coarseTune: number;
  fineTune: number;
  /** Stereo pan in [-1, 1] decoded from SF2 generator 17 (-500..+500). */
  pan: number;
  /** Linear attenuation multiplier decoded from SF2 generator 48 (centibels). */
  attenuationGain: number;
  loopMode: number;
  releaseSec: number;
  sample: Sf2SampleData;
}

export interface Sf2TargetSpec {
  bank: number;
  preset: number;
}

export interface Sf2Bank {
  samples: Map<number, Sf2SampleData>;
  /** Keyed by `bank * 128 + preset`. */
  presets: Map<number, Sf2SampleZone[]>;
}

export const DEFAULT_SF2_TARGETS: readonly Sf2TargetSpec[] = [
  { bank: 0, preset: 24 }, // Nylon Guitar
  { bank: 0, preset: 25 }, // Steel Guitar
  { bank: 0, preset: 27 }, // Clean Electric Guitar
  { bank: 0, preset: 29 }, // Overdrive Electric Guitar
  { bank: 128, preset: 0 }, // Standard 1 Drum Kit
];

export function makePresetKey(bank: number, preset: number): number {
  return bank * 128 + preset;
}

interface ChunkRange {
  off: number;
  size: number;
}

interface GenMap {
  [oper: number]: number;
}

function readAscii(dv: DataView, off: number, len: number): string {
  let out = '';
  for (let i = 0; i < len; i += 1) {
    const ch = dv.getUint8(off + i);
    if (ch === 0) break;
    out += String.fromCharCode(ch);
  }
  return out.trim();
}

function timecentsToSeconds(tc: number | undefined, fallback = 0.28): number {
  if (tc === undefined || !Number.isFinite(tc)) return fallback;
  return Math.max(0.03, Math.min(4.0, Math.pow(2, tc / 1200)));
}

function parseGenRange(
  dv: DataView,
  genChunk: ChunkRange,
  startIdx: number,
  endIdx: number,
): GenMap {
  const map: GenMap = {};
  for (let idx = startIdx; idx < endIdx; idx += 1) {
    const pos = genChunk.off + idx * 4;
    if (pos + 4 > genChunk.off + genChunk.size) break;
    const oper = dv.getUint16(pos, true);
    map[oper] = dv.getUint16(pos + 2, true);
  }
  return map;
}

function toInt16(u16: number | undefined): number {
  if (u16 === undefined) return 0;
  return u16 >= 0x8000 ? u16 - 0x10000 : u16;
}

function parseByteRange(raw: number | undefined): [number, number] {
  if (raw === undefined) return [0, 127];
  const low = raw & 0xff;
  const high = (raw >> 8) & 0xff;
  return [low, high >= low ? high : 127];
}

function normalizeTargets(
  targets: readonly (number | Sf2TargetSpec)[],
): Set<number> {
  const set = new Set<number>();
  for (const t of targets) {
    if (typeof t === 'number') {
      set.add(makePresetKey(0, t));
    } else {
      set.add(makePresetKey(t.bank, t.preset));
    }
  }
  return set;
}

export function parseSf2Bank(
  buffer: ArrayBuffer,
  targetPresets: readonly (number | Sf2TargetSpec)[] = DEFAULT_SF2_TARGETS,
): Sf2Bank {
  const dv = new DataView(buffer);
  if (buffer.byteLength < 12 || readAscii(dv, 0, 4) !== 'RIFF' || readAscii(dv, 8, 4) !== 'sfbk') {
    throw new Error('Invalid SF2/SF3 file: missing RIFF/sfbk header.');
  }

  const chunks: Record<string, ChunkRange> = {};
  let pos = 12;
  while (pos + 8 <= buffer.byteLength) {
    const id = readAscii(dv, pos, 4);
    const size = dv.getUint32(pos + 4, true);
    if (id === 'LIST' && pos + 12 <= buffer.byteLength) {
      let sub = pos + 12;
      const end = Math.min(buffer.byteLength, pos + 8 + size);
      while (sub + 8 <= end) {
        const sid = readAscii(dv, sub, 4);
        const ssize = dv.getUint32(sub + 4, true);
        chunks[sid] = { off: sub + 8, size: ssize };
        sub += 8 + ssize + (ssize & 1);
      }
    }
    pos += 8 + size + (size & 1);
  }

  const required = ['smpl', 'phdr', 'pbag', 'pgen', 'inst', 'ibag', 'igen', 'shdr'];
  for (const name of required) {
    if (!chunks[name]) {
      throw new Error(`Invalid SF2/SF3 file: missing required subchunk "${name}".`);
    }
  }

  const smpl = chunks.smpl;
  const shdr = chunks.shdr;
  const phdr = chunks.phdr;
  const pbag = chunks.pbag;
  const pgen = chunks.pgen;
  const inst = chunks.inst;
  const ibag = chunks.ibag;
  const igen = chunks.igen;

  const sampleCount = Math.max(0, Math.floor(shdr.size / 46) - 1);
  const sampleCache = new Map<number, Sf2SampleData>();

  const getSample = (sampleId: number): Sf2SampleData | null => {
    if (sampleId < 0 || sampleId >= sampleCount) return null;
    const cached = sampleCache.get(sampleId);
    if (cached) return cached;

    const p = shdr.off + sampleId * 46;
    const name = readAscii(dv, p, 20);
    const start = dv.getUint32(p + 20, true);
    const end = dv.getUint32(p + 24, true);
    const startLoop = dv.getUint32(p + 28, true);
    const endLoop = dv.getUint32(p + 32, true);
    const sampleRate = dv.getUint32(p + 36, true) || 44100;
    const originalPitch = dv.getUint8(p + 40);
    const pitchCorrectionCents = dv.getInt8(p + 41);
    const sampleType = dv.getUint16(p + 44, true);
    const isVorbis = (sampleType & 0x0010) !== 0;

    if (end <= start) return null;

    if (isVorbis) {
      // SF3: start/end are byte offsets within smpl; loopStart/loopEnd are 0-based sample frames.
      const byteStart = smpl.off + start;
      const byteEnd = smpl.off + end;
      if (byteEnd > buffer.byteLength || byteEnd <= byteStart) return null;
      const encodedOgg = new Uint8Array(buffer.slice(byteStart, byteEnd));
      const data: Sf2SampleData = {
        id: sampleId,
        name,
        sampleRate,
        originalPitch: originalPitch >= 0 && originalPitch <= 127 ? originalPitch : 60,
        pitchCorrectionCents,
        loopStart: Math.max(0, startLoop),
        loopEnd: Math.max(0, endLoop),
        isVorbis: true,
        pcm: null,
        encodedOgg,
      };
      sampleCache.set(sampleId, data);
      return data;
    }

    // Standard SF2 uncompressed 16-bit PCM: start/end are 16-bit sample indices.
    const frameCount = Math.max(0, end - start);
    if (frameCount === 0 || smpl.off + end * 2 > buffer.byteLength) return null;

    const pcm = new Float32Array(frameCount);
    for (let i = 0; i < frameCount; i += 1) {
      pcm[i] = dv.getInt16(smpl.off + (start + i) * 2, true) / 32768;
    }

    const data: Sf2SampleData = {
      id: sampleId,
      name,
      sampleRate,
      originalPitch: originalPitch >= 0 && originalPitch <= 127 ? originalPitch : 60,
      pitchCorrectionCents,
      loopStart: Math.max(0, startLoop - start),
      loopEnd: Math.max(0, Math.min(frameCount, endLoop - start)),
      isVorbis: false,
      pcm,
      encodedOgg: null,
    };
    sampleCache.set(sampleId, data);
    return data;
  };

  const presetRecordCount = Math.max(0, Math.floor(phdr.size / 38) - 1);
  const instRecordCount = Math.max(0, Math.floor(inst.size / 22) - 1);
  const targetSet = normalizeTargets(targetPresets);
  const presets = new Map<number, Sf2SampleZone[]>();

  for (let pIdx = 0; pIdx < presetRecordCount; pIdx += 1) {
    const pOff = phdr.off + pIdx * 38;
    const presetNum = dv.getUint16(pOff + 20, true);
    const bankNum = dv.getUint16(pOff + 22, true);
    const presetKey = makePresetKey(bankNum, presetNum);
    if (!targetSet.has(presetKey)) continue;

    const pBagStart = dv.getUint16(pOff + 24, true);
    const pBagEnd = dv.getUint16(pOff + 38 + 24, true);

    let presetGlobal: GenMap = {};
    const zones: Sf2SampleZone[] = [];

    for (let pb = pBagStart; pb < pBagEnd; pb += 1) {
      const pgStart = dv.getUint16(pbag.off + pb * 4, true);
      const pgEnd = dv.getUint16(pbag.off + (pb + 1) * 4, true);
      const pGens = parseGenRange(dv, pgen, pgStart, pgEnd);

      const instId = pGens[41];
      if (instId === undefined) {
        if (pb === pBagStart) presetGlobal = pGens;
        continue;
      }
      if (instId >= instRecordCount) continue;

      const pMerged: GenMap = { ...presetGlobal, ...pGens };
      const [pKeyLow, pKeyHigh] = parseByteRange(pMerged[43]);
      const [pVelLow, pVelHigh] = parseByteRange(pMerged[44]);
      const pCoarse = toInt16(pMerged[51]);
      const pFine = toInt16(pMerged[52]);
      const pPan = pMerged[17] !== undefined ? toInt16(pMerged[17]) : 0;
      const pAtten = pMerged[48] !== undefined ? Math.max(0, toInt16(pMerged[48])) : 0;
      const pRelease = pMerged[38] !== undefined ? toInt16(pMerged[38]) : undefined;

      const iOff = inst.off + instId * 22;
      const iBagStart = dv.getUint16(iOff + 20, true);
      const iBagEnd = dv.getUint16(iOff + 22 + 20, true);

      let instGlobal: GenMap = {};
      for (let ib = iBagStart; ib < iBagEnd; ib += 1) {
        const igStart = dv.getUint16(ibag.off + ib * 4, true);
        const igEnd = dv.getUint16(ibag.off + (ib + 1) * 4, true);
        const iGens = parseGenRange(dv, igen, igStart, igEnd);

        const sampleId = iGens[53];
        if (sampleId === undefined) {
          if (ib === iBagStart) instGlobal = iGens;
          continue;
        }

        const merged: GenMap = { ...instGlobal, ...iGens };
        const [iKeyLow, iKeyHigh] = parseByteRange(merged[43]);
        const keyLow = Math.max(pKeyLow, iKeyLow);
        const keyHigh = Math.min(pKeyHigh, iKeyHigh);
        if (keyLow > keyHigh) continue;

        const [iVelLow, iVelHigh] = parseByteRange(merged[44]);
        const velLow = Math.max(pVelLow, iVelLow);
        const velHigh = Math.min(pVelHigh, iVelHigh);
        if (velLow > velHigh) continue;

        const sample = getSample(sampleId);
        if (!sample) continue;

        const overrideRoot = merged[58];
        const rootKey =
          overrideRoot !== undefined && overrideRoot >= 0 && overrideRoot <= 127
            ? overrideRoot
            : sample.originalPitch;

        const coarseTune = toInt16(merged[51]) + pCoarse;
        const fineTune = toInt16(merged[52]) + pFine + sample.pitchCorrectionCents;
        const rawPan = (merged[17] !== undefined ? toInt16(merged[17]) : 0) + pPan;
        const pan = Math.max(-1, Math.min(1, rawPan / 500));

        const rawAttenCb = (merged[48] !== undefined ? Math.max(0, toInt16(merged[48])) : 0) + pAtten;
        const clampedCb = Math.max(0, Math.min(480, rawAttenCb));
        // SF2 initialAttenuation is in tenths of a dB; scale gently so quiet layers stay audible
        const attenuationGain = Math.pow(10, -clampedCb / 400);

        const loopMode = merged[54] ?? 0;
        const releaseTc =
          merged[38] !== undefined ? toInt16(merged[38]) + (pRelease ?? 0) : pRelease;

        zones.push({
          preset: presetNum,
          bank: bankNum,
          sampleId,
          keyLow,
          keyHigh,
          velLow,
          velHigh,
          rootKey,
          coarseTune,
          fineTune,
          pan,
          attenuationGain,
          loopMode,
          releaseSec: timecentsToSeconds(releaseTc, 0.28),
          sample,
        });
      }
    }

    if (zones.length > 0) {
      const existing = presets.get(presetKey);
      if (existing) {
        existing.push(...zones);
      } else {
        presets.set(presetKey, zones);
      }
    }
  }

  return { samples: sampleCache, presets };
}

function deduplicateZones(zones: readonly Sf2SampleZone[]): Sf2SampleZone[] {
  const seen = new Set<string>();
  const out: Sf2SampleZone[] = [];
  for (const z of zones) {
    const key = `${z.sampleId}:${Math.round(z.pan * 100)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(z);
  }
  return out;
}

/**
 * Returns deduplicated zones covering the given MIDI key & velocity (preserving true stereo L/R
 * sample pairs while preventing duplicate velocity layers from stacking and phase-clipping).
 */
export function findZonesForMidi(
  bank: Sf2Bank,
  preset: number,
  midi: number,
  bankNum = 0,
  velocity = 96,
): Sf2SampleZone[] {
  const zones = bank.presets.get(makePresetKey(bankNum, preset));
  if (!zones || zones.length === 0) return [];

  const targetKey = Math.round(midi);
  const targetVel = Math.max(0, Math.min(127, Math.round(velocity)));

  let keyMatched = zones.filter((z) => targetKey >= z.keyLow && targetKey <= z.keyHigh);
  if (keyMatched.length === 0) {
    let bestKeyDist = Number.POSITIVE_INFINITY;
    for (const z of zones) {
      const center = (z.keyLow + z.keyHigh) / 2;
      const dist = Math.abs(targetKey - center);
      if (dist < bestKeyDist) {
        bestKeyDist = dist;
      }
    }
    keyMatched = zones.filter((z) => {
      const center = (z.keyLow + z.keyHigh) / 2;
      return Math.abs(Math.abs(targetKey - center) - bestKeyDist) < 0.01;
    });
  }

  let velMatched = keyMatched.filter((z) => targetVel >= z.velLow && targetVel <= z.velHigh);
  if (velMatched.length === 0) {
    let bestVelDist = Number.POSITIVE_INFINITY;
    for (const z of keyMatched) {
      const center = (z.velLow + z.velHigh) / 2;
      const dist = Math.abs(targetVel - center);
      if (dist < bestVelDist) {
        bestVelDist = dist;
      }
    }
    velMatched = keyMatched.filter((z) => {
      const center = (z.velLow + z.velHigh) / 2;
      return Math.abs(Math.abs(targetVel - center) - bestVelDist) < 0.01;
    });
  }

  return deduplicateZones(velMatched);
}

export function findZoneForMidi(
  bank: Sf2Bank,
  preset: number,
  midi: number,
  bankNum = 0,
  velocity = 96,
): Sf2SampleZone | null {
  return findZonesForMidi(bank, preset, midi, bankNum, velocity)[0] ?? null;
}
