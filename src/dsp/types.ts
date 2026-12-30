export interface PitchEstimate {
  freqHz: number;
  clarity: number;
  midiFloat: number;
  noteName: string;
}

export interface OnsetEvent {
  strength: number;
  spectralFlux: number;
  hfc: number;
  rmsDelta: number;
}

export interface ChordEstimate {
  chordName: string;
  rootPc: number;
  confidence: number;
  candidates: Array<{ chordName: string; score: number }>;
}

export interface DspFrame {
  /** AudioContext timestamp (seconds) corresponding to frame capture */
  audioTimeSec: number;
  rms: number;
  isSilent: boolean;
  pitch: PitchEstimate | null;
  onset: OnsetEvent | null;
  chord: ChordEstimate | null;
}

export interface GuitarStringSpec {
  /** 6 = low E string, 1 = high e string */
  stringNumber: 6 | 5 | 4 | 3 | 2 | 1;
  label: string;
  noteName: string;
  midi: number;
  freqHz: number;
}
