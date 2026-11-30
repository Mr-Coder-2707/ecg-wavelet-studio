"""Small ECG file readers for the upload endpoint; arrays are never resampled."""
from __future__ import annotations

import csv
import io
import json
import math
import re
import struct
from pathlib import Path

import numpy as np

MAX_SAMPLES = 300_000
MAX_LEADS = 16


def _signal(values, name, units="unspecified"):
    data = np.asarray(values, dtype=np.float64).reshape(-1)
    if data.size < 32 or data.size > MAX_SAMPLES:
        raise ValueError(f"{name}: expected 32–{MAX_SAMPLES:,} samples; found {data.size:,}")
    if not np.isfinite(data).all():
        raise ValueError(f"{name}: samples contain NaN or infinity")
    return {"id": str(name), "name": str(name), "samples": data.tolist(), "units": units}


def _columns(headers, rows, units="unspecified"):
    if not rows or len(rows) < 32:
        raise ValueError("The file must contain at least 32 sample rows")
    if len(headers) > MAX_LEADS + 1:
        raise ValueError(f"The file has too many columns (maximum {MAX_LEADS + 1})")
    width = len(headers)
    cols = [[] for _ in headers]
    for line, row in enumerate(rows, start=2):
        if len(row) != width:
            raise ValueError(f"Line {line} has {len(row)} columns; expected {width}")
        for col, cell in zip(cols, row):
            try:
                value = float(cell)
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Line {line} contains a non-numeric sample") from exc
            if not math.isfinite(value):
                raise ValueError(f"Line {line} contains a non-finite sample")
            col.append(value)
    result = []
    for i, (name, col) in enumerate(zip(headers, cols)):
        label = name or f"Column {i + 1}"
        match = re.search(r"\b(ADC\s*counts?|mV|uV|µV|V)\b", label, re.IGNORECASE)
        result.append({"id": str(i), "name": label, "samples": col, "units": match.group(1) if match else units})
    return result


def _time_guess(columns):
    for col in columns:
        name = col["name"].strip().lower()
        if re.search(r"(^|\b)(time|timestamp|seconds?|sec|ms)(\b|$)", name):
            return col["id"]
    if columns:
        values = columns[0]["samples"]
        if len(values) > 1 and all(b > a for a, b in zip(values[:1000], values[1:1001])):
            return columns[0]["id"]
    return None


def _fs_from_time(values):
    diffs = np.diff(np.asarray(values, dtype=np.float64))
    if not diffs.size or not np.isfinite(diffs).all() or np.any(diffs <= 0):
        raise ValueError("Time values must be finite and strictly increasing")
    dt = float(np.median(diffs))
    tolerance = max(1e-7, abs(dt) * 0.005)
    if np.max(np.abs(diffs - dt)) > tolerance:
        raise ValueError("Time intervals are not uniform; the samples were preserved, but DWT processing requires a uniform sampling interval")
    return 1.0 / dt


def _table(data: bytes, suffix: str):
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValueError("CSV/TXT must be UTF-8 text") from exc
    sample = text[:8192]
    if suffix == ".txt" and "," not in sample and "\t" not in sample and ";" not in sample:
        delimiter = None
        rows = [line.split() for line in text.splitlines() if line.strip()]
    else:
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",;\t ")
            delimiter = dialect.delimiter
        except csv.Error:
            delimiter = ","
        rows = list(csv.reader(io.StringIO(text), delimiter=delimiter))
        rows = [[cell.strip() for cell in row] for row in rows if any(cell.strip() for cell in row)]
    if not rows:
        raise ValueError("No sample rows were found")
    numeric_first = []
    for cell in rows[0]:
        try:
            float(cell)
            numeric_first.append(True)
        except ValueError:
            numeric_first.append(False)
    if any(numeric_first) and not all(numeric_first):
        raise ValueError("The first row mixes numeric samples and labels; remove the malformed row or add a full header")
    has_header = not all(numeric_first)
    headers = rows.pop(0) if has_header else [f"Column {i + 1}" for i in range(len(rows[0]))]
    columns = _columns(headers, rows)
    time_col = _time_guess(columns)
    time_values = next((c["samples"] for c in columns if c["id"] == time_col), None)
    fs, time_error = None, None
    time_unit = "s"
    if time_values is not None:
        try:
            time_label = next(c["name"] for c in columns if c["id"] == time_col).lower()
            time_unit = "ms" if re.search(r"(^|[_\s(])ms([_\s)]|$)|millisecond", time_label) else "s"
            fs = _fs_from_time(time_values) * (1000.0 if time_unit == "ms" else 1.0)
        except ValueError as exc:
            time_error = str(exc)
    leads = [c for c in columns if c["id"] != time_col]
    if not leads:
        raise ValueError("No ECG amplitude column remains after selecting the time column")
    return {"leads": columns, "timeColumn": time_col, "timeUnit": time_unit, "samplingFrequency": fs, "timeError": time_error, "units": "unspecified (file values)", "timeValues": time_values}


def _json_file(data):
    try:
        obj = json.loads(data.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("JSON is not valid UTF-8 JSON") from exc
    if isinstance(obj, list):
        columns = _columns([f"Column {i + 1}" for i in range(len(obj[0]))], obj) if obj and isinstance(obj[0], list) else [_signal(obj, "ECG")]
        return {"leads": columns, "samplingFrequency": None, "units": "unspecified (file values)"}
    if not isinstance(obj, dict):
        raise ValueError("JSON must contain a sample array or a signals object")
    fs = obj.get("fs", obj.get("samplingFrequency", obj.get("sampling_frequency")))
    units = obj.get("units", "unspecified (file values)")
    if "samples" in obj:
        samples = obj["samples"]
        if samples and isinstance(samples[0], list):
            leads = _columns(obj.get("leads", [f"Lead {i + 1}" for i in range(len(samples[0]))]), samples, units)
        else:
            leads = [_signal(samples, obj.get("lead", "ECG"), units)]
    elif "signals" in obj and isinstance(obj["signals"], dict):
        leads = [_signal(v, k, units) for k, v in obj["signals"].items()]
    else:
        raise ValueError("JSON must contain 'samples' or a 'signals' object")
    return {"leads": leads, "samplingFrequency": fs, "units": units}


def _wfdb(header: bytes, data: bytes):
    try:
        lines = header.decode("ascii").splitlines()
        first = lines[0].split()
        n_sig, fs = int(first[1]), float(first[2].split("/")[0])
    except (IndexError, ValueError, UnicodeDecodeError) as exc:
        raise ValueError("WFDB header is malformed") from exc
    if not 1 <= n_sig <= MAX_LEADS or not math.isfinite(fs) or fs <= 0:
        raise ValueError("WFDB header has invalid lead count or sampling frequency")
    specs = []
    for line in lines[1:n_sig + 1]:
        parts = line.split()
        if len(parts) < 2:
            raise ValueError("WFDB signal specification is incomplete")
        filename, fmt = parts[0], int(parts[1].split("x")[0])
        gain_unit = parts[2] if len(parts) > 2 else "0"
        match = re.match(r"([\d.]+)(?:\(([-\d.]+)\))?(?:/(\S+))?", gain_unit)
        gain = float(match.group(1)) if match else 0.0
        baseline = float(match.group(2)) if match and match.group(2) else None
        units = match.group(3) if match and match.group(3) else "ADC counts"
        name = parts[-1]
        specs.append({"file": filename, "format": fmt, "gain": gain, "baseline": baseline, "units": units, "name": name})
    if len({s["file"] for s in specs}) != 1:
        raise ValueError("WFDB records with multiple data files are not supported in one upload; choose a single-file record")
    fmts = {s["format"] for s in specs}
    if len(fmts) != 1 or next(iter(fmts)) not in (16, 212):
        raise ValueError("WFDB import supports shared-file formats 16 and 212")
    fmt = specs[0]["format"]
    if fmt == 16:
        if len(data) % 2:
            raise ValueError("WFDB 16-bit data file ends with an incomplete sample")
        decoded = np.frombuffer(data[:len(data) // 2 * 2], dtype="<i2").astype(np.float64)
    else:
        if len(data) % 3:
            raise ValueError("WFDB 212 data file ends with an incomplete packed sample")
        usable = len(data) - (len(data) % 3)
        raw = np.frombuffer(data[:usable], dtype=np.uint8).reshape(-1, 3)
        packed = np.empty(raw.shape[0] * 2, dtype=np.int16)
        packed[0::2] = raw[:, 0].astype(np.int16) | ((raw[:, 1] & 15).astype(np.int16) << 8)
        packed[1::2] = raw[:, 2].astype(np.int16) | ((raw[:, 1] & 240).astype(np.int16) << 4)
        packed[packed >= 2048] -= 4096
        decoded = packed.astype(np.float64)
    n_sig = len(specs)
    n = (decoded.size // n_sig) * n_sig
    if n < 32 * n_sig:
        raise ValueError("WFDB data file contains too few complete samples")
    matrix = decoded[:n].reshape(-1, n_sig)
    leads = []
    for i, spec in enumerate(specs):
        values = matrix[:, i]
        if spec["gain"] > 0:
            baseline = spec["baseline"] or 0.0
            values = (values - baseline) / spec["gain"]
        leads.append(_signal(values, spec["name"], spec["units"]))
    n_header = int(first[3]) if len(first) > 3 and first[3].isdigit() else None
    if n_header and matrix.shape[0] != n_header:
        raise ValueError(f"WFDB data has {matrix.shape[0]} samples; its header declares {n_header}")
    return {"leads": leads, "samplingFrequency": fs, "units": specs[0]["units"]}


def _edf(data: bytes):
    if len(data) < 256:
        raise ValueError("EDF header is incomplete")
    try:
        header = data[:256].decode("ascii")
        header_bytes, n_records = int(header[184:192]), int(header[236:244])
        record_duration, n_sig = float(header[244:252]), int(header[252:256])
        if n_sig < 1 or n_sig > MAX_LEADS or record_duration <= 0:
            raise ValueError
        pos = 256
        fields = []
        for width in (16, 80, 8, 8, 8, 8, 8, 80, 8, 32):
            fields.append([data[pos + i * width:pos + (i + 1) * width].decode("ascii").strip() for i in range(n_sig)])
            pos += width * n_sig
        labels, _, dimensions, pmin, pmax, dmin, dmax, _, spr, _ = fields
        if any("annotation" in label.lower() for label in labels):
            raise ValueError("EDF annotation channels are not ECG waveform leads and are not supported")
        spr_i = [int(v) for v in spr]
        record_bytes = sum(spr_i) * 2
        if not record_bytes or header_bytes < pos:
            raise ValueError
        available_records = (len(data) - header_bytes) // record_bytes
        if n_records < 0:
            n_records = available_records
        if n_records > available_records:
            raise ValueError("EDF file ends before its declared data records")
        if n_records <= 0:
            raise ValueError
        if (len(data) - header_bytes) % record_bytes:
            raise ValueError("EDF file contains an incomplete trailing data record")
        values = [[] for _ in range(n_sig)]
        for record in range(n_records):
            offset = header_bytes + record * record_bytes
            for channel, count in enumerate(spr_i):
                digital = np.frombuffer(data, dtype="<i2", count=count, offset=offset).astype(np.float64)
                offset += count * 2
                lo, hi = float(dmin[channel]), float(dmax[channel])
                phys_lo, phys_hi = float(pmin[channel]), float(pmax[channel])
                if hi == lo:
                    raise ValueError("EDF digital calibration range is invalid")
                physical = phys_lo + (digital - lo) * ((phys_hi - phys_lo) / (hi - lo))
                values[channel].extend(physical.tolist())
        leads = [_signal(v, labels[i] or f"Lead {i + 1}", dimensions[i] or "unspecified") for i, v in enumerate(values)]
        frequencies = [count / record_duration for count in spr_i]
        return {"leads": leads, "samplingFrequency": frequencies[0], "leadSamplingFrequencies": frequencies, "units": dimensions[0]}
    except (ValueError, UnicodeDecodeError, struct.error, IndexError) as exc:
        if isinstance(exc, ValueError) and str(exc):
            raise
        raise ValueError("EDF header or data records are invalid") from exc


def _mat(data: bytes):
    if data.startswith(b"MATLAB 7.3 MAT-file"):
        raise ValueError("MAT v7.3 uses HDF5 and is not supported by the installed project dependencies; save as MAT v7.2 or lower")
    try:
        from scipy.io import loadmat
    except ImportError as exc:
        raise ValueError("MAT import requires scipy; install the project requirements") from exc
    try:
        obj = loadmat(io.BytesIO(data))
    except Exception as exc:
        raise ValueError("MAT file could not be read") from exc
    fs = next((float(np.asarray(obj[k]).squeeze()) for k in ("fs", "Fs", "sampling_frequency", "samplingFrequency") if k in obj and np.asarray(obj[k]).size == 1), None)
    leads, time_column = [], None
    for key, value in obj.items():
        if key.startswith("__") or key.lower() in {"fs", "sampling_frequency", "samplingsfrequency"}:
            continue
        arr = np.asarray(value)
        if np.iscomplexobj(arr):
            continue
        if not np.issubdtype(arr.dtype, np.number) or arr.size < 32:
            continue
        arr = np.squeeze(arr)
        if arr.ndim == 1:
            leads.append(_signal(arr, key))
        elif arr.ndim == 2:
            if arr.shape[0] < arr.shape[1] and arr.shape[0] <= MAX_LEADS + 1:
                arr = arr.T
            if arr.shape[1] > MAX_LEADS + 1 or arr.shape[0] > MAX_SAMPLES:
                continue
            for i in range(arr.shape[1]):
                leads.append(_signal(arr[:, i], f"{key} · column {i + 1}"))
        if key.lower() in ("time", "t", "timestamp") and leads:
            time_column = leads[-1]["id"]
    if not leads:
        raise ValueError("MAT file contains no numeric ECG arrays")
    time_values = next((lead["samples"] for lead in leads if lead["id"] == time_column), None)
    time_error = None
    if time_values is not None:
        try:
            inferred = _fs_from_time(time_values)
            if fs is None:
                fs = inferred
        except ValueError as exc:
            time_error = str(exc)
    return {"leads": leads, "samplingFrequency": fs, "units": "unspecified (MAT values)", "timeColumn": time_column, "timeValues": time_values, "timeUnit": "s", "timeError": time_error}


def parse_upload(filename: str, data: bytes, companions: dict[str, bytes] | None = None):
    suffix = Path(filename).suffix.lower()
    if not data:
        raise ValueError("The selected file is empty")
    if len(data) > 25 * 1024 * 1024:
        raise ValueError("Files larger than 25 MB are not supported")
    if suffix in (".csv", ".txt"):
        result = _table(data, suffix)
    elif suffix == ".json":
        result = _json_file(data)
    elif suffix == ".mat":
        result = _mat(data)
    elif suffix == ".edf":
        result = _edf(data)
    elif suffix in (".hea", ".dat"):
        comps = companions or {}
        hea = data if suffix == ".hea" else comps.get(".hea")
        dat = data if suffix == ".dat" else comps.get(".dat")
        if hea is None or dat is None:
            raise ValueError("WFDB import requires both matching .hea and .dat files; select or drop them together")
        result = _wfdb(hea, dat)
    else:
        raise ValueError("Supported ECG formats are CSV, TXT, JSON, MAT, EDF, and WFDB DAT+HEA")
    if result.get("samplingFrequency") is not None:
        try:
            result["samplingFrequency"] = float(result["samplingFrequency"])
        except (TypeError, ValueError) as exc:
            raise ValueError("Sampling frequency in the file is invalid") from exc
        if not math.isfinite(result["samplingFrequency"]) or result["samplingFrequency"] <= 0:
            raise ValueError("Sampling frequency in the file must be positive and finite")
    if len(result["leads"]) > MAX_LEADS:
        raise ValueError(f"The file contains more than {MAX_LEADS} leads")
    for lead in result["leads"]:
        _signal(lead["samples"], lead["name"], lead.get("units", "unspecified"))
    result.update({"name": Path(filename).name, "format": suffix.lstrip("."), "source": "User-imported file", "synthetic": False})
    return result
