// Render the same simulated instant for the frame, track lights and score.
// The detached stage is independent of the display's resolution and RAF clock.
export async function renderResonanceFilm({
  drivers,
  model,
  selectedName,
  day,
  rate,
  indices,
  scale,
  labels,
  audio,
  signal,
  onProgress,
}) {
  const width = 1280,
    height = 720,
    strip = 72,
    seconds = 20
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height - strip
  const stage = drivers.createResonanceStage(canvas)
  const tracks = model.worlds.flatMap((w, i) =>
    w.period ? [{ ...w, enabled: indices.includes(i) }] : [],
  )
  const slot = Math.min(185, (width - 36) / tracks.length)
  const first = (width - tracks.length * slot) / 2
  try {
    return await drivers.encodeFilm({
      width,
      height,
      seconds,
      fps: 30,
      signal,
      onProgress,
      audio: audio?.score(model, day, rate, indices, seconds),
      draw(ctx, t) {
        const now = day + t * rate
        stage.draw(model, now, selectedName, { scale, labels, caption: true })
        ctx.drawImage(canvas, 0, 0)
        ctx.fillStyle = '#0e1424'
        ctx.fillRect(0, height - strip, width, strip)
        ctx.fillStyle = '#313952'
        ctx.fillRect(0, height - strip, width, 1)
        ctx.textBaseline = 'middle'
        ctx.textAlign = 'center'
        for (const [i, w] of tracks.entries()) {
          const x = first + (i + 0.5) * slot
          // Let the light decay for the same duration on every track.
          const phase = (now / w.period + w.phase) % 1
          const age = (phase * w.period) / rate
          const strength = w.enabled && age <= t + 1e-8 ? Math.exp(-age * 6) : 0
          ctx.fillStyle = w.color
          ctx.globalAlpha = w.enabled ? 0.9 : 0.25
          ctx.font = '650 18px Inter, system-ui'
          ctx.fillText(w.label, x - 49, height - 36)
          ctx.fillStyle = '#f1f4ff'
          ctx.font = '500 14px Inter, system-ui'
          ctx.fillText(Number(w.period.toPrecision(4)) + ' d', x + 13, height - 36, 89)
          ctx.fillStyle = w.color
          ctx.globalAlpha = w.enabled ? 0.22 + strength * 0.78 : 0.05
          ctx.fillRect(x - slot * 0.42, height - 12, slot * 0.84, 3)
          ctx.globalAlpha = strength * 0.22
          ctx.fillRect(x - slot * 0.42, height - strip + 1, slot * 0.84, strip - 13)
        }
        ctx.globalAlpha = 1
      },
    })
  } finally {
    stage.destroy()
    canvas.width = canvas.height = 0
  }
}
