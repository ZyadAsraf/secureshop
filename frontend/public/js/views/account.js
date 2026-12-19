import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'

export async function renderAccount (container, options = {}) {
  try {
    const [profileResult, ordersResult] = await Promise.all([apiFetch('/rest/user/profile'), apiFetch('/rest/order-history')])
    const user = profileResult.data
    options.setUser(user)
    const name = h('input', { type: 'text', name: 'name', value: user.name, minlength: '2', maxlength: '80', required: true })
    const profile = h('form', { className: 'panel stack' }, h('p', { className: 'eyebrow', text: 'Account' }), h('h1', { text: `Hello, ${user.name}.` }), h('p', { className: 'muted', text: `${user.email} · ${user.role}` }), h('label', {}, 'Display name', name), h('button', { className: 'button button-ink', type: 'submit', text: 'Save profile' }))
    profile.addEventListener('submit', async (event) => { event.preventDefault(); try { await apiFetch('/rest/user/profile', { method: 'PUT', json: { name: name.value } }); toast('Profile updated.'); await renderAccount(container, options) } catch (error) { toast(error.message, true) } })
    const avatarUrl = typeof user.avatarUrl === 'string' && /^\/assets\/uploads\/[a-f0-9-]{36}\.(jpg|jpeg|png)$/i.test(user.avatarUrl) ? user.avatarUrl : null
    const avatarPreview = avatarUrl ? h('img', { src: avatarUrl, alt: 'Your profile avatar', width: '112', height: '112' }) : h('p', { className: 'muted small', text: 'No avatar uploaded.' })
    const avatarInput = h('input', { type: 'file', accept: '.jpg,.jpeg,.png', required: true, ariaLabel: 'Choose a JPG or PNG avatar' })
    const avatarForm = h('form', { className: 'panel stack' }, h('h2', { text: 'Profile image' }), avatarPreview, avatarInput, h('p', { className: 'small muted', text: 'JPG or PNG · up to 2 MB' }), h('button', { className: 'button button-outline', type: 'submit', text: 'Upload image' }))
    avatarForm.addEventListener('submit', async (event) => {
      event.preventDefault()
      const file = avatarInput.files?.[0]
      if (!file) return
      try {
        const formData = new FormData()
        formData.append('file', file)
        await apiFetch('/rest/file-upload', { method: 'POST', body: formData })
        toast('Avatar uploaded securely.')
        await renderAccount(container, options)
      } catch (error) { toast(error.message, true) }
    })
    const orders = (ordersResult.data || []).map((order) => h('article', { className: 'order-row' }, h('div', {}, h('strong', { text: `${order.orderNumber} · $${Number(order.totalPaid).toFixed(2)}` }), h('p', { className: 'small muted', text: `${order.createdAt ? new Date(order.createdAt).toLocaleDateString() : ''} · ${order.shippingAddress}` })), h('span', { className: 'order-status', text: order.status })))
    const orderPanel = h('section', { className: 'panel stack' }, h('h2', { text: 'Recent orders' }), ...(orders.length ? orders : [h('p', { className: 'empty-state', text: 'Your order history will appear here.' })]))
    container.replaceChildren(h('div', { className: 'account-layout' }, h('div', { className: 'stack' }, profile, avatarForm, h('section', { className: 'panel stack' }, h('h2', { text: 'Account shortcuts' }), h('a', { href: '#/account/orders', text: 'Order history' }), h('a', { href: '#/wishlist', text: 'Wishlist' }), h('a', { href: '#/support', text: 'Contact support' }))), orderPanel))
  } catch (error) { container.replaceChildren(h('p', { className: 'empty-state', text: error.message })) }
}
