export default function CoefficientChart({ values = [] }) {
  const width = 900
  const height = 220
  const pad = { left: 46, right: 14, top: 14, bottom: 30 }
  if (!values.length) return <p className="copy">Wavelet coefficients are loading…</p>
  const low = Math.min(...values)
  const high = Math.max(...values)
  const range = high - low || 1
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const path = values.map((value, i) => {
    const x = pad.left + (i * innerW) / Math.max(1, values.length - 1)
    const y = pad.top + innerH - ((value - low) / range) * innerH
    return `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`
  }).join('')
  return (
    <div className="chart-wrap">
      <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Discrete wavelet transform coefficients">
        <line x1={pad.left} x2={width - pad.right} y1={pad.top + innerH / 2} y2={pad.top + innerH / 2} stroke="#e9e9ee" />
        <path d={path} fill="none" stroke="#6d28d9" strokeWidth="1.25" />
        <text x={pad.left} y={height - 7} fill="#a9a9b2" fontSize="10">Coefficient index (downsampled view)</text>
        <text x={pad.left - 7} y={pad.top + 4} textAnchor="end" fill="#a9a9b2" fontSize="10">{high.toFixed(2)}</text>
        <text x={pad.left - 7} y={pad.top + innerH} textAnchor="end" fill="#a9a9b2" fontSize="10">{low.toFixed(2)}</text>
      </svg>
    </div>
  )
}
