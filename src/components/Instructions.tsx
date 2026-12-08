import { useEffect, useRef, useState } from 'react'
import type { Pattern } from '../utils/imageProcessing'
import {
  formatMetres, instructionsText, introText, rowHeading, runText,
  type KeyEntry, type WorkRow, type WorkSettings,
} from '../utils/pattern'

interface Props {
  pattern: Pattern
  work: WorkSettings
  rows: WorkRow[]
  colourKey: KeyEntry[]
  progress: number
  onProgress: (row: number) => void
  onToggleNoStitch: (colour: string) => void
}

export function Instructions({ pattern, work, rows, colourKey, progress, onProgress, onToggleNoStitch }: Props) {
  const [copied, setCopied] = useState<'text' | 'md' | null>(null)
  const currentRef = useRef<HTMLLIElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const letters = new Map(colourKey.map(k => [k.colour, k.letter]))
  const unit = work.technique === 'c2c' ? 'tiles' : 'sts'
  const totalMetres = colourKey.reduce((m, k) => m + (k.metres ?? 0), 0)

  // Bring the current row into view when the list opens
  useEffect(() => {
    const row = currentRef.current
    const box = listRef.current
    if (!row || !box) return
    // Scroll only the list, not the page
    box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2
  }, [])

  async function copy(markdown: boolean) {
    try {
      await navigator.clipboard.writeText(instructionsText(pattern, work, colourKey, rows, markdown))
      setCopied(markdown ? 'md' : 'text')
      setTimeout(() => setCopied(null), 1500)
    } catch { /* clipboard blocked; nothing else to do */ }
  }

  return (
    <div className="instructions" ref={listRef}>
      <div className="instructions-header">
        <p className="instructions-note">{introText(pattern, work)}</p>
        <div className="instructions-copy">
          <button type="button" className="btn btn-secondary" onClick={() => copy(false)}>
            {copied === 'text' ? 'Copied' : 'Copy as text'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => copy(true)} title="Markdown, for Ravelry and forums">
            {copied === 'md' ? 'Copied' : 'Copy as Markdown'}
          </button>
        </div>
      </div>

      <table className="key-table" aria-label="Colour key">
        <thead>
          <tr><th></th><th>Colour</th><th>Hex</th><th>Amount</th><th title="Leave this colour out of the instructions">No stitch</th></tr>
        </thead>
        <tbody>
          {colourKey.map(k => (
            <tr key={k.colour} className={k.noStitch ? 'key-row--skip' : ''}>
              <td><span className="key-swatch" style={{ background: k.colour }} aria-hidden="true" /></td>
              <td><strong>{k.letter}</strong> <span className="key-symbol">{k.symbol}</span></td>
              <td className="key-hex">{k.colour}</td>
              <td className="key-amount">
                {k.noStitch ? '—' : `${k.stitches} ${unit}`}
                {k.metres !== null && !k.noStitch && <span className="key-metres"> · ~{formatMetres(k.metres)}</span>}
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={k.noStitch}
                  onChange={() => onToggleNoStitch(k.colour)}
                  aria-label={`Treat ${k.letter} (${k.colour}) as no stitch`}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {totalMetres > 0 && (
        <p className="instructions-note">About {formatMetres(totalMetres)} of yarn in total. Allow 10–15% spare.</p>
      )}

      <ol className="instructions-list">
        {rows.map(r => {
          const done = r.index < progress
          const current = r.index === progress
          return (
            <li
              key={r.index}
              ref={current ? currentRef : undefined}
              className={`instruction-row${done ? ' instruction-row--done' : ''}${current ? ' instruction-row--current' : ''}`}
            >
              <input
                type="checkbox"
                checked={done}
                onChange={() => onProgress(done ? r.index : r.index + 1)}
                aria-label={`Row ${r.label} done`}
              />
              <button type="button" className="instruction-row-label" onClick={() => onProgress(r.index)} title="Make this the current row">
                Row {r.label} <span className="instruction-dir" title={r.direction}>{r.arrow}</span>
                {r.side && <span className="instruction-side">{r.side}</span>}
                <span className="instruction-count">{r.stitches}</span>
              </button>
              <span className="instruction-runs">
                {r.runs.map((run, i) => (
                  <span key={i} className={`run${run.skip ? ' run--skip' : ''}`}>
                    {!run.skip && <span className="key-swatch" style={{ background: run.colour }} aria-hidden="true" />}
                    {runText(run, letters.get(run.colour)!)}
                  </span>
                ))}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

interface CounterProps {
  work: WorkSettings
  rows: WorkRow[]
  colourKey: KeyEntry[]
  progress: number
  onProgress: (row: number) => void
}

/** Row counter: the current row's instructions with back / next buttons. */
export function RowCounter({ work, rows, colourKey, progress, onProgress }: CounterProps) {
  const letters = new Map(colourKey.map(k => [k.colour, k.letter]))
  const finished = progress >= rows.length
  const row = rows[Math.min(progress, rows.length - 1)]
  if (!row) return null
  return (
    <div className="row-counter" aria-live="polite">
      <button type="button" className="counter-btn" onClick={() => onProgress(Math.max(0, progress - 1))} disabled={progress === 0} aria-label="Previous row">◀</button>
      <div className="counter-body">
        {finished ? (
          <strong>All {rows.length} rows done 🎉</strong>
        ) : (
          <>
            <strong>{rowHeading(row, work)}</strong>
            <span className="counter-of"> · {progress + 1} of {rows.length}</span>
            <div className="counter-runs">
              {row.runs.map((run, i) => (
                <span key={i} className={`run${run.skip ? ' run--skip' : ''}`}>
                  {!run.skip && <span className="key-swatch" style={{ background: run.colour }} aria-hidden="true" />}
                  {runText(run, letters.get(run.colour)!)}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
      <button type="button" className="counter-btn" onClick={() => onProgress(Math.min(rows.length, progress + 1))} disabled={finished} aria-label="Next row">▶</button>
    </div>
  )
}
