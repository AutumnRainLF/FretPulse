#!/usr/bin/env python3
"""M4 offline Karplus-Strong strummed-chord Chroma benchmark & confusion matrix.

Usage:
    E:\\Agy\\Environment\\python-dsp\\Scripts\\python.exe tools\\dsp-bench\\bench_m4_chords.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import soundfile as sf

SAMPLE_RATE = 48_000
DURATION_SEC = 1.0
FFT_SIZE = 4096
STRUM_STAGGER_SEC = 0.018
STANDARD_TUNING = [40, 45, 50, 55, 59, 64]  # Low E -> High e
PC_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

CORE_VOICINGS: dict[str, list[int | None]] = {
    "C": [None, 3, 2, 0, 1, 0],
    "G": [3, 2, 0, 0, 0, 3],
    "D": [None, None, 0, 2, 3, 2],
    "A": [None, 0, 2, 2, 2, 0],
    "E": [0, 2, 2, 1, 0, 0],
    "F": [1, 3, 3, 2, 1, 1],
    "Am": [None, 0, 2, 2, 1, 0],
    "Em": [0, 2, 2, 0, 0, 0],
    "Dm": [None, None, 0, 2, 3, 1],
    "Bm": [None, 2, 4, 4, 3, 2],
    "G7": [3, 2, 0, 0, 0, 1],
    "E7": [0, 2, 0, 1, 0, 0],
}

CHORD_INTERVALS: dict[str, tuple[int, list[int]]] = {
    "C": (0, [0, 4, 7]),
    "G": (7, [0, 4, 7]),
    "D": (2, [0, 4, 7]),
    "A": (9, [0, 4, 7]),
    "E": (4, [0, 4, 7]),
    "F": (5, [0, 4, 7]),
    "Am": (9, [0, 3, 7]),
    "Em": (4, [0, 3, 7]),
    "Dm": (2, [0, 3, 7]),
    "Bm": (11, [0, 3, 7]),
    "G7": (7, [0, 4, 7, 10]),
    "E7": (4, [0, 4, 7, 10]),
}


def midi_to_freq(midi: int) -> float:
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


def karplus_strong(freq_hz: float, duration_sec: float, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n_samples = int(SAMPLE_RATE * duration_sec)
    period_f = (SAMPLE_RATE / freq_hz) - 0.5
    delay = int(math.floor(period_f))
    frac = period_f - delay

    burst = rng.uniform(-1.0, 1.0, delay + 2).astype(np.float64)
    burst = np.convolve(burst, [0.25, 0.5, 0.25], mode="same")
    burst -= np.mean(burst)

    out = np.zeros(n_samples, dtype=np.float64)
    out[: len(burst)] = burst

    decay = 0.9965 if freq_hz < 180 else 0.9955
    for i in range(delay + 2, n_samples):
        s0, s1, s2 = out[i - delay], out[i - delay - 1], out[i - delay - 2]
        interp_curr = s0 * (1.0 - frac) + s1 * frac
        interp_prev = s1 * (1.0 - frac) + s2 * frac
        out[i] = decay * 0.5 * (interp_curr + interp_prev)
    return out


def synthesize_strummed_chord(name: str, snr_db: float = 20.0, seed_base: int = 100) -> np.ndarray:
    voicing = CORE_VOICINGS[name]
    n_samples = int(SAMPLE_RATE * DURATION_SEC)
    mix = np.zeros(n_samples, dtype=np.float64)

    strum_idx = 0
    for s_idx, fret in enumerate(voicing):
        if fret is None:
            continue
        midi = STANDARD_TUNING[s_idx] + fret
        freq = midi_to_freq(midi)
        start = int(strum_idx * STRUM_STAGGER_SEC * SAMPLE_RATE)
        rem_sec = (n_samples - start) / SAMPLE_RATE
        string_wave = karplus_strong(freq, rem_sec, seed=seed_base + s_idx * 17)
        weight = 1.15 if strum_idx == 0 else 1.0
        mix[start : start + len(string_wave)] += string_wave * weight
        strum_idx += 1

    peak = float(np.max(np.abs(mix)))
    if peak > 0:
        mix = mix / peak * 0.72

    # Add realistic ~20 dB SNR ambient white noise
    rng = np.random.default_rng(seed_base + 999)
    sig_power = float(np.mean(mix * mix))
    noise_std = math.sqrt(sig_power / (10.0 ** (snr_db / 10.0)))
    mix += rng.normal(0.0, noise_std, size=n_samples)
    return np.clip(mix, -1.0, 1.0).astype(np.float32)


def normalize_l2(v: np.ndarray) -> np.ndarray:
    n = float(np.linalg.norm(v))
    return v / n if n > 1e-8 else v


def build_template(name: str) -> tuple[int, set[int], np.ndarray]:
    root_pc, intervals = CHORD_INTERVALS[name]
    vec = np.zeros(12, dtype=np.float64)
    pc_set: set[int] = set()
    for iv in intervals:
        pc = (root_pc + iv) % 12
        pc_set.add(pc)
        if iv == 0:
            w = 1.0
        elif iv in (3, 4):
            w = 0.95
        elif iv == 7:
            w = 0.72
        else:
            w = 0.65
        vec[pc] = max(vec[pc], w)
    return root_pc, pc_set, normalize_l2(vec)


def extract_chroma(samples: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Exact Hann-windowed semitone DFT chromagram (E2..E5) with harmonic bleed suppression."""
    n = FFT_SIZE
    hann = np.hanning(n)
    w = samples[:n].astype(np.float64) * hann
    t = np.arange(n, dtype=np.float64) / SAMPLE_RATE

    min_midi = 40  # E2
    max_midi = 76  # E5
    bass_max_midi = 50  # D3

    note_mag = np.zeros(max_midi + 1, dtype=np.float64)
    for midi in range(min_midi, max_midi + 1):
        freq = 440.0 * (2.0 ** ((midi - 69) / 12.0))
        ang = 2.0 * math.pi * freq * t
        note_mag[midi] = math.hypot(float(np.dot(w, np.cos(ang))), float(np.dot(w, np.sin(ang)))) * (2.0 / n)

    chroma = np.zeros(12, dtype=np.float64)
    bass = np.zeros(12, dtype=np.float64)
    for midi in range(min_midi, max_midi + 1):
        mag = note_mag[midi]
        if midi - 19 >= min_midi:
            mag = max(0.0, mag - 0.18 * note_mag[midi - 19])
        if midi - 12 >= min_midi:
            mag = max(0.0, mag - 0.12 * note_mag[midi - 12])
        power = mag * mag
        pc = midi % 12
        chroma[pc] += power
        if midi <= bass_max_midi:
            bass[pc] += power * math.exp(-0.08 * (midi - min_midi))

    return normalize_l2(np.sqrt(chroma)), normalize_l2(np.sqrt(bass))


def predict_chord(samples: np.ndarray, templates: dict[str, tuple[int, set[int], np.ndarray]]) -> list[tuple[str, float]]:
    c_acc = np.zeros(12, dtype=np.float64)
    b_acc = np.zeros(12, dtype=np.float64)
    for start_sec in (0.20, 0.30):
        s = int(start_sec * SAMPLE_RATE)
        c, b = extract_chroma(samples[s : s + FFT_SIZE])
        c_acc += c
        b_acc += b
    chroma = normalize_l2(c_acc)
    bass = normalize_l2(b_acc)

    results: list[tuple[str, float]] = []
    for name, (root_pc, pc_set, tmpl) in templates.items():
        cos_sim = float(np.dot(chroma, tmpl))
        non_chord = float(sum(chroma[pc] ** 2 for pc in range(12) if pc not in pc_set))
        bass_root = float(bass[root_pc])
        parsimony = 0.035 if len(pc_set) >= 4 else 0.0
        score = max(0.0, min(1.0, cos_sim * 0.88 + 0.22 * bass_root - 0.10 * non_chord - parsimony))
        results.append((name, score))

    results.sort(key=lambda x: x[1], reverse=True)
    return results


def main() -> None:
    out_dir = Path(__file__).resolve().parent / "output" / "chords"
    out_dir.mkdir(parents=True, exist_ok=True)
    templates = {name: build_template(name) for name in CORE_VOICINGS}

    correct = 0
    rows = []
    for idx, chord in enumerate(CORE_VOICINGS):
        wav = synthesize_strummed_chord(chord, snr_db=20.0, seed_base=100 + idx * 31)
        sf.write(str(out_dir / f"{chord}.wav"), wav, SAMPLE_RATE, subtype="PCM_16")

        preds = predict_chord(wav, templates)
        top1, conf1 = preds[0]
        top2, conf2 = preds[1]
        ok = top1 == chord
        if ok:
            correct += 1
        mark = "OK  " if ok else "MISS"
        print(f"[{mark}] {chord:3s} -> Top1={top1:3s} ({conf1:.3f})  Top2={top2:3s} ({conf2:.3f})")
        rows.append({"expected": chord, "top1": top1, "conf1": round(conf1, 3), "top2": top2, "conf2": round(conf2, 3), "ok": ok})

    acc = (correct / len(CORE_VOICINGS)) * 100.0
    (out_dir / "confusion.json").write_text(json.dumps({"accuracyPct": round(acc, 2), "rows": rows}, indent=2), encoding="utf-8")
    print(f"CHORD_TOP1_ACCURACY={acc:.1f}% ({correct}/{len(CORE_VOICINGS)})")
    if acc < 88.0:
        raise SystemExit(f"Chord accuracy below 88% target: {acc:.1f}%")


if __name__ == "__main__":
    main()
