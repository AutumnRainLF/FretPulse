import type { ChordBarreSpec } from '../chart/chordDictionary';

export interface ChordDiagramDot {
  /** 0 = low E (string 6) .. 5 = high e (string 1) */
  stringIndex: number;
  fret: number;
  /** 1-based fret row inside the 5-fret window */
  relativeFret: number;
  /** Recommended left-hand finger (1=index..4=pinky) */
  finger?: number | null;
}

export interface ChordDiagramBarreLayout {
  relativeFret: number;
  fromString: number;
  toString: number;
  finger: number;
}

export interface ChordDiagramLayout {
  baseFret: number;
  fretsToShow: number;
  /** Per-string status from low E (0) to high e (5) */
  markers: Array<'mute' | 'open' | 'fretted'>;
  dots: ChordDiagramDot[];
  barre: ChordDiagramBarreLayout | null;
}

export function computeChordDiagramLayout(
  voicing: ReadonlyArray<number | null> | undefined,
  fretsToShow = 5,
  fingers?: ReadonlyArray<number | null>,
  barreHint?: ChordBarreSpec,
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
        finger: fingers && i < fingers.length ? fingers[i] : null,
      });
    }
  }

  let barre: ChordDiagramBarreLayout | null = null;
  if (barreHint) {
    const rel = barreHint.fret - baseFret + 1;
    if (rel >= 1 && rel <= fretsToShow) {
      barre = {
        relativeFret: rel,
        fromString: Math.max(0, Math.min(5, barreHint.fromString)),
        toString: Math.max(0, Math.min(5, barreHint.toString)),
        finger: barreHint.finger,
      };
    }
  } else if (fingers) {
    // Auto-detect index-finger barre spanning >= 3 strings at the lowest fretted row
    const indexDots = dots.filter((d) => d.finger === 1 && d.fret === minFret);
    if (indexDots.length >= 3) {
      const fromString = Math.min(...indexDots.map((d) => d.stringIndex));
      const toString = Math.max(...indexDots.map((d) => d.stringIndex));
      barre = {
        relativeFret: minFret - baseFret + 1,
        fromString,
        toString,
        finger: 1,
      };
    }
  }

  return { baseFret, fretsToShow, markers, dots, barre };
}
