// Export an immutable snapshot of the completed run, never draft controls.
export function gravityExport({
  drivers,
  audio,
  tones,
  dialog,
  content,
  action,
  message,
  modal,
  save,
  data,
  input,
  result,
  diagnostics,
  focus,
  sample,
  options,
}) {
  const { count, dt } = result
  const file = (name, blob) => {
    save('gravity-' + name, blob)
    dialog.close()
  }
  function csv() {
    const fields = Object.keys(diagnostics.series)
    const header = [
      'day',
      'planet',
      'run',
      'x_au',
      'y_au',
      'vx_au_per_day',
      'vy_au_per_day',
      'radius_au',
      'speed_km_s',
      'position_gap_km',
      'stellar_speed_m_s',
      'energy_drift_ppm',
      'angular_momentum_drift',
    ]
    const rows = [header.join(',')]
    const name = input.bodies[focus].name
    const quoted = '"' + name.replace(/"/g, '""') + '"'
    const stride = (input.bodies.length + 1) * 4
    for (let i = 0; i < count; i++) {
      const k = i * stride + 4 * (focus + 1)
      for (const key of ['baseline', 'experiment']) {
        const run = result[key]
        const state = run.state.subarray(k, k + 4)
        const values = fields.map((f) => diagnostics.series[f][key][i])
        rows.push([i * dt, quoted, key, ...state, ...values, run.angular[i]].join(','))
      }
    }
    file('trajectories.csv', new Blob([rows.join('\n'), '\n'], { type: 'text/csv' }))
  }
  function snapshot() {
    const raw = data.snapshot(input, result, sample)
    file(
      'snapshot.json',
      new Blob([JSON.stringify(raw, null, 2) + '\n'], { type: 'application/json' }),
    )
  }
  function still() {
    const canvas = document.createElement('canvas')
    canvas.width = 1920
    canvas.height = 1080
    const stage = drivers.createGravityStage(canvas)
    try {
      stage.draw(input, result, sample, { ...options, caption: true })
      canvas.toBlob((blob) => {
        if (blob) save('gravity-system.png', blob)
      })
      dialog.close()
    } finally {
      stage.destroy()
    }
  }
  // Use the same time mapping for the movie and its downloadable score.
  const fps = 30
  const duration = Math.min(48, Math.max(8, Math.ceil((count - 1) / 64)))
  const rate = ((count - 1) * dt) / duration
  async function movie() {
    modal('Rendering trajectory')
    const control = new AbortController()
    const abort = () => control.abort()
    const progress = document.createElement('progress')
    progress.style.width = '100%'
    progress.setAttribute('aria-label', 'Movie progress')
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
    dialog.addEventListener('close', abort, { once: true })
    let stage
    const width = 1280,
      height = 720
    try {
      const blob = await drivers.encodeFilm({
        width,
        height,
        seconds: duration,
        audio: tones.count ? audio.score(tones, 0, rate, tones.indices, duration) : null,
        fps,
        signal: control.signal,
        onProgress: (value) => (progress.value = value),
        draw(ctx, t) {
          stage ??= drivers.createGravityStage(ctx.canvas)
          const frame = ((count - 1) * t) / duration
          stage.draw(input, result, frame, { ...options, caption: true })
        },
      })
      if (!control.signal.aborted && dialog.open && progress.isConnected) file('orbits.webm', blob)
    } catch (error) {
      if (control.signal.aborted || !dialog.open || !progress.isConnected) return
      modal('Movie unavailable')
      message(error.message)
      message('WebM export requires compatible WebCodecs support.')
    } finally {
      stage?.destroy()
      dialog.removeEventListener('close', abort)
    }
  }
  content.append(
    action('Gravity snapshot JSON', snapshot, 'code'),
    action('Trajectory CSV · ' + input.bodies[focus].name, csv, 'download'),
    action('Orbit PNG · 1920 × 1080', still, 'image'),
  )
  if (tones.count)
    content.append(
      action(
        'Orbit WAV · ' + duration + ' seconds',
        () => {
          file(
            'orbits.wav',
            new Blob([audio.wav(tones, 0, rate, tones.indices, duration)], { type: 'audio/wav' }),
          )
        },
        'music',
      ),
    )
  if (globalThis.VideoEncoder && globalThis.VideoFrame && count > 1)
    content.append(
      action(tones.count ? 'Orbit WebM · with sound' : 'Orbit WebM · silent', movie, 'film'),
    )
  message(
    'The snapshot saves both simulations at this time. Reopen it with Load or check it with starweave voyager --verify-gravity. The CSV includes both trajectories for the tracked planet.',
  )
}
