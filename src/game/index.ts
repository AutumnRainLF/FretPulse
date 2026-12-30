export type JudgeGrade = 'perfect' | 'great' | 'good' | 'miss';

export interface JudgeWindowsMs {
  perfect: number;
  great: number;
  good: number;
}

export const DEFAULT_JUDGE_WINDOWS_MS: JudgeWindowsMs = {
  perfect: 45,
  great: 90,
  good: 150,
};

export const DEFAULT_PITCH_TOLERANCE_CENTS = 45;
export const APP_VERSION = '0.1.0';
