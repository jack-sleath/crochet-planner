import type { WorkSettings } from './pattern'

type RGB = [number, number, number]

function hexToRgb(hex: string): RGB {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ]
}

function colorDist(a: RGB, b: RGB): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
}

function nearestIndex(pixel: RGB, palette: RGB[]): number {
  let minDist = Infinity
  let idx = 0
  for (let i = 0; i < palette.length; i++) {
    const d = colorDist(pixel, palette[i])
    if (d < minDist) { minDist = d; idx = i }
  }
  return idx
}

function kMeans(pixels: RGB[], k: number): RGB[] {
  const clampedK = Math.min(k, pixels.length)

  const centroids: RGB[] = [[...pixels[Math.floor(Math.random() * pixels.length)]]]
  while (centroids.length < clampedK) {
    const dists = pixels.map(p => Math.min(...centroids.map(c => colorDist(p, c))))
    const total = dists.reduce((a, b) => a + b, 0)
    if (total === 0) {
      while (centroids.length < clampedK) centroids.push([...centroids[0]])
      break
    }
    let rand = Math.random() * total
    let chosen = pixels[pixels.length - 1]
    for (let i = 0; i < pixels.length; i++) {
      rand -= dists[i]
      if (rand <= 0) { chosen = pixels[i]; break }
    }
    centroids.push([...chosen])
  }

  for (let iter = 0; iter < 12; iter++) {
    const sums: [number, number, number, number][] = Array.from({ length: clampedK }, () => [0, 0, 0, 0])
    for (const p of pixels) {
      const i = nearestIndex(p, centroids)
      sums[i][0] += p[0]; sums[i][1] += p[1]; sums[i][2] += p[2]; sums[i][3]++
    }
    let changed = false
    for (let i = 0; i < clampedK; i++) {
      if (sums[i][3] > 0) {
        const next: RGB = [
          Math.round(sums[i][0] / sums[i][3]),
          Math.round(sums[i][1] / sums[i][3]),
          Math.round(sums[i][2] / sums[i][3]),
        ]
        if (colorDist(next, centroids[i]) > 0) changed = true
        centroids[i] = next
      }
    }
    if (!changed) break
  }

  return centroids
}

/** A colour-matched grid: one hex colour per cell, row-major from the top-left. */
export interface Pattern {
  cols: number
  rows: number
  cells: string[]
  width: number
  height: number
}

/** Shrinks the image to cols × rows and matches every cell to a palette colour. */
export function quantizeImage(
  imageUrl: string,
  cols: number,
  rows: number,
  maxColors: number,
  userPalette: string[] = [],
): Promise<Pattern> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = cols
      canvas.height = rows
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) { reject(new Error('Canvas context unavailable')); return }

      ctx.drawImage(img, 0, 0, cols, rows)
      const { data } = ctx.getImageData(0, 0, cols, rows)

      const pixels: RGB[] = []
      for (let i = 0; i < data.length; i += 4) {
        pixels.push([data[i], data[i + 1], data[i + 2]])
      }

      const palette = userPalette.length > 0
        ? userPalette.map(hexToRgb)
        : kMeans(pixels, maxColors)

      const cells = pixels.map(p => {
        const [r, g, b] = palette[nearestIndex(p, palette)]
        return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
      })

      resolve({ cols, rows, cells, width: img.naturalWidth, height: img.naturalHeight })
    }
    img.onerror = () => reject(new Error('Failed to load image'))
    img.src = imageUrl
  })
}

export interface RenderOptions {
  showGrid: boolean
  labels: 'numbers' | 'symbols'
  work: WorkSettings
  /** Row height relative to stitch width (from the gauge). */
  cellH: number
  /** Rows in working order, each with its cells in stitch order. */
  order: { cells: number[]; label: number }[]
  symbols: Map<string, string>
  /** Index of the row being worked (earlier rows are shaded as done), or null for no tracking. */
  progress: number | null
}

function textColour(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#000' : '#fff'
}

export function renderPatternSvg(pattern: Pattern, o: RenderOptions): string {
  const { cols, rows, cells, width } = pattern
  const ch = o.cellH
  const H = rows * ch
  const fmt = (n: number) => +n.toFixed(4)
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cols} ${fmt(H)}" width="${width}" height="${Math.round(width * H / cols)}" shape-rendering="crispEdges">`,
  ]

  // Pixel colour rects (run-length encoded per row)
  for (let row = 0; row < rows; row++) {
    let spanStart = 0
    let spanColor = cells[row * cols]
    for (let col = 1; col <= cols; col++) {
      const hex = col < cols ? cells[row * cols + col] : ''
      if (hex !== spanColor) {
        parts.push(`<rect x="${spanStart}" y="${fmt(row * ch)}" width="${col - spanStart}" height="${fmt(ch)}" fill="${spanColor}"/>`)
        spanStart = col
        spanColor = hex
      }
    }
  }

  // Progress: shade finished rows, outline the current one
  if (o.progress !== null && o.order.length) {
    const p = Math.min(o.progress, o.order.length)
    let shade = ''
    if (o.work.technique === 'rows') {
      if (p > 0) shade = `M0,${fmt((rows - p) * ch)}H${cols}V${fmt(H)}H0Z`
    } else {
      const fromRight = o.work.corner.endsWith('right')
      const fromBottom = o.work.corner.startsWith('bottom')
      for (let y = 0; y < rows; y++) {
        const dy = fromBottom ? rows - 1 - y : y
        const n = Math.max(0, Math.min(cols, p - dy))
        if (!n) continue
        const x0 = fromRight ? cols - n : 0
        shade += `M${x0},${fmt(y * ch)}h${n}v${fmt(ch)}h${-n}Z`
      }
    }
    if (shade) parts.push(`<path d="${shade}" fill="rgba(0,0,0,0.5)"/>`)
    if (p < o.order.length) {
      let outline = ''
      for (const i of o.order[p].cells) {
        outline += `M${i % cols},${fmt(Math.floor(i / cols) * ch)}h1v${fmt(ch)}h-1Z`
      }
      if (o.work.technique === 'rows') {
        const y = Math.floor(o.order[p].cells[0] / cols)
        outline = `M0,${fmt(y * ch)}h${cols}v${fmt(ch)}h${-cols}Z`
      }
      parts.push(`<path d="${outline}" fill="rgba(255,214,10,0.25)" stroke="#ffd60a" stroke-width="0.15" shape-rendering="geometricPrecision"/>`)
    }
  }

  if (o.showGrid) {
    // Grid lines — single path covering all cell boundaries
    let d = ''
    for (let col = 0; col <= cols; col++) d += `M${col},0V${fmt(H)}`
    for (let row = 0; row <= rows; row++) d += `M0,${fmt(row * ch)}H${cols}`
    parts.push(`<path d="${d}" stroke="rgba(255,255,255,0.65)" stroke-width="0.04" fill="none"/>`)
  }

  if (o.labels === 'symbols') {
    const size = fmt(0.6 * Math.min(1, ch))
    parts.push(`<g font-family="'Segoe UI Symbol','Apple Symbols','Noto Sans Symbols 2',system-ui,sans-serif" font-size="${size}" text-anchor="middle" dominant-baseline="central">`)
    for (let i = 0; i < cells.length; i++) {
      const sym = o.symbols.get(cells[i])
      if (!sym) continue
      parts.push(`<text x="${(i % cols) + 0.5}" y="${fmt((Math.floor(i / cols) + 0.5) * ch)}" fill="${textColour(cells[i])}">${sym}</text>`)
    }
    parts.push('</g>')
  } else if (o.showGrid) {
    parts.push(
      `<g font-family="system-ui,sans-serif" font-weight="bold" font-size="${fmt(0.38 * Math.min(1, ch * 1.3))}"` +
      ` text-anchor="middle" dominant-baseline="middle"` +
      ` stroke="rgba(0,0,0,0.55)" stroke-width="0.07" paint-order="stroke" fill="rgba(255,255,255,0.95)">`
    )
    const at = (i: number, n: number) =>
      parts.push(`<text x="${(i % cols) + 0.5}" y="${fmt((Math.floor(i / cols) + 0.5) * ch)}">${n}</text>`)
    if (o.work.technique === 'c2c') {
      // Row number on the first tile of each diagonal
      for (const r of o.order) at(r.cells[0], r.label)
    } else {
      // Stitch numbers on the first and last stitch of every colour run, counted from where the row starts
      for (const r of o.order) {
        const rc = r.cells
        for (let k = 0; k < rc.length; k++) {
          const c = cells[rc[k]]
          const first = k === 0 || cells[rc[k - 1]] !== c
          const last = k === rc.length - 1 || cells[rc[k + 1]] !== c
          if (first || last) at(rc[k], k + o.work.firstStitch)
        }
      }
      // Top + bottom stitch numbers when every row runs the same way
      if (o.work.rowStyle === 'one-direction' && o.order.length) {
        const rc = o.order[0].cells
        for (let k = 0; k < rc.length; k++) {
          const x = rc[k] % cols
          at(x, k + o.work.firstStitch)
          at((rows - 1) * cols + x, k + o.work.firstStitch)
        }
      }
    }
    parts.push('</g>')
  }

  parts.push('</svg>')
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(parts.join(''))}`
}
