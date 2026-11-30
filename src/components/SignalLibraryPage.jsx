import { useEffect, useState } from 'react'
import { fetchLibrarySignal, fetchSignalLibrary } from '../api.js'
import Waveform from './Waveform.jsx'

export default function SignalLibraryPage({ onSelect }) {
  const [items, setItems] = useState([])
  const [preview, setPreview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    fetchSignalLibrary().then((result) => {
      if (!cancelled) setItems(result.signals)
    }).catch((err) => {
      if (!cancelled) setError(err.message)
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  async function loadPreview(id) {
    setBusy(id)
    setError('')
    try {
      setPreview(await fetchLibrarySignal(id))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const duration = preview?.durationSeconds ?? 0
  const end = Math.min(12, duration)
  const shown = preview ? preview.samples.slice(0, Math.max(2, Math.round(end * preview.fs))) : []
  const series = { original: shown, reconstructed: shown, error: shown.map(() => 0) }

  return (
    <main className="page-stack">
      <section className="card span-12">
        <div className="page-heading"><h1>ECG Signal Library</h1><p className="copy">Preview each rhythm and inspect its provenance before selecting it for processing.</p></div>
        {error && <div className="api-notice" role="alert">{error}</div>}
        {loading ? <p className="copy">Loading signal catalog…</p> : (
          <div className="library-grid">
            {items.map((item) => (
              <article className="float-card library-item" key={item.id}>
                <div className="fc-head"><strong>{item.name}</strong><span className={`source-badge ${item.synthetic ? 'synthetic' : 'real'}`}>{item.synthetic ? 'Synthetic' : 'Real dataset'}</span></div>
                <p className="copy">{item.description}</p>
                <div className="library-meta"><span>{item.fs} Hz</span><span>{item.durationSeconds} s</span><span>{item.lead}</span></div>
                <p className="source-text">{item.source}</p>
                <div className="btn-row">
                  <button className="pill-btn ghost" onClick={() => loadPreview(item.id)} disabled={busy === item.id}>{busy === item.id ? 'Loading…' : 'Preview'}</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      {preview && <section className="card span-12">
        <div className="page-heading"><h2>{preview.name}</h2><p className="copy">{preview.synthetic ? 'Synthetic educational example; not a patient recording.' : 'Recorded physiological signal excerpt.'}</p></div>
        <div className="float-card"><div className="fc-head"><span className="fc-label">Preview · amplitude ({preview.units})</span><span className="hint">0–{end.toFixed(1)} s · {preview.fs} Hz</span></div><Waveform series={series} win={{ start: 0, end }} show={{ original: true, reconstructed: false, error: false }} /></div>
        <div className="library-meta"><span>{preview.sampleCount.toLocaleString()} samples</span><span>{preview.units}</span><span>{preview.attribution}</span></div>
        {preview.sourceUrl && <a href={preview.sourceUrl} target="_blank" rel="noreferrer">Dataset record and source</a>}
        <div className="btn-row"><button className="pill-btn black" onClick={() => onSelect(preview)}>Use this signal</button></div>
      </section>}
    </main>
  )
}
