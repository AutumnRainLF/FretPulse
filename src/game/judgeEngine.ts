import { parseChordSymbol } from '../chart/chordDictionary';
import type { ChartNote, ChordChartNote, GuitarStringNumber } from '../chart/types';
import { centsBetween, midiToFreq } from '../dsp/musicTheory';
import type { DspFrame } from '../dsp/types';

export type JudgeGrade = 'perfect' | 'great' | 'good' | 'miss';
export type JudgePreset = 'lenient' | 'standard' | 'strict';
export type NoteRuntimeStatus = 'upcoming' | 'hit' | 'missed';

export interface JudgeWindowsMs {
  perfect: number;
  great: number;
  good: number;
}

export interface JudgePresetConfig {
  windows: JudgeWindowsMs;
  pitchToleranceCents: number;
}

export const JUDGE_PRESETS: Record<JudgePreset, JudgePresetConfig> = {
  lenient: {
    windows: { perfect: 65, great: 120, good: 190 },
    pitchToleranceCents: 55,
  },
  standard: {
    windows: { perfect: 45, great: 90, good: 150 },
    pitchToleranceCents: 45,
  },
  strict: {
    windows: { perfect: 30, great: 65, good: 110 },
    pitchToleranceCents: 35,
  },
};

export const DEFAULT_JUDGE_WINDOWS_MS: JudgeWindowsMs = JUDGE_PRESETS.standard.windows;
export const DEFAULT_PITCH_TOLERANCE_CENTS = JUDGE_PRESETS.standard.pitchToleranceCents;
export const APP_VERSION = '0.1.0';

const GRADE_SCORES: Record<JudgeGrade, number> = {
  perfect: 1000,
  great: 750,
  good: 450,
  miss: 0,
};

const GRADE_ACCURACY_WEIGHT: Record<JudgeGrade, number> = {
  perfect: 1.0,
  great: 0.75,
  good: 0.45,
  miss: 0,
};

export interface NoteRuntimeState {
  note: ChartNote;
  status: NoteRuntimeStatus;
  grade?: JudgeGrade;
  deltaMs?: number;
}

export interface JudgeEvent {
  noteId: string;
  grade: JudgeGrade;
  deltaMs: number;
  string: GuitarStringNumber;
  fret: number;
  label: string;
  audioTimeSec: number;
}

export interface GameStatsSnapshot {
  score: number;
  combo: number;
  maxCombo: number;
  counts: Record<JudgeGrade, number>;
  accuracyPct: number;
  deltasMs: number[];
  avgOffsetMs: number;
  completedCount: number;
  totalCount: number;
  isFinished: boolean;
  noteStates: NoteRuntimeState[];
}

export interface JudgeProcessResult {
  events: JudgeEvent[];
  shouldFreezeClock: boolean;
  frozenAtSongMs: number | null;
  activeTargetNoteId: string | null;
}

function getNoteDisplayMeta(note: ChartNote): { string: GuitarStringNumber; fret: number; label: string } {
  if (note.kind === 'single') {
    return { string: note.string, fret: note.fret, label: String(note.fret) };
  }
  const firstPlayedIdx = note.voicing?.findIndex((f) => f !== null) ?? 0;
  const stringNum = Math.max(1, Math.min(6, 6 - (firstPlayedIdx >= 0 ? firstPlayedIdx : 0))) as GuitarStringNumber;
  const fret = note.voicing?.[firstPlayedIdx] ?? 0;
  return { string: stringNum, fret: fret ?? 0, label: note.chordName };
}

function normalizeChordName(name: string): string {
  return parseChordSymbol(name)?.normalizedName ?? name.trim();
}

function matchSingleNotePitch(
  midi: number,
  freqHz: number,
  toleranceCents: number,
): boolean {
  return Math.abs(centsBetween(freqHz, midiToFreq(midi))) <= toleranceCents;
}

function matchChordFrame(
  note: ChordChartNote,
  frame: DspFrame,
  absRealDeltaMs: number,
  windows: JudgeWindowsMs,
): { matched: boolean; grade: JudgeGrade; top1: boolean } {
  if (!frame.chord || frame.isSilent) {
    return { matched: false, grade: 'miss', top1: false };
  }
  const target = normalizeChordName(note.chordName);
  const top1Name = normalizeChordName(frame.chord.chordName);

  if (top1Name === target) {
    if (absRealDeltaMs <= windows.perfect && frame.chord.confidence >= 0.66) {
      return { matched: true, grade: 'perfect', top1: true };
    }
    if (absRealDeltaMs <= windows.great) {
      return { matched: true, grade: 'great', top1: true };
    }
    if (absRealDeltaMs <= windows.good + 45) {
      return { matched: true, grade: 'good', top1: true };
    }
    return { matched: false, grade: 'miss', top1: true };
  }

  // Allow Top-2 fallback in Good window only when root pitch class matches.
  const second = frame.chord.candidates[1];
  if (
    second &&
    normalizeChordName(second.chordName) === target &&
    frame.chord.rootPc === note.rootPc &&
    absRealDeltaMs <= windows.good + 45
  ) {
    return { matched: true, grade: 'good', top1: false };
  }

  return { matched: false, grade: 'miss', top1: false };
}

export class RhythmJudgeEngine {
  private states: NoteRuntimeState[];
  private preset: JudgePreset;
  private waitMode: boolean;

  private score = 0;
  private combo = 0;
  private maxCombo = 0;
  private counts: Record<JudgeGrade, number> = { perfect: 0, great: 0, good: 0, miss: 0 };
  private deltasMs: number[] = [];

  private lastHitKey: string | null = null;
  private lastHitSongMs = -10000;
  private hadSilenceSinceLastHit = true;

  private activeRange: { startMs: number; endMs: number } | null = null;

  private waitTargetNoteId: string | null = null;
  private waitConsecutiveMatch = 0;

  constructor(notes: readonly ChartNote[], preset: JudgePreset = 'standard', waitMode = false) {
    this.states = notes.map((note) => ({ note, status: 'upcoming' }));
    this.preset = preset;
    this.waitMode = waitMode;
  }

  private isInActiveRange(noteStartMs: number): boolean {
    if (this.activeRange === null) return true;
    return noteStartMs >= this.activeRange.startMs - 1 && noteStartMs < this.activeRange.endMs - 1;
  }

  setActiveRange(range: { startMs: number; endMs: number } | null): void {
    this.activeRange = range ? { startMs: range.startMs, endMs: range.endMs } : null;
    this.waitTargetNoteId = null;
    this.waitConsecutiveMatch = 0;
  }

  getNoteStates(): readonly NoteRuntimeState[] {
    return this.states;
  }

  updateNotesInPlace(notes: readonly ChartNote[]): boolean {
    if (notes.length !== this.states.length) return false;
    for (let i = 0; i < notes.length; i += 1) {
      if (notes[i].id !== this.states[i].note.id) return false;
    }
    for (let i = 0; i < notes.length; i += 1) {
      this.states[i].note = notes[i];
    }
    return true;
  }

  private getConfig(): JudgePresetConfig {
    return JUDGE_PRESETS[this.preset];
  }

  private getRepeatKey(note: ChartNote): string {
    return note.kind === 'single'
      ? `single:${note.midi}`
      : `chord:${normalizeChordName(note.chordName)}`;
  }

  private recordJudge(
    state: NoteRuntimeState,
    grade: JudgeGrade,
    deltaMs: number,
    audioTimeSec: number,
    songMs: number,
  ): JudgeEvent {
    state.status = grade === 'miss' ? 'missed' : 'hit';
    state.grade = grade;
    state.deltaMs = Math.round(deltaMs * 10) / 10;

    this.counts[grade] += 1;

    if (grade === 'miss') {
      this.combo = 0;
    } else {
      this.combo += 1;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      const comboMult = 1 + Math.min(0.5, Math.floor(this.combo / 10) * 0.1);
      this.score += Math.round(GRADE_SCORES[grade] * comboMult);
      this.deltasMs.push(state.deltaMs);
      this.lastHitKey = this.getRepeatKey(state.note);
      this.lastHitSongMs = songMs;
      this.hadSilenceSinceLastHit = false;
    }

    const meta = getNoteDisplayMeta(state.note);
    return {
      noteId: state.note.id,
      grade,
      deltaMs: state.deltaMs,
      string: meta.string,
      fret: meta.fret,
      label: meta.label,
      audioTimeSec,
    };
  }

  processFrame(frame: DspFrame, judgeTimeMs: number, speed = 1.0): JudgeProcessResult {
    const safeSpeed = Math.max(0.5, Math.min(1.5, speed));
    const { windows, pitchToleranceCents } = this.getConfig();
    const events: JudgeEvent[] = [];

    if (frame.isSilent || (frame.pitch === null && frame.chord === null)) {
      this.hadSilenceSinceLastHit = true;
    }

    // WAIT MODE: freeze clock on the earliest unhit note until matched for 2 consecutive frames.
    if (this.waitMode) {
      const nextState = this.states.find(
        (s) => s.status === 'upcoming' && this.isInActiveRange(s.note.startMs),
      );
      if (!nextState) {
        this.waitTargetNoteId = null;
        this.waitConsecutiveMatch = 0;
        return {
          events,
          shouldFreezeClock: false,
          frozenAtSongMs: null,
          activeTargetNoteId: null,
        };
      }

      const targetMs = nextState.note.startMs;
      const reached = judgeTimeMs >= targetMs;

      if (this.waitTargetNoteId !== nextState.note.id) {
        this.waitTargetNoteId = nextState.note.id;
        this.waitConsecutiveMatch = 0;
      }

      if (reached && !frame.isSilent) {
        let matched = false;
        if (nextState.note.kind === 'single') {
          matched =
            frame.pitch !== null &&
            matchSingleNotePitch(nextState.note.midi, frame.pitch.freqHz, pitchToleranceCents);
        } else {
          const chordRes = matchChordFrame(nextState.note, frame, 0, windows);
          matched = chordRes.matched && chordRes.top1;
        }

        const repeatKey = this.getRepeatKey(nextState.note);
        const sameAsLast =
          this.lastHitKey !== null &&
          repeatKey === this.lastHitKey &&
          targetMs - this.lastHitSongMs <= 900;
        const onsetGateOk = !sameAsLast || frame.onset !== null || this.hadSilenceSinceLastHit;

        if (matched && onsetGateOk) {
          this.waitConsecutiveMatch += 1;
          if (this.waitConsecutiveMatch >= 2) {
            events.push(
              this.recordJudge(nextState, 'perfect', 0, frame.audioTimeSec, targetMs),
            );
            this.waitTargetNoteId = null;
            this.waitConsecutiveMatch = 0;
            return {
              events,
              shouldFreezeClock: false,
              frozenAtSongMs: null,
              activeTargetNoteId: null,
            };
          }
        } else {
          this.waitConsecutiveMatch = 0;
        }
      }

      return {
        events,
        shouldFreezeClock: reached,
        frozenAtSongMs: reached ? targetMs : null,
        activeTargetNoteId: nextState.note.id,
      };
    }

    // NORMAL MODE: auto-miss expired notes past the Good window (+45ms grace for chord FFT fill).
    for (const state of this.states) {
      if (state.status !== 'upcoming' || !this.isInActiveRange(state.note.startMs)) continue;
      const realDeltaMs = (judgeTimeMs - state.note.startMs) / safeSpeed;
      const chordLateGrace = state.note.kind === 'chord' ? 45 : 0;
      if (realDeltaMs > windows.good + chordLateGrace) {
        events.push(this.recordJudge(state, 'miss', realDeltaMs, frame.audioTimeSec, judgeTimeMs));
      } else if (realDeltaMs < -windows.good) {
        break;
      }
    }

    // Attempt to match active frame against earliest eligible note in window.
    if (!frame.isSilent && (frame.pitch !== null || frame.chord !== null)) {
      let bestState: NoteRuntimeState | null = null;
      let bestAbsDelta = Number.POSITIVE_INFINITY;
      let bestSignedDelta = 0;
      let bestGrade: JudgeGrade = 'good';

      for (const state of this.states) {
        if (state.status !== 'upcoming' || !this.isInActiveRange(state.note.startMs)) continue;
        const realDeltaMs = (judgeTimeMs - state.note.startMs) / safeSpeed;
        const chordLateGrace = state.note.kind === 'chord' ? 45 : 0;
        if (realDeltaMs < -windows.good) break;
        const absDelta = Math.abs(realDeltaMs);
        if (realDeltaMs > windows.good + chordLateGrace || realDeltaMs < -windows.good) continue;

        let matched = false;
        let candidateGrade: JudgeGrade = 'good';

        if (state.note.kind === 'single') {
          if (
            frame.pitch !== null &&
            matchSingleNotePitch(state.note.midi, frame.pitch.freqHz, pitchToleranceCents)
          ) {
            matched = true;
            if (absDelta <= windows.perfect) candidateGrade = 'perfect';
            else if (absDelta <= windows.great) candidateGrade = 'great';
            else candidateGrade = 'good';
          }
        } else {
          const chordRes = matchChordFrame(state.note, frame, absDelta, windows);
          if (chordRes.matched) {
            matched = true;
            candidateGrade = chordRes.grade;
          }
        }

        if (!matched) continue;

        const repeatKey = this.getRepeatKey(state.note);
        const sameAsLast =
          this.lastHitKey !== null &&
          repeatKey === this.lastHitKey &&
          state.note.startMs - this.lastHitSongMs <= 900;
        if (sameAsLast && frame.onset === null && !this.hadSilenceSinceLastHit) {
          continue;
        }

        if (absDelta < bestAbsDelta) {
          bestAbsDelta = absDelta;
          bestSignedDelta = realDeltaMs;
          bestState = state;
          bestGrade = candidateGrade;
        }
      }

      if (bestState) {
        events.push(
          this.recordJudge(
            bestState,
            bestGrade,
            bestSignedDelta,
            frame.audioTimeSec,
            bestState.note.startMs,
          ),
        );
      }
    }

    const active =
      this.states.find((s) => s.status === 'upcoming' && this.isInActiveRange(s.note.startMs)) ??
      null;
    return {
      events,
      shouldFreezeClock: false,
      frozenAtSongMs: null,
      activeTargetNoteId: active?.note.id ?? null,
    };
  }

  resetRange(startMs: number, endMs: number = Number.POSITIVE_INFINITY): void {
    const hasFiniteEnd = Number.isFinite(endMs);
    for (const state of this.states) {
      const inStart = state.note.startMs >= startMs - 1;
      const inEnd = hasFiniteEnd ? state.note.startMs < endMs - 1 : true;
      if (inStart && inEnd) {
        state.status = 'upcoming';
        state.grade = undefined;
        state.deltaMs = undefined;
      }
    }
    this.lastHitKey = null;
    this.lastHitSongMs = -10000;
    this.hadSilenceSinceLastHit = true;
    this.waitTargetNoteId = null;
    this.waitConsecutiveMatch = 0;
  }

  resetAll(): void {
    for (const state of this.states) {
      state.status = 'upcoming';
      state.grade = undefined;
      state.deltaMs = undefined;
    }
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.counts = { perfect: 0, great: 0, good: 0, miss: 0 };
    this.deltasMs = [];
    this.lastHitKey = null;
    this.lastHitSongMs = -10000;
    this.hadSilenceSinceLastHit = true;
    this.waitTargetNoteId = null;
    this.waitConsecutiveMatch = 0;
  }

  setWaitMode(enabled: boolean): void {
    this.waitMode = enabled;
    this.waitTargetNoteId = null;
    this.waitConsecutiveMatch = 0;
  }

  setPreset(preset: JudgePreset): void {
    this.preset = preset;
  }

  getPreset(): JudgePreset {
    return this.preset;
  }

  isWaitMode(): boolean {
    return this.waitMode;
  }

  getSnapshot(): GameStatsSnapshot {
    const completedCount =
      this.counts.perfect + this.counts.great + this.counts.good + this.counts.miss;
    const weighted =
      this.counts.perfect * GRADE_ACCURACY_WEIGHT.perfect +
      this.counts.great * GRADE_ACCURACY_WEIGHT.great +
      this.counts.good * GRADE_ACCURACY_WEIGHT.good;
    const accuracyPct = completedCount > 0 ? Math.round((weighted / completedCount) * 1000) / 10 : 100;
    const avgOffsetMs =
      this.deltasMs.length > 0
        ? Math.round((this.deltasMs.reduce((a, b) => a + b, 0) / this.deltasMs.length) * 10) / 10
        : 0;
    const remaining = this.states.some(
      (s) => this.isInActiveRange(s.note.startMs) && s.status === 'upcoming',
    );

    return {
      score: this.score,
      combo: this.combo,
      maxCombo: this.maxCombo,
      counts: { ...this.counts },
      accuracyPct,
      deltasMs: [...this.deltasMs],
      avgOffsetMs,
      completedCount,
      totalCount: this.states.length,
      isFinished: this.states.length > 0 && !remaining,
      noteStates: this.states.map((s) => ({ ...s })),
    };
  }
}
