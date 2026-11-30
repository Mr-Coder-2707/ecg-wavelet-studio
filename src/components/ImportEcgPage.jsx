import { useMemo, useState } from 'react'
import { importEcgFiles } from '../api.js'
import Waveform from './Waveform.jsx'

function inferredRate(values, unit) {
  if (!values || values.length < 2) return { fs: null, error: '' }
  let dt = Number(values[1]) - Number(values[0])
  if (!Number.isFinite(dt) || dt <= 0) return { fs: null, error: 'Time values must increase strictly.' }
  const tolerance = Math.max(1e-7, dt * 0.005)
  for (let i = 2; i < values.length; i++) {
    const step = Number(values[i]) - Number(values[i - 1])
    if (!Number.isFinite(step) || Math.abs(step - dt) > tolerance) return { fs: null, error: 'Time intervals are not uniform; processing would require resampling, so it is disabled.' }
  }
  return { fs: (unit === 'ms' ? 1000 : 1) / dt, error: '' }
}

export default function ImportEcgPage({ onSelect }) {
  const [result, setResult] = useState(null)
  const [leadId, setLeadId] = useState('')
  const [timeId, setTimeId] = useState('')
  const [frequency, setFrequency] = useState('')
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)

  async function upload(selected) {
    if (!selected.length) return
    setFiles(selected)
    setError('')
    setResult(null)
    setBusy(true)
    try {
      const parsed = await importEcgFiles(selected)
      setResult(parsed)
      const first = parsed.leads.find((lead) => lead.id !== (parsed.timeColumn ?? '')) ?? parsed.leads[0]
      setLeadId(first?.id ?? '')
      setTimeId(parsed.timeColumn ?? '')
      setFrequency(String(first?.samplingFrequency ?? parsed.samplingFrequency ?? ''))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const selectedLead = result?.leads.find((lead) => lead.id === leadId)
  const selectedTime = result?.leads.find((lead) => lead.id === timeId)
  const timeUnit = selectedTime && /(^|[_\s(])ms([_\s)]|$)|millisecond/i.test(selectedTime.name) ? 'ms' : result?.timeUnit
  const timeRate = useMemo(() => inferredRate(selectedTime?.samples ?? result?.timeValues, timeUnit), [selectedTime, result, timeUnit])
  const effectiveFs = selectedTime ? timeRate.fs : Number(frequency)
  const fsMismatch = selectedTime && Number(frequency) && Math.abs(Number(frequency) - timeRate.fs) / timeRate.fs > 0.005
  const validationError = selectedTime ? (result?.timeError || timeRate.error || (fsMismatch ? 'Sampling frequency does not match the selected time column.' : '')) : ''
  const previewEnd = selectedLead && effectiveFs > 0 ? Math.min(10, selectedLead.samples.length / effectiveFs) : 0
  const previewValues = selectedLead && previewEnd ? selectedLead.samples.slice(0, Math.min(selectedLead.samples.length, Math.round(previewEnd * effectiveFs))) : []
  const previewSeries = { original: previewValues, reconstructed: previewValues, error: previewValues.map(() => 0) }
  const amplitudeLeadOptions = result?.leads.filter((lead) => lead.id !== timeId) ?? []

  function useImportedSignal() {
    if (!selectedLead) return setError('Select an ECG amplitude column.')
    if (!Number.isFinite(effectiveFs) || effectiveFs <= 0) return setError('Enter a valid sampling frequency, or select a uniform time column.')
    if (validationError) return setError(validationError)
    if (selectedTime && selectedTime.samples.length !== selectedLead.samples.length) return setError('Time and ECG columns must contain the same number of samples.')
    onSelect({
      id: `import-${selectedLead.id}`,
      name: `${result.name} · ${selectedLead.name}`,
      samples: selectedLead.samples,
      fs: effectiveFs,
      samplingFrequency: effectiveFs,
      sampleCount: selectedLead.samples.length,
      durationSeconds: selectedLead.samples.length / effectiveFs,
      lead: selectedLead.name,
      units: selectedLead.units || result.units || 'unspecified (file values)',
      source: `Imported ${result.format.toUpperCase()} file: ${result.name}`,
      sourceUrl: null,
      attribution: 'User-provided file',
      synthetic: false,
      sourceBitsPerSample: 16,
    })
  }

  return (
    <main className="page-stack">
      <section className="card span-12">
        <div className="page-heading"><h1>Import ECG</h1><p className="copy">Import CSV, TXT, JSON, MAT, EDF, or a matching WFDB DAT+HEA pair. Samples and their units are kept as provided.</p></div>
        <label className={`drop-zone ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); upload(Array.from(event.dataTransfer.files)) }}>
          <strong>{busy ? 'Reading ECG file…' : 'Drop ECG file(s) here or choose files'}</strong>
          <span>Maximum 25 MB per request. WFDB requires both matching .dat and .hea files.</span>
          <input type="file" accept=".csv,.txt,.json,.mat,.edf,.dat,.hea" multiple disabled={busy} onChange={(event) => upload(Array.from(event.target.files ?? []))} />
        </label>
        {files.length > 0 && <p className="hint">Selected: {files.map((file) => file.name).join(', ')}</p>}
        {error && <div className="api-notice" role="alert">{error}</div>}
        {result && <>
          <div className="float-card">
            <div className="fc-head"><span className="fc-label">Detected format · {result.format.toUpperCase()}</span><span className="hint">{result.name}</span></div>
            {result.leadSamplingFrequencies?.some((fs) => fs !== result.leadSamplingFrequencies[0]) && <p className="copy">Leads have different sampling rates; each lead uses its own recorded rate.</p>}
            <div className="import-options">
              <label>ECG amplitude / lead
                <select value={leadId} onChange={(event) => { setLeadId(event.target.value); const lead = result.leads.find((item) => item.id === event.target.value); setFrequency(String(lead?.samplingFrequency ?? result.samplingFrequency ?? '')) }}>
                  {amplitudeLeadOptions.map((lead) => <option key={lead.id} value={lead.id}>{lead.name} · {lead.units}</option>)}
                </select>
              </label>
              <label>Time column (optional)
                <select value={timeId} onChange={(event) => { const next = event.target.value; setTimeId(next); if (next === leadId) { const replacement = result.leads.find((lead) => lead.id !== next); setLeadId(replacement?.id ?? '') } }}>
                  <option value="">No time column</option>
                  {result.leads.map((lead) => <option key={lead.id} value={lead.id}>{lead.name}</option>)}
                </select>
              </label>
              <label>Sampling frequency (Hz)
                <input type="number" min="0.001" max="20000" step="any" value={selectedTime && timeRate.fs ? timeRate.fs : frequency} disabled={Boolean(selectedTime && timeRate.fs)} onChange={(event) => setFrequency(event.target.value)} placeholder="Required when not in file" />
              </label>
            </div>
            {result.timeError && timeId && <p className="validation-note" role="alert">{result.timeError}</p>}
            {!selectedTime && !Number(frequency) && <p className="validation-note">This file has no detectable time column or sampling rate. Enter the acquisition frequency to continue.</p>}
            <div className="library-meta"><span>{selectedLead?.sampleCount?.toLocaleString() ?? selectedLead?.samples.length.toLocaleString()} samples</span><span>{effectiveFs ? `${Number(effectiveFs).toFixed(3)} Hz` : 'frequency not set'}</span><span>{selectedLead?.durationSeconds ? `${selectedLead.durationSeconds.toFixed(2)} s` : (effectiveFs ? `${(selectedLead?.samples.length / effectiveFs).toFixed(2)} s` : 'duration unavailable')}</span><span>{selectedLead?.units ?? result.units}</span></div>
          </div>
          {selectedLead && effectiveFs > 0 && <div className="float-card"><div className="fc-head"><span className="fc-label">Import preview · {selectedLead.name}</span><span className="hint">first {previewEnd.toFixed(2)} s · unchanged samples</span></div><Waveform series={previewSeries} win={{ start: 0, end: previewEnd }} show={{ original: true, reconstructed: false, error: false }} /></div>}
          <div className="btn-row"><button className="pill-btn black" disabled={!selectedLead || !effectiveFs || Boolean(validationError)} onClick={useImportedSignal}>Use imported signal for processing</button></div>
        </>}
      </section>
    </main>
  )
}
