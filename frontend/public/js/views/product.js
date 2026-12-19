import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'
import { productStockPill } from './storefront.js'

export async function renderProduct (container, id, options = {}) {
  container.replaceChildren(h('div', { className: 'empty-state', text: 'Loading product…' }))
  try {
    const response = await apiFetch(`/api/Products/${encodeURIComponent(id)}`)
    const product = response.data
    const quantity = h('input', { type: 'number', min: '1', max: String(Math.max(1, product.stock)), value: '1', ariaLabel: 'Quantity' })
    const addButton = h('button', { className: 'button button-ink', type: 'button', text: 'Add to cart', disabled: product.stock <= 0, on: { click: () => options.addToCart(product.id, Number(quantity.value)) } })
    const heart = h('button', { className: 'button button-outline', type: 'button', text: options.isWishlisted(product.id) ? '♥ Saved to wishlist' : '♡ Add to wishlist', on: { click: () => options.toggleWishlist(product.id) } })
    const top = h('section', { className: 'product-detail' },
      h('div', { className: 'product-detail-art' }, h('img', { src: product.imageUrl || '/assets/products/fido2-security-key.svg', alt: product.name })),
      h('div', { className: 'stack' }, h('a', { href: '#/', className: 'muted small', text: '← Back to shop' }), h('p', { className: 'eyebrow', text: product.category }), h('h1', { text: product.name }), h('p', { text: product.description }), h('p', { className: 'price', text: `$${Number(product.price).toFixed(2)}` }), productStockPill(product.stock), h('div', { className: 'inline-actions' }, quantity, addButton, heart)))
    const reviewsTitle = h('h2', { text: 'Customer notes' })
    const reviewList = h('div', { className: 'review-list' })
    let editingReviewId = null
    const ratingInput = h('select', { name: 'rating' }, ...[5, 4, 3, 2, 1].map((rating) => h('option', { value: String(rating), text: `${rating} stars` })))
    const messageInput = h('textarea', { name: 'message', maxlength: '500', minlength: '2', required: true })
    const submitReview = h('button', { className: 'button button-accent', type: 'submit', text: 'Post review' })
    const reviewForm = h('form', { className: 'panel stack' }, h('h3', { text: 'Leave a review' }),
      h('label', {}, 'Rating', ratingInput),
      h('label', {}, 'Your review', messageInput),
      submitReview)
    reviewForm.addEventListener('submit', async (event) => {
      event.preventDefault()
      const data = new FormData(reviewForm)
      try {
        const editing = editingReviewId !== null
        await apiFetch(`/rest/products/${product.id}/reviews${editing ? `/${editingReviewId}` : ''}`, { method: editing ? 'PATCH' : 'POST', json: { rating: Number(data.get('rating')), message: String(data.get('message')) } })
        toast(editing ? 'Review updated.' : 'Review posted.')
        editingReviewId = null
        submitReview.textContent = 'Post review'
        reviewForm.querySelector('h3').textContent = 'Leave a review'
        reviewForm.reset()
        await renderProduct(container, id, options)
      } catch (error) { toast(error.message, true) }
    })
    const reviewsSection = h('section', { className: 'stack' }, reviewsTitle, reviewList)
    const content = h('div', { className: 'stack' }, top, reviewsSection, options.user ? reviewForm : h('p', { className: 'muted', text: 'Sign in to leave a review.' }))
    container.replaceChildren(content)
    const reviewResponse = await apiFetch(`/rest/products/${product.id}/reviews`)
    const reviews = reviewResponse.data || []
    const average = reviews.length ? reviews.reduce((sum, item) => sum + item.rating, 0) / reviews.length : 0
    reviewsTitle.textContent = `Customer notes · ${reviews.length ? `${average.toFixed(1)} / 5 (${reviews.length})` : 'No ratings yet'}`
    if (reviews.length) {
      const distribution = [5, 4, 3, 2, 1].map((rating) => {
        const count = reviews.filter((review) => review.rating === rating).length
        const widthClass = Math.round((count / reviews.length) * 5) * 20
        return h('li', { className: 'rating-breakdown-row' }, h('span', { text: `${rating} stars` }), h('span', { className: 'rating-breakdown-track', role: 'img', ariaLabel: `${count} of ${reviews.length} reviews gave ${rating} stars` }, h('span', { className: `rating-breakdown-fill rating-fill-${widthClass}` })), h('strong', { text: String(count) }))
      })
      reviewsSection.insertBefore(h('ul', { className: 'rating-breakdown' }, ...distribution), reviewList)
    }
    if (!reviews.length) reviewList.appendChild(h('p', { className: 'muted', text: 'Be the first to share how it works for you.' }))
    for (const review of reviews) {
      const row = h('article', { className: 'review-row' }, h('strong', { text: `${review.authorName} · ${review.rating}/5` }), h('p', { text: review.message }))
      if (options.user && review.authorName === options.user.name) {
        row.appendChild(h('button', { className: 'button button-outline', type: 'button', text: 'Edit my review', on: { click: () => {
          editingReviewId = review.id
          ratingInput.value = String(review.rating)
          messageInput.value = review.message
          submitReview.textContent = 'Save review'
          reviewForm.querySelector('h3').textContent = 'Edit your review'
          reviewForm.scrollIntoView({ behavior: 'smooth', block: 'center' })
        } } }))
      }
      reviewList.appendChild(row)
    }
  } catch (error) { container.replaceChildren(h('div', { className: 'empty-state', text: error.message })) }
}
