export function prismPanel(icon) {
  const $ = (name) => document.getElementById('pr' + name)
  $('Menu').innerHTML = `
 <label class="vySelect"><select id="prTarget" aria-label="Transmission spectrum"></select>${icon('down')}</label>
 <button class="bordered" id="prOpen" title="Open a spectrum CSV or Prism report JSON">${icon('upload')}Open</button>
 <input id="prFile" type="file" accept=".csv,.json,text/csv,application/json" hidden>`
  document.getElementById('vyPrismView').innerHTML = `
 <canvas id="prArt" aria-label="Atmospheric illustration. The rim changes with measured depth and wavelength."></canvas>
 <div class="prShade"></div>
 <div class="prHero">
   <div><div class="prLabel" id="prMission"></div><h2 id="prName"></h2>
   <button class="link" id="prMap">${icon('map')} Locate on map</button></div>
   <div class="prReading"><strong id="prWave"></strong><span id="prDepth"></span></div>
 </div>
 <div class="prBar">
   <button id="prPlay" class="primary"></button>
   <button class="icon-only" id="prSound" aria-label="Sound" title="Sonify transit depth" aria-pressed="false">${icon('silent')}</button>
   <div id="prSample"></div>
   <span>Artist’s impression</span>
 </div>`
  $('Deck').innerHTML = `
 <div class="prBar">
   <strong id="prAxis">Transit depth <span>ppm</span></strong>
   <div class="prTabs" aria-label="Spectrum view" role="group">
   <button id="prFull">Full spectrum</button><button id="prZoom">Band</button><button id="prOverlay">Overlay</button>
   </div>
 </div>
 <div class="prGraph">
   <canvas id="prPlot" role="slider" aria-label="Wavelength in micrometers" tabindex="0"></canvas>
 </div>
 <div id="prKey" class="prBar"><span id="prData"></span><span id="prBand"></span><span id="prAnchor"></span>
 <button id="prRows" class="link">${icon('library')} Data</button></div>`
  $('Side').innerHTML = `
 <div class="prBar"><strong>Atmosphere</strong>
 <button id="prGuide" class="link">${icon('help')} How to read</button></div>
 <div id="prBands" role="group" aria-label="Wavelength bands"></div>
 <div id="prTools" class="prBar">
 <button id="prEdit" class="link">${icon('studio')} Edit windows</button>
 <button id="prReset" class="link">${icon('reset')} Reset</button>
 </div>
 <div id="prAnalysis">
 <div id="prTitle" class="prLabel"></div>
 <div id="prMetric" role="status"><strong id="prValue"></strong><span id="prError"></span></div>
 <div id="prExplain"></div>
 <div id="prBreakdown"></div>
 <div class="prBar"><span>Continuum</span><div class="prTabs" id="prLine" role="group" aria-label="Continuum fit">
 <button id="prLinear">Linear</button><button id="prFlat">Flat</button>
 </div></div>
 </div>
 <button id="prCompare" class="bordered">${icon('compare')} Compare spectra ${icon('right')}</button>
 <button id="prNoise" class="bordered">${icon('audio')} Test against noise ${icon('right')}</button>
 <button id="prCredit"></button>
 `
  return $
}
