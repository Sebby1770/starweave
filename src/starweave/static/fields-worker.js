import { generateFields } from './planet-fields.js'
self.onmessage = ({ data: { id, seed, width } }) => {
  try {
    const fields = generateFields(seed, width)
    self.postMessage({ id, fields }, [fields.data.buffer])
  } catch (error) {
    self.postMessage({ id, error: error.message })
  }
}
