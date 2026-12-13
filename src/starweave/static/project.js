// History holds recipes only. Large bitmaps and PCM data belong to the live cut.
import { api, initial } from './engine.js'
import { sizes, rasterize, score, timeline, painter } from './timeline.js'

const draftKey = 'starweave.cinema.v1'
export function sample() {
  return {
    version: 1,
    title: 'Afterglow',
    format: 'wide',
    score: 'ambient',
    shots: [
      { recipe: initial, seconds: 4, motion: 'push', transition: 'dissolve' },
      {
        recipe: {
          ...initial,
          style: 'tidal',
          seed: 'Halcyon',
          palette: 'glacier',
          stars: 820,
          planets: 2,
        },
        seconds: 4,
        motion: 'right',
        transition: 'fade',
      },
      {
        recipe: { ...initial, style: 'metropolis', seed: 'Neon Tide', palette: 'synthwave' },
        seconds: 4,
        motion: 'left',
        transition: 'dissolve',
      },
      {
        recipe: { ...initial, seed: 'Emberfall', palette: 'ember', stars: 800, planets: 1 },
        seconds: 4,
        motion: 'pull',
        transition: 'fade',
      },
    ],
  }
}

export function readDraft() {
  try {
    return localStorage.getItem(draftKey)
  } catch {
    return null
  }
}

function musicKey(project) {
  return JSON.stringify([
    project.score,
    project.shots.map(({ recipe, seconds }) => [
      recipe.seed,
      recipe.palette,
      recipe.variant,
      recipe.style,
      seconds,
    ]),
  ])
}

// Prepare all assets before replacing the visible project. A failed upload,
// unavailable renderer or failed image decode leaves the previous cut intact.
export async function prepare(data, current) {
  const project = await api('project', data)
  const [width, height] = sizes[project.format]
  const images = new Map()
  const scenes = []
  for (const { recipe } of project.shots) {
    const key = JSON.stringify([project.format, recipe])
    let scene = images.get(key) || current?.images.get(key)
    if (!scene) {
      const planes = await api('planes', { format: project.format, recipe })
      scene = await rasterize(planes, width, height)
    }
    images.set(key, scene)
    scenes.push(scene)
  }
  const music = musicKey(project)
  const audio = current?.music === music ? current.audio : score(project)
  return { project, scenes, images, audio, music, width, height, ...timeline(project) }
}

export function saveDraft(project) {
  try {
    localStorage.setItem(draftKey, JSON.stringify(project))
    return true
  } catch {
    return false
  }
}

// Re-rasterize the original vectors at delivery resolution. A dissolve is
// the only edit requiring two full-resolution shots in the same frame.
export function deliveryPainter(cut, settings, signal) {
  const { width, height } = settings
  if (width === cut.width && height === cut.height) return painter(cut.project, cut.scenes)
  const scenes = new Array(cut.shots.length)
  const paint = painter(cut.project, scenes)
  return async (ctx, time) => {
    const i = cut.indexAt(time)
    const last = cut.shots[i].transition === 'dissolve' && i + 1 < scenes.length ? i + 1 : i
    for (const [index, scene] of scenes.entries()) {
      if (!scene || (index >= i && index <= last)) continue
      for (const { bitmap } of scene) bitmap.width = bitmap.height = 0
      scenes[index] = null
    }
    for (let j = i; j <= last; j++) {
      if (scenes[j]) continue
      const planes = await api(
        'planes',
        { format: cut.project.format, recipe: cut.shots[j].recipe },
        signal,
      )
      scenes[j] = await rasterize(planes, width, height, signal)
    }
    paint(ctx, time)
  }
}

// PCM export retains the entire stereo mix, even where WebCodecs is unavailable.
export function soundtrack({ sampleRate, left, right }) {
  const bytes = left.length * 4
  const view = new DataView(new ArrayBuffer(44 + bytes))
  function ascii(at, s) {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i))
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + bytes, true)
  ascii(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, bytes, true)
  for (let i = 0; i < left.length; i++) {
    view.setInt16(44 + i * 4, Math.round(left[i] * 32767), true)
    view.setInt16(46 + i * 4, Math.round(right[i] * 32767), true)
  }
  return new Blob([view], { type: 'audio/wav' })
}
