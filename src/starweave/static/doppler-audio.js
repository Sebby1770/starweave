// Stylized sonification. A stellar velocity of −K raises the note by three
// semitones, +K lowers it by three. The planet's projected x sets the pan.
export function dopplerAudio() {
  const rate = 48000
  const tau = 2 * Math.PI
  const attack = 0.06
  // Frequency multiple, detuning in Hz and amplitude. The quiet upper
  // partials beat slowly against the core even at a steady velocity.
  const voices = [
    [1, 0, 0.152],
    [0.5, 0, 0.067],
    [1, 0.31, 0.041],
    [2, -0.27, 0.036],
    [3, 0.62, 0.022],
    [4, -0.53, 0.012],
  ]
  let context, live

  function controls({ velocity, x }) {
    if (!Number.isFinite(velocity) || !Number.isFinite(x))
      throw new RangeError('Choose a finite velocity and position.')
    const pitch = 220 * 2 ** (-Math.max(-2, Math.min(2, velocity)) / 4)
    return { pitch, pan: Math.max(-0.82, Math.min(0.82, 0.62 * x)) }
  }

  async function enable() {
    try {
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext
      if (!Audio) return false
      if (!context || context.state === 'closed') context = new Audio()
      const audio = context
      if (!audio.createStereoPanner) return false
      if (audio.state !== 'running') await audio.resume()
      return context === audio && audio.state === 'running'
    } catch {
      return false
    }
  }

  function sync(velocity, x) {
    if (context?.state !== 'running' || !Number.isFinite(velocity) || !Number.isFinite(x))
      return stop()
    const { pitch, pan } = controls({ velocity, x })
    const now = context.currentTime
    if (live) {
      // Smooth irregular animation timestamps without restarting oscillators.
      live.panner.pan.setTargetAtTime(pan, now, 0.014)
      live.sources.forEach((source, i) => {
        const [ratio, delta] = voices[i]
        source.frequency.setTargetAtTime(pitch * ratio + delta, now, 0.014)
      })
      return
    }
    const panner = context.createStereoPanner()
    const bus = context.createGain()
    panner.pan.value = pan
    bus.gain.setValueAtTime(0, now)
    bus.gain.linearRampToValueAtTime(1, now + attack)
    bus.connect(panner)
    panner.connect(context.destination)
    const sources = voices.map(([ratio, delta, level]) => {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      gain.gain.value = level
      oscillator.frequency.value = pitch * ratio + delta
      oscillator.connect(gain)
      gain.connect(bus)
      oscillator.start(now)
      return oscillator
    })
    live = { sources, bus, panner, start: now }
  }

  function stop() {
    if (!live) return
    const { sources, bus, panner, start } = live
    live = null
    const now = context.currentTime
    const end = now + 0.032
    // A new note may already be playing when this release finishes.
    bus.gain.cancelScheduledValues(now)
    bus.gain.setValueAtTime(Math.min(1, (now - start) / attack), now)
    bus.gain.linearRampToValueAtTime(0, end)
    sources[0].onended = () => {
      bus.disconnect()
      panner.disconnect()
    }
    for (const oscillator of sources) oscillator.stop(end)
  }

  function score(frameAt, seconds = 12) {
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 60)
      throw new RangeError('Choose a duration up to 60 seconds.')
    const frames = Math.max(1, Math.round(rate * seconds))
    const left = new Float32Array(frames),
      right = new Float32Array(frames)
    const step = rate / 240
    let a = controls(frameAt(0))
    let phase = 0
    // Interpolate control points at audio rate. Integrating frequency keeps
    // the oscillator phase continuous even on a rapidly changing orbit.
    for (let i = 0; i < frames; i += step) {
      const n = Math.min(step, frames - i)
      const b = controls(frameAt(Math.min(seconds, (i + n) / rate)))
      for (let j = 0; j < n; j++) {
        const k = i + j
        const pan = ((1 + a.pan + ((b.pan - a.pan) * j) / n) * tau) / 8
        let wave = 0
        for (const [ratio, delta, level] of voices)
          wave += level * Math.sin(ratio * phase + (tau * delta * k) / rate)
        phase += (tau * (a.pitch + ((b.pitch - a.pitch) * (j + 0.5)) / n)) / rate
        wave *= Math.min(1, k / (attack * rate), (frames - 1 - k) / (rate * 0.2))
        left[k] = Math.cos(pan) * wave
        right[k] = Math.sin(pan) * wave
      }
      a = b
    }
    return { left, right, sampleRate: rate }
  }

  function wav(frameAt, seconds) {
    const { left, right } = score(frameAt, seconds)
    const bytes = new Uint8Array(44 + left.length * 4)
    const view = new DataView(bytes.buffer)
    const u32 = (i, v) => view.setUint32(i, v, true)
    const u16 = (i, v) => view.setUint16(i, v, true)
    bytes.set(new TextEncoder().encode('RIFF    WAVEfmt '))
    u32(4, bytes.length - 8)
    u32(16, 16)
    u16(20, 1)
    u16(22, 2)
    u32(24, rate)
    u32(28, rate * 4)
    u16(32, 4)
    u16(34, 16)
    bytes.set(new TextEncoder().encode('data'), 36)
    u32(40, bytes.length - 44)
    for (let i = 0; i < left.length; i++) {
      view.setInt16(44 + i * 4, Math.round(32767 * left[i]), true)
      view.setInt16(46 + i * 4, Math.round(32767 * right[i]), true)
    }
    return bytes
  }

  return { enable, sync, stop, score, wav }
}
