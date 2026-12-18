// The static-site builder swaps this adapter for an in-browser Python worker.
export async function request(path, data, signal) {
  if (data === undefined) return fetch(path, { signal })
  return fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body:
      ['/api/project', '/api/orbit', '/api/system'].includes(path) && typeof data === 'string'
        ? data
        : JSON.stringify(data),
    signal,
  })
}

export const preloadVoyager = false
