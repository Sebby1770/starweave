// Keep the CPU work off the animation thread. Only trusted source code is
// compiled. Catalog values and experiment settings are structured clones.
export function runGravity(simulateGravity, input, accept) {
  // Process a grid one case at a time. Keep one worker and avoid queuing
  // the whole batch of returned trajectories while the page is repainting.
  const queue = Array.isArray(input) ? input : [input]
  if (!queue.length) throw new RangeError('Choose at least one experiment.')
  let index = 0
  let done = false,
    worker,
    timer,
    url
  function cancel() {
    done = true
    worker?.terminate()
    clearTimeout(timer)
  }
  function finish(message) {
    if (done) return
    const last = message.error || index === queue.length - 1
    if (last) cancel()
    accept(message, index++)
    if (!done) {
      if (worker) worker.postMessage(queue[index])
      else fallback()
    }
  }
  function fallback() {
    if (done || timer !== undefined) return
    worker?.terminate()
    worker = null
    timer = setTimeout(() => {
      timer = undefined
      let result
      try {
        result = simulateGravity(queue[index])
      } catch (e) {
        finish({ error: e.message })
        return
      }
      finish({ result })
    }, 0)
  }
  function solve() {
    self.onmessage = ({ data }) => {
      try {
        const result = simulateGravity(data)
        const buffers = [result.baseline, result.experiment].flatMap((run) => [
          run.state.buffer,
          run.energy.buffer,
          run.angular.buffer,
        ])
        self.postMessage({ result }, buffers)
      } catch (error) {
        self.postMessage({ error: error.message })
      }
    }
  }
  try {
    url = URL.createObjectURL(
      new Blob([simulateGravity.toString(), '\n(', solve.toString(), ')()'], {
        type: 'text/javascript',
      }),
    )
    worker = new Worker(url)
    worker.onmessage = (e) => {
      if (worker) finish(e.data)
    }
    worker.onerror = (e) => {
      e.preventDefault()
      fallback()
    }
    worker.onmessageerror = fallback
    worker.postMessage(queue[index])
  } catch {
    fallback()
  } finally {
    if (url) URL.revokeObjectURL(url)
  }
  return cancel
}
