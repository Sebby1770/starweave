import { voyagerWorkspace } from './voyager.js'
import { surveyWorkspace } from './survey.js'
import { createOrrery } from './orrery.js'
import { createOrbit } from './orbit.js'
import { createCinema } from './cinema.js'
import { icon, decorate } from './icons.js'
import {
  initial,
  ideas,
  randomSeed,
  api,
  setArtwork,
  tile,
  clearTiles,
  readLibrary,
  storeLibrary,
  download,
  svgBlob,
  pngBlob,
  importPoster,
} from './engine.js'

const $ = (id) => document.getElementById(id)
const pressed = (id, value) => $(id).setAttribute('aria-pressed', String(value))
const label = (name) => name[0].toUpperCase() + name.slice(1).replaceAll('_', ' ')
const dialog = $('dialog'),
  content = $('content')
const history = [],
  future = []
let catalog,
  recipe,
  result,
  controller,
  timer,
  toastTimer,
  offset = 0
let library = readLibrary()
let zoom = 1,
  panX = 0,
  panY = 0,
  drag,
  audio,
  audioRequest
let expanded = false,
  selection = 0

decorate()

function alertUser(text) {
  clearTimeout(toastTimer)
  $('toast').textContent = text
  $('toast').hidden = false
  toastTimer = setTimeout(() => {
    $('toast').hidden = true
  }, 3800)
}

function report(error) {
  if (error.name === 'AbortError') return
  if (dialog.open) dialog.close()
  alertUser(error.message || 'Could not complete that action.')
}

function modal(title, html = '', wide = false) {
  selection++
  if (document.fullscreenElement) document.exitFullscreen()
  $('stage').classList.remove('focus')
  clearTiles(content)
  $('heading').textContent = title
  dialog.classList.toggle('wide', wide)
  content.innerHTML = html // Static markup only. User-provided strings go through textContent.
  if (!dialog.open) dialog.showModal()
  content.scrollTop = 0
}

$('close').onclick = () => dialog.close()
dialog.addEventListener('click', (event) => {
  if (event.target !== dialog) return
  const r = dialog.getBoundingClientRect()
  if (
    event.clientX < r.left ||
    event.clientX > r.right ||
    event.clientY < r.top ||
    event.clientY > r.bottom
  )
    dialog.close()
})
dialog.onclose = () => {
  if (dialog.open) return
  selection++
  clearTiles(content)
  pressed('library', false)
  pressed('studio', $('cinemaPage').hidden && $('orbitPage').hidden && $('systemPage').hidden && $('surveyPage').hidden && $('voyagerPage').hidden)
}

function busy(value) {
  for (const name of [
    'save',
    'export',
    'listen',
    'info',
    'play',
    'cinema',
    'orbit',
    'orrery',
    'survey',
    'voyager',
    'updateShot',
  ])
    $(name).disabled = value
  if (value) $('undo').disabled = $('redo').disabled = true
  $('mat').setAttribute('aria-busy', value)
}

function updateSaved() {
  const saved = library.some((entry) => entry.sha256 === result?.sha256)
  $('save').innerHTML = icon('save') + (saved ? '<span>Saved</span>' : '<span>Save</span>')
  $('save').setAttribute('aria-label', saved ? 'View saved poster' : 'Save to library')
  pressed('save', saved)
}

function finish(next) {
  result = next
  recipe = next.metadata.recipe
  $('name').textContent = recipe.seed
  $('poster').alt =
    recipe.seed + ' • ' + label(recipe.palette) + ' ' + recipe.style + ' space poster'
  $('poster').hidden = true
  setArtwork($('poster'), next.svg)
  $('poster').hidden = false
  $('loading').hidden = true
  $('dimensions').innerHTML = icon('screen') + recipe.width + ' × ' + recipe.height + ' px'
  document.title = recipe.seed + ' · Starweave Studio'
  busy(false)
  updateSaved()
  refresh()
  fit()
}

function refresh() {
  $('undo').disabled = !history.length
  $('redo').disabled = !future.length
  for (const key of ['seed', 'style', 'variant', 'stars', 'planets', 'title', 'caption']) {
    const input = $(key)
    if (input.type === 'range') {
      const max = key === 'stars' ? 2500 : 8
      input.max = Math.max(max, recipe[key])
    }
    if (input !== document.activeElement || key !== 'seed') input.value = recipe[key] ?? ''
  }
  $('starCount').value = recipe.stars
  $('planetCount').value = recipe.planets
  for (const key of ['stars', 'planets']) {
    const input = $(key)
    input.style.setProperty(
      '--amount',
      ((input.value - input.min) / (input.max - input.min)) * 100 + '%',
    )
  }
  const size = recipe.width + 'x' + recipe.height
  const isPreset = Array.from($('size').options).some((option) => option.value === size)
  $('size').value = isPreset ? size : 'custom'
  $('size').lastElementChild.textContent = isPreset
    ? 'Custom size…'
    : 'Custom · ' + size.replace('x', ' × ')
  $('stamp').checked = active('stamp')
  $('show_title').checked = active('title')
  $('lettering').hidden = !active('title')
  $('play').innerHTML = recipe.animate ? icon('stop') + 'Stop' : icon('play') + 'Animate'
  pressed('play', recipe.animate)
  palettes()
  layers()
}

// Commit only complete recipes to history. Abort stale work even if a transport
// cannot cancel Python mid-render, then guard against replies arriving out of order.
function change(patch, { move, delay = 0, ready = null } = {}) {
  selection++
  const previous = result.metadata.recipe
  const next = { ...recipe, ...patch }
  function commit(rendered) {
    if (move) {
      move.to.push(previous)
      move.from.pop()
    } else if (rendered.sha256 !== result.sha256) {
      if (history.length >= 80) history.shift()
      history.push(previous)
      future.length = 0
    }
    if (next.width * previous.height !== previous.width * next.height) endCompare()
    finish(rendered)
  }
  controller?.abort()
  clearTimeout(timer)
  stopAudio()
  recipe = next
  refresh()
  busy(true)
  if (ready) return commit(ready)
  controller = new AbortController()
  const { signal } = controller
  timer = setTimeout(async () => {
    const spinner = setTimeout(() => {
      $('loading').innerHTML = icon('loader') + 'Rendering…'
      $('loading').hidden = false
    }, 320)
    try {
      const rendered = await api('render', next, signal)
      if (!signal.aborted) commit(rendered)
    } catch (error) {
      if (signal.aborted) return
      finish(result)
      $('seed').value = previous.seed
      report(error)
    } finally {
      clearTimeout(spinner)
    }
  }, delay)
}

function travel(from, to) {
  if (!from.length) return
  $('seed').blur()
  change(from.at(-1), { move: { from, to } })
}

$('undo').onclick = () => travel(history, future)
$('redo').onclick = () => travel(future, history)

function palettes() {
  const priority = ['aurora', 'synthwave', 'ember', 'glacier', 'rose', 'midnight']
  const names = [...new Set([...priority, ...catalog.palettes.map((p) => p.name)])]
  const selected = recipe.palette
  if (!expanded && !priority.includes(selected)) names[5] = selected
  const swatches = $('palettes')
  const focus = document.activeElement?.dataset.palette
  swatches.replaceChildren()
  for (const name of names.slice(0, expanded ? undefined : 6)) {
    const palette = catalog.palettes.find((p) => p.name === name)
    const colors =
      recipe.style !== 'classic'
        ? palette[recipe.style]
        : [palette.background[0], ...palette.nebula.slice(0, 3), palette.stars[1]]
    const button = document.createElement('button')
    button.className = 'swatch'
    button.dataset.palette = name
    button.setAttribute('aria-pressed', String(name === selected))
    button.innerHTML =
      '<b>' + colors.map((hex) => '<i style="background:' + hex + '"></i>').join('') + '</b>'
    button.append(name === 'colorblind' ? 'Okabe–Ito' : label(name))
    button.onclick = () => change({ palette: name, theme: null })
    swatches.append(button)
    if (focus === name) button.focus({ preventScroll: true })
  }
  $('all').textContent = expanded ? 'Show less' : 'View all'
  $('all').setAttribute('aria-expanded', String(expanded))
}

$('all').onclick = () => {
  expanded = !expanded
  palettes()
}
$('seed').oninput = () => {
  const seed = $('seed').value
  if (seed.trim()) change({ seed, variant: 0 }, { delay: 320 })
}
$('seed').onblur = () => {
  if (!$('seed').value.trim()) $('seed').value = recipe.seed
}
$('seed').onkeydown = (event) => {
  if (event.key === 'Enter') $('seed').blur()
}
$('random').onclick = () => change({ seed: randomSeed(), variant: 0 })
$('style').onchange = () => {
  const style = $('style').value
  change({ style, layers: catalog.layers[style] })
}

for (const key of ['stars', 'planets', 'title', 'caption']) {
  $(key).oninput = (event) => {
    const input = event.target
    change(
      { [key]: input.type === 'range' ? input.valueAsNumber : input.value || null },
      { delay: input.type === 'range' ? 100 : 300 },
    )
  }
}

function setVariant(value) {
  if (Number.isInteger(value) && Math.abs(value) <= 2147483647) change({ variant: value })
  else $('variant').value = recipe.variant
}
$('variant').onchange = () => setVariant($('variant').valueAsNumber)
$('subtract').onclick = () => setVariant(recipe.variant - 1)
$('add').onclick = () => setVariant(recipe.variant + 1)
$('reset').onclick = () => change({ planets: initial.planets, stars: initial.stars, variant: 0 })
$('play').onclick = () => change({ animate: !recipe.animate })
for (const key of ['show_title', 'stamp']) {
  $(key).onchange = (event) => {
    const enabled = event.target.checked
    const include = key === 'show_title' ? ['title'] : ['stamp', 'fingerprint']
    const layers = [...recipe.layers]
    for (const name of include) if (enabled && !layers.includes(name)) layers.push(name)
    const patch = { [key]: enabled, layers }
    if (key === 'stamp' && !enabled) patch.fingerprint = false
    change(patch)
  }
}

$('size').onchange = (event) => {
  if (event.target.value === 'custom') return customSize()
  const [width, height] = event.target.value.split('x').map(Number)
  change({ width, height })
}

function customSize() {
  refresh()
  modal(
    'Canvas size',
    `<form id="sizing">
    <label>Width in pixels<input name="width" type="number" required min="128" max="8192"></label>
    <label>Height in pixels<input name="height" type="number" required min="128" max="8192"></label>
    <button class="primary">Apply size</button>
  </form>`,
  )
  const form = $('sizing')
  form.elements.width.value = recipe.width
  form.elements.height.value = recipe.height
  form.onsubmit = (event) => {
    event.preventDefault()
    dialog.close()
    change({ width: form.elements.width.valueAsNumber, height: form.elements.height.valueAsNumber })
  }
}
$('dimensions').onclick = $('custom').onclick = customSize

function tab(stack) {
  pressed('design', !stack)
  pressed('layers', stack)
  $('controls').hidden = stack
  $('stack').hidden = !stack
  $('panel').scrollTop = 0
  if (stack) layers()
}
$('design').onclick = () => tab(false)
$('layers').onclick = () => tab(true)
$('resetLayers').onclick = () => change({ layers: catalog.layers[recipe.style] })

function active(name) {
  if (!recipe.layers.includes(name)) return false
  if (name === 'title') return recipe.show_title
  if (name === 'stamp') return recipe.stamp
  if (name === 'fingerprint') return recipe.fingerprint || recipe.stamp
  return true
}

function layers() {
  if ($('stack').hidden) return
  const list = $('layerList')
  const focused = document.activeElement?.getAttribute('aria-label')
  list.replaceChildren()
  const order = [...recipe.layers].reverse()
  const hidden = catalog.layers[recipe.style].filter((name) => !order.includes(name))
  for (const name of [...order, ...hidden]) {
    const index = order.indexOf(name)
    const shown = active(name)
    const row = document.createElement('div')
    row.className = 'bar'
    const text = document.createElement('span')
    text.textContent = label(name)
    row.append(text)
    const actions = document.createElement('div')
    actions.className = 'row'
    for (const [action, step] of [
      ['Up', -1],
      ['Down', 1],
      ['Visibility', 0],
    ]) {
      const btn = document.createElement('button')
      btn.className = 'icon-only'
      btn.title = action + ' · ' + label(name)
      btn.setAttribute('aria-label', action + ' ' + name)
      btn.innerHTML = icon(step ? action.toLowerCase() : shown ? 'visible' : 'hidden')
      if (step) btn.disabled = !shown || !order[index + step]
      else btn.setAttribute('aria-pressed', String(shown))
      btn.onclick = () => {
        const next = [...order]
        const patch = {}
        if (step) [next[index], next[index + step]] = [next[index + step], next[index]]
        else if (shown) {
          next.splice(index, 1)
          if (name === 'title') patch.show_title = false
          if (name === 'stamp' || name === 'fingerprint') patch[name] = false
        } else {
          if (index >= 0) next.splice(index, 1)
          const defaults = catalog.layers[recipe.style]
          const below = next.findIndex((key) => defaults.indexOf(key) < defaults.indexOf(name))
          next.splice(below < 0 ? next.length : below, 0, name)
          if (name === 'title') patch.show_title = true
          if (name === 'stamp' || name === 'fingerprint') patch[name] = true
        }
        change({ ...patch, layers: next.reverse() })
      }
      actions.append(btn)
    }
    row.append(actions)
    list.append(row)
  }
  for (const btn of list.querySelectorAll('button')) {
    if (btn.getAttribute('aria-label') === focused) btn.focus({ preventScroll: true })
  }
}

function presets(step = 0) {
  const n = matchMedia('(max-width:1020px)').matches ? 3 : 5
  offset = (ideas.length + offset + step * n) % ideas.length
  clearTiles($('presets'))
  for (let i = 0; i < 5; i++) {
    const preset = ideas[(offset + i) % ideas.length]
    $('presets').append(
      tile(preset, () => {
        change({
          ...preset,
          layers: catalog.layers[preset.style],
          title: null,
          caption: null,
          stamp: false,
          fingerprint: false,
          theme: null,
          sector_stamp: false,
          minify: false,
        })
        $('stage').scrollIntoView({ block: 'nearest' })
      }),
    )
  }
}
$('prev').onclick = () => presets(-1)
$('next').onclick = () => presets(1)

// Canvas operations transform the preview only. The SVG's logical size never changes.
function position() {
  const comparing = !$('comparison').hidden
  zoom = comparing ? 1 : Math.max(1, Math.min(zoom, 4))
  const { width, height } = $('art').getBoundingClientRect()
  const maxX = (width * (zoom - 1)) / 2,
    maxY = (height * (zoom - 1)) / 2
  panX = Math.min(maxX, Math.max(-maxX, panX))
  panY = Math.min(maxY, Math.max(-maxY, panY))
  $('poster').style.transform = $('before').style.transform =
    'translate(' + panX + 'px,' + panY + 'px) scale(' + zoom + ')'
  $('poster').style.cursor = zoom > 1 ? 'grab' : ''
  $('poster').style.touchAction = zoom > 1 ? 'none' : ''
  $('zoomReset').textContent = zoom === 1 ? 'Fit' : zoom * 100 + '%'
  $('zoomOut').disabled = zoom === 1
  $('zoomIn').disabled = comparing || zoom === 4
}

function fit() {
  if (!result) return
  const { width, height } = result.metadata.recipe
  const scale = Math.min($('mat').clientWidth / width, $('mat').clientHeight / height)
  $('art').style.width = width * scale + 'px'
  $('art').style.height = height * scale + 'px'
  position()
}
new ResizeObserver(fit).observe($('mat'))
$('zoomOut').onclick = () => {
  zoom -= 0.25
  position()
}
$('zoomIn').onclick = () => {
  zoom += 0.25
  position()
}
$('zoomReset').onclick = () => {
  zoom = 1
  position()
}
$('poster').onpointerdown = (event) => {
  if (zoom <= 1) return
  $('poster').setPointerCapture(event.pointerId)
  drag = { x: event.clientX - panX, y: event.clientY - panY }
}
$('poster').onpointermove = (event) => {
  if (!drag) return
  panX = event.clientX - drag.x
  panY = event.clientY - drag.y
  position()
}
$('poster').onlostpointercapture = () => {
  drag = null
}
$('expand').onclick = async () => {
  if (document.fullscreenElement) return document.exitFullscreen()
  try {
    await $('stage').requestFullscreen()
  } catch {
    $('stage').classList.toggle('focus')
  }
}

function stopAudio() {
  audioRequest?.abort()
  audioRequest = null
  if (audio) {
    audio.pause()
    URL.revokeObjectURL(audio.src)
    audio = null
  }
  $('listen').innerHTML = icon('audio') + 'Listen'
  pressed('listen', false)
}

$('listen').onclick = async () => {
  if (audio || audioRequest) return stopAudio()
  audioRequest = new AbortController()
  const { signal } = audioRequest
  $('listen').innerHTML = icon('loader') + 'Scoring…'
  try {
    const sound = await api('audio', recipe, signal)
    if (signal.aborted) return
    audio = new Audio(URL.createObjectURL(sound))
    audio.onended = stopAudio
    await audio.play()
    if (signal.aborted) return
    $('listen').innerHTML = icon('stop') + 'Stop sound'
    pressed('listen', true)
  } catch (error) {
    if (!signal.aborted) {
      stopAudio()
      report(error)
    }
  }
}

function endCompare() {
  $('exitCompare').hidden = $('comparison').hidden = true
  setArtwork($('before'), null)
  position()
}
$('exitCompare').onclick = endCompare
$('split').oninput = () => $('comparison').style.setProperty('--split', $('split').value + '%')

function persist(next) {
  try {
    storeLibrary(next)
  } catch {
    alertUser('Browser storage is unavailable. Export a recipe to keep a copy.')
    return false
  }
  library = next
  updateSaved()
  return true
}

$('save').onclick = () => {
  if (library.some((item) => item.sha256 === result.sha256)) return showLibrary()
  if (persist([{ sha256: result.sha256, recipe: result.metadata.recipe }, ...library])) {
    alertUser('Saved to this browser’s library')
  }
}
window.addEventListener('storage', () => {
  library = readLibrary()
  updateSaved()
})

function showLibrary() {
  pressed('studio', false)
  pressed('library', true)
  modal(
    'Library',
    `<div class="bar">
    <p>Saved in this browser</p>
    <button class="bordered" id="import">${icon('upload')}Import</button>
  </div><div class="gallery" id="saved"></div>`,
    true,
  )
  $('import').onclick = () => $('file').click()
  if (!library.length) {
    $('saved').outerHTML =
      '<p>Save a poster in Studio or import a Starweave SVG or JSON recipe. Saved posters can be reopened and compared here.</p>'
  }
  for (const item of library) {
    const card = document.createElement('div')
    const preview = tile(item.recipe, async () => {
      const token = ++selection
      try {
        const ready = await api('render', item.recipe)
        if (token !== selection || !dialog.open) return
        dialog.close()
        endCompare()
        change(ready.metadata.recipe, { ready })
        if (ready.sha256 !== item.sha256) alertUser('This render differs from the saved version.')
      } catch (error) {
        report(error)
      }
    })
    const row = document.createElement('div')
    row.className = 'row'
    row.innerHTML = `<button>${icon('compare')}Compare</button>
      <button class="icon-only" aria-label="Remove from library">${icon('bins')}</button>`
    const [compare, remove] = row.children
    compare.disabled = !result || $('save').disabled || item.sha256 === result.sha256
    compare.onclick = async () => {
      const token = ++selection
      try {
        if (recipe.width * item.recipe.height !== item.recipe.width * recipe.height) {
          throw new Error('Compare two posters with the same aspect ratio.')
        }
        const other = await api('render', item.recipe)
        if (token !== selection || !dialog.open) return
        dialog.close()
        setArtwork($('before'), other.svg)
        $('before').alt = item.recipe.seed
        $('split').value = 50
        $('split').oninput()
        $('exitCompare').hidden = $('comparison').hidden = false
        position()
        $('exitCompare').textContent = item.recipe.seed.slice(0, 32) + ' · End comparison'
        $('split').focus()
      } catch (error) {
        report(error)
      }
    }
    remove.onclick = () => {
      remove.textContent = 'Remove?'
      remove.className = ''
      remove.onclick = () => {
        if (persist(library.filter((other) => other !== item))) showLibrary()
      }
    }
    card.append(preview, row)
    $('saved').append(card)
  }
}

$('library').onclick = showLibrary
const cinema = createCinema({
  getPoster: () => result.metadata.recipe,
  editPoster: async (shot) => {
    const ready = await api('render', shot)
    endCompare()
    tab(false)
    change(ready.metadata.recipe, { ready })
  },
  stopAudio,
  modal,
  action,
  report,
  alertUser,
})
const voyager = voyagerWorkspace(
  () => {
    survey.leave()
    orrery.leave()
    orbit.leave()
    cinema.leave()
    stopAudio()
    $('updateShot').hidden = true
  },
  (project) => orbit.open(project),
  (target) => survey.open(target),
)
const survey = surveyWorkspace(() => {
  voyager.leave()
  orrery.leave()
  orbit.leave()
  cinema.leave()
  stopAudio()
  $('updateShot').hidden = true
})
const orrery = createOrrery({
  defaults: () => catalog.system,
  enter: () => {
    voyager.leave()
    survey.leave()
    orbit.leave()
    cinema.leave()
    stopAudio()
    $('updateShot').hidden = true
  },
  visit: (planet) => orbit.open(planet),
  modal,
  action,
  report,
  alertUser,
})
const orbit = createOrbit({
  getPoster: () => result.metadata.recipe,
  defaults: () => catalog.orbit,
  enter: () => {
    voyager.leave()
    survey.leave()
    orrery.leave()
    cinema.leave()
    stopAudio()
    $('updateShot').hidden = true
  },
  modal,
  action,
  report,
  alertUser,
})
$('cinema').addEventListener(
  'click',
  () => {
    voyager.leave()
    survey.leave()
    orrery.leave()
    orbit.leave()
  },
  { capture: true },
)
$('studio').onclick = () => {
  voyager.leave()
  survey.leave()
  orrery.leave()
  orbit.leave()
  cinema.leave()
  tab(false)
  $('stage').scrollIntoView({ block: 'nearest' })
}
$('file').onchange = async () => {
  const file = $('file').files[0]
  if (!file) return
  $('file').value = ''
  try {
    const token = ++selection
    const ready = await importPoster(file)
    if (token !== selection) return
    dialog.close()
    endCompare()
    change(ready.metadata.recipe, { ready })
    alertUser(file.name.endsWith('.json') ? 'Recipe loaded' : 'Poster verified and loaded')
  } catch (error) {
    report(error)
  }
}

function action(title, hint, glyph, run) {
  const button = document.createElement('button')
  button.className = 'action'
  button.innerHTML = icon(glyph) + '<span></span>'
  button.lastChild.textContent = title
  const detail = document.createElement('small')
  detail.textContent = hint
  button.lastChild.append(detail)
  button.onclick = async () => {
    dialog.close()
    try {
      await run()
    } catch (error) {
      report(error)
    }
  }
  content.append(button)
}

$('export').onclick = () => {
  const current = result
  const options = current.metadata.recipe
  const size = options.width + ' × ' + options.height
  modal('Export poster')
  action(
    'SVG',
    (options.animate ? 'Animated' : 'Scalable') + ' vector with embedded recipe',
    'download',
    () => download(options, svgBlob(current.svg), 'svg'),
  )
  action('PNG', size + ' px · still image', 'image', async () =>
    download(options, await pngBlob(current), 'png'),
  )
  action('WAV', '12-second soundtrack · 44.1 kHz', 'audio', async () => {
    alertUser('Preparing audio…')
    download(options, await api('audio', options), 'wav')
    alertUser('Audio ready')
  })
  action('JSON recipe', 'Reopen in Studio or with the CLI', 'code', () =>
    download(
      options,
      new Blob([JSON.stringify(options, null, 2)], { type: 'application/json' }),
      'json',
    ),
  )
  action(
    'Copy Studio link',
    'Includes the seed and settings. The same Studio address must be reachable.',
    'link',
    async () => {
      const url = new URL(location.href)
      url.hash = 'recipe=' + encodeURIComponent(JSON.stringify(options))
      await navigator.clipboard.writeText(url.href)
      alertUser('Studio link copied')
    },
  )
  const note = document.createElement('p')
  note.textContent = 'SVG and JSON files contain your seed phrase.'
  content.append(note)
}

$('info').onclick = () => {
  const { metadata, sha256 } = result
  const world = metadata.world
  modal(
    'World details',
    '<h2 id="world"></h2><p id="myth"></p><dl id="details"></dl><p>SVG SHA-256</p><code id="hash"></code>',
  )
  $('world').textContent = world.name
  $('myth').textContent = world.myth
  $('hash').textContent = sha256
  for (const [key, value] of Object.entries({
    Seed: world.seed,
    Palette: label(world.palette),
    Mood: world.mood,
    Density: world.density,
    Brightness: world.brightness,
    Turbulence: world.turbulence,
    Generator: metadata.generator,
  })) {
    const dt = document.createElement('dt'),
      dd = document.createElement('dd')
    dt.textContent = key
    dd.textContent = value
    $('details').append(dt, dd)
  }
}

$('help').onclick = () => {
  modal(
    'Studio guide',
    `<p>Type any phrase to generate a sky. The same recipe and renderer version recreate the same SVG.</p>
    <ul>
      <li><strong>Design</strong> <br>Change the scene, palette or variant. Set a custom print size under Canvas.</li>
      <li><strong>Layers</strong><br>Move layers or hide them. Some Classic layers appear only for seeds with the corresponding feature.</li>
      <li><strong>Library</strong><br>Save an image, change your design, then compare from the library. Drag the divider to see each version.</li>
      <li><strong>Cinema</strong><br>Play the sample film or start a new one with your poster. Select a shot to edit its motion, text or timing. Click the waveform to seek.</li>
      <li><strong>Shortcuts</strong><br>R for a random seed, F for fullscreen, ⌘/Ctrl Z to undo, ⌘/Ctrl S to save.</li>
    </ul><p><a href="https://github.com/Sebby1770/starweave" target="_blank" rel="noopener noreferrer">Starweave on GitHub ↗</a></p>`,
  )
  action('Import a poster', 'Open a recipe or verify a Starweave SVG', 'upload', () =>
    $('file').click(),
  )
}

document.addEventListener('keydown', (event) => {
  if (
    dialog.open ||
    !result ||
    !$('cinemaPage').hidden ||
    !$('orbitPage').hidden ||
    !$('systemPage').hidden ||
    !$('surveyPage').hidden ||
    !$('voyagerPage').hidden
  )
    return
  const key = event.key.toLowerCase()
  const editing = event.target.matches('input,select')
  if (event.ctrlKey || event.metaKey) {
    if (key === 'z' && !editing) {
      event.preventDefault()
      $(event.shiftKey ? 'redo' : 'undo').click()
    }
    if (key === 's') {
      event.preventDefault()
      $('save').click()
    }
    return
  }
  if (editing && key !== 'escape') return
  if (key === 'r') $('random').click()
  if (key === 'f') $('expand').click()
  if (key === '?') $('help').click()
  if (key === 'escape') {
    $('stage').classList.remove('focus')
    endCompare()
  }
})

async function openLink() {
  if (!location.hash.startsWith('#recipe=')) return false
  try {
    const token = ++selection
    const data = JSON.parse(decodeURIComponent(location.hash.slice(8)))
    const ready = await api('render', data)
    if (token !== selection) return false
    if (result) change(ready.metadata.recipe, { ready })
    else finish(ready)
    return true
  } catch (error) {
    report(error)
    return false
  }
}

async function start() {
  $('controls').inert = true
  $('help').disabled = $('zoomIn').disabled = $('zoomOut').disabled = true
  $('layers').disabled = $('library').disabled = $('dimensions').disabled = true
  try {
    catalog = await api('catalog')
    if (!(await openLink())) finish(await api('render', initial))
    $('controls').inert = false
    $('help').disabled = false
    $('layers').disabled = $('library').disabled = $('dimensions').disabled = false
    // A link may arrive while another workspace holds the navigation lock.
    // Defer that link until the current render finishes, unless it changed.
    let deferred
    function openVoyagerLink() {
      const hash = location.hash
      if (!$('voyager').disabled) return voyager.open(hash.slice(9))
      deferred = new MutationObserver(() => {
        if ($('voyager').disabled) return
        deferred.disconnect()
        if (location.hash === hash) voyager.open(hash.slice(9))
      })
      deferred.observe($('voyager'), { attributes: true, attributeFilter: ['disabled'] })
    }
    function routeWorkspace() {
      deferred?.disconnect()
      if (location.hash === '#cinema') $('cinema').click()
      else if (location.hash === '#voyager' || location.hash.startsWith('#voyager?'))
        openVoyagerLink()
      else if (location.hash === '#survey') $('survey').click()
      else if (location.hash === '#orrery') $('orrery').click()
      else if (location.hash.startsWith('#orrery=')) {
        try {
          const data = decodeURIComponent(location.hash.slice(8))
          if (new TextEncoder().encode(data).length > 16384)
            throw new Error('System link is too large.')
          orrery.open(data)
        } catch (error) {
          report(error)
        }
      } else if (location.hash === '#orbit') $('orbit').click()
      else if (location.hash.startsWith('#orbit=')) {
        try {
          const data = decodeURIComponent(location.hash.slice(7))
          if (new TextEncoder().encode(data).length > 16384)
            throw new Error('Orbit link is too large.')
          orbit.open(data)
        } catch (error) {
          report(error)
        }
      } else if (location.hash.startsWith('#recipe=')) {
        voyager.leave()
        survey.leave()
        orrery.leave()
        orbit.leave()
        cinema.leave()
        openLink()
      }
    }
    window.addEventListener('hashchange', routeWorkspace)
    if (!location.hash.startsWith('#recipe=')) routeWorkspace()
    presets()
  } catch (error) {
    $('loading').innerHTML =
      'Studio could not start. <button class="link" id="retry">Retry</button>'
    $('retry').onclick = () => location.reload()
    report(error)
  }
}
start()
