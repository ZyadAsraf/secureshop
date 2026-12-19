import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'
import { navigate } from '../router.js'

export async function renderCheckout (container, options = {}) {
  try {
    const response = await apiFetch('/rest/basket')
    const cart = response.data
    if (!cart.items.length) { container.replaceChildren(h('section', { className: 'empty-state' }, h('p', { text: 'Your cart is empty.' }), h('a', { href: '#/', text: 'Shop the collection' }))); return }
    const address = h('input', { id: 'checkout-address', type: 'text', minlength: '5', maxlength: '255', placeholder: 'Street, city, country', required: true, value: '' })
    const confirmation = h('div', { className: 'panel hidden', role: 'status' })
    const form = h('form', { className: 'panel stack' }, h('p', { className: 'eyebrow', text: 'Checkout · Shipping' }), h('h1', { text: 'Where should it go?' }), h('label', {}, 'Shipping address', address), h('div', { className: 'summary-line summary-total' }, h('span', { text: 'Due today' }), h('strong', { text: `$${Number(cart.total).toFixed(2)}` })), h('button', { className: 'button button-accent', type: 'submit', text: 'Pay with store credit' }), confirmation)
    form.addEventListener('submit', async (event) => {
      event.preventDefault()
      try {
        const result = await apiFetch('/rest/checkout', { method: 'POST', json: { shippingAddress: address.value } })
        confirmation.classList.remove('hidden')
        confirmation.replaceChildren(h('h2', { text: 'Order confirmed' }), h('p', { text: `${result.message} Paid $${Number(result.data.totalPaid).toFixed(2)}. Remaining store credit: $${Number(result.data.remainingBalance).toFixed(2)}.` }), h('button', { className: 'button button-outline', type: 'button', text: 'View account', on: { click: () => navigate('account/orders') } }))
        form.querySelector('button[type="submit"]').disabled = true
        await options.refreshSession()
      } catch (error) { toast(error.message, true) }
    })
    container.replaceChildren(h('section', { className: 'stack' }, h('a', { href: '#/cart', className: 'muted', text: '← Back to cart' }), form))
  } catch (error) { container.replaceChildren(h('p', { className: 'empty-state', text: error.message })) }
}
