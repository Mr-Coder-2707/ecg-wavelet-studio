"""DWT ECG compression core.

Forward DWT -> keep the largest-magnitude coefficients -> uniform quantisation
-> inverse DWT. Returns quality metrics (CR, PRD, SNR, RMSE) and the series
needed by the dashboard.
"""
from __future__ import annotations

import json
import math
from functools import lru_cache
from pathlib import Path

import numpy as np
import pywt

DATA_PATH = Path(__file__).resolve().parent / "data" / "ecg_signal.json"

WAVELETS = ["haar", "db4", "sym8", "coif3", "bior4.4"]
MAX_LEVEL = 8
SOURCE_BITS_PER_SAMPLE = 11  # MIT-BIH ADC resolution


@lru_cache(maxsize=1)
def load_signal() -> dict:
    with open(DATA_PATH, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    data["signal"] = np.asarray(data["samples"], dtype=np.float64)
    return data


def _bits_needed(n: int) -> int:
    return max(1, math.ceil(math.log2(max(1, n))))


def _quantise(values: np.ndarray, bits: int) -> np.ndarray:
    if values.size == 0:
        return values
    levels = (1 << bits) - 1
    lo, hi = float(values.min()), float(values.max())
    if hi <= lo:
        return np.zeros_like(values)
    step = (hi - lo) / levels
    q = np.round((values - lo) / step)
    return q * step + lo


def compress(wavelet: str = "db4", keep_percent: float = 10.0, level: int = 6, bits: int = 8,
             signal_data=None, fs: float | None = None, metadata: dict | None = None,
             source_bits_per_sample: int | None = None) -> dict:
    if wavelet not in WAVELETS:
        raise ValueError(f"unsupported wavelet: {wavelet!r}; choose one of {WAVELETS}")
    level = int(max(1, min(MAX_LEVEL, level)))
    bits = int(max(2, min(16, bits)))
    keep_percent = float(max(0.5, min(60.0, keep_percent)))

    base = load_signal() if signal_data is None else None
    signal = np.asarray(base["signal"] if signal_data is None else signal_data, dtype=np.float64).reshape(-1)
    n = signal.size
    if n < 32 or not np.isfinite(signal).all():
        raise ValueError("signal must contain at least 32 finite samples")
    fs = float(base["fs"] if fs is None else fs)
    if not math.isfinite(fs) or fs <= 0:
        raise ValueError("sampling frequency must be a positive finite number")
    if signal_data is not None:
        safe_level = max(1, pywt.dwt_max_level(n, pywt.Wavelet(wavelet).dec_len))
        if level > safe_level:
            raise ValueError(f"level {level} is too high for {n} samples with {wavelet}; use level {safe_level} or lower")

    coeffs = pywt.wavedec(signal, wavelet, level=level, mode="periodization")
    lengths = [int(c.size) for c in coeffs]
    flat = np.concatenate(coeffs)
    total = int(flat.size)

    k = int(max(1, min(total, round(total * keep_percent / 100.0))))
    order = np.argsort(np.abs(flat))[::-1]
    keep_idx = np.sort(order[:k])

    kept_q = _quantise(flat[keep_idx], bits)
    recon_flat = np.zeros_like(flat)
    recon_flat[keep_idx] = kept_q

    split, pos = [], 0
    for length in lengths:
        split.append(recon_flat[pos:pos + length])
        pos += length
    recon = pywt.waverec(split, wavelet, mode="periodization")[:n]

    err = signal - recon
    energy = float(np.sum(signal ** 2))
    noise = float(np.sum(err ** 2))
    prd = 100.0 * math.sqrt(noise / energy) if energy > 0 else 0.0
    snr = 10.0 * math.log10(energy / noise) if noise > 0 else 99.0
    rmse = float(math.sqrt(noise / n))
    max_err = float(np.max(np.abs(err)))

    index_bits = _bits_needed(total)
    compressed_bits = k * (bits + index_bits) + 64
    source_bits = int(source_bits_per_sample or (SOURCE_BITS_PER_SAMPLE if base else 16))
    original_bits = n * source_bits

    per_level = []
    for i, c in enumerate(coeffs):
        start = sum(lengths[:i])
        mask = np.isin(np.arange(start, start + c.size), keep_idx)
        e_total = float(np.sum(c ** 2))
        e_kept = float(np.sum(c[mask] ** 2))
        per_level.append({
            "level": 0 if i == 0 else level - i + 1,
            "name": ("Approximation A%d" % level) if i == 0 else ("Detail D%d" % (level - i + 1)),
            "count": int(c.size),
            "kept": int(mask.sum()),
            "energy": e_total,
            "energyKept": e_kept,
            "energyPct": (100.0 * e_kept / e_total) if e_total > 0 else 0.0,
        })

    return {
        "params": {
            "wavelet": wavelet,
            "keepPercent": keep_percent,
            "level": level,
            "bits": bits,
            "sampleCount": n,
            "fs": fs,
        },
        "metrics": {
            "cr": round(original_bits / compressed_bits, 3),
            "crValuesOnly": round(original_bits / max(1, k * bits), 3),
            "prd": round(prd, 3),
            "snr": round(snr, 3),
            "rmse": round(rmse, 3),
            "mse": round(noise / n, 3),
            "maxAbsError": round(max_err, 3),
            "keptCoefficients": k,
            "totalCoefficients": total,
            "compressedBits": int(compressed_bits),
            "originalBits": int(original_bits),
            "indexBitsPerCoefficient": int(index_bits),
        },
        "perLevel": per_level,
        "signal": metadata,
        "arrays": {"original": signal, "reconstructed": recon, "error": err, "coefficients": flat},
    }


def _downsample(arr: np.ndarray, target: int) -> list[float]:
    n = arr.size
    if target >= n:
        return [round(float(v), 2) for v in arr]
    idx = np.linspace(0, n - 1, target)
    lo = np.floor(idx).astype(int)
    hi = np.minimum(lo + 1, n - 1)
    frac = idx - lo
    out = arr[lo] * (1 - frac) + arr[hi] * frac
    return [round(float(v), 2) for v in out]


def view(wavelet: str, keep_percent: float, level: int, bits: int,
         points: int = 1800, start_s: float = 0.0, end_s: float | None = None,
         signal_data=None, fs: float | None = None, metadata: dict | None = None,
         source_bits_per_sample: int | None = None) -> dict:
    """Compress, then return the requested time window as downsampled series."""
    res = compress(wavelet, keep_percent, level, bits, signal_data, fs, metadata, source_bits_per_sample)
    arrays = res.pop("arrays")
    fs = res["params"]["fs"]
    n = arrays["original"].size
    start_s = max(0.0, min(float(start_s), n / fs))
    end_s = n / fs if end_s is None else max(start_s, min(float(end_s), n / fs))
    i0, i1 = int(start_s * fs), int(end_s * fs)
    points = int(max(200, min(6000, points)))

    res["window"] = {"start": round(start_s, 3), "end": round(end_s, 3), "points": points}
    res["series"] = {
        "original": _downsample(arrays["original"][i0:i1], points),
        "reconstructed": _downsample(arrays["reconstructed"][i0:i1], points),
        "error": _downsample(arrays["error"][i0:i1], points),
    }
    res["coefficients"] = _downsample(arrays["coefficients"], min(2400, max(200, points)))
    return res


@lru_cache(maxsize=8)
def _comparison_cached(level: int, bits: int) -> str:
    rows = []
    for w in WAVELETS:
        for keep in (2, 4, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50):
            m = compress(w, keep, level, bits)["metrics"]
            rows.append({"wavelet": w, "keep": keep, **m})
    return json.dumps({"level": level, "bits": bits, "points": rows})


def comparison(level: int = 6, bits: int = 8) -> dict:
    return json.loads(_comparison_cached(int(level), int(bits)))
