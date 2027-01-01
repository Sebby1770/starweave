import { prismDialogs } from './prism-dialogs.js'
import { prismEngine } from './prism-engine.js'
import { prismTrials } from './prism-trials.js'
import { drawLimb } from './prism-art.js'
import { prismPlot } from './prism-plot.js'
import { prismExport } from './prism-export.js'
import { prismPanel } from './prism-panel.js'
import { createPrism } from './prism-view.js'
import { dopplerCompare } from './doppler-compare.js'
import { dopplerAudio } from './doppler-audio.js'
import { dopplerEngine } from './doppler-engine.js'
import { createDopplerStage } from './doppler-stage.js'
import { dopplerTools } from './doppler-tools.js'
import { dopplerCharts } from './doppler-charts.js'
import { dopplerPanel } from './doppler-panel.js'
import { dopplerExport } from './doppler-export.js'
import { createDoppler } from './doppler-view.js'
import { simulateGravity } from './gravity-engine.js'
import { createGravityStage } from './gravity-stage.js'
import { gravityPlot } from './gravity-plot.js'
import { gravityPanel } from './gravity-panel.js'
import { gravitySweep } from './gravity-sweep.js'
import { gravityData } from './gravity-data.js'
import { runGravity } from './gravity-runner.js'
import { gravityExport } from './gravity-export.js'
import { createGravity } from './gravity-view.js'
import { encodeFilm } from './video.js'
import { renderResonanceFilm } from './resonance-film.js'
import { resonanceModel } from './resonance-model.js'
import { createResonanceAudio } from './resonance-audio.js'
import { createResonanceStage } from './resonance-stage.js'
import { createResonanceLab } from './resonance-lab.js'
import { createResonance } from './resonance.js'
import { dynamics } from './orrery-math.js'
import { surveySamples } from './survey-samples.js'
import { runSurveySearch } from './survey-runner.js'
import { createSurveySearch } from './survey-search.js'
import { preloadVoyager } from './transport.js'
import { icon } from './icons.js'
import { voyagerCatalog } from './voyager-catalog.js'
import { createVoyagerMap } from './voyager-map.js'
import { createVoyagerPlot } from './voyager-plot.js'
import { drawVoyagerPlanet } from './voyager-art.js'
import { voyagerPanel } from './voyager-panel.js'
import { createVoyager } from './voyager-view.js'

// The static site primes its offline copy while WebAssembly starts.
// Studio loads the snapshot on demand. Leaving while a fetch
// is pending must never take focus away from another editor.
export function voyagerWorkspace(enter, visit, survey) {
  const $ = (id) => document.getElementById(id)
  const root = $('voyagerPage'),
    tools = $('voyagerTools')
  let view,
    loading,
    request = 0
  function loadCatalog() {
    async function load(name) {
      const response = await fetch('./' + name + '.json')
      if (!response.ok) throw new Error('Catalog unavailable')
      return response.json()
    }
    // A missing velocity table should leave the atlas and local CSV fits usable.
    return Promise.all([
      load('voyager-data'),
      load('doppler-data').catch(() => []),
      load('prism-data')
        .then((data) => data.spectra)
        .catch(() => []),
    ])
  }
  if (preloadVoyager) {
    loading = loadCatalog()
    loading.catch(() => {
      loading = null
    })
  }
  function visible(value) {
    document.querySelector('main').hidden = $('posterTools').hidden = $('library').hidden = value
    $('studio').setAttribute('aria-pressed', String(!value))
    $('voyager').setAttribute('aria-pressed', String(value))
    root.hidden = tools.hidden = !value
    document.body.classList.toggle('voyager-mode', value)
  }
  async function open(params) {
    if (root.hidden) {
      enter()
      visible(true)
    }
    const current = ++request
    if (!view) {
      root.textContent = 'Loading the exoplanet catalog…'
      try {
        loading ??= loadCatalog()
        const [data, velocities, spectra] = await loading
        if (request !== current) return
        view = createVoyager(root, tools, {
          velocities,
          spectra,
          prismDialogs,
          prismEngine,
          prismTrials,
          drawLimb,
          prismPlot,
          prismExport,
          prismPanel,
          createPrism,
          dopplerAudio,
          dopplerCompare,
          dopplerEngine,
          createDopplerStage,
          dopplerTools,
          dopplerCharts,
          dopplerPanel,
          dopplerExport,
          createDoppler,
          simulateGravity,
          createGravityStage,
          gravityPlot,
          gravityPanel,
          gravitySweep,
          gravityData,
          runGravity,
          gravityExport,
          createGravity,
          encodeFilm,
          renderResonanceFilm,
          resonanceModel,
          createResonanceAudio,
          createResonanceStage,
          createResonanceLab,
          createResonance,
          dynamics,
          surveySamples,
          runSurveySearch,
          createSurveySearch,
          data,
          icon,
          voyagerPanel,
          createVoyagerMap,
          createVoyagerPlot,
          drawVoyagerPlanet,
          voyagerCatalog,
          visit,
          survey,
        })
      } catch {
        if (request !== current) return
        loading = null
        root.textContent = 'Could not load Voyager. '
        const retry = document.createElement('button')
        retry.textContent = 'Try again'
        retry.onclick = () => open(params)
        root.append(retry)
        return
      }
    }
    view.show(params)
    window.scrollTo(0, 0)
  }
  $('voyager').onclick = () => {
    if (root.hidden) open()
  }
  return {
    open,
    leave() {
      if (root.hidden) return
      request++
      view?.pause()
      visible(false)
      if (location.hash === '#voyager' || location.hash.startsWith('#voyager?'))
        history.replaceState(null, '', location.pathname + location.search)
    },
  }
}
