// Envelope of the reconstruction error: the peak |error| inside each column,
// drawn symmetrically around zero. Cleaner to read than a solid band of noise.
export default function ErrorTrace({ series, window: win, buckets = 90 }) {
  const W = 300
  const H = 96
  const vals = series.error
  const n = vals.length
  const step = Math.max(1, Math.floor(n / buckets))
  const env = []
  for (let i = 0; i < n; i += step) {
    let m = 0
    for (let j = i; j < Math.min(n, i + step); j++) m = Math.max(m, Math.abs(vals[j]))
    env.push(m)
  }
  const peak = Math.max(0.5, ...env)
  const dx = W / Math.max(1, env.length - 1)
  const y = (v) => H / 2 - (v / peak) * (H / 2 - 6)
  const top = env.map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * dx).toFixed(2)},${y(v).toFixed(2)}`).join('')
  const bottom = env.map((v, i) => `L${((env.length - 1 - i) * dx).toFixed(2)},${y(env[env.length - 1 - i]).toFixed(2)}`).join('')
  const area = `${top}${bottom}Z`

  return (
    <div className="chart-wrap">
      <svg className="chart-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Reconstruction error envelope over time">
        <defs>
          <linearGradient id="errGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6d28d9" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#6d28d9" stopOpacity="0.06" />
          </linearGradient>
        </defs>
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="#eeeef2" />
        <path d={area} fill="url(#errGrad)" stroke="#6d28d9" strokeWidth="1.1" strokeOpacity="0.85" />
        <text x="0" y={H - 2} fontSize="8.5" fill="#a9a9b2" fontFamily="JetBrains Mono, monospace">
          {win.start.toFixed(1)}s
        </text>
        <text x={W} y={H - 2} fontSize="8.5" fill="#a9a9b2" textAnchor="end" fontFamily="JetBrains Mono, monospace">
          {win.end.toFixed(1)}s
        </text>
        <text x={W} y="10" fontSize="8.5" fill="#a9a9b2" textAnchor="end" fontFamily="JetBrains Mono, monospace">
          ±{peak.toFixed(1)}
        </text>
      </svg>
    </div>
  )
}
