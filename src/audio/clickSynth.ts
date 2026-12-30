/**
 * Synthesizes a crisp percussive click sound scheduled against AudioContext time.
 */
export function scheduleClick(
  ctx: AudioContext,
  whenSec: number,
  accented = false,
  volume = 0.7,
): void {
  const safeVol = Math.max(0, Math.min(1, volume));
  if (safeVol <= 0.005) return;

  const startTime = Math.max(whenSec, ctx.currentTime);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  const baseFreq = accented ? 1320 : 960;
  osc.frequency.setValueAtTime(baseFreq, startTime);
  osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, startTime + 0.025);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime((accented ? 0.52 : 0.34) * safeVol, startTime + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + 0.05);
}

/**
 * Plays a gentle plucked-like synthesized fallback tone (fundamental + soft 2nd harmonic)
 * used only before the offline SF2 SoundFont finishes decoding.
 */
export function playReferenceTone(
  ctx: AudioContext,
  freqHz: number,
  durationSec = 1.4,
  volume = 0.7,
  whenSec?: number,
): void {
  const safeVol = Math.max(0, Math.min(1, volume));
  if (safeVol <= 0.005) return;

  const startTime = Math.max(whenSec ?? ctx.currentTime + 0.01, ctx.currentTime);
  const endTime = startTime + durationSec;

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, startTime);
  master.gain.linearRampToValueAtTime(0.28 * safeVol, startTime + 0.012);
  master.gain.exponentialRampToValueAtTime(0.0008, endTime);

  const fundamental = ctx.createOscillator();
  fundamental.type = 'triangle';
  fundamental.frequency.setValueAtTime(freqHz, startTime);

  const overtone = ctx.createOscillator();
  overtone.type = 'sine';
  overtone.frequency.setValueAtTime(freqHz * 2, startTime);

  const overtoneGain = ctx.createGain();
  overtoneGain.gain.setValueAtTime(0.25, startTime);
  overtoneGain.gain.exponentialRampToValueAtTime(0.04, endTime);

  fundamental.connect(master);
  overtone.connect(overtoneGain);
  overtoneGain.connect(master);
  master.connect(ctx.destination);

  fundamental.start(startTime);
  overtone.start(startTime);
  fundamental.stop(endTime + 0.02);
  overtone.stop(endTime + 0.02);
}

/**
 * Short non-intrusive audio feedback chime on note judgments.
 */
export function playJudgeFeedbackSfx(
  ctx: AudioContext,
  grade: 'perfect' | 'great' | 'good' | 'miss',
  volume = 0.45,
): void {
  const safeVol = Math.max(0, Math.min(1, volume));
  if (safeVol <= 0.01) return;

  const t0 = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  if (grade === 'miss') {
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(130, t0);
    osc.frequency.exponentialRampToValueAtTime(82, t0 + 0.095);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.1 * safeVol, t0 + 0.008);
    gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.1);
  } else {
    osc.type = 'sine';
    const freq = grade === 'perfect' ? 1046.5 : grade === 'great' ? 880 : 659.25;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(
      (grade === 'perfect' ? 0.14 : 0.1) * safeVol,
      t0 + 0.004,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.085);
  }

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + 0.11);
}
