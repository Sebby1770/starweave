# Cinema WebM export

Cinema renders the timeline into a downloadable WebM movie entirely in the
browser. The encoder runs on the same scene painter and 48 kHz score used
for preview. Playback speed, missed animation callbacks and the computer's
audio output have no effect on the exported timeline.

## Requirements

Open Studio via localhost or HTTPS in a browser that provides
[WebCodecs](https://www.w3.org/TR/webcodecs/). The exporter probes VP9,
falls back to VP8, and checks for [Opus](https://www.w3.org/TR/webcodecs-opus-codec-registration/)
when the film has sound. If only video encoding is available, select a
silent soundtrack to export a silent movie. If neither video codec is
available, keep the portable HTML player or open Studio in a compatible
browser. No external encoder service, installed desktop codec or CDN is
required for WebM export.

The film limit is 48 seconds. At 24 fps this is 1,152 frames. The encoder
accepts even dimensions up to 1,920 pixels per side and 2,073,600 pixels
in total. Both 1280 × 720 and 1920 × 1080 fit, as do their portrait
orientations. A 48-second stereo score occupies about 17.6 MiB as floating
point samples. The browser also retains compressed packets until it can
write the file index. Complex scenes and high resolutions use more memory.

In **Export film**, select **WebM video** for the preview resolution. For
**High resolution WebM**, the editor rasterizes the source SVGs again at
1.5 times the preview dimensions. This produces 1920 × 1080, 1080 × 1920 or
1440 × 1440. The editor keeps its preview bitmaps and at most two additional
shots at export resolution. The next shot is needed for a cross dissolve.
**Soundtrack WAV** saves the same mix as 16-bit stereo PCM without a codec
dependency. Muting the preview only affects monitoring. Select **Silent**
to remove the soundtrack from the film.

## Calling the encoder

The [export module](../src/starweave/static/video.js) accepts a synchronous or asynchronous
drawing callback. Each call must complete the entire frame at the given time. It
receives a fresh drawing surface for each movie, reused across frames.

```js
import { canEncode, encodeFilm } from './video.js'

const options = { width: 1280, height: 720, fps: 24, seconds: 4 }
const cancel = new AbortController()
if (await canEncode({ ...options, sound: false })) {
  const film = await encodeFilm({
    ...options,
    signal: cancel.signal,
    audio: null,
    draw(ctx, time) {
      ctx.fillStyle = '#091123'
      ctx.fillRect(0, 0, options.width, options.height)
      ctx.fillStyle = '#f9cc79'
      ctx.beginPath()
      ctx.arc(220 + 200 * time, 360, 120, 0, Math.PI * 2)
      ctx.fill()
    },
    onProgress: fraction => console.log(Math.round(fraction * 100)),
  })
  console.log(film.type, film.size)
}
```

For sound, probe with `sound: true` and pass
`{ left, right, sampleRate: 48000 }` as `audio`. Both channels must be
`Float32Array` values covering the film. Call `cancel.abort()` to stop.
The promise rejects on cancellation, drawing errors, missing frames or
unsupported codecs. Each raw frame is closed immediately after submission.
The encoder queue is limited to four video frames or 24 audio packets.
The two tracks encode in sequence. Progress reaches 1 after the WebM blob
has been assembled.

## Timing and seeking

* **Video** uses frame index divided by fps for every call to the painter.
  Each timestamp is independently rounded to microseconds for WebCodecs
  and then milliseconds for WebM. At 24 fps the millisecond spacing varies
  between 41 and 42, without cumulative drift. The exporter checks the
  returned frame count and timestamps before packaging.
* **Audio** uses 960 samples per channel in each 20 ms Opus packet. The
  encoder's pre-skip becomes the track's codec delay. The final packet
  records how much trailing padding to discard so decoding recovers
  exactly the intended number of stereo samples.
* **Seeking** uses a keyframe request every second. The local muxer
  interleaves audio and video in timestamp order and starts clusters at
  actual video keyframes. Two sizing passes put the seek table and cues
  ahead of the media as described in the [WebM container guidelines](https://www.webmproject.org/docs/container/).

The frame schedule is repeatable. Codec implementations, fonts and
browser rasterization can change the final compressed bytes. Keep the
project JSON for future edits.

## Verification

For development checks, install Node 22, FFmpeg and ffprobe. In the
repository root, run the following commands.

```sh
cd tests/browser
npm ci
npx playwright install chromium
npm run test:video
LONG_VIDEO=1 npm run test:video
```

The default suite checks 720p with stereo audio, silent 1080p and a forced
VP8 fallback. The long run adds a full 48-second 1080p movie with sound.
Pass `CHROME_CHANNEL=chrome` to use a locally installed Chrome or set
`STUDIO_URL` to a running Studio base URL ending in a slash to check its
served JavaScript. The regular CI job runs this suite against both the
installed wheel and the [static build](static-site.md) under a subpath.

The [browser test](../tests/browser/video.js) switches the browser offline
after loading the encoder. It checks cancellation and error paths, plays
the file and seeks across keyframes. It verifies stream metadata and frame
count with ffprobe. FFmpeg decodes a binary frame counter painted into each
frame, detecting dropped, duplicated or reordered images. The audio test
checks the exact decoded sample count and correlates independent left and
right test tones to catch timing and channel errors. Temporary movies are
removed after the checks.
