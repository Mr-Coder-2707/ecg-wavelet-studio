# ECG Wavelet Studio

Interactive ECG signal compression with the discrete wavelet transform, built on real
MIT-BIH data. Vite + React frontend, Python Flask API, deployable on Vercel.

The page shows the original lead-MLII trace against the reconstructed one, live, while you
change the wavelet, the number of coefficients kept, the decomposition level and the
quantiser. Every number on screen (CR, PRD, SNR, RMSE) is computed by the Python API from
the actual signal, not hard-coded.

![Dashboard](docs/screenshot-dashboard.png)

| Zoomed into two beats | Phone |
|---|---|
| ![Zoom](docs/screenshot-zoom.png) | ![Mobile](docs/screenshot-mobile.png) |

## What it does

- Loads 60 s of lead MLII from MIT-BIH record 100 (360 Hz, 21,600 samples, 74 beats).
- Forward DWT with one of five wavelets (`haar`, `db4`, `sym8`, `coif3`, `bior4.4`),
  1-8 decomposition levels.
- Keeps the largest-magnitude coefficients (0.5-30% of the total), quantises them to 4-12
  bits, and stores their positions.
- Inverse DWT, then compares against the original: compression ratio, PRD, SNR, RMSE,
  maximum absolute error, and the energy kept in each wavelet band.
- The UI draws the original, the reconstruction and the residual; drag on the trace to zoom
  into a single beat, hover for sample values, click a dot on the rate-distortion chart to
  jump to that wavelet and setting, or press "Sweep compression" to animate the trade-off.

## Results (record 100, 60 s, 6 levels, 8-bit quantiser)

| wavelet | kept | CR | PRD % | SNR dB | RMSE |
|---|---|---|---|---|---|
| haar | 5% | 9.54 | 19.01 | 14.42 | 6.67 |
| haar | 10% | 4.78 | 8.65 | 21.26 | 3.04 |
| haar | 20% | 2.39 | 4.88 | 26.24 | 1.71 |
| db4 | 5% | 9.54 | 16.24 | 15.79 | 5.71 |
| db4 | 10% | 4.78 | 6.86 | 23.27 | 2.41 |
| db4 | 20% | 2.39 | 4.22 | 27.48 | 1.48 |
| sym8 | 5% | 9.54 | 16.07 | 15.88 | 5.64 |
| sym8 | 10% | 4.78 | 6.60 | 23.61 | 2.32 |
| sym8 | 20% | 2.39 | 4.13 | 27.68 | 1.45 |
| coif3 | 5% | 9.54 | 16.35 | 15.73 | 5.74 |
| coif3 | 10% | 4.78 | 6.60 | 23.60 | 2.32 |
| coif3 | 20% | 2.39 | 4.16 | 27.62 | 1.46 |
| bior4.4 | 5% | 9.54 | 13.95 | 17.11 | 4.90 |
| bior4.4 | 10% | 4.78 | 6.24 | 24.10 | 2.19 |
| bior4.4 | 20% | 2.39 | 4.10 | 27.74 | 1.44 |

`bior4.4` gives the lowest distortion at every budget, `haar` the highest. That is the
expected ordering: longer, smoother analysis filters concentrate the QRS energy into fewer
coefficients.

## Run it locally

You need Node 18+ and Python 3.10+.

**1. API** (port 5000)

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python api/index.py
```

**2. Frontend** (port 5173, proxies `/api` to 5000)

```bash
npm install
npm run dev
```

Open http://localhost:5173.

**Production preview in one process** (Flask serves the built app and the API):

```bash
npm install && npm run build
python api/index.py          # http://localhost:5000
```

## Deploy on Vercel

The repo is set up for a single Vercel project: static Vite build on the CDN plus the Flask
app as a Python serverless function.

```bash
npm i -g vercel
vercel            # first deploy, from this folder
vercel --prod     # production
```

Or import the folder in the Vercel dashboard. `vercel.json` already contains:

- `buildCommand: npm run build`, `outputDirectory: dist`
- `api/index.py` as a function (1024 MB, 30 s) with `api/data/**` included in the bundle
- rewrites: `/api/*` to the function, everything else to `index.html` (single-page app)

No environment variables are needed. Two things to know: the first request after a cold
start has to import NumPy and PyWavelets, so it takes a second or two; and the Python
runtime is billed by the function, the static page is not.

## API

| endpoint | what it returns |
|---|---|
| `GET /api/health` | record metadata, sample count, supported wavelets |
| `GET /api/signal` | record metadata plus R-peak positions and heart rate |
| `GET /api/compress?wavelet=db4&keep=10&level=6&bits=8&points=1800&start=0&end=60` | metrics, per-band energy, and the original/reconstructed/error series for the requested time window |
| `GET /api/compare?level=6&bits=8` | the rate-distortion grid used by the chart (5 wavelets x 12 budgets) |
| `GET /api/wavelets` | supported wavelets and the maximum level |

Example:

```bash
curl "http://localhost:5000/api/compress?wavelet=sym8&keep=8&level=6&bits=8&points=5"
```

```json
{
  "params": { "wavelet": "sym8", "keepPercent": 8.0, "level": 6, "bits": 8, "sampleCount": 21600, "fs": 360 },
  "metrics": { "cr": 5.969, "prd": 8.483, "snr": 21.429, "rmse": 2.98, "keptCoefficients": 1728, "totalCoefficients": 21601 },
  "perLevel": [ { "name": "Approximation A6", "count": 338, "kept": 330, "energyPct": 99.98 } ],
  "series": { "original": [], "reconstructed": [], "error": [] },
  "window": { "start": 0, "end": 60, "points": 5 }
}
```

## How the numbers are defined

- **CR** = original bits / compressed bits, with the original at the ADC's 11 bits per
  sample and the compressed stream counted as kept values (`bits` each) plus a 15-bit
  position per kept coefficient plus a 64-bit header. Because positions are counted, CR
  falls as the coefficient budget grows; `crValuesOnly` in the response is the same ratio
  without position coding, which is what most papers quote.
- **PRD** = 100 * ||x - x_hat|| / ||x||, over the whole 60 s record.
- **SNR** = 10 * log10(sum(x^2) / sum((x - x_hat)^2)).
- **RMSE** in ADC counts, plus the largest absolute error in the window.
- **Per-band energy** is the share of each wavelet band's energy that survived the cut.

The signal is taken from `100.dat` (format 212, first channel) and only the mean is
removed, so morphology is untouched. `scripts/prepare_signal.py` regenerates
`api/data/ecg_signal.json` from the raw record.

## Project structure

```
api/
  index.py            Flask app and routes (also the Vercel function)
  ecg_core.py         DWT compression, metrics, downsampling
  data/ecg_signal.json  60 s of MLII + R-peak indices (built by scripts/)
src/
  App.jsx             page layout, data fetching, sweep animation
  components/         Waveform, RateDistortion, LevelBars, ErrorTrace, Controls, CodeCard
  data/fallback.json  snapshot of the API responses so the page still renders offline
scripts/
  prepare_signal.py   MIT-BIH 100.dat -> ecg_signal.json
  build_fallback.py   regenerate src/data/fallback.json from the current API code
vercel.json           build + routing + function config
requirements.txt      flask, numpy, PyWavelets
```

## Data and licence

MIT-BIH Arrhythmia Database, record 100, lead MLII, published by PhysioNet
(https://physionet.org/content/mitdb/1.0.0/) under ODC Attribution 1.0. The dashboard code
is free to reuse for coursework.

## Known limits

- One record, one lead, 60 s. Change `SECONDS` in `scripts/prepare_signal.py` to widen it.
- Global coefficient selection (largest magnitude across all bands). Per-band budgets and
  entropy coding (Huffman / arithmetic) would push CR higher; positions are counted raw here.
- The bundled fallback snapshot is only used when the API cannot be reached, and the page
  says "Offline snapshot" when that happens.
