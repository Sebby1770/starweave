// A single tab owns one Python runtime. Keep the queue here so superseded
// previews can be removed before the worker spends time rendering them.
const pending = new Map()
let worker,
  busy = false,
  ready = false,
  nextId = 0

function pump() {
  if (busy || !ready || !pending.size) return
  const [id, { path, body }] = pending.entries().next().value
  busy = true
  worker.postMessage({ id, path, body })
}

function fail() {
  worker.terminate()
  worker = undefined
  busy = ready = false
  for (const job of pending.values()) {
    job.detach()
    job.reject(
      new Error('Could not load the Python renderer. Check the static site files and reload.'),
    )
  }
  pending.clear()
}

function start() {
  worker = new Worker(new URL('./renderer.js', import.meta.url), { type: 'module' })
  worker.onerror = worker.onmessageerror = fail
  worker.onmessage = ({ data }) => {
    if (data.ready) {
      ready = true
    } else {
      busy = false
      const job = pending.get(data.id)
      if (job) {
        pending.delete(data.id)
        job.detach()
        const headers = new Headers({ 'Content-Type': data.mime })
        if (data.cache) headers.set('X-Starweave-Cache', data.cache)
        job.resolve(new Response(data.bytes, { status: data.status, headers }))
      }
    }
    pump()
  }
}

export async function request(path, data, signal) {
  signal?.throwIfAborted()
  const body =
    ['/api/project', '/api/orbit', '/api/system'].includes(path) && typeof data === 'string'
      ? data
      : JSON.stringify(data)
  if (!worker) start()
  return new Promise((resolve, reject) => {
    const id = nextId++
    function abort() {
      pending.delete(id)
      reject(signal.reason)
    }
    const detach = () => signal?.removeEventListener('abort', abort)
    pending.set(id, { path, body, resolve, reject, detach })
    signal?.addEventListener('abort', abort, { once: true })
    pump()
  })
}

export const preloadVoyager = true
