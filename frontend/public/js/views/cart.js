import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'
import { navigate } from '../router.js'

export async function renderCart (container, options = {}) {
  if (!options.user) {
    container.replaceChildren(h('section', { className: 'stack' }, h('p', { className: 'eyebrow', text: 'Your bag' }), h('h1', { text: 'Cart' }), h('p', { className: 'empty-state', text: 'Sign in to view and manage your shopping cart.' }), h('a', { className: 'button button-accent', href: '#/login', text: 'Sign in' })))
    return
  }
  container.replaceChildren(h('p', { className: 'empty-state', text: 'Loading your cart…' }))
  try {
    const response = await apiFetch('/rest/basket')
    const cart = response.data
    options.updateCartCount(cart.items.reduce((sum, item) => sum + item.quantity, 0))
    const rows = cart.items.length ? cart.items.map((item) => {
      const quantity = h('input', { type: 'number', min: '1', max: '99', value: String(item.quantity), ariaLabel: `Quantity for ${item.name}` })
      const update = h('button', { className: 'button button-outline', type: 'button', text: 'Update', on: { click: async () => {
        try { await apiFetch(`/api/BasketItems/${item.id}`, { method: 'PUT', json: { quantity: Number(quantity.value) } }); await renderCart(container, options) } catch (error) { toast(error.message, true) }
      } } })
      const remove = h('button', { className: 'button button-danger', type: 'button', text: 'Remove', on: { click: async () => {
        try { await apiFetch(`/api/BasketItems/${item.id}`, { method: 'DELETE' }); await renderCart(container, options) } catch (error) { toast(error.message, true) }
      } } })
      return h('div', { className: 'cart-row' }, h('div', {}, h('strong', { text: item.name }), h('p', { className: 'muted small', text: `$${Number(item.unitPrice).toFixed(2)} × ${item.quantity} = $${Number(item.lineTotal).toFixed(2)}` })), h('div', { className: 'inline-actions' }, quantity, update, remove))
    }) : [h('p', { className: 'empty-state', text: 'Your cart is empty. Find something useful for your kit.' })]
    const summary = h('aside', { className: 'panel stack' }, h('h2', { text: 'Order summary' }),
      h('div', { className: 'summary-line' }, h('span', { text: 'Subtotal' }), h('strong', { text: `$${Number(cart.subtotal).toFixed(2)}` })),
      h('div', { className: 'summary-line' }, h('span', { text: 'Discount' }), h('strong', { text: `−$${Number(cart.discountAmount).toFixed(2)}` })),
      cart.appliedCoupon ? h('p', { className: 'muted small', text: `Coupon applied: ${cart.appliedCoupon.code}` }) : null,
      h('div', { className: 'summary-line summary-total' }, h('span', { text: 'Total' }), h('strong', { text: `$${Number(cart.total).toFixed(2)}` })))
    if (options.user) {
      const couponInput = h('input', { type: 'text', maxlength: '32', placeholder: 'Coupon code', ariaLabel: 'Coupon code' })
      summary.append(h('form', { className: 'form-inline', on: { submit: async (event) => {
        event.preventDefault()
        const code = couponInput.value.trim().toUpperCase()
        if (!code) { toast('Enter a coupon code.', true); return }
        try { const result = await apiFetch('/rest/basket/coupon', { method: 'POST', json: { code } }); couponInput.value = ''; toast(result.message); await renderCart(container, options) } catch (error) { toast(error.message, true) }
      } } }, couponInput, h('button', { className: 'button button-outline', type: 'submit', text: 'Apply' })))
      if (cart.appliedCoupon) summary.appendChild(h('button', { className: 'button button-outline', type: 'button', text: 'Remove coupon', on: { click: async () => { try { await apiFetch('/rest/basket/coupon', { method: 'DELETE' }); await renderCart(container, options) } catch (error) { toast(error.message, true) } } } }))
      summary.appendChild(h('button', { className: 'button button-accent', type: 'button', text: 'Continue to checkout', disabled: !cart.items.length, on: { click: () => navigate('checkout') } }))
    } else summary.appendChild(h('a', { className: 'button button-accent', href: '#/login', text: 'Sign in to check out' }))
    const section = h('section', {}, h('p', { className: 'eyebrow', text: 'Your bag' }), h('h1', { text: 'Cart' }), h('div', { className: 'cart-layout' }, h('div', { className: 'panel stack' }, ...rows), summary))
    container.replaceChildren(section)
  } catch (error) { container.replaceChildren(h('p', { className: 'empty-state', text: error.message })) }
}
