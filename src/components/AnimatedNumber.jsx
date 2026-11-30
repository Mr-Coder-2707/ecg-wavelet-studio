import { useEffect, useRef, useState } from 'react'

// Eases a displayed number toward its target so metric tiles feel alive
// without re-mounting on every slider tick.
export default function AnimatedNumber({ value, decimals = 2, duration = 420 }) {
  const [shown, setShown] = useState(value)
  const fromRef = useRef(value)
  const rafRef = useRef(0)

  useEffect(() => {
    const from = fromRef.current
    const start = performance.now()
    cancelAnimationFrame(rafRef.current)
    const tick = (now) => {
      const p = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - p, 3)
      const next = from + (value - from) * eased
      setShown(next)
      if (p < 1) rafRef.current = requestAnimationFrame(tick)
      else fromRef.current = value
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafRef.current)
  }, [value, duration])

  const text = Number.isFinite(shown) ? shown.toFixed(decimals) : '--'
  return <span>{text}</span>
}
