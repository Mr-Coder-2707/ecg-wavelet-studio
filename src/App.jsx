import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { fetchComparison, fetchCompress, fetchSignal, offline, processEcg } from './api.js'
import AnimatedNumber from './components/AnimatedNumber.jsx'
import Waveform from './components/Waveform.jsx'
import RateDistortion from './components/RateDistortion.jsx'
import LevelBars from './components/LevelBars.jsx'
import ErrorTrace from './components/ErrorTrace.jsx'
import Controls from './components/Controls.jsx'
import CodeCard from './components/CodeCard.jsx'
import RoutePages from './pages.jsx'

const FULL_WINDOW = { start: 0, end: 60 }
const DEFAULT_WINDOW = { start: 0, end: 12 }
const PAGES = [
  ['dashboard', 'Dashboard'], ['library', 'ECG Signal Library'], ['import', 'Import ECG'],
  ['processing', 'Signal Processing'], ['wavelet', 'Wavelet Analysis'],
  ['compression', 'Compression'], ['comparison', 'Comparison & Metrics'], ['about', 'Documentation'],
]

function routeFromHash() {
  const route = window.location.hash.replace(/^#\/?/, '')
  return PAGES.some(([key]) => key === route) ? route : 'dashboard'
}

// Cut a slice out of the returned series so a card can show a shorter window
// (the hero strip shows the first 12 s at readable detail).
function sliceWindow(series, win, start, end) {
  const n = series.original.length
  const span = Math.max(0.001, win.end - win.start)
  const f0 = Math.max(0, (start - win.start) / span)
  const f1 = Math.min(1, (end - win.start) / span)
  const i0 = Math.max(0, Math.floor(f0 * (n - 1)))
  const i1 = Math.max(i0 + 1, Math.floor(f1 * (n - 1)))
  const cut = (arr) => arr.slice(i0, i1 + 1)
  return { original: cut(series.original), reconstructed: cut(series.reconstructed), error: cut(series.error) }
}

function Card({ className = '', delay = 0, children, ...rest }) {
  return (
    <motion.section
      className={`card ${className}`}
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay, ease: [0.22, 0.75, 0.2, 1] }}
      {...rest}
    >
      {children}
    </motion.section>
  )
}

function download(name, text, type = 'application/json') {
  const blob = new Blob([text], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

function LoadingScreen() {
  return (
    <div className="startup-screen" role="status" aria-live="polite" aria-label="Loading ECG Wavelet Studio">
      <div className="startup-content">
        <div className="brand-mark startup-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d="M2 12h4l2.5-7 4 14 2.5-7H22" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </div>
        <p className="startup-kicker">ECG SIGNAL LABORATORY</p>
        <h1>ECG Wavelet Studio</h1>
        <p className="startup-message">Preparing your signal workspace…</p>
        <div className="startup-progress" aria-hidden="true"><span /></div>
      </div>
    </div>
  )
}

export default function App() {
  const [params, setParams] = useState({ wavelet: 'db4', keep: 10, level: 6, bits: 8 })
  const [win, setWin] = useState(DEFAULT_WINDOW)
  const [data, setData] = useState(null)
  const [comparison, setComparison] = useState(null)
  const [signal, setSignal] = useState(null)
  const [activeSignal, setActiveSignal] = useState(null)
  const [apiOk, setApiOk] = useState(true)
  const [apiError, setApiError] = useState('')
  const [page, setPage] = useState(routeFromHash)
  const [loading, setLoading] = useState(true)
  const [booting, setBooting] = useState(true)
  const [installPrompt, setInstallPrompt] = useState(null)
  const [installHelp, setInstallHelp] = useState(false)
  const [installed, setInstalled] = useState(() => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true)
  const [show, setShow] = useState({ original: true, reconstructed: true, error: false })
  const [sweeping, setSweeping] = useState(false)
  const sweepRef = useRef(null)

  useEffect(() => {
    const updatePage = () => setPage(routeFromHash())
    window.addEventListener('hashchange', updatePage)
    return () => window.removeEventListener('hashchange', updatePage)
  }, [])

  useEffect(() => {
    const onInstallAvailable = (event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    const onInstalled = () => {
      setInstalled(true)
      setInstallPrompt(null)
      setInstallHelp(false)
    }
    window.addEventListener('beforeinstallprompt', onInstallAvailable)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onInstallAvailable)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const installApp = async () => {
    if (!installPrompt) {
      setInstallHelp((visible) => !visible)
      return
    }
    await installPrompt.prompt()
    const choice = await installPrompt.userChoice
    if (choice.outcome === 'accepted') setInstalled(true)
    setInstallPrompt(null)
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const [sig, cmp] = await Promise.all([
          fetchSignal(),
          fetchComparison({ level: params.level, bits: params.bits }),
        ])
        if (cancelled) return
        setSignal(sig)
        setComparison(cmp)
      } catch {
        if (cancelled) return
        setApiOk(false)
        setApiError('The Flask API is unavailable. Start it with `python api/index.py` from the project folder.')
        setSignal(offline.signal)
        setComparison(offline.comparison)
      } finally {
        if (!cancelled) setBooting(false)
      }
    })()
    return () => { cancelled = true }
  }, [params.level, params.bits])

  useEffect(() => {
    let cancelled = false
    const seconds = Math.max(0.5, win.end - win.start)
    const points = Math.round(Math.min(4000, Math.max(700, seconds * 30)))
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const request = {
          wavelet: params.wavelet,
          keep: params.keep,
          level: params.level,
          bits: params.bits,
          points,
          start: win.start,
          end: win.end,
        }
        const res = activeSignal
          ? await processEcg({
            ...request,
            samples: activeSignal.samples,
            fs: activeSignal.fs ?? activeSignal.samplingFrequency,
            metadata: {
              id: activeSignal.id,
              name: activeSignal.name,
              lead: activeSignal.lead,
              units: activeSignal.units,
              source: activeSignal.source,
              sourceUrl: activeSignal.sourceUrl,
              synthetic: Boolean(activeSignal.synthetic),
            },
            sourceBitsPerSample: activeSignal.sourceBitsPerSample ?? 16,
          })
          : await fetchCompress(request)
        if (cancelled) return
        setData(res)
        setApiOk(true)
        setApiError('')
      } catch (err) {
        if (cancelled) return
        const connected = Number.isInteger(err.status)
        setApiOk(connected)
        setApiError(connected ? `Processing failed: ${err.message}` : 'The Flask API request failed. Start it with `python api/index.py` from the project folder.')
        setData((prev) => {
          if (prev) return prev
          if (activeSignal) return null
          // the bundled snapshot covers the full record, so line the window up with it
          setWin({ start: offline.compress.window.start, end: offline.compress.window.end })
          return offline.compress
        })
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 90)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [params, win, activeSignal])

  useEffect(() => {
    if (!sweeping) return
    let direction = 1
    sweepRef.current = setInterval(() => {
      setParams((p) => {
        let next = p.keep + 0.5 * direction
        if (next >= 26) { next = 26; direction = -1 }
        if (next <= 1) { next = 1; direction = 1 }
        return { ...p, keep: Number(next.toFixed(1)) }
      })
    }, 110)
    return () => clearInterval(sweepRef.current)
  }, [sweeping])

  const onPick = useCallback(({ wavelet, keep }) => {
    setSweeping(false)
    setParams((p) => ({ ...p, wavelet, keep }))
  }, [])

  const metrics = data?.metrics
  const meta = activeSignal ?? signal ?? offline.signal
  const summary = useMemo(() => {
    if (!metrics) return null
    return {
      kept: metrics.keptCoefficients,
      total: metrics.totalCoefficients,
      compressedKb: (metrics.compressedBits / 8 / 1024).toFixed(1),
      originalKb: (metrics.originalBits / 8 / 1024).toFixed(1),
      savedPct: Math.round((1 - metrics.compressedBits / metrics.originalBits) * 100),
    }
  }, [metrics])

  const exportJson = () => {
    if (!data) return
    download(`ecg-compression-${params.wavelet}-${params.keep}pct.json`, JSON.stringify(data, null, 2))
  }
  const exportCsv = () => {
    if (!data) return
    const { series, window: w } = data
    const rows = ['time_s,original,reconstructed,error']
    const n = series.original.length
    for (let i = 0; i < n; i++) {
      const t = (w.start + ((w.end - w.start) * i) / Math.max(1, n - 1)).toFixed(3)
      rows.push([t, series.original[i], series.reconstructed[i], series.error[i]].join(','))
    }
    download(`ecg-compression-${params.wavelet}-${params.keep}pct.csv`, rows.join('\n'), 'text/csv')
  }

  const selectSignal = (selected) => {
    const fs = Number(selected.fs ?? selected.samplingFrequency)
    const signalToUse = { ...selected, fs, samplingFrequency: fs }
    const duration = Number(selected.durationSeconds ?? selected.samples.length / fs)
    setActiveSignal(signalToUse)
    setData(null)
    setApiError('')
    setWin({ start: 0, end: Math.min(12, duration) })
    window.location.hash = '#/processing'
  }

  const resetSignal = () => {
    setActiveSignal(null)
    setData(null)
    setWin(DEFAULT_WINDOW)
    window.location.hash = '#/dashboard'
  }

  return (
    <>
    {booting && <LoadingScreen />}
    <div className="shell" aria-hidden={booting || undefined} inert={booting || undefined}>
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none">
              <path d="M2 12h4l2.5-7 4 14 2.5-7H22" stroke="#c9f24d" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div>
            <div className="brand-title">ECG Wavelet Studio</div>
            <div className="brand-sub">{meta.name ?? meta.record ?? 'MIT-BIH record 100'} · {meta.lead ?? 'MLII'}</div>
          </div>
        </div>
        <div className="topbar-right">
          <span className="pill">
            <span className={`dot ${apiOk ? '' : 'warn'}`} />
            {apiOk ? 'Flask API connected' : 'Offline snapshot'}
          </span>
          <span className="pill">{meta.fs ?? 360} Hz · {meta.units ?? 'ADC counts'}</span>
          <span className="pill"><strong>{params.keep}%</strong>&nbsp;kept</span>
          <button className="install-button" type="button" onClick={installApp} disabled={installed} aria-label={installed ? 'App installed' : 'Install ECG Wavelet Studio'}>{installed ? 'Installed' : 'Install app'}</button>
        </div>
      </header>
      {installHelp && <div className="install-help" role="status"><span>Install this lab from your browser menu: choose <strong>Install app</strong> on desktop/Android, or <strong>Add to Home Screen</strong> from the Share menu on iPhone and iPad.</span><button type="button" onClick={() => setInstallHelp(false)} aria-label="Close installation instructions">×</button></div>}

      <nav className="page-nav" aria-label="Main navigation">
        {PAGES.map(([key, label]) => <a key={key} href={`#/${key}`} aria-current={page === key ? 'page' : undefined}>{label}</a>)}
      </nav>
      {apiError && <div className="api-notice" role="status">{apiError} Offline data may be shown until the API reconnects.</div>}

      {page === 'dashboard' ? <main className="bento">
        {/* hero */}
        <Card className="span-7 hero" delay={0.02}>
          <div className="float-card strip-card">
            <div className="fc-head">
              <span className="fc-label">Live trace · {meta.lead ?? 'MLII'}</span>
              <span className="badge-good">{meta.heartRate ? `${meta.heartRate} bpm` : activeSignal ? 'rate not provided' : '74 bpm'}</span>
            </div>
            {data && (
              <Waveform
                series={sliceWindow(data.series, data.window, 0, 12)}
                win={{ start: 0, end: 12 }}
                rPeaks={meta.rPeaks ?? []}
                fs={meta.fs ?? 360}
                show={{ original: true, reconstructed: false, error: false }}
                compact
                animKey={`strip-${params.wavelet}-${params.level}`}
              />
            )}
            <div className="fc-foot"><span>0 s</span><span>12 s</span></div>
          </div>
          <div className="card-copy">
            <h1>{activeSignal ? `${meta.name} · wavelet processing` : 'An ECG, squeezed to a fraction of its size.'}</h1>
            <p className="copy">
              {activeSignal ? `${activeSignal.synthetic ? 'Synthetic educational signal' : activeSignal.source ?? 'Selected ECG signal'}; ${meta.sampleCount?.toLocaleString() ?? activeSignal.samples?.length?.toLocaleString() ?? '—'} samples at ${meta.fs ?? 360} Hz. Wavelet decomposition and reconstruction are applied by the Flask processor.` : 'Wavelet decomposition, coefficient pruning and quantisation on real data from MIT-BIH record 100. Move the controls and watch size fight fidelity, sample by sample.'}
            </p>
            <div className="hero-stats">
              <div className="hero-stat"><div className="k">{meta.sampleCount?.toLocaleString() ?? '21,600'}</div><div className="v">samples</div></div>
              <div className="hero-stat"><div className="k">{meta.fs ?? 360} Hz</div><div className="v">sampling</div></div>
              <div className="hero-stat"><div className="k">{meta.rPeaks?.length ?? (activeSignal ? '—' : 74)}</div><div className="v">{meta.rPeaks ? 'beats' : activeSignal ? 'beats not detected' : 'beats'}</div></div>
              <div className="hero-stat"><div className="k">{params.level}</div><div className="v">DWT levels</div></div>
            </div>
          </div>
        </Card>

        {/* metrics */}
        <Card className="span-5" delay={0.08}>
          <div className="float-card">
            <div className="fc-head">
              <span className="fc-label">Compression ratio</span>
              <span className="badge-good">{summary ? `${summary.savedPct}% smaller` : '—'}</span>
            </div>
            <div className="big-number">
              <AnimatedNumber value={metrics?.cr ?? 0} decimals={2} />
              <span className="unit">×</span>
            </div>
            <div className="sub-line">
              {summary ? `${summary.compressedKb} KB stored vs ${summary.originalKb} KB raw` : 'computing'}
            </div>
          </div>
          <div className="float-card metric-list">
            <div className="metric-row">
              <span className="k">PRD</span>
              <span className="v"><AnimatedNumber value={metrics?.prd ?? 0} decimals={2} /><small>%</small></span>
            </div>
            <div className="metric-row">
              <span className="k">SNR</span>
              <span className="v"><AnimatedNumber value={metrics?.snr ?? 0} decimals={2} /><small>dB</small></span>
            </div>
            <div className="metric-row">
              <span className="k">RMSE</span>
              <span className="v"><AnimatedNumber value={metrics?.rmse ?? 0} decimals={2} /><small>{meta.units ?? 'counts'}</small></span>
            </div>
            <div className="metric-row">
              <span className="k">Max error</span>
              <span className="v">{metrics?.maxAbsError?.toFixed(1) ?? '—'}<small>{meta.units ?? 'counts'}</small></span>
            </div>
          </div>
        </Card>

        {/* lime sweep */}
        <Card className="span-4 lime-card" delay={0.14}>
          <div className="float-card">
            <div className="fc-head">
              <span className="fc-label">Coefficients kept</span>
              <span className="hint">{params.wavelet}</span>
            </div>
            <div className="big-number sm">{params.keep}<span className="unit">%</span></div>
            <div className="sub-line">
              {summary ? `${summary.kept.toLocaleString()} of ${summary.total.toLocaleString()} survive` : '—'}
            </div>
            <div style={{ marginTop: 14 }}>
              <button className="pill-btn black" onClick={() => setSweeping((s) => !s)} style={{ width: '100%' }}>
                {sweeping ? '◼ Stop sweep' : '▶ Sweep compression'}
              </button>
            </div>
          </div>
          <div className="card-copy">
            <h3>Sweep it, don&apos;t trust it</h3>
            <p className="copy">Drag the coefficient budget down until the QRS complex starts to smear.</p>
          </div>
        </Card>

        {/* code */}
        <Card className="span-4 dark-card" delay={0.2}>
          <CodeCard />
          <div className="card-copy">
            <h3>Same maths, both ends</h3>
            <p className="copy">The Flask API runs this on every request; the page just draws what comes back.</p>
          </div>
        </Card>

        {/* rate distortion */}
        <Card className="span-4" delay={0.26}>
          <div className="float-card" style={{ padding: '14px 16px' }}>
            <div className="fc-head">
              <span className="fc-label">Rate vs distortion</span>
              <span className="hint">click a dot</span>
            </div>
            {!activeSignal && <RateDistortion comparison={comparison} current={metrics} onPick={onPick} />}
            {activeSignal && <p className="copy">Rate-distortion sweep is computed for the default MIT-BIH record. Open Wavelet Analysis for this signal&apos;s live DWT coefficients and band energy.</p>}
          </div>
          <div className="card-copy">
            <h3>Every wavelet, every setting</h3>
            <p className="copy">Each line is one wavelet swept from 2% to 50% of coefficients.</p>
          </div>
        </Card>

        {/* main chart */}
        <Card className="span-8" delay={0.32} style={{ position: 'relative' }}>
          <div className="float-card">
            <div className="fc-head">
              <span className="fc-label">
                Reconstruction · {data ? `${data.window.start.toFixed(1)}–${data.window.end.toFixed(1)} s` : '60 s'}
              </span>
              <div className="toolbar">
                {[
                  ['original', '#0c0c10', 'Original'],
                  ['reconstructed', '#6d28d9', 'Rebuilt'],
                  ['error', '#9c9ca4', 'Error'],
                ].map(([key, color, label]) => (
                  <button key={key} className="toggle" data-on={show[key]} onClick={() => setShow((s) => ({ ...s, [key]: !s[key] }))}>
                    <i className="swatch" style={{ background: color }} />
                    {label}
                  </button>
                ))}
                <button className="toggle" data-on={win.end - win.start <= 13} onClick={() => setWin(DEFAULT_WINDOW)}>12 s</button>
                <button className="toggle" data-on={win.end - win.start > 13} onClick={() => setWin(FULL_WINDOW)}>60 s</button>
              </div>
            </div>
            {data && (
              <Waveform
                series={data.series}
                win={data.window}
                rPeaks={meta.rPeaks ?? []}
                fs={meta.fs ?? 360}
                show={show}
                onZoom={setWin}
                onResetZoom={() => setWin(DEFAULT_WINDOW)}
                animKey={`${params.wavelet}-${params.level}-${params.bits}`}
              />
            )}
          </div>
          <div className="card-copy">
            <h3>Original against rebuilt</h3>
            <p className="copy">Drag across the trace to zoom into a single beat, double-click to come back.</p>
          </div>
          {loading && <div className="loading-veil">recomputing</div>}
        </Card>

        {/* controls */}
        <Card className="span-4" delay={0.38}>
          <div className="float-card">
            <div className="fc-head">
              <span className="fc-label">Parameters</span>
              <span className="hint">live</span>
            </div>
            <Controls
              params={params}
              setParams={setParams}
              disabled={loading || !apiOk}
            />
          </div>
          <div className="card-copy">
            <h3>Pick the trade-off</h3>
            <p className="copy">
              {summary
                ? `${params.bits}-bit values plus ${metrics?.indexBitsPerCoefficient}-bit positions, ${params.level} levels of ${params.wavelet}.`
                : 'computing…'}
            </p>
          </div>
        </Card>

        {/* level bars */}
        <Card className="span-4" delay={0.44}>
          <div className="float-card">
            <div className="fc-head">
              <span className="fc-label">Energy kept per band</span>
              <span className="hint">%</span>
            </div>
            <LevelBars perLevel={data?.perLevel ?? []} />
          </div>
          <div className="card-copy">
            <h3>Where the signal lives</h3>
            <p className="copy">Coarse bands keep almost all their energy; the fine detail band is what gets dropped.</p>
          </div>
        </Card>

        {/* residual */}
        <Card className="span-4" delay={0.5}>
          <div className="float-card">
            <div className="fc-head">
              <span className="fc-label">Residual</span>
              <span className="hint">counts</span>
            </div>
            {data && <ErrorTrace series={data.series} window={data.window} />}
            <div className="metric-list" style={{ padding: '4px 0 0' }}>
              <div className="metric-row"><span className="k">RMSE</span><span className="v">{metrics?.rmse ?? '—'}</span></div>
              <div className="metric-row"><span className="k">Peak error</span><span className="v">{metrics?.maxAbsError ?? '—'}</span></div>
            </div>
          </div>
          <div className="card-copy">
            <h3>What was thrown away</h3>
            <p className="copy">Error spikes line up with the sharpest parts of each beat, not the flat segments.</p>
          </div>
        </Card>

        {/* export */}
        <Card className="span-4" delay={0.56}>
          <div className="float-card">
            <div className="fc-head">
              <span className="fc-label">This run</span>
              <span className="hint">{params.wavelet}</span>
            </div>
            <dl className="kv">
              <dt>Kept</dt><dd>{params.keep}%</dd>
              <dt>Level</dt><dd>{params.level}</dd>
              <dt>Quantiser</dt><dd>{params.bits}-bit</dd>
              <dt>Window</dt><dd>{data ? `${data.window.start.toFixed(0)}–${data.window.end.toFixed(0)} s` : '60 s'}</dd>
            </dl>
            <div className="btn-row" style={{ marginTop: 14 }}>
              <button className="pill-btn ghost" onClick={exportJson}>JSON</button>
              <button className="pill-btn ghost" onClick={exportCsv}>CSV</button>
            </div>
          </div>
          <div className="card-copy">
            <h3>Take the numbers</h3>
            <p className="copy">Every metric and both series, ready for the report.</p>
          </div>
        </Card>
      </main> : <RoutePages
        page={page}
        signal={meta}
        activeSignal={activeSignal}
        data={data}
        comparison={comparison}
        params={params}
        setParams={setParams}
        setWin={setWin}
        win={win}
        show={show}
        setShow={setShow}
        onPick={onPick}
        onSelectSignal={selectSignal}
        onResetSignal={resetSignal}
        disabled={loading || !apiOk}
      />}

      <div className="footer-note">
        Vite + React frontend · Python Flask API with PyWavelets · deployable on Vercel · data from PhysioNet MIT-BIH
      </div>
    </div>
    </>
  )
}
