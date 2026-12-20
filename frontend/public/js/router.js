const protectedRoutes = new Set(['account', 'account/orders', 'account/returns', 'account/notifications', 'wishlist', 'gift-cards', 'checkout', 'admin'])
let routeHandler = null
let authCheck = () => false

export function setRouteHandler (handler, isAuthenticated) {
  routeHandler = handler
  authCheck = isAuthenticated
}

export function currentRoute () {
  const hash = window.location.hash.replace(/^#\/?/, '')
  if (!hash) return { name: 'home', params: {} }
  const [path, query = ''] = hash.split('?')
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent)
  if (parts.length === 0 || parts[0] === 'catalogue') return { name: 'home', params: Object.fromEntries(new URLSearchParams(query)) }
  if (parts[0] === 'products' && parts.length === 2) return { name: 'product', params: { id: parts[1] } }
  if (parts[0] === 'account' && parts[1] === 'orders') return { name: 'account/orders', params: {} }
  if (parts[0] === 'account' && parts[1] === 'returns') return { name: 'account/returns', params: {} }
  if (parts[0] === 'account' && parts[1] === 'notifications') return { name: 'account/notifications', params: {} }
  if (['cart', 'checkout', 'account', 'wishlist', 'gift-cards', 'support', 'admin', 'login'].includes(parts[0]) && parts.length === 1) {
    return { name: parts[0], params: Object.fromEntries(new URLSearchParams(query)) }
  }
  return { name: 'not-found', params: {} }
}

function dispatch () {
  if (!routeHandler) return
  const route = currentRoute()
  if (protectedRoutes.has(route.name) && !authCheck()) {
    window.location.hash = '#/login'
    return
  }
  routeHandler(route)
}

export function initRouter () {
  window.addEventListener('hashchange', dispatch)
  dispatch()
}

export function navigate (path) {
  const next = path.startsWith('#') ? path : `#/${path.replace(/^\//, '')}`
  if (window.location.hash === next) dispatch()
  else window.location.hash = next
}
