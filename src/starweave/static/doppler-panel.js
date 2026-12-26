export function dopplerPanel(root, icon) {
  const $ = (name) => root.querySelector('#dp' + name)
  const select = (key, label, options = '') =>
    `<label class="vySelect"><select id="dp${key}" aria-label="${label}">${options}</select>${icon('down')}</label>`
  const btn = (key, label, glyph) =>
    `<button id="dp${key}" class="icon-only" aria-label="${label}" title="${label}">${icon(glyph)}</button>`
  $('Menu').innerHTML = `
  ${select('Target', 'Radial velocity target')}
  <button class="bordered" id="dpDuel">${icon('compare')}Compare fits</button>
  <button class="bordered" id="dpImport" title="Open radial velocities">${icon('upload')}CSV</button>
  ${btn('Help', 'About Doppler', 'help')}`
  root.querySelector('#vyDopplerView').innerHTML = `
  <canvas id="dpSky" aria-label="Illustration of the orbit inferred from stellar velocities"></canvas>
  <div class="dpCaption"><h2 id="dpName"></h2><span id="dpSource"></span></div>
  <div id="dpMotion"><strong id="dpVelocity"></strong><span id="dpShift"></span></div>
  <div id="dpBand">
    <div class="dpRow"><span>Blueshift</span><span>Illustrative spectrum</span><span>Redshift</span></div>
    <canvas id="dpSpectrum" aria-label="Simulated absorption spectrum with exaggerated line shifts"></canvas>
  </div>
  <div id="dpBusy" role="status">Searching stellar velocities…</div>`
  $('Deck').innerHTML = `
   <div id="dpBar">
    <button class="primary" id="dpPlay">${icon('play')}Play</button>
    <label class="dpReadout" for="dpSeek">Phase <b id="dpPhase"></b></label>
    <input id="dpSeek" type="range" min="0" max="1000" step="1" aria-label="Orbital phase"/>
    ${select('Rate', 'Replay speed', '<option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option>')}
    ${btn('Sound', 'Orbit sound', 'silent')}
   </div>
   <div id="dpGraph">
     <div class="dpRow dpChartHead">
      <div id="dpTabs" role="group" aria-label="Velocity chart">
       <button id="dpFolded" aria-pressed="true">Folded orbit</button><button id="dpTimeline">Timeline</button><button id="dpResiduals">Residuals</button><button id="dpPower">Period search</button>
      </div>
      <div id="dpKey"><span id="dpObs">Observed</span><span id="dpLine">Fit</span><span id="dpTest" hidden>Test</span></div>
     </div>
     <div id="dpChartBox">
       <canvas id="dpChart" tabindex="0" aria-label="Radial velocity chart"></canvas>
       <canvas id="dpCursor" aria-hidden="true"></canvas>
       <div id="dpTip" role="status" hidden></div>
     </div>
   </div>`
  $('Side').innerHTML = `
   <div class="dpRow"><h2 id="dpTitle">Orbit fit</h2><button class="link" id="dpReset">${icon('reset')}Reset</button></div>
   <div id="dpModel" role="group" aria-label="Orbit model">
    <button id="dpCircle" aria-pressed="true">Circular</button>
    <button id="dpEllipse" aria-pressed="false">Eccentric</button>
   </div>
   <div id="dpResults">
    <div class="dpRow"><span id="dpPeriodLabel">Best period</span><button id="dpTrial" class="link" title="Fit a trial period">${icon('pencil')}Try period</button></div>
    <div id="dpPeriod" aria-live="polite"></div>
    <div id="dpCompare"></div>
    <dl id="dpFacts">
      <div><dt>Semi-amplitude</dt><dd id="dpK"></dd></div>
      <div><dt>Minimum mass</dt><dd id="dpMass"></dd></div>
      <div><dt>Eccentricity</dt><dd id="dpE"></dd></div>
      <div><dt>Residual RMS</dt><dd id="dpRms"></dd></div>
    </dl>
   </div>
   <div class="dpRow"><h3>Periodogram</h3><button id="dpRange" class="link" title="Change search range"></button></div>
   <button id="dpExpand" title="Explore the periodogram" aria-label="Explore the periodogram"><canvas id="dpMini"></canvas></button>
   <div id="dpPeaks" aria-label="Strongest circular peaks"></div>
   <div id="dpLimit" hidden>Grid capped. Narrow the search range to resolve fine peaks.</div>
   <div id="dpActions">
    <button id="dpHoldout" class="bordered">${icon('reticle')}Test predictions</button>
    <div id="dpForecast" hidden></div>
    <button id="dpRemove" class="bordered"></button>
   </div>
   <div id="dpFoot"><button id="dpCredit" class="link">${icon('info')}Data &amp; method</button><button id="dpMap" class="link">${icon('spark')}Star map</button></div>`
  return $
}
