export interface ChordDiagramDot {
  /** 0 = low E (string 6) .. 5 = high e (string 1) */
  stringIndex: number;
  fret: number;
  /** 1-based fret row inside the 5-fret window */
  relativeFret: number;
}

export interface ChordDiagramLayout {
  baseFret: number;
  fretsToShow: number;
  /** Per-string status from low E (0) to high e (5) */
  markers: Array<'mute' | 'open' | 'fretted'>;
  dots: ChordDiagramDot[];
}

export function computeChordDiagramLayout(
  voicing: ReadonlyArray<number | null> | undefined,
  fretsToShow = 5,
): ChordDiagramLayout {
  const padded: Array<number | null> = [];
  for (let i = 0; i < 6; i += 1) {
    padded.push(voicing && i < voicing.length ? voicing[i] : null);
  }

  const playedFrets = padded.filter((f): f is number => f !== null && f > 0);
  const maxFret = playedFrets.length > 0 ? Math.max(...playedFrets) : 0;
  const minFret = playedFrets.length > 0 ? Math.min(...playedFrets) : 1;
  const baseFret = maxFret <= fretsToShow ? 1 : minFret;

  const markers: ChordDiagramLayout['markers'] = [];
  const dots: ChordDiagramDot[] = [];

  for (let i = 0; i < 6; i += 1) {
    const f = padded[i];
    if (f === null) {
      markers.push('mute');
    } else if (f === 0) {
      markers.push('open');
    } else {
      markers.push('fretted');
      dots.push({
        stringIndex: i,
        fret: f,
        relativeFret: f - baseFret + 1,
      });
    }
  }

  return { baseFret, fretsToShow, markers, dots };
}
