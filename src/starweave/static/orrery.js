import { api, download, randomSeed } from './engine.js'
import { icon } from './icons.js'
import { generateFields } from './planet-fields.js'
import { createSoftwareGlobe } from './planet-cpu.js'
import { createOrreryArt } from './orrery-art.js'
import { createPlot } from './orrery-plot.js'
import { createOrreryView } from './orrery-view.js'
import { createPhotometer } from './orrery-observe.js'
import { dynamics } from './orrery-math.js'
import { canEncode, encodeFilm } from './video.js'

const $ = (id) => document.getElementById(id)
const key = 'starweave.orrery.v1'
const values = (options) =>
  options.map(([value, name]) => '<option value="' + value + '">' + name + '</option>').join('')
const numeric = (id, label, min, max) =>
  '<label>' +
  label +
  '<input id="' +
  id +
  '" type="number" required step="any" min="' +
  min +
  '" max="' +
  max +
  '"></label>'
const blankError = '<p class="long formError" role="alert" id="systemError" hidden></p>'
const climates = {
  ocean: [55, 48],
  forest: [32, 40],
  volcanic: [25, 27],
  desert: [7, 15],
  ice: [44, 45],
}
const snapshot = (p) => JSON.stringify(p)
const png = (canvas) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Unable to encode the image.')))),
  )

export function createOrrery({ enter, visit, defaults, modal, action, alertUser, report }) {
  const root = $('systemPage')
  let view,
    busy = false
  const past = [],
    future = []
  const active = () => !root.hidden
  const historyButtons = () => {
    $('systemUndo').disabled = !past.length
    $('systemRedo').disabled = !future.length
  }
  function store(data) {
    try {
      localStorage.setItem(key, snapshot(data))
      if (location.hash.startsWith('#orrery=')) history.replaceState(null, '', '#orrery')
    } catch {
      alertUser('Storage unavailable. Export System JSON to keep your changes.')
    }
  }
  function lock(value) {
    busy = value
    root.setAttribute('aria-busy', String(value))
    root.inert = $('systemTools').inert = value
    for (const name of ['studio', 'orbit', 'cinema', 'survey', 'voyager']) $(name).disabled = value
  }
  function render(data) {
    const title = data.seed + ' · Starweave Orrery'
    if (!view)
      view = createOrreryView(root, {
        icon,
        createPlot,
        createOrreryArt,
        createSoftwareGlobe,
        generateFields,
        dynamics,
        createPhotometer,
        store,
        edit,
        visit(p) {
          const [sea, clouds] = climates[p.biome]
          visit({ seed: p.name, biome: p.biome, rings: p.rings, sea, clouds })
        },
      })
    view.load(data)
    document.title = title
    historyButtons()
  }
  async function load(data, { record = true, save = true } = {}) {
    if (busy) return false
    lock(true)
    view?.pause()
    try {
      const next = await api('system', data)
      const previous = view?.current()
      if (record && previous && snapshot(previous) !== snapshot(next)) {
        past.push(previous)
        if (past.length > 50) past.shift()
        future.length = 0
      }
      render(next)
      if (save) store(next)
      return true
    } catch (error) {
      if ($('dialog').open && $('systemError')) {
        $('systemError').hidden = false
        $('systemError').textContent = error.message
      } else report(error)
      return false
    } finally {
      lock(false)
    }
  }
  async function open(data) {
    if (busy) return
    if (!active()) {
      enter()
      document.querySelector('main').hidden = $('posterTools').hidden = $('library').hidden = true
      root.hidden = $('systemTools').hidden = false
      document.body.classList.add('orrery-mode')
      $('studio').setAttribute('aria-pressed', 'false')
      $('orrery').setAttribute('aria-pressed', 'true')
      window.scrollTo(0, 0)
    }
    if (view && data === undefined) {
      view.show()
      document.title = view.current().seed + ' · Starweave Orrery'
      return
    }
    let draft
    if (data === undefined)
      try {
        draft = localStorage.getItem(key)
      } catch {}
    const ok = await load(data ?? draft ?? defaults(), {
      save: data === undefined && draft == null,
    })
    if (!ok && !view) {
      leave()
      if (draft != null) {
        modal(
          'Could not open this system',
          '<p>Your original draft is still saved in this browser. Download a copy before starting over.</p>',
        )
        action('Download original', 'Keep the unmodified project', 'download', () =>
          download({ seed: 'Orrery', variant: 'draft' }, new Blob([draft]), 'json'),
        )
        action('Replace with Solara', 'Start a new system', 'sun', async () => {
          await open(defaults())
          if (view) store(view.current())
        })
      }
    } else if (!ok && view) view.show()
  }
  function leave() {
    if (!active()) return
    view?.hide()
    root.hidden = $('systemTools').hidden = true
    document.body.classList.remove('orrery-mode')
    $('orrery').setAttribute('aria-pressed', 'false')
    $('studio').setAttribute('aria-pressed', 'true')
    document.querySelector('main').hidden = $('posterTools').hidden = $('library').hidden = false
    if (location.hash === '#orrery' || location.hash.startsWith('#orrery='))
      history.replaceState(null, '', location.pathname + location.search)
  }
  function travel(from, to) {
    if (!from.length || busy) return
    view.pause()
    to.push(view.current())
    const target = from.pop()
    render(target)
    store(target)
  }
  $('systemUndo').onclick = () => travel(past, future)
  $('systemRedo').onclick = () => travel(future, past)
  $('orrery').onclick = () => open()
  $('systemOpen').onclick = () => {
    view.pause()
    $('systemFile').click()
  }
  $('systemFile').onchange = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    try {
      if (file.size > 16384) throw new Error('Choose an Orrery project no larger than 16 KiB.')
      await load(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()))
    } catch (error) {
      report(error)
    }
  }
  $('systemShare').onclick = async () => {
    view.pause()
    const url = new URL(location.href)
    url.hash = 'orrery=' + encodeURIComponent(snapshot(view.current()))
    try {
      await navigator.clipboard.writeText(url.href)
      alertUser('System link copied · Includes the planets and simulation day')
    } catch {
      modal(
        'Copy system link',
        '<input id="systemURL" readonly aria-label="System link"><p>A localhost link needs Studio running on that device. Use Interactive system to share offline.</p>',
      )
      $('systemURL').value = url.href
      $('systemURL').select()
    }
  }
  async function commit(next) {
    if (await load(next)) $('dialog').close()
  }
  function edit(kind, project) {
    if (kind === 'star') {
      modal(
        'System settings',
        `<form class="osForm" id="starForm">
     <label class="long">System seed<div class="bar"><input id="systemSeed" type="text" maxlength="40" required><button type="button" class="bordered" aria-label="Random system seed" id="rollSeed">${icon('dice')}</button></div></label>
     <button type="button" class="bordered long" id="generateSystem">${icon('spark')}Generate new system from seed</button>
     <p class="long">Generate replaces the planets. Save settings keeps them and changes the star or simulation day.</p>
     <label>Star colour<select id="starColor">${values([
       ['gold', 'Gold'],
       ['red', 'Red'],
       ['blue', 'Blue'],
       ['white', 'White'],
     ])}</select></label>
     ${numeric('startDay', 'Simulation day', -1000000, 1000000)}
     ${numeric('starMass', 'Mass (solar)', 0.5, 2)}
     ${numeric('starSize', 'Radius (solar)', 0.5, 2)}
     ${blankError}<button class="primary long">Save settings</button></form>`,
      )
      $('systemSeed').value = project.seed
      $('starColor').value = project.star
      $('starMass').value = project.mass
      $('starSize').value = project.radius
      $('startDay').value = project.day
      $('rollSeed').onclick = () => {
        $('systemSeed').value = randomSeed()
      }
      $('generateSystem').onclick = () => commit({ seed: $('systemSeed').value.trim() })
      $('starForm').onsubmit = (e) => {
        e.preventDefault()
        commit({
          ...project,
          seed: $('systemSeed').value.trim(),
          star: $('starColor').value,
          mass: $('starMass').valueAsNumber,
          radius: $('starSize').valueAsNumber,
          day: $('startDay').valueAsNumber,
        })
      }
      return
    }
    const adding = kind === 'new',
      planets = project.planets.slice()
    const index = adding ? planets.length : project.selected
    let count = planets.length + 1
    while (planets.some((p) => p.name.toLowerCase() === 'world ' + count)) count++
    const p = planets[index] || {
      name: 'World ' + count,
      biome: 'ice',
      rings: false,
      radius: 2,
      axis: Math.min(10, Math.max(...planets.map((p) => p.axis)) * 1.4),
      eccentricity: 0.04,
      periapsis: 0,
      phase: 60,
      inclination: 0,
    }
    const fields = [
      ['worldRadius', 'Radius (Earth)', 0.2, 16, 'radius'],
      ['worldAxis', 'Semi-major axis (AU)', 0.05, 10, 'axis'],
      ['worldE', 'Eccentricity', 0, 0.5, 'eccentricity'],
      ['worldTilt', 'Tilt from edge-on (°)', -10, 10, 'inclination'],
      ['worldPeri', 'Periapsis angle (°)', 0, 360, 'periapsis'],
      ['worldPhase', 'Initial mean anomaly (°)', 0, 360, 'phase'],
    ]
    modal(
      adding ? 'Add planet' : 'Edit planet',
      `<form id="worldForm" class="osForm">
   <label>Planet name<input id="worldName" maxlength="22" required></label>
   <label>Biome<select id="worldBiome">${values(Object.keys(climates).map((v) => [v, v[0].toUpperCase() + v.slice(1)]))}</select></label>
   ${fields.map(([id, label, low, high]) => numeric(id, label, low, high)).join('')}
   <label class="check long">Planetary rings<input id="worldRings" type="checkbox"></label>
   <p class="long">A tilt of 0° gives a central transit. The name seeds the terrain in Orbit.</p>
   ${blankError}
   <div class="bar long"><button type="button" id="worldRemove" class="danger bordered">Remove</button><button id="worldSave" class="primary">${adding ? 'Add planet' : 'Save planet'}</button></div></form>`,
    )
    $('worldName').value = p.name
    $('worldBiome').value = p.biome
    $('worldRings').checked = p.rings
    for (const [id, , , , name] of fields) $(id).value = p[name]
    $('worldRemove').hidden = adding
    $('worldRemove').disabled = planets.length <= 2
    $('worldRemove').onclick = () =>
      commit({
        ...project,
        planets: planets.filter((_, i) => i !== index),
        selected: Math.min(index, planets.length - 2),
      })
    $('worldForm').onsubmit = (e) => {
      e.preventDefault()
      const next = {
        name: $('worldName').value.trim(),
        biome: $('worldBiome').value,
        rings: $('worldRings').checked,
      }
      for (const [id, , , , name] of fields) next[name] = $(id).valueAsNumber
      planets[index] = next
      commit({ ...project, planets, selected: index })
    }
  }
  function movie(options) {
    const dialog = $('encoding')
    const ctrl = new AbortController()
    $('cancelFilm').onclick = dialog.oncancel = () => ctrl.abort()
    $('encodingTitle').textContent = 'Rendering simulation'
    const progress = (value) => {
      $('percentage').value = Math.floor(100 * value) + '%'
      $('encodeProgress').value = value
    }
    progress(0)
    dialog.showModal()
    return encodeFilm({
      ...options,
      signal: ctrl.signal,
      onProgress: progress,
      draw(ctx, time) {
        view.render(ctx, options.width, options.height, time / options.seconds)
      },
    }).finally(() => {
      dialog.close()
      $('encodingTitle').textContent = 'Rendering film'
    })
  }
  $('systemExport').onclick = async () => {
    view.pause()
    const options = { width: 1280, height: 720, seconds: 10, fps: 24, sound: false }
    const encode = await canEncode(options)
    if (!active() || $('dialog').open || busy) return
    const project = view.current()
    const save = (blob, ext, variant = 'system') =>
      download({ seed: project.seed, variant }, blob, ext)
    modal('Export system')
    action(
      'Interactive system',
      'Explore the orbits and transit charts offline · HTML',
      'orrery',
      async () => save(await api('orrery', project), 'html'),
    )
    action('System portrait', 'Current view · 3840 × 2160 PNG', 'image', async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 3840
      canvas.height = 2160
      view.render(canvas.getContext('2d'), 3840, 2160)
      save(await png(canvas), 'png')
    })
    if (encode)
      action(
        'Simulation video',
        (view.isTransit() ? 'Stellar passage' : 'One orbit of the selected planet') +
          ' · 10s silent WebM · 720p',
        'film',
        async () => save(await movie(options), 'webm'),
      )
    else {
      const msg = document.createElement('p')
      msg.textContent = 'WebM needs compatible WebCodecs encoders on HTTPS or localhost.'
      $('content').append(msg)
    }
    action(
      'Light curve CSV',
      '501 samples around the selected planet’s next passage',
      'transit',
      async () => save(await api('curve', project), 'csv', 'curve'),
    )
    action('System JSON', 'All star, planet and orbital parameters · editable', 'code', () =>
      save(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), 'json'),
    )
  }
  document.addEventListener('keydown', (e) => {
    if (
      !active() ||
      busy ||
      !view ||
      $('dialog').open ||
      $('encoding').open ||
      e.target.matches('input,select')
    )
      return
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      $(e.shiftKey ? 'systemRedo' : 'systemUndo').click()
    } else if (
      e.code === 'Space' &&
      !e.defaultPrevented &&
      !e.target.matches('button:focus-visible')
    ) {
      e.preventDefault()
      $('systemPlay').click()
    }
  })
  return { open, leave }
}
