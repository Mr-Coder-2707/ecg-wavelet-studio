import fallback from './data/fallback.json'

const BASE = import.meta.env.VITE_API_BASE ?? ''

async function get(path, params) {
  const url = new URL(`${BASE}${path}`, window.location.origin)
  Object.entries(params ?? {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v)
  })
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) {
    const error = new Error(`${path} -> ${res.status}`)
    error.status = res.status
    throw error
  }
  return res.json()
}

async function post(path, body, multipart = false) {
  const res = await fetch(`${BASE}${path}`, multipart
    ? { method: 'POST', body }
    : { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const error = new Error(data.error ?? `${path} -> ${res.status}`)
    error.status = res.status
    throw error
  }
  return data
}

export async function fetchSignal() {
  return get('/api/signal')
}

export async function fetchCompress({ wavelet, keep, level, bits, points, start, end }) {
  return get('/api/compress', { wavelet, keep, level, bits, points, start, end })
}

export async function fetchComparison({ level, bits }) {
  return get('/api/compare', { level, bits })
}

export async function fetchSignalLibrary() {
  return get('/api/signals')
}

export async function fetchLibrarySignal(id) {
  return get(`/api/signals/${encodeURIComponent(id)}`)
}

export async function importEcgFiles(files) {
  const body = new FormData()
  for (const file of files) body.append('files', file, file.name)
  return post('/api/import', body, true)
}

export async function processEcg({ samples, fs, metadata, sourceBitsPerSample, ...params }) {
  return post('/api/process', { samples, fs, metadata, sourceBitsPerSample, ...params })
}

export const offline = {
  signal: fallback.signal,
  compress: fallback.compress,
  comparison: fallback.comparison,
}
