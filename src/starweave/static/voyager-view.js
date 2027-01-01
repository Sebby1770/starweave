// Shared by the single-file viewer and Studio. UI state holds references to
// catalog entries. Filters never modify the underlying measurements.
const count = (n) => n.toLocaleString('en-US')
const format = (n) =>
  n == null || !(n > 0) ? '—' : n.toLocaleString('en-US', { maximumSignificantDigits: 4 })
const massNote = {
  'M-R relationship': 'Mass estimated from radius',
  Msini: 'Minimum mass (M sin i)',
  'Msin(i)/sin(i)': 'Mass derived using inclination',
  Mass: 'Catalog mass',
}
const targets = { 'TrES-2 b': 'kepler-1', 'Kepler-6 b': 'kepler-6' }
const pretty = (v, u = '') => format(v) + (v > 0 ? ' ' + u : '')
const inLy = (p) => pretty(p.distance, 'ly')
const node = (tag, text, cls) => {
  const el = document.createElement(tag)
  if (text != null) el.textContent = text
  if (cls) el.className = cls
  return el
}
function save(file, blob) {
  const link = node('a')
  link.href = URL.createObjectURL(blob)
  link.download = file
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export function createVoyager(root, tools, drivers) {
  const {
    data,
    initial,
    icon,
    createVoyagerMap,
    createVoyagerPlot,
    drawVoyagerPlanet,
    visit,
    survey,
  } = drivers
  const db = drivers.voyagerCatalog(data)
  drivers.voyagerPanel(root, tools, icon)
  const $ = (key) => document.getElementById('vy' + key)
  const text = (key, s) => ($(key).textContent = s)
  const pressed = (key, v) => $(key).setAttribute('aria-pressed', String(v))
  const dialog = $('Dialog'),
    content = $('Content')
  const ranges = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, db.extent]
  const modes = ['map', 'system', 'gravity', 'doppler', 'prism', 'plot', 'list']
  let initialized = false,
    filters,
    view = 'map',
    results,
    selected,
    lastDrawn,
    stops = []
  let labels = true,
    spin = false,
    playing = 0,
    journey = 0,
    stopIndex = 0
  let page = 0,
    sort = 'distance',
    order = 1
  const pageSize = 50
  const rangeFor = (d) => ranges.find((r) => r >= d) ?? db.extent
  const routeVisible = () => stops.every((p) => results.visible.includes(p))

  function tip(line, x, y) {
    const t = $('Tip')
    t.hidden = !line
    if (!line) return
    t.textContent = line
    t.style.left = Math.max(5, Math.min(x + 14, $('Stage').clientWidth - t.offsetWidth - 8)) + 'px'
    t.style.top = Math.max(5, y - t.offsetHeight - 12) + 'px'
  }
  const map = createVoyagerMap($('Sky'), {
    onSelect(name) {
      const system = results.systems.get(name)
      if (system) pick(system.planets[0])
    },
    onHover(name, x, y) {
      const h = results?.systems.get(name)
      tip(
        h && h.name + ' · ' + inLy(h) + ' · ' + h.count + (h.count === 1 ? ' planet' : ' planets'),
        x,
        y,
      )
    },
    onCamera({ zoom }) {
      text('Zoom', zoom.toFixed(1) + '×')
    },
  })
  const plot = createVoyagerPlot($('Plot'), {
    onSelect(name) {
      pick(db.byName.get(name))
    },
    onHover(name, x, y) {
      const p = db.byName.get(name)
      tip(
        p && p.name + ' · ' + pretty(p.period, 'd') + ' · ' + p.method,
        x,
        y + $('Plot').offsetTop,
      )
    },
  })
  const workspace = {
    drivers,
    db,
    root,
    modal,
    dialog,
    content,
    action,
    message,
    save,
    visitHost(name) {
      locate(db.byName.get(name), 'map')
    },
    onSelect(planet) {
      reveal([planet])
      selected = planet
      refresh()
    },
  }
  const system = drivers.createResonance(workspace)
  const gravity = drivers.createGravity(workspace)
  const doppler = drivers.createDoppler(workspace)
  const prism = drivers.createPrism(workspace)
  function spinMap(active) {
    spin = active
    map.setSpin(active)
    pressed('Spin', active)
  }
  function stopTime() {
    clearInterval(playing)
    playing = 0
    $('Play').innerHTML = icon('play')
    $('Play').title = 'Play discovery history'
    $('Play').setAttribute('aria-label', $('Play').title)
  }
  function pause() {
    system.pause()
    gravity.pause()
    doppler.pause()
    prism.pause()
    stopTime()
    clearInterval(journey)
    journey = 0
    $('Journey').hidden = true
    if (spin) spinMap(false)
    tip(null)
  }

  function modal(title, wide = false) {
    pause()
    text('Title', title)
    content.replaceChildren()
    dialog.classList.toggle('wide', wide)
    if (!dialog.open) dialog.showModal()
    content.scrollTop = 0
  }
  $('Close').onclick = () => dialog.close()
  function action(label, fn, glyph, cls = 'bordered') {
    const b = node('button', label, cls)
    if (glyph) b.insertAdjacentHTML('afterbegin', icon(glyph))
    b.onclick = fn
    return b
  }
  function message(body) {
    content.append(node('p', body))
  }
  function source(p) {
    const link = node('a', 'NASA Exoplanet Archive ↗')
    link.href =
      'https://exoplanetarchive.ipac.caltech.edu/' +
      (p ? 'overview/' + encodeURIComponent(p.name) : 'docs/pscp_about.html')
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    content.append(link)
  }
  function restore(params) {
    const state = db.parse(params)
    const { within, method, year, size } = state
    filters = { within, method, year, size }
    stops = state.stops
    view = state.view
    selected = state.planet ?? db.byName.get('TRAPPIST-1 e')
    page = 0
  }
  function chooseRange() {
    const all = [...new Set([...ranges, filters.within])].sort((a, b) => a - b)
    $('Range').replaceChildren(
      ...all.map(
        (n) => new Option(n === db.extent ? 'All distances' : format(n) + ' ly', String(n)),
      ),
    )
    $('Range').value = filters.within
  }
  for (const name of db.modes) $('Method').add(new Option(name, name))
  $('Year').min = db.min
  $('Year').max = db.max
  const years = Array.from({ length: db.max - db.min + 1 }, (_, i) => db.min + i)
  const bars = years.map((year) => {
    const bar = node('i')
    $('Bars').append(bar)
    if ((!((year - db.min) % 5) && db.max - year >= 4) || year === db.max) {
      const label = node('span', year)
      label.style.left = ((year - db.min) / (db.max - db.min)) * 100 + '%'
      $('Years').append(label)
    }
    return bar
  })
  function timeline() {
    const { year } = filters
    const peak = Math.max(...results.bins, 1)
    const delta = results.bins[year - db.min]
    text('Through', year)
    text('Delta', '+' + count(delta))
    $('Year').value = year
    $('Year').style.setProperty('--amount', ((year - db.min) / (db.max - db.min)) * 100 + '%')
    $('Year').setAttribute(
      'aria-valuetext',
      year + ', ' + count(delta) + ' discoveries, ' + count(results.visible.length) + ' total',
    )
    bars.forEach((bar, i) => {
      const value = results.bins[i]
      bar.style.height = (100 * value) / peak + '%'
      bar.title = years[i] + ' · ' + count(value) + (value === 1 ? ' discovery' : ' discoveries')
      bar.className = years[i] === year ? 'now' : years[i] < year ? 'past' : ''
    })
  }
  $('Year').oninput = () => {
    pause()
    filters.year = +$('Year').value
    refresh()
  }
  $('Graph').onclick = (e) => {
    if (e.target === $('Year')) return
    const rect = $('Bars').getBoundingClientRect()
    const i = Math.max(
      0,
      Math.min(years.length - 1, Math.floor(((e.clientX - rect.left) / rect.width) * years.length)),
    )
    pause()
    filters.year = years[i]
    refresh()
  }
  $('Play').onclick = () => {
    if (playing) return stopTime()
    pause()
    if (filters.year === db.max) {
      filters.year = db.min
      refresh()
    }
    $('Play').innerHTML = icon('pause')
    $('Play').title = 'Pause discovery history'
    $('Play').setAttribute('aria-label', $('Play').title)
    playing = setInterval(() => {
      filters.year++
      refresh()
      if (filters.year === db.max) stopTime()
    }, 470)
  }
  for (const [id, key] of [
    ['Range', 'within'],
    ['Method', 'method'],
    ['Size', 'size'],
  ]) {
    $(id).onchange = () => {
      pause()
      filters[key] = key === 'within' ? +$(id).value : $(id).value
      refresh()
    }
  }
  $('Clear').onclick = $('Restore').onclick = () => {
    pause()
    filters = { ...db.defaults }
    selected = db.byName.get('TRAPPIST-1 e')
    refresh()
    map.reset()
  }

  function refresh(focus = false) {
    results = db.filter(filters)
    if (!results.visible.includes(selected)) selected = results.visible[0]
    chooseRange()
    $('Method').value = filters.method
    $('Size').value = filters.size
    text(
      'Total',
      count(results.visible.length) + (results.visible.length === 1 ? ' planet' : ' planets'),
    )
    text(
      'Systems',
      count(results.systems.size) +
        (results.systems.size === 1 ? ' system · ' : ' systems · ') +
        (filters.within === db.extent
          ? 'All distances'
          : 'within ' + format(filters.within) + ' ly'),
    )
    page = 0
    timeline()
    render(focus)
  }
  function render(focus = false) {
    tip(null)
    for (const mode of modes) {
      const id = mode[0].toUpperCase() + mode.slice(1)
      $(id + 'View').hidden = mode !== view
      pressed(id + 'Tab', mode === view)
    }
    system.display(view === 'system', selected)
    gravity.display(view === 'gravity', selected)
    doppler.display(view === 'doppler')
    prism.display(view === 'prism')
    if (['gravity', 'doppler', 'prism'].includes(view)) {
      root.querySelector('.vyFilters').hidden = root.querySelector('.vyTimeline').hidden = true
    }
    if (view === 'map') {
      map.setRoute(routeVisible() ? stops.map((p) => p.host) : [])
      map.setData([...results.systems.values()], selected?.host, Math.max(1, filters.within), focus)
    } else if (view === 'plot') chart()
    else if (view === 'list') table()
    details()
    if (view === 'prism') document.title = 'Prism · Starweave Voyager'
    if (view === 'doppler') document.title = 'Doppler · Starweave Voyager'
  }
  function pick(p, focus = false) {
    if (!p) return
    pause()
    selected = p
    render(focus)
  }
  // Search and route destinations can be outside the current filters.
  // Only widen those that prevent the target from appearing.
  function reveal(planets) {
    const farthest = Math.max(...planets.map((p) => p.distance))
    if (farthest > filters.within) filters.within = rangeFor(farthest)
    filters.year = Math.max(filters.year, ...planets.map((p) => p.year))
    if (planets.some((p) => p.method !== filters.method)) filters.method = ''
    if (filters.size) {
      const allowed = db.filter(filters).visible
      if (planets.some((p) => !allowed.includes(p))) filters.size = ''
    }
  }
  function locate(p, mode = 'map') {
    pause()
    if (dialog.open) dialog.close()
    reveal([p])
    selected = p
    view = mode
    refresh(true)
  }
  for (const [id, mode] of [
    ['MapTab', 'map'],
    ['SystemTab', 'system'],
    ['GravityTab', 'gravity'],
    ['DopplerTab', 'doppler'],
    ['PrismTab', 'prism'],
    ['PlotTab', 'plot'],
    ['ListTab', 'list'],
  ]) {
    $(id).onclick = () => {
      pause()
      if (mode === 'doppler' && view !== mode) doppler.usePlanet(selected?.name)
      if (mode === 'prism' && view !== mode) prism.usePlanet(selected?.name)
      view = mode
      render()
      if (view === 'map') map.resize()
    }
  }
  $('ZoomIn').onclick = () => map.zoom(1.4)
  $('ZoomOut').onclick = () => map.zoom(1 / 1.4)
  $('Focus').onclick = () => {
    if (selected) pick(selected, true)
  }
  $('Reset').onclick = () => {
    pause()
    map.reset()
  }
  $('Labels').onclick = () => {
    labels = !labels
    pressed('Labels', labels)
    map.setLabels(labels)
  }
  $('Spin').onclick = () => {
    if (!spin) pause()
    spinMap(!spin)
  }
  $('Sky').onkeydown = (e) => {
    const moves = {
      ArrowLeft: () => map.rotate(-8, 0),
      ArrowRight: () => map.rotate(8, 0),
      ArrowUp: () => map.rotate(0, 6),
      ArrowDown: () => map.rotate(0, -6),
      '+': () => $('ZoomIn').click(),
      '=': () => $('ZoomIn').click(),
      '-': () => $('ZoomOut').click(),
      Home: () => $('Reset').click(),
    }
    if (Object.hasOwn(moves, e.key)) {
      e.preventDefault()
      moves[e.key]()
    }
  }
  function chart() {
    const n = plot.draw(results.visible, selected, $('Metric').value)
    text('Plotted', count(n) + ' of ' + count(results.visible.length) + ' planets · log scales')
  }
  $('Metric').onchange = chart
  for (const [method, color] of Object.entries({ ...db.methods, Other: '#76dfbb' })) {
    const span = node('span', method)
    span.style.setProperty('--color', color)
    $('Legend').append(span)
  }
  const cols = [
    ['name', 'Planet'],
    ['distance', 'Distance (ly)'],
    ['year', 'Year'],
    ['method', 'Method'],
    ['radius', 'R⊕'],
    ['period', 'Days'],
  ]
  for (const [key, label] of cols) {
    const heading = node('th')
    const b = action(
      label,
      () => {
        order = sort === key ? -order : 1
        sort = key
        page = 0
        table()
      },
      null,
      '',
    )
    heading.append(b)
    $('Columns').append(heading)
  }
  function table() {
    const rows = results.visible.slice().sort((a, b) => {
      const x = a[sort],
        y = b[sort]
      if (x == null || y == null) return Number(x == null) - Number(y == null)
      return order * (typeof x === 'string' ? x.localeCompare(y, 'en', { numeric: true }) : x - y)
    })
    cols.forEach(([key, label], i) => {
      const h = $('Columns').children[i]
      h.firstChild.textContent = label + (sort === key ? (order === 1 ? ' ↑' : ' ↓') : '')
      h.setAttribute('aria-sort', sort !== key ? 'none' : order === 1 ? 'ascending' : 'descending')
    })
    const start = page * pageSize,
      end = Math.min(start + pageSize, rows.length)
    const body = $('Rows')
    body.replaceChildren()
    for (const p of rows.slice(start, end)) {
      const tr = node('tr')
      const td = node('td')
      const b = action(p.name, () => locate(p), null, 'link')
      td.append(b)
      tr.append(td)
      for (const v of [format(p.distance), p.year, p.method, format(p.radius), format(p.period)])
        tr.append(node('td', v))
      body.append(tr)
    }
    $('TableWrap').scrollTop = 0
    text(
      'Page',
      rows.length
        ? count(start + 1) + '–' + count(end) + ' of ' + count(rows.length)
        : 'No results',
    )
    $('PrevPage').disabled = !page
    $('NextPage').disabled = end >= rows.length
  }
  $('NextPage').onclick = () => {
    page++
    table()
  }
  $('PrevPage').onclick = () => {
    page--
    table()
  }

  const facts = [
    ['radius', 'Radius', 'R⊕'],
    ['mass', 'Mass', 'M⊕'],
    ['period', 'Orbital period', 'days'],
    ['temp', 'Reported temp.', 'K'],
    ['flux', 'Incident flux', 'S⊕'],
    ['axis', 'Axis / separation', 'AU'],
  ]
  function details() {
    const p = selected
    text('Count', stops.length)
    $('Route').setAttribute('aria-label', 'Route planner, ' + stops.length + ' stops')
    $('Details').hidden = !p
    $('Empty').hidden = !!p
    $('Focus').disabled = !p
    document.title = (p ? p.name + ' · ' : '') + 'Starweave Voyager'
    if (!p) return
    if (lastDrawn !== p) {
      drawVoyagerPlanet($('Portrait'), p)
      lastDrawn = p
    }
    text('Name', p.name)
    text('Subtitle', inLy(p) + '  ·  ' + p.method + '  ·  ' + p.year)
    const family = $('Family')
    family.replaceChildren()
    const siblings = db.hosts.get(p.host)
    const members = results.systems.get(p.host).planets
    family.append(node('span', siblings.length === 1 ? 'Single catalog planet' : 'System'))
    if (siblings.length > 1)
      for (const planet of siblings) {
        const suffix = planet.name.split(' ').at(-1)
        const b = action(
          suffix.length > 2 ? siblings.indexOf(planet) + 1 : suffix,
          () => {
            if (view !== 'system') pause()
            reveal([planet])
            selected = planet
            refresh()
          },
          null,
          '',
        )
        b.setAttribute('aria-pressed', String(p === planet))
        b.setAttribute('aria-label', planet.name)
        b.title = planet.name + (members.includes(planet) ? '' : ' · Widen filters to show')
        if (!members.includes(planet)) b.classList.add('vyOutside')
        family.append(b)
      }
    const metrics = $('Facts')
    metrics.replaceChildren()
    for (const [key, label, units] of facts) {
      const pair = node('div')
      const name =
        key === 'mass' && p.provenance === 'Msini'
          ? 'Minimum mass'
          : key === 'temp' && p.method !== 'Imaging'
            ? 'Equilibrium temp.'
            : label
      pair.append(node('dt', name))
      const dd = node('dd', format(p[key]))
      if (p[key] > 0) dd.append(node('span', ' ' + units))
      pair.append(dd)
      metrics.append(pair)
    }
    text(
      'Note',
      (p.mass ? massNote[p.provenance] : 'No mass estimate') + ' · Values may be modeled.',
    )
    const added = stops.includes(p)
    const replacing = stops.some((s) => s.host === p.host) && !added
    $('Add').innerHTML =
      icon(added ? 'minus' : replacing ? 'reset' : 'plus') +
      (added ? 'Remove stop' : replacing ? 'Replace stop' : 'Add stop')
    $('Add').disabled = stops.length === 8 && !added && !replacing
    $('Add').title = $('Add').disabled
      ? 'Remove a stop before adding another'
      : 'One stop per host star'
    $('Visit').hidden = !visit
    $('Survey').hidden = !(survey && targets[p.name])
    $('Measure').hidden = !drivers.velocities.some((s) => s.planet === p.name)
    $('Atmosphere').hidden = !drivers.spectra.some((s) => s.planet === p.name)
    $('Extras').hidden =
      !visit && $('Survey').hidden && $('Measure').hidden && $('Atmosphere').hidden
    $('Prev').disabled = $('Next').disabled = results.visible.length < 2
  }
  function step(dir) {
    const rows = results.visible
    pick(rows[(rows.indexOf(selected) + dir + rows.length) % rows.length], true)
  }
  $('Next').onclick = () => step(1)
  $('Prev').onclick = () => step(-1)
  $('Atmosphere').onclick = () => $('PrismTab').click()
  $('Measure').onclick = () => $('DopplerTab').click()
  $('Survey').onclick = () => survey(targets[selected.name])
  $('Visit').onclick = () => {
    const { name, temp } = selected
    const biome =
      temp > 650 ? 'volcanic' : temp && temp < 230 ? 'ice' : temp > 350 ? 'desert' : 'ocean'
    visit({ seed: name, biome, rings: false, sea: biome === 'ocean' ? 55 : 5 })
  }
  $('Info').onclick = () => {
    const p = selected
    modal(p.name)
    message(p.method + ' · ' + p.year + ' · ' + inLy(p) + ' from the Sun')
    message(
      'Host star · ' +
        p.host +
        ' · ' +
        pretty(p.temperature, 'K') +
        ' · ' +
        pretty(p.starRadius, 'solar radii') +
        ' · ' +
        pretty(p.starMass, 'solar masses'),
    )
    message('Right ascension ' + p.ra.toFixed(5) + '° · Declination ' + p.dec.toFixed(5) + '°')
    message(
      (p.mass ? massNote[p.provenance] : 'Mass unavailable') +
        '. R⊕, M⊕ and S⊕ use Earth’s radius, mass and incident stellar flux as units. Some catalog values are derived from other measurements.',
    )
    message(
      'Axis is the semimajor axis or projected separation. Temperature can be model dependent or an effective temperature for directly imaged objects. The portrait is fictional.',
    )
    source(p)
  }
  text('Credit', 'NASA Exoplanet Archive · ' + data.date)
  $('Help').onclick = $('Credit').onclick = () => {
    if (view === 'prism') return prism.guide()
    if (view === 'doppler') return doppler.guide()
    if (view === 'gravity') return gravity.guide()
    modal('About Voyager')
    message(
      'Drag to rotate. Scroll or pinch to zoom. Select a star or use Find planet (/) to search across all filters. Selecting a search result widens filters as needed.',
    )
    message(
      'The rings lie in the equatorial plane, centered on the Sun. The map uses three-dimensional coordinates. Colors indicate stellar temperature, with gray for unknown values. Symbol size and glow are illustrative.',
    )
    message(
      'Play the timeline or drag the year to see cumulative discoveries. Each bar counts planets added that year with the current distance, method and size filters. Detection biases shape the distribution.',
    )
    message(
      'System shows all catalog siblings with a period. A note sounds at the front of each illustrative orbit when sound is on. One lap is the shortest period. Relative spacing uses period ratios raised to the power 2/3. Sizes, colors, phases and pitches are artistic choices.',
    )
    message(
      'Plot uses logarithmic scales. A dash means no usable positive value. Missing measurements and one-sided limits are omitted. Mass may be a model estimate or minimum. The artwork is fictional.',
    )
    message(
      count(db.planets.length) +
        ' of ' +
        count(data.rows.length) +
        ' planets have a distance and sky position in the ' +
        data.date +
        ' snapshot of the NASA Exoplanet Archive. The archive is operated by Caltech under contract with NASA.',
    )
    source()
  }

  function find() {
    modal('Find a planet')
    const input = node('input')
    input.type = 'search'
    input.placeholder = 'Try Kepler-1, 51 Peg or Proxima'
    input.setAttribute('aria-label', 'Planet or host name')
    const list = node('div', null, 'vyMatches')
    content.append(input, list)
    const featured = [
      'TRAPPIST-1 e',
      'WASP-39 b',
      'Proxima Cen b',
      '51 Peg b',
      '55 Cnc e',
      'TrES-2 b',
      'Kepler-6 b',
      'Kepler-90 i',
      'K2-18 b',
    ]
    function update() {
      const q = input.value.trim()
      const matches = q ? db.search(q) : featured.map((name) => db.byName.get(name)).filter(Boolean)
      list.replaceChildren(
        node(
          'p',
          q
            ? (matches.length > 30 ? 'First 30 of ' : '') + count(matches.length) + ' matches'
            : 'Featured planets · all distances',
        ),
      )
      for (const p of matches.slice(0, 30)) {
        const b = action(
          p.name,
          () => locate(p, ['system', 'gravity'].includes(view) ? view : 'map'),
          'planet',
          'vyMatch',
        )
        b.append(node('small', (p.name === 'TrES-2 b' ? 'Kepler-1 · ' : '') + inLy(p)))
        list.append(b)
      }
    }
    input.oninput = update
    input.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        list.querySelector('button')?.click()
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        list.querySelector('button')?.focus()
      }
    }
    update()
    input.focus()
  }
  $('Find').onclick = find
  document.addEventListener('keydown', (e) => {
    if (!root.hidden && !dialog.open && e.key === '/' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault()
      find()
    }
  })
  function compare() {
    modal('Compare planets', true)
    const planets = [...new Set([selected, ...stops, ...db.hosts.get(selected.host)])].slice(0, 9)
    const columns = [
      { name: 'Earth', radius: 1, mass: 1, period: 365.25, axis: 1, flux: 1 },
      ...planets,
    ]
    dialog.style.setProperty('--comparison-width', 212 + columns.length * 116 + 'px')
    const grid = node('table')
    const wrap = node('div', null, 'vyCompareWrap')
    wrap.tabIndex = 0
    wrap.setAttribute('role', 'region')
    wrap.setAttribute('aria-label', 'Planet comparison')
    wrap.append(grid)
    content.append(wrap)
    const header = node('tr')
    header.append(node('th', 'Planet'))
    for (const p of columns) {
      const th = node('th')
      if (p.host) th.append(action(p.name, () => locate(p), null, 'link'))
      else th.textContent = p.name
      header.append(th)
    }
    grid.append(header)
    const diameters = node('tr')
    diameters.append(node('th', 'To scale'))
    const max = Math.max(...columns.map((p) => p.radius))
    for (const p of columns) {
      const cell = node('td')
      if (p.radius > 0) {
        const disk = node('i')
        disk.style.width = disk.style.height = (80 * p.radius) / max + 'px'
        disk.style.setProperty('--color', p.color || '#5bd4ac')
        cell.append(disk)
      } else cell.textContent = '—'
      diameters.append(cell)
    }
    grid.append(diameters)
    for (const [key, label, unit] of [...facts, ['provenance', 'Mass source', '']]) {
      const row = node('tr')
      row.append(node('th', label + ' ' + unit))
      for (const p of columns)
        row.append(
          node(
            'td',
            key === 'provenance' ? (p.mass ? (p.provenance ?? 'Reference') : '—') : format(p[key]),
          ),
        )
      grid.append(row)
    }
    message(
      'Diameters follow catalog radii. Add route stops to compare other systems alongside this planet and its siblings. Mass can be inferred from radius or represent a minimum (Msini).',
    )
  }
  $('Compare').onclick = compare

  function routeLength(path) {
    return path.reduce((sum, p, i) => sum + db.separation(path[i - 1], p), 0)
  }
  function route(notice) {
    modal('Route planner')
    if (notice) message(notice)
    if (!stops.length) {
      message(
        'Start at the Sun. Use Add stop to visit up to eight different host stars, or explore a sample route.',
      )
      const samples = [
        ['Near the Sun', ['TRAPPIST-1 e', 'Proxima Cen b', '55 Cnc e', 'GJ 876 d', 'LHS 1140 b']],
        ['Kepler targets', ['TrES-2 b', 'Kepler-6 b', 'Kepler-90 i']],
      ]
      for (const [label, names] of samples) {
        content.append(
          action(
            label,
            () => {
              stops = names.map((n) => db.byName.get(n)).filter(Boolean)
              showRoute(false)
              route()
            },
            'route',
          ),
        )
      }
      content.append(action('Find a planet', find, 'spark'))
      return
    }
    const total = routeLength(stops)
    message(
      'Sun → ' +
        stops.at(-1).host +
        ' · ' +
        pretty(total, 'light-years') +
        ' in ' +
        stops.length +
        (stops.length === 1 ? ' leg' : ' legs'),
    )
    for (const [i, p] of stops.entries()) {
      const row = node('div', null, 'vyStop')
      const b = action(i + 1 + '. ' + p.name, () => locate(p), null, '')
      b.append(node('small', pretty(db.separation(stops[i - 1], p), 'ly')))
      row.append(b)
      for (const [label, glyph, move] of [
        ['Move up', 'up', -1],
        ['Move down', 'down', 1],
        ['Remove', 'close', 0],
      ]) {
        const control = action(
          '',
          () => {
            stops.splice(i, 1)
            if (move) stops.splice(i + move, 0, p)
            render()
            route()
          },
          glyph,
          'icon-only',
        )
        control.title = label + ' ' + p.name
        control.setAttribute('aria-label', control.title)
        control.disabled = i + move < 0 || i + move >= stops.length
        row.append(control)
      }
      content.append(row)
    }
    if (!routeVisible())
      message('Some stops are filtered out. Show route to widen the filters and draw all legs.')
    message(
      'Straight-line distances use fixed positions. The shortest path starts at the Sun and ends at any stop.',
    )
    const actions = node('div', null, 'vyActions')
    const optimize = action(
      'Optimize',
      () => {
        const best = db.shortest(stops),
          saving = total - routeLength(best)
        if (saving > 1e-8) stops = best
        render()
        route(saving > 1e-8 ? 'Saved ' + pretty(saving, 'ly') + '.' : 'Already a shortest route.')
      },
      'route',
    )
    optimize.disabled = stops.length < 2
    actions.append(
      optimize,
      action('Play tour', () => showRoute(true), 'play', 'primary'),
    )
    content.append(
      actions,
      action('Show route', () => showRoute(false), 'map', 'link'),
      action(
        'Clear route',
        () => {
          stops = []
          render()
          route()
        },
        'bins',
        'link',
      ),
    )
  }
  function showRoute(play) {
    if (dialog.open) dialog.close()
    pause()
    reveal(stops)
    selected = stops[0]
    view = 'map'
    refresh(play)
    if (!play) {
      map.reset(Math.max(...stops.map((p) => p.distance)))
      return
    }
    stopIndex = 0
    const update = () => {
      text('Journey', 'Stop tour  ·  ' + (stopIndex + 1) + ' / ' + stops.length)
      $('Journey').hidden = false
    }
    update()
    journey = setInterval(() => {
      if (++stopIndex >= stops.length) return pause()
      selected = stops[stopIndex]
      render(true)
      update()
    }, 3200)
  }
  $('Journey').onclick = pause
  $('Route').onclick = () => route()
  $('Add').onclick = () => {
    pause()
    const i = stops.findIndex((p) => p.host === selected.host)
    if (i < 0 && stops.length < 8) stops.push(selected)
    else if (i >= 0) stops.splice(i, 1, ...(stops[i] === selected ? [] : [selected]))
    render()
  }

  function linkToView() {
    const params = new URLSearchParams({ ...filters, view, metric: $('Metric').value })
    if (selected) params.set('planet', selected.name)
    if (view === 'system') system.share(params)
    if (view === 'gravity') gravity.share(params)
    if (view === 'prism') prism.share(params)
    if (view === 'doppler') doppler.share(params)
    for (const p of stops) params.append('stop', p.name)
    return location.href.split('#')[0] + '#voyager?' + params
  }
  function exportCsv(planets, filename) {
    save(filename, new Blob([db.csv(planets)], { type: 'text/csv;charset=utf-8' }))
    dialog.close()
  }
  $('Export').onclick = () => {
    modal('Export Voyager')
    const chart = view === 'plot'
    if (view === 'prism') prism.exports()
    else if (view === 'doppler') doppler.exports()
    else if (view === 'gravity') gravity.exports()
    else if (view === 'system') system.exports()
    else if (view !== 'list')
      content.append(
        action(
          chart ? 'Plot PNG' : 'Map PNG',
          () => {
            const canvas = $(chart ? 'Plot' : 'Sky')
            const filename = 'voyager-' + view + '.png'
            canvas.toBlob((blob) => {
              if (blob) save(filename, blob)
            })
            dialog.close()
          },
          'image',
        ),
      )
    content.append(
      action(
        'Filtered CSV · ' + count(results.visible.length) + ' planets',
        () => exportCsv(results.visible, 'voyager.csv'),
        'download',
      ),
    )
    if (stops.length)
      content.append(
        action('Route CSV · ordered stops', () => exportCsv(stops, 'route.csv'), 'route'),
      )
    if ((view === 'doppler' && !doppler.shareable()) || (view === 'prism' && !prism.shareable())) {
      message('Local observations stay on this device. Export a report to save the analysis.')
      return
    }
    if (location.protocol !== 'file:') {
      content.append(
        action(
          'Share this selection',
          async () => {
            const url = linkToView()
            const input = node('input')
            input.value = url
            input.readOnly = true
            input.setAttribute('aria-label', 'Shareable URL')
            content.append(input)
            input.select()
            try {
              await navigator.clipboard.writeText(url)
              message('Link copied.')
            } catch {
              message('Copy the selected link.')
            }
          },
          'link',
        ),
      )
      message('Links include the view, filters, planet and route. The camera orientation is local.')
    } else
      message(
        'Send another person the HTML file to share the full offline catalog. CSV files contain the selected data.',
      )
  }
  function resize() {
    if (root.hidden || !results) return
    if (view === 'map') map.resize()
    if (view === 'plot') chart()
    if (view === 'system') system.draw()
    if (view === 'gravity') gravity.draw()
  }
  new ResizeObserver(resize).observe($('Stage'))
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })
  function show(query) {
    if (!initialized || query !== undefined) {
      if (dialog.open) dialog.close()
      pause()
      const params = new URLSearchParams(
        query
          ? query.slice(0, 4096)
          : Object.entries(initial ?? {}).filter(([, value]) => value != null),
      )
      restore(params)
      const metric = params.get('metric')
      $('Metric').value = ['mass', 'temp', 'flux'].includes(metric) ? metric : 'radius'
      initialized = true
      if (['system', 'gravity'].includes(view) && selected && params.get('planet'))
        reveal([selected])
      if (view === 'gravity') gravity.restore(params)
      if (view === 'prism') prism.restore(params)
      if (view === 'doppler') doppler.restore(params)
      refresh(!!params.get('planet') && !stops.length)
      if (view === 'system') system.restore(params)
      if (view === 'map' && stops.length && routeVisible())
        map.reset(Math.max(...stops.map((p) => p.distance)))
    } else render()
    resize()
  }
  return {
    show,
    pause() {
      pause()
      gravity.suspend()
      doppler.suspend()
      prism.suspend()
      if (dialog.open) dialog.close()
    },
  }
}
