// Offline WebM export. Each sample is drawn from an integer frame index.
// WebCodecs compresses the frames. Only the compressed packets survive to muxing.
const RATE = 48000
const OPUS_SAMPLES = 960 // 20 ms
const audioConfig = {
  codec: 'opus',
  numberOfChannels: 2,
  sampleRate: RATE,
  bitrate: 160000,
  opus: { format: 'opus', application: 'audio', frameDuration: 20000 },
}

async function supported(Encoder, config) {
  try {
    return (await Encoder.isConfigSupported(config)).supported
  } catch {
    return false
  }
}

// Raw Opus support alone does not guarantee the OpusHead metadata needed
// by WebM. Probe a single silent packet before spending time on video.
let opusProbe
async function checkOpus() {
  try {
    const samples = new Float32Array(OPUS_SAMPLES)
    const score = await encodeAudio({ left: samples, right: samples }, samples.length)
    opusTrack(score, OPUS_SAMPLES / RATE)
    return true
  } catch {
    return false
  }
}

async function configuration({ width, height, fps, sound }) {
  if (
    ![width, height].every((n) => Number.isInteger(n) && n >= 16 && n <= 1920 && n % 2 === 0) ||
    width * height > 1920 * 1080 ||
    !Number.isInteger(fps) ||
    fps < 1 ||
    fps > 60 ||
    !globalThis.VideoEncoder ||
    !globalThis.VideoFrame
  )
    return null
  if (sound) {
    if (!globalThis.AudioData || !(await supported(globalThis.AudioEncoder, audioConfig)))
      return null
    opusProbe ??= checkOpus()
    if (!(await opusProbe)) return null
  }
  // Quality mode avoids realtime frame dropping when a scene is slow to draw.
  for (const codec of ['vp09.00.41.08', 'vp8']) {
    const config = {
      codec,
      width,
      height,
      framerate: fps,
      latencyMode: 'quality',
      bitrate: Math.max(800000, Math.round(width * height * fps * 0.22)),
    }
    if (await supported(VideoEncoder, config)) return config
  }
  return null
}

export async function canEncode(options) {
  return Boolean(await configuration(options))
}

// Backpressure keeps raw frames bounded, including when the encoder is slower
// than the canvas. Closing the encoder also interrupts a pending flush.
async function encodeTrack({ Encoder, config, count, input, signal, progress }) {
  const isVideo = config.codec !== 'opus'
  const packets = []
  let description, failure, wake
  const encoder = new Encoder({
    output(chunk, metadata) {
      if (metadata?.decoderConfig?.description)
        description = new Uint8Array(metadata.decoderConfig.description)
      const bytes = new Uint8Array(chunk.byteLength)
      chunk.copyTo(bytes)
      packets.push({ bytes, key: chunk.type === 'key', timestamp: chunk.timestamp, isVideo })
    },
    error(error) {
      failure = error
      wake?.()
    },
  })
  function stop() {
    if (encoder.state !== 'closed') encoder.close()
    wake?.()
  }
  encoder.ondequeue = () => wake?.()
  signal?.addEventListener('abort', stop)
  try {
    signal?.throwIfAborted()
    encoder.configure(config)
    let yielded = performance.now()
    for (let i = 0; i < count; i++) {
      while (!failure && encoder.encodeQueueSize >= (isVideo ? 4 : 24)) {
        await new Promise((resolve) => {
          wake = resolve
        })
        wake = null
        signal?.throwIfAborted()
      }
      if (performance.now() - yielded > 25) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        yielded = performance.now()
      }
      signal?.throwIfAborted()
      if (failure) throw failure
      const frame = await input(i)
      try {
        signal?.throwIfAborted()
        if (isVideo) encoder.encode(frame, { keyFrame: i % config.framerate === 0 })
        else encoder.encode(frame)
      } finally {
        frame.close()
      }
      progress?.((i + 1) / count)
    }
    await encoder.flush()
    if (failure) throw failure
    return { packets, description }
  } catch (error) {
    signal?.throwIfAborted()
    throw failure || error
  } finally {
    signal?.removeEventListener('abort', stop)
    encoder.ondequeue = null
    stop()
  }
}

function encodeAudio(audio, samples, signal, progress) {
  return encodeTrack({
    Encoder: AudioEncoder,
    config: audioConfig,
    count: Math.ceil(samples / OPUS_SAMPLES),
    signal,
    input(i) {
      const offset = i * OPUS_SAMPLES
      const length = Math.min(OPUS_SAMPLES, samples - offset)
      const data = new Float32Array(2 * length)
      data.set(audio.left.subarray(offset, offset + length))
      data.set(audio.right.subarray(offset, offset + length), length)
      return new AudioData({
        format: 'f32-planar',
        sampleRate: RATE,
        numberOfChannels: 2,
        numberOfFrames: length,
        timestamp: i * 20000,
        data,
      })
    },
    progress,
  })
}

export async function encodeFilm({
  width,
  height,
  seconds,
  fps,
  draw,
  audio = null,
  signal,
  onProgress = () => {},
}) {
  signal?.throwIfAborted()
  if (!Number.isFinite(seconds) || seconds < 1 / RATE || seconds > 48) {
    throw new RangeError('Film duration must be at least one sample and at most 48 seconds.')
  }
  const samples = Math.round(seconds * RATE)
  if (
    audio &&
    (audio.sampleRate !== RATE ||
      ![audio.left, audio.right].every(
        (channel) => channel instanceof Float32Array && channel.length >= samples,
      ))
  ) {
    throw new TypeError('Provide a complete stereo score at 48 kHz.')
  }
  const config = await configuration({ width, height, fps, sound: Boolean(audio) })
  signal?.throwIfAborted()
  if (!config) throw new Error('This browser cannot encode the selected WebM settings.')
  const count = Math.ceil(seconds * fps - 1e-9)
  const micros = (i) => Math.round(Math.min(seconds, i / fps) * 1e6)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('Could not create the video canvas.')
  const videoShare = audio ? 0.9 : 0.99
  let video, score
  try {
    onProgress(0)
    video = await encodeTrack({
      Encoder: VideoEncoder,
      config,
      count,
      signal,
      async input(i) {
        await draw(ctx, i / fps)
        signal?.throwIfAborted()
        return new VideoFrame(canvas, { timestamp: micros(i), duration: micros(i + 1) - micros(i) })
      },
      progress: (value) => onProgress(value * videoShare),
    })
  } finally {
    canvas.width = canvas.height = 0
  }
  if (
    video.packets.length !== count ||
    !video.packets[0]?.key ||
    video.packets.some((p, i) => p.timestamp !== micros(i))
  ) {
    throw new Error('The video encoder did not preserve the requested frame sequence.')
  }

  if (audio)
    score = await encodeAudio(audio, samples, signal, (value) =>
      onProgress(videoShare + value * 0.09),
    )
  signal?.throwIfAborted()
  const film = webm(config, seconds, video.packets, score)
  onProgress(1)
  return film
}

// WebM uses big-endian integers. An EBML size reserves its leading one
// for the field width, and the all-ones payload for "unknown size".
function uint(n, width = Math.max(1, Math.ceil(Math.log2(n + 1) / 8))) {
  const bytes = new Uint8Array(width)
  for (let i = width - 1; i >= 0; i--) {
    bytes[i] = n & 255
    n = Math.floor(n / 256)
  }
  if (n) throw new RangeError('WebM field overflow.')
  return bytes
}

function float(n) {
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, n)
  return view.buffer
}

function header(id, size) {
  let width = 1
  while (size >= 2 ** (7 * width) - 1) width++
  return [uint(id), uint(2 ** (7 * width) + size, width)]
}

function element(id, ...parts) {
  const data = new Blob(parts)
  return new Blob([...header(id, data.size), data])
}

function track(number, kind, codec, ...settings) {
  return element(
    0xae,
    element(0xd7, uint(number)),
    element(0x73c5, uint(number)),
    element(0x83, uint(kind)),
    element(0x9c, uint(0)),
    element(0x86, codec),
    ...settings,
  )
}

function opusTrack({ packets, description }, seconds) {
  if (
    !packets.length ||
    description?.length !== 19 ||
    description[9] !== 2 ||
    description[18] !== 0 ||
    new TextDecoder().decode(description.slice(0, 8)) !== 'OpusHead'
  ) {
    throw new Error('The audio encoder did not provide the required stereo Opus header.')
  }
  const delay = description[10] + 256 * description[11] // little-endian pre-skip
  const padding = packets.length * OPUS_SAMPLES - delay - Math.round(seconds * RATE)
  if (padding < 0 || padding >= OPUS_SAMPLES)
    throw new Error('The encoded score has the wrong duration.')
  const nanos = (samples) => Math.round((samples * 1e9) / RATE)
  packets.at(-1).discard = nanos(padding)
  // Packet timestamps are on the encoded timeline. CodecDelay shifts them
  // to the presentation timeline, and DiscardPadding trims the final packet.
  packets.forEach((packet, i) => {
    packet.timestamp = i * 20000
  })
  return track(
    2,
    2,
    'A_OPUS',
    element(0x63a2, description),
    element(0x56aa, uint(nanos(delay))),
    element(0x56bb, uint(80000000)),
    element(0xe1, element(0xb5, float(RATE)), element(0x9f, uint(2))),
  )
}

function clusters(video, audio) {
  const packets = [...audio, ...video].sort((a, b) => a.timestamp - b.timestamp)
  const keyTimes = new Set(video.filter((p) => p.key).map((p) => p.timestamp))
  const groups = []
  for (const packet of packets) {
    const { timestamp, bytes, isVideo, key, discard } = packet
    const ms = Math.round(timestamp / 1000)
    // Stable sorting puts simultaneous audio first, in the keyframe's cluster.
    if (keyTimes.has(timestamp) && groups.at(-1)?.ms !== ms) {
      groups.push({ ms, blocks: [element(0xe7, uint(ms))] })
    }
    const group = groups.at(-1)
    const delta = ms - group.ms
    if (delta > 32767) throw new Error('The video encoder omitted required keyframes.')
    const prefix = Uint8Array.of(
      isVideo ? 0x81 : 0x82,
      delta >> 8,
      delta,
      key && !discard ? 0x80 : 0,
    )
    if (discard) {
      group.blocks.push(
        element(0xa0, element(0xa1, prefix, bytes), element(0x75a2, uint(discard, 4))),
      )
    } else {
      group.blocks.push(...header(0xa3, prefix.length + bytes.length), prefix, bytes)
    }
  }
  return groups.map(({ ms, blocks }) => ({ ms, blob: element(0x1f43b675, ...blocks) }))
}

function webm({ width, height, framerate, codec }, seconds, video, score) {
  const ebml = element(
    0x1a45dfa3,
    element(0x4286, uint(1)),
    element(0x42f7, uint(1)),
    element(0x42f2, uint(4)),
    element(0x42f3, uint(8)),
    element(0x4282, 'webm'),
    element(0x4287, uint(4)),
    element(0x4285, uint(2)),
  )
  const info = element(
    0x1549a966,
    element(0x2ad7b1, uint(1000000)),
    element(0x4489, float(seconds * 1000)),
    element(0x4d80, 'Starweave'),
    element(0x5741, 'Starweave'),
  )
  const vp9 = codec.startsWith('vp09')
  const picture = track(
    1,
    1,
    vp9 ? 'V_VP9' : 'V_VP8',
    element(0x23e383, uint(Math.round(1e9 / framerate))),
    // VP9 profile 0, level 4.1, 8-bit 4:2:0.
    ...(vp9 ? [element(0x63a2, Uint8Array.of(1, 1, 0, 2, 1, 41, 3, 1, 8, 4, 1, 1))] : []),
    element(0xe0, element(0xb0, uint(width)), element(0xba, uint(height))),
  )
  const tracks = element(0x1654ae6b, picture, ...(score ? [opusTrack(score, seconds)] : []))
  const groups = clusters(video, score?.packets || [])

  // Positions are relative to the Segment payload. Fixed four-byte offsets
  // allow a sizing pass and put the complete seek index before any media.
  const seek = (id, position) =>
    element(0x4dbb, element(0x53ab, uint(id)), element(0x53ac, uint(position, 4)))
  const seekHead = (start) =>
    element(
      0x114d9b74,
      seek(0x1549a966, start),
      seek(0x1654ae6b, start + info.size),
      seek(0x1c53bb6b, start + info.size + tracks.size),
    )
  const links = seekHead(seekHead(0).size)
  const cues = (position) =>
    element(
      0x1c53bb6b,
      ...groups.map(({ ms, blob }) => {
        const point = element(
          0xbb,
          element(0xb3, uint(ms)),
          element(0xb7, element(0xf7, uint(1)), element(0xf1, uint(position, 4))),
        )
        position += blob.size
        return point
      }),
    )
  const index = cues(links.size + info.size + tracks.size + cues(0).size)
  const segment = element(
    0x18538067,
    links,
    info,
    tracks,
    index,
    ...groups.map((group) => group.blob),
  )
  return new Blob([ebml, segment], { type: 'video/webm' })
}
