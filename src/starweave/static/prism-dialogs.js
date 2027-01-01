function el(tag, text, cls) {
  const e = document.createElement(tag)
  if (text != null) e.textContent = text
  if (cls) e.className = cls
  return e
}
function histogram(host, data) {
  const count = 40,
    max = 8
  const sets = [data.fixed, data.scan].map(({ values }) => {
    const bins = new Array(count).fill(0)
    for (const x of values) bins[Math.min(count - 1, Math.floor((count * x) / max))]++
    return bins
  })
  const peak = Math.max(...sets.flat())
  const chart = el('div', null, 'prHist')
  chart.setAttribute('aria-hidden', 'true')
  for (let i = 0; i < count; i++) {
    const col = el('div')
    for (const set of sets) {
      const bar = el('i')
      bar.style.height = (100 * set[i]) / peak + '%'
      col.append(bar)
    }
    chart.append(col)
  }
  const marker = el('span')
  marker.style.left = Math.min(100, (100 * data.threshold) / max) + '%'
  marker.title = 'Observed |contrast / error| = ' + data.threshold.toFixed(2)
  chart.append(marker)
  const axis = el('div', null, 'prBar prHistKey')
  for (const t of [0, 2, 4, 6, '8+']) axis.append(el('span', t))
  host.replaceChildren(chart, axis)
}
export function prismDialogs(workspace, { choose, seek, label, signed, fixed }) {
  const { drivers, dialog, modal, content, action, message, save } = workspace
  const { spectra, prismEngine: engine } = drivers
  function open(title, width = 650) {
    dialog.style.setProperty('--comparison-width', width + 'px')
    modal(title, true)
  }
  function guide(m) {
    open('Read a transmission spectrum')
    message(
      'During a transit, some starlight passes through the planet’s atmosphere. Each dot measures how much light the planet blocks at one wavelength. Higher dots mean deeper transits. Bars show reported uncertainties in parts per million (ppm).',
    )
    message(
      'Select a band. Prism fits the purple reference bins to estimate a nearby baseline called the continuum. It subtracts that prediction from the mint bins. The ± value assumes independent bin errors and fixed windows. The gas names mark regions to explore. A contrast alone cannot identify a molecule.',
    )
    message(
      'Move across the chart or use its arrow keys to select a bin. Scan follows wavelength from left to right. A higher pitch and thicker rim indicate a deeper transit within this spectrum. The planet and infrared colors are illustrations. Gaps in coverage have no samples.',
    )
    if (m?.peer)
      message(
        'Overlay subtracts a separate continuum from each observation. Vertical bars still show the original bin uncertainties. The cursor follows the first spectrum.',
      )
    message(
      'Open loads a Prism report or a local CSV with 6 to 5,000 rows. Use increasing wavelength_um,depth_ppm,error_ppm with positive uncertainties. Export includes a JSON report for independent checking and a copy of any local measurements.',
    )
    if (m?.source.url) {
      const ref = el('a', label(m.source) + ' · ' + m.source.reference + ' ↗')
      ref.href = m.source.url
      ref.target = '_blank'
      ref.rel = 'noopener noreferrer'
      content.append(ref)
      message('Measurements via the NASA Exoplanet Archive, operated by Caltech for NASA.')
    }
  }
  function edit(m, apply) {
    open('Edit wavelength windows', 690)
    message(
      'Enter three ordered ranges in micrometers. Each must contain at least two bin centers. Endpoints count.',
    )
    const inputs = [],
      status = el('p')
    status.setAttribute('role', 'status')
    const w = m.report.windows
    const chart = el('canvas', null, 'prPreview')
    chart.setAttribute('aria-label', 'Preview of the selected windows and continuum')
    content.append(chart)
    const placements = engine.placements(m.source, w).sort((a, b) => a[2] - b[2])
    const position = el('input')
    position.type = 'range'
    position.min = 0
    position.max = placements.length - 1
    position.value = placements.indexOf(w)
    const caption = el('label', 'Slide all three windows', 'prSlide')
    const info = el('span')
    position.setAttribute('aria-label', 'Window placement')
    caption.append(info, position)
    if (placements.length > 1) content.append(caption)
    const draw = drivers.prismPlot(engine)
    function render(report) {
      chart.width = chart.clientWidth * 2
      chart.height = chart.clientHeight * 2
      const x = (report.windows[2] + report.windows[3]) / 2
      const r = m.source.rows[engine.nearest(m.source.rows, x)]
      draw(chart, { ...m, report, other: null, zoom: false }, { wavelength: r[0], depth: r[1] }, 2)
    }
    for (const [i, name] of ['Left reference', 'Band', 'Right reference'].entries()) {
      const g = el('div', null, 'prRange')
      g.append(el('strong', name))
      for (const edge of ['start', 'end']) {
        const input = el('input')
        input.type = 'number'
        input.min = '0.1'
        input.max = '100'
        input.step = 'any'
        input.value = w[inputs.length]
        input.setAttribute('aria-label', name + ' ' + edge)
        input.oninput = preview
        inputs.push(input)
        g.append(input)
      }
      content.append(g)
    }
    const values = () => inputs.map((i) => i.valueAsNumber)
    const go = action(
      'Apply windows',
      () => {
        apply(values())
        dialog.close()
      },
      'check',
      'primary',
    )
    function preview() {
      try {
        const report = engine.analyze(m.source, values(), m.report.baseline)
        const r = report.result
        render(report)
        chart.style.opacity = '1'
        status.textContent =
          r.counts.join(' / ') +
          ' bins  ·  ' +
          signed(r.excess) +
          ' ± ' +
          fixed(+r.error.toPrecision(3)) +
          ' ppm'
        go.disabled = false
      } catch (e) {
        chart.style.opacity = '.3'
        status.textContent = e.message
        go.disabled = true
      }
      const selected = placements.findIndex((b) => b.every((v, i) => v === inputs[i].valueAsNumber))
      info.textContent = selected >= 0 ? selected + 1 + ' / ' + placements.length : 'Custom'
      position.setAttribute('aria-valuetext', info.textContent)
    }
    position.oninput = () => {
      const place = placements[Number(position.value)]
      inputs.forEach((input, i) => {
        input.value = place[i]
      })
      preview()
    }
    const observer = new ResizeObserver(() => preview())
    observer.observe(chart)
    dialog.addEventListener('close', () => observer.disconnect(), { once: true })
    if (placements.length > 1) {
      const reset = action(
        'Restore original windows',
        () => {
          position.value = placements.indexOf(w)
          position.oninput()
        },
        'reset',
        'link',
      )
      content.append(reset)
    }
    content.append(status, go)
    preview()
  }
  function compare(m) {
    open('Compare spectra', 740)
    const { windows: w, baseline } = m.report
    message(
      'Excess transit depth at ' +
        w[2] +
        '–' +
        w[3] +
        ' µm. Each spectrum gets its own ' +
        baseline +
        ' continuum using the same windows. Select a row to explore it.',
    )
    const rows = spectra
      .filter((s) => engine.supported(s, w))
      .map((s) => [s, engine.analyze(s, w, baseline).result])
    const lo = Math.min(0, ...rows.map(([, r]) => r.excess - r.error))
    const hi = Math.max(0, ...rows.map(([, r]) => r.excess + r.error))
    const pct = (x) => (100 * (x - lo)) / (hi - lo) + '%'
    for (const [s, r] of rows) {
      const b = action(
        '',
        () => {
          choose(s, { windows: w, baseline, mode: 'Zoom' })
          dialog.close()
        },
        null,
        'prCompareRow',
      )
      b.setAttribute('aria-pressed', String(s === m.source))
      const title = el('div', null, 'prBar'),
        track = el('div', null, 'prTrack')
      title.append(
        el('span', label(s)),
        el('strong', signed(r.excess) + ' ± ' + fixed(+r.error.toPrecision(3)) + ' ppm'),
      )
      const zero = el('i'),
        bar = el('i'),
        range = el('i')
      zero.style.left = pct(0)
      bar.style.left = pct(Math.min(0, r.excess))
      bar.style.width = (100 * Math.abs(r.excess)) / (hi - lo) + '%'
      range.style.left = pct(r.excess - r.error)
      range.style.width = (200 * r.error) / (hi - lo) + '%'
      track.append(zero, bar, range)
      b.append(title, track)
      content.append(b)
    }
    message(
      'Bars start at zero. White whiskers show one formal error. Only spectra with enough measurements appear. Different planets block different fractions of their stars, so contrast does not measure relative abundance.',
    )
    content.append(
      action(
        'Comparison CSV',
        () => {
          const data = [
            'source,baseline,left_min,left_max,band_min,band_max,right_min,right_max,excess_ppm,error_ppm',
            ...rows.map(([s, r]) => [s.id, baseline, ...w, r.excess, r.error].join(',')),
          ]
          save('prism-comparison.csv', new Blob([data.join('\n') + '\n'], { type: 'text/csv' }))
          dialog.close()
        },
        'download',
      ),
    )
  }
  function noise(m) {
    open('Can noise mimic this band?', 680)
    const { windows: w } = m.report
    const controls = el('div', null, 'prTabs')
    controls.setAttribute('role', 'group')
    controls.setAttribute('aria-label', 'Noise model')
    let latest
    const title = el('p'),
      graph = el('div'),
      stats = el('div', null, 'prResults'),
      explain = el('p')
    stats.setAttribute('role', 'status')
    function run(rho) {
      const t = drivers.prismTrials(engine, m.source, m.report, rho)
      latest = t
      title.textContent =
        m.source.planet +
        '  ·  ' +
        w[2] +
        '–' +
        w[3] +
        ' µm  ·  |contrast / error| = ' +
        t.threshold.toFixed(2) +
        '. How often does noise alone match or exceed that size in either direction?'
      for (const [i, b] of Array.from(controls.children).entries())
        b.setAttribute('aria-pressed', String(i === (rho ? 1 : 0)))
      histogram(graph, t)
      stats.replaceChildren()
      for (const [name, count] of [
        ['Fixed band', t.fixed.hits],
        ['Best of ' + t.tests.length + ' placements', t.scan.hits],
      ]) {
        const block = el('div')
        block.append(el('span', name), el('strong', count.toLocaleString('en-US') + ' / 4,096'))
        stats.append(block)
      }
      explain.textContent =
        'The histogram shows the absolute contrast divided by its formal error. The white line marks ' +
        (t.threshold > 8
          ? 'the right limit. The observed value is beyond the chart.'
          : 'the observation.') +
        ' Both tests use the same 4,096 simulated spectra with a featureless ' +
        m.report.baseline +
        ' baseline. ' +
        (rho
          ? 'Neighboring bins share noise (correlation 0.6). The denominator still assumes independence.'
          : 'Each bin has independent Gaussian noise at its reported uncertainty.')
    }
    controls.append(
      action('Independent', () => run(0), null, ''),
      action('Correlated', () => run(0.6), null, ''),
    )
    content.append(title, controls, graph, stats, explain)
    message(
      'The search slides all three windows together and keeps the largest absolute ratio. These trials cover only those placements and noise assumptions. Zero matches give a simulation limit, never proof of a gas.',
    )
    content.append(
      action(
        'Noise trials CSV',
        () => {
          const data = [
            'trial,correlation,placements,observed_abs_ratio,fixed_abs_ratio,max_abs_ratio',
          ]
          latest.fixed.values.forEach((value, i) =>
            data.push(
              [
                i + 1,
                latest.rho,
                latest.tests.length,
                latest.threshold,
                value,
                latest.scan.values[i],
              ].join(','),
            ),
          )
          save('prism-noise.csv', new Blob([data.join('\n') + '\n'], { type: 'text/csv' }))
          dialog.close()
        },
        'download',
      ),
    )
    run(0)
  }
  function table(m, index) {
    open('Spectrum measurements', 590)
    const { source, report } = m
    message(
      label(source) +
        ' · ' +
        source.rows.length +
        ' bins. Select a wavelength to locate it on the chart.',
    )
    const grid = el('table'),
      hdr = el('tr'),
      body = el('tbody')
    for (const h of ['µm', 'Depth (ppm)', '± ppm', 'Window']) hdr.append(el('th', h))
    grid.append(hdr, body)
    const wrap = el('div', null, 'vyTableWrap')
    wrap.append(grid)
    const foot = el('div', null, 'prBar'),
      caption = el('span')
    let start = 20 * Math.floor(index / 20)
    const back = action(
      'Previous',
      () => {
        start -= 20
        page()
      },
      'left',
    )
    const next = action(
      'Next',
      () => {
        start += 20
        page()
      },
      'right',
    )
    function page() {
      const end = Math.min(start + 20, source.rows.length)
      body.replaceChildren()
      for (let i = start; i < end; i++) {
        const [x, y, s] = source.rows[i]
        const row = el('tr'),
          bin = el('td')
        bin.append(
          action(
            String(x),
            () => {
              dialog.close()
              seek(i)
            },
            null,
            'link',
          ),
        )
        const group = engine.inside(x, report.windows)
        row.append(bin, el('td', y), el('td', s), el('td', ['Left', 'Band', 'Right'][group] ?? '—'))
        body.append(row)
      }
      caption.textContent = start + 1 + '–' + end
      back.disabled = !start
      next.disabled = end === source.rows.length
      content.scrollTop = 0
    }
    foot.append(back, caption, next)
    content.append(foot, wrap)
    page()
  }
  return { guide, edit, compare, noise, table }
}
