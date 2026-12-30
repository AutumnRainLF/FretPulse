import { scheduleClick } from '../audio/clickSynth';
import { tickToMs } from '../chart/tempoMap';
import type { TempoEvent, TimeSignatureEvent } from '../chart/types';

export interface ScheduledBeat {
  tick: number;
  songMs: number;
  isDownbeat: boolean;
}

export function buildBeatGrid(
  ppq: number,
  tempoMap: readonly TempoEvent[],
  timeSignatures: readonly TimeSignatureEvent[],
  maxSongMs: number,
): ScheduledBeat[] {
  const safeTs: TimeSignatureEvent[] =
    timeSignatures.length > 0 ? [...timeSignatures] : [{ tick: 0, numerator: 4, denominator: 4 }];
  const beats: ScheduledBeat[] = [];
  let cursorTick = 0;
  let tsIdx = 0;
  let guard = 0;

  while (guard < 4000) {
    guard += 1;
    while (tsIdx + 1 < safeTs.length && safeTs[tsIdx + 1].tick <= cursorTick) {
      tsIdx += 1;
    }
    const ts = safeTs[tsIdx];
    const beatTicks = Math.max(1, Math.round(ppq * (4 / ts.denominator)));
    const beatsInBar = Math.max(1, ts.numerator);

    for (let b = 0; b < beatsInBar; b += 1) {
      const songMs = tickToMs(cursorTick, ppq, tempoMap);
      if (songMs > maxSongMs + 1000) return beats;
      beats.push({
        tick: cursorTick,
        songMs,
        isDownbeat: b === 0,
      });
      cursorTick += beatTicks;
    }
  }

  return beats;
}

/**
 * Lookahead metronome scheduler anchored to AudioContext.currentTime.
 */
export class MetronomeScheduler {
  private beats: ScheduledBeat[] = [];
  private nextIndex = 0;
  private enabled = true;

  setBeats(beats: readonly ScheduledBeat[]): void {
    this.beats = [...beats];
    this.nextIndex = 0;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  resetToSongMs(songMs: number): void {
    let idx = 0;
    while (idx < this.beats.length && this.beats[idx].songMs < songMs - 5) {
      idx += 1;
    }
    this.nextIndex = idx;
  }

  update(
    ctx: AudioContext,
    currentSongMs: number,
    speed: number,
    lookaheadMs = 150,
    volume = 0.7,
  ): void {
    if (!this.enabled || volume <= 0.01) return;
    const safeSpeed = Math.max(0.5, Math.min(1.5, speed));
    const horizonSongMs = currentSongMs + lookaheadMs * safeSpeed;

    while (this.nextIndex < this.beats.length) {
      const beat = this.beats[this.nextIndex];
      if (beat.songMs > horizonSongMs) break;

      if (beat.songMs >= currentSongMs - 30) {
        const deltaRealSec = Math.max(0, (beat.songMs - currentSongMs) / (1000 * safeSpeed));
        scheduleClick(ctx, ctx.currentTime + deltaRealSec, beat.isDownbeat, volume);
      }
      this.nextIndex += 1;
    }
  }
}
