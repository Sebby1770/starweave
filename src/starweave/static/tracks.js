import { painter } from './timeline.js'

export function thumb(canvas, cut, index) {
  const ctx = canvas.getContext('2d')
  const shot = cut.shots[index]
  const source = document.createElement('canvas')
  const scale = Math.max(canvas.width / cut.width, canvas.height / cut.height)
  source.width = Math.ceil(cut.width * scale)
  source.height = Math.ceil(cut.height * scale)
  const still = { ...shot, label: '', transition: 'cut' }
  painter({ shots: [still] }, [cut.scenes[index]])(source.getContext('2d'), shot.seconds / 2)
  ctx.drawImage(source, (canvas.width - source.width) / 2, (canvas.height - source.height) / 2)
}

// Use signal peaks from the actual stereo mix, including the release tails.
function waveform(canvas, audio) {
  const ctx = canvas.getContext('2d')
  const { width, height } = canvas
  ctx.clearRect(0, 0, width, height)
  if (!audio) return
  const { left, right } = audio
  const step = left.length / width
  ctx.fillStyle = '#b69bef'
  for (let x = 0; x < width; x += 4) {
    let peakL = 0,
      peakR = 0
    for (let j = Math.floor(x * step); j < Math.floor((x + 4) * step); j += 4) {
      peakL = Math.max(peakL, Math.abs(left[j]))
      peakR = Math.max(peakR, Math.abs(right[j]))
    }
    ctx.fillRect(x, height * (0.5 - 0.54 * peakL), 2.6, 1 + height * 0.54 * (peakL + peakR))
  }
}

export function layout(cut, seek, move) {
  const $ = (id) => document.getElementById(id)
  $('shotCount').textContent = cut.shots.length + (cut.shots.length === 1 ? ' shot' : ' shots')
  $('tracks').style.minWidth = Math.max(cut.seconds * 24, cut.shots.length * 84) + 'px'
  $('seekFilm').max = cut.seconds
  const ruler = $('ruler')
  ruler.replaceChildren()
  const interval = cut.seconds <= 8 ? 1 : cut.seconds <= 20 ? 2 : 4
  for (let i = 0; i <= cut.seconds; i++) {
    const mark = document.createElement('span')
    mark.style.left = (100 * i) / cut.seconds + '%'
    if (i % interval === 0 && i < cut.seconds) mark.textContent = i + 's'
    ruler.append(mark)
  }
  const clips = $('clips')
  clips.replaceChildren()
  let dragged
  for (const shot of cut.shots) {
    const button = document.createElement('button')
    button.style.flexGrow = shot.seconds
    button.setAttribute(
      'aria-label',
      'Shot ' + (shot.index + 1) + ' · ' + shot.recipe.seed + ' · ' + shot.seconds + 's',
    )
    button.title = shot.recipe.seed + ' · Drag to reorder'
    const image = document.createElement('canvas')
    image.width = 560
    image.height = 270
    thumb(image, cut, shot.index)
    const name = document.createElement('span')
    name.textContent = shot.recipe.seed
    const seconds = document.createElement('small')
    seconds.textContent = shot.seconds + 's'
    button.append(image, name, seconds)
    button.onclick = () => seek(shot.start + Math.min(1, shot.seconds / 2))
    button.draggable = true
    button.ondragstart = (event) => {
      dragged = shot.index
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', String(shot.index))
    }
    button.ondragend = () => {
      dragged = undefined
    }
    button.ondragover = (event) => {
      if (dragged === undefined || dragged === shot.index) return
      event.preventDefault()
      button.classList.add('target')
    }
    button.ondragleave = () => button.classList.remove('target')
    button.ondrop = (event) => {
      event.preventDefault()
      button.classList.remove('target')
      if (dragged !== undefined && dragged !== shot.index) move(dragged, shot.index)
    }
    clips.append(button)
  }
  waveform($('wave'), cut.audio)
  $('wave').hidden = !cut.audio
}
