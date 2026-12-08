import { useState, useEffect, useMemo } from 'react'
import { ImageUpload } from './components/ImageUpload'
import { GridOverlay } from './components/GridOverlay'
import { ColourPalette } from './components/ColourPalette'
import { Instructions } from './components/Instructions'
import { quantizeImage, renderPatternSvg, type Numbering, type Pattern } from './utils/imageProcessing'
import { useLocalStorage } from './hooks/useLocalStorage'
import './index.css'

export function App() {
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [aspectRatio, setAspectRatio] = useState<number | null>(null)
  const [gridSize, setGridSize] = useState(20)
  const [maxColors, setMaxColors] = useState(8)
  const [gridVisible, setGridVisible] = useState(true)
  const [pattern, setPattern] = useState<Pattern | null>(null)
  const [numbering, setNumbering] = useLocalStorage<Numbering>('crochet-numbering', 'left-to-right')
  const [view, setView] = useState<'chart' | 'instructions'>('chart')
  const [palette, setPalette] = useLocalStorage<string[]>('crochet-palette', [])

  const cols = gridSize
  const rows = aspectRatio
    ? Math.min(250, Math.max(5, Math.round(gridSize / aspectRatio)))
    : gridSize

  useEffect(() => {
    if (!imageUrl) { setAspectRatio(null); setPattern(null); return }
    const img = new Image()
    img.onload = () => setAspectRatio(img.naturalWidth / img.naturalHeight)
    img.src = imageUrl
  }, [imageUrl])

  useEffect(() => {
    if (!imageUrl || aspectRatio === null) { setPattern(null); return }
    let cancelled = false
    quantizeImage(imageUrl, cols, rows, maxColors, palette)
      .then((p) => { if (!cancelled) setPattern(p) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [imageUrl, aspectRatio, cols, rows, maxColors, palette])

  // Rendering is separate from colour matching, so changing the numbering or grid
  // toggle doesn't re-run k-means (which would shuffle the colours).
  const processedUrl = useMemo(
    () => (pattern ? renderPatternSvg(pattern, gridVisible, numbering) : null),
    [pattern, gridVisible, numbering],
  )

  function savePattern() {
    if (!processedUrl) return
    const a = document.createElement('a')
    a.href = processedUrl
    a.download = 'crochet-pattern.svg'
    a.click()
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>Crochet Planner</h1>
      </header>
      <main className="app-main">
        <aside className="sidebar" aria-label="Controls">
          <section aria-label="Image upload">
            <h2>Reference Image</h2>
            <ImageUpload onImageLoad={setImageUrl} imageUrl={imageUrl} />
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
              <label className="field-label numbering-field">
                <span className="field-label-header">Numbering</span>
                <select
                  className="select-input"
                  value={numbering}
                  onChange={(e) => setNumbering(e.target.value as Numbering)}
                  aria-label="How stitches are numbered along each row"
                >
                  <option value="left-to-right">Left to right</option>
                  <option value="back-and-forth">Back and forth tapestry</option>
                </select>
              </label>
              {numbering === 'back-and-forth' && (
                <p className="field-hint">
                  Row 1 is the bottom row. Odd rows are worked right to left, even rows left to right; stitch 1 is where each row starts.
                </p>
              )}
              {processedUrl && (
                <button
                  className="btn btn-secondary save-btn"
                  onClick={savePattern}
                  aria-label="Save pattern as SVG"
                >
                  Save pattern
                </button>
              )}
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
              {view === 'instructions' && pattern ? (
                <Instructions pattern={pattern} numbering={numbering} />
              ) : (
                <GridOverlay imageUrl={processedUrl ?? imageUrl} />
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
