// The client's logo on an enamel plate, drawn once into a canvas: the claw sets it into the
// back wall of the machine, Éclats shows it in the middle of the stage.

export function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`logo ${url}`))
    img.src = url
  })
}

// Enlarge a small bitmap in ~1.75x steps with high-quality smoothing (one big step blurs
// more), then apply a light unsharp mask to restore edge crispness.
export function upscaleSharp(img: HTMLImageElement, factor: number) {
  let src: HTMLCanvasElement | HTMLImageElement = img
  let w = img.width, h = img.height
  const tw = Math.round(img.width * factor), th = Math.round(img.height * factor)
  while (w < tw) {
    const nw = Math.min(tw, Math.round(w * 1.75)), nh = Math.min(th, Math.round(h * 1.75))
    const c = document.createElement('canvas')
    c.width = nw; c.height = nh
    const g = c.getContext('2d')!
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.drawImage(src, 0, 0, nw, nh)
    src = c; w = nw; h = nh
  }
  const out = src as HTMLCanvasElement
  const g = out.getContext('2d', { willReadFrequently: true })!
  const blurred = document.createElement('canvas')
  blurred.width = w; blurred.height = h
  const bg = blurred.getContext('2d', { willReadFrequently: true })!
  bg.filter = `blur(${(factor * 0.45).toFixed(2)}px)`
  bg.drawImage(out, 0, 0)
  const a = g.getImageData(0, 0, w, h), b = bg.getImageData(0, 0, w, h)
  const amount = 0.7
  for (let i = 0; i < a.data.length; i += 4) {
    for (let k = 0; k < 4; k++) {
      const v = a.data[i + k] + (a.data[i + k] - b.data[i + k]) * amount
      a.data[i + k] = v < 0 ? 0 : v > 255 ? 255 : v
    }
  }
  g.putImageData(a, 0, 0)
  return out
}

/** Logo bitmap at a texture-friendly size: small logos sharpened up, big ones brought down. */
function sized(img: HTMLImageElement) {
  const factor = Math.min(3, 2600 / Math.max(1, img.width, img.height * 2))
  if (factor > 1.05) return upscaleSharp(img, factor)
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.width * factor)); c.height = Math.max(1, Math.round(img.height * factor))
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, 0, 0, c.width, c.height)
  return c
}

const lum = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255

export interface LogoPlate {
  canvas: HTMLCanvasElement
  /** Light plate (dark logo, or a logo with its own light background). */
  light: boolean
}

/**
 * Light logos on transparency sit on ink enamel (their whites warmed to ivory), dark ones on
 * ivory enamel; a logo with its own background keeps it, extended to the plate's edges.
 * Engraved gold double hairline inset from the edge.
 */
export function logoPlate(img: HTMLImageElement): LogoPlate {
  const logo = sized(img)
  const lw = logo.width, lh = logo.height
  const lg = logo.getContext('2d', { willReadFrequently: true })!
  const px = lg.getImageData(0, 0, lw, lh)
  const d = px.data
  const at = (x: number, y: number) => (y * lw + x) * 4
  const corners = [at(0, 0), at(lw - 1, 0), at(0, lh - 1), at(lw - 1, lh - 1)]
  const opaque = corners.every(i => d[i + 3] > 250)

  let plate: string | [string, string]
  let light: boolean
  if (opaque) {
    const avg = [0, 1, 2].map(k => Math.round(corners.reduce((s, i) => s + d[i + k], 0) / 4))
    plate = `rgb(${avg.join(',')})`
    light = lum(avg[0], avg[1], avg[2]) > 0.55
  } else {
    let sum = 0, n = 0
    const step = Math.max(1, Math.floor(d.length / 4 / 40000)) * 4
    for (let i = 0; i < d.length; i += step) if (d[i + 3] > 128) { sum += lum(d[i], d[i + 1], d[i + 2]); n++ }
    light = n > 0 && sum / n < 0.5
    plate = light ? ['#FBF7EF', '#ECE2D1'] : ['#26231f', '#161412']
    if (!light) {
      // Pure white warmed to ivory so it sits with the cabinet.
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200) { d[i] = 246; d[i + 1] = 239; d[i + 2] = 226 }
      }
      lg.putImageData(px, 0, 0)
    }
  }

  const padY = Math.min(lh * 0.5, lw * 0.25)
  const padX = Math.max(lw * 0.15, padY)
  const c = document.createElement('canvas')
  c.width = Math.round(lw + padX * 2)
  c.height = Math.round(lh + padY * 2)
  const g = c.getContext('2d')!
  if (typeof plate === 'string') g.fillStyle = plate
  else {
    const enamel = g.createLinearGradient(0, 0, 0, c.height)
    enamel.addColorStop(0, plate[0])
    enamel.addColorStop(1, plate[1])
    g.fillStyle = enamel
  }
  g.fillRect(0, 0, c.width, c.height)
  g.imageSmoothingQuality = 'high'
  g.drawImage(logo, padX, padY)

  const side = Math.min(c.width, c.height)
  const inset = side * 0.1
  const gold = light ? '150, 112, 58' : '196, 160, 104'
  g.strokeStyle = `rgba(${gold}, 0.85)`
  g.lineWidth = Math.max(1.5, side * 0.008)
  g.strokeRect(inset, inset, c.width - inset * 2, c.height - inset * 2)
  g.strokeStyle = `rgba(${gold}, 0.35)`
  g.lineWidth = Math.max(1, side * 0.004)
  const inset2 = inset + side * 0.03
  g.strokeRect(inset2, inset2, c.width - inset2 * 2, c.height - inset2 * 2)
  return { canvas: c, light }
}
