import * as ToneMidiNs from '@tonejs/midi';
import type { Midi as MidiType } from '@tonejs/midi';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { compileChartFromBytes, compileChartFromText } from '../compiler';
import { DEMO_CHART_PRESETS } from '../demoCharts';
import type { SingleChartNote } from '../types';

type MidiCtor = new (midiArray?: ArrayLike<number> | ArrayBuffer) => MidiType;

function getMidiCtor(): MidiCtor {
  const ns = ToneMidiNs as unknown as { Midi?: MidiCtor; default?: { Midi?: MidiCtor } };
  return (ns.Midi ?? ns.default?.Midi)!;
}

describe('sheet music adapters & compiler', () => {
  it('parses MusicXML with mid-song BPM & time-signature changes (< 1ms error) and inverted AlphaTab strings', async () => {
    const preset = DEMO_CHART_PRESETS.find((p) => p.id === 'demo-musicxml-tempo')!;
    const { chart, warnings } = await compileChartFromText({
      fileName: preset.fileName,
      text: preset.content,
    });

    expect(chart.meta.sourceFormat).toBe('musicxml');
    expect(chart.tuning).toEqual([40, 45, 50, 55, 59, 64]);
    expect(chart.tempoMap.map((t) => [t.tick, t.bpm])).toEqual([
      [0, 100],
      [3840, 130],
    ]);
    expect(chart.timeSignatures.map((ts) => [ts.tick, ts.numerator, ts.denominator])).toEqual([
      [0, 4, 4],
      [3840, 3, 4],
    ]);
    expect(warnings).toEqual([]);

    const notes = chart.tracks[0].notes as SingleChartNote[];
    expect(notes).toHaveLength(7);

    // AlphaTab inverted string numbers must be normalized to 6=low E, 1=high e.
    expect([notes[0].string, notes[0].fret, notes[0].midi]).toEqual([6, 0, 40]);
    expect([notes[1].string, notes[1].fret, notes[1].midi]).toEqual([5, 0, 45]);
    expect([notes[5].string, notes[5].fret, notes[5].midi]).toEqual([1, 0, 64]);
    expect([notes[6].string, notes[6].fret, notes[6].midi]).toEqual([1, 3, 67]);

    // 4 beats at 100 BPM = 2400 ms; next beat at 130 BPM = +461.538 ms
    expect(Math.abs(notes[4].startMs - 2400)).toBeLessThan(1);
    expect(Math.abs(notes[5].startMs - (2400 + 60000 / 130))).toBeLessThan(1);
  });

  it('parses compressed .mxl archives via fflate unzip fallback', async () => {
    const xmlPreset = DEMO_CHART_PRESETS.find((p) => p.id === 'demo-musicxml-tempo')!;
    const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>`;
    const mxlBytes = zipSync({
      'META-INF/container.xml': strToU8(containerXml),
      'score.xml': strToU8(xmlPreset.content),
    });

    const { chart } = await compileChartFromBytes({
      fileName: 'tempo-shift.mxl',
      bytes: mxlBytes,
    });
    expect(chart.meta.sourceFormat).toBe('musicxml');
    expect(chart.tracks[0].notes).toHaveLength(7);
  });

  it('parses MIDI bytes with tempo/meter changes, filters drum track, optimizes fingering, and detects chords', async () => {
    const Midi = getMidiCtor();
    const midi = new Midi();
    midi.name = 'MIDI Tempo Test';
    const ppq = midi.header.ppq; // 480

    midi.header.tempos.push({ ticks: 0, bpm: 100 });
    midi.header.tempos.push({ ticks: ppq * 4, bpm: 130 });
    midi.header.timeSignatures.push({ ticks: 0, timeSignature: [4, 4] });
    midi.header.timeSignatures.push({ ticks: ppq * 4, timeSignature: [3, 4] });
    midi.header.update();

    // Drum track (channel 9) should be excluded
    const drumTrack = midi.addTrack();
    drumTrack.name = 'Drums';
    drumTrack.channel = 9;
    drumTrack.addNote({ midi: 36, ticks: 0, durationTicks: ppq });

    // Guitar track (GM program 25 = Acoustic Steel Guitar)
    const guitarTrack = midi.addTrack();
    guitarTrack.name = 'Steel Guitar';
    guitarTrack.instrument.number = 25;
    guitarTrack.addNote({ midi: 40, ticks: 0, durationTicks: ppq });
    guitarTrack.addNote({ midi: 45, ticks: ppq, durationTicks: ppq });
    // Em chord at start of bar 2 (tick = ppq*4 -> 2400 ms)
    for (const p of [40, 47, 52, 55, 59, 64]) {
      guitarTrack.addNote({ midi: p, ticks: ppq * 4, durationTicks: ppq * 2 });
    }

    const bytes = midi.toArray();
    const { chart } = await compileChartFromBytes({
      fileName: 'test-riff.mid',
      bytes,
    });

    expect(chart.meta.sourceFormat).toBe('midi');
    expect(chart.tracks).toHaveLength(1);
    expect(chart.tracks[0].name).toBe('Steel Guitar');

    const notes = chart.tracks[0].notes;
    expect(notes).toHaveLength(3);
    expect(notes[0].kind).toBe('single');
    expect((notes[0] as SingleChartNote).string).toBe(6);
    expect((notes[0] as SingleChartNote).fret).toBe(0);
    expect(Math.abs(notes[1].startMs - 600)).toBeLessThan(1);

    expect(notes[2].kind).toBe('chord');
    if (notes[2].kind === 'chord') {
      expect(notes[2].chordName).toBe('Em');
      expect(Math.abs(notes[2].startMs - 2400)).toBeLessThan(1);
    }
  });

  it('parses ASCII guitar tab with 2-digit frets, hammer-ons, and chords', async () => {
    const preset = DEMO_CHART_PRESETS.find((p) => p.id === 'demo-em-riff')!;
    const { chart } = await compileChartFromText({
      fileName: preset.fileName,
      text: preset.content,
    });

    expect(chart.meta.sourceFormat).toBe('ascii_tab');
    expect(chart.tempoMap[0].bpm).toBe(100);
    const notes = chart.tracks[0].notes;

    const fret12 = notes.find((n) => n.kind === 'single' && n.fret === 12) as SingleChartNote | undefined;
    expect(fret12).toBeDefined();
    expect(fret12!.string).toBe(1);
    expect(fret12!.midi).toBe(76);

    const hammer = notes.find((n) => n.kind === 'single' && n.technique === 'hammer');
    expect(hammer).toBeDefined();

    const emChord = notes.find((n) => n.kind === 'chord');
    expect(emChord).toBeDefined();
    if (emChord && emChord.kind === 'chord') {
      expect(emChord.chordName).toBe('Em');
      expect(emChord.voicing).toEqual([0, 2, 2, 0, 0, 0]);
    }
  });

  it('parses ChordPro directives, sections, capo, and chord voicings', async () => {
    const preset = DEMO_CHART_PRESETS.find((p) => p.id === 'demo-pop-chords')!;
    const { chart } = await compileChartFromText({
      fileName: preset.fileName,
      text: preset.content,
    });

    expect(chart.meta.sourceFormat).toBe('chordpro');
    expect(chart.meta.title).toBe('Sunset 1-5-6-4 Progression');
    expect(chart.tempoMap[0].bpm).toBe(92);
    expect(chart.sections.map((s) => s.label)).toEqual(['Verse', 'Chorus']);

    const notes = chart.tracks[0].notes;
    expect(notes.length).toBe(11);
    expect(notes[0].kind).toBe('chord');
    if (notes[0].kind === 'chord') {
      expect(notes[0].chordName).toBe('C');
      expect(notes[0].rootPc).toBe(0);
      expect(notes[0].voicing).toEqual([null, 3, 2, 0, 1, 0]);
    }
    // Bar 2 starts after 4 beats at 92 BPM
    expect(Math.abs(notes[1].startMs - (4 * 60000) / 92)).toBeLessThan(1);
  });

  it('compiles all built-in demo presets cleanly', async () => {
    for (const preset of DEMO_CHART_PRESETS) {
      const { chart } = await compileChartFromText({
        fileName: preset.fileName,
        text: preset.content,
      });
      expect(chart.tracks.length).toBeGreaterThan(0);
      expect(chart.tracks[0].notes.length).toBeGreaterThan(0);
    }
  });
});
