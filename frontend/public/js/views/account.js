import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'
import { renderNotificationCenter } from './notifications.js'

function passwordStrength (password) {
  let score = 0
  if (password.length >= 10) score += 1
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1
  if (/[0-9]/.test(password)) score += 1
  if (/[^A-Za-z0-9]/.test(password)) score += 1
  return score
}

export async function renderAccount (container, options = {}) {
  try {
    const [profileResult, ordersResult, addressesResult, loyaltyResult] = await Promise.all([
      apiFetch('/rest/user/profile'),
      apiFetch('/rest/order-history'),
      apiFetch('/rest/addresses'),
      apiFetch('/rest/loyalty/summary')
    ])
    const user = profileResult.data
    options.setUser?.(user)

    const tabs = ['Profile', 'Security', 'Addresses', 'Orders & Returns', 'Loyalty', 'Notifications']
    let activeTab = 'Profile'
    const tabButtons = tabs.map((tab) => h('button', {
      className: 'button button-outline account-tab',
      type: 'button',
      text: tab,
      on: { click: () => { activeTab = tab; renderTab() } }
    }))

    const tabBar = h('aside', { className: 'account-sidebar panel', 'aria-label': 'Account sections' }, h('p', { className: 'eyebrow', text: 'My account' }), h('h1', { text: `Hello, ${user.name}.` }), h('p', { className: 'small muted', text: user.email }), h('span', { className: 'pill pill-good', text: `${loyaltyResult.data.currentTier} Member` }), ...tabButtons)
    const panel = h('div', { className: 'account-panel' })

    const profileTab = () => {
      const name = h('input', { type: 'text', name: 'name', value: user.name, minlength: '2', maxlength: '80', required: true })
      const profile = h('form', { className: 'panel stack' }, h('h2', { text: 'Profile' }), h('label', {}, 'Display name', name), h('button', { className: 'button button-ink', type: 'submit', text: 'Save profile' }))
      profile.addEventListener('submit', async (event) => {
        event.preventDefault()
        try { await apiFetch('/rest/user/profile', { method: 'PUT', json: { name: name.value } }); toast('Profile updated.'); await renderAccount(container, options) } catch (error) { toast(error.message, true) }
      })

      const avatarUrl = typeof user.avatarUrl === 'string' && /^\/assets\/uploads\/[-a-zA-Z0-9]+\.(jpg|jpeg|png)$/i.test(user.avatarUrl) ? user.avatarUrl : null
      const avatarPreview = avatarUrl ? h('img', { src: avatarUrl, alt: 'Your profile avatar', width: '112', height: '112' }) : h('p', { className: 'muted small', text: 'No avatar uploaded.' })
      if (avatarUrl) {
        const handleAvatarError = () => {
          avatarPreview.removeEventListener('error', handleAvatarError)
          avatarPreview.src = '/assets/default-avatar.svg'
        }
        avatarPreview.addEventListener('error', handleAvatarError)
      }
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
      return h('div', { className: 'stack' }, profile, avatarForm)
    }

    const securityTab = () => {
      const email = h('input', { type: 'email', maxlength: '180', value: user.email, required: true })
      const requestForm = h('form', { className: 'panel stack' }, h('h2', { text: 'Request password reset' }), h('label', {}, 'Email', email), h('button', { className: 'button button-ink', type: 'submit', text: 'Send reset request' }))
      const requestNote = h('p', { className: 'form-note', ariaLive: 'polite' })
      requestForm.appendChild(requestNote)
      requestForm.addEventListener('submit', async (event) => {
        event.preventDefault()
        try {
          const result = await apiFetch('/rest/user/reset-password', { method: 'POST', json: { email: email.value } })
          requestNote.textContent = result.devResetToken ? `${result.message} Development token: ${result.devResetToken}. Copy it into the reset-token field below.` : result.message
          toast('If the account exists, reset instructions were sent.')
        } catch (error) { toast(error.message, true) }
      })

      const token = h('input', { type: 'text', minlength: '32', maxlength: '128', required: true, placeholder: 'Reset token' })
      const newPassword = h('input', { type: 'password', minlength: '10', maxlength: '128', required: true, autocomplete: 'new-password' })
      const strength = h('progress', { min: '0', max: '4', value: '0', ariaLabel: 'Password strength' })
      const strengthText = h('p', { className: 'small muted', text: 'Use 10+ characters with mixed case, numbers, and symbols.' })
      newPassword.addEventListener('input', () => {
        const score = passwordStrength(newPassword.value)
        strength.value = String(score)
        strengthText.textContent = ['Very weak', 'Weak', 'Fair', 'Strong', 'Excellent'][score]
      })
      const confirmForm = h('form', { className: 'panel stack' }, h('h2', { text: 'Set a new password' }), h('label', {}, 'Reset token', token), h('label', {}, 'New password', newPassword), strength, strengthText, h('button', { className: 'button button-accent', type: 'submit', text: 'Update password' }))
      confirmForm.addEventListener('submit', async (event) => {
        event.preventDefault()
        try { await apiFetch('/rest/user/reset-password/confirm', { method: 'POST', json: { token: token.value, newPassword: newPassword.value } }); toast('Password updated.'); token.value = ''; newPassword.value = '' } catch (error) { toast(error.message, true) }
      })
      return h('div', { className: 'stack' }, requestForm, confirmForm)
    }

    const addresses = (addressesResult.data || []).slice()
    const addressTab = () => {
      const fields = {}
      for (const [name, label, placeholder, min, max] of [
        ['label', 'Label', 'Home', 1, 40], ['recipientName', 'Recipient name', user.name, 2, 80],
        ['streetLine', 'Street address', '10 University Ave', 5, 180], ['city', 'City', 'Cairo', 2, 80],
        ['postalCode', 'Postal code', '11511', 2, 20], ['country', 'Country', 'Egypt', 2, 80]
      ]) fields[name] = h('input', { type: 'text', name, minlength: String(min), maxlength: String(max), placeholder, required: true })
      const isDefault = h('input', { type: 'checkbox', name: 'isDefault' })
      const title = h('h2', { text: 'Add a saved address' })
      const submit = h('button', { className: 'button button-accent', type: 'submit', text: 'Save address' })
      const form = h('form', { className: 'panel stack' }, title, h('label', {}, 'Label', fields.label), h('label', {}, 'Recipient name', fields.recipientName), h('label', {}, 'Street address', fields.streetLine), h('label', {}, 'City', fields.city), h('label', {}, 'Postal code', fields.postalCode), h('label', {}, 'Country', fields.country), h('label', { className: 'inline-actions' }, isDefault, ' Set as default'), h('div', { className: 'inline-actions' }, submit, h('button', { className: 'button button-outline hidden', type: 'button', text: 'Cancel edit', on: { click: () => { editingId = null; form.reset(); title.textContent = 'Add a saved address'; submit.textContent = 'Save address'; cancelEdit.classList.add('hidden') } } })))
      const cancelEdit = form.querySelector('button[type="button"]')
      let editingId = null
      form.addEventListener('submit', async (event) => {
        event.preventDefault()
        const json = Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value]))
        json.isDefault = isDefault.checked
        try {
          await apiFetch(editingId ? `/rest/addresses/${editingId}` : '/rest/addresses', { method: editingId ? 'PUT' : 'POST', json })
          toast(editingId ? 'Address updated.' : 'Address saved.')
          await renderAccount(container, options)
        } catch (error) { toast(error.message, true) }
      })
      const rows = addresses.map((address) => {
        const edit = h('button', { className: 'button button-outline', type: 'button', text: 'Edit', on: { click: () => {
          editingId = address.id
          for (const key of Object.keys(fields)) fields[key].value = address[key]
          isDefault.checked = address.isDefault
          title.textContent = 'Edit saved address'
          submit.textContent = 'Update address'
          cancelEdit.classList.remove('hidden')
          fields.label.focus()
        } } })
        const remove = h('button', { className: 'button button-danger', type: 'button', text: 'Delete', on: { click: async () => {
          try { await apiFetch(`/rest/addresses/${address.id}`, { method: 'DELETE' }); toast('Address removed.'); await renderAccount(container, options) } catch (error) { toast(error.message, true) }
        } } })
        return h('article', { className: 'panel address-card' }, h('strong', { text: `${address.label}${address.isDefault ? ' · Default' : ''}` }), h('p', { className: 'small muted', text: `${address.recipientName}, ${address.streetLine}, ${address.city} ${address.postalCode}, ${address.country}` }), h('div', { className: 'inline-actions' }, edit, remove))
      })
      return h('div', { className: 'stack' }, form, addresses.length ? h('div', { className: 'stack' }, ...rows) : h('p', { className: 'empty-state', text: 'No saved addresses yet.' }))
    }

    const ordersTab = () => {
      const orders = (ordersResult.data || []).map((order) => h('article', { className: 'panel order-row' }, h('div', {}, h('strong', { text: `${order.orderNumber} · $${Number(order.totalPaid).toFixed(2)}` }), h('p', { className: 'small muted', text: `${order.createdAt ? new Date(order.createdAt).toLocaleDateString() : ''} · ${order.shippingAddress}` })), h('a', { className: 'button button-outline', href: '#/account/orders', text: 'View' })))
      return h('section', { className: 'panel stack' }, h('h2', { text: 'Orders & Returns' }), ...(orders.length ? orders : [h('p', { className: 'empty-state', text: 'No orders yet.' })]), h('a', { href: '#/account/returns', text: 'Return request tracking' }))
    }

    const loyaltyTab = () => {
      const loyalty = loyaltyResult.data
      return h('section', { className: 'panel stack' }, h('p', { className: 'eyebrow', text: 'Loyalty & Rewards' }), h('h2', { text: `${loyalty.currentTier} tier` }), h('p', { className: 'price', text: `$${Number(loyalty.lifetimeSpend).toFixed(2)} lifetime spend` }), h('progress', { min: '0', max: '100', value: String(loyalty.progressPercentage), ariaLabel: 'Progress to next loyalty tier' }), h('p', { className: 'small muted', text: loyalty.nextTier ? `${loyalty.progressPercentage}% toward ${loyalty.nextTier} ($${Number(loyalty.nextThreshold).toFixed(2)})` : 'Highest tier achieved.' }), h('ul', {}, ...loyalty.perks.map((perk) => h('li', { text: perk }))))
    }

    const renderTab = () => {
      tabButtons.forEach((button) => button.classList.toggle('active', button.textContent === activeTab))
      if (activeTab === 'Notifications') {
        const notificationPanel = h('div', {})
        panel.replaceChildren(notificationPanel)
        renderNotificationCenter(notificationPanel, { onChange: options.onNotificationsChange })
        return
      }
      panel.replaceChildren(activeTab === 'Profile' ? profileTab() : activeTab === 'Security' ? securityTab() : activeTab === 'Addresses' ? addressTab() : activeTab === 'Orders & Returns' ? ordersTab() : loyaltyTab())
    }

    renderTab()
    container.replaceChildren(h('div', { className: 'account-layout' }, tabBar, panel))
  } catch (error) { container.replaceChildren(h('p', { className: 'empty-state', text: error.message })) }
}
