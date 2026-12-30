import * as ToneMidiNs from '@tonejs/midi';
import type { Midi as MidiType } from '@tonejs/midi';
import { STANDARD_TUNING_MIDI } from '../../dsp/musicTheory';
import { identifyChordFromMidiPitches, lookupChordDefinition } from '../chordDictionary';
import { optimizeFingering } from '../fingeringOptimizer';
import { buildTempoMap, tickToMs } from '../tempoMap';
import type { ChartDocument, ChartNote, ChartTrack, TempoEvent, TimeSignatureEvent } from '../types';

type MidiConstructor = new (midiArray?: ArrayLike<number> | ArrayBuffer) => MidiType;

function getMidiCtor(): MidiConstructor {
  const ns = ToneMidiNs as unknown as {
    Midi?: MidiConstructor;
    default?: { Midi?: MidiConstructor };
  };
  const ctor = ns.Midi ?? ns.default?.Midi;
  if (!ctor) {
    throw new Error('无法加载 @tonejs/midi 解析器。');
  }
  return ctor;
}

function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').trim() || 'Untitled MIDI';
}

interface RawMidiNote {
  midi: number;
  ticks: number;
  durationTicks: number;
  startMs: number;
}

function groupSimultaneousNotes(
  notes: readonly RawMidiNote[],
  windowMs = 35,
): RawMidiNote[][] {
  if (notes.length === 0) return [];
  const sorted = [...notes].sort((a, b) => a.startMs - b.startMs || a.midi - b.midi);
  const groups: RawMidiNote[][] = [[sorted[0]]];

  for (let i = 1; i < sorted.length; i += 1) {
    const curr = sorted[i];
    const lastGroup = groups[groups.length - 1];
    if (curr.startMs - lastGroup[0].startMs <= windowMs) {
      lastGroup.push(curr);
    } else {
      groups.push([curr]);
    }
  }
  return groups;
}

export function parseMidiBytes(bytes: Uint8Array, fileName: string): ChartDocument {
  const MidiCtor = getMidiCtor();
  const midi = new MidiCtor(bytes);

  const ppq = midi.header.ppq > 0 ? Math.round(midi.header.ppq) : 480;

  const tempoInputs = midi.header.tempos
    .filter((t) => Number.isFinite(t.bpm) && t.bpm > 0)
    .map((t) => ({ tick: Math.max(0, Math.round(t.ticks)), bpm: t.bpm }));
  const tempoMap: TempoEvent[] = buildTempoMap(ppq, tempoInputs);

  const timeSignatures: TimeSignatureEvent[] = midi.header.timeSignatures.map((ts) => ({
    tick: Math.max(0, Math.round(ts.ticks)),
    numerator: ts.timeSignature[0] || 4,
    denominator: ts.timeSignature[1] || 4,
  }));

  const candidateTracks = midi.tracks
    .map((track, idx) => ({ track, idx }))
    .filter(
      ({ track }) =>
        track.notes.length > 0 && track.channel !== 9 && !track.instrument?.percussion,
    );

  // Prefer GM guitar tracks (programs 24..31).
  candidateTracks.sort((a, b) => {
    const pA = a.track.instrument?.number ?? -1;
    const pB = b.track.instrument?.number ?? -1;
    const gA = pA >= 24 && pA <= 31 ? 1 : 0;
    const gB = pB >= 24 && pB <= 31 ? 1 : 0;
    return gB - gA || a.idx - b.idx;
  });

  const tracks: ChartTrack[] = [];

  for (const { track, idx } of candidateTracks) {
    const rawNotes: RawMidiNote[] = track.notes.map((n) => {
      const ticks = Math.max(0, Math.round(n.ticks));
      return {
        midi: n.midi,
        ticks,
        durationTicks: Math.max(1, Math.round(n.durationTicks || ppq / 2)),
        startMs: tickToMs(ticks, ppq, tempoMap),
      };
    });

    const groups = groupSimultaneousNotes(rawNotes, 35);
    const singleQueue: RawMidiNote[] = [];
    const singleIndices: number[] = [];
    const chartNotes: ChartNote[] = [];
    let counter = 1;

    for (const group of groups) {
      const distinctPcs = new Set(group.map((n) => ((n.midi % 12) + 12) % 12));
      if (distinctPcs.size >= 3) {
        const midiPitches = group.map((n) => n.midi).sort((a, b) => a - b);
        const identified = identifyChordFromMidiPitches(midiPitches);
        const chordName = identified?.chordName ?? 'Chord';
        const def = identified ? lookupChordDefinition(identified.chordName, STANDARD_TUNING_MIDI, 0) : null;
        const rootPc = identified?.rootPc ?? (((midiPitches[0] % 12) + 12) % 12);
        const maxDur = Math.max(...group.map((n) => n.durationTicks));

        chartNotes.push({
          id: `m${idx}-c${counter++}`,
          kind: 'chord',
          startTick: group[0].ticks,
          durationTick: maxDur,
          startMs: 0,
          durationMs: 0,
          measureIndex: 0,
          beatIndex: 0,
          chordName,
          rootPc,
          midiPitches,
          voicing: def?.voicing,
          strumDir: 'auto',
        });
      } else {
        for (const n of group) {
          singleIndices.push(chartNotes.length);
          singleQueue.push(n);
          // Placeholder filled after Viterbi DP pass
          chartNotes.push({
            id: `m${idx}-n${counter++}`,
            kind: 'single',
            startTick: n.ticks,
            durationTick: n.durationTicks,
            startMs: 0,
            durationMs: 0,
            measureIndex: 0,
            beatIndex: 0,
            string: 1,
            fret: 0,
            midi: n.midi,
            technique: 'normal',
          });
        }
      }
    }

    if (singleQueue.length > 0) {
      const assignments = optimizeFingering(
        singleQueue.map((n) => n.midi),
        STANDARD_TUNING_MIDI,
        { capo: 0, maxFret: 20 },
      );
      for (let i = 0; i < assignments.length; i += 1) {
        const target = chartNotes[singleIndices[i]];
        if (target && target.kind === 'single') {
          target.string = assignments[i].string;
          target.fret = assignments[i].fret;
          target.midi = assignments[i].midi;
        }
      }
    }

    tracks.push({
      id: `midi-track-${idx + 1}`,
      name: track.name?.trim() || track.instrument?.name?.trim() || `MIDI 音轨 ${idx + 1}`,
      mode: 'mixed',
      difficulty: 'normal',
      notes: chartNotes,
    });
  }

  const title = midi.name?.trim() || stripExtension(fileName);
  const safeId = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  return {
    schemaVersion: '1.0',
    id: `midi-${safeId || 'chart'}-${Date.now().toString(36)}`,
    meta: {
      title,
      sourceFormat: 'midi',
      createdAt: new Date().toISOString(),
    },
    ppq,
    tuning: [...STANDARD_TUNING_MIDI],
    capo: 0,
    tempoMap,
    timeSignatures,
    sections: [],
    tracks,
  };
}
