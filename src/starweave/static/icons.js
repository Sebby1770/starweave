// All glyphs use the same 24-unit grid. Labels live on the interactive element.
const paths = {
  orrery:
    'M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM10 2a10 10 0 0 1 12 10m-8 10A10 10 0 0 1 2 12M6 8a2 2 0 1 1 0-4 2 2 0 1 1 0 4ZM20 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM5 15c-8-1 9-10 14-6 4 3-9 8-14 6Z',
  transit: 'M2 8h5l2 9h6l2-9h5M9 4h6',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2c6 5 6 15 0 20-6-5-6-15 0-20Z',
  map: 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3ZM9 2v17M15 5v17',
  spin: 'M16 13l-4 4 4 4M12 17c6 0 10-2 10-5S18 7 12 7 2 9 2 12q0 3 5 4',
  reticle: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0ZM12 1v5m0 12v5M1 12h5m12 0h5M12 12h.1',
  route:
    'M7 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM22 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM7 6h10a3 3 0 1 1 0 6H7a3 3 0 1 0 0 6h10',
  more: 'M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2M19 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
  cube: 'M12 2 2 7v10l10 5 10-5V7ZM2 7l10 5 10-5M12 12v10',
  cloud: 'M6 18a4 4 0 1 1 0-8 6 6 0 0 1 12-1 4.5 4.5 0 0 1 0 9Z',
  water: 'M2 8q3 3 6 0t6 0t7 0M2 13q3 3 6 0t6 0t7 0M2 18q3 3 6 0t6 0t7 0',
  sun: 'M17 12a5 5 0 1 0-10 0 5 5 0 1 0 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
  atmosphere: 'M2 15a10 10 0 0 1 20 0M6 15a6 6 0 0 1 12 0M3 19h18',
  tilt: 'M5 21 19 3M18 6a8 8 0 0 1-8 14M6 18A8 8 0 0 1 14 4',

  film: 'M3 9h18v11H3zM3 9l-1-5 18-3 1 5-18 3ZM6 3.5l4 4M13 2.5l4 4',
  previous: 'M5 5v14M19 5 8 12l11 7Z',
  next: 'M19 5v14M5 5l11 7-11 7Z',
  pause: 'M6 5h4v14H6ZM14 5h4v14h-4Z',
  volume: 'M3 9h4l5-5v16l-5-5H3ZM16 8q4 4 0 8M19 5q7 7 0 14',
  silent: 'M3 9h4l5-5v16l-5-5H3ZM16 9l6 6m0-6-6 6',
  copy: 'M8 8h13v13H8zM4 16H3V3h13v1',
  pencil: 'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4',
  camera: 'M2 5h14v14H2zM16 10l6-4v12l-6-4',
  transition: 'M2 5h20v14H2zM12 5v14m0-5 9-9m-9 14 10-10m-5 10 5-5',
  music:
    'M9 17V5l11-2v12M9 9l11-2M9 17a3.5 3 0 1 1-7 1 3.5 3 0 1 1 7-1M20 15a3.5 3 0 1 1-7 1 3.5 3 0 1 1 7-1',
  timeline: 'M3 4v2m6-2v2m6-2v2m6-2v2M3 10h7v5H3zM14 10h7v5h-7ZM3 19h18',

  studio:
    'M4 7h6m4 0h6M4 17h2m4 0h10M14 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  library: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  undo: 'M3 10h12a6 6 0 0 1 0 12M3 10l5-5m-5 5 5 5',
  redo: 'M21 10H9a6 6 0 0 0 0 12M21 10l-5-5m5 5-5 5',
  save: 'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z',
  down: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  left: 'M15 6l-6 6 6 6',
  up: 'M6 15l6-6 6 6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  upload: 'M12 16V3M7 8l5-5 5 5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  layers: 'M2 7l10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
  dice: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM7.5 7.5h.2m8.6 9h.2m-9 0h.2m8.6-9h.2M12 12h.2',
  shuffle: 'M3 6h3q2 0 4 3l4 6q2 3 4 3h3m-3-3 3 3-3 3M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-3-3 3 3-3 3',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9v.3',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9.4 9a2.7 2.7 0 1 1 4.1 2.4Q12 12.2 12 13.8m0 3v.1',
  audio: 'M2 10v4m4-7v10m4-14v18m4-14v10m4-12v14m4-9v4',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  close: 'M5 5l14 14M5 19 19 5',
  planet: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M4 12c-8 8 1 7 9 2s13-12 5-8',
  spark: 'M10 4q0 9 8 9-8 0-8 9 0-9-8-9 8 0 8-9ZM19 2v6m-3-3h6M4 3v3M2.5 4.5h3',
  landscape: 'M3 18l5-10 4 6 4-9 6 13ZM5 5h.5',
  screen: 'M3 4h18v13H3ZM12 17v3m-4 0h8',
  play: 'M6 4l13 8-13 8Z',
  stop: 'M6 6h12v12H6Z',
  check: 'M4 13l5 5L20 6',
  reset: 'M3 6v6h6M3 12a9 9 0 1 1 2 6',
  visible: 'M2 12Q12-4 22 12 12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  hidden: 'M3 3l18 18M9 5q7-2 13 7l-3 4m-3 2q-7 4-14-6l3-4m5 2a3 3 0 0 0 4 4',
  link: 'M9 14l6-6M10 7l3-3a5 5 0 0 1 7 7l-3 3m-3 3-3 3a5 5 0 0 1-7-7l3-3',
  code: 'M7 6l-6 6 6 6m10-12 6 6-6 6M14 3l-4 18',
  image: 'M3 3h18v18H3ZM3 17l6-5 3 3 4-5 5 5M8 8h.2',
  bins: 'M3 6h18m-12 0V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  compare: 'M12 2v20M9 5H3v14h6m6 0h6V5h-6',
  loader: 'M21 12a9 9 0 1 1-9-9',
  type: 'M4 8V4h16v4M12 4v16M8 20h8',
}

export function icon(name) {
  return `<svg class="icon ico-${name}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8"><path d="${paths[name]}"/></svg>`
}

export function decorate(root = document) {
  for (const node of root.querySelectorAll('[data-icon]')) {
    node.insertAdjacentHTML('afterbegin', icon(node.dataset.icon))
    node.removeAttribute('data-icon')
  }
}
