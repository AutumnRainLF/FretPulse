import { strFromU8, unzipSync } from 'fflate';
import { STANDARD_TUNING_MIDI } from '../../dsp/musicTheory';
import { identifyChordFromMidiPitches } from '../chordDictionary';
import type {
  ChartDocument,
  ChartNote,
  ChartTrack,
  GuitarStringNumber,
  NoteTechnique,
  SectionMarker,
  SourceFormat,
  TempoEvent,
  TimeSignatureEvent,
} from '../types';

function clampStringNumber(n: number): GuitarStringNumber {
  if (n <= 1) return 1;
  if (n >= 6) return 6;
  return n as GuitarStringNumber;
}

function makeId(prefix: string, seed: string): string {
  const safe = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return `${prefix}-${safe || 'chart'}-${Date.now().toString(36)}`;
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').trim() || 'Untitled Chart';
}

function extractXmlFromMxl(bytes: Uint8Array): Uint8Array | null {
  const entries = unzipSync(bytes);
  const containerBytes = entries['META-INF/container.xml'];
  if (containerBytes) {
    const containerXml = strFromU8(containerBytes);
    const match = /full-path="([^"]+)"/.exec(containerXml);
    if (match && entries[match[1]]) {
      return entries[match[1]];
    }
  }
  const fallbackName = Object.keys(entries).find(
    (name) =>
      !name.startsWith('META-INF/') &&
      (name.toLowerCase().endsWith('.xml') || name.toLowerCase().endsWith('.musicxml')),
  );
  return fallbackName ? entries[fallbackName] : null;
}

interface AlphaTabNoteLike {
  string: number;
  fret: number;
  realValue: number;
  isTieDestination?: boolean;
  isHammerPullOrigin?: boolean;
  isPalmMute?: boolean;
  hasBend?: boolean;
  slideOutType?: number;
}

function mapAlphaTabTechnique(note: AlphaTabNoteLike): NoteTechnique {
  if (note.isHammerPullOrigin) return 'hammer';
  if (note.hasBend) return 'bend';
  if (note.isPalmMute) return 'mute';
  if (typeof note.slideOutType === 'number' && note.slideOutType > 0) return 'slide';
  return 'normal';
}

export async function parseAlphaTabBytes(
  bytes: Uint8Array,
  fileName: string,
  sourceFormat: Extract<SourceFormat, 'gp' | 'musicxml'>,
): Promise<ChartDocument> {
  const alphaTab = await import('@coderline/alphatab');
  const settings = new alphaTab.Settings();

  let score: ReturnType<typeof alphaTab.importer.ScoreLoader.loadScoreFromBytes>;
  try {
    score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings);
  } catch (err) {
    if (fileName.toLowerCase().endsWith('.mxl')) {
      const xmlBytes = extractXmlFromMxl(bytes);
      if (!xmlBytes) {
        throw new Error(`无法从 MXL 压缩包「${fileName}」中找到 MusicXML 文件。`);
      }
      score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(xmlBytes, settings);
    } else {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`AlphaTab 解析「${fileName}」失败：${msg}`);
    }
  }

  const ppq = 960;
  const tempoPoints: TempoEvent[] = [
    { tick: 0, bpm: score.tempo > 0 ? score.tempo : 120, startMs: 0 },
  ];
  const timeSignatures: TimeSignatureEvent[] = [];
  const sections: SectionMarker[] = [];

  for (const mb of score.masterBars) {
    const barStartTick = Math.max(0, Math.round(mb.start));
    const barDuration = Math.max(1, Math.round(mb.calculateDuration()));

    if (mb.timeSignatureNumerator > 0 && mb.timeSignatureDenominator > 0) {
      const prevTs = timeSignatures[timeSignatures.length - 1];
      if (
        !prevTs ||
        prevTs.numerator !== mb.timeSignatureNumerator ||
        prevTs.denominator !== mb.timeSignatureDenominator
      ) {
        timeSignatures.push({
          tick: barStartTick,
          numerator: mb.timeSignatureNumerator,
          denominator: mb.timeSignatureDenominator,
        });
      }
    }

    if (mb.tempoAutomations && mb.tempoAutomations.length > 0) {
      for (const auto of mb.tempoAutomations) {
        if (auto.value > 0) {
          const tick = barStartTick + Math.round((auto.ratioPosition ?? 0) * barDuration);
          tempoPoints.push({ tick, bpm: auto.value, startMs: 0 });
        }
      }
    }

    if (mb.section && mb.section.text) {
      sections.push({
        label: mb.section.text,
        startTick: barStartTick,
        startMs: 0,
      });
    }
  }

  // Prefer 6-string / GM guitar tracks (program 24..31), exclude percussion.
  const rawTracks = score.tracks
    .map((track, idx) => ({ track, idx }))
    .filter(({ track }) => !track.staves[0]?.isPercussion);

  rawTracks.sort((a, b) => {
    const progA = a.track.playbackInfo?.program ?? -1;
    const progB = b.track.playbackInfo?.program ?? -1;
    const isGuitarA = progA >= 24 && progA <= 31 ? 1 : 0;
    const isGuitarB = progB >= 24 && progB <= 31 ? 1 : 0;
    const isSixA = (a.track.staves[0]?.tuning?.length ?? 0) === 6 ? 1 : 0;
    const isSixB = (b.track.staves[0]?.tuning?.length ?? 0) === 6 ? 1 : 0;
    return isGuitarB + isSixB - (isGuitarA + isSixA) || a.idx - b.idx;
  });

  const primaryStaff = rawTracks[0]?.track.staves[0];
  // IMPORTANT: AlphaTab staff.tuning is HIGH-to-LOW (e.g. [64,59,55,50,45,40]).
  // ChartDocument.tuning is LOW-to-HIGH ([40,45,50,55,59,64]).
  const primaryTuning =
    primaryStaff?.tuning && primaryStaff.tuning.length === 6
      ? [...primaryStaff.tuning].reverse()
      : [...STANDARD_TUNING_MIDI];
  const capo = primaryStaff?.capo ?? 0;

  const tracks: ChartTrack[] = [];

  for (const { track, idx } of rawTracks) {
    const staff = track.staves[0];
    if (!staff) continue;
    const stringCount = staff.tuning?.length || 6;
    const notes: ChartNote[] = [];
    let noteCounter = 1;

    for (const bar of staff.bars) {
      const voice = bar.voices[0];
      if (!voice) continue;

      for (const beat of voice.beats) {
        if (beat.isRest || !beat.notes || beat.notes.length === 0) continue;

        const validNotes = beat.notes.filter((n) => !n.isTieDestination);
        if (validNotes.length === 0) continue;

        const startTick = Math.max(0, Math.round(beat.absolutePlaybackStart));
        const durationTick = Math.max(1, Math.round(beat.playbackDuration || ppq / 2));

        if (validNotes.length === 1) {
          const n = validNotes[0];
          // IMPORTANT: AlphaTab note.string is inverted (1 = lowest E2, 6 = highest e4).
          const stringNum = clampStringNumber(stringCount - n.string + 1);
          notes.push({
            id: `t${idx}-n${noteCounter++}`,
            kind: 'single',
            startTick,
            durationTick,
            startMs: 0,
            durationMs: 0,
            measureIndex: bar.index,
            beatIndex: 0,
            string: stringNum,
            fret: Math.max(0, n.fret),
            midi: n.realValue,
            technique: mapAlphaTabTechnique(n),
          });
        } else {
          const voicing: Array<number | null> = new Array(6).fill(null);
          const midiPitches: number[] = [];

          for (const n of validNotes) {
            const stringNum = clampStringNumber(stringCount - n.string + 1);
            voicing[6 - stringNum] = Math.max(0, n.fret);
            midiPitches.push(n.realValue);
          }

          midiPitches.sort((a, b) => a - b);
          const chordLabel = beat.chord?.name?.trim();
          const detected = chordLabel ? null : identifyChordFromMidiPitches(midiPitches);
          const chordName = chordLabel || detected?.chordName || 'Chord';
          const rootPc =
            detected?.rootPc ?? (((Math.round(midiPitches[0]) % 12) + 12) % 12);

          notes.push({
            id: `t${idx}-c${noteCounter++}`,
            kind: 'chord',
            startTick,
            durationTick,
            startMs: 0,
            durationMs: 0,
            measureIndex: bar.index,
            beatIndex: 0,
            chordName,
            rootPc,
            midiPitches,
            voicing,
            strumDir: 'auto',
          });
        }
      }
    }

    if (notes.length === 0) continue;

    tracks.push({
      id: `track-${idx + 1}`,
      name: track.name?.trim() || `音轨 ${idx + 1}`,
      mode: 'mixed',
      difficulty: 'normal',
      notes,
    });
  }

  return {
    schemaVersion: '1.0',
    id: makeId(sourceFormat, score.title || stripExtension(fileName)),
    meta: {
      title: score.title?.trim() || stripExtension(fileName),
      artist: score.artist?.trim() || undefined,
      sourceFormat,
      createdAt: new Date().toISOString(),
    },
    ppq,
    tuning: primaryTuning,
    capo,
    tempoMap: tempoPoints,
    timeSignatures,
    sections,
    tracks,
  };
}
