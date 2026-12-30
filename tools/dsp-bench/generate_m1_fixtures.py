#!/usr/bin/env python3
"""Generate M1 synthetic guitar open-string audio fixtures via Karplus-Strong synthesis.

Usage:
    E:\\Agy\\Environment\\python-dsp\\Scripts\\python.exe tools\\dsp-bench\\generate_m1_fixtures.py --verify
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
import soundfile as sf

SAMPLE_RATE = 48_000
DURATION_SEC = 1.8

STANDARD_STRINGS = [
    {"string": 6, "note": "E2", "midi": 40},
    {"string": 5, "note": "A2", "midi": 45},
    {"string": 4, "note": "D3", "midi": 50},
    {"string": 3, "note": "G3", "midi": 55},
    {"string": 2, "note": "B3", "midi": 59},
    {"string": 1, "note": "E4", "midi": 64},
]


def midi_to_freq(midi: int, a4_hz: float = 440.0) -> float:
    return a4_hz * (2.0 ** ((midi - 69) / 12.0))


def karplus_strong(freq_hz: float, sample_rate: int, duration_sec: float, seed: int = 0) -> np.ndarray:
    """Karplus-Strong plucked string synthesis with fractional-delay linear tuning."""
    rng = np.random.default_rng(seed)
    n_samples = int(sample_rate * duration_sec)
    # Fractional delay length minus 0.5 sample group delay of the 2-point averaging filter.
    period_f = (sample_rate / freq_hz) - 0.5
    delay = int(math.floor(period_f))
    frac = period_f - delay

    # Mildly shaped pluck burst
    burst = rng.uniform(-1.0, 1.0, delay + 2).astype(np.float64)
    burst = np.convolve(burst, [0.25, 0.5, 0.25], mode="same")
    burst -= np.mean(burst)

    out = np.zeros(n_samples, dtype=np.float64)
    out[: len(burst)] = burst

    # All-pass / linear fractional interpolation damping for accurate pitch tuning
    decay = 0.9965 if freq_hz < 180 else 0.9955
    for i in range(delay + 2, n_samples):
        s0 = out[i - delay]
        s1 = out[i - delay - 1]
        s2 = out[i - delay - 2]
        interp_curr = s0 * (1.0 - frac) + s1 * frac
        interp_prev = s1 * (1.0 - frac) + s2 * frac
        out[i] = decay * 0.5 * (interp_curr + interp_prev)

    peak = float(np.max(np.abs(out)))
    if peak > 0:
        out = out / peak * 0.75
    return out.astype(np.float32)


def estimate_pitch_autocorr(signal: np.ndarray, sample_rate: int) -> float:
    """Estimates fundamental frequency from sustain segment using normalized autocorrelation."""
    start = int(0.15 * sample_rate)
    window = signal[start : start + 4096].astype(np.float64)
    window -= np.mean(window)
    n = len(window)
    fft_size = 1 << (2 * n - 1).bit_length()
    spec = np.fft.rfft(window, fft_size)
    ac = np.fft.irfft(spec * np.conj(spec), fft_size)[:n]
    if ac[0] <= 0:
        return 0.0
    ac /= ac[0]

    min_lag = int(sample_rate / 400.0)
    max_lag = int(sample_rate / 70.0)
    # Find the first strong local peak above 0.7 to avoid subharmonic lag selection
    peak_idx = -1
    for lag in range(min_lag, min(max_lag, n - 2)):
        if ac[lag] > 0.7 and ac[lag] >= ac[lag - 1] and ac[lag] >= ac[lag + 1]:
            peak_idx = lag
            break
    if peak_idx < 0:
        peak_idx = int(np.argmax(ac[min_lag:max_lag]) + min_lag)

    # Parabolic interpolation around peak
    y0, y1, y2 = ac[peak_idx - 1], ac[peak_idx], ac[peak_idx + 1]
    denom = y0 - 2.0 * y1 + y2
    shift = 0.5 * (y0 - y2) / denom if abs(denom) > 1e-12 else 0.0
    return sample_rate / (peak_idx + shift)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Karplus-Strong M1 guitar string fixtures.")
    parser.add_argument("--verify", action="store_true", help="Run autocorrelation pitch check on generated WAVs.")
    args = parser.parse_args()

    out_dir = Path(__file__).resolve().parent / "output"
    out_dir.mkdir(parents=True, exist_ok=True)

    manifest = {
        "sampleRate": SAMPLE_RATE,
        "durationSec": DURATION_SEC,
        "fixtures": [],
    }

    max_err_cents = 0.0
    for idx, spec in enumerate(STANDARD_STRINGS):
        target_hz = midi_to_freq(spec["midi"])
        samples = karplus_strong(target_hz, SAMPLE_RATE, DURATION_SEC, seed=42 + idx)
        filename = f"string{spec['string']}_{spec['note']}.wav"
        wav_path = out_dir / filename
        sf.write(str(wav_path), samples, SAMPLE_RATE, subtype="PCM_16")

        entry = {
            "string": spec["string"],
            "note": spec["note"],
            "midi": spec["midi"],
            "targetHz": round(target_hz, 4),
            "file": filename,
        }

        if args.verify:
            measured_hz = estimate_pitch_autocorr(samples, SAMPLE_RATE)
            err_cents = 1200.0 * math.log2(measured_hz / target_hz) if measured_hz > 0 else 999.0
            max_err_cents = max(max_err_cents, abs(err_cents))
            entry["measuredHz"] = round(measured_hz, 4)
            entry["errorCents"] = round(err_cents, 2)
            print(
                f"String {spec['string']} ({spec['note']}): "
                f"target={target_hz:6.2f} Hz  measured={measured_hz:6.2f} Hz  err={err_cents:+5.2f} cents"
            )

        manifest["fixtures"].append(entry)

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Generated {len(STANDARD_STRINGS)} fixtures in {out_dir}")
    if args.verify:
        print(f"MAX_ERROR_CENTS={max_err_cents:.2f}")
        if max_err_cents > 12.0:
            raise SystemExit(f"Pitch accuracy exceeded 12 cents: {max_err_cents:.2f}")


if __name__ == "__main__":
    main()
