import { request } from './transport.js'

export const initial = {
  seed: 'Vesper Ridge',
  style: 'frontier',
  width: 1600,
  height: 1000,
  variant: 0,
  palette: 'aurora',
  stars: 900,
  planets: 3,
  show_title: false,
  animate: false,
}

export const ideas = [
  ['Halcyon', 'glacier', 2, 'tidal'],
  ['Emberfall', 'ember', 1],
  ['Neon Tide', 'synthwave', 2, 'metropolis'],
  ['Astral Tide', 'midnight', 2],
  ['Moonrise', 'aurora', 3, 'tidal'],
  ['Twin Suns', 'rose', 2, 'metropolis'],
  ['Lost Signal', 'noir', 1],
  ['Elysium', 'verdant', 4],
  ['Kepler Drift', 'solar', 2],
  ['Northern Signal', 'aurora', 3, 'tidal'],
  ['Starfall', 'glacier', 1],
  ['Glass Harbor', 'aurora', 3, 'metropolis'],
  ['Velvet Horizon', 'midnight', 2],
  ['Blue Hour', 'synthwave', 2],
  ['Last Light', 'ember', 2, 'tidal'],
].map(([seed, palette, planets, style = 'frontier']) => ({
  ...initial,
  seed,
  palette,
  planets,
  style,
}))

export function randomSeed() {
  const pick = (words) => words[Math.floor(Math.random() * words.length)]
  return [
    pick(
      'Azure Quiet Velvet Hidden Pale Amber Silver Distant Crystal Astral Lost Indigo Nova Polar Opal Copper Echo Scarlet Lunar Cosmic Silent'.split(
        ' ',
      ),
    ),
    pick(
      'Basin Ridge Night Harbor Passage Dawn Signal Meridian Reach Tide Valley Archive Sea Falls Drift Summit Horizon Haven Moon Orbit'.split(
        ' ',
      ),
    ),
  ].join(' ')
}

export async function api(path, data, signal) {
  const response = await request('/api/' + path, data, signal)
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || 'Studio is unavailable. Please try again.')
  }
  return ['audio', 'film', 'globe', 'orrery', 'curve'].includes(path)
    ? response.blob()
    : response.json()
}

export const svgBlob = (svg) => new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })

export function setArtwork(img, svg) {
  if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src)
  if (svg) img.src = URL.createObjectURL(svgBlob(svg))
  else img.removeAttribute('src')
}

// Only render visible gallery tiles. Keep capacity free for the editor and audio.
const queue = []
let running = 0
const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    observer.unobserve(entry.target)
    queue.push(entry.target)
  }
  pump()
})

async function pump() {
  if (running >= 2) return
  while (queue.length && running < 2) {
    const img = queue.shift()
    if (!img.isConnected) continue
    running++
    api('render', img.recipe)
      .then(({ svg }) => {
        if (!img.isConnected) return
        setArtwork(img, svg)
        const url = img.src
        img.onload = img.onerror = () => URL.revokeObjectURL(url)
      })
      .catch(() => {
        img.alt = 'Preview unavailable'
      })
      .finally(() => {
        running--
        pump()
      })
  }
}

export function tile(recipe, onClick) {
  const button = document.createElement('button')
  button.className = 'tile'
  const img = document.createElement('img')
  img.alt = ''
  img.recipe = { ...recipe, animate: false }
  const label = document.createElement('span')
  label.textContent = recipe.seed
  button.append(img, label)
  button.onclick = onClick
  observer.observe(img)
  return button
}

export function clearTiles(parent) {
  for (const img of parent.querySelectorAll('img')) {
    observer.unobserve(img)
    setArtwork(img, null)
  }
  parent.replaceChildren()
}

const libraryKey = 'starweave.library.v1'
export function readLibrary() {
  try {
    const entries = JSON.parse(localStorage.getItem(libraryKey) || '[]')
    return Array.isArray(entries)
      ? entries.filter((item) => typeof item?.recipe?.seed === 'string')
      : []
  } catch {
    return []
  }
}

export function storeLibrary(entries) {
  localStorage.setItem(libraryKey, JSON.stringify(entries))
}

export function download(recipe, blob, extension) {
  const a = document.createElement('a')
  const stem = recipe.seed
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .slice(0, 48)
    .replace(/^-|-$/g, '')
  a.href = URL.createObjectURL(blob)
  a.download = (stem || 'Starweave') + '-' + recipe.variant + '.' + extension
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}

export async function pngBlob({ svg, metadata: { recipe } }) {
  if (recipe.width * recipe.height > 16_777_216) {
    throw new Error(
      'For PNG, reduce the canvas to 16 megapixels or less. SVG supports larger canvases.',
    )
  }
  // Rasterize a stationary frame for repeatable PNG composition.
  if (recipe.animate) svg = (await api('render', { ...recipe, animate: false })).svg
  const img = new Image()
  setArtwork(img, svg)
  try {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = recipe.width
    canvas.height = recipe.height
    canvas.getContext('2d').drawImage(img, 0, 0)
    return await new Promise((resolve, reject) =>
      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new Error('PNG export failed. Try a smaller canvas.'))
      }),
    )
  } finally {
    setArtwork(img, null)
  }
}

export async function importPoster(file) {
  if (file.size > 12 * 1024 * 1024) throw new Error('Choose a file smaller than 12 MB.')
  const source = await file.text()
  if (file.name.toLowerCase().endsWith('.json')) return api('render', JSON.parse(source))
  if (!source.startsWith('<?xml') || /<!DOCTYPE|<!ENTITY/i.test(source)) {
    throw new Error('Select an original Starweave SVG or a JSON recipe.')
  }
  // Read only the metadata. Never mount, execute or preview an imported SVG.
  const xml = new DOMParser().parseFromString(source, 'image/svg+xml')
  const params = xml.querySelector('metadata > starweave')?.getAttribute('data-params')
  if (!params || xml.querySelector('parsererror'))
    throw new Error('Missing or invalid Starweave metadata.')
  const { recipe } = JSON.parse(params)
  if (!recipe) throw new Error('No recipe found. Use the CLI to recover older posters.')
  const result = await api('render', recipe)
  if (result.svg !== source)
    throw new Error('SVG differs from replay. Check the file and renderer version.')
  return result
}
