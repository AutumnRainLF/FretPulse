/**
 * Pure TypeScript SoundFont 2 (SF2) RIFF parser tailored for offline guitar playback.
 * Zero DOM dependencies so it can be unit-tested directly in Node.
 */

export interface Sf2SampleData {
  id: number;
  name: string;
  sampleRate: number;
  originalPitch: number;
  pitchCorrectionCents: number;
  loopStart: number;
  loopEnd: number;
  pcm: Float32Array;
}

export interface Sf2SampleZone {
  preset: number;
  bank: number;
  sampleId: number;
  keyLow: number;
  keyHigh: number;
  rootKey: number;
  coarseTune: number;
  fineTune: number;
  loopMode: number;
  releaseSec: number;
  sample: Sf2SampleData;
}

export interface Sf2Bank {
  samples: Map<number, Sf2SampleData>;
  presets: Map<number, Sf2SampleZone[]>;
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

function timecentsToSeconds(tc: number | undefined, fallback = 0.25): number {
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
    // Keep raw uint16 for range/index operators, decode signed for tuning/timecents when read.
    map[oper] = dv.getUint16(pos + 2, true);
  }
  return map;
}

function toInt16(u16: number | undefined): number {
  if (u16 === undefined) return 0;
  return u16 >= 0x8000 ? u16 - 0x10000 : u16;
}

function parseKeyRange(raw: number | undefined): [number, number] {
  if (raw === undefined) return [0, 127];
  const low = raw & 0xff;
  const high = (raw >> 8) & 0xff;
  return [low, high >= low ? high : 127];
}

export function parseSf2Bank(
  buffer: ArrayBuffer,
  targetPresets: readonly number[] = [24, 25, 27, 29],
): Sf2Bank {
  const dv = new DataView(buffer);
  if (buffer.byteLength < 12 || readAscii(dv, 0, 4) !== 'RIFF' || readAscii(dv, 8, 4) !== 'sfbk') {
    throw new Error('Invalid SF2 file: missing RIFF/sfbk header.');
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
      throw new Error(`Invalid SF2 file: missing required subchunk "${name}".`);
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
      pcm,
    };
    sampleCache.set(sampleId, data);
    return data;
  };

  const presetRecordCount = Math.max(0, Math.floor(phdr.size / 38) - 1);
  const instRecordCount = Math.max(0, Math.floor(inst.size / 22) - 1);
  const targetSet = new Set(targetPresets);
  const presets = new Map<number, Sf2SampleZone[]>();

  for (let pIdx = 0; pIdx < presetRecordCount; pIdx += 1) {
    const pOff = phdr.off + pIdx * 38;
    const presetNum = dv.getUint16(pOff + 20, true);
    const bankNum = dv.getUint16(pOff + 22, true);
    if (bankNum !== 0 || !targetSet.has(presetNum)) continue;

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
      const [pKeyLow, pKeyHigh] = parseKeyRange(pMerged[43]);
      const pCoarse = toInt16(pMerged[51]);
      const pFine = toInt16(pMerged[52]);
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
        const [iKeyLow, iKeyHigh] = parseKeyRange(merged[43]);
        const keyLow = Math.max(pKeyLow, iKeyLow);
        const keyHigh = Math.min(pKeyHigh, iKeyHigh);
        if (keyLow > keyHigh) continue;

        const sample = getSample(sampleId);
        if (!sample) continue;

        const overrideRoot = merged[58];
        const rootKey =
          overrideRoot !== undefined && overrideRoot >= 0 && overrideRoot <= 127
            ? overrideRoot
            : sample.originalPitch;

        const coarseTune = toInt16(merged[51]) + pCoarse;
        const fineTune = toInt16(merged[52]) + pFine + sample.pitchCorrectionCents;
        const loopMode = merged[54] ?? 0;
        const releaseTc =
          merged[38] !== undefined ? toInt16(merged[38]) + (pRelease ?? 0) : pRelease;

        zones.push({
          preset: presetNum,
          bank: bankNum,
          sampleId,
          keyLow,
          keyHigh,
          rootKey,
          coarseTune,
          fineTune,
          loopMode,
          releaseSec: timecentsToSeconds(releaseTc, 0.25),
          sample,
        });
      }
    }

    if (zones.length > 0) {
      presets.set(presetNum, zones);
    }
  }

  return { samples: sampleCache, presets };
}

export function findZoneForMidi(
  bank: Sf2Bank,
  preset: number,
  midi: number,
): Sf2SampleZone | null {
  const zones = bank.presets.get(preset);
  if (!zones || zones.length === 0) return null;

  const target = Math.round(midi);
  for (const z of zones) {
    if (target >= z.keyLow && target <= z.keyHigh) {
      return z;
    }
  }

  // Fallback to closest key-range zone if outside range
  let best = zones[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const z of zones) {
    const center = (z.keyLow + z.keyHigh) / 2;
    const dist = Math.abs(target - center);
    if (dist < bestDist) {
      bestDist = dist;
      best = z;
    }
  }
  return best;
}
