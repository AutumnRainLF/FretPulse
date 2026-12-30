import { STANDARD_TUNING_MIDI } from '../dsp/musicTheory';
import type { GuitarStringNumber } from './types';

export interface FingeringAssignment {
  string: GuitarStringNumber;
  fret: number;
  midi: number;
}

export interface OptimizeFingeringOptions {
  capo?: number;
  maxFret?: number;
  preferredMinFret?: number;
}

function clampStringNumber(num: number): GuitarStringNumber {
  if (num <= 1) return 1;
  if (num >= 6) return 6;
  return num as GuitarStringNumber;
}

function foldIntoPlayableRange(midi: number, minMidi: number, maxMidi: number): number {
  let folded = Math.round(midi);
  while (folded < minMidi) folded += 12;
  while (folded > maxMidi) folded -= 12;
  return folded;
}

function getCandidates(
  midi: number,
  tuning: readonly number[],
  capo: number,
  maxFret: number,
): FingeringAssignment[] {
  const stringCount = tuning.length;
  const minPlayable = Math.min(...tuning) + capo;
  const maxPlayable = Math.max(...tuning) + capo + maxFret;
  const targetMidi = foldIntoPlayableRange(midi, minPlayable, maxPlayable);

  const candidates: FingeringAssignment[] = [];
  for (let idx = 0; idx < stringCount; idx += 1) {
    const fret = targetMidi - (tuning[idx] + capo);
    if (fret >= 0 && fret <= maxFret) {
      // tuning is low-to-high (idx 0 = low E string 6, idx 5 = high e string 1)
      candidates.push({
        string: clampStringNumber(stringCount - idx),
        fret,
        midi: targetMidi,
      });
    }
  }

  if (candidates.length === 0) {
    candidates.push({ string: 1, fret: 0, midi: targetMidi });
  }
  return candidates;
}

function emissionCost(candidate: FingeringAssignment, preferredMinFret: number): number {
  let cost = 0;
  if (candidate.fret === 0) {
    cost -= 0.4; // Open strings are easy and resonant
  } else if (candidate.fret > 12) {
    cost += (candidate.fret - 12) * 0.45;
  }
  if (preferredMinFret > 0 && candidate.fret > 0 && candidate.fret < preferredMinFret) {
    cost += (preferredMinFret - candidate.fret) * 0.25;
  }
  return cost;
}

function transitionCost(prev: FingeringAssignment, curr: FingeringAssignment): number {
  const fretDiff = Math.abs(curr.fret - prev.fret);
  const stringDiff = Math.abs(curr.string - prev.string);
  const fretWeight = prev.fret === 0 || curr.fret === 0 ? 0.35 : 1.4;
  return fretWeight * fretDiff + 0.7 * stringDiff;
}

/**
 * Assigns an optimal (string, fret) sequence to a series of MIDI pitches using Viterbi DP,
 * minimizing hand position jumps while rewarding ergonomic open strings.
 */
export function optimizeFingering(
  midiNotes: readonly number[],
  tuning: readonly number[] = STANDARD_TUNING_MIDI,
  options: OptimizeFingeringOptions = {},
): FingeringAssignment[] {
  if (midiNotes.length === 0) return [];

  const capo = options.capo ?? 0;
  const maxFret = options.maxFret ?? 20;
  const preferredMinFret = options.preferredMinFret ?? 0;

  const layers = midiNotes.map((m) => getCandidates(m, tuning, capo, maxFret));
  const dpCosts: number[][] = [];
  const backPtrs: number[][] = [];

  dpCosts.push(layers[0].map((c) => emissionCost(c, preferredMinFret)));
  backPtrs.push(layers[0].map(() => -1));

  for (let t = 1; t < layers.length; t += 1) {
    const prevLayer = layers[t - 1];
    const currLayer = layers[t];
    const prevCosts = dpCosts[t - 1];
    const costs = new Array<number>(currLayer.length);
    const ptrs = new Array<number>(currLayer.length);

    for (let j = 0; j < currLayer.length; j += 1) {
      const curr = currLayer[j];
      const em = emissionCost(curr, preferredMinFret);
      let bestCost = Number.POSITIVE_INFINITY;
      let bestPrev = 0;

      for (let i = 0; i < prevLayer.length; i += 1) {
        const total = prevCosts[i] + transitionCost(prevLayer[i], curr) + em;
        if (total < bestCost) {
          bestCost = total;
          bestPrev = i;
        }
      }
      costs[j] = bestCost;
      ptrs[j] = bestPrev;
    }

    dpCosts.push(costs);
    backPtrs.push(ptrs);
  }

  // Backtrack best terminal state
  const lastIdx = layers.length - 1;
  let bestState = 0;
  let bestFinal = dpCosts[lastIdx][0];
  for (let j = 1; j < dpCosts[lastIdx].length; j += 1) {
    if (dpCosts[lastIdx][j] < bestFinal) {
      bestFinal = dpCosts[lastIdx][j];
      bestState = j;
    }
  }

  const result = new Array<FingeringAssignment>(layers.length);
  let cursor = bestState;
  for (let t = lastIdx; t >= 0; t -= 1) {
    result[t] = layers[t][cursor];
    cursor = backPtrs[t][cursor];
  }
  return result;
}
