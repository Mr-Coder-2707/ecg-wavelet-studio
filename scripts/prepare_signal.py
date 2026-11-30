"""Build api/data/ecg_signal.json from MIT-BIH record 100 (format 212).

Usage:  python3 scripts/prepare_signal.py path/to/100.dat
"""
import json
import sys
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parents[1] / "api" / "data" / "ecg_signal.json"
FS = 360
SECONDS = 60


def parse_212(path):
    buf = Path(path).read_bytes()
    ch0 = []
    for i in range(0, len(buf) - 2, 3):
        b0, b1, b2 = buf[i], buf[i + 1], buf[i + 2]
        s1 = (b0 & 0xFF) | ((b1 & 0x0F) << 8)
        if s1 > 2047:
            s1 -= 4096
        ch0.append(s1)
    return ch0


def detect_r_peaks(sig, fs=FS):
    """Lightweight R-peak detector: local maxima above 55% of the max, >= 0.25 s apart."""
    n = len(sig)
    peaks = []
    min_dist = int(0.25 * fs)
    threshold = 0.55 * float(np.max(sig))
    last = -min_dist
    for i in range(1, n - 1):
        if sig[i] > threshold and sig[i] >= sig[i - 1] and sig[i] > sig[i + 1]:
            if i - last >= min_dist:
                peaks.append(i)
                last = i
    return peaks


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("100.dat")
    ch0 = parse_212(src)
    n = SECONDS * FS
    sig = np.asarray(ch0[:n], dtype=np.float64)
    sig = sig - sig.mean()
    peaks = detect_r_peaks(sig)
    payload = {
        "record": "MIT-BIH Arrhythmia Database - record 100",
        "source": "https://physionet.org/content/mitdb/1.0.0/",
        "lead": "MLII",
        "fs": FS,
        "durationSeconds": SECONDS,
        "units": "ADC counts, baseline removed",
        "sampleCount": int(n),
        "rPeaks": peaks,
        "heartRate": round(60.0 * len(peaks) / SECONDS, 1),
        "samples": [round(float(v), 2) for v in sig],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, separators=(",", ":")))
    print(f"wrote {OUT} samples={n} peaks={len(peaks)} hr={payload['heartRate']} bytes={OUT.stat().st_size}")


if __name__ == "__main__":
    main()
