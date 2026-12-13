// Exercise the real browser encoders and two independent WebM readers.
// Run with "node tests/browser/video.js" and ffmpeg + ffprobe on PATH.
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
const folder = await mkdtemp(join(tmpdir(), 'starweave-video-'))
const context = await browser.newContext()
const page = await context.newPage()
const base = process.env.STUDIO_URL || 'http://127.0.0.1:8741/'
const errors = []
page.on('pageerror', (err) => errors.push(err.message))

async function checkCancellation() {
  const outcomes = await page.evaluate(async () => {
    const { encodeFilm, canEncode } = await import('./video.js')
    const config = { width: 640, height: 360, seconds: 1, fps: 24 }
    const cases = []
    for (const mode of ['before', 'during', 'audio', 'draw', 'bad audio']) {
      const controller = new AbortController()
      if (mode === 'before') controller.abort()
      let calls = 0
      const audio =
        mode === 'audio'
          ? { sampleRate: 48000, left: new Float32Array(48000), right: new Float32Array(48000) }
          : mode === 'bad audio'
            ? {}
            : null
      try {
        await encodeFilm({
          ...config,
          signal: controller.signal,
          audio,
          draw() {
            calls++
            if (mode === 'draw') throw new Error('Scene failed')
          },
          onProgress(p) {
            if (mode === 'during' && p > 0.2) controller.abort()
            if (mode === 'audio' && p > 0.93) controller.abort()
          },
        })
        cases.push(['unexpected success'])
      } catch (error) {
        cases.push([error.name, calls])
      }
    }
    return {
      cases,
      supported: await canEncode({ ...config, sound: true }),
      invalid: await canEncode({ ...config, width: 0 }),
    }
  })
  assert.ok(outcomes.supported && !outcomes.invalid)
  assert.deepEqual(outcomes.cases, [
    ['AbortError', 0],
    ['AbortError', 5],
    ['AbortError', 24],
    ['Error', 1],
    ['TypeError', 0],
  ])
}

async function browserMovie(options) {
  const { width, height, fps, seconds, sound, forceVP8 } = options
  const { encodeFilm, canEncode } = await import('./video.js')
  if (forceVP8) {
    const supported = VideoEncoder.isConfigSupported.bind(VideoEncoder)
    VideoEncoder.isConfigSupported = (config) =>
      config.codec === 'vp8' ? supported(config) : Promise.resolve({ supported: false })
  }
  if (!(await canEncode(options))) throw new Error('Test encoder unavailable')
  const tone = (hz) =>
    Float32Array.from(
      { length: Math.round(seconds * 48000) },
      (_, i) => 0.25 * Math.sin((2 * Math.PI * hz * i) / 48000),
    )
  let calls = 0
  let last = -1
  const blob = await encodeFilm({
    ...options,
    audio: sound ? { left: tone(440), right: tone(660), sampleRate: 48000 } : null,
    draw(ctx, t) {
      if (t !== calls / fps) throw new Error('Incorrect draw timestamp')
      // The background changes each second. The stripe encodes a frame ID
      // which FFmpeg reads back to identify drops, reordering or duplicates.
      ctx.fillStyle = Math.floor(t) % 2 ? '#144ae1' : '#ec270c'
      ctx.fillRect(0, 0, width, height)
      for (let bit = 0; bit < 12; bit++) {
        ctx.fillStyle = calls & (1 << bit) ? 'white' : 'black'
        ctx.fillRect(32 * bit, 0, 32, 32)
      }
      calls++
    },
    onProgress(value) {
      if (value < last || value < 0 || value > 1) throw new Error('Bad progress')
      last = value
    },
  })
  if (last !== 1 || calls !== seconds * fps) throw new Error('Incomplete movie')
  if (blob.type !== 'video/webm') throw new Error('Wrong media type')

  const player = document.createElement('video')
  player.muted = true
  const url = URL.createObjectURL(blob)
  const event = (name) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for ' + name)), 10000)
      player.onerror = () => reject(new Error(player.error.message))
      player.addEventListener(
        name,
        () => {
          clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
    })
  try {
    const loaded = event('loadeddata')
    player.src = url
    await loaded
    if (
      player.videoWidth !== width ||
      player.videoHeight !== height ||
      Math.abs(player.duration - seconds) > 0.001 ||
      !player.seekable.length
    ) {
      throw new Error('Incorrect media dimensions, duration or seek ranges')
    }
    const ctx = document.createElement('canvas').getContext('2d')
    for (const time of [seconds - 0.12, 0.25, 1.1]) {
      const seek = event('seeked')
      player.currentTime = time
      await seek
      ctx.drawImage(player, 0, 0, 100, 100)
      const [r, , b] = ctx.getImageData(50, 50, 1, 1).data
      if ((Math.floor(time) % 2 ? b - r : r - b) < 100) throw new Error('Wrong image after seek')
    }
    player.currentTime = seconds - 0.4
    const done = event('ended')
    await player.play()
    await done
    const link = document.createElement('a')
    link.href = url
    link.download = 'movie.webm'
    link.click()
  } finally {
    player.removeAttribute('src')
    player.load()
    URL.revokeObjectURL(url)
  }
}

function inspect(path, { width, height, seconds, fps, sound, forceVP8 }) {
  const report = JSON.parse(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-count_frames',
      '-show_streams',
      '-show_format',
      '-of',
      'json',
      path,
    ]),
  )
  const [video, audio] = report.streams
  assert.equal(video.codec_name, forceVP8 ? 'vp8' : 'vp9')
  assert.equal(video.width, width)
  assert.equal(video.height, height)
  assert.equal(video.avg_frame_rate, fps + '/1')
  assert.equal(Number(video.nb_read_frames), seconds * fps)
  assert.equal(Number(report.format.duration), seconds)

  const decode = (args) =>
    execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', path, ...args, '-'], {
      maxBuffer: 32 * 1024 * 1024,
    })
  const strip = decode([
    '-an',
    '-vf',
    'crop=384:32:0:0,scale=12:1:flags=neighbor',
    '-fps_mode',
    'passthrough',
    '-pix_fmt',
    'gray',
    '-f',
    'rawvideo',
  ])
  assert.equal(strip.length, 12 * seconds * fps)
  for (let i = 0; i < seconds * fps; i++) {
    let index = 0
    for (let bit = 0; bit < 12; bit++) if (strip[12 * i + bit] > 128) index |= 1 << bit
    assert.equal(index, i, 'Incorrect frame at ' + i)
  }
  if (!sound) {
    assert.equal(audio, undefined)
    return
  }
  assert.equal(audio.codec_name, 'opus')
  assert.equal(audio.channels, 2)
  assert.equal(audio.sample_rate, '48000')
  const raw = decode(['-vn', '-f', 'f32le'])
  const samples = Math.round(seconds * 48000)
  assert.equal(raw.length, samples * 2 * 4, 'Incorrect decoded audio duration')
  // Verify both tones remain on their original channels and in phase after
  // the Opus pre-skip and trailing packet padding have been removed.
  for (const [channel, hz] of [440, 660].entries()) {
    let correlation = 0
    for (let i = 0; i < samples; i++) {
      correlation +=
        raw.readFloatLE((i * 2 + channel) * 4) * Math.sin((2 * Math.PI * hz * i) / 48000)
    }
    assert.ok(correlation / samples > 0.1, 'Decoded channel is silent or out of sync')
  }
}

try {
  // Serve a clean page for the encoder without starting the rest of Studio.
  const fixture = new URL('encoder-test', base).href
  await page.route(fixture, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  )
  if (!process.env.STUDIO_URL) {
    const path = fileURLToPath(new URL('../../src/starweave/static/video.js', import.meta.url))
    await page.route(new URL('video.js', base).href, (route) =>
      route.fulfill({ path, contentType: 'text/javascript' }),
    )
  }
  await page.goto(fixture)
  await checkCancellation()
  await context.setOffline(true)
  const cases = [
    { width: 1280, height: 720, seconds: 3, fps: 24, sound: true },
    { width: 1920, height: 1080, seconds: 1.25, fps: 24, sound: false },
  ]
  if (process.env.LONG_VIDEO)
    cases.push({ width: 1920, height: 1080, seconds: 48, fps: 24, sound: true })
  cases.push({ width: 640, height: 360, seconds: 1.25, fps: 24, sound: true, forceVP8: true })
  for (const options of cases) {
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 300000 }),
      page.evaluate(browserMovie, options),
    ])
    const path = join(folder, 'movie.webm')
    await file.saveAs(path)
    inspect(path, options)
    console.log(
      'Verified',
      options.width + '×' + options.height,
      options.seconds * options.fps,
      'frames',
      options.forceVP8 ? 'VP8' : 'VP9',
      options.sound ? '+ stereo Opus' : 'silent',
    )
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await rm(folder, { recursive: true, force: true })
}
