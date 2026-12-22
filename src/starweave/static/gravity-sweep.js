// A bounded sensitivity experiment. Every cell has the same duration.
// Stopped runs get no end-point value, never a misleading low score.
export function gravitySweep({
  drivers,
  modal,
  content,
  dialog,
  action,
  save,
  data,
  input,
  focus,
  apply,
}) {
  modal('Parameter scan', true)
  dialog.style.setProperty('--comparison-width', '825px')
  const kicks = [-12, -9, -6, -3, 0, 3, 6, 9, 12]
  const factors = [100, 50, 20, 10, 5, 2, 1, 0.5, 0.1]
  const laps = Math.min(input.laps, 16)
  const cases = factors.flatMap((massFactor) =>
    kicks.map((kick) => ({ ...input, massFactor, kick, laps })),
  )
  const target = input.bodies[input.target],
    watch = input.bodies[focus]
  content.innerHTML = `
    <p id="gvQuestion"></p>
    <div class="gvScanInfo"><span>Initial speed change (%)</span><span id="gvProgress" aria-live="off"></span></div>
    <div id="gvGrid" role="group" aria-label="Mass and speed experiments"></div>
    <div class="gvLegend"><span>Smaller gap</span><i></i><span>Larger gap</span><span><b>×</b> Stopped</span></div>
    <div id="gvRead" aria-live="polite"></div>
    <div class="gvScanInfo" id="gvChoices"></div>
    <p id="gvExplain">Each value is the final path separation as a percentage of the tracked planet’s initial orbital radius. Color intensity uses a logarithmic scale. A cross marks a run stopped at an unresolved close approach.</p>`
  const $ = (id) => content.querySelector('#gv' + id)
  $('Question').textContent =
    'Vary the mass and speed of ' +
    target.name +
    (watch === target ? '' : ' and track ' + watch.name) +
    ' over ' +
    laps +
    ' inner orbit' +
    (laps === 1 ? '' : 's') +
    ' (' +
    Number((input.bodies[0].period * laps).toPrecision(5)) +
    ' days). Choose a cell to inspect the result.'
  const text = (n) => Number(n.toPrecision(4)).toString()
  const pct = (n) => (n > 0 ? '+' : '') + n + '%'
  const rows = []
  // Preselect the nearest point to the current experiment.
  const nearest = (values, n) =>
    values.reduce((best, v, i) => (Math.abs(v - n) < Math.abs(values[best] - n) ? i : best), 0)
  let selected = nearest(factors, input.massFactor) * kicks.length + nearest(kicks, input.kick)
  const buttons = []
  $('Progress').textContent = 'Computing 81 runs…'
  const replay = action(
    'Replay selected',
    () => {
      const { kick, massFactor } = cases[selected]
      dialog.close()
      apply({ kick, massFactor, laps })
    },
    'play',
    'primary',
  )
  const download = action(
    'Scan CSV',
    () => {
      const quote = (name) => '"' + name.replace(/"/g, '""') + '"'
      const csv = [
        'changed_planet,tracked_planet,mass_factor,speed_change_percent,requested_inner_orbits,last_day,status,end_gap_km,end_gap_percent,peak_relative_energy_drift',
      ]
      for (const [i, row] of rows.entries()) {
        csv.push(
          [
            quote(target.name),
            quote(watch.name),
            cases[i].massFactor,
            cases[i].kick,
            laps,
            row.day,
            row.stop ? 'stopped' : 'complete',
            row.gap ?? '',
            row.percent ?? '',
            row.energy,
          ].join(','),
        )
      }
      save('gravity-scan.csv', new Blob([csv.join('\n'), '\n'], { type: 'text/csv' }))
    },
    'download',
  )
  $('Choices').append(replay, download)
  replay.disabled = download.disabled = true
  function select(i) {
    buttons[selected].tabIndex = -1
    buttons[selected].setAttribute('aria-pressed', 'false')
    buttons[i].tabIndex = 0
    selected = i
    buttons[i].setAttribute('aria-pressed', 'true')
    const row = rows[i]
    replay.disabled = !row
    const summary = !row
      ? 'Computing…'
      : row.stop
        ? 'Stopped at day ' + text(row.day)
        : text(row.percent) + '% · ' + Math.round(row.gap).toLocaleString('en-US') + ' km'
    $('Read').textContent =
      cases[i].massFactor + '× mass · ' + pct(cases[i].kick) + ' speed · ' + summary
  }
  function label(value) {
    const el = document.createElement('span')
    el.textContent = value
    $('Grid').append(el)
  }
  label('Mass')
  for (const kick of kicks) label((kick > 0 ? '+' : '') + kick)
  for (const [i, c] of cases.entries()) {
    if (i % kicks.length === 0) label(c.massFactor + '×')
    const b = action('·', () => select(i), null, 'gvCell')
    b.setAttribute('aria-label', c.massFactor + ' times mass, ' + pct(c.kick) + ' speed')
    b.setAttribute('aria-pressed', 'false')
    b.disabled = true
    b.tabIndex = -1
    b.onkeydown = (event) => {
      const delta = {
        ArrowLeft: -1,
        ArrowRight: 1,
        ArrowUp: -kicks.length,
        ArrowDown: kicks.length,
      }
      if (!Object.hasOwn(delta, event.key)) return
      event.preventDefault()
      const dest = i + delta[event.key]
      if (!buttons[dest] || buttons[dest].disabled) return
      select(dest)
      buttons[dest].focus()
    }
    buttons.push(b)
    $('Grid').append(b)
  }
  select(selected)
  const cancel = drivers.runGravity(drivers.simulateGravity, cases, ({ error, result }, i) => {
    if (!dialog.open || !replay.isConnected) return
    if (error) {
      $('Progress').textContent = error
      return
    }
    const last = result.count - 1
    const d = data.traces(cases[i], result, focus)
    const gap = result.stop ? null : d.series.gap.experiment[last]
    const percent = gap === null ? null : (100 * gap) / (result.radii[focus] * 149597870.7)
    rows.push({ gap, percent, day: last * result.dt, energy: d.maxEnergy, stop: result.stop })
    const b = buttons[i]
    b.disabled = false
    if (result.stop) {
      b.textContent = '×'
      b.classList.add('gvStopped')
      b.title = result.stop.reason
    } else {
      const fraction = Math.min(1, Math.log1p(percent) / Math.log1p(300))
      const ramp = [
        [27, 34, 63],
        [55, 69, 148],
        [54, 167, 195],
        [121, 231, 199],
        [255, 221, 149],
      ]
      const j = Math.min(3, Math.floor(4 * fraction))
      const rgb = ramp[j].map((v, k) => v + (ramp[j + 1][k] - v) * (4 * fraction - j))
      b.style.background = 'rgb(' + rgb.join(',') + ')'
      b.style.color = fraction > 0.42 ? '#071227' : '#eff4ff'
      b.textContent = percent > 0 && percent < 0.1 ? '<.1' : Number(percent.toPrecision(2))
      b.title = text(percent) + '% separation'
    }
    b.setAttribute('aria-label', b.getAttribute('aria-label') + ', ' + b.title)
    if (i === selected) select(i)
    $('Progress').textContent = i + 1 + ' / ' + cases.length + ' runs'
    if (i === cases.length - 1) {
      download.disabled = false
      $('Progress').textContent = '81 runs · ' + rows.filter((r) => r.stop).length + ' stopped'
    }
  })
  dialog.addEventListener('close', cancel, { once: true })
}
