import { describe, expect, it } from 'vitest';
import { computeChordDiagramLayout } from '../render/fretOverlay';
import { computeVoicingMidiPitches, lookupChordVoicingOptions } from './chordDictionary';

describe('chordDictionary multi-voicings & barre layout', () => {
  it('returns curated multiple voicings with fingerings and barre metadata for core chords', () => {
    const fOpts = lookupChordVoicingOptions('F');
    expect(fOpts.length).toBeGreaterThanOrEqual(2);
    expect(fOpts[0].barre).toEqual({ fret: 1, fromString: 0, toString: 5, finger: 1 });
    expect(fOpts.some((o) => o.difficulty === 'easy')).toBe(true);

    const cOpts = lookupChordVoicingOptions('C');
    expect(cOpts.length).toBeGreaterThanOrEqual(3);
    expect(cOpts[0].voicing).toEqual([null, 3, 2, 0, 1, 0]);
    expect(cOpts[0].fingers).toEqual([null, 3, 2, null, 1, null]);

    expect(lookupChordVoicingOptions('G').length).toBeGreaterThanOrEqual(3);
    expect(lookupChordVoicingOptions('Bm').length).toBeGreaterThanOrEqual(2);
    expect(lookupChordVoicingOptions('E5').length).toBeGreaterThanOrEqual(2);

    const pitches = computeVoicingMidiPitches(fOpts[0].voicing);
    expect(pitches).toEqual([41, 48, 53, 57, 60, 65]);
  });

  it('computes barre relativeFret and finger numbers in chord diagram layout', () => {
    const bm = lookupChordVoicingOptions('Bm')[0];
    const layout = computeChordDiagramLayout(bm.voicing, 5, bm.fingers, bm.barre);
    expect(layout.baseFret).toBe(1);
    expect(layout.barre).toEqual({
      relativeFret: 2,
      fromString: 1,
      toString: 5,
      finger: 1,
    });
    expect(layout.dots.find((d) => d.stringIndex === 4)?.finger).toBe(2);

    // High position barre shifts baseFret cleanly
    const cBarre = lookupChordVoicingOptions('C').find((o) => o.id === 'c-barre')!;
    const highLayout = computeChordDiagramLayout(cBarre.voicing, 5, cBarre.fingers, cBarre.barre);
    expect(highLayout.baseFret).toBe(1);
    expect(highLayout.barre?.relativeFret).toBe(3);
  });
});
