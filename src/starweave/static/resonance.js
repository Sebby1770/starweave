// Catalog selection belongs to Voyager. A separate clock drives every view of
// the same system, including note scheduling and the exported waveform.
export function createResonance({
  drivers,
  db,
  root,
  modal,
  dialog,
  content,
  action,
  message,
  save,
  onSelect,
}) {
  const { icon } = drivers
  const $ = (name) => document.getElementById('rs' + name)
  const pressed = (name, v) => $(name).setAttribute('aria-pressed', String(v))
  const number = (n, digits = 4) =>
    n.toLocaleString('en-US', {
      notation: n >= 10000 ? 'compact' : 'standard',
      maximumSignificantDigits: n >= 10000 ? 3 : digits,
    })
  const view = root.querySelector('#vySystemView')
  const timeline = root.querySelector('.vyTimeline')
  const filters = root.querySelector('.vyFilters')
  const select = (id, label) =>
    '<label class="vySelect"><select id="rs' +
    id +
    '" aria-label="' +
    label +
    '" title="' +
    label +
    '"></select>' +
    icon('down') +
    '</label>'
  $('Menu').innerHTML =
    select('Host', 'Featured systems') +
    '<button id="rsRatio" class="bordered">Period ratios</button>' +
    '<button id="rsLaunch" class="bordered">' +
    icon('transit') +
    'Simulate transits</button>'
  view.innerHTML = `
    <canvas id="rsSky" aria-label="Illustrative orbits. Choose planets by name on the tracks below."></canvas>
    <div class="rsTitle"><strong id="rsName"></strong><span id="rsInfo"></span></div>
    <div class="rsOver">
      ${select('Scale', 'Orbit spacing')}
      <button class="icon-only" id="rsLabels" title="Planet labels" aria-label="Planet labels">${icon('type')}</button>
    </div>
    <span id="rsCaption">Illustrative sizes and phases</span>
    <span id="rsDay"></span>
    <div id="rsEmpty" hidden></div>`
  $('Deck').innerHTML = `
    <div class="rsControls">
      <button class="primary" id="rsPlay"></button>
      <button class="icon-only" id="rsStart" title="Return to day zero" aria-label="Return to day zero">${icon('previous')}</button>
      <button class="bordered" id="rsSound"></button>
      ${select('Speed', 'Fastest orbit in laps per second')}
      <span id="rsRate"></span>
      <button class="bordered" id="rsSolo"></button>
      <button id="rsNotes" class="icon-only" title="How to listen" aria-label="How to listen">${icon('help')}</button>
    </div>
    <div id="rsRoll">
      <div id="rsTracks"></div>
      <input id="rsSeek" type="range" aria-label="Seek within the current 16 laps" min="0" max="15999" step="1">
    </div>
    <div class="rsTicks" aria-hidden="true"><span>Period</span><div id="rsTicks"></div></div>`
  const audio = drivers.createResonanceAudio()
  const stage = drivers.createResonanceStage($('Sky'), {
    onSelect: (name) => onSelect(db.byName.get(name)),
  })
  const lab = drivers.createResonanceLab({ drivers, modal, dialog, content, action, save })
  const picks = [
    'TRAPPIST-1 e',
    'HD 110067 b',
    'Kepler-90 i',
    '55 Cnc e',
    'GJ 876 d',
    'Kepler-11 b',
    'TOI-700 d',
    'Kepler-223 b',
  ]
  const speeds = [0.25, 0.5, 1, 2, 4]
  for (const speed of speeds)
    $('Speed').add(new Option(speed + ' lap' + (speed === 1 ? '' : 's') + '/s', speed))
  $('Scale').add(new Option('Spread', 'spread'))
  $('Scale').add(new Option('Relative', 'physical'))
  let active = false,
    model,
    selected,
    tracks = [],
    enabled = [],
    day = 0,
    page = 0,
    frame = 0,
    last,
    sound = false,
    request = 0,
    labels = true
  const rate = () => Number($('Speed').value) * model.base
  const chosen = () => model.worlds.findIndex((w) => w.name === selected?.name)
  const timed = () => model.worlds.flatMap((w, i) => (w.period ? [i] : []))
  const status = () => {
    $('Play').innerHTML = icon(frame ? 'pause' : 'play') + (frame ? 'Pause' : 'Play')
    $('Sound').innerHTML = icon(sound ? 'volume' : 'silent') + (sound ? 'Sound on' : 'Sound off')
    $('Sound').title = sound ? 'Turn sound off' : 'Turn sound on and play'
    pressed('Sound', sound)
    pressed('Labels', labels)
    if (!model?.base) return
    $('Rate').textContent = number(rate()) + ' days per second'
    $('Solo').disabled = !model.worlds[chosen()]?.period || timed().length < 2
    const solo = enabled.length === 1 && enabled[0] === chosen()
    $('Solo').textContent = solo ? 'All tracks' : 'Solo ' + model.worlds[chosen()].label
    pressed('Solo', solo)
    for (const [i, { pick, mute, row }] of tracks.entries()) {
      const world = model.worlds[i],
        on = enabled.includes(i)
      row.classList.toggle('rsMuted', !on)
      pick.setAttribute('aria-pressed', String(i === chosen()))
      const title = world.period
        ? (on ? 'Mute ' : 'Unmute ') + world.name
        : world.name + ' · Missing period'
      mute.title = title
      mute.setAttribute('aria-label', title)
      mute.innerHTML = icon(on ? 'volume' : 'silent')
    }
  }
  function pause() {
    request++
    cancelAnimationFrame(frame)
    frame = 0
    audio.stop()
    status()
  }
  function draw(caption = false) {
    if (!active || !model?.base) return
    stage.draw(model, day, selected.name, {
      scale: $('Scale').value,
      labels,
      caption,
    })
    const lap = day / model.base
    if (lap < page || lap >= page + 16) notes(Math.floor(lap / 16) * 16)
    $('Seek').value = Math.round((lap - page) * 1000)
    const stamp = 'Day ' + number(day, 6)
    $('Day').textContent = stamp
    $('Seek').setAttribute('aria-valuetext', stamp)
  }
  function tick(now) {
    day += (Math.min(Math.max(now - last, 0), 250) * rate()) / 1000
    last = now
    draw()
    if (sound) audio.sync(model, day, rate(), enabled)
    frame = requestAnimationFrame(tick)
  }
  function play() {
    if (!active || frame || !model?.base) return
    last = performance.now()
    tick(last)
    status()
  }
  $('Play').onclick = () => (frame ? pause() : play())
  $('Sound').onclick = async () => {
    const token = ++request
    if (sound) {
      sound = false
      audio.stop()
    } else {
      const ready = await audio.enable()
      if (token !== request || !active) return
      if (!ready) {
        modal('Sound unavailable')
        message('This browser could not start audio. You can still save a WAV from Export.')
        return
      }
      sound = true
      play()
    }
    status()
  }
  $('Speed').onchange = () => {
    audio.stop()
    status()
  }
  $('Labels').onclick = () => {
    labels = !labels
    status()
    draw()
  }
  $('Scale').onchange = () => draw()
  $('Seek').oninput = () => {
    pause()
    day = (page + Number($('Seek').value) / 1000) * model.base
    draw()
  }
  $('Start').onclick = () => {
    pause()
    day = 0
    draw()
  }
  $('Host').onchange = () => onSelect(db.byName.get($('Host').value))
  $('Solo').onclick = () => {
    enabled = enabled.length === 1 && enabled[0] === chosen() ? timed() : [chosen()]
    audio.stop()
    status()
  }
  $('Launch').onclick = () => lab.open(model)
  $('Notes').onclick = () => {
    modal('Listening to orbits')
    message(
      'Turn on sound to play. A bell rings when a planet crosses the front of its orbit. Inner planets have higher notes. The timing uses catalog periods, with illustrative starting positions and musical pitches.',
    )
    message(
      'One lap is the fastest orbit. Each row marks 16 laps of that clock. Drag across the notes to seek, choose a row to inspect a planet or use the speaker to mute it. Export saves the next 20 seconds with your track mix.',
    )
    message(
      'Spread separates the rings for readability. Relative uses the ratios of orbital distances for circular paths around the same star. Planet and star sizes are exaggerated.',
    )
  }
  function rows() {
    $('Tracks').replaceChildren()
    tracks = model.worlds.map((w, i) => {
      const row = document.createElement('div')
      row.className = 'rsRow'
      row.style.setProperty('--track', w.color)
      const pick = action('', () => onSelect(db.byName.get(w.name)), null, 'rsPick')
      const label = document.createElement('b')
      label.textContent = w.label
      pick.append(label, w.period ? number(w.period) + ' d' : '—')
      pick.setAttribute('aria-label', 'Inspect ' + w.name)
      pick.title = w.name + (w.period ? ' · ' + w.period + ' days' : ' · Missing period')
      const mute = action(
        '',
        () => {
          enabled = enabled.includes(i) ? enabled.filter((n) => n !== i) : [...enabled, i]
          audio.stop()
          status()
        },
        null,
        'rsMute',
      )
      mute.disabled = !w.period
      const lane = document.createElement('div')
      lane.className = 'rsLane'
      row.append(pick, mute, lane)
      $('Tracks').append(row)
      return { row, pick, mute, lane }
    })
  }
  function notes(start) {
    page = start
    for (const { lane } of tracks) lane.replaceChildren()
    const from = page * model.base,
      span = 16 * model.base
    for (const beat of model.beats(from, from + span)) {
      const mark = document.createElement('i')
      mark.style.left = ((beat.day - from) / span) * 100 + '%'
      tracks[beat.index].lane.append(mark)
    }
    $('Ticks').replaceChildren(
      ...[0, 4, 8, 12, 16].map((offset) => {
        const tick = document.createElement('span')
        tick.textContent = number((start + offset) * model.base) + ' d'
        return tick
      }),
    )
  }
  function display(show, planet) {
    active = show
    filters.hidden = timeline.hidden = show
    $('Menu').hidden = !show
    $('Deck').hidden = !show || !planet
    if (!show) return
    const changed = model?.host !== planet?.host || !model
    if (changed) pause()
    selected = planet
    if (changed) {
      model = planet ? drivers.resonanceModel(db.hosts.get(planet.host), drivers.dynamics) : null
      const choices = new Map()
      if (planet) choices.set(planet.host, planet.name)
      for (const name of picks) {
        const p = db.byName.get(name)
        if (p && !choices.has(p.host)) choices.set(p.host, name)
      }
      $('Host').replaceChildren()
      if (!model) {
        const placeholder = new Option('Choose system', '')
        placeholder.disabled = true
        $('Host').add(placeholder)
      }
      for (const [host, name] of choices) $('Host').add(new Option(host, name))
      const empty = !model?.base
      $('Empty').hidden = !empty
      $('Empty').textContent = model
        ? 'No orbital period in this system. Choose another star above.'
        : 'Choose a featured system or find a planet to get started.'
      $('Sky').hidden = empty
      $('Caption').hidden = $('Day').hidden = view.querySelector('.rsOver').hidden = empty
      $('Launch').disabled = $('Ratio').disabled = empty
      $('Name').textContent = model?.host ?? ''
      $('Info').textContent = model
        ? model.worlds.length +
          (model.worlds.length === 1 ? ' planet' : ' planets') +
          ' · ' +
          number(planet.distance) +
          ' ly'
        : ''
      tracks = []
      if (empty) {
        $('Deck').hidden = true
        return
      }
      enabled = timed()
      day = 0
      rows()
      notes(0)
    }
    $('Deck').hidden = !model?.base
    status()
    draw()
  }
  $('Ratio').onclick = () => {
    modal('Period ratios')
    message(
      'Each ratio is the outer period divided by the inner period. A close match to small integers alone cannot establish orbital resonance.',
    )
    if (!model.ratios.length) return message('Select a system with two or more known periods.')
    for (const [i, pair] of model.ratios.entries()) {
      const a = model.worlds[i],
        b = model.worlds[i + 1]
      const row = action(
        '',
        () => {
          enabled = [i, i + 1]
          dialog.close()
          onSelect(db.byName.get(a.name))
          day = 0
          draw()
          play()
        },
        null,
        'rsPair',
      )
      const name = document.createElement('b')
      name.textContent = a.label + ' + ' + b.label
      const diff = document.createElement('span')
      diff.textContent =
        Math.abs(pair.error) <= 0.03
          ? pair.numerator +
            '∶' +
            pair.denominator +
            '  (' +
            (pair.error > 0 ? '+' : '') +
            (pair.error * 100).toFixed(2) +
            '%)'
          : 'No close ratio'
      row.append(name, pair.ratio.toFixed(4), diff)
      row.insertAdjacentHTML('beforeend', icon('play'))
      content.append(row)
    }
    message(
      'Choose a pair to play just those tracks from day zero. Turn on sound in the player to hear them.',
    )
  }
  function share(params) {
    if (!model?.base) return
    params.set('day', day.toString())
    params.set('speed', $('Speed').value)
    params.set('spacing', $('Scale').value)
    params.set('labels', labels ? '1' : '0')
    params.set(
      'mute',
      timed()
        .filter((i) => !enabled.includes(i))
        .join(','),
    )
  }
  function restore(params) {
    sound = false
    labels = params.get('labels') !== '0'
    const speed = Number(params.get('speed'))
    $('Speed').value = speeds.includes(speed) ? speed : 1
    $('Scale').value = params.get('spacing') === 'physical' ? 'physical' : 'spread'
    if (!model?.base) return
    const t = Number(params.get('day'))
    day = t > 0 && t / model.base <= 1e7 ? t : 0
    const muted = new Set((params.get('mute') || '').split(','))
    enabled = timed().filter((i) => !muted.has(String(i)))
    status()
    draw()
  }
  async function film(hasNotes) {
    const control = new AbortController()
    const abort = () => control.abort()
    modal('Rendering orbits')
    dialog.addEventListener('close', abort, { once: true })
    const progress = document.createElement('progress')
    progress.style.width = '100%'
    progress.setAttribute('aria-label', 'Video export')
    progress.value = 0
    content.append(
      progress,
      action(
        'Cancel',
        () => {
          abort()
          dialog.close()
        },
        'close',
      ),
    )
    try {
      const blob = await drivers.renderResonanceFilm({
        drivers,
        model,
        selectedName: selected.name,
        day,
        rate: rate(),
        indices: enabled,
        scale: $('Scale').value,
        labels,
        audio: hasNotes ? audio : null,
        signal: control.signal,
        onProgress: (value) => {
          progress.value = value
        },
      })
      if (control.signal.aborted || !dialog.open || !progress.isConnected) return
      save('voyager-orbits.webm', blob)
      dialog.close()
    } catch (error) {
      if (control.signal.aborted || !dialog.open || !progress.isConnected) return
      modal('Video export unavailable')
      message(error.message)
      message(
        'Try a browser with WebCodecs support, or export a still image and a separate audio track.',
      )
    } finally {
      dialog.removeEventListener('close', abort)
    }
  }
  function exports() {
    if (!model?.base) return
    content.append(
      action(
        'System PNG',
        () => {
          draw(true)
          $('Sky').toBlob((blob) => {
            if (blob) save('voyager-system.png', blob)
          })
          draw()
          dialog.close()
        },
        'image',
      ),
    )
    const hasNotes = model.beats(day, day + 20 * rate()).some((b) => enabled.includes(b.index))
    if (globalThis.VideoEncoder && globalThis.VideoFrame)
      content.append(
        action(
          hasNotes ? 'WebM with sound · 20 seconds' : 'Silent WebM · 20 seconds',
          () => film(hasNotes),
          'film',
        ),
      )
    if (hasNotes) {
      content.append(
        action(
          'Stereo WAV · 20 seconds',
          () => {
            const bytes = audio.wav(model, day, rate(), enabled)
            save('voyager-orbits.wav', new Blob([bytes], { type: 'audio/wav' }))
            dialog.close()
          },
          'music',
        ),
      )
    } else
      message(
        'No notes in the next 20 seconds. Enable more tracks, seek or increase playback speed to export audio.',
      )
  }
  $('Speed').value = '1'
  window.addEventListener('pagehide', pause)
  return { display, pause, draw, share, restore, exports }
}
