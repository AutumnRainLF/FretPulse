import { clampSpeed } from '../chart/tempoMap';

/**
 * Master song clock anchored strictly to AudioContext.currentTime.
 * Re-anchors on pause/resume/speed changes to prevent drift or time jumps.
 */
export class AudioClock {
  private songStartAudioTimeSec = 0;
  private calibratedOffsetMs: number;
  private speedMultiplier = 1.0;
  private pausedAtSongMs = 0;
  private running = false;

  constructor(initialOffsetMs = 0) {
    this.calibratedOffsetMs = initialOffsetMs;
  }

  start(audioTimeSec: number, startSongMs = 0): void {
    const safeStartMs = Number.isFinite(startSongMs) ? startSongMs : 0;
    this.pausedAtSongMs = safeStartMs;
    this.songStartAudioTimeSec = audioTimeSec - safeStartMs / (1000 * this.speedMultiplier);
    this.running = true;
  }

  pause(audioTimeSec: number): void {
    if (!this.running) return;
    this.pausedAtSongMs = this.getRawSongTimeMs(audioTimeSec);
    this.running = false;
  }

  resume(audioTimeSec: number): void {
    if (this.running) return;
    this.songStartAudioTimeSec = audioTimeSec - this.pausedAtSongMs / (1000 * this.speedMultiplier);
    this.running = true;
  }

  seekPaused(songMs: number): void {
    this.pausedAtSongMs = Number.isFinite(songMs) ? songMs : 0;
    this.running = false;
  }

  setSpeed(audioTimeSec: number, nextSpeed: number): void {
    const currentSongMs = this.getRawSongTimeMs(audioTimeSec);
    this.speedMultiplier = clampSpeed(nextSpeed);
    if (this.running) {
      this.songStartAudioTimeSec = audioTimeSec - currentSongMs / (1000 * this.speedMultiplier);
    } else {
      this.pausedAtSongMs = currentSongMs;
    }
  }

  setOffsetMs(offsetMs: number): void {
    if (Number.isFinite(offsetMs)) {
      this.calibratedOffsetMs = offsetMs;
    }
  }

  getOffsetMs(): number {
    return this.calibratedOffsetMs;
  }

  getSpeed(): number {
    return this.speedMultiplier;
  }

  isRunning(): boolean {
    return this.running;
  }

  getRawSongTimeMs(audioTimeSec: number): number {
    if (!this.running) {
      return this.pausedAtSongMs;
    }
    return (audioTimeSec - this.songStartAudioTimeSec) * 1000 * this.speedMultiplier;
  }

  /**
   * Compensated judgment clock: accounts for microphone capture & hardware latency offset.
   */
  getJudgeTimeMs(audioTimeSec: number): number {
    return this.getRawSongTimeMs(audioTimeSec) - this.calibratedOffsetMs;
  }
}
