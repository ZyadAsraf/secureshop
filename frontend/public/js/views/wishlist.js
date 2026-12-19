import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'

export async function renderWishlist (container, options = {}) {
  container.replaceChildren(h('section', { className: 'stack' }, h('p', { className: 'eyebrow', text: 'Saved for later' }), h('h1', { text: 'Wishlist' }), h('p', { className: 'muted', text: 'Wishlist syncing will be enabled with the wishlist service in the next phase. Items selected during this visit are shown below.' })))
  const ids = [...(options.wishlistIds || [])]
  if (!ids.length) { container.querySelector('section').appendChild(h('p', { className: 'empty-state', text: 'Your wishlist is empty.' })); return }
  const entries = []
  for (const id of ids) {
    try {
      const response = await apiFetch(`/api/Products/${encodeURIComponent(id)}`)
      const product = response.data
      entries.push(h('article', { className: 'panel order-row' }, h('div', {}, h('strong', { text: product.name }), h('p', { className: 'price', text: `$${Number(product.price).toFixed(2)}` })), h('button', { className: 'button button-accent', type: 'button', text: 'Move to cart', on: { click: async () => { try { await options.addToCart(product.id); toast('Item added to cart.') } catch (error) { toast(error.message, true) } } } })))
    } catch { /* A product removed by an administrator is skipped. */ }
  }
  container.querySelector('section').append(...entries)
}
