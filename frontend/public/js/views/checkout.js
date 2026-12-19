import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'
import { navigate } from '../router.js'

export async function renderCheckout (container, options = {}) {
  try {
    const [basketResult, addressesResult] = await Promise.all([
      apiFetch('/rest/basket'),
      apiFetch('/rest/addresses')
    ])
    const cart = basketResult.data
    if (!cart.items.length) {
      container.replaceChildren(h('section', { className: 'empty-state' }, h('p', { text: 'Your cart is empty.' }), h('a', { className: 'button button-accent', href: '#/', text: 'Shop the collection' })))
      return
    }

    const addresses = (addressesResult.data || []).slice()
    let chosenAddress = addresses.find((address) => address.isDefault) || addresses[0] || null
    const formatAddress = (address) => `${address.recipientName}, ${address.streetLine}, ${address.city} ${address.postalCode}, ${address.country}`
    let checkoutAddress = options.shippingAddress || (chosenAddress ? formatAddress(chosenAddress) : '')
    const addressText = h('textarea', { id: 'checkout-address', name: 'shippingAddress', minlength: '5', maxlength: '255', required: true, rows: '4', placeholder: 'Street, city, postal code, country' })
    addressText.value = checkoutAddress
    const addressFeedback = h('p', { className: 'form-note', ariaLive: 'polite' })

    const couponLabel = h('p', { className: 'muted', text: cart.appliedCoupon ? `Applied coupon: ${cart.appliedCoupon.code} (${cart.appliedCoupon.discountPercent}% off)` : 'No coupon is currently applied.' })
    const couponCode = h('input', { type: 'text', maxlength: '32', placeholder: 'Coupon code', value: '' })
    const couponForm = h('form', { className: 'inline-actions' }, h('label', { className: 'visually-hidden', for: 'checkout-coupon' }, 'Coupon code'), couponCode, h('button', { className: 'button button-outline', type: 'submit', text: 'Apply' }))
    couponCode.id = 'checkout-coupon'
    couponForm.addEventListener('submit', async (event) => {
      event.preventDefault()
      try {
        await apiFetch('/rest/basket/coupon', { method: 'POST', json: { code: couponCode.value.trim() } })
        toast('Coupon updated.')
        await renderCheckout(container, { ...options, shippingAddress: addressText.value, initialStep: 3 })
      } catch (error) { toast(error.message, true) }
    })

    const steps = h('ol', { className: 'checkout-steps' },
      h('li', { className: 'active', text: '1. Cart' }),
      h('li', { text: '2. Shipping' }),
      h('li', { text: '3. Coupon / Credit' }),
      h('li', { text: '4. Review & Pay' }))

    const content = h('div', { className: 'panel stack' })
    const confirmation = h('div', { className: 'panel hidden', role: 'status' })
    let step = 1

    const setStep = (nextStep) => {
      step = nextStep
      Array.from(steps.children).forEach((item, index) => item.classList.toggle('active', index + 1 === step))
      content.replaceChildren()

      if (step === 1) {
        content.append(h('p', { className: 'eyebrow', text: 'Step 1' }), h('h1', { text: 'Review your cart' }))
        for (const item of cart.items) content.append(h('article', { className: 'order-row' }, h('div', {}, h('strong', { text: item.name }), h('p', { className: 'small muted', text: `Quantity ${item.quantity}` })), h('strong', { text: `$${Number(item.lineTotal).toFixed(2)}` })))
        content.append(h('div', { className: 'summary-line summary-total' }, h('span', { text: 'Subtotal' }), h('strong', { text: `$${Number(cart.subtotal).toFixed(2)}` })), h('button', { className: 'button button-accent', type: 'button', text: 'Continue to shipping', on: { click: () => setStep(2) } }))
      } else if (step === 2) {
        content.append(h('p', { className: 'eyebrow', text: 'Step 2' }), h('h1', { text: 'Shipping address' }))
        if (addresses.length) {
          const picker = h('select', { id: 'saved-address-picker', ariaLabel: 'Saved shipping address' }, h('option', { value: '', text: 'Use a custom address' }))
          addresses.forEach((address) => picker.append(h('option', { value: String(address.id), text: `${address.label}: ${address.streetLine}, ${address.city}` })))
          const matchingAddress = addresses.find((address) => formatAddress(address) === addressText.value)
          if (matchingAddress) picker.value = String(matchingAddress.id)
          picker.addEventListener('change', () => {
            const selected = addresses.find((address) => String(address.id) === picker.value)
            addressText.value = selected ? formatAddress(selected) : ''
            checkoutAddress = addressText.value
            addressFeedback.textContent = ''
          })
          content.append(h('label', {}, 'Saved address', picker))
        } else {
          content.append(h('p', { className: 'small muted', text: 'Save an address to your account for faster checkout next time.' }), h('a', { className: 'button button-outline', href: '#/account', text: 'Manage saved addresses' }))
        }
        content.append(h('label', {}, 'Shipping address', addressText), addressFeedback, h('div', { className: 'inline-actions' }, h('button', { className: 'button button-outline', type: 'button', text: 'Back', on: { click: () => setStep(1) } }), h('button', { className: 'button button-accent', type: 'button', text: 'Continue', on: { click: () => {
          checkoutAddress = addressText.value.trim()
          if (checkoutAddress.length < 5 || checkoutAddress.length > 255) {
            addressFeedback.textContent = 'Enter a shipping address between 5 and 255 characters.'
            addressText.focus()
            return
          }
          setStep(3)
        } } })))
      } else if (step === 3) {
        content.append(h('p', { className: 'eyebrow', text: 'Step 3' }), h('h1', { text: 'Coupon & store credit' }), couponLabel, couponForm)
        if (cart.appliedCoupon) content.append(h('button', { className: 'button button-outline', type: 'button', text: 'Remove coupon', on: { click: async () => {
          try {
            await apiFetch('/rest/basket/coupon', { method: 'DELETE' })
            toast('Coupon removed.')
            await renderCheckout(container, { ...options, shippingAddress: addressText.value, initialStep: 3 })
          } catch (error) { toast(error.message, true) }
        } } }))
        content.append(h('div', { className: 'summary-line' }, h('span', { text: 'Subtotal' }), h('strong', { text: `$${Number(cart.subtotal).toFixed(2)}` })), h('div', { className: 'summary-line' }, h('span', { text: 'Discount' }), h('strong', { text: `-$${Number(cart.discountAmount).toFixed(2)}` })), h('div', { className: 'summary-line summary-total' }, h('span', { text: 'Due today' }), h('strong', { text: `$${Number(cart.total).toFixed(2)}` })), h('div', { className: 'inline-actions' }, h('button', { className: 'button button-outline', type: 'button', text: 'Back', on: { click: () => setStep(2) } }), h('button', { className: 'button button-accent', type: 'button', text: 'Review order', on: { click: () => setStep(4) } })))
      } else {
        content.append(h('p', { className: 'eyebrow', text: 'Step 4' }), h('h1', { text: 'Review & pay' }), h('div', { className: 'panel stack' }, h('strong', { text: 'Ship to' }), h('p', { text: checkoutAddress })), h('div', { className: 'summary-line summary-total' }, h('span', { text: 'Store-credit payment' }), h('strong', { text: `$${Number(cart.total).toFixed(2)}` })), h('div', { className: 'inline-actions' }, h('button', { className: 'button button-outline', type: 'button', text: 'Back', on: { click: () => setStep(3) } }), h('button', { className: 'button button-accent', type: 'button', text: 'Pay with store credit', on: { click: async (event) => {
          event.currentTarget.disabled = true
          try {
            const result = await apiFetch('/rest/checkout', { method: 'POST', json: { shippingAddress: checkoutAddress } })
            confirmation.classList.remove('hidden')
            confirmation.replaceChildren(h('h2', { text: 'Order confirmed' }), h('p', { text: `${result.message || 'Checkout complete.'} Paid $${Number(result.data.totalPaid).toFixed(2)}. Remaining store credit: $${Number(result.data.remainingBalance).toFixed(2)}.` }), h('button', { className: 'button button-outline', type: 'button', text: 'View account', on: { click: () => navigate('account/orders') } }))
            await options.refreshSession?.()
          } catch (error) { event.currentTarget.disabled = false; toast(error.message, true) }
        } } })))
      }
    }

    setStep(options.initialStep || 1)
    container.replaceChildren(h('section', { className: 'stack' }, h('a', { href: '#/cart', className: 'muted', text: '← Back to cart' }), steps, content, confirmation))
  } catch (error) { container.replaceChildren(h('p', { className: 'empty-state', text: error.message })) }
}
