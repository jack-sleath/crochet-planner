import { useState, useEffect, useMemo, useRef } from 'react'
import { ImageUpload } from './components/ImageUpload'
import { GridOverlay } from './components/GridOverlay'
import { ColourPalette } from './components/ColourPalette'
import { Instructions, RowCounter } from './components/Instructions'
import { quantizeImage, renderPatternSvg, type Pattern } from './utils/imageProcessing'
import {
  buildRows, cellHeight, colourKey, finishedSize, formatMetres, workOrder,
  DEFAULT_GAUGE, DEFAULT_WORK, type Corner, type Gauge, type WorkSettings,
} from './utils/pattern'
import { clampArea, printPattern, type PrintArea } from './utils/print'
import { useLocalStorage } from './hooks/useLocalStorage'
import './index.css'

/** The current project, kept in localStorage so it (and its progress) survives a refresh. */
interface SavedProject {
  id: string
  image: string
  patternKey: string | null
  pattern: PackedPattern | null
}

interface PackedPattern { cols: number; rows: number; width: number; height: number; colours: string[]; idx: string }

function pack(p: Pattern): PackedPattern {
  const colours: string[] = []
  const lookup = new Map<string, number>()
  let idx = ''
  for (const c of p.cells) {
    let i = lookup.get(c)
    if (i === undefined) { i = colours.length; colours.push(c); lookup.set(c, i) }
    idx += String.fromCharCode(0x100 + i)
  }
  return { cols: p.cols, rows: p.rows, width: p.width, height: p.height, colours, idx }
}

function unpack(p: PackedPattern): Pattern {
  const cells = Array.from(p.idx, ch => p.colours[ch.charCodeAt(0) - 0x100])
  return { cols: p.cols, rows: p.rows, width: p.width, height: p.height, cells }
}

/** Shrinks an uploaded image so the saved project fits in localStorage. */
function downscale(dataUrl: string, max = 1200): Promise<string> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.naturalWidth * k)
      canvas.height = Math.round(img.naturalHeight * k)
      const ctx = canvas.getContext('2d')
      if (!ctx) { resolve(dataUrl); return }
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/jpeg', 0.9))
    }
    img.onerror = () => resolve(dataUrl)
    img.src = dataUrl
  })
}

/** Settings from before the "How it's worked" section only had a numbering choice. */
function initialWork(): WorkSettings {
  try {
    const old = JSON.parse(localStorage.getItem('crochet-numbering') ?? 'null')
    if (old === 'back-and-forth') return { ...DEFAULT_WORK, rowStyle: 'back-and-forth', startSide: 'right' }
  } catch { /* ignore */ }
  return DEFAULT_WORK
}

const CORNERS: Array<[Corner, string]> = [
  ['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'],
  ['top-right', 'Top right'], ['top-left', 'Top left'],
]

export function App() {
  const [project, setProject] = useLocalStorage<SavedProject | null>('crochet-project', null)
  const [aspectRatio, setAspectRatio] = useState<number | null>(null)
  const [gridSize, setGridSize] = useLocalStorage('crochet-grid-size', 20)
  const [maxColors, setMaxColors] = useLocalStorage('crochet-max-colours', 8)
  const [gridVisible, setGridVisible] = useLocalStorage('crochet-show-grid', true)
  const [labels, setLabels] = useLocalStorage<'numbers' | 'symbols'>('crochet-labels', 'numbers')
  const [palette, setPalette] = useLocalStorage<string[]>('crochet-palette', [])
  const [workRaw, setWork] = useLocalStorage<WorkSettings>('crochet-work', initialWork)
  const [gauge, setGauge] = useLocalStorage<Gauge>('crochet-gauge', DEFAULT_GAUGE)
  const [noStitchList, setNoStitch] = useLocalStorage<string[]>('crochet-no-stitch', [])
  const [saved, setSaved] = useLocalStorage<{ key: string | null; row: number }>('crochet-progress', { key: null, row: 0 })
  const [view, setView] = useState<'chart' | 'instructions'>('chart')
  const [printArea, setPrintArea] = useState<PrintArea | null>(null)
  const [printCell, setPrintCell] = useLocalStorage('crochet-print-cell', 5)
  const [printColour, setPrintColour] = useLocalStorage('crochet-print-colour', true)
  const [printSymbols, setPrintSymbols] = useLocalStorage('crochet-print-symbols', true)
  const [printInstructions, setPrintInstructions] = useLocalStorage('crochet-print-instructions', true)

  const work = useMemo(() => ({ ...DEFAULT_WORK, ...workRaw }), [workRaw])
  const updateWork = (patch: Partial<WorkSettings>) => setWork(w => ({ ...DEFAULT_WORK, ...w, ...patch }))
  const updateGauge = (patch: Partial<Gauge>) => setGauge(g => ({ ...DEFAULT_GAUGE, ...g, ...patch }))
  const noStitch = useMemo(() => new Set(noStitchList), [noStitchList])

  const imageUrl = project?.image ?? null
  const cellH = cellHeight(work, gauge)
  const cols = gridSize
  const rows = aspectRatio
    ? Math.min(250, Math.max(5, Math.round(gridSize / aspectRatio / cellH)))
    : gridSize

  useEffect(() => {
    if (!imageUrl) { setAspectRatio(null); return }
    const img = new Image()
    img.onload = () => setAspectRatio(img.naturalWidth / img.naturalHeight)
    img.src = imageUrl
  }, [imageUrl])

  // The pattern is cached with the settings that made it, so a refresh doesn't re-run k-means
  const patternKey = project && aspectRatio !== null
    ? `${project.id}|${cols}x${rows}|${palette.length ? palette.join(',') : maxColors}`
    : null
  const cached = useMemo(
    () => (project?.pattern && project.patternKey === patternKey ? unpack(project.pattern) : null),
    [project?.pattern, project?.patternKey, patternKey],
  )
  const lastPattern = useRef<{ id: string; pattern: Pattern } | null>(null)
  if (cached && project) lastPattern.current = { id: project.id, pattern: cached }
  const pattern = cached ?? (lastPattern.current?.id === project?.id ? lastPattern.current?.pattern ?? null : null)

  useEffect(() => {
    if (!project || !patternKey || project.patternKey === patternKey) return
    let cancelled = false
    const id = project.id
    quantizeImage(project.image, cols, rows, maxColors, palette)
      .then(p => {
        if (cancelled) return
        setProject(prev => (prev && prev.id === id ? { ...prev, patternKey, pattern: pack(p) } : prev))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [patternKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const progress = saved.key === patternKey ? saved.row : 0
  const setProgress = (row: number) => setSaved({ key: patternKey, row })

  const order = useMemo(() => (pattern ? workOrder(pattern, work) : []), [pattern, work])
  const workRows = useMemo(() => (pattern ? buildRows(pattern, work, noStitch) : []), [pattern, work, noStitch])
  const key = useMemo(
    () => (pattern ? colourKey(pattern, work, gauge, noStitch) : []),
    [pattern, work, gauge, noStitch],
  )
  const symbols = useMemo(() => new Map(key.map(k => [k.colour, k.symbol])), [key])
  const size = pattern ? finishedSize(pattern.cols, pattern.rows, work, gauge) : null
  const totalMetres = key.reduce((m, k) => m + (k.metres ?? 0), 0)

  const processedUrl = useMemo(() => {
    if (!pattern) return null
    return renderPatternSvg(pattern, {
      showGrid: gridVisible,
      labels,
      work,
      cellH: cellHeight(work, gauge),
      order: order.map((r, i) => ({ cells: r.cells, label: i + work.firstRow })),
      symbols,
      progress,
    })
  }, [pattern, gridVisible, labels, work, gauge, order, symbols, progress])

  async function handleImage(dataUrl: string) {
    const image = await downscale(dataUrl)
    setProject({ id: Math.random().toString(36).slice(2), image, patternKey: null, pattern: null })
    setPrintArea(null)
  }

  function savePattern() {
    if (!processedUrl) return
    const a = document.createElement('a')
    a.href = processedUrl
    a.download = 'crochet-pattern.svg'
    a.click()
  }

  const area = pattern
    ? clampArea(printArea ?? { rowFrom: 1, rowTo: pattern.rows, colFrom: 1, colTo: pattern.cols }, pattern.cols, pattern.rows)
    : null
  const setArea = (patch: Partial<PrintArea>) => area && setPrintArea({ ...area, ...patch })

  function print() {
    if (!pattern || !size || !area) return
    printPattern({
      pattern, work, key, rows: workRows, cellH, finished: size, area,
      cellMm: printCell, colour: printColour, symbols: printSymbols, instructions: printInstructions,
    })
  }

  const numberInput = (value: number, onChange: (n: number) => void, label: string, min = 0, step = 1) => (
    <input
      type="number"
      className="number-input"
      value={value}
      min={min}
      step={step}
      onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(n) }}
      aria-label={label}
    />
  )

  return (
    <div className="app">
      <header className="app-header">
        <h1>Crochet Planner</h1>
      </header>
      <main className="app-main">
        <aside className="sidebar" aria-label="Controls">
          <section aria-label="Image upload">
            <h2>Reference Image</h2>
            <ImageUpload onImageLoad={handleImage} imageUrl={imageUrl} />
          </section>

          {imageUrl && (
            <section aria-label="Grid settings">
              <h2>Grid</h2>
              <label className="field-label">
                <span className="field-label-header">
                  Grid size <span className="field-value">{cols} × {rows}</span>
                </span>
                <input
                  type="range"
                  min={5}
                  max={250}
                  value={gridSize}
                  onChange={(e) => setGridSize(Number(e.target.value))}
                  className="range-input"
                  aria-label="Grid size (columns × rows, maintaining image aspect ratio)"
                />
              </label>
              {palette.length > 0 ? (
                <p className="palette-active-note">
                  Matching to your {palette.length} palette colour{palette.length !== 1 ? 's' : ''}
                </p>
              ) : (
                <label className="field-label">
                  <span className="field-label-header">
                    Max colours <span className="field-value">{maxColors}</span>
                  </span>
                  <input
                    type="range"
                    min={2}
                    max={16}
                    value={maxColors}
                    onChange={(e) => setMaxColors(Number(e.target.value))}
                    className="range-input"
                    aria-label="Maximum number of colours in the pixelated image"
                  />
                </label>
              )}
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={gridVisible}
                  onChange={(e) => setGridVisible(e.target.checked)}
                  aria-label="Toggle grid overlay visibility"
                />
                Show grid
              </label>
              <label className="field-label spaced">
                <span className="field-label-header">In each square</span>
                <select className="select-input" value={labels} onChange={e => setLabels(e.target.value as 'numbers' | 'symbols')}>
                  <option value="numbers">Stitch numbers at colour changes</option>
                  <option value="symbols">Colour symbols</option>
                </select>
              </label>
              {size && (
                <p className="field-hint">
                  Finished size about <strong>{size.width.toFixed(1)} × {size.height.toFixed(1)} cm</strong>
                  {totalMetres > 0 && <>, ~{formatMetres(totalMetres)} of yarn</>}
                </p>
              )}
            </section>
          )}

          {imageUrl && (
            <section aria-label="How it's worked">
              <h2>How it's worked</h2>
              <label className="field-label">
                <span className="field-label-header">Technique</span>
                <select className="select-input" value={work.technique} onChange={e => updateWork({ technique: e.target.value as WorkSettings['technique'] })}>
                  <option value="rows">Rows (tapestry, graphgan)</option>
                  <option value="c2c">Corner to corner (C2C)</option>
                </select>
              </label>
              {work.technique === 'rows' ? (
                <>
                  <label className="field-label">
                    <span className="field-label-header">Rows go</span>
                    <select className="select-input" value={work.rowStyle} onChange={e => updateWork({ rowStyle: e.target.value as WorkSettings['rowStyle'] })}>
                      <option value="back-and-forth">Back and forth (turning)</option>
                      <option value="one-direction">One way (in the round, or cut yarn)</option>
                    </select>
                  </label>
                  <label className="field-label">
                    <span className="field-label-header">Row 1 starts on the</span>
                    <select className="select-input" value={work.startSide} onChange={e => updateWork({ startSide: e.target.value as WorkSettings['startSide'] })}>
                      <option value="right">Right (right-handed)</option>
                      <option value="left">Left (left-handed)</option>
                    </select>
                  </label>
                  {work.rowStyle === 'back-and-forth' && (
                    <label className="field-label">
                      <span className="field-label-header">Row 1 is the</span>
                      <select className="select-input" value={work.firstRowRS ? 'rs' : 'ws'} onChange={e => updateWork({ firstRowRS: e.target.value === 'rs' })}>
                        <option value="rs">Right side (RS)</option>
                        <option value="ws">Wrong side (WS)</option>
                      </select>
                    </label>
                  )}
                </>
              ) : (
                <label className="field-label">
                  <span className="field-label-header">Start corner</span>
                  <select className="select-input" value={work.corner} onChange={e => updateWork({ corner: e.target.value as Corner })}>
                    {CORNERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              )}
              <div className="field-pair">
                <label className="field-label">
                  <span className="field-label-header">First row no.</span>
                  {numberInput(work.firstRow, n => updateWork({ firstRow: Math.round(n) }), 'Number of the first row')}
                </label>
                {work.technique === 'rows' && (
                  <label className="field-label">
                    <span className="field-label-header">First stitch no.</span>
                    {numberInput(work.firstStitch, n => updateWork({ firstStitch: Math.round(n) }), 'Number of the first stitch in each row')}
                  </label>
                )}
              </div>
              <p className="field-hint">
                {work.technique === 'rows'
                  ? 'Rows are counted from the bottom. Stitch numbers count from where each row starts.'
                  : 'Each diagonal is a row. Odd rows head away from the start corner\'s bottom/top edge, even rows come back.'}
              </p>
            </section>
          )}

          {imageUrl && (
            <section aria-label="Gauge and yarn">
              <h2>Gauge &amp; yarn</h2>
              <p className="field-hint gap-below">From a 10 × 10 cm swatch. Sets the shape of the squares, the finished size and the yarn estimate.</p>
              <div className="field-pair">
                <label className="field-label">
                  <span className="field-label-header">{work.technique === 'c2c' ? 'Tiles' : 'Stitches'} / 10 cm</span>
                  {numberInput(gauge.stitches, n => updateGauge({ stitches: Math.max(1, n) }), 'Stitches per 10 cm', 1, 0.5)}
                </label>
                {work.technique === 'rows' && (
                  <label className="field-label">
                    <span className="field-label-header">Rows / 10 cm</span>
                    {numberInput(gauge.rows, n => updateGauge({ rows: Math.max(1, n) }), 'Rows per 10 cm', 1, 0.5)}
                  </label>
                )}
              </div>
              <label className="field-label">
                <span className="field-label-header">Yarn used by the swatch (m)</span>
                <input
                  type="number"
                  className="number-input"
                  min={0}
                  step={0.5}
                  placeholder="Optional"
                  value={gauge.swatchMetres ?? ''}
                  onChange={e => updateGauge({ swatchMetres: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) || null })}
                  aria-label="Metres of yarn used by a 10 by 10 cm swatch"
                />
              </label>
            </section>
          )}

          {pattern && area && (
            <section aria-label="Export">
              <h2>Export</h2>
              <button className="btn btn-secondary" onClick={savePattern} aria-label="Save pattern as SVG">
                Save chart (SVG)
              </button>
              <details className="print-options">
                <summary>Print / PDF</summary>
                <p className="field-hint gap-below">A4 pages with a colour key; big charts are split across pages. Pick "Save as PDF" in the print dialog.</p>
                <div className="field-pair">
                  <label className="field-label">
                    <span className="field-label-header">Rows from</span>
                    {numberInput(area.rowFrom, n => setArea({ rowFrom: n }), 'First row to print (1 is the bottom)', 1)}
                  </label>
                  <label className="field-label">
                    <span className="field-label-header">to</span>
                    {numberInput(area.rowTo, n => setArea({ rowTo: n }), 'Last row to print', 1)}
                  </label>
                </div>
                <div className="field-pair">
                  <label className="field-label">
                    <span className="field-label-header">Columns from</span>
                    {numberInput(area.colFrom, n => setArea({ colFrom: n }), 'First column to print (1 is the left)', 1)}
                  </label>
                  <label className="field-label">
                    <span className="field-label-header">to</span>
                    {numberInput(area.colTo, n => setArea({ colTo: n }), 'Last column to print', 1)}
                  </label>
                </div>
                <p className="field-hint gap-below">Rows count from the bottom, columns from the left. <button type="button" className="link-btn" onClick={() => setPrintArea(null)}>Whole chart</button></p>
                <label className="field-label">
                  <span className="field-label-header">Square size <span className="field-value">{printCell} mm</span></span>
                  <input type="range" min={3} max={10} value={printCell} onChange={e => setPrintCell(Number(e.target.value))} className="range-input" aria-label="Printed square size in millimetres" />
                </label>
                <label className="toggle-label"><input type="checkbox" checked={printColour} onChange={e => setPrintColour(e.target.checked)} /> In colour</label>
                <label className="toggle-label"><input type="checkbox" checked={printSymbols || !printColour} disabled={!printColour} onChange={e => setPrintSymbols(e.target.checked)} /> Symbols in squares</label>
                <label className="toggle-label"><input type="checkbox" checked={printInstructions} onChange={e => setPrintInstructions(e.target.checked)} /> Written instructions</label>
                <button className="btn btn-primary print-btn" onClick={print}>Print / save PDF</button>
              </details>
            </section>
          )}

          <ColourPalette palette={palette} onPaletteChange={setPalette} />
        </aside>

        <div className="canvas-area">
          {imageUrl ? (
            <div className="canvas-stack">
              {pattern && (
                <div className="view-tabs" role="tablist" aria-label="Pattern view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === 'chart'}
                    className={`view-tab${view === 'chart' ? ' view-tab--active' : ''}`}
                    onClick={() => setView('chart')}
                  >
                    Chart
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === 'instructions'}
                    className={`view-tab${view === 'instructions' ? ' view-tab--active' : ''}`}
                    onClick={() => setView('instructions')}
                  >
                    Instructions
                  </button>
                </div>
              )}
              {pattern && workRows.length > 0 && (
                <RowCounter work={work} rows={workRows} colourKey={key} progress={progress} onProgress={setProgress} />
              )}
              {view === 'instructions' && pattern ? (
                <Instructions
                  pattern={pattern}
                  work={work}
                  rows={workRows}
                  colourKey={key}
                  progress={progress}
                  onProgress={setProgress}
                  onToggleNoStitch={c => setNoStitch(list => (list.includes(c) ? list.filter(x => x !== c) : [...list, c]))}
                />
              ) : (
                <GridOverlay imageUrl={processedUrl ?? imageUrl} resetKey={project?.id ?? ''} />
              )}
            </div>
          ) : (
            <div className="canvas-placeholder" aria-label="Image preview area">
              <span aria-hidden="true" style={{ fontSize: '3rem' }}>🧶</span>
              <p>Upload an image to get started</p>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
