import { loadPyodide } from './runtime/pyodide.mjs'

const [python, archive] = await Promise.all([
  loadPyodide({ indexURL: new URL('./runtime/', import.meta.url).href }),
  fetch(new URL('./starweave.zip', import.meta.url)).then((response) => {
    if (!response.ok) throw new Error('Could not load the Starweave package')
    return response.arrayBuffer()
  }),
])

python.unpackArchive(archive, 'zip')
// The Python source is constant. Pass all user input as values to the callable.
const request = python.runPython(`
from starweave.studio_api import StudioAPI
StudioAPI().request
`)

self.onmessage = ({ data: { id, path, body } }) => {
  let response
  try {
    response = body === undefined ? request(path) : request(path, body)
    const [status, mime, bytes, cache] = response.toJs()
    self.postMessage({ id, status, mime, bytes, cache }, [bytes.buffer])
  } catch (error) {
    console.error('Studio request failed', error)
    const bytes = JSON.stringify({ error: 'Studio could not complete this request.' })
    self.postMessage({ id, status: 500, mime: 'application/json', bytes })
  } finally {
    response?.destroy()
  }
}
self.postMessage({ ready: true })
