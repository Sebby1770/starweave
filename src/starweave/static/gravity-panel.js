// Only fixed markup and local glyphs go through innerHTML.
export function gravityPanel(root, icon) {
  const $ = (id) => root.querySelector('#gv' + id)
  const select = (id, title, options = '') =>
    `<label class="vySelect"><select id="gv${id}" aria-label="${title}" title="${title}">${options}</select>${icon('down')}</label>`
  const button = (id, glyph, title) =>
    `<button class="icon-only" id="gv${id}" title="${title}" aria-label="${title}">${icon(glyph)}</button>`
  $('Menu').innerHTML = `
  ${select('Example', 'Choose an experiment', '<option value="">Experiments</option>')}
  <button class="bordered" id="gvSweep" disabled>${icon('layers')}<span>Scan</span></button>
  <button class="bordered" id="gvLoad" title="Load a Gravity snapshot">${icon('upload')}Load</button>
  <input hidden type="file" id="gvFile" accept="application/json,.json">
  ${button('Help', 'help', 'How Gravity works')}`
  root.querySelector('#vyGravityView').innerHTML = `
  <canvas id="gvSky" tabindex="0" aria-label="Gravity simulation. Arrow keys rotate and tilt. Use the plus and minus keys to zoom. Select a planet in the Track menu."></canvas>
  <div id="gvOverlay">
    <div class="gvHud"><h2 id="gvName"></h2><span id="gvSystem"></span><div id="gvSummary"></div></div>
    <div class="gvCamera">${button('In', 'plus', 'Zoom in')}${button('Out', 'minus', 'Zoom out')}${button('Center', 'reticle', 'Reset camera')}</div>
    <div class="gvTools">
      <button id="gvGhost"><i></i>Baseline</button>
      <button id="gvLabels">${icon('type')}Labels</button>
      <button id="gvTilt">${icon('tilt')}Top down</button>
    </div>
    <span id="gvZoom"></span>
  </div>
  <div id="gvEmpty" role="status" hidden></div>
  <div id="gvLoading" role="status" hidden>Calculating both trajectories…</div>`
  $('Deck').innerHTML = `
  <div class="gvBar">
    <button id="gvPlay" class="primary"></button>
    ${button('Start', 'previous', 'Return to day zero')}
    <div class="gvTime"><strong id="gvTime"></strong><span id="gvEnd"></span></div>
    ${select('Speed', 'Replay speed', '<option value="0.25">0.25×</option><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option>')}
    ${button('Sound', 'silent', 'Experiment sound')}
    <div class="gvMetricBox">${select('Metric', 'Chart metric', '<option value="radius">Orbital distance</option><option value="speed">Orbital speed</option><option value="gap">Path separation</option><option value="wobble">Stellar speed</option><option value="energy">Energy drift</option>')}</div>
  </div>
  <div class="gvValues"><span id="gvTest"></span><span id="gvReference"></span><span id="gvDelta"></span></div>
  <div class="gvGraph">
    <div class="gvBounds"><span id="gvMax"></span><span id="gvMin"></span></div>
    <div class="gvPlotBox"><canvas id="gvPlot" role="img" aria-label="Comparison over the simulated time span"></canvas>
    <input id="gvSeek" type="range" aria-label="Simulation time" min="0" step="1"></div>
    <div id="gvTicks" aria-hidden="true"></div>
  </div>`
  $('Side').innerHTML = `
  <div class="gvLine"><h2>Experiment</h2><button class="link" id="gvReset">${icon('reset')}Reset</button></div>
  <div class="gvField"><label for="gvTarget">Change planet</label>${select('Target', 'Change planet')}</div>
  <div id="gvUnavailable" hidden></div>
  <div id="gvControls">
    <div class="gvSlider">
      <div class="gvLine"><label for="gvMass">Planet mass</label><span><input type="number" id="gvMass" min="0.1" max="100" step="any" required>×</span></div>
      <input type="range" id="gvMassRange" aria-label="Mass multiplier, logarithmic" min="-100" max="200" step="1">
      <div id="gvMassNote"></div>
    </div>
    <div class="gvSlider">
      <div class="gvLine"><label for="gvKick">Initial speed change</label><span><input type="number" id="gvKick" min="-30" max="50" step="any" required>%</span></div>
      <input type="range" aria-label="Initial speed change in percent" id="gvKickRange" min="-30" max="50" step=".25">
      <div id="gvKickNote"></div>
    </div>
    <div class="gvField"><label for="gvLaps">Duration</label>${select('Laps', 'Duration in orbits of the innermost planet')}</div>
  </div>
  <div id="gvResults">
    <p id="gvStop" role="status" hidden></p>
    <div class="gvField"><label for="gvFocus">Track</label>${select('Focus', 'Track planet')}</div>
    <div class="gvLine gvReadout"><span>Path separation</span><b id="gvGap"></b></div>
    <div id="gvJumps">
      <button id="gvPeak"><small>Largest gap</small><strong></strong><span></span>${icon('right')}</button>
      <button id="gvNear"><small></small><strong></strong><span></span>${icon('right')}</button>
    </div>
    <div class="gvLine gvNumerics"><span>Peak energy drift</span><b id="gvEnergy"></b></div>
    <div class="gvLine gvNumerics"><span>Angular momentum drift</span><b id="gvAngular"></b></div>
    <div class="gvLine gvNumerics"><span>Steps per inner orbit</span><b id="gvSteps"></b></div>
  </div>
  <div class="gvFoot">
    <p id="gvNotice" role="status"></p>
    <p>Illustrative starting positions. Circular starting orbits in one plane.</p>
    <button id="gvMethod" class="link">${icon('info')}Model &amp; data sources</button>
  </div>`
  return $
}
