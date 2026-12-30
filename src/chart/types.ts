export type SourceFormat = 'gp' | 'musicxml' | 'midi' | 'ascii_tab' | 'chordpro';

export type GuitarStringNumber = 1 | 2 | 3 | 4 | 5 | 6;

export type NoteTechnique = 'normal' | 'hammer' | 'pull' | 'slide' | 'bend' | 'mute';

export type StrumDirection = 'down' | 'up' | 'auto';

export type ChartDifficulty = 'easy' | 'normal' | 'hard' | 'expert';

export type ChartTrackMode = 'single' | 'chord' | 'mixed';

export interface ChartMeta {
  title: string;
  artist?: string;
  sourceFormat: SourceFormat;
  createdAt: string;
}

export interface TempoEvent {
  tick: number;
  bpm: number;
  startMs: number;
}

export interface TimeSignatureEvent {
  tick: number;
  numerator: number;
  denominator: number;
}

export interface SectionMarker {
  label: string;
  startTick: number;
  startMs: number;
}

interface BaseChartNote {
  id: string;
  kind: 'single' | 'chord';
  startTick: number;
  durationTick: number;
  startMs: number;
  durationMs: number;
  measureIndex: number;
  beatIndex: number;
  isRest?: boolean;
}

export interface SingleChartNote extends BaseChartNote {
  kind: 'single';
  /** 1 = high e string, 6 = low E string */
  string: GuitarStringNumber;
  fret: number;
  midi: number;
  technique?: NoteTechnique;
}

export interface ChordChartNote extends BaseChartNote {
  kind: 'chord';
  chordName: string;
  /** 0 = C, 1 = C#, ..., 11 = B */
  rootPc: number;
  midiPitches: number[];
  /** Low E (6) to high e (1); null means muted/unplayed string */
  voicing?: Array<number | null>;
  strumDir?: StrumDirection;
}

export type ChartNote = SingleChartNote | ChordChartNote;

export interface ChartTrack {
  id: string;
  name: string;
  mode: ChartTrackMode;
  difficulty: ChartDifficulty;
  notes: ChartNote[];
}

export interface ChartDocument {
  schemaVersion: '1.0';
  id: string;
  meta: ChartMeta;
  /** Pulses per quarter note (e.g. 960) */
  ppq: number;
  /** Low E to high e open-string MIDI pitches; standard: [40, 45, 50, 55, 59, 64] */
  tuning: number[];
  capo: number;
  tempoMap: TempoEvent[];
  timeSignatures: TimeSignatureEvent[];
  sections: SectionMarker[];
  tracks: ChartTrack[];
}
