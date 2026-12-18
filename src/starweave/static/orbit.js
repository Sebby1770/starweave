import { api, download, randomSeed } from './engine.js'
import { icon } from './icons.js'
import { score } from './timeline.js'
import { createFlight, camera } from './planet-flight.js'
import { createGlobe } from './planet-gl.js'
import { createSoftwareGlobe } from './planet-cpu.js'
import { generateFields } from './planet-fields.js'
import {
  mapTexture,
  plotRoute,
  pointOnMap,
  waterFraction,
  surveyMap,
  measure,
} from './orbit-map.js'
import { planetExports } from './orbit-export.js'

const drivers = { createGlobe, createSoftwareGlobe, score }
const $ = (id) => document.getElementById(id)
const pressed = (node, value) => node.setAttribute('aria-pressed', String(value))
const key = 'starweave.orbit.v1'
const clock = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
const title = (name) => name[0].toUpperCase() + name.slice(1)
const coordinates = ({ lat, lon }, places = 1) =>
  Math.abs(lat).toFixed(places) +
  '°' +
  (lat < 0 ? 'S' : 'N') +
  '  ' +
  Math.abs(lon).toFixed(places) +
  '°' +
  (lon < 0 ? 'W' : 'E')
const themes = {
  ocean: [55, 48],
  forest: [32, 40],
  desert: [7, 15],
  ice: [44, 45],
  volcanic: [25, 27],
}
const controls = [
  ['sea', 'Water level', 'water', 0, 100, '%'],
  ['clouds', 'Cloud cover', 'cloud', 0, 100, '%'],
  ['atmosphere', 'Atmosphere', 'atmosphere', 0, 100, '%'],
  ['light', 'Sun angle', 'sun', -180, 180, '°'],
  ['tilt', 'Axial tilt', 'tilt', -45, 45, '°'],
]
const percent = (input, value) => {
  input.value = value
  input.style.setProperty(
    '--amount',
    ((value - Number(input.min)) / (input.max - input.min)) * 100 + '%',
  )
}

// One worker per tab. Use the eagerly imported kernel when a browser cannot
// start module workers, including an already-loaded site taken offline.
function fieldGenerator() {
  let worker,
    token = 0
  const queue = new Map()
  try {
    worker = new Worker(new URL('./fields-worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: { id, fields, error } }) => {
      const task = queue.get(id)
      queue.delete(id)
      if (error) task.reject(new Error(error))
      else task.resolve(fields)
    }
    worker.onerror = (event) => {
      event.preventDefault()
      worker.terminate()
      worker = null
      for (const { fallback } of queue.values()) fallback()
      queue.clear()
    }
  } catch {
    worker = null
  }
  return (seed, width = 1024) =>
    new Promise((resolve, reject) => {
      const fallback = () =>
        setTimeout(() => {
          try {
            resolve(generateFields(seed, width))
          } catch (error) {
            reject(error)
          }
        }, 0)
      if (!worker) return fallback()
      const id = ++token
      queue.set(id, { resolve, reject, fallback })
      worker.postMessage({ id, seed, width })
    })
}

export function createOrbit({ modal, action, alertUser, report, getPoster, defaults, enter }) {
  const undo = [],
    redo = []
  const generate = fieldGenerator()
  const chips = new Map()
  let flight,
    project,
    fields,
    baseMap,
    surveyKey,
    workerBusy = false,
    atlas = false,
    selected = 0,
    lastMap = 0
  let layer = 'surface',
    layerMap,
    probe = null
  const active = () => !$('orbitPage').hidden
  function refreshHistory() {
    $('planetUndo').disabled = !undo.length
    $('planetRedo').disabled = !redo.length
  }
  function persist() {
    try {
      localStorage.setItem(key, JSON.stringify(project))
      // The incoming snapshot would otherwise replace edits on a reload.
      if (location.hash.startsWith('#orbit=')) window.history.replaceState(null, '', '#orbit')
    } catch {
      alertUser('Storage unavailable. Export Planet JSON to keep this flight.')
    }
  }
  function position(view) {
    project = { ...project, view: camera(view) }
    persist()
  }

  function update({ view, time, mode, muted, software }) {
    if (!active()) return
    readPosition(probe || view)
    $('planetScale').textContent = Math.round(view.zoom * 100) + '%'
    $('planetIn').disabled = view.zoom >= 4
    $('planetOut').disabled = view.zoom <= 0.5
    $('globeSurface').dataset.renderer = software ? 'software' : 'webgl2'
    pressed($('orbitSpin'), mode === 'spin')
    const playing = mode === 'flight'
    const playLabel = playing ? 'Pause flight' : 'Play flight'
    if ($('flightPlay').getAttribute('aria-label') !== playLabel) {
      $('flightPlay').innerHTML = icon(playing ? 'pause' : 'play')
      $('flightPlay').setAttribute('aria-label', playLabel)
    }
    const muteLabel = muted ? 'Unmute flight' : 'Mute flight'
    if ($('flightMute').getAttribute('aria-label') !== muteLabel) {
      $('flightMute').innerHTML = icon(muted ? 'silent' : 'volume')
      $('flightMute').setAttribute('aria-label', muteLabel)
      $('flightMute').title = muteLabel
    }
    $('flightTime').textContent = clock(time)
    percent($('routeSeek'), time)
    const index = Math.floor(time / project.seconds) % project.waypoints.length
    if (index !== selected) {
      selected = index
      for (const [i, node] of [...$('destinations').children].entries()) {
        node.classList.toggle('active', i === selected)
        if (i === selected && playing)
          node.scrollIntoView({ behavior: 'instant', inline: 'nearest', block: 'nearest' })
      }
    }
    if (baseMap && (mode === 'idle' || performance.now() - lastMap > 80)) {
      plotRoute($('miniCanvas'), baseMap, project.waypoints, view)
      if (atlas) plotRoute($('flatMap'), layerMap, project.waypoints, view, true)
      lastMap = performance.now()
    }
  }

  function miniature(canvas, world, view, transparent = false) {
    const painter = createSoftwareGlobe(canvas)
    painter.setFields(fields)
    painter.draw(world, view, 0, false, transparent)
    painter.dispose()
  }
  function readPosition(point) {
    $('position').textContent = coordinates(point)
    if (atlas) $('mapSample').textContent = measure(fields, project.sea, layer, point)
  }
  function setLayer(mode) {
    layer = mode
    layerMap = layer === 'surface' ? baseMap : surveyMap(fields, project.sea, layer)
    for (const node of $('mapLayers').children) pressed(node, node.dataset.layer === layer)
  }
  for (const node of $('mapLayers').children)
    node.onclick = () => {
      setLayer(node.dataset.layer)
      update(flight.state())
    }
  $('flatMap').onpointermove = (e) => {
    if (e.pointerType === 'touch') return
    probe = pointOnMap(e.currentTarget, e, 1)
    readPosition(probe)
  }
  $('flatMap').onpointerleave = () => {
    probe = null
    if (project) readPosition(flight.state().view)
  }
  $('flatMap').onkeydown = (e) => {
    const step = e.shiftKey ? 10 : 1
    const d = {
      ArrowRight: [step, 0],
      ArrowLeft: [-step, 0],
      ArrowDown: [0, -step],
      ArrowUp: [0, step],
    }[e.key]
    if (!d) return
    e.preventDefault()
    probe = null
    const v = flight.state().view
    flight.jump({ ...v, lon: v.lon + d[0], lat: v.lat + d[1] }, 0, false)
  }
  function selectMap(value) {
    atlas = value
    probe = null
    $('mapSample').hidden = $('mapLayers').hidden = !atlas
    $('globeNavigation').hidden = atlas
    $('outerSpace').classList.toggle('mapping', atlas)
    $('atlas').hidden = !atlas
    $('globeSurface').inert = atlas
    pressed($('globeMode'), !atlas)
    pressed($('mapMode'), atlas)
    if (project) update(flight.state())
  }
  function drawMap() {
    const id = JSON.stringify([project.seed, project.biome, project.sea])
    if (surveyKey === id) return
    surveyKey = id
    baseMap = mapTexture(project, fields)
    setLayer(layer)
    const fraction = waterFraction(fields, project.sea)
    $('waterCoverage').textContent = (fraction * 100).toFixed(1) + '% water'
    $('landCoverage').textContent = ((1 - fraction) * 100).toFixed(1) + '% land'
  }
  function display() {
    document.title = project.seed + ' · Starweave Orbit'
    $('globeTitle').textContent = project.seed
    $('planetSubtitle').textContent = title(project.biome) + ' world'
    $('worldSeed').value = project.seed
    for (const [biome, node] of chips) {
      pressed(node, biome === project.biome)
      const [sea, clouds] = themes[biome]
      miniature(
        node.firstChild,
        { ...project, biome, sea, clouds, atmosphere: 35, rings: false, light: -32, tilt: -15 },
        { lon: 18, lat: 8, zoom: 1.34 },
        true,
      )
    }
    for (const [name, , , , , unit] of controls) {
      percent($(name), project[name])
      $(name + 'Value').value = project[name] + unit
    }
    $('planetRings').checked = project.rings
    const count = project.waypoints.length
    $('appendStop').disabled = count === 8
    $('flightMute').disabled = project.score === 'silent'
    $('routeSeek').max = count * project.seconds
    $('routeSummary').textContent = count + ' views · ' + count * project.seconds + 's'
    $('flightEnd').textContent = clock(count * project.seconds)
    drawMap()
    drawRoute()
    refreshHistory()
    flight.load(project, fields)
  }
  function lock(value) {
    workerBusy = value
    $('planetWait').hidden = !value
    $('orbitPage').setAttribute('aria-busy', value)
    $('planetPanel').inert = $('route').inert = $('orbitTools').inert = value
    $('outerSpace').inert = value
    $('voyager').disabled = $('survey').disabled = $('orrery').disabled = $('cinema').disabled = $('studio').disabled = value
  }

  async function load(data, { travel = null, save = true, record = true } = {}) {
    if (workerBusy) return false
    lock(true)
    flight.pause()
    try {
      const next = await api('orbit', data)
      const texture = next.seed === project?.seed ? fields : await generate(next.seed)
      if (project) {
        if (travel) {
          travel.from.pop()
          travel.to.push(project)
        } else if (record && JSON.stringify(next) !== JSON.stringify(project)) {
          undo.push(project)
          if (undo.length > 60) undo.shift()
          redo.length = 0
        }
      }
      fields = texture
      project = next
      display()
      if (save) persist()
      return true
    } catch (error) {
      if (project) display()
      report(error)
      return false
    } finally {
      lock(false)
    }
  }
  const edit = (patch) => load({ ...project, ...patch })
  const travel = (from, to) => from.length && load(from.at(-1), { travel: { from, to } })
  $('planetUndo').onclick = () => travel(undo, redo)
  $('planetRedo').onclick = () => travel(redo, undo)

  async function open(input) {
    if (workerBusy) return
    if (!active()) {
      enter()
      document.querySelector('main').hidden = $('posterTools').hidden = $('library').hidden = true
      $('orbitPage').hidden = $('orbitTools').hidden = false
      document.body.classList.add('orbit-mode')
      pressed($('studio'), false)
      pressed($('orbit'), true)
      if (!flight) flight = createFlight($('globeSurface'), drivers, update, position)
      flight.resume()
      window.scrollTo(0, 0)
    }
    let draft
    if (!project && input === undefined) {
      try {
        draft = localStorage.getItem(key)
      } catch {}
    }
    if (input !== undefined || !project) {
      const ok = await load(input ?? draft ?? defaults(), {
        save: input === undefined && draft == null,
      })
      if (!ok && !project) {
        leave()
        if (draft != null) {
          modal(
            'Could not open this planet',
            '<p>Your draft is still in this browser. You can keep a copy before starting over.</p>',
          )
          action('Download original', 'Preserve the unmodified data', 'download', () =>
            download({ seed: 'Orbit', variant: 'draft' }, new Blob([draft]), 'json'),
          )
          action('Replace with Aurelia', 'Start with a fresh project', 'globe', async () => {
            await open(defaults())
            if (project) persist()
          })
        }
      }
    } else {
      document.title = project.seed + ' · Starweave Orbit'
      update(flight.state())
    }
  }
  function leave() {
    if (!active()) return
    flight.suspend()
    $('orbitPage').hidden = $('orbitTools').hidden = true
    document.querySelector('main').hidden = $('posterTools').hidden = $('library').hidden = false
    document.body.classList.remove('orbit-mode')
    pressed($('orbit'), false)
    pressed($('studio'), true)
    document.title = getPoster().seed + ' · Starweave Studio'
    if (location.hash === '#orbit' || location.hash.startsWith('#orbit='))
      window.history.replaceState(null, '', location.pathname + location.search)
  }
  $('orbit').onclick = () => open()
  $('newWorld').onclick = () => edit({ seed: randomSeed() })
  $('usePoster').onclick = () => edit({ seed: getPoster().seed })
  $('worldSeed').onchange = () => edit({ seed: $('worldSeed').value.trim() })
  $('worldSeed').onkeydown = (e) => {
    if (e.key === 'Enter') e.target.blur()
  }
  $('climateReset').onclick = () => {
    const { atmosphere, light, tilt, rings } = defaults()
    const [sea, clouds] = themes[project.biome]
    edit({ sea, clouds, atmosphere, light, tilt, rings })
  }
  for (const [biome, [sea, clouds]] of Object.entries(themes)) {
    const button = document.createElement('button')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 96
    button.append(canvas, title(biome))
    button.onclick = () => edit({ biome, sea, clouds })
    chips.set(biome, button)
    $('biomes').append(button)
  }
  for (const [name, label, glyph, min, max, unit] of controls) {
    const row = document.createElement('div')
    row.className = 'bar'
    row.innerHTML =
      '<label class="row" for="' +
      name +
      '">' +
      icon(glyph) +
      label +
      '</label><output id="' +
      name +
      'Value" for="' +
      name +
      '"></output>'
    const input = document.createElement('input')
    Object.assign(input, { type: 'range', min, max, id: name })
    $('sliders').append(row, input)
    let scheduled
    input.oninput = () => {
      const value = input.valueAsNumber
      percent(input, value)
      $(name + 'Value').value = value + unit
      cancelAnimationFrame(scheduled)
      scheduled = requestAnimationFrame(() => flight.load({ ...project, [name]: value }, fields))
    }
    input.onchange = () => {
      cancelAnimationFrame(scheduled)
      edit({ [name]: input.valueAsNumber })
    }
  }
  $('planetRings').onchange = (e) => edit({ rings: e.target.checked })
  $('mapMode').onclick = () => selectMap(true)
  $('showAtlas').onclick = () => {
    selectMap(true)
    $('outerSpace').scrollIntoView({ block: 'nearest' })
  }
  $('globeMode').onclick = () => selectMap(false)
  for (const canvas of [$('miniCanvas'), $('flatMap')])
    canvas.onclick = (e) => {
      flight.jump(pointOnMap(canvas, e, flight.state().view.zoom))
    }
  $('orbitSpin').onclick = () => flight.spin()
  $('planetIn').onclick = () => flight.zoom(1.2)
  $('planetOut').onclick = () => flight.zoom(1 / 1.2)
  $('planetScale').onclick = () => flight.jump({ ...flight.state().view, zoom: 1 })
  $('planetReset').onclick = () => flight.jump(defaults().view)
  $('fullOrbit').hidden = !document.fullscreenEnabled
  $('fullOrbit').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await $('outerSpace').requestFullscreen()
    } catch (error) {
      report(error)
    }
  }
  $('flightPlay').onclick = () => flight.play()
  $('flightMute').onclick = () => flight.mute()
  $('routeSeek').oninput = (e) => flight.seek(e.target.valueAsNumber)
  $('planetHelp').onclick = () => {
    flight.pause()
    modal(
      'Orbit guide',
      '<p>Drag the globe or use the arrow keys to look around. Scroll, pinch or press + and − to zoom. Click a location on the surface map to centre it.</p><p>Choose <strong>Add view</strong> to place your camera on the flight path. Drag views to reorder them or use their menus to edit coordinates and names. A flight returns to its first view.</p><p>The map measures land and water by surface area. Point or use arrow keys to inspect the elevation percentile, relative moisture or light intensity. Hold Shift for ten-degree steps. A shared link contains the seed and flight path. Export a JSON file for a permanent copy.</p>',
    )
  }

  function drawRoute() {
    const list = $('destinations')
    list.replaceChildren()
    selected = -1
    let drag = null
    for (const [i, p] of project.waypoints.entries()) {
      const card = document.createElement('div')
      card.className = 'waypoint'
      const move = document.createElement('button')
      const image = document.createElement('canvas')
      image.width = 206
      image.height = 144
      miniature(image, project, p)
      const name = document.createElement('span')
      const heading = document.createElement('b')
      heading.textContent = p.name
      const detail = document.createElement('small')
      detail.textContent = coordinates(p, 0)
      name.append(heading, detail)
      move.append(image, name)
      move.onclick = () => flight.jump(p, i * project.seconds)
      move.setAttribute('aria-label', 'Go to ' + p.name)
      move.title = 'Go to ' + p.name + ' · Drag to reorder'
      move.draggable = true
      move.ondragstart = (e) => {
        drag = i
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', String(i))
      }
      move.ondragend = () => {
        drag = null
      }
      card.ondragover = (e) => {
        if (drag === null || drag === i) return
        e.preventDefault()
        card.classList.add('target')
      }
      card.ondragleave = () => card.classList.remove('target')
      card.ondrop = (e) => {
        e.preventDefault()
        card.classList.remove('target')
        if (drag !== null && drag !== i) reorder(drag, i)
      }
      const menu = document.createElement('button')
      menu.className = 'icon-only'
      menu.innerHTML = icon('more')
      menu.setAttribute('aria-label', 'Edit view ' + (i + 1))
      menu.title = 'Edit view'
      menu.onclick = () => waypoint(i)
      card.append(move, menu)
      list.append(card)
    }
  }

  async function changeRoute(waypoints, index) {
    if (await edit({ waypoints, view: camera(waypoints[index]) })) {
      flight.seek(index * project.seconds)
      $('destinations').children[index].scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }
  function reorder(from, to) {
    const points = project.waypoints.slice()
    points.splice(to, 0, ...points.splice(from, 1))
    changeRoute(points, to)
  }
  function waypoint(i) {
    flight.pause()
    const points = project.waypoints.slice()
    const point = points[i]
    const view = point || flight.state().view
    modal(
      point ? 'Edit view' : 'Add view',
      '<form id="waypointEditor"><label for="placeName">View name</label><input id="placeName" required maxlength="32" /><div id="stopNumbers"><div><label for="lat">Latitude</label><input type="number" min="-90" max="90" step="any" id="lat" required /></div><div><label for="lon">Longitude</label><input type="number" min="-180" max="180" step="any" id="lon" required /></div><div><label for="zoom">Zoom</label><input type="number" min="0.5" max="4" step="any" id="zoom" required /></div></div><div class="bar" id="changeOrder"><button id="moveBack" type="button" class="bordered">Earlier</button><button id="moveForward" type="button" class="bordered">Later</button><button type="button" id="removeStop">Remove</button></div><button id="orbitSaveView" class="primary">Save view</button></form>',
    )
    $('placeName').value = point?.name || 'View ' + (i + 1)
    $('placeName').select()
    for (const k of ['lat', 'lon', 'zoom']) $(k).value = Number(view[k].toFixed(4))
    $('changeOrder').hidden = !point
    $('moveBack').disabled = i === 0
    $('moveForward').disabled = i >= points.length - 1
    $('removeStop').disabled = points.length === 2
    $('moveBack').onclick = () => {
      $('dialog').close()
      reorder(i, i - 1)
    }
    $('moveForward').onclick = () => {
      $('dialog').close()
      reorder(i, i + 1)
    }
    $('removeStop').onclick = () => {
      $('dialog').close()
      points.splice(i, 1)
      changeRoute(points, Math.min(i, points.length - 1))
    }
    $('waypointEditor').onsubmit = (e) => {
      e.preventDefault()
      const name = $('placeName').value.trim()
      if (!name) return
      points[i] = {
        name,
        lat: $('lat').valueAsNumber,
        lon: $('lon').valueAsNumber,
        zoom: $('zoom').valueAsNumber,
      }
      $('dialog').close()
      changeRoute(points, i)
    }
  }
  $('appendStop').onclick = () => waypoint(project.waypoints.length)
  $('tripOptions').onclick = () => {
    flight.pause()
    modal(
      'Flight settings',
      '<form id="flightOptions"><label for="tripDuration">Time between views</label><select id="tripDuration"><option value="2">2 seconds</option><option value="3">3 seconds</option><option value="4">4 seconds</option><option value="5">5 seconds</option><option value="6">6 seconds</option></select><label for="tripScore">Soundtrack</label><select id="tripScore"><option value="ambient">Ambient</option><option value="pulse">Pulse</option><option value="silent">Silent</option></select><button class="primary flightSubmit">Apply settings</button></form>',
    )
    $('tripDuration').value = project.seconds
    $('tripScore').value = project.score
    $('flightOptions').onsubmit = (e) => {
      e.preventDefault()
      const patch = { seconds: Number($('tripDuration').value), score: $('tripScore').value }
      $('dialog').close()
      edit(patch)
    }
  }

  $('planetOpen').onclick = () => {
    flight.pause()
    $('orbitFile').click()
  }
  $('orbitFile').onchange = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    try {
      if (file.size > 16384) throw new Error('Choose an Orbit project no larger than 16 KiB.')
      await load(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()))
    } catch (error) {
      report(error)
    }
  }
  const current = () => ({ ...project, view: flight.state().view })
  $('planetShare').onclick = async () => {
    const url = new URL(location.href)
    url.hash = 'orbit=' + encodeURIComponent(JSON.stringify(current()))
    try {
      await navigator.clipboard.writeText(url.href)
      alertUser('Planet link copied · Includes the seed and flight path')
    } catch {
      modal(
        'Copy planet link',
        '<input id="planetURL" readonly aria-label="Planet link" /><p>The link includes the seed and your flight path.</p>',
      )
      $('planetURL').value = url.href
      $('planetURL').select()
    }
  }
  $('planetExport').onclick = () => {
    flight.pause()
    planetExports({
      project: current(),
      time: flight.state().time,
      fields,
      drivers,
      modal,
      action,
    }).catch(report)
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && active()) flight.pause()
  })
  document.addEventListener('keydown', (e) => {
    if (
      !active() ||
      !project ||
      workerBusy ||
      $('dialog').open ||
      $('encoding').open ||
      e.target.matches('input,select')
    )
      return
    if (e.metaKey || e.ctrlKey) {
      if (e.key.toLowerCase() === 'z') {
        e.preventDefault()
        $(e.shiftKey ? 'planetRedo' : 'planetUndo').click()
      }
    } else if (
      e.code === 'Space' &&
      !e.defaultPrevented &&
      !e.target.matches('button:focus-visible')
    ) {
      e.preventDefault()
      flight.play()
    }
  })
  return { leave, open }
}
