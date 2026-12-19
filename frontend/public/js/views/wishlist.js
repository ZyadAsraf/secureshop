import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'

export async function renderWishlist (container, options = {}) {
  try {
    const response = await apiFetch('/rest/wishlist')
    const items = response.data || []
    const section = h('section', { className: 'stack' }, h('p', { className: 'eyebrow', text: 'Saved for later' }), h('h1', { text: 'Wishlist' }))

    if (!items.length) {
      section.append(h('p', { className: 'empty-state', text: 'Your wishlist is empty.' }))
    } else {
      for (const item of items) {
        const stockLabel = item.stock > 5 ? 'In Stock' : item.stock > 0 ? `Low Stock · ${item.stock}` : 'Out of Stock'
        const actions = h('div', { className: 'inline-actions' },
          h('a', { className: 'button button-outline', href: `#/products/${item.productId}`, text: 'View details' }),
          h('button', { className: 'button button-accent', type: 'button', text: 'Move to Cart', disabled: item.stock <= 0, on: { click: async () => {
            const added = await options.addToCart?.(item.productId)
            if (added) await options.toggleWishlist?.(item.productId)
          } } }),
          h('button', { className: 'button button-outline', type: 'button', text: 'Remove', on: { click: () => options.toggleWishlist?.(item.productId) } }))
        section.append(h('article', { className: 'panel order-row wishlist-row' },
          h('div', { className: 'inline-actions' }, h('img', { src: item.imageUrl || '/assets/logo.svg', alt: '', width: '72', height: '72' }), h('div', {}, h('strong', { text: item.name }), h('p', { className: 'price', text: `$${Number(item.price).toFixed(2)}` }), h('p', { className: 'small muted', text: stockLabel }))),
          actions
        ))
      }
    }
    container.replaceChildren(section)
  } catch (error) {
    container.replaceChildren(h('p', { className: 'empty-state', text: error.message }))
  }
}
