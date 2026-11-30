import { useId, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'

const W = 1000
const H = 330
const PAD = { l: 46, r: 14, t: 16, b: 28 }

const INK = '#0c0c10'
const PURPLE = '#6d28d9'
const GREY = '#9c9ca4'
const GRID = '#eeeef2'
const AXIS = '#a9a9b2'

function buildPath(values, x0, y0, iw, ih, min, max) {
  const n = values.length
  if (!n) return ''
  const span = max - min || 1
  const dx = iw / Math.max(1, n - 1)
  let d = ''
  for (let i = 0; i < n; i++) {
    const x = x0 + i * dx
    const y = y0 + ih - ((values[i] - min) / span) * ih
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`
  }
  return d
}

export default function Waveform({
  series,
  win,
  rPeaks = [],
  fs = 360,
  show = { original: true, reconstructed: true, error: false },
  onZoom,
  onResetZoom,
  animKey = 'a',
  compact = false,
}) {
  const svgRef = useRef(null)
  const [hover, setHover] = useState(null)
  const [brush, setBrush] = useState(null)
  const dragRef = useRef(null)
  const uid = useId().replace(/[:]/g, '')

  const height = compact ? 96 : H
  const ih = height - PAD.t - PAD.b
  const iw = W - PAD.l - PAD.r

  const { min, max } = useMemo(() => {
    const vals = []
    if (show.original) vals.push(...series.original)
    if (show.reconstructed) vals.push(...series.reconstructed)
    if (!vals.length) vals.push(...series.original)
    const lo = Math.min(...vals)
    const hi = Math.max(...vals)
    const pad = (hi - lo) * 0.12 || 1
    return { min: lo - pad, max: hi + pad }
  }, [series, show])

  const paths = useMemo(() => ({
    original: buildPath(series.original, PAD.l, PAD.t, iw, ih, min, max),
    reconstructed: buildPath(series.reconstructed, PAD.l, PAD.t, iw, ih, min, max),
    error: buildPath(series.error, PAD.l, PAD.t, iw, ih, min, max),
  }), [series, min, max, ih, iw])

  const xForTime = (t) => PAD.l + ((t - win.start) / Math.max(0.001, win.end - win.start)) * iw
  const timeForX = (x) => win.start + ((x - PAD.l) / iw) * (win.end - win.start)

  const peaksInWindow = rPeaks
    .map((i) => i / fs)
    .filter((t) => t >= win.start && t <= win.end)

  const toLocal = (evt) => {
    const rect = svgRef.current.getBoundingClientRect()
    const x = ((evt.clientX - rect.left) / rect.width) * W
    return Math.max(PAD.l, Math.min(PAD.l + iw, x))
  }

  const handleMove = (evt) => {
    if (compact) return
    const x = toLocal(evt)
    if (dragRef.current !== null) {
      setBrush({ from: dragRef.current, to: x })
      return
    }
    const ratio = (x - PAD.l) / iw
    const idx = Math.round(ratio * (series.original.length - 1))
    setHover({
      x,
      t: timeForX(x),
      original: series.original[idx],
      reconstructed: series.reconstructed[idx],
      error: series.error[idx],
    })
  }

  const handleDown = (evt) => {
    if (compact) return
    dragRef.current = toLocal(evt)
  }

  const handleUp = (evt) => {
    if (compact) return
    const start = dragRef.current
    const end = toLocal(evt)
    dragRef.current = null
    setBrush(null)
    if (start !== null && Math.abs(end - start) > 14) {
      const t0 = Math.max(0, timeForX(Math.min(start, end)))
      const t1 = Math.min(60, timeForX(Math.max(start, end)))
      if (t1 - t0 > 0.4) onZoom?.({ start: Number(t0.toFixed(2)), end: Number(t1.toFixed(2)) })
    }
  }

  const gridLines = compact ? 0 : 4

  return (
    <div className="chart-wrap">
      <svg
        ref={svgRef}
        className="chart-svg"
        viewBox={`0 0 ${W} ${height}`}
        onPointerMove={handleMove}
        onPointerDown={handleDown}
        onPointerUp={handleUp}
        onPointerLeave={() => { setHover(null); dragRef.current = null; setBrush(null) }}
        onDoubleClick={() => onResetZoom?.()}
        role="img"
        aria-label="ECG waveform, original versus wavelet-reconstructed"
      >
        <defs>
          <clipPath id={`reveal-${uid}`}>
            <motion.rect
              key={animKey}
              x={PAD.l}
              y={PAD.t - 8}
              height={ih + 16}
              initial={{ width: 0 }}
              animate={{ width: iw }}
              transition={{ duration: 0.85, ease: [0.3, 0.7, 0.2, 1] }}
            />
          </clipPath>
          <clipPath id={`plot-${uid}`}>
            <rect x={PAD.l} y={PAD.t - 6} width={iw} height={ih + 12} />
          </clipPath>
        </defs>

        {!compact && Array.from({ length: gridLines + 1 }).map((_, i) => {
          const y = PAD.t + (ih * i) / gridLines
          const val = max - ((max - min) * i) / gridLines
          return (
            <g key={i}>
              <line x1={PAD.l} x2={PAD.l + iw} y1={y} y2={y} stroke={GRID} strokeWidth="1" />
              <text x={PAD.l - 8} y={y + 3.5} fill={AXIS} fontSize="9.5" textAnchor="end" fontFamily="JetBrains Mono, monospace">
                {Math.round(val)}
              </text>
            </g>
          )
        })}

        {peaksInWindow.map((t, i) => (
          <line key={i} x1={xForTime(t)} x2={xForTime(t)} y1={PAD.t - 6} y2={PAD.t} stroke="rgba(109,40,217,0.3)" strokeWidth="1.3" />
        ))}

        <g clipPath={`url(#plot-${uid})`}>
          <g clipPath={`url(#reveal-${uid})`}>
            {show.error && (
              <path d={paths.error} fill="none" stroke={GREY} strokeWidth="1.1" strokeOpacity="0.9" />
            )}
            {show.original && (
              <path d={paths.original} fill="none" stroke={compact ? PURPLE : INK} strokeWidth={compact ? 1.5 : 1.7} strokeLinejoin="round" strokeLinecap="round" />
            )}
            {show.reconstructed && (
              <path d={paths.reconstructed} fill="none" stroke={PURPLE} strokeWidth="1.4" strokeDasharray="5 3" strokeLinejoin="round" strokeOpacity="0.95" />
            )}
          </g>
        </g>

        {brush && (
          <rect
            x={Math.min(brush.from, brush.to)}
            y={PAD.t - 6}
            width={Math.abs(brush.to - brush.from)}
            height={ih + 12}
            fill="rgba(109,40,217,0.08)"
            stroke="rgba(109,40,217,0.45)"
            strokeWidth="1"
          />
        )}

        {hover && (
          <line x1={hover.x} x2={hover.x} y1={PAD.t - 6} y2={PAD.t + ih + 6} stroke="#d8d8e0" strokeWidth="1" strokeDasharray="3 3" />
        )}

        {!compact && [0, 0.25, 0.5, 0.75, 1].map((f) => {
          const t = win.start + f * (win.end - win.start)
          return (
            <text key={f} x={PAD.l + f * iw} y={height - 8} fill={AXIS} fontSize="9.5"
              textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'} fontFamily="JetBrains Mono, monospace">
              {t.toFixed(1)}s
            </text>
          )
        })}
      </svg>

      {hover && !compact && (
        <div
          className="tooltip"
          style={{
            left: `${Math.min(84, Math.max(16, (hover.x / W) * 100))}%`,
            top: '34%',
          }}
        >
          <div className="row"><span>t</span><span>{hover.t.toFixed(2)} s</span></div>
          <div className="row"><span>original</span><span>{hover.original?.toFixed(1)}</span></div>
          <div className="row"><span>rebuilt</span><span>{hover.reconstructed?.toFixed(1)}</span></div>
          <div className="row"><span>error</span><span>{hover.error?.toFixed(1)}</span></div>
        </div>
      )}
    </div>
  )
}
