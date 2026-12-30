/**
 * Synthesizes a crisp percussive click sound scheduled against AudioContext time.
 */
export function scheduleClick(ctx: AudioContext, whenSec: number, accented = false): void {
  const startTime = Math.max(whenSec, ctx.currentTime);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  const baseFreq = accented ? 1320 : 960;
  osc.frequency.setValueAtTime(baseFreq, startTime);
  osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, startTime + 0.025);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(accented ? 0.45 : 0.3, startTime + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + 0.05);
}

/**
 * Plays a gentle plucked-like guitar reference tone (fundamental + soft 2nd harmonic)
 * for auditioning open strings in the tuner.
 */
export function playReferenceTone(ctx: AudioContext, freqHz: number, durationSec = 1.4): void {
  const startTime = ctx.currentTime + 0.01;
  const endTime = startTime + durationSec;

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, startTime);
  master.gain.linearRampToValueAtTime(0.28, startTime + 0.012);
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
