// The clock comes from the orbital model. The instrument is an artistic
// mapping of the eight possible orbit ranks onto a D major pentatonic scale.
const keys = [74, 71, 69, 66, 64, 62, 59, 57]
const positions = [0.38, 0.71, 0.23, 0.56, 0.8, 0.32, 0.66, 0.48]
const waveRate = 44100
const filmRate = 48000
const tones = new Map()

// Build the stereo samples once per pitch. A quick octave attack gives
// each crossing a distinct onset, then the detuned partial rings out.
function bell(index, hz) {
  if (!tones.has(hz)) tones.set(hz, [])
  const cache = tones.get(hz)
  if (cache[index]) return cache[index]
  const length = Math.round(hz * 2.4)
  const step = (2 * Math.PI * 440 * 2 ** ((keys[index] - 69) / 12)) / hz
  const left = new Float32Array(length)
  const right = new Float32Array(length)
  const l = Math.sqrt(1 - positions[index])
  const r = Math.sqrt(positions[index])
  const decay = Math.exp((-4.9 + 0.23 * index) / hz)
  const damp = Math.exp(-12 / hz)
  const release = Math.exp(-2.3 / hz)
  const delay = Math.round(0.173 * hz)
  let body = 0.119,
    strike = 0.048,
    air = 0.026
  for (let i = 0; i < length; i++) {
    const theta = i * step
    const core = body * Math.sin(theta)
    const chime = strike * (Math.sin(2.003 * theta) + 0.45 * Math.sin(3.013 * theta))
    const halo = air * (Math.sin(0.997 * theta) + 0.48 * Math.sin(0.5 * theta))
    const attack = Math.min(1, i / (hz * 0.006))
    const fade = Math.min(1, (length - 1 - i) / (hz * 0.18))
    const dry = attack * (core + chime)
    const wet = attack * halo
    left[i] = fade * (l * dry + r * wet + (i >= delay ? 0.185 * right[i - delay] : 0))
    right[i] = fade * (r * dry + l * wet + (i >= delay ? 0.185 * left[i - delay] : 0))
    body *= decay
    strike *= damp
    air *= release
  }
  return (cache[index] = [left, right])
}

// Use the same transfer function on the live mix and the exported samples.
// The soft knee keeps simultaneous alignments below full scale.
const limit = (x) => 0.92 * Math.tanh(2.6 * Math.max(-1, Math.min(1, x)))
const curve = Float32Array.from({ length: 4097 }, (_, i) => limit(i / 2048 - 1))

function voices(model, indices) {
  let mask = 0
  for (const i of indices) {
    if (Number.isInteger(i) && i >= 0 && i < keys.length && model.worlds[i]?.period > 0)
      mask |= 1 << i
  }
  return mask
}

// Generate the bells directly at the target rate so film audio avoids a
// resampling step. Both formats use the same limiter and 80 ms closing fade.
function mix(model, day, rate, indices, seconds, hz) {
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 60)
    throw new RangeError('Choose a duration up to 60 seconds')
  const frames = Math.max(1, Math.round(hz * seconds))
  const left = new Float32Array(frames)
  const right = new Float32Array(frames)
  const mask = voices(model, indices)
  if (mask && rate > 0) {
    for (const beat of model.beats(day, day + seconds * rate)) {
      if (!(mask & (1 << beat.index))) continue
      const at = Math.round(((beat.day - day) / rate) * hz)
      const [l, r] = bell(beat.index, hz)
      const end = Math.min(l.length, frames - at)
      for (let i = 0; i < end; i++) {
        left[at + i] += l[i]
        right[at + i] += r[i]
      }
    }
  }
  return { sampleRate: hz, left, right }
}

function finish(sample, remaining, hz) {
  return Math.min(1, remaining / (hz * 0.08)) * limit(sample)
}

function score(model, day, rate, indices, seconds = 20) {
  const audio = mix(model, day, rate, indices, seconds, filmRate)
  for (const channel of [audio.left, audio.right]) {
    for (let i = 0; i < channel.length; i++)
      channel[i] = finish(channel[i], channel.length - 1 - i, filmRate)
  }
  return audio
}

function wav(model, day, rate, indices, seconds = 20) {
  const { left, right } = mix(model, day, rate, indices, seconds, waveRate)
  const frames = left.length
  const bytes = new Uint8Array(44 + frames * 4)
  const header = new DataView(bytes.buffer)
  const u32 = (i, v) => header.setUint32(i, v, true)
  const u16 = (i, v) => header.setUint16(i, v, true)
  bytes.set(new TextEncoder().encode('RIFF    WAVEfmt '))
  u32(4, bytes.length - 8)
  u32(16, 16)
  u16(20, 1) // PCM
  u16(22, 2) // stereo
  u32(24, waveRate)
  u32(28, waveRate * 4)
  u16(32, 4)
  u16(34, 16)
  bytes.set(new TextEncoder().encode('data'), 36)
  u32(40, bytes.length - 44)
  for (let i = 0; i < frames; i++) {
    const remaining = frames - 1 - i
    header.setInt16(44 + 4 * i, Math.round(32767 * finish(left[i], remaining, waveRate)), true)
    header.setInt16(46 + 4 * i, Math.round(32767 * finish(right[i], remaining, waveRate)), true)
  }
  return bytes
}

export function createResonanceAudio() {
  const buffers = new Map()
  let context, run

  async function enable() {
    try {
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext
      if (!Audio) return false
      if (!context || context.state === 'closed') context = new Audio()
      const current = context
      if (current.state !== 'running') await current.resume()
      return context === current && current.state === 'running'
    } catch {
      return false
    }
  }

  function disconnectIfIdle(transport) {
    if (transport !== run && !transport.sources.size) {
      transport.shaper.disconnect()
      transport.gain.disconnect()
    }
  }

  function stop() {
    if (!run) return
    const now = context.currentTime
    // A short release avoids a click on pause, scrub or mute. Each new
    // transport owns its gain so a quick restart can't revive an old note.
    run.gain.gain.setValueAtTime(1, now)
    run.gain.gain.linearRampToValueAtTime(0, now + 0.01)
    const previous = run
    run = null
    for (const voice of previous.sources) voice.stop(now + 0.01)
    disconnectIfIdle(previous)
  }

  function play(index, at) {
    if (!buffers.has(index)) {
      const channels = bell(index, waveRate)
      const buffer = context.createBuffer(2, channels[0].length, waveRate)
      channels.forEach((channel, i) => buffer.copyToChannel(channel, i))
      buffers.set(index, buffer)
    }
    const source = context.createBufferSource()
    const transport = run
    source.buffer = buffers.get(index)
    source.connect(transport.shaper)
    source.onended = () => {
      transport.sources.delete(source)
      disconnectIfIdle(transport)
    }
    transport.sources.add(source)
    source.start(Math.max(at, context.currentTime))
  }

  function sync(model, day, rate, indices) {
    const mask = voices(model, indices)
    if (!mask || !(rate > 0) || context?.state !== 'running') {
      stop()
      return
    }
    const now = context.currentTime
    if (
      !run ||
      run.model !== model ||
      run.rate !== rate ||
      run.mask !== mask ||
      day < run.lastDay
    ) {
      stop()
      const shaper = context.createWaveShaper()
      shaper.curve = curve
      const gain = context.createGain()
      shaper.connect(gain)
      gain.connect(context.destination)
      run = { model, rate, mask, day, time: now, through: day, sources: new Set(), shaper, gain }
    }
    run.lastDay = day
    // Anchor to the audio clock across ordinary frame jitter. A stalled tab
    // can leave the visual clock behind. Re-anchor without replaying a backlog.
    if (Math.abs((day - run.day) / rate - (now - run.time)) > 0.075) {
      run.day = day
      run.time = now
    }
    const start = Math.max(run.through, day - rate * 0.04)
    const end = day + rate * 0.16
    if (end <= start) return
    // Half-open windows guarantee a crossing on the boundary plays only once.
    for (const beat of model.beats(start, end)) {
      if (mask & (1 << beat.index)) play(beat.index, run.time + (beat.day - run.day) / rate)
    }
    run.through = end
  }

  function destroy() {
    stop()
    buffers.clear()
    if (context && context.state !== 'closed') context.close().catch(() => {})
    context = null
  }

  return { enable, sync, stop, destroy, wav, score }
}
