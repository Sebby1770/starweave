// Static markup only. Archive names and URL state are assigned as text or
// form values in the controller, never interpolated into HTML.
export function voyagerPanel(root, tools, icon) {
  const button = (id, glyph, title) =>
    `<button id="vy${id}" class="icon-only" aria-label="${title}" title="${title}">${icon(glyph)}</button>`
  const select = (id, title, options = '') =>
    `<label class="vySelect"><select id="vy${id}" aria-label="${title}" title="${title}">${options}</select>${icon('down')}</label>`
  const prism =
    '<svg class="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-linejoin="round" stroke-width="1.8"><path d="M3 19 12 3l9 16H3ZM1 9l9 4 12-4m-12 4 13 1m-13-1 10 5"/></svg>'
  const search =
    '<svg class="icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>'
  tools.innerHTML = `
    <button class="bordered" id="vyFind" aria-label="Find a planet" title="Find a planet (/)">${search}<span>Find planet</span></button>
    <button id="vyRoute" class="bordered" title="Route planner">${icon('route')}<span>Route</span><b id="vyCount">0</b></button>
    ${button('Help', 'help', 'Voyager guide')}
    <button id="vyExport" class="primary" aria-label="Export" title="Export">${icon('download')}<span>Export</span></button>`
  root.innerHTML = `
    <div class="vyWorkspace">
      <div class="vyToolbar">
        <div class="vyModes" role="group" aria-label="View">
          <button id="vyMapTab">${icon('spark')}Star map</button>
          <button id="vySystemTab">${icon('orrery')}System</button>
          <button id="vyGravityTab">${icon('planet')}Gravity</button>
          <button id="vyDopplerTab">${icon('audio')}Doppler</button>
          <button id="vyPrismTab">${prism}Prism</button>
          <button id="vyPlotTab">${icon('layers')}Plot</button>
          <button id="vyListTab">${icon('library')}Catalog</button>
        </div>
        <div id="prMenu" hidden></div>
        <div id="dpMenu" hidden></div>
        <div id="gvMenu" hidden></div>
        <div id="rsMenu" hidden></div>
        <div class="vyFilters">
          ${select('Range', 'Distance from the Sun in light-years')}
          ${select('Method', 'Discovery method', '<option value="">All methods</option>')}
          ${select('Size', 'Radius in Earth radii', '<option value="">All sizes</option><option value="small">Up to 1.25 R⊕</option><option value="medium">Over 1.25 to 4 R⊕</option><option value="large">Over 4 R⊕</option>')}
          ${button('Clear', 'reset', 'Reset filters')}
        </div>
      </div>
      <div class="vyStage" id="vyStage">
        <div id="vyMapView">
          <canvas id="vySky" tabindex="0" aria-label="3D host star map. Drag or use arrow keys to rotate, plus or minus to zoom. Use Catalog to select by name."></canvas>
          <div class="vyHud">
            <strong id="vyTotal"></strong><span id="vySystems"></span>
          </div>
          <div class="vyCompass">
            ${button('ZoomIn', 'plus', 'Zoom in')}${button('ZoomOut', 'minus', 'Zoom out')}
            ${button('Focus', 'reticle', 'Focus on selected system')}
            ${button('Reset', 'reset', 'Reset camera')}
          </div>
          <div class="vyKey"><div>Star temperature</div><div><span>Cool</span><i></i><span>Hot</span></div></div>
          <div class="vyCamera">
            <span id="vyZoom"></span>
            <button id="vyLabels" aria-pressed="true">${icon('type')}Labels</button>
            <button id="vySpin" aria-pressed="false">${icon('spin')}Spin</button>
          </div>
          <button id="vyJourney" hidden></button>
        </div>
        <div id="vyPrismView" hidden></div>
        <div id="vyDopplerView" hidden></div>
        <div id="vyGravityView" hidden></div>
        <div id="vySystemView" hidden></div>
        <div id="vyPlotView" hidden>
          <div class="vyPlotHead">
            ${select('Metric', 'Vertical axis', '<option value="radius">Radius</option><option value="mass">Mass</option><option value="temp">Temperature</option><option value="flux">Incident flux</option>')}
            <span id="vyPlotted"></span>
          </div>
          <canvas id="vyPlot" aria-label="Logarithmic scatter plot by orbital period and selected measurement. Select a point or use Catalog."></canvas>
          <div id="vyLegend"></div>
        </div>
        <div id="vyListView" hidden>
          <div class="vyTableWrap" id="vyTableWrap">
            <table><thead><tr id="vyColumns"></tr></thead><tbody id="vyRows"></tbody></table>
          </div>
          <div class="vyPaging">${button('PrevPage', 'left', 'Previous page')}<span id="vyPage"></span>${button('NextPage', 'right', 'Next page')}</div>
        </div>
        <div id="vyTip" hidden></div>
      </div>
      <div id="prDeck" hidden></div>
      <div id="dpDeck" hidden></div>
      <div id="gvDeck" hidden></div>
      <div id="rsDeck" hidden></div>
      <div class="vyTimeline">
        <div class="vyYearBox">
          ${button('Play', 'play', 'Play discovery history')}
          <div><label for="vyYear">Through</label><strong id="vyThrough"></strong></div>
        </div>
        <div class="vyChart">
          <div class="vyGraph" id="vyGraph"><div id="vyBars"></div>
            <input id="vyYear" type="range" step="1" aria-label="Discoveries through year"/>
          </div>
          <div id="vyYears"></div>
        </div>
        <div class="vyDiscovered"><strong id="vyDelta"></strong> discovered<br>that year</div>
      </div>
    </div>
    <section id="prSide" aria-label="Prism analysis" hidden></section>
    <section id="dpSide" aria-label="Doppler analysis" hidden></section>
    <section id="gvSide" aria-label="Gravity experiment" hidden></section>
    <section class="vySide" aria-label="Planet details">
      <div id="vyEmpty" hidden><p>No planets match these filters.</p><button class="bordered" id="vyRestore">Reset filters</button></div>
      <div id="vyDetails">
        <div class="vyArt">
          <canvas id="vyPortrait" width="384" height="384" aria-label="Imagined appearance"></canvas>
          <small>Artist’s impression</small>
          ${button('Prev', 'left', 'Previous planet')}${button('Next', 'right', 'Next planet')}
        </div>
        <div class="vyOverview">
          <div class="vyNameLine"><h1 id="vyName" aria-live="polite"></h1>${button('Info', 'info', 'Planet and source details')}</div>
          <p id="vySubtitle"></p>
          <div id="vyFamily"></div>
          <dl id="vyFacts"></dl>
          <p class="vyNote" id="vyNote"></p>
          <div class="vyActions">
            <button id="vyAdd" class="primary"></button>
            <button id="vyCompare" class="bordered">${icon('compare')}Compare</button>
          </div>
          <div id="vyExtras">
            <button class="link" id="vyAtmosphere">${prism}Explore in Prism</button>
            <button class="link" id="vyMeasure">${icon('audio')}Measure in Doppler</button>
            <button class="link" id="vyVisit">${icon('globe')}Imagine in Orbit</button>
            <button class="link" id="vySurvey">${icon('transit')}Test in Survey</button>
          </div>
        </div>
      </div>
      <button id="vyCredit" class="link"></button>
    </section>
    <dialog id="vyDialog" aria-labelledby="vyTitle"><div class="vyDialogHead"><h2 id="vyTitle"></h2>${button('Close', 'close', 'Close')}</div><div id="vyContent"></div></dialog>`
}
