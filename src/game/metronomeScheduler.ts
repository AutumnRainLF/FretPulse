import { scheduleClick } from '../audio/clickSynth';
import { realGuitarPlayer } from '../audio/realGuitarPlayer';
import { tickToMs } from '../chart/tempoMap';
import type { TempoEvent, TimeSignatureEvent } from '../chart/types';

export type MetronomeStyle = 'click' | 'drums';

export interface ScheduledBeat {
  tick: number;
  songMs: number;
  isDownbeat: boolean;
  beatInBar: number;
  beatsInBar: number;
}

export function buildBeatGrid(
  ppq: number,
  tempoMap: readonly TempoEvent[],
  timeSignatures: readonly TimeSignatureEvent[],
  maxSongMs: number,
  leadInMeasures = 0,
): ScheduledBeat[] {
  const safeTs: TimeSignatureEvent[] =
    timeSignatures.length > 0 ? [...timeSignatures] : [{ tick: 0, numerator: 4, denominator: 4 }];
  const beats: ScheduledBeat[] = [];

  // Optional empty count-in measures placed at negative songMs before beat 1 of measure 1
  if (leadInMeasures > 0) {
    const firstBpm = tempoMap[0]?.bpm ?? 100;
    const firstTs = safeTs[0];
    const firstNum = Math.max(1, firstTs.numerator);
    const firstDen = Math.max(1, firstTs.denominator);
    const firstBeatMs = (60000 / Math.max(20, firstBpm)) * (4 / firstDen);
    const totalLeadBeats = Math.round(leadInMeasures * firstNum);
    for (let i = 0; i < totalLeadBeats; i += 1) {
      const beatInBar = i % firstNum;
      beats.push({
        tick: -Math.round((totalLeadBeats - i) * ppq * (4 / firstDen)),
        songMs: -(totalLeadBeats - i) * firstBeatMs,
        isDownbeat: beatInBar === 0,
        beatInBar,
        beatsInBar: firstNum,
      });
    }
  }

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
        beatInBar: b,
        beatsInBar,
      });
      cursorTick += beatTicks;
    }
  }

  return beats;
}

/**
 * Lookahead metronome / real GeneralUser GS drum groove scheduler anchored to AudioContext.currentTime.
 */
export class MetronomeScheduler {
  private beats: ScheduledBeat[] = [];
  private nextIndex = 0;
  private enabled = true;
  private style: MetronomeStyle = 'drums';
  private loopEndMs: number | null = null;

  setBeats(beats: readonly ScheduledBeat[]): void {
    this.beats = [...beats];
    this.nextIndex = 0;
  }

  setLoopEndMs(endMs: number | null): void {
    this.loopEndMs = endMs;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  setStyle(style: MetronomeStyle): void {
    this.style = style;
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
      if (this.loopEndMs !== null && beat.songMs >= this.loopEndMs - 5) break;
      if (beat.songMs > horizonSongMs) break;

      if (beat.songMs >= currentSongMs - 30) {
        const deltaRealSec = Math.max(0, (beat.songMs - currentSongMs) / (1000 * safeSpeed));
        const whenSec = ctx.currentTime + deltaRealSec;

        if (this.style === 'drums' && realGuitarPlayer.isLoaded()) {
          const isKick = beat.isDownbeat || (beat.beatsInBar === 4 && beat.beatInBar === 2);
          const isSnare =
            (beat.beatsInBar === 4 && (beat.beatInBar === 1 || beat.beatInBar === 3)) ||
            (beat.beatsInBar === 3 && beat.beatInBar === 2);

          let playedDrum = false;
          if (isKick) {
            playedDrum = realGuitarPlayer.scheduleDrumHit(ctx, 36, whenSec, volume * (beat.isDownbeat ? 0.95 : 0.8)) || playedDrum;
          }
          if (isSnare) {
            playedDrum = realGuitarPlayer.scheduleDrumHit(ctx, 38, whenSec, volume * 0.78) || playedDrum;
          }
          playedDrum = realGuitarPlayer.scheduleDrumHit(ctx, 42, whenSec, volume * (beat.isDownbeat ? 0.56 : 0.44)) || playedDrum;

          const nextBeat = this.beats[this.nextIndex + 1];
          if (nextBeat) {
            const gapMs = nextBeat.songMs - beat.songMs;
            if (gapMs >= 320 && gapMs <= 1600) {
              const halfSec = gapMs / (2000 * safeSpeed);
              realGuitarPlayer.scheduleDrumHit(ctx, 42, whenSec + halfSec, volume * 0.28);
            }
          }

          if (!playedDrum) {
            scheduleClick(ctx, whenSec, beat.isDownbeat, volume);
          }
        } else {
          scheduleClick(ctx, whenSec, beat.isDownbeat, volume);
        }
      }
      this.nextIndex += 1;
    }
  }
}
