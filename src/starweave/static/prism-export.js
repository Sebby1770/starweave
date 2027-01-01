// PNG and video use the same composition. A fixed graph layout keeps the
// labels and cursor in sync with the selected bin in the live viewer.
function layer(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function measured(value, error) {
  const places = Math.max(0, Math.min(6, 1 - Math.floor(Math.log10(error))))
  const format = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  })
  return format.format(value) + ' ± ' + format.format(error) + ' ppm'
}

function composition(drawLimb, { source, report, plot }, scale = 1) {
  const { windows, result, baseline } = report
  const band = windows
    .slice(2, 4)
    .map((n) => Number(n.toPrecision(7)))
    .join('–')
  const instrument = (source.instrument.startsWith('NIRSpec') ? 'JWST ' : '') + source.instrument
  const contrast = (result.excess > 0 ? '+' : '') + measured(result.excess, result.error)
  const chart = layer(1200 * scale, 214 * scale)
  const mint = '#75f6dc',
    light = '#f3f6ff',
    muted = '#bcc9df'
  return (ctx, frame) => {
    ctx.save()
    ctx.scale(scale, scale)
    ctx.fillStyle = '#080d18'
    ctx.fillRect(0, 0, 1280, 720)
    drawLimb(ctx, 1280, 394, frame)
    const shade = ctx.createLinearGradient(0, 0, 1280, 0)
    shade.addColorStop(0, '#040914e6')
    shade.addColorStop(0.24, '#04091470')
    shade.addColorStop(0.34, '#04091400')
    shade.addColorStop(0.72, '#04091400')
    shade.addColorStop(1, '#040914af')
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, 1280, 394)
    function text(str, x, y, size, color = light, weight = 530, max = 340) {
      ctx.font = weight + ' ' + size + 'px Inter, sans-serif'
      ctx.fillStyle = color
      ctx.fillText(str, x, y, max)
    }
    // Match the orbital mark at the top of Studio.
    ctx.lineWidth = 1.5
    ctx.strokeStyle = '#c2acff'
    for (let i = 0; i < 3; i++) {
      ctx.beginPath()
      ctx.ellipse(56, 48, 15, 5.25, ((i - 2 / 3) * Math.PI) / 3, 0, 2 * Math.PI)
      ctx.stroke()
    }
    text('STARWEAVE   /   PRISM', 84, 53, 14, '#d9cfff', 700)
    text(source.planet, 40, 211, 50, light, 620, 298)
    text(instrument + '   ·   ' + source.rows.length + ' bins', 42, 245, 17, muted, 480, 281)
    text('Band contrast   /   ' + band + ' µm', 42, 318, 15, mint, 560, 280)
    text(contrast, 40, 356, 31, light, 580, 300)
    ctx.textAlign = 'right'
    text('BIN   ' + (frame.index + 1) + '   /   ' + source.rows.length, 1238, 53, 14, muted, 650)
    text('Wavelength', 1238, 145, 16, muted)
    const tint = 'hsl(' + (256 - 110 * Math.min(1, frame.wavelength / 5.5)) + ',95%,80%)'
    text(frame.wavelength.toFixed(5) + ' µm', 1240, 196, 40, tint, 600, 264)
    text('Transit depth', 1238, 248, 16, muted)
    text(measured(frame.depth, frame.uncertainty), 1240, 284, 26, light, 570, 260)
    text('Illustration in false color', 1238, 360, 13, muted, 430)
    text(source.reference || 'Local measurements', 1238, 701, 13, muted, 450)
    ctx.textAlign = 'left'
    text('Transit depth (ppm)', 40, 437, 22, light, 610)
    function key(x, label, color) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(x, 431, 4.5, 0, 2 * Math.PI)
      ctx.fill()
      text(label, x + 14, 436, 15, color)
    }
    key(883, 'Measurements', '#a7c7f5')
    key(1042, 'Continuum', '#c1a2ff')
    key(1177, 'Band', mint)
    plot(chart, frame, scale)
    ctx.drawImage(chart, 40, 456, 1200, 214)
    text(
      (baseline === 'linear' ? 'Linear' : 'Flat') +
        ' continuum   ·   Errors assume fixed windows and independent bins',
      40,
      701,
      13,
      muted,
      450,
      690,
    )
    ctx.restore()
  }
}

export function prismExport(workspace, state) {
  const { drivers, save, action, content, dialog, message, modal } = workspace
  const { selected, audio, frameAt } = state
  const seconds = 16
  function write(type, blob) {
    save('prism-spectrum.' + type, blob)
    dialog.close()
  }
  function still() {
    const canvas = layer(1920, 1080)
    composition(drivers.drawLimb, state, 1.5)(canvas.getContext('2d'), selected)
    canvas.toBlob((blob) => {
      if (blob) write('png', blob)
      else {
        modal('Image unavailable')
        message('The browser could not create a PNG.')
      }
    })
  }
  function sound() {
    write('wav', new Blob([audio.wav(frameAt, seconds)], { type: 'audio/wav' }))
  }
  async function movie() {
    modal('Rendering the spectrum')
    const ctrl = new AbortController()
    const progress = document.createElement('progress')
    progress.value = 0
    progress.style.width = '100%'
    progress.setAttribute('aria-label', 'Film progress')
    content.append(
      progress,
      action('Cancel', () => dialog.close(), 'close'),
    )
    dialog.addEventListener('close', () => ctrl.abort(), { once: true })
    const active = () => dialog.open && progress.isConnected && !ctrl.signal.aborted
    try {
      const render = composition(drivers.drawLimb, state)
      const blob = await drivers.encodeFilm({
        width: 1280,
        height: 720,
        fps: 30,
        seconds,
        signal: ctrl.signal,
        audio: audio.score(frameAt, seconds),
        onProgress: (value) => (progress.value = value),
        draw: (ctx, t) => render(ctx, frameAt(t)),
      })
      if (active()) write('webm', blob)
    } catch (error) {
      if (active()) {
        modal('Movie unavailable')
        message(error.message)
      }
    }
  }
  content.append(action('Spectrum PNG · 1920 × 1080', still, 'image'))
  content.append(action('Spectrum WAV · 16 seconds', sound, 'music'))
  if (globalThis.VideoEncoder && globalThis.VideoFrame)
    content.append(action('Spectrum WebM · with sound', movie, 'film'))
}
