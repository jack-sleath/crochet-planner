import type { Pattern } from './imageProcessing'
import {
  formatMetres, introText, rowHeading, runText,
  type KeyEntry, type WorkRow, type WorkSettings,
} from './pattern'

export interface PrintArea { rowFrom: number; rowTo: number; colFrom: number; colTo: number }

export interface PrintOptions {
  pattern: Pattern
  work: WorkSettings
  key: KeyEntry[]
  rows: WorkRow[]
  /** Row height relative to stitch width. */
  cellH: number
  finished: { width: number; height: number }
  /** Rows counted from the bottom (1 = bottom row), stitches from the left. Inclusive. */
  area: PrintArea
  cellMm: number
  colour: boolean
  symbols: boolean
  instructions: boolean
}

const PAGE_W = 190 // A4 minus 10 mm margins
const PAGE_H = 277
const HEADER_MM = 14

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function textColour(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000' : '#fff'
}

/** Clamp an area to the pattern. */
export function clampArea(a: PrintArea, cols: number, rows: number): PrintArea {
  const c = (n: number, max: number) => Math.max(1, Math.min(max, Math.round(n) || 1))
  const rf = c(a.rowFrom, rows), rt = c(a.rowTo, rows), cf = c(a.colFrom, cols), ct = c(a.colTo, cols)
  return { rowFrom: Math.min(rf, rt), rowTo: Math.max(rf, rt), colFrom: Math.min(cf, ct), colTo: Math.max(cf, ct) }
}

export function buildPrintHtml(o: PrintOptions): string {
  const { pattern, work, key, cellH } = o
  const { cols, rows, cells } = pattern
  const area = clampArea(o.area, cols, rows)
  const symbols = o.symbols || !o.colour
  const sym = new Map(key.map(k => [k.colour, k.symbol]))
  const oneDirection = work.technique === 'rows' && work.rowStyle === 'one-direction'
  const fromRight = work.startSide === 'right'

  // Column labels: stitch numbers when every row runs the same way, otherwise columns from the left
  const colLabel = (x: number) => oneDirection
    ? (fromRight ? cols - 1 - x : x) + work.firstStitch
    : x + 1
  // Row labels: working row number for rows (row 1 at the bottom); grid row from the bottom for C2C
  const rowLabel = (y: number) => work.technique === 'rows' ? rows - 1 - y + work.firstRow : rows - y

  const cell = o.cellMm
  const perCols = Math.max(4, Math.floor(PAGE_W / cell) - 2)
  const perRows = Math.max(4, Math.floor((PAGE_H - HEADER_MM) / (cell * cellH)) - 2)

  // Area in image coordinates (y = 0 at top)
  const x0 = area.colFrom - 1, x1 = area.colTo // exclusive end
  const y0 = rows - area.rowTo, y1 = rows - area.rowFrom + 1

  const pages: string[] = []
  const tilesDown = Math.ceil((y1 - y0) / perRows)
  const tilesAcross = Math.ceil((x1 - x0) / perCols)
  // Pages run bottom to top (the order you work), left to right
  for (let ty = tilesDown - 1; ty >= 0; ty--) {
    for (let tx = 0; tx < tilesAcross; tx++) {
      const ax = x0 + tx * perCols, bx = Math.min(x1, ax + perCols)
      const ay = y0 + ty * perRows, by = Math.min(y1, ay + perRows)
      pages.push(tileSvg(ax, bx, ay, by, tilesDown - 1 - ty, tx))
    }
  }

  function tileSvg(ax: number, bx: number, ay: number, by: number, pageRow: number, pageCol: number): string {
    const w = bx - ax, h = by - ay
    const fs = +(0.42 * Math.min(1, cellH * 1.2)).toFixed(3)
    const out: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w + 2} ${((h + 2) * cellH).toFixed(3)}" width="${(w + 2) * cell}mm" height="${((h + 2) * cellH * cell).toFixed(2)}mm">`,
      `<g transform="translate(1 ${cellH.toFixed(4)})" font-size="${(0.6 * Math.min(1, cellH)).toFixed(3)}" text-anchor="middle" dominant-baseline="central">`,
    ]
    for (let y = ay; y < by; y++) {
      for (let x = ax; x < bx; x++) {
        const c = cells[y * cols + x]
        const fill = o.colour ? c : '#fff'
        const yy = ((y - ay) * cellH).toFixed(4)
        out.push(`<rect x="${x - ax}" y="${yy}" width="1" height="${cellH.toFixed(4)}" fill="${fill}"/>`)
        if (symbols) {
          const tc = o.colour ? textColour(c) : '#000'
          out.push(`<text x="${x - ax + 0.5}" y="${((y - ay + 0.5) * cellH).toFixed(4)}" fill="${tc}">${sym.get(c) ?? ''}</text>`)
        }
      }
    }
    // Grid lines, every 10th heavier
    for (let x = ax; x <= bx; x++) {
      const heavy = x % 10 === 0
      out.push(`<line x1="${x - ax}" y1="0" x2="${x - ax}" y2="${(h * cellH).toFixed(4)}" stroke="${heavy ? '#000' : '#888'}" stroke-width="${heavy ? 0.08 : 0.03}"/>`)
    }
    for (let y = ay; y <= by; y++) {
      const heavy = (rows - y) % 10 === 0
      const yy = ((y - ay) * cellH).toFixed(4)
      out.push(`<line x1="0" y1="${yy}" x2="${w}" y2="${yy}" stroke="${heavy ? '#000' : '#888'}" stroke-width="${heavy ? 0.08 : 0.03}"/>`)
    }
    out.push('</g>')
    // Edge labels
    out.push(`<g font-family="system-ui,sans-serif" font-size="${fs}" text-anchor="middle" dominant-baseline="central" fill="#333">`)
    for (let x = ax; x < bx; x++) {
      const cx = x - ax + 1.5
      out.push(`<text x="${cx}" y="${(cellH * 0.5).toFixed(3)}">${colLabel(x)}</text>`)
      out.push(`<text x="${cx}" y="${((h + 1.5) * cellH).toFixed(3)}">${colLabel(x)}</text>`)
    }
    for (let y = ay; y < by; y++) {
      const cy = ((y - ay + 1.5) * cellH).toFixed(3)
      out.push(`<text x="0.5" y="${cy}">${rowLabel(y)}</text>`)
      out.push(`<text x="${w + 1.5}" y="${cy}">${rowLabel(y)}</text>`)
    }
    out.push('</g></svg>')
    const rowsShown = `${work.technique === 'rows' ? 'Rows' : 'Grid rows'} ${rowLabel(by - 1)}–${rowLabel(ay)}`
    const colsShown = `${oneDirection ? 'stitches' : 'columns'} ${Math.min(colLabel(ax), colLabel(bx - 1))}–${Math.max(colLabel(ax), colLabel(bx - 1))}`
    const pageName = tilesDown * tilesAcross > 1 ? ` · page ${pageRow + 1}.${pageCol + 1}` : ''
    return `<section class="page chart-page"><p class="page-head">${rowsShown}, ${colsShown}${pageName}</p>${out.join('')}</section>`
  }

  const keyRows = key.map(k => `<tr>
    <td><span class="sw" style="background:${k.colour}"></span></td>
    <td class="sym">${k.symbol}</td><td><b>${k.letter}</b></td><td class="mono">${k.colour}</td>
    <td>${k.noStitch ? 'no stitch' : `${k.stitches} sts`}</td>
    <td>${k.metres !== null && !k.noStitch ? `~${formatMetres(k.metres)}` : ''}</td></tr>`).join('')

  const letters = new Map(key.map(k => [k.colour, k.letter]))
  const instructions = o.instructions
    ? `<section class="page instructions"><h2>Instructions</h2><ol>${o.rows.map(r =>
        `<li><b>${esc(rowHeading(r, work))}:</b> ${r.runs.map(run => esc(runText(run, letters.get(run.colour)!))).join(', ')}</li>`,
      ).join('')}</ol></section>`
    : ''

  const totalM = key.reduce((m, k) => m + (k.metres ?? 0), 0)
  const notes = [
    esc(introText(pattern, work)),
    `Finished size about ${o.finished.width.toFixed(1)} × ${o.finished.height.toFixed(1)} cm.`,
    totalM ? `Yarn about ${formatMetres(totalM)} in total, before spare.` : '',
    oneDirection ? '' : 'Chart columns are numbered from the left.',
    area.rowFrom !== 1 || area.colFrom !== 1 || area.rowTo !== rows || area.colTo !== cols
      ? `This printout covers ${work.technique === 'rows' ? 'rows' : 'grid rows'} ${rowLabel(rows - area.rowFrom)}–${rowLabel(rows - area.rowTo)}, columns ${area.colFrom}–${area.colTo}.`
      : '',
  ].filter(Boolean).map(n => `<p>${n}</p>`).join('')

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Crochet pattern</title><style>
@page { size: A4 portrait; margin: 10mm; }
* { box-sizing: border-box; }
body { font-family: system-ui, sans-serif; color: #111; margin: 0; }
.page { break-after: page; }
.page:last-child { break-after: auto; }
h1 { font-size: 16pt; margin: 0 0 3mm; }
h2 { font-size: 13pt; margin: 0 0 3mm; }
p { margin: 0 0 1.5mm; font-size: 9.5pt; }
.page-head { font-size: 8.5pt; color: #444; height: ${HEADER_MM - 4}mm; margin: 0; }
svg text { font-family: 'Segoe UI Symbol','Apple Symbols','Noto Sans Symbols 2',system-ui,sans-serif; }
table { border-collapse: collapse; margin-top: 4mm; font-size: 9.5pt; }
td { padding: 1mm 3mm 1mm 0; border-bottom: 0.2mm solid #ddd; }
.sw { display: inline-block; width: 6mm; height: 4mm; border: 0.2mm solid #999; vertical-align: middle; }
.sym { font-size: 12pt; }
.mono { font-family: Consolas, Menlo, monospace; }
.instructions ol { list-style: none; padding: 0; margin: 0; font-size: 9.5pt; }
.instructions li { padding: 0.8mm 0; border-bottom: 0.2mm solid #eee; break-inside: avoid; }
svg { display: block; }
</style></head><body>
<section class="page"><h1>Crochet pattern</h1>${notes}<table>${keyRows}</table></section>
${pages.join('')}
${instructions}
</body></html>`
}

/** Opens the browser's print dialog (where "Save as PDF" lives) for the pattern. */
export function printPattern(o: PrintOptions) {
  const html = buildPrintHtml(o)
  const frame = document.createElement('iframe')
  frame.style.position = 'fixed'
  frame.style.right = '0'
  frame.style.bottom = '0'
  frame.style.width = '0'
  frame.style.height = '0'
  frame.style.border = '0'
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  if (!doc || !frame.contentWindow) { frame.remove(); return }
  doc.open()
  doc.write(html)
  doc.close()
  const win = frame.contentWindow
  const done = () => setTimeout(() => frame.remove(), 1000)
  win.addEventListener('afterprint', done)
  setTimeout(() => { win.focus(); win.print() }, 250)
}
