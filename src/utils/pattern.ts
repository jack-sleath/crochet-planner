import type { Pattern } from './imageProcessing'

export type Technique = 'rows' | 'c2c'
export type RowStyle = 'back-and-forth' | 'one-direction'
export type Side = 'left' | 'right'
export type Corner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'

export interface WorkSettings {
  technique: Technique
  /** Rows: back and forth (tapestry/flat) or every row the same way (in the round, or cutting yarn). */
  rowStyle: RowStyle
  /** Rows: the side row 1 starts on. */
  startSide: Side
  /** Rows, back and forth: whether row 1 is the right side (RS) or wrong side (WS). */
  firstRowRS: boolean
  /** C2C: the corner the first tile is made in. */
  corner: Corner
  /** Number given to the first row (and the first stitch of each row). */
  firstRow: number
  firstStitch: number
}

export const DEFAULT_WORK: WorkSettings = {
  technique: 'rows',
  rowStyle: 'one-direction',
  startSide: 'left',
  firstRowRS: true,
  corner: 'bottom-right',
  firstRow: 1,
  firstStitch: 1,
}

export interface Gauge {
  /** Stitches (or C2C tiles) per 10 cm. */
  stitches: number
  /** Rows per 10 cm (ignored for C2C, whose tiles are square). */
  rows: number
  /** Metres of yarn a 10 × 10 cm swatch uses, if measured. */
  swatchMetres: number | null
}

export const DEFAULT_GAUGE: Gauge = { stitches: 18, rows: 20, swatchMetres: null }

/** Height of one row relative to the width of one stitch. */
export function cellHeight(work: WorkSettings, gauge: Gauge): number {
  if (work.technique === 'c2c') return 1
  const s = Math.max(1, gauge.stitches)
  const r = Math.max(1, gauge.rows)
  return s / r
}

/** Finished size in cm. */
export function finishedSize(cols: number, rows: number, work: WorkSettings, gauge: Gauge) {
  const s = Math.max(1, gauge.stitches)
  const r = work.technique === 'c2c' ? s : Math.max(1, gauge.rows)
  return { width: (cols / s) * 10, height: (rows / r) * 10 }
}

export interface RunPart { colour: string; count: number; skip: boolean }

export interface WorkRow {
  /** 0-based position in working order. */
  index: number
  /** Number shown to the user (index + firstRow). */
  label: number
  /** Cell indices (row-major into pattern.cells) in the order they are worked. */
  cells: number[]
  arrow: string
  direction: string
  side: 'RS' | 'WS' | null
  runs: RunPart[]
  stitches: number
}

const ARROWS: Record<string, string> = {
  'up,right': '↗', 'up,left': '↖', 'down,right': '↘', 'down,left': '↙',
}

/** Every row of the pattern in working order, each listing its cells in stitch order. */
export function workOrder(pattern: Pattern, work: WorkSettings): Omit<WorkRow, 'runs' | 'stitches' | 'label'>[] {
  const { cols, rows } = pattern
  const out: Omit<WorkRow, 'runs' | 'stitches' | 'label'>[] = []

  if (work.technique === 'rows') {
    for (let i = 0; i < rows; i++) {
      const y = rows - 1 - i // row 1 is the bottom of the image
      const flip = work.rowStyle === 'back-and-forth' && i % 2 === 1
      const startRight = (work.startSide === 'right') !== flip
      const cells: number[] = []
      for (let k = 0; k < cols; k++) cells.push(y * cols + (startRight ? cols - 1 - k : k))
      const side = work.rowStyle === 'back-and-forth'
        ? ((i % 2 === 0) === work.firstRowRS ? 'RS' : 'WS')
        : null
      out.push({
        index: i,
        cells,
        arrow: startRight ? '←' : '→',
        direction: startRight ? 'right to left' : 'left to right',
        side,
      })
    }
    return out
  }

  // Corner to corner: diagonal k holds the tiles whose distance from the start corner is k.
  const fromRight = work.corner.endsWith('right')
  const fromBottom = work.corner.startsWith('bottom')
  const total = cols + rows - 1
  for (let k = 0; k < total; k++) {
    const dyMin = Math.max(0, k - (cols - 1))
    const dyMax = Math.min(k, rows - 1)
    // Odd rows (k even) climb away from the start edge; even rows come back.
    const ascending = k % 2 === 0
    const cells: number[] = []
    for (let n = 0; n <= dyMax - dyMin; n++) {
      const dy = ascending ? dyMin + n : dyMax - n
      const dx = k - dy
      const x = fromRight ? cols - 1 - dx : dx
      const y = fromBottom ? rows - 1 - dy : dy
      cells.push(y * cols + x)
    }
    // Moving up the diagonal (dy increasing) goes away vertically and back towards the start side horizontally.
    const vertical = ascending === fromBottom ? 'up' : 'down'
    const horizontal = ascending === fromRight ? 'right' : 'left'
    out.push({
      index: k,
      cells,
      arrow: ARROWS[`${vertical},${horizontal}`],
      direction: `${vertical} and ${horizontal}`,
      side: null,
    })
  }
  return out
}

/** Rows with colour runs. No-stitch colours become skips (or vanish at a row's ends). */
export function buildRows(pattern: Pattern, work: WorkSettings, noStitch: ReadonlySet<string>): WorkRow[] {
  return workOrder(pattern, work).map(r => {
    const runs: RunPart[] = []
    for (const i of r.cells) {
      const colour = pattern.cells[i]
      const last = runs[runs.length - 1]
      if (last && last.colour === colour) last.count++
      else runs.push({ colour, count: 1, skip: noStitch.has(colour) })
    }
    while (runs.length && runs[0].skip) runs.shift()
    while (runs.length && runs[runs.length - 1].skip) runs.pop()
    const stitches = runs.reduce((n, run) => n + (run.skip ? 0 : run.count), 0)
    return { ...r, label: r.index + work.firstRow, runs, stitches }
  })
}

export const SYMBOLS = ['●', '▲', '■', '✚', '✕', '◆', '★', '○', '△', '□', '◇', '☆', '▼', '♥', '♦', '♣', '♠', '✿', '☀', '☾', '▽', '◐', '◑', '⬟']

export interface KeyEntry {
  colour: string
  letter: string
  symbol: string
  stitches: number
  metres: number | null
  noStitch: boolean
}

/** One entry per colour, lettered A, B, C… in the order the colour is first used. */
export function colourKey(
  pattern: Pattern,
  work: WorkSettings,
  gauge: Gauge,
  noStitch: ReadonlySet<string>,
): KeyEntry[] {
  const counts = new Map<string, number>()
  const order: string[] = []
  for (const r of workOrder(pattern, work)) {
    for (const i of r.cells) {
      const c = pattern.cells[i]
      if (!counts.has(c)) { counts.set(c, 0); order.push(c) }
      counts.set(c, counts.get(c)! + 1)
    }
  }
  const s = Math.max(1, gauge.stitches)
  const perSwatch = s * (work.technique === 'c2c' ? s : Math.max(1, gauge.rows))
  return order.map((colour, i) => {
    const skip = noStitch.has(colour)
    const stitches = skip ? 0 : counts.get(colour)!
    return {
      colour,
      letter: letterFor(i),
      symbol: SYMBOLS[i % SYMBOLS.length],
      stitches,
      metres: gauge.swatchMetres ? (stitches / perSwatch) * gauge.swatchMetres : null,
      noStitch: skip,
    }
  })
}

function letterFor(i: number): string {
  let s = ''
  do { s = String.fromCharCode(65 + (i % 26)) + s; i = Math.floor(i / 26) - 1 } while (i >= 0)
  return s
}

export function runText(run: RunPart, letter: string): string {
  return run.skip ? `skip ${run.count}` : `${run.count} ${letter}`
}

export function rowHeading(r: WorkRow, work: WorkSettings): string {
  const parts = [r.direction]
  if (r.side) parts.unshift(r.side)
  const unit = work.technique === 'c2c' ? 'tile' : 'st'
  parts.push(`${r.stitches} ${unit}${r.stitches === 1 ? '' : 's'}`)
  return `Row ${r.label} (${parts.join(', ')})`
}

export function introText(pattern: Pattern, work: WorkSettings): string {
  if (work.technique === 'c2c') {
    return `Corner to corner, ${pattern.cols} × ${pattern.rows} tiles, starting in the ${work.corner.replace('-', ' ')} corner.`
  }
  const start = work.startSide === 'right' ? 'right' : 'left'
  const how = work.rowStyle === 'back-and-forth'
    ? `back and forth; row ${work.firstRow} starts on the ${start} (${work.firstRowRS ? 'right side' : 'wrong side'})`
    : `every row starting on the ${start}`
  return `${pattern.cols} stitches × ${pattern.rows} rows, worked from the bottom, ${how}.`
}

export function formatMetres(m: number): string {
  return m >= 100 ? `${Math.round(m)} m` : `${m.toFixed(1)} m`
}

export function instructionsText(
  pattern: Pattern, work: WorkSettings, key: KeyEntry[], rows: WorkRow[], markdown: boolean,
): string {
  const letters = new Map(key.map(k => [k.colour, k.letter]))
  const keyLines = key.map(k => {
    const extra = k.noStitch ? 'no stitch' : `${k.stitches} sts${k.metres !== null ? `, ~${formatMetres(k.metres)}` : ''}`
    return markdown
      ? `| **${k.letter}** | ${k.symbol} | \`${k.colour}\` | ${extra} |`
      : `${k.letter} (${k.symbol}) = ${k.colour}  [${extra}]`
  })
  const rowLines = rows.map(r => {
    const body = r.runs.map(run => runText(run, letters.get(run.colour)!)).join(', ')
    return markdown ? `- **${rowHeading(r, work)}:** ${body}` : `${rowHeading(r, work)}: ${body}`
  })
  if (markdown) {
    return [
      `${introText(pattern, work)}`, '',
      '| Colour | Symbol | Hex | Amount |', '|---|---|---|---|', ...keyLines, '',
      ...rowLines, '',
    ].join('\n')
  }
  return [introText(pattern, work), '', 'Colours', ...keyLines, '', ...rowLines, ''].join('\n')
}
