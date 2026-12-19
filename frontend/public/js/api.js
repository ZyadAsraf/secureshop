let csrfToken = ''
let csrfPromise = null

async function getCsrfToken () {
  if (!csrfPromise) {
    csrfPromise = fetch('/rest/csrf-token', { credentials: 'same-origin' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not establish a secure session.')
        const payload = await response.json()
        csrfToken = typeof payload.csrfToken === 'string' ? payload.csrfToken : ''
        return csrfToken
      })
      .finally(() => { csrfPromise = null })
  }
  return await csrfPromise
}

export async function apiFetch (url, options = {}) {
  const method = String(options.method || 'GET').toUpperCase()
  const headers = new Headers(options.headers || {})
  let body = options.body
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.json)
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    if (!csrfToken) await getCsrfToken()
    headers.set('X-CSRF-Token', csrfToken)
  }
  const response = await fetch(url, { ...options, method, headers, body, credentials: 'same-origin' })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(payload.error || `Request failed (${response.status})`)
    error.status = response.status
    error.code = payload.code
    throw error
  }
  return payload
}
