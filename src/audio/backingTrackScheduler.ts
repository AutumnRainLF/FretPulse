import type { ChartNote } from '../chart/types';
import { realGuitarPlayer, type GuitarToneId } from './realGuitarPlayer';

/**
 * Lookahead real-guitar backing/guide track scheduler synchronized to AudioContext.currentTime.
 */
export class BackingTrackScheduler {
  private notes: ChartNote[] = [];
  private nextIndex = 0;
  private enabled = true;
  private tone: GuitarToneId = 'steel';
  private volume = 0.65;
  private activeRange: { startMs: number; endMs: number } | null = null;

  setNotes(notes: readonly ChartNote[]): void {
    this.notes = [...notes].sort((a, b) => a.startMs - b.startMs);
    this.nextIndex = 0;
  }

  setActiveRange(range: { startMs: number; endMs: number } | null): void {
    this.activeRange = range ? { startMs: range.startMs, endMs: range.endMs } : null;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  setTone(tone: GuitarToneId): void {
    this.tone = tone;
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
  }

  resetToSongMs(songMs: number): void {
    const minStart = this.activeRange ? Math.max(songMs - 10, this.activeRange.startMs - 1) : songMs - 10;
    let idx = 0;
    while (idx < this.notes.length && this.notes[idx].startMs < minStart) {
      idx += 1;
    }
    this.nextIndex = idx;
  }

  update(
    ctx: AudioContext,
    currentSongMs: number,
    speed: number,
    lookaheadMs = 180,
  ): void {
    if (!this.enabled || this.volume <= 0.01) return;
    const safeSpeed = Math.max(0.5, Math.min(1.5, speed));
    const horizonSongMs = currentSongMs + lookaheadMs * safeSpeed;

    while (this.nextIndex < this.notes.length) {
      const note = this.notes[this.nextIndex];
      if (this.activeRange && note.startMs >= this.activeRange.endMs - 1) break;
      if (note.startMs > horizonSongMs) break;

      if (this.activeRange && note.startMs < this.activeRange.startMs - 1) {
        this.nextIndex += 1;
        continue;
      }

      if (note.startMs >= currentSongMs - 30) {
        const deltaRealSec = Math.max(0, (note.startMs - currentSongMs) / (1000 * safeSpeed));
        const durRealSec = Math.max(0.22, Math.min(2.4, note.durationMs / (1000 * safeSpeed)));
        const whenSec = ctx.currentTime + deltaRealSec;

        if (note.kind === 'single') {
          realGuitarPlayer.scheduleNote(ctx, note.midi, {
            tone: this.tone,
            whenSec,
            durationSec: durRealSec,
            volume: this.volume,
          });
        } else {
          realGuitarPlayer.scheduleChordStrum(ctx, note.midiPitches, {
            tone: this.tone,
            whenSec,
            durationSec: durRealSec,
            volume: this.volume,
            strumDir: note.strumDir,
          });
        }
      }
      this.nextIndex += 1;
    }
  }
}
