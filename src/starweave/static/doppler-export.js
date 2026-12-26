// Render each film frame from absolute orbital phase and a cached chart.
// No screen capture, timers, or reads from mutable UI state.
export function dopplerExport({
  drivers,
  current,
  phase,
  tools,
  audio,
  charts,
  dialog,
  content,
  action,
  save,
  modal,
  message,
}) {
  const { source: s, model: m, first } = current
  const seconds = 12
  const frameAt = (t) => tools.at(m, t / seconds)
  function write(name, blob) {
    save('doppler-' + name, blob)
    dialog.close()
  }
  const file = (label, icon, name, type, render) =>
    content.append(action(label, () => write(name, new Blob([render()], { type })), icon))
  file(
    'Doppler report JSON',
    'code',
    'fit.json',
    'application/json',
    () => JSON.stringify(tools.report(current), null, 2) + '\n',
  )
  file('Velocities CSV', 'download', 'velocities.csv', 'text/csv', () => tools.table(current))
  file(
    'Periodogram CSV',
    'download',
    'periodogram.csv',
    'text/csv',
    () =>
      [
        'period_days,circular_power',
        ...current.periods.map((p, i) => p + ',' + current.power[i]),
      ].join('\n') + '\n',
  )
  function layer(w, h) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    return canvas
  }
  function composer() {
    const sky = layer(1280, 370),
      band = layer(1196, 20),
      curve = layer(1196, 191),
      cursor = layer(1196, 191)
    const stage = drivers.createDopplerStage(sky)
    const layout = charts.chart(curve, current, 'Folded')
    function draw(ctx, f) {
      ctx.save()
      ctx.scale(ctx.canvas.width / 1280, ctx.canvas.height / 720)
      ctx.fillStyle = '#0c101b'
      ctx.fillRect(0, 0, 1280, 720)
      stage.draw(f)
      ctx.drawImage(sky, 0, 0)
      function text(str, x, y, size, color = '#f4f6ff', weight = 550) {
        ctx.fillStyle = color
        ctx.font = weight + ' ' + size + 'px Inter, sans-serif'
        ctx.fillText(str, x, y, 560)
      }
      text('STARWEAVE   /   DOPPLER', 42, 39, 13, '#baa9ff', 700)
      text(s.name, 42, 83, 36)
      text(s.instrument + '  ·  ' + s.time.length + ' velocities', 42, 112, 15, '#bdc6dd')
      ctx.textAlign = 'right'
      text(
        (f.rv > 0 ? '+' : '') + f.rv.toFixed(1) + ' m/s',
        1238,
        56,
        30,
        f.rv > 0 ? '#ffb6a4' : '#96cfff',
      )
      text(f.rv > 0 ? 'Moving away' : 'Approaching', 1238, 82, 15, '#ccd6ed')
      text('Illustrative orbit and spectrum', 1238, 389, 12, '#9da9c6')
      ctx.textAlign = 'left'
      text(
        (first ? 'Second signal' : 'Orbit fit') +
          '   ·   ' +
          Number(m.period.toPrecision(7)) +
          ' days   ·   ' +
          m.amplitude.toFixed(2) +
          ' m/s semi-amplitude',
        42,
        389,
        15,
        '#dcdff6',
      )
      charts.band(band, f.velocity)
      ctx.drawImage(band, 42, 405)
      text('Velocity by orbital phase', 42, 466, 19)
      ctx.textAlign = 'right'
      text('●  ' + (first ? 'After subtraction' : 'Observed'), 999, 465, 13, '#7cf6da')
      if (m.testRms != null) text('●  Test', 1086, 465, 13, '#ffbc80')
      text(
        '━  ' + (current.options.eccentric ? 'Eccentric' : 'Circular') + ' fit',
        1238,
        465,
        13,
        '#c3acff',
      )
      ctx.drawImage(curve, 42, 486)
      charts.cursor(cursor, layout, f)
      ctx.drawImage(cursor, 42, 486)
      text(s.reference ?? 'Local data', 1238, 705, 11, '#adb8d1')
      ctx.restore()
    }
    return { draw, destroy: () => stage.destroy() }
  }
  function still() {
    const canvas = layer(1920, 1080),
      scene = composer()
    try {
      scene.draw(canvas.getContext('2d'), tools.at(m, phase))
      canvas.toBlob((blob) => {
        if (blob) save('doppler-orbit.png', blob)
      })
      dialog.close()
    } finally {
      scene.destroy()
    }
  }
  async function movie() {
    modal('Rendering one orbit')
    const ctl = new AbortController()
    const progress = document.createElement('progress')
    progress.style.width = '100%'
    progress.setAttribute('aria-label', 'Film progress')
    content.append(
      progress,
      action('Cancel', () => dialog.close(), 'close'),
    )
    dialog.addEventListener('close', () => ctl.abort(), { once: true })
    const scene = composer()
    try {
      const blob = await drivers.encodeFilm({
        width: 1280,
        height: 720,
        seconds,
        fps: 30,
        signal: ctl.signal,
        audio: audio.score(frameAt, seconds),
        onProgress: (v) => (progress.value = v),
        draw: (ctx, t) => scene.draw(ctx, frameAt(t)),
      })
      if (dialog.open && progress.isConnected && !ctl.signal.aborted) write('orbit.webm', blob)
    } catch (e) {
      if (!ctl.signal.aborted && dialog.open && progress.isConnected) {
        modal('Movie unavailable')
        message(e.message)
      }
    } finally {
      scene.destroy()
    }
  }
  content.append(action('Orbit PNG · 1920 × 1080', still, 'image'))
  file('Orbit WAV · 12 seconds', 'music', 'orbit.wav', 'audio/wav', () =>
    audio.wav(frameAt, seconds),
  )
  if (globalThis.VideoEncoder && globalThis.VideoFrame)
    content.append(action('Orbit WebM · with sound', movie, 'film'))
  message(
    'Check the fit with starweave voyager --verify-doppler. The report includes any local CSV measurements. The movie and score cover one cycle of the displayed signal.',
  )
}
