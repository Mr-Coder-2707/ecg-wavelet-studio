"""Bundle a static snapshot of the API responses so the UI renders even when
the Flask API is unreachable (offline preview / static hosting)."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "api"))

import ecg_core  # noqa: E402

sig = ecg_core.load_signal()
meta = {k: v for k, v in sig.items() if k != "signal"}
payload = {
    "signal": meta,
    "compress": ecg_core.view("db4", 10, 6, 8, 1800),
    "comparison": ecg_core.comparison(6, 8),
    "generatedAt": "2026-11-29",
}
out = ROOT / "src" / "data" / "fallback.json"
out.write_text(json.dumps(payload, separators=(",", ":")))
print("wrote", out, out.stat().st_size, "bytes")
