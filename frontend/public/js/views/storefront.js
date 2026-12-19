import { apiFetch } from '../api.js'
import { h, showSkeletons, toast } from '../ui.js'
import { navigate } from '../router.js'

let wishlistIds = new Set()
let callbacks = {}
let searchTimer = null

function stockPill (stock) {
  if (stock <= 0) return h('span', { className: 'stock-pill stock-out', text: 'Out of stock' })
  if (stock <= 5) return h('span', { className: 'stock-pill stock-low', text: `Low stock · ${stock}` })
  return h('span', { className: 'stock-pill stock-in', text: 'In stock' })
}

function productCard (product) {
  const art = h('a', { className: 'product-art', href: `#/products/${product.id}`, ariaLabel: `View ${product.name}` },
    h('img', { src: product.imageUrl || '/assets/products/fido2-security-key.svg', alt: product.name, loading: 'lazy' }))
  const info = h('div', { className: 'product-info' },
    h('span', { className: 'eyebrow', text: product.category }),
    h('a', { href: `#/products/${product.id}`, text: product.name }),
    h('p', { className: 'small muted', text: product.description }),
    h('p', { className: 'rating-stars', text: product.reviewCount ? `★ ${Number(product.averageRating).toFixed(1)} · ${product.reviewCount} reviews` : 'No ratings yet' }),
    h('span', { className: 'price', text: `$${Number(product.price).toFixed(2)}` }),
    stockPill(Number(product.stock || 0)))
  const heart = h('button', { className: 'button button-outline heart-button', type: 'button', ariaLabel: wishlistIds.has(product.id) ? 'Remove from wishlist' : 'Add to wishlist', text: wishlistIds.has(product.id) ? '♥' : '♡', on: { click: () => callbacks.toggleWishlist(product.id) } })
  const detail = h('button', { className: 'button button-outline', type: 'button', text: 'Quick view', on: { click: () => callbacks.quickView(product) } })
  const add = h('button', { className: 'button button-ink', type: 'button', text: 'Add', disabled: Number(product.stock || 0) <= 0, on: { click: () => callbacks.addToCart(product.id) } })
  return h('article', { className: 'product-card' }, art, info, h('div', { className: 'product-actions' }, heart, detail, add))
}

export async function renderHome (container, options = {}) {
  callbacks = options
  const initial = h('section', {},
    h('section', { className: 'hero' },
      h('div', {}, h('p', { className: 'eyebrow', text: 'Tools for the switched-on' }), h('h1', { text: 'Good gear. Better boundaries.' }), h('p', { text: 'Everyday essentials for protecting your devices, accounts, and peace of mind.' }), h('a', { className: 'button button-accent', href: '#catalogue', text: 'Shop the collection' })),
      h('div', { className: 'hero-art' }, h('img', { src: '/assets/products/fido2-security-key.svg', alt: 'Illustration of a security key' }))),
    h('div', { className: 'promo-strip', text: 'Gear up. Lock down. · Built for real-world security.' }),
    h('section', {}, h('div', { className: 'view-heading' }, h('div', {}, h('p', { className: 'eyebrow', text: 'The collection' }), h('h2', { text: 'Shop secure essentials' })), h('p', { text: 'Explore practical gear selected for the way you work and live.' })),
      h('div', { className: 'collection-row' }, ...['Electronics', 'Accessories', 'Security Gear'].map((category) => h('a', { className: 'collection-tile', href: `#catalogue?category=${encodeURIComponent(category)}`, text: category }))),
      h('div', { className: 'catalogue-toolbar', id: 'catalogue' },
        h('label', { className: 'wide-field' }, 'Search', h('input', { id: 'catalogue-query', type: 'search', maxlength: '100', placeholder: 'Product name or detail' })),
        h('label', {}, 'Category', h('select', { id: 'category-filter' }, h('option', { value: '', text: 'All categories' }))),
        h('label', {}, 'Sort', h('select', { id: 'sort-filter' }, h('option', { value: 'featured', text: 'Featured' }), h('option', { value: 'price-asc', text: 'Price: Low → High' }), h('option', { value: 'price-desc', text: 'Price: High → Low' }), h('option', { value: 'newest', text: 'Newest' }), h('option', { value: 'in-stock', text: 'In Stock Only' }))),
        h('label', {}, 'Min price', h('input', { id: 'min-price', type: 'number', min: '0', max: '100000', step: '0.01', placeholder: '$0' })),
        h('label', {}, 'Max price', h('input', { id: 'max-price', type: 'number', min: '0', max: '100000', step: '0.01', placeholder: 'No limit' }))),
      h('div', { className: 'product-grid', id: 'product-grid', ariaLive: 'polite' }),
      h('div', { className: 'trust-row' }, ...[['Secure checkout', 'Protected account sessions'], ['Curated essentials', 'Useful, not gimmicky'], ['People-first support', 'Real help when you need it'], ['Privacy by design', 'Less data, better defaults']].map(([title, detail]) => h('div', { className: 'trust-item' }, h('strong', { text: title }), h('p', { className: 'small muted', text: detail }))))))
  container.replaceChildren(initial)
  const categorySelect = container.querySelector('#category-filter')
  const queryInput = container.querySelector('#catalogue-query')
  const sortSelect = container.querySelector('#sort-filter')
  const minInput = container.querySelector('#min-price')
  const maxInput = container.querySelector('#max-price')

  async function load () {
    const grid = container.querySelector('#product-grid')
    showSkeletons(grid, 8)
    const params = new URLSearchParams()
    const q = queryInput.value.trim()
    if (q) params.set('q', q)
    if (categorySelect.value) params.set('category', categorySelect.value)
    params.set('sort', sortSelect.value)
    if (minInput.value !== '') params.set('minPrice', minInput.value)
    if (maxInput.value !== '') params.set('maxPrice', maxInput.value)
    if (sortSelect.value === 'in-stock') params.set('inStock', 'true')
    try {
      const response = await apiFetch(`/rest/products/search?${params}`)
      const products = response.data || []
      if (!products.length) grid.replaceChildren(h('p', { className: 'empty-state', text: 'No products matched those filters. Try widening your search.' }))
      else grid.replaceChildren(...products.map(productCard))
    } catch (error) {
      grid.replaceChildren(h('p', { className: 'empty-state', text: error.message }))
    }
  }

  function scheduleLoad () {
    window.clearTimeout(searchTimer)
    searchTimer = window.setTimeout(load, 220)
  }
  for (const control of [queryInput, categorySelect, sortSelect, minInput, maxInput]) control.addEventListener('input', scheduleLoad)
  categorySelect.addEventListener('change', load)
  sortSelect.addEventListener('change', load)
  const hashParams = new URLSearchParams(window.location.hash.split('?')[1] || '')
  const categoryParam = hashParams.get('category')
  queryInput.value = options.initialQuery || hashParams.get('q') || ''
  try {
    const catalogue = await apiFetch('/api/Products')
    const categories = [...new Set((catalogue.data || []).map((product) => product.category))].sort((a, b) => a.localeCompare(b))
    categorySelect.replaceChildren(h('option', { value: '', text: 'All categories' }), ...categories.map((category) => h('option', { value: category, text: category })))
    if (categories.includes(categoryParam)) categorySelect.value = categoryParam
  } catch { /* The search route below will show a readable error if the catalogue is unavailable. */ }
  await load()
}

export function setWishlistIds (ids) { wishlistIds = new Set(ids) }
export function productStockPill (stock) { return stockPill(stock) }
export function goToProduct (id) { navigate(`products/${id}`) }
