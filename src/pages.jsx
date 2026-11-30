import Controls from './components/Controls.jsx'
import LevelBars from './components/LevelBars.jsx'
import RateDistortion from './components/RateDistortion.jsx'
import Waveform from './components/Waveform.jsx'
import CoefficientChart from './components/CoefficientChart.jsx'
import SignalLibraryPage from './components/SignalLibraryPage.jsx'
import ImportEcgPage from './components/ImportEcgPage.jsx'

const titles = {
  processing: ['Signal Processing', 'Apply DWT compression to the selected library signal or imported ECG.'],
  wavelet: ['Wavelet Analysis', 'Inspect the coefficient energy retained in each DWT band.'],
  compression: ['Signal Compression', 'Configure the coefficient budget and quantiser, then process the signal.'],
  comparison: ['Before & After Comparison', 'Compare the original ECG with the wavelet reconstruction and residual.'],
  about: ['About & Documentation', 'How this studio processes and measures the MIT-BIH ECG record.'],
}

function PageCard({ children, className = '' }) {
  return <section className={`card span-12 ${className}`}>{children}</section>
}

function Metrics({ metrics, units = 'counts' }) {
  if (!metrics) return <p className="copy">Metrics are loading…</p>
  return (
    <div className="page-metrics">
      <div><span>Compression ratio</span><strong>{metrics.cr}×</strong></div>
      <div><span>PRD</span><strong>{metrics.prd}%</strong></div>
      <div><span>SNR</span><strong>{metrics.snr} dB</strong></div>
      <div><span>RMSE</span><strong>{metrics.rmse} {units}</strong></div>
    </div>
  )
}

export default function RoutePages({ page, signal, activeSignal, data, comparison, params, setParams, setWin, win, show, setShow, onPick, onSelectSignal, onResetSignal, disabled }) {
  if (page === 'library') return <SignalLibraryPage onSelect={onSelectSignal} />
  if (page === 'import') return <ImportEcgPage onSelect={onSelectSignal} />

  if (page === 'about') {
    return (
      <main className="page-stack">
        <PageCard><div className="page-heading"><h1>Documentation</h1><p className="copy">{titles.about[1]}</p></div>
          <div className="doc-grid">
            <article className="float-card"><h2>Signal provenance</h2><p className="copy">Library entries identify their dataset, record, lead, sample rate, units, and attribution. Synthetic examples are explicitly labeled and are not patient recordings. Imported samples retain their provided amplitude values and units.</p></article>
            <article className="float-card"><h2>Processing pipeline</h2><p className="copy">Library and imported signals use the same PyWavelets periodized DWT pipeline. The backend keeps the largest-magnitude coefficients, quantises them, reconstructs all samples, and calculates metrics against the source array.</p></article>
            <article className="float-card"><h2>Wavelet families</h2><p className="copy">{(signal?.wavelets ?? ['haar', 'db4', 'sym8', 'coif3', 'bior4.4']).join(', ')}. Decomposition level and quantiser width are configurable on the compression page.</p></article>
            <article className="float-card"><h2>API</h2><p className="copy"><code>GET /api/signal</code> returns the original record. <code>GET /api/signals</code> and <code>GET /api/signals/&lt;id&gt;</code> expose the library. <code>POST /api/import</code> parses uploaded files, while <code>POST /api/process</code> applies DWT to selected samples. Existing <code>/api/compare</code> and <code>/api/compress</code> endpoints remain available.</p></article>
          </div>
        </PageCard>
      </main>
    )
  }

  if (page === 'compression') {
    return (
      <main className="page-stack">
        <PageCard><div className="page-heading"><h1>{titles.compression[0]}</h1><p className="copy">{titles.compression[1]}</p></div>
          <div className="page-columns"><div className="float-card"><Controls params={params} setParams={setParams} disabled={disabled} /></div><div className="float-card"><div className="fc-head"><span className="fc-label">Results from the Flask processor</span><span className="hint">{params.wavelet} · {params.keep}% · {params.level} levels · {params.bits} bits</span></div><Metrics metrics={data?.metrics} units={signal?.units} />{data && <p className="sub-line">{data.metrics.keptCoefficients.toLocaleString()} / {data.metrics.totalCoefficients.toLocaleString()} coefficients kept</p>}</div></div>
        </PageCard>
      </main>
    )
  }

  if (page === 'wavelet') {
    return (
      <main className="page-stack">
        <PageCard><div className="page-heading"><h1>{titles.wavelet[0]}</h1><p className="copy">{titles.wavelet[1]}</p></div>
          <div className="page-columns"><div className="float-card"><div className="fc-head"><span className="fc-label">DWT settings</span><span className="hint">{activeSignal?.name ?? 'MIT-BIH record 100'}</span></div><Controls params={params} setParams={setParams} disabled={disabled} /></div><div className="float-card"><div className="fc-head"><span className="fc-label">Energy retained per wavelet band</span><span className="hint">{params.wavelet} · level {params.level}</span></div><LevelBars perLevel={data?.perLevel ?? []} /></div></div>
          <div className="float-card"><div className="fc-head"><span className="fc-label">DWT coefficient values</span><span className="hint">{data?.coefficients?.length.toLocaleString() ?? '—'} plotted values</span></div><CoefficientChart values={data?.coefficients} /></div>
          <div className="float-card"><div className="fc-head"><span className="fc-label">Decomposition details</span><span className="hint">coefficients from the current API response</span></div><div className="table-scroll"><table className="data-table"><thead><tr><th>Band</th><th>Coefficients</th><th>Kept</th><th>Energy retained</th></tr></thead><tbody>{data?.perLevel?.map((band) => <tr key={band.name}><td>{band.name}</td><td>{band.count.toLocaleString()}</td><td>{band.kept.toLocaleString()}</td><td>{band.energyPct.toFixed(2)}%</td></tr>)}</tbody></table>{!data && <p className="copy">Wavelet bands are loading…</p>}</div></div>
        </PageCard>
      </main>
    )
  }

  if (page === 'comparison') {
    return (
      <main className="page-stack">
        <PageCard><div className="page-heading"><h1>{titles.comparison[0]}</h1><p className="copy">{titles.comparison[1]}</p></div>
          <div className="float-card"><div className="fc-head"><span className="fc-label">Signal · {data ? `${data.window.start.toFixed(1)}–${data.window.end.toFixed(1)} s` : 'loading'}</span><span className="hint">drag to zoom · double click to reset</span></div>{data && <Waveform series={data.series} win={data.window} rPeaks={signal?.rPeaks ?? []} fs={signal?.fs ?? 360} show={show} onZoom={setWin} onResetZoom={() => setWin({ start: 0, end: 12 })} />}</div>
          <div className="toolbar page-toggles">{[['original', 'Original'], ['reconstructed', 'Reconstructed'], ['error', 'Residual']].map(([key, label]) => <button key={key} className="toggle" data-on={show[key]} onClick={() => setShow((current) => ({ ...current, [key]: !current[key] }))}>{label}</button>)}</div>
          <div className="float-card"><Metrics metrics={data?.metrics} units={signal?.units} /><div className="page-metrics"><div><span>MSE</span><strong>{data?.metrics?.mse ?? '—'} {signal?.units ?? 'counts'}²</strong></div><div><span>Peak absolute error</span><strong>{data?.metrics?.maxAbsError ?? '—'} {signal?.units ?? 'counts'}</strong></div></div></div>
        </PageCard>
      </main>
    )
  }

  if (page === 'processing') {
    const duration = signal?.durationSeconds ?? (signal?.sampleCount && signal?.fs ? signal.sampleCount / signal.fs : 60)
    const span = Math.max(0.5, win.end - win.start)
    return (
      <main className="page-stack">
        <PageCard><div className="page-heading"><h1>{titles.processing[0]}</h1><p className="copy">{titles.processing[1]}</p></div>
          <div className="float-card"><div className="fc-head"><span className="fc-label">Active input</span><span className="source-badge">{activeSignal?.synthetic ? 'Synthetic educational signal' : activeSignal ? 'Selected/imported ECG' : 'MIT-BIH real record'}</span></div><p className="copy">{activeSignal?.name ?? signal?.record ?? 'MIT-BIH record 100'} · {signal?.lead ?? 'MLII'} · {signal?.fs ?? 360} Hz · {signal?.units ?? 'ADC counts'}</p><div className="btn-row">{activeSignal && <button className="pill-btn ghost" onClick={onResetSignal}>Use default MIT-BIH record</button>}</div></div>
          <div className="page-columns"><div className="float-card"><div className="fc-head"><span className="fc-label">Original signal</span><span className="hint">amplitude ({signal?.units ?? 'ADC counts'}) · time (s)</span></div>{data && <Waveform series={data.series} win={data.window} rPeaks={activeSignal?.rPeaks ?? signal?.rPeaks ?? []} fs={signal?.fs ?? 360} show={{ original: true, reconstructed: false, error: false }} onZoom={setWin} onResetZoom={() => setWin({ start: 0, end: Math.min(12, duration) })} />}</div><div className="float-card"><div className="fc-head"><span className="fc-label">DWT reconstruction</span><span className="hint">{params.wavelet} · level {params.level}</span></div>{data && <Waveform series={data.series} win={data.window} fs={signal?.fs ?? 360} show={{ original: false, reconstructed: true, error: false }} onZoom={setWin} onResetZoom={() => setWin({ start: 0, end: Math.min(12, duration) })} />}</div></div>
          <div className="toolbar"><button className="toggle" onClick={() => setWin({ start: 0, end: Math.min(12, duration) })}>Reset range</button><button className="toggle" onClick={() => setWin({ start: Math.max(0, win.start - span * 0.8), end: Math.max(span * 0.8, win.end - span * 0.8) })}>Pan left</button><button className="toggle" onClick={() => setWin({ start: Math.min(Math.max(0, duration - span), win.start + span * 0.8), end: Math.min(duration, win.end + span * 0.8) })}>Pan right</button><span className="hint">Drag across either chart to select a time range; double-click resets zoom.</span></div>
          <div className="page-columns"><div className="float-card"><div className="fc-head"><span className="fc-label">Wavelet and compression parameters</span><span className="hint">live DWT</span></div><Controls params={params} setParams={setParams} disabled={disabled} /></div><div className="float-card"><div className="fc-head"><span className="fc-label">Processing metrics</span><span className="hint">computed from all samples</span></div><Metrics metrics={data?.metrics} units={signal?.units} /></div></div>
        </PageCard>
      </main>
    )
  }

  return (
    <main className="page-stack">
      <PageCard><div className="page-heading"><h1>Dashboard</h1><p className="copy">Choose a recorded or synthetic ECG, import your own data, then explore its wavelet reconstruction.</p></div>
        <div className="page-columns"><div className="float-card"><div className="fc-head"><span className="fc-label">Current ECG reconstruction</span><span className="hint">{params.wavelet}</span></div>{data && <Waveform series={data.series} win={data.window} rPeaks={signal?.rPeaks ?? []} fs={signal?.fs ?? 360} />}</div><div className="float-card"><Metrics metrics={data?.metrics} /><p className="copy">{signal?.record ?? 'MIT-BIH record 100'} · {signal?.sampleCount?.toLocaleString() ?? '21,600'} samples</p></div></div>
        {!activeSignal && <div className="float-card"><div className="fc-head"><span className="fc-label">Rate-distortion comparison</span><span className="hint">select a point to process that setting</span></div><RateDistortion comparison={comparison} current={data?.metrics} onPick={onPick} /></div>}
      </PageCard>
    </main>
  )
}

