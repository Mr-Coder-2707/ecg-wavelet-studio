import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { WAVELET_COLORS } from './waveletColors.js'

const W = 520
const H = 300
const PAD = { l: 44, r: 16, t: 14, b: 26 }
const EMPTY_POINTS = []

export default function RateDistortion({ comparison, current, onPick }) {
  const [hover, setHover] = useState(null)

  const points = comparison?.points ?? EMPTY_POINTS
  const { xMin, xMax, yMin, yMax } = useMemo(() => {
    if (!points.length) return { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }
    const crs = points.map((p) => p.cr)
    const prds = points.map((p) => p.prd)
    return {
      xMin: Math.min(...crs) * 0.92,
      xMax: Math.max(...crs) * 1.04,
      yMin: 0,
      yMax: Math.max(...prds) * 1.08,
    }
  }, [points])

  const iw = W - PAD.l - PAD.r
  const ih = H - PAD.t - PAD.b
  const x = (v) => PAD.l + ((v - xMin) / Math.max(0.001, xMax - xMin)) * iw
  const y = (v) => PAD.t + ih - ((v - yMin) / Math.max(0.001, yMax - yMin)) * ih

  const byWavelet = useMemo(() => {
    const groups = {}
    points.forEach((p) => {
      groups[p.wavelet] = groups[p.wavelet] ?? []
      groups[p.wavelet].push(p)
    })
    Object.values(groups).forEach((g) => g.sort((a, b) => a.cr - b.cr))
    return groups
  }, [points])

  return (
    <div className="chart-wrap">
      <svg className="chart-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Rate-distortion: compression ratio against PRD">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={PAD.l} x2={PAD.l + iw} y1={PAD.t + ih * f} y2={PAD.t + ih * f} stroke="#eeeef2" />
            <text x={PAD.l - 8} y={PAD.t + ih * f + 3.5} fontSize="10" textAnchor="end" fill="#a9a9b2"
              fontFamily="JetBrains Mono, monospace">
              {(yMax - (yMax - yMin) * f).toFixed(1)}
            </text>
          </g>
        ))}
        {[0, 0.5, 1].map((f) => (
          <text key={f} x={PAD.l + iw * f} y={H - 12} fontSize="10" fill="#a9a9b2"
            textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'} fontFamily="JetBrains Mono, monospace">
            {(xMin + (xMax - xMin) * f).toFixed(1)}
          </text>
        ))}


        {Object.entries(byWavelet).map(([w, list]) => (
          <g key={w}>
            <polyline
              points={list.map((p) => `${x(p.cr)},${y(p.prd)}`).join(' ')}
              fill="none"
              stroke={WAVELET_COLORS[w] ?? '#fff'}
              strokeOpacity="0.5"
              strokeWidth="1.4"
            />
            {list.map((p) => (
              <circle
                key={`${w}-${p.keep}`}
                cx={x(p.cr)}
                cy={y(p.prd)}
                r={hover && hover.wavelet === w && hover.keep === p.keep ? 6.5 : 3.8}
                fill={WAVELET_COLORS[w] ?? '#fff'}
                fillOpacity={hover && hover.wavelet === w && hover.keep === p.keep ? 1 : 0.8}
                style={{ cursor: 'pointer', transition: 'r .12s ease' }}
                onMouseEnter={() => setHover(p)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onPick?.({ wavelet: p.wavelet, keep: p.keep })}
              />
            ))}
          </g>
        ))}

        {current && (
          <g>
            <motion.circle
              cx={x(current.cr)}
              cy={y(current.prd)}
              r={11}
              fill="none"
              stroke="#0c0c10"
              strokeWidth="1.2"
              strokeOpacity="0.7"
              animate={{ r: [9, 14, 9], opacity: [0.9, 0.15, 0.9] }}
              transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
            />
            <circle cx={x(current.cr)} cy={y(current.prd)} r={4.6} fill="#0c0c10" />
          </g>
        )}
      </svg>

      {hover && (
        <div className="tooltip" style={{ left: '50%', top: '4%' }}>
          <div className="row"><span>wavelet</span><span>{hover.wavelet}</span></div>
          <div className="row"><span>kept</span><span>{hover.keep}%</span></div>
          <div className="row"><span>CR</span><span>{hover.cr.toFixed(2)}</span></div>
          <div className="row"><span>PRD</span><span>{hover.prd.toFixed(2)}%</span></div>
        </div>
      )}

      <div className="axis-caption"><span>compression ratio →</span><span>PRD % ↑</span></div>
      <div className="legend" style={{ marginTop: 6 }}>
        {Object.entries(WAVELET_COLORS).map(([w, c]) => (
          <span className="legend-item" key={w}>
            <i style={{ background: c }} /> {w}
          </span>
        ))}
      </div>
    </div>
  )
}
