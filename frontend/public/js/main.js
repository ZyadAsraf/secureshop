import { apiFetch } from './api.js'
import { initRouter, navigate, setRouteHandler } from './router.js'
import { createModal, h, toast } from './ui.js'
import { renderHome, setWishlistIds } from './views/storefront.js'
import { renderProduct } from './views/product.js'
import { renderCart } from './views/cart.js'
import { renderCheckout } from './views/checkout.js'
import { renderAuth } from './views/auth.js'
import { renderAccount } from './views/account.js'
import { renderOrders } from './views/orders.js'
import { renderAdmin } from './views/admin.js'
import { renderWishlist } from './views/wishlist.js'
import { renderGiftCards } from './views/giftcards.js'
import { renderSupport } from './views/support.js'
import { refreshNotificationBadge, renderNotificationCenter, renderNotificationDrawer } from './views/notifications.js'

const state = { user: null, wishlistIds: new Set(), cartCount: 0 }
const content = document.getElementById('route-view')
const modal = createModal()

function setUser (user) {
  state.user = user
  const isLoggedIn = Boolean(user)
  document.getElementById('user-banner').classList.toggle('hidden', !isLoggedIn)
  document.getElementById('account-link').classList.toggle('hidden', !isLoggedIn)
  document.getElementById('login-link').classList.toggle('hidden', isLoggedIn)
  document.getElementById('logout-btn').classList.toggle('hidden', !isLoggedIn)
  document.getElementById('admin-link').classList.toggle('hidden', !isLoggedIn || user.role !== 'admin')
  document.getElementById('user-greeting').textContent = user ? `Signed in as ${user.name}` : ''
  document.getElementById('wallet-balance').textContent = user ? `$${Number(user.walletBalance || 0).toFixed(2)}` : '$0.00'
  if (!isLoggedIn) {
    updateCartCount(0)
    state.wishlistIds.clear()
    setWishlistIds(state.wishlistIds)
  }
}

function updateCartCount (count) {
  state.cartCount = Number.isFinite(count) ? count : 0
  document.getElementById('cart-count').textContent = String(state.cartCount)
}

async function refreshSession () {
  try {
    const response = await apiFetch('/rest/user/session')
    setUser(response.data)
    if (!response.data) return
    const basket = await apiFetch('/rest/basket')
    updateCartCount((basket.data.items || []).reduce((sum, item) => sum + item.quantity, 0))
    const wishlist = await apiFetch('/rest/wishlist')
    state.wishlistIds = new Set((wishlist.data || []).map((item) => item.productId))
    setWishlistIds(state.wishlistIds)
    await refreshNotificationBadge(document.getElementById('notification-count'), document.getElementById('notifications-button'))
  } catch {
    setUser(null)
  }
}

async function addToCart (productId, quantity = 1) {
  if (!state.user) { toast('Sign in to add items to your cart.', true); navigate('login'); return }
  try {
    await apiFetch('/api/BasketItems', { method: 'POST', json: { productId, quantity } })
    toast('Added to your cart.')
    const basket = await apiFetch('/rest/basket')
    updateCartCount((basket.data.items || []).reduce((sum, item) => sum + item.quantity, 0))
    return true
  } catch (error) { toast(error.message, true); return false }
}

async function toggleWishlist (productId) {
  if (!state.user) { toast('Sign in to save wishlist items.', true); navigate('login'); return }
  try {
    if (state.wishlistIds.has(productId)) {
      await apiFetch(`/rest/wishlist/${productId}`, { method: 'DELETE' })
      state.wishlistIds.delete(productId)
      toast('Removed from wishlist.')
    } else {
      await apiFetch('/rest/wishlist', { method: 'POST', json: { productId } })
      state.wishlistIds.add(productId)
      toast('Added to wishlist.')
    }
    setWishlistIds(state.wishlistIds)
    if (window.location.hash === '#/wishlist') await renderWishlist(content, { wishlistIds: state.wishlistIds, addToCart, toggleWishlist })
    else if (window.location.hash.startsWith('#/products/')) await routeHandler({ name: 'product', params: { id: window.location.hash.split('/').pop() } })
    else if (!window.location.hash || window.location.hash === '#/') await renderHome(content, storefrontOptions)
  } catch (error) { toast(error.message, true) }
}

async function quickView (product) {
  const details = h('div', { className: 'stack' },
    h('img', { src: product.imageUrl || '/assets/products/fido2-security-key.svg', alt: product.name }),
    h('p', { className: 'eyebrow', text: product.category }),
    h('h3', { text: product.name }),
    h('p', { text: product.description }),
    h('p', { className: 'price', text: `$${Number(product.price).toFixed(2)}` }),
    h('div', { className: 'inline-actions' },
      h('a', { className: 'button button-outline', href: `#/products/${product.id}`, text: 'Full details', on: { click: () => modal.close() } }),
      h('button', { className: 'button button-accent', type: 'button', text: 'Add to cart', on: { click: () => { modal.close(); addToCart(product.id) } } })))
  modal.open('Quick view', details)
}

const storefrontOptions = {
  addToCart,
  toggleWishlist,
  quickView,
  isWishlisted: (id) => state.wishlistIds.has(id)
}

async function showRoute (route) {
  const heading = route.name === 'home' ? 'CircuitBay storefront' : `CircuitBay ${route.name}`
  content.setAttribute('aria-label', heading)
  if (route.name === 'home') await renderHome(content, { ...storefrontOptions, initialQuery: route.params.q || '' })
  else if (route.name === 'product') await renderProduct(content, route.params.id, { ...storefrontOptions, user: state.user })
  else if (route.name === 'cart') await renderCart(content, { user: state.user, updateCartCount })
  else if (route.name === 'checkout') await renderCheckout(content, { refreshSession })
  else if (route.name === 'login') renderAuth(content, { refreshSession })
  else if (route.name === 'account') await renderAccount(content, { setUser, onNotificationsChange: refreshNotificationCount })
  else if (route.name === 'account/notifications') await renderNotificationCenter(content, { onChange: refreshNotificationCount })
  else if (route.name === 'account/orders') await renderOrders(content)
  else if (route.name === 'account/returns') content.replaceChildren(h('section', { className: 'empty-state' }, h('h1', { text: 'Returns' }), h('p', { text: 'Return requests and tracking are coming in a later phase.' }), h('a', { href: '#/account/orders', text: 'View your orders' })))
  else if (route.name === 'wishlist') await renderWishlist(content, { wishlistIds: state.wishlistIds, addToCart, toggleWishlist })
  else if (route.name === 'gift-cards') await renderGiftCards(content)
  else if (route.name === 'support') await renderSupport(content)
  else if (route.name === 'admin') {
    if (state.user?.role !== 'admin') content.replaceChildren(h('section', { className: 'empty-state' }, h('h1', { text: 'Admin access only' }), h('p', { text: 'This section is restricted to administrators.' })))
    else await renderAdmin(content)
  } else content.replaceChildren(h('section', { className: 'empty-state' }, h('h1', { text: 'Page not found' }), h('p', { text: 'That address does not match a CircuitBay page.' }), h('a', { className: 'button button-accent', href: '#/', text: 'Return to the shop' })))
  document.getElementById('main-nav').classList.remove('open')
  document.getElementById('menu-toggle').setAttribute('aria-expanded', 'false')
}

const routeHandler = showRoute

async function refreshNotificationCount () {
  await refreshNotificationBadge(document.getElementById('notification-count'), document.getElementById('notifications-button'))
}

document.addEventListener('DOMContentLoaded', async () => {
  setRouteHandler(routeHandler, () => Boolean(state.user))
  document.getElementById('menu-toggle').addEventListener('click', () => {
    const nav = document.getElementById('main-nav')
    const expanded = nav.classList.toggle('open')
    document.getElementById('menu-toggle').setAttribute('aria-expanded', String(expanded))
  })
  const notificationsButton = document.getElementById('notifications-button')
  const notificationCount = document.getElementById('notification-count')
  const notificationDrawer = h('div', { id: 'notification-drawer', className: 'notification-drawer hidden', role: 'dialog', ariaModal: 'true', ariaLabel: 'Notifications' })
  const closeNotificationDrawer = () => {
    notificationDrawer.classList.add('hidden')
    notificationDrawer.replaceChildren()
    notificationsButton.focus()
  }
  notificationDrawer.addEventListener('click', (event) => {
    if (event.target === notificationDrawer) closeNotificationDrawer()
  })
  document.body.appendChild(notificationDrawer)
  notificationsButton.addEventListener('click', async () => {
    if (!state.user) { toast('Sign in to view notifications.', true); navigate('login'); return }
    notificationDrawer.classList.remove('hidden')
    await renderNotificationDrawer(notificationDrawer, { onClose: closeNotificationDrawer, onChange: refreshNotificationCount })
    notificationDrawer.querySelector('button')?.focus()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const nav = document.getElementById('main-nav')
      nav.classList.remove('open')
      document.getElementById('menu-toggle').setAttribute('aria-expanded', 'false')
      if (!notificationDrawer.classList.contains('hidden')) closeNotificationDrawer()
    }
  })
  document.getElementById('header-search').addEventListener('submit', (event) => {
    event.preventDefault()
    const query = document.getElementById('header-search-input').value.trim()
    navigate(`?q=${encodeURIComponent(query)}`)
  })
  document.getElementById('logout-btn').addEventListener('click', async () => {
    try { await apiFetch('/rest/user/logout', { method: 'POST' }); setUser(null); toast('Signed out securely.'); navigate('') } catch (error) { toast(error.message, true) }
  })
  document.getElementById('newsletter-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    const email = document.getElementById('newsletter-email')
    const output = document.getElementById('newsletter-result')
    try {
      const result = await apiFetch('/rest/newsletter/subscribe', { method: 'POST', json: { email: email.value } })
      output.textContent = result.couponCode ? `${result.message} Code: ${result.couponCode}` : result.message
      email.value = ''
    } catch (error) { output.textContent = error.message; toast(error.message, true) }
  })
  await refreshSession()
  if (!state.user) {
    notificationCount.textContent = '0'
    notificationCount.classList.add('hidden')
  }
  initRouter()
})
