import { useEffect, useMemo, useState } from 'react'
import { buildInstructions, colourLetters, type Numbering, type Pattern } from '../utils/imageProcessing'

interface Props {
  pattern: Pattern
  numbering: Numbering
}

export function Instructions({ pattern, numbering }: Props) {
  const rows = useMemo(() => buildInstructions(pattern, numbering), [pattern, numbering])
  const letters = useMemo(() => colourLetters(rows), [rows])
  const [done, setDone] = useState<Set<number>>(new Set())
  const [copied, setCopied] = useState(false)

  // A new pattern or direction means the ticked rows no longer apply
  useEffect(() => { setDone(new Set()) }, [pattern, numbering])

  function toggle(row: number) {
    setDone(prev => {
      const next = new Set(prev)
      if (next.has(row)) next.delete(row)
      else next.add(row)
      return next
    })
  }

  const direction = (rtl: boolean) => (rtl ? 'right to left' : 'left to right')

  function asText(): string {
    const key = Array.from(letters, ([hex, l]) => `${l} = ${hex}`).join('\n')
    const body = rows.map(r =>
      `Row ${r.row} (${direction(r.rightToLeft)}): ` +
      r.runs.map(run => `${run.count} ${letters.get(run.colour)}`).join(', '),
    ).join('\n')
    return `Colours\n${key}\n\n${pattern.cols} stitches per row, row 1 is the bottom row.\n\n${body}\n`
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(asText())
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked; nothing else to do */ }
  }

  return (
    <div className="instructions">
      <div className="instructions-header">
        <ul className="instructions-key" aria-label="Colour key">
          {Array.from(letters, ([hex, l]) => (
            <li key={hex} className="key-item">
              <span className="key-swatch" style={{ background: hex }} aria-hidden="true" />
              <strong>{l}</strong>
              <span className="key-hex">{hex}</span>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-secondary instructions-copy" onClick={copy}>
          {copied ? 'Copied' : 'Copy as text'}
        </button>
      </div>
      <p className="instructions-note">
        {pattern.cols} stitches per row. Row 1 is the bottom row
        {numbering === 'back-and-forth' ? '; odd rows go right to left, even rows left to right.' : '; every row goes left to right.'}
        {' '}Tick rows off as you go.
      </p>
      <ol className="instructions-list">
        {rows.map(r => (
          <li key={r.row} className={`instruction-row${done.has(r.row) ? ' instruction-row--done' : ''}`}>
            <label>
              <input type="checkbox" checked={done.has(r.row)} onChange={() => toggle(r.row)} />
              <span className="instruction-row-label">
                Row {r.row} <span className="instruction-dir" title={direction(r.rightToLeft)}>{r.rightToLeft ? '←' : '→'}</span>
              </span>
              <span className="instruction-runs">
                {r.runs.map((run, i) => (
                  <span key={i} className="run">
                    <span className="key-swatch" style={{ background: run.colour }} aria-hidden="true" />
                    {run.count} {letters.get(run.colour)}
                  </span>
                ))}
              </span>
            </label>
          </li>
        ))}
      </ol>
    </div>
  )
}
