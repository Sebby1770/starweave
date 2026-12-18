import { api, ideas, tile, download, readLibrary } from './engine.js'
import { icon } from './icons.js'
import { player, timecode, timeline } from './timeline.js'
import { prepare, readDraft, saveDraft, sample, deliveryPainter, soundtrack } from './project.js'
import { layout, thumb } from './tracks.js'
import { canEncode, encodeFilm } from './video.js'

const $ = (id) => document.getElementById(id)
const pressed = (node, value) => node.setAttribute('aria-pressed', String(value))
const capital = (value) => value[0].toUpperCase() + value.slice(1)
const controls = (id, name, glyph) => {
  if ($(id).getAttribute('aria-label') === name) return
  $(id).innerHTML = icon(glyph)
  $(id).setAttribute('aria-label', name)
}

export function createCinema({
  getPoster,
  editPoster,
  stopAudio,
  modal,
  action,
  report,
  alertUser,
}) {
  const undo = [],
    redo = []
  let cut,
    selected = -1,
    busy = false,
    muted = false
  const preview = player($('monitor'), update)

  function show(active) {
    $('cinemaPage').hidden = $('filmTools').hidden = !active
    document.querySelector('main').hidden = $('posterTools').hidden = $('library').hidden = active
    pressed($('studio'), !active)
    pressed($('cinema'), active)
    document.body.classList.toggle('cinema-mode', active)
    document.title = active
      ? (cut?.project.title || 'Cinema') + ' · Starweave Cinema'
      : getPoster().seed + ' · Starweave Studio'
    if (!active && location.hash === '#cinema')
      window.history.replaceState(null, '', location.pathname + location.search)
    if (active) stopAudio()
    else preview.pause()
    window.scrollTo(0, 0)
  }

  function inspect(index) {
    selected = index
    const { recipe, seconds, label, motion, transition } = cut.shots[index]
    $('shotNumber').textContent = 'Shot ' + String(index + 1).padStart(2, '0')
    $('earlier').disabled = !index
    $('later').disabled = index === cut.shots.length - 1
    $('duplicate').disabled = cut.shots.length >= 8 || cut.seconds + seconds > 48
    $('removeShot').disabled = cut.shots.length === 1
    $('shorter').disabled = seconds <= 2
    $('longer').disabled = seconds >= 8 || cut.seconds >= 48
    $('seconds').textContent = seconds + ' s'
    $('sceneName').textContent = recipe.seed
    $('sceneDetails').textContent = capital(recipe.style) + ' · ' + capital(recipe.palette)
    thumb($('sceneThumb'), cut, index)
    $('motion').value = motion
    $('transition').value = transition
    $('shotLabel').value = label
    for (const [i, item] of [...$('clips').children].entries()) pressed(item, i === index)
  }

  function update(time, running) {
    if (!cut) return
    const index = cut.indexAt(time)
    if (selected !== index) inspect(index)
    $('elapsed').textContent = timecode(time)
    $('seekFilm').value = time
    $('seekFilm').setAttribute('aria-valuetext', timecode(time))
    const pct = time / cut.seconds
    $('playhead').style.left = pct * 100 + '%'
    const scroll = $('scrollTracks')
    const x = pct * $('tracks').clientWidth
    if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 4) {
      scroll.scrollLeft = x - scroll.clientWidth * 0.35
    }
    controls('playFilm', running ? 'Pause film' : 'Play film', running ? 'pause' : 'play')
    $('nextShot').disabled = index === cut.shots.length - 1
    $('previousShot').disabled = time === 0
  }

  function lock(value) {
    busy = value
    $('cut').inert = $('inspector').inert = $('filmTools').inert = value
    $('voyager').disabled = $('survey').disabled = $('orrery').disabled = $('studio').disabled = $('orbit').disabled = value
    $('filmBusy').hidden = !value
    $('cinemaPage').setAttribute('aria-busy', value)
  }

  function snapshot() {
    return { project: cut.project, at: preview.time }
  }

  function recordEdit() {
    undo.push(snapshot())
    if (undo.length > 60) undo.shift()
    redo.length = 0
  }
  function autosave() {
    $('filmUndo').disabled = !undo.length
    $('filmRedo').disabled = !redo.length
    $('autosave').innerHTML = saveDraft(cut.project)
      ? icon('check') + 'Saved locally'
      : 'Save a JSON copy'
  }
  async function load(project, at = 0, travel = null) {
    if (busy) return
    preview.pause()
    lock(true)
    try {
      const next = await prepare(project, cut)
      if (cut) {
        if (travel) {
          travel.from.pop()
          travel.to.push(snapshot())
        } else if (JSON.stringify(cut.project) !== JSON.stringify(next.project)) {
          recordEdit()
        }
      }
      cut = next
      selected = -1
      $('monitor').width = cut.width
      $('monitor').height = cut.height
      $('addShot').disabled = cut.shots.length >= 8 || cut.seconds > 46
      $('addShot').title = $('addShot').disabled
        ? 'A film fits up to 8 shots and 48 seconds'
        : 'Add a scene to the end of the film'
      $('filmName').textContent = cut.project.title
      document.title = cut.project.title + ' · Starweave Cinema'
      $('length').textContent = ' / ' + timecode(cut.seconds)
      $('format').value = cut.project.format
      $('score').value = cut.project.score
      $('muteFilm').disabled = !cut.audio
      layout(cut, seek, move)
      preview.load(cut.project, cut.scenes, cut.audio, at)
      autosave()
      return true
    } catch (error) {
      if (!cut) show(false)
      else {
        inspect(selected)
        $('format').value = cut.project.format
        $('score').value = cut.project.score
      }
      report(error)
      return false
    } finally {
      lock(false)
    }
  }

  $('cinema').onclick = async () => {
    if (busy || !$('cinemaPage').hidden) return
    $('updateShot').hidden = true
    show(true)
    if (!cut) {
      const draft = readDraft()
      if (!(await load(draft ?? sample())) && draft !== null) {
        // A temporary rendering failure must never replace a saved film.
        modal(
          'Could not open the draft',
          '<p>Your saved project is still in this browser. Try again or download the original file before starting over.</p>',
        )
        action('Try again', 'Reopen the existing film', 'reset', () => $('cinema').click())
        action('Download draft', 'Unmodified project JSON', 'download', () =>
          download(
            { seed: 'Starweave', variant: 'draft' },
            new Blob([draft], { type: 'application/json' }),
            'json',
          ),
        )
        action('Replace draft with Afterglow', 'Start over with the example film', 'film', () => {
          show(true)
          return load(sample())
        })
      }
    }
  }
  function history(from, to) {
    const previous = from.at(-1)
    if (previous) load(previous.project, previous.at, { from, to })
  }
  $('filmUndo').onclick = () => history(undo, redo)
  $('filmRedo').onclick = () => history(redo, undo)

  function edit(patch, at = preview.time) {
    return load({ ...cut.project, ...patch }, at)
  }
  function editShot(patch, at = preview.time) {
    const shots = cut.project.shots.slice()
    shots[selected] = { ...shots[selected], ...patch }
    return edit({ shots }, at)
  }
  function focusShot(shots, index) {
    const time = shots.slice(0, index).reduce((t, s) => t + s.seconds, 0)
    return edit({ shots }, time + 1)
  }
  function move(from, to) {
    const shots = cut.project.shots.slice()
    shots.splice(to, 0, ...shots.splice(from, 1))
    focusShot(shots, to)
  }
  $('earlier').onclick = () => move(selected, selected - 1)
  $('later').onclick = () => move(selected, selected + 1)
  $('duplicate').onclick = () => {
    const shots = cut.project.shots.slice()
    shots.splice(selected + 1, 0, shots[selected])
    focusShot(shots, selected + 1)
  }
  $('removeShot').onclick = () => {
    const shots = cut.project.shots.filter((_, i) => i !== selected)
    focusShot(shots, Math.min(selected, shots.length - 1))
  }
  for (const name of ['motion', 'transition'])
    $(name).onchange = () => editShot({ [name]: $(name).value })
  for (const name of ['format', 'score']) $(name).onchange = () => edit({ [name]: $(name).value })
  $('shorter').onclick = () => {
    const shot = cut.shots[selected]
    editShot({ seconds: shot.seconds - 1 }, Math.min(preview.time, shot.end - 1.6))
  }
  $('longer').onclick = () => editShot({ seconds: cut.shots[selected].seconds + 1 })
  $('shotLabel').onfocus = () => preview.pause()
  $('shotLabel').onchange = () => {
    // Blur precedes the next click. Commit text synchronously to keep that
    // click and the existing clip elements alive. Labels never alter assets.
    const label = $('shotLabel').value
    if (
      /[^\t\n\r\x20-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u.test(label) ||
      [...label].length > 64
    ) {
      $('shotLabel').value = cut.shots[selected].label
      alertUser('Choose a label of up to 64 printable characters.')
      return
    }
    if (label === cut.shots[selected].label) return
    recordEdit()
    const shots = cut.project.shots.slice()
    shots[selected] = { ...shots[selected], label }
    const project = { ...cut.project, shots }
    cut = { ...cut, project, ...timeline(project) }
    preview.load(project, cut.scenes, cut.audio, cut.shots[selected].start + 1)
    autosave()
  }
  $('shotLabel').onkeydown = (event) => {
    if (event.key === 'Enter') event.target.blur()
  }

  function nameFilm(fresh) {
    preview.pause()
    modal(
      fresh ? 'New film' : 'Rename film',
      '<form id="nameFilm"><label>Film name<input id="newTitle" required maxlength="80"></label><button class="primary"></button></form>',
    )
    $('newTitle').value = fresh ? 'Untitled film' : cut.project.title
    $('newTitle').select()
    $('nameFilm').querySelector('button').textContent = fresh
      ? 'Start with Studio poster'
      : 'Rename'
    $('nameFilm').onsubmit = (event) => {
      event.preventDefault()
      const title = $('newTitle').value.trim()
      if (!title) return
      $('dialog').close()
      if (fresh) load({ title, shots: [{ recipe: getPoster() }] })
      else edit({ title })
    }
  }
  $('newFilm').onclick = () => nameFilm(true)
  $('rename').onclick = () => nameFilm(false)

  function choose(add) {
    preview.pause()
    modal(
      add ? 'Add shot' : 'Replace scene',
      '<h2>Studio &amp; library</h2><div class="gallery" id="mine"></div><h2>Inspiration</h2><div class="gallery" id="inspire"></div>',
      true,
    )
    function select(recipe) {
      $('dialog').close()
      if (add) {
        const shots = [...cut.project.shots, { recipe, seconds: Math.min(4, 48 - cut.seconds) }]
        focusShot(shots, shots.length - 1)
      } else editShot({ recipe }, cut.shots[selected].start + 1)
    }
    for (const recipe of [getPoster(), ...readLibrary().map((item) => item.recipe)]) {
      $('mine').append(tile(recipe, () => select(recipe)))
    }
    for (const recipe of ideas) $('inspire').append(tile(recipe, () => select(recipe)))
  }
  $('addShot').onclick = () => choose(true)
  $('replaceShot').onclick = () => choose(false)
  $('editShot').onclick = async () => {
    preview.pause()
    lock(true)
    try {
      await editPoster(cut.shots[selected].recipe)
      $('updateShot').hidden = false
      show(false)
    } catch (error) {
      report(error)
    } finally {
      lock(false)
    }
  }
  $('updateShot').onclick = async () => {
    show(true)
    if (await editShot({ recipe: getPoster() }, cut.shots[selected].start + 1))
      $('updateShot').hidden = true
    else show(false)
  }

  function seek(t) {
    preview.pause()
    preview.seek(t)
  }
  $('playFilm').onclick = $('monitor').onclick = () =>
    preview.playing ? preview.pause() : preview.play()
  let scrubPlaying = false
  $('seekFilm').onpointerdown = (event) => {
    scrubPlaying = preview.playing
    preview.pause()
    event.target.setPointerCapture(event.pointerId)
  }
  $('seekFilm').onlostpointercapture = () => {
    if (scrubPlaying && preview.time < cut.seconds) preview.play()
    scrubPlaying = false
  }
  $('seekFilm').oninput = (event) => preview.seek(event.target.valueAsNumber)
  $('wave').onpointerdown = (event) => {
    $('wave').setPointerCapture(event.pointerId)
    $('wave').onpointermove(event)
  }
  $('wave').onpointermove = (event) => {
    const rect = $('wave').getBoundingClientRect()
    if ($('wave').hasPointerCapture(event.pointerId))
      seek(((event.clientX - rect.left) / rect.width) * cut.seconds)
  }
  function jump(index) {
    // A paused transport should land on visible artwork after a dip to black.
    const offset = !preview.playing && cut.shots[index - 1]?.transition === 'fade' ? 0.52 : 0
    preview.seek(cut.shots[index].start + offset)
  }
  $('previousShot').onclick = () => jump(Math.max(0, selected - 1))
  $('nextShot').onclick = () => jump(selected + 1)
  $('muteFilm').onclick = () => {
    muted = !muted
    preview.mute(muted)
    controls('muteFilm', muted ? 'Unmute preview' : 'Mute preview', muted ? 'silent' : 'volume')
    $('muteFilm').title = $('muteFilm').getAttribute('aria-label')
  }
  $('fullFilm').hidden = !document.fullscreenEnabled
  $('fullFilm').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await $('screening').requestFullscreen()
    } catch (error) {
      report(error)
    }
  }
  $('filmOpen').onclick = () => {
    preview.pause()
    $('projectFile').click()
  }
  $('projectFile').onchange = async (event) => {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    try {
      if (file.size > 128 * 1024) throw new Error('Choose a film project smaller than 128 KB.')
      // Preserve duplicate keys for the same strict parser as the CLI.
      await load(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()))
    } catch (error) {
      report(error)
    }
  }

  async function video(current, settings) {
    const controller = new AbortController()
    const dialog = $('encoding')
    dialog.oncancel = $('cancelFilm').onclick = () => controller.abort()
    $('percentage').value = '0%'
    $('encodeProgress').value = 0
    dialog.showModal()
    try {
      return await encodeFilm({
        ...settings,
        seconds: current.seconds,
        draw: deliveryPainter(current, settings, controller.signal),
        audio: current.audio,
        signal: controller.signal,
        onProgress: (value) => {
          $('encodeProgress').value = value
          $('percentage').value = Math.floor(value * 100) + '%'
        },
      })
    } finally {
      dialog.close()
    }
  }

  $('filmExport').onclick = async () => {
    preview.pause()
    const current = cut
    const { width, height, project, audio } = current
    const settings = { width, height, fps: 24, sound: Boolean(audio) }
    const frame = preview.time
    const save = (blob, ext) => download({ seed: project.title, variant: 'film' }, blob, ext)
    const high = { ...settings, width: width * 1.5, height: height * 1.5 }
    const [standard, large] = await Promise.all([canEncode(settings), canEncode(high)])
    if ($('cinemaPage').hidden || cut !== current || $('dialog').open) return
    modal('Export film')
    if (large) {
      action(
        'High resolution WebM',
        high.width +
          ' × ' +
          high.height +
          ' · 24 fps · ' +
          current.seconds +
          's' +
          (audio ? ' · Stereo' : ''),
        'film',
        async () => save(await video(current, high), 'webm'),
      )
    }
    if (standard) {
      action(
        'WebM video',
        width +
          ' × ' +
          height +
          ' · 24 fps · ' +
          current.seconds +
          's' +
          (audio ? ' · Stereo' : ''),
        'film',
        async () => save(await video(current, settings), 'webm'),
      )
    } else if (!large) {
      const hint = document.createElement('p')
      hint.textContent =
        'Video encoding is unavailable here. Use the HTML player or open this project in Chrome over HTTPS or localhost.'
      $('content').append(hint)
    }
    action('HTML player', 'Self-contained film · works offline', 'play', async () =>
      save(await api('film', project), 'html'),
    )
    if (audio)
      action('Soundtrack WAV', 'Stereo · 48 kHz · ' + current.seconds + 's', 'music', () =>
        save(soundtrack(audio), 'wav'),
      )
    action('Project JSON', 'Editable shots, camera settings and score', 'code', () =>
      save(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), 'json'),
    )
    action(
      'Current frame',
      timecode(frame) + ' · ' + width + ' × ' + height + ' PNG',
      'image',
      async () => {
        const blob = await new Promise((resolve) => $('monitor').toBlob(resolve))
        if (!blob) throw new Error('Could not capture the current frame.')
        save(blob, 'png')
      },
    )
  }

  document.addEventListener('keydown', (event) => {
    if (
      $('cinemaPage').hidden ||
      busy ||
      $('dialog').open ||
      $('encoding').open ||
      event.target.matches('input, select')
    )
      return
    if (event.metaKey || event.ctrlKey) {
      if (event.key.toLowerCase() === 'z') {
        event.preventDefault()
        $(event.shiftKey ? 'filmRedo' : 'filmUndo').click()
      }
      return
    }
    if (event.code === 'Space' && !event.target.matches('button:focus-visible')) {
      event.preventDefault()
      $('playFilm').click()
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      seek(preview.time + (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 1 : 1 / 24))
    }
  })
  return { leave: () => show(false) }
}
