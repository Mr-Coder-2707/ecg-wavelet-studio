
const WAVELETS = ['haar', 'db4', 'sym8', 'coif3', 'bior4.4']
function Slider({ label, value, min, max, step, suffix, onChange, disabled }) {
  const fill = ((value - min) / (max - min)) * 100
  return (
    <div className="control">
      <div className="control-head">
        <span className="control-label">{label}</span>
        <span className="control-value">
          {value}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        disabled={disabled}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--fill': `${fill}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
      />
    </div>
  )
}

export default function Controls({ params, setParams, disabled }) {
  return (
    <div>
      <div className="control">
        <div className="control-head">
          <span className="control-label">Wavelet</span>
          <span className="control-value">{params.wavelet}</span>
        </div>
        <div className="chips">
          {WAVELETS.map((w) => (
            <button
              key={w}
              className="chip"
              data-active={params.wavelet === w}
              disabled={disabled}
              aria-pressed={params.wavelet === w}
              onClick={() => setParams((p) => ({ ...p, wavelet: w }))}
            >
              {w}
            </button>
          ))}
        </div>
      </div>

      <Slider
        label="Coefficients kept"
        value={params.keep}
        min={0.5}
        max={30}
        step={0.5}
        suffix="%"
        disabled={disabled}
        onChange={(v) => setParams((p) => ({ ...p, keep: v }))}
      />
      <Slider
        label="Decomposition level"
        value={params.level}
        min={1}
        max={8}
        step={1}
        disabled={disabled}
        onChange={(v) => setParams((p) => ({ ...p, level: v }))}
      />
      <Slider
        label="Quantisation bits"
        value={params.bits}
        min={4}
        max={12}
        step={1}
        disabled={disabled}
        onChange={(v) => setParams((p) => ({ ...p, bits: v }))}
      />

      <div className="btn-row" style={{ marginTop: 14 }}>
        <button
          className="chip"
          disabled={disabled}
          onClick={() => setParams({ wavelet: 'db4', keep: 10, level: 6, bits: 8 })}
        >
          Reset to defaults
        </button>
      </div>
    </div>
  )
}
