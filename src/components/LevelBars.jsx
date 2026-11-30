import { motion } from 'framer-motion'

export default function LevelBars({ perLevel = [] }) {
  const rows = perLevel.slice(0, 7)
  return (
    <div className="bars">
      {rows.map((lvl) => (
        <div className="bar-row" key={`${lvl.name}-${lvl.count}`}>
          <span className="bar-name">{lvl.name.replace('Approximation ', 'A').replace('Detail ', '')}</span>
          <span className="bar-track">
            <motion.span
              className="bar-fill"
              initial={false}
              animate={{ width: `${Math.max(2, Math.min(100, lvl.energyPct))}%` }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              style={{ display: 'block' }}
            />
          </span>
          <span className="bar-val">{lvl.energyPct.toFixed(0)}%</span>
        </div>
      ))}
      <div className="hint" style={{ marginTop: 4 }}>
        Share of each band&apos;s energy that survived the coefficient cut. Kept coefficients are listed in the summary.
      </div>
    </div>
  )
}
