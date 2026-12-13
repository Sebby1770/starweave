import { surfaceMap } from './planet-cpu.js'
import { interpolate } from './planet-flight.js'

export function mapTexture(project, fields, relief = false) {
  const { width, height, data } = fields
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const rgba = relief ? new Uint8ClampedArray(data.length) : surfaceMap(project, fields)
  if (relief)
    for (let i = 0; i < data.length; i += 4) {
      rgba[i] = rgba[i + 1] = rgba[i + 2] = data[i]
      rgba[i + 3] = 255
    }
  canvas.getContext('2d').putImageData(new ImageData(rgba, width, height), 0, 0)
  return canvas
}

// Equirectangular pixels represent less surface area near the poles.
export function waterFraction({ data, width, height }, sea) {
  let area = 0,
    water = 0
  const limit = (sea / 100) * 255
  for (let y = 0; y < height; y++) {
    const weight = Math.sin((Math.PI * (y + 0.5)) / height)
    area += weight * width
    let samples = 0
    for (let x = 0; x < width; x++) if (sea === 100 || data[(y * width + x) * 4] < limit) samples++
    water += weight * samples
  }
  return water / area
}

export function pointOnMap(canvas, event, zoom) {
  const rect = canvas.getBoundingClientRect()
  return {
    lon: ((event.clientX - rect.left) / rect.width) * 360 - 180,
    lat: 90 - ((event.clientY - rect.top) / rect.height) * 180,
    zoom,
  }
}

export function plotRoute(canvas, base, points, view, large = false) {
  const { width: w, height: h } = canvas
  const ctx = canvas.getContext('2d')
  ctx.drawImage(base, 0, 0, w, h)
  const viewport = canvas.getBoundingClientRect().width || w
  const k = w / viewport
  const position = (p) => [(p.lon / 360 + 0.5) * w, (0.5 - p.lat / 180) * h]
  ctx.lineWidth = k
  ctx.strokeStyle = '#fff2'
  ctx.beginPath()
  for (let i = 1; i < 12; i++) {
    ctx.moveTo((i * w) / 12, 0)
    ctx.lineTo((i * w) / 12, h)
    if (i < 6) {
      ctx.moveTo(0, (i * h) / 6)
      ctx.lineTo(w, (i * h) / 6)
    }
  }
  ctx.stroke()
  ctx.save()
  ctx.strokeStyle = '#f9f5ffcc'
  ctx.shadowColor = '#0b0b17'
  ctx.shadowBlur = 2 * k
  ctx.setLineDash([3 * k, 4 * k])
  ctx.beginPath()
  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length]
    let [x, y] = position(a)
    ctx.moveTo(x, y)
    for (let j = 1; j <= 72; j++) {
      const [u, v] = position(interpolate(a, b, j / 72))
      // Split at the date line instead of drawing a line across the map.
      if (Math.abs(u - x) > w / 2) {
        const delta = u > x ? -w : w
        ctx.lineTo(u + delta, v)
        ctx.moveTo(x - delta, y)
      }
      ctx.lineTo(u, v)
      x = u
      y = v
    }
  }
  ctx.stroke()
  ctx.restore()
  for (const [i, point] of points.entries()) {
    const [x, y] = position(point)
    ctx.fillStyle = '#d6beff'
    ctx.strokeStyle = '#2b1d47'
    ctx.beginPath()
    ctx.arc(x, y, (large ? 9 : 3.25) * k, 0, 2 * Math.PI)
    ctx.fill()
    ctx.stroke()
    if (large) {
      ctx.font = '600 ' + 11 * k + 'px system-ui'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#211433'
      ctx.fillText(String(i + 1), x, y)
    }
  }
  const [x, y] = position(view)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 1.65 * k
  ctx.beginPath()
  ctx.arc(x, y, (large ? 13 : 6) * k, 0, Math.PI * 2)
  ctx.stroke()
}

// False-colour ramps make the terrain channels legible at map scale. Height
// is an area-weighted percentile, so no physical altitude is implied.
const ramps = {
  height: [
    [14, 20, 62],
    [47, 99, 160],
    [69, 185, 187],
    [252, 213, 135],
    [255, 250, 237],
  ],
  moisture: [
    [82, 40, 65],
    [200, 99, 84],
    [249, 198, 127],
    [50, 185, 171],
    [8, 63, 113],
  ],
  lights: [
    [19, 21, 44],
    [127, 62, 64],
    [223, 110, 56],
    [255, 198, 104],
    [255, 251, 208],
  ],
}
const channel = { height: 0, moisture: 1, lights: 3 }
const submerged = (value, sea) => sea === 100 || value < (sea / 100) * 255

export function surveyMap({ data, width, height }, sea, mode) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  const output = ctx.createImageData(width, height)
  const stops = ramps[mode]
  const ramp = Array.from({ length: 256 }, (_, n) => {
    const x = (n / 255) * (stops.length - 1)
    const i = Math.min(Math.floor(x), stops.length - 2)
    return [...stops[i].map((c, k) => c + (stops[i + 1][k] - c) * (x - i)), 255]
  })
  const offset = channel[mode]
  const dark = [6, 10, 27, 255]
  for (let i = 0; i < data.length; i += 4) {
    const ocean = mode === 'lights' && submerged(data[i], sea)
    output.data.set(ocean ? dark : ramp[data[i + offset]], i)
  }
  ctx.putImageData(output, 0, 0)
  return canvas
}

export function measure({ data, width, height }, sea, mode, { lon, lat }) {
  const x = Math.floor(((lon + 180) / 360) * width) % width
  const y = Math.min(height - 1, Math.max(0, Math.floor(((90 - lat) / 180) * height)))
  const i = 4 * (x + y * width)
  const ocean = submerged(data[i], sea)
  if (mode === 'surface') return ocean ? 'Water' : 'Land'
  const sample = mode === 'lights' && ocean ? 0 : data[i + channel[mode]]
  return Math.round((sample / 255) * 100) + '%'
}
