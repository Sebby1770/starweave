import { api, download } from './engine.js'
import { mapTexture } from './orbit-map.js'
import { exportGlb } from './orbit-mesh.js'
import { makeSurface, flightAt, flightAudio } from './planet-flight.js'
import { canEncode, encodeFilm } from './video.js'

const $ = (id) => document.getElementById(id)
const png = (canvas) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create image.')))),
  )

async function capture(drivers, fields, w, h, run) {
  const { canvas, renderer } = makeSurface(drivers)
  try {
    canvas.width = w
    canvas.height = h
    renderer.setFields(fields)
    return await run(canvas, renderer)
  } finally {
    renderer.dispose()
    canvas.width = canvas.height = 0
  }
}

async function movie(project, fields, drivers, options) {
  const dialog = $('encoding')
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const progress = (v) => {
    $('percentage').value = Math.floor(100 * v) + '%'
    $('encodeProgress').value = v
  }
  progress(0)
  $('cancelFilm').onclick = dialog.oncancel = cancel
  $('encodingTitle').textContent = 'Rendering flight'
  dialog.showModal()
  try {
    return await capture(drivers, fields, options.width, options.height, (canvas, renderer) =>
      encodeFilm({
        ...options,
        signal: controller.signal,
        onProgress: progress,
        audio: flightAudio(project, drivers.score),
        draw(ctx, time) {
          renderer.draw(project, flightAt(project, time), time)
          ctx.drawImage(canvas, 0, 0)
        },
      }),
    )
  } finally {
    dialog.close()
    $('encodingTitle').textContent = 'Rendering film'
  }
}

export async function planetExports({ project, fields, drivers, modal, action, time }) {
  const save = (blob, extension, variant = 'orbit') =>
    download({ seed: project.seed, variant }, blob, extension)
  const options = {
    width: 1280,
    height: 720,
    fps: 24,
    sound: project.score !== 'silent',
    seconds: project.seconds * project.waypoints.length,
  }
  const supported = await canEncode(options)
  if ($('orbitPage').hidden || $('dialog').open) return
  modal('Export planet')
  action(
    'Interactive globe',
    'A single HTML file with the planet and flight · works offline',
    'globe',
    async () => save(await api('globe', project), 'html'),
  )
  if (supported) {
    action(
      'Flight video',
      options.seconds + 's · 1280 × 720 · 24 fps · WebM' + (options.sound ? ' · Stereo' : ''),
      'film',
      async () => save(await movie(project, fields, drivers, options), 'webm'),
    )
  } else {
    const hint = document.createElement('p')
    hint.textContent =
      'WebM export needs a browser with compatible WebCodecs encoders over HTTPS or localhost.'
    $('content').append(hint)
  }
  action('Planet portrait', '3840 × 2160 PNG · current view', 'image', async () => {
    const blob = await capture(drivers, fields, 3840, 2160, (canvas, renderer) => {
      renderer.draw(project, project.view, time)
      return png(canvas)
    })
    save(blob, 'png')
  })
  action('3D model', 'GLB · textured terrain mesh for 3D software', 'cube', async () =>
    save(await exportGlb(project, fields), 'glb'),
  )
  for (const relief of [false, true]) {
    action(
      relief ? 'Height map' : 'Surface map',
      fields.width +
        ' × ' +
        fields.height +
        ' PNG · ' +
        (relief ? 'grayscale elevation' : 'unlit color texture'),
      relief ? 'landscape' : 'map',
      async () => {
        save(await png(mapTexture(project, fields, relief)), 'png', relief ? 'height' : 'surface')
      },
    )
  }
  action('Planet JSON', 'Reopen the editable world and flight path', 'code', () =>
    save(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), 'json'),
  )
}
