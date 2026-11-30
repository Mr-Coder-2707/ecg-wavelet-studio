"""Flask API for the ECG wavelet-compression dashboard.

Vercel runs this file as a Python serverless function; locally run
`python api/index.py` (or `flask --app api/index run --port 5000`).
"""
from __future__ import annotations

import sys
import math
from pathlib import Path

import numpy as np
from flask import Flask, jsonify, request, send_from_directory

sys.path.insert(0, str(Path(__file__).resolve().parent))

import ecg_core  # noqa: E402
import import_formats  # noqa: E402
import signal_library  # noqa: E402

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 25 * 1024 * 1024


@app.errorhandler(413)
def too_large(_exc):
    return jsonify({"error": "Upload exceeds the 25 MB limit"}), 413


@app.after_request
def _cors(resp):
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
    resp.headers["Cache-Control"] = "public, max-age=60"
    return resp


@app.get("/api/health")
def health():
    sig = ecg_core.load_signal()
    return jsonify({
        "status": "ok",
        "record": sig["record"],
        "sampleCount": sig["sampleCount"],
        "fs": sig["fs"],
        "wavelets": ecg_core.WAVELETS,
    })


@app.get("/api/signal")
def signal():
    sig = ecg_core.load_signal()
    payload = {k: v for k, v in sig.items() if k != "signal"}
    return jsonify(payload)


@app.get("/api/compress")
def compress():
    def num(name, default, cast=float):
        raw = request.args.get(name)
        try:
            value = cast(raw) if raw is not None else default
        except (TypeError, ValueError) as exc:
            raise ValueError(f"{name} must be a valid {cast.__name__}") from exc
        if isinstance(value, float) and not math.isfinite(value):
            raise ValueError(f"{name} must be finite")
        return value

    try:
        wavelet = request.args.get("wavelet", "db4")
        keep = num("keep", 10.0)
        level = num("level", 6, int)
        bits = num("bits", 8, int)
        points = num("points", 1800, int)
        start = num("start", 0.0)
        end_raw = request.args.get("end")
        end = num("end", None) if end_raw not in (None, "") else None
        if not 0.5 <= keep <= 60:
            raise ValueError("keep must be between 0.5 and 60")
        if not 1 <= level <= ecg_core.MAX_LEVEL:
            raise ValueError(f"level must be between 1 and {ecg_core.MAX_LEVEL}")
        if not 2 <= bits <= 16:
            raise ValueError("bits must be between 2 and 16")
        if not 1 <= points <= 6000:
            raise ValueError("points must be between 1 and 6000")
        duration = ecg_core.load_signal()["sampleCount"] / ecg_core.load_signal()["fs"]
        if start < 0 or start >= duration:
            raise ValueError(f"start must be between 0 and {duration:g} (exclusive)")
        if end is not None and (end <= start or end > duration):
            raise ValueError(f"end must be greater than start and at most {duration:g}")
        return jsonify(ecg_core.view(wavelet, keep, level, bits, points, start, end))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@app.get("/api/compare")
def compare():
    try:
        level = int(request.args.get("level", 6))
        bits = int(request.args.get("bits", 8))
        if not 1 <= level <= ecg_core.MAX_LEVEL:
            raise ValueError(f"level must be between 1 and {ecg_core.MAX_LEVEL}")
        if not 2 <= bits <= 16:
            raise ValueError("bits must be between 2 and 16")
        return jsonify(ecg_core.comparison(level, bits))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@app.get("/api/wavelets")
def wavelets():
    return jsonify({"wavelets": ecg_core.WAVELETS, "maxLevel": ecg_core.MAX_LEVEL})


@app.get("/api/signals")
def list_signals():
    return jsonify({"signals": signal_library.list_signals()})


@app.get("/api/signals/<signal_id>")
def get_signal(signal_id: str):
    try:
        return jsonify(signal_library.get_signal(signal_id))
    except KeyError:
        return jsonify({"error": "unknown signal id"}), 404


@app.post("/api/import")
def import_signal():
    uploads = [f for f in request.files.getlist("files") if f and f.filename]
    if not uploads:
        return jsonify({"error": "Choose an ECG file to import"}), 400
    files = {Path(f.filename).suffix.lower(): f.read() for f in uploads}
    stems = {Path(f.filename).suffix.lower(): Path(f.filename).stem.lower() for f in uploads}
    if ".hea" in stems and ".dat" in stems and stems[".hea"] != stems[".dat"]:
        return jsonify({"error": "WFDB .hea and .dat filenames must have the same record name"}), 400
    primary = next((f for f in uploads if Path(f.filename).suffix.lower() not in (".hea", ".dat")), None)
    if primary is None:
        primary = uploads[0]
    extension = Path(primary.filename).suffix.lower()
    try:
        result = import_formats.parse_upload(primary.filename, files.get(extension, primary.read()), files)
        fs_values = result.pop("leadSamplingFrequencies", None)
        for index, lead in enumerate(result["leads"]):
            if fs_values:
                lead["samplingFrequency"] = fs_values[index]
            elif result.get("samplingFrequency"):
                lead["samplingFrequency"] = result["samplingFrequency"]
            lead["sampleCount"] = len(lead["samples"])
            lead["durationSeconds"] = (lead["sampleCount"] / lead["samplingFrequency"]
                                       if lead.get("samplingFrequency") else None)
        result["leadSamplingFrequencies"] = fs_values
        return jsonify(result)
    except (ValueError, OSError) as exc:
        return jsonify({"error": str(exc)}), 400


@app.post("/api/process")
def process_signal():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Request body must be JSON"}), 400
    try:
        samples = body.get("samples")
        if not isinstance(samples, list) or not 32 <= len(samples) <= import_formats.MAX_SAMPLES:
            raise ValueError(f"samples must contain 32–{import_formats.MAX_SAMPLES:,} values")
        if any(isinstance(value, bool) for value in samples):
            raise ValueError("samples must be numeric values")
        signal_values = np.asarray(samples, dtype=np.float64)
        if not np.isfinite(signal_values).all():
            raise ValueError("samples must be finite numeric values")
        fs = float(body.get("fs"))
        if not np.isfinite(fs) or fs <= 0 or fs > 20_000:
            raise ValueError("fs must be between 0 and 20000 Hz")
        metadata = body.get("metadata") or {}
        if not isinstance(metadata, dict):
            raise ValueError("metadata must be an object")
        wavelet = str(body.get("wavelet", "db4"))
        keep, level, bits = float(body.get("keep", 10)), int(body.get("level", 6)), int(body.get("bits", 8))
        points = int(body.get("points", 1800))
        start, end = float(body.get("start", 0)), float(body.get("end", len(signal_values) / fs))
        if wavelet not in ecg_core.WAVELETS:
            raise ValueError(f"unsupported wavelet; choose one of {ecg_core.WAVELETS}")
        if not 0.5 <= keep <= 60:
            raise ValueError("keep must be between 0.5 and 60")
        if not 1 <= level <= ecg_core.MAX_LEVEL:
            raise ValueError(f"level must be between 1 and {ecg_core.MAX_LEVEL}")
        if not 2 <= bits <= 16:
            raise ValueError("bits must be between 2 and 16")
        if not 1 <= points <= 6000:
            raise ValueError("points must be between 1 and 6000")
        duration = len(signal_values) / fs
        if not np.isfinite(start) or not np.isfinite(end) or start < 0 or start >= duration or end <= start or end > duration:
            raise ValueError(f"time range must be inside 0–{duration:g} seconds")
        source_bits = int(body.get("sourceBitsPerSample", 16))
        if not 1 <= source_bits <= 64:
            raise ValueError("sourceBitsPerSample must be between 1 and 64")
        result = ecg_core.view(wavelet, keep, level, bits, points, start, end,
                               signal_values, fs, metadata, source_bits)
        return jsonify(result)
    except (TypeError, ValueError, OverflowError) as exc:
        return jsonify({"error": str(exc)}), 400


DIST = Path(__file__).resolve().parents[1] / "dist"


@app.get("/")
@app.get("/<path:asset>")
def spa(asset: str = "index.html"):
    """Serve the built React app when running the Flask server directly.

    On Vercel the static build is served by the CDN and only /api/* reaches
    this function, so this route is a local convenience.
    """
    if not DIST.exists():
        return jsonify({"error": "dist/ not built - run `npm run build`"}), 404
    target = (DIST / asset).resolve()
    if target.is_file() and str(target).startswith(str(DIST)):
        return send_from_directory(DIST, asset)
    return send_from_directory(DIST, "index.html")


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)
