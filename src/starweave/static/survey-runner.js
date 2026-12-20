// Both science workspaces run the same search. Only numeric vectors and
// settings cross the worker boundary. No catalog values or source labels.
export function runSurveySearch(createSurveySearch, { time, flux }, options, accept) {
  function workerMain() {
    const solver = createSurveySearch()
    self.onmessage = ({ data }) => {
      try {
        self.postMessage({ result: solver.scan(data.time, data.flux, data.options) })
      } catch (error) {
        self.postMessage({ error: error.message })
      }
    }
  }
  let worker,
    timer,
    done = false
  function terminate() {
    done = true
    clearTimeout(timer)
    worker?.terminate()
  }
  function deliver(message) {
    if (done) return
    terminate()
    accept(message)
  }
  function fallback() {
    if (done || timer !== undefined) return
    worker?.terminate()
    // Always settle asynchronously, even when workers are unavailable.
    timer = setTimeout(() => {
      let result
      try {
        result = createSurveySearch().scan(time, flux, options)
      } catch (e) {
        deliver({ error: e.message })
        return
      }
      deliver({ result })
    }, 0)
  }
  let url
  try {
    url = URL.createObjectURL(
      new Blob([createSurveySearch.toString(), '\n(', workerMain.toString(), ')()'], {
        type: 'text/javascript',
      }),
    )
    worker = new Worker(url)
    worker.onmessage = (e) => deliver(e.data)
    worker.onerror = (e) => {
      e.preventDefault()
      fallback()
    }
    worker.onmessageerror = fallback
    worker.postMessage({ time, flux, options })
  } catch {
    fallback()
  } finally {
    if (url) URL.revokeObjectURL(url)
  }
  return { terminate }
}
