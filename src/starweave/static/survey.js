import './survey-data.js'
import { surveyPanel } from './survey-panel.js'
import { surveyForecast } from './survey-forecast.js'
import { surveyExport } from './survey-export.js'
import { icon } from './icons.js'
import { createSurvey } from './survey-view.js'
import { createSurveyStar } from './survey-star.js'
import { createSurveyPlots } from './survey-plots.js'
import { runSurveySearch } from './survey-runner.js'
import { createSurveySearch } from './survey-search.js'
import { surveySamples } from './survey-samples.js'
import { dynamics } from './orrery-math.js'

export function surveyWorkspace(enter) {
  const $ = (id) => document.getElementById(id)
  const root = $('surveyPage')
  const tools = $('surveyTools')
  let view
  function visible(value) {
    document.querySelector('main').hidden = $('posterTools').hidden = $('library').hidden = value
    $('studio').setAttribute('aria-pressed', String(!value))
    $('survey').setAttribute('aria-pressed', String(value))
    root.hidden = tools.hidden = !value
    document.body.classList.toggle('survey-mode', value)
  }
  function open(target) {
    if (!root.hidden) return
    enter()
    visible(true)
    if (!view)
      view = createSurvey(root, tools, {
        icon,
        surveyPanel,
        surveyExport,
        surveyForecast,
        createSurveyStar,
        createSurveyPlots,
        createSurveySearch,
        runSurveySearch,
        surveySamples,
        dynamics,
        sources: globalThis.SurveyData,
      })
    view.show(target)
    window.scrollTo(0, 0)
  }
  $('survey').onclick = () => open()
  return {
    open,
    leave() {
      if (root.hidden) return
      view.pause()
      visible(false)
      if (location.hash === '#survey')
        history.replaceState(null, '', location.pathname + location.search)
    },
  }
}
