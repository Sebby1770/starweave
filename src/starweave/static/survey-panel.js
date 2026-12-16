// Static templates only. Observation names, errors and numeric output use textContent.
export function surveyPanel(root, tools, icon) {
  const button = (id, title, glyph) =>
    '<button id="' +
    id +
    '" type="button" class="icon-only" aria-label="' +
    title +
    '" title="' +
    title +
    '">' +
    icon(glyph) +
    '</button>'
  const mode = (id, title) =>
    '<button id="sv' + id + '" aria-pressed="false">' + title + '</button>'
  const readout = (id, title) => '<div><dt>' + title + '</dt><dd id="sv' + id + '">—</dd></div>'
  tools.innerHTML =
    button('svHelp', 'Survey guide', 'help') +
    '<button id="svImport" class="bordered" title="Import CSV" aria-label="Import CSV">' +
    icon('upload') +
    '<span>Import CSV</span></button>' +
    '<button id="svExport" class="primary" disabled>' +
    icon('download') +
    'Export' +
    icon('down') +
    '</button>'
  root.innerHTML = `
    <div class="svPlots">
      <section class="svSky" aria-label="Transit illustration">
        <canvas id="svStar" aria-hidden="true"></canvas>
        <div class="svTarget">
          <div class="svCaption" id="svMission"></div>
          <h1><button id="svChoose" title="Change target" aria-haspopup="dialog"><span id="svName">Choose target</span>${icon('down')}</button></h1>
          <div id="svSampleCount"></div>
          <div id="svMasked" hidden></div>
          <button id="svForecast" hidden>Test predictions ${icon('right')}</button>
        </div>
        <div class="svIllustration">${icon('spark')} <span>Illustration</span></div>
        <div class="svPlayback">
          ${button('svPlay', 'Play transit', 'play')}
          <input type="range" id="svScrub" min="-1" max="1" step="0.001" value="0" aria-label="Time relative to transit center">
          <output id="svTime" for="svScrub">0.00 h</output>
          ${button('svCenter', 'Center transit', 'reticle')}
        </div>
      </section>
      <section class="svGraph" aria-label="Light curve">
        <div class="svRow">
          <h2>Light curve</h2>
          <div class="svLegend" id="svLegend"></div>
          <div class="svTabs" role="group" aria-label="Light curve display">
            ${mode('Fold', 'Folded')}${mode('TimeSeries', 'Timeline')}${mode('Split', 'Odd / even')}${mode('Single', 'Event')}
          </div>
        </div>
        <div class="svEventBar" hidden id="svEventBar">
          ${button('svPrev', 'Previous event', 'left')}<span id="svWhich"></span>${button('svNext', 'Next event', 'right')}
        </div>
        <div class="svCanvas">
          <canvas id="svCurve" aria-label="Relative brightness change in percent" role="img"></canvas>
          <i id="svCursor"></i><output class="svHint" id="svPoint" hidden></output>
        </div>
      </section>
      <section class="svGraph" aria-label="Period search">
        <div class="svRow"><h2>Periodogram</h2><span id="svTrials"></span>
          <button class="link" id="svConfigure">${icon('studio')}<span>Search settings</span></button>
        </div>
        <div class="svCanvas">
          <canvas id="svSpectrum" aria-label="Search score by trial period in days. Select a peak or choose a period in the side panel." role="img"></canvas>
          <output id="svPeakTip" class="svHint" hidden></output>
        </div>
      </section>
    </div>
    <aside class="svSide" aria-label="Signal analysis">
      <section aria-live="polite">
        <div class="svRow"><h2 id="svStatus">Searching…</h2>${button('svExplain', 'How to read a signal', 'info')}</div>
        <div class="svFeature"><span id="svPeriod">—</span> <span>days</span></div>
        <div class="svCaption" id="svResultLabel">Orbital period</div>
        <dl class="svNumbers">
          ${readout('Depth', 'Transit depth')}${readout('Duration', 'Box duration')}
          ${readout('Events', 'Events sampled')}${readout('Ratio', 'Radius ratio')}
        </dl>
        <div id="svCompare" hidden><div class="svRow"><strong id="svReference"></strong>
          ${button('svSource', 'View data source', 'info')}</div>
          <span id="svDelta"></span>
        </div>
      </section>
      <section>
        <div class="svRow"><h2>Search peaks</h2><span>Score</span></div>
        <div id="svPeaks"></div>
        <form id="svCustom" aria-label="Inspect a trial period">
          <input id="svTrial" type="number" step="any" required min="0.2" max="100" placeholder="Period (days)" aria-label="Trial period in days">
          <button type="button" class="bordered" id="svHalf" title="Halve period">½×</button>
          <button type="button" class="bordered" id="svDouble" title="Double period">2×</button>
          <button class="bordered" id="svInspect">Fit</button>
        </form>
      </section>
      <section>
        <div class="svRow"><h2>Signal checks</h2>${button('svCheckInfo', 'Explain signal checks', 'info')}</div>
        <dl class="svChecks">
          <dt>Odd / even depth</dt><dd id="svOdd"></dd>
          <dt>Secondary depth</dt><dd id="svSecondary"></dd>
          <dt>Supporting events</dt><dd id="svSupport"></dd>
        </dl>
        <button class="bordered" id="svMask"></button>
        <p id="svNote"></p>
      </section>
    </aside>
    <input hidden type="file" accept=".csv,text/csv" id="svFile">
    <dialog id="svModal" aria-labelledby="svTitle">
      <div class="svRow"><h2 id="svTitle"></h2>${button('svClose', 'Close dialog', 'close')}</div>
      <div id="svContent"></div>
    </dialog>
    <div id="svWorking" role="status" hidden>Searching periods…</div>`
}
