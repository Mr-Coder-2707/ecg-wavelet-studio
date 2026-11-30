// A real excerpt of the compression core, exactly as it runs in api/ecg_core.py.
const LINES = [
  '# api/ecg_core.py',
  'coeffs = pywt.wavedec(x, wavelet, 6)',
  'flat = np.concatenate(coeffs)',
  'k = int(0.10 * flat.size)',
  'keep = np.argsort(abs(flat))[::-1][:k]',
  'vals = quantise(flat[keep], bits=8)',
  'recon = pywt.waverec(rest, wavelet)',
  'prd = 100 * norm(x - recon) / norm(x)',
]

const TOKEN = /(#[^\n]*)|('[^']*'|"[^"]*")|(\b\d+(?:\.\d+)?\b)|(\b(?:np|pywt)\.\w+)|(\b(?:int|norm|quantise|restore|wavedec|waverec|argsort|abs|concatenate)\b)/g

const CLASS = [null, 'c', 's', 'n', 'f', 'k']

function highlight(line) {
  const out = []
  let last = 0
  let m
  TOKEN.lastIndex = 0
  while ((m = TOKEN.exec(line)) !== null) {
    if (m.index > last) out.push([null, line.slice(last, m.index)])
    const group = m.slice(1).findIndex((g) => g !== undefined)
    out.push([CLASS[group + 1], m[0]])
    last = m.index + m[0].length
  }
  if (last < line.length) out.push([null, line.slice(last)])
  return out
}

export default function CodeCard() {
  return (
    <div className="code">
      <div className="ln">
        {LINES.map((_, i) => (
          <span key={i}>{i + 1}</span>
        ))}
      </div>
      {LINES.map((line, i) => (
        <div key={i}>
          {highlight(line).map(([cls, text], j) => (
            <span key={j} className={cls ?? undefined}>
              {text}
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}
