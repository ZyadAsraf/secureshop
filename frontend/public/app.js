'use strict'

const state = {
  user: null,
  csrfToken: '',
  selectedProduct: null
}

function el (tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined && text !== null) node.textContent = String(text)
  return node
}

function showToast (message, isError = false) {
  const toast = document.getElementById('toast')
  toast.textContent = message
  toast.classList.remove('hidden', 'error')
  if (isError) toast.classList.add('error')
}

async function ensureCsrfToken () {
  const res = await fetch('/rest/csrf-token', { credentials: 'same-origin' })
  const data = await res.json()
  state.csrfToken = data.csrfToken || ''
}

async function apiFetch (url, options = {}) {
  const method = (options.method || 'GET').toUpperCase()
  const headers = Object.assign({}, options.headers || {})
  if (method !== 'GET' && method !== 'HEAD') {
    if (!state.csrfToken) await ensureCsrfToken()
    headers['X-CSRF-Token'] = state.csrfToken
  }
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json'
    options.body = JSON.stringify(options.json)
    delete options.json
  }
  const res = await fetch(url, Object.assign({}, options, { headers, credentials: 'same-origin' }))
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`)
  }
  return data
}

function switchView (viewName) {
  document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'))
  document.getElementById(`view-${viewName}`).classList.remove('hidden')
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === viewName)
  })
  document.getElementById('main-nav').classList.remove('open')
  if (viewName === 'cart' && state.user) loadCart()
  if (viewName === 'account' && state.user) loadAccount()
  if (viewName === 'admin' && state.user && state.user.role === 'admin') loadAdmin()
}

function updateAuthUI () {
  const isLoggedIn = Boolean(state.user)
  const isAdmin = isLoggedIn && state.user.role === 'admin'
  document.querySelectorAll('.auth-only').forEach((n) => n.classList.toggle('hidden', !isLoggedIn))
  document.querySelectorAll('.guest-only').forEach((n) => n.classList.toggle('hidden', isLoggedIn))
  document.querySelectorAll('.admin-only').forEach((n) => n.classList.toggle('hidden', !isAdmin))

  const banner = document.getElementById('user-banner')
  banner.classList.toggle('hidden', !isLoggedIn)
  if (isLoggedIn) {
    document.getElementById('user-greeting').textContent = `Signed in as ${state.user.name} (${state.user.role})`
    document.getElementById('wallet-balance').textContent = `$${Number(state.user.walletBalance || 0).toFixed(2)}`
  } else {
    document.getElementById('cart-count').textContent = '0'
  }
}

async function refreshSession () {
  try {
    const res = await apiFetch('/rest/user/profile')
    state.user = res.data
    updateAuthUI()
    await loadCart()
  } catch {
    state.user = null
    updateAuthUI()
  }
}

async function loadProducts (q = '', category = 'All') {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (category && category !== 'All') params.set('category', category)
  const res = await apiFetch(`/rest/products/search?${params.toString()}`)
  const grid = document.getElementById('product-grid')
  grid.replaceChildren()

  if (!res.data.length) {
    grid.appendChild(el('p', 'muted', 'No products matched your search.'))
    return
  }

  for (const prod of res.data) {
    const card = el('article', 'card product-card')
    const top = el('div')
    top.appendChild(el('span', 'muted small', prod.category))
    top.appendChild(el('h3', '', prod.name))
    top.appendChild(el('p', 'muted small', prod.description))
    top.appendChild(el('p', 'price-lg', `$${Number(prod.price).toFixed(2)}`))
    top.appendChild(el('p', 'muted small', `In stock: ${prod.stock}`))

    const actions = el('div', 'form-row')
    const viewBtn = el('button', 'btn btn-outline', 'Details')
    viewBtn.type = 'button'
    viewBtn.addEventListener('click', () => openProductDetail(prod))

    const addBtn = el('button', 'btn btn-primary', 'Add to Cart')
    addBtn.type = 'button'
    addBtn.addEventListener('click', () => addToCart(prod.id))

    actions.append(viewBtn, addBtn)
    card.append(top, actions)
    grid.appendChild(card)
  }
}

async function openProductDetail (prod) {
  state.selectedProduct = prod
  document.getElementById('detail-name').textContent = prod.name
  document.getElementById('detail-category').textContent = prod.category
  document.getElementById('detail-desc').textContent = prod.description
  document.getElementById('detail-price').textContent = `$${Number(prod.price).toFixed(2)}`
  document.getElementById('detail-stock').textContent = `Available Stock: ${prod.stock}`
  document.getElementById('product-detail-card').classList.remove('hidden')

  const res = await apiFetch(`/rest/products/${prod.id}/reviews`)
  const list = document.getElementById('reviews-list')
  list.replaceChildren()
  if (!res.data.length) {
    list.appendChild(el('p', 'muted small', 'No reviews yet.'))
    return
  }
  for (const r of res.data) {
    const row = el('div', 'item-row')
    row.appendChild(el('strong', '', `${r.authorName} (${r.rating}/5)`))
    row.appendChild(el('span', '', r.message))
    list.appendChild(row)
  }
}

async function addToCart (productId) {
  if (!state.user) {
    showToast('Please log in first to add items to your cart.', true)
    switchView('auth')
    return
  }
  try {
    await apiFetch('/api/BasketItems', { method: 'POST', json: { productId, quantity: 1 } })
    showToast('Added item to cart.')
    await loadCart()
  } catch (err) {
    showToast(err.message, true)
  }
}

async function loadCart () {
  if (!state.user) return
  const res = await apiFetch('/rest/basket')
  const cart = res.data
  const container = document.getElementById('cart-items')
  container.replaceChildren()

  const totalQty = cart.items.reduce((s, i) => s + i.quantity, 0)
  document.getElementById('cart-count').textContent = String(totalQty)

  if (!cart.items.length) {
    container.appendChild(el('p', 'muted', 'Your cart is empty.'))
  } else {
    for (const item of cart.items) {
      const row = el('div', 'item-row')
      const info = el('div')
      info.appendChild(el('strong', '', item.name))
      info.appendChild(el('div', 'muted small', `$${item.unitPrice.toFixed(2)} x ${item.quantity} = $${item.lineTotal.toFixed(2)}`))

      const controls = el('div', 'search-bar')
      const qtyInput = el('input')
      qtyInput.type = 'number'
      qtyInput.min = '1'
      qtyInput.max = '99'
      qtyInput.value = String(item.quantity)
      qtyInput.style.width = '68px'

      const saveBtn = el('button', 'btn btn-outline', 'Update')
      saveBtn.type = 'button'
      saveBtn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/BasketItems/${item.id}`, {
            method: 'PUT',
            json: { quantity: Number(qtyInput.value) }
          })
          await loadCart()
        } catch (err) {
          showToast(err.message, true)
        }
      })

      const delBtn = el('button', 'btn btn-danger', 'Remove')
      delBtn.type = 'button'
      delBtn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/BasketItems/${item.id}`, { method: 'DELETE' })
          await loadCart()
        } catch (err) {
          showToast(err.message, true)
        }
      })

      controls.append(qtyInput, saveBtn, delBtn)
      row.append(info, controls)
      container.appendChild(row)
    }
  }

  document.getElementById('cart-subtotal').textContent = `$${cart.subtotal.toFixed(2)}`
  document.getElementById('cart-discount').textContent = `-$${cart.discountAmount.toFixed(2)}`
  document.getElementById('cart-total').textContent = `$${cart.total.toFixed(2)}`
}

async function loadAccount () {
  const [profileRes, ordersRes] = await Promise.all([
    apiFetch('/rest/user/profile'),
    apiFetch('/rest/order-history')
  ])
  state.user = profileRes.data
  updateAuthUI()
  document.getElementById('account-email').textContent = state.user.email
  document.getElementById('account-role').textContent = state.user.role
  document.getElementById('account-name').value = state.user.name

  const ordersList = document.getElementById('orders-list')
  ordersList.replaceChildren()
  if (!ordersRes.data.length) {
    ordersList.appendChild(el('p', 'muted', 'No past orders yet.'))
    return
  }
  for (const ord of ordersRes.data) {
    const row = el('div', 'item-row')
    const left = el('div')
    left.appendChild(el('strong', '', `${ord.orderNumber} — $${Number(ord.totalPaid).toFixed(2)}`))
    left.appendChild(el('div', 'muted small', `Status: ${ord.status} | Ship to: ${ord.shippingAddress}`))
    row.appendChild(left)
    ordersList.appendChild(row)
  }
}

async function loadAdmin () {
  const [usersRes, prodRes, coupRes] = await Promise.all([
    apiFetch('/api/admin/users'),
    apiFetch('/api/admin/products'),
    apiFetch('/api/admin/coupons')
  ])

  const uList = document.getElementById('admin-users-list')
  uList.replaceChildren()
  for (const u of usersRes.data) {
    const row = el('div', 'item-row')
    row.appendChild(el('span', '', `${u.email} (${u.role}, verified: ${u.isVerified}, active: ${u.isActive})`))
    if (u.id !== state.user.id) {
      const toggleBtn = el('button', 'btn btn-outline', u.isActive ? 'Deactivate' : 'Activate')
      toggleBtn.type = 'button'
      toggleBtn.addEventListener('click', async () => {
        await apiFetch(`/api/admin/users/${u.id}`, { method: 'PATCH', json: { isActive: !u.isActive } })
        await loadAdmin()
      })
      row.appendChild(toggleBtn)
    }
    uList.appendChild(row)
  }

  const pList = document.getElementById('admin-products-list')
  pList.replaceChildren()
  for (const p of prodRes.data) {
    const row = el('div', 'item-row')
    row.appendChild(el('span', '', `${p.name} — $${Number(p.price).toFixed(2)} (stock: ${p.stock})`))
    const delBtn = el('button', 'btn btn-danger', 'Delete')
    delBtn.type = 'button'
    delBtn.addEventListener('click', async () => {
      await apiFetch(`/api/admin/products/${p.id}`, { method: 'DELETE' })
      await loadAdmin()
      await loadProducts()
    })
    row.appendChild(delBtn)
    pList.appendChild(row)
  }

  const cList = document.getElementById('admin-coupons-list')
  cList.replaceChildren()
  for (const c of coupRes.data) {
    const row = el('div', 'item-row')
    row.appendChild(el('span', '', `${c.code} (${c.discountPercent}% off, uses: ${c.usedCount}/${c.maxUses}, active: ${c.isActive})`))
    const disBtn = el('button', 'btn btn-outline', c.isActive ? 'Disable' : 'Enable')
    disBtn.type = 'button'
    disBtn.addEventListener('click', async () => {
      await apiFetch(`/api/admin/coupons/${c.id}`, { method: 'PATCH', json: { isActive: !c.isActive } })
      await loadAdmin()
    })
    row.appendChild(disBtn)
    cList.appendChild(row)
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  await ensureCsrfToken()
  await refreshSession()
  await loadProducts()

  document.getElementById('menu-toggle').addEventListener('click', () => {
    document.getElementById('main-nav').classList.toggle('open')
  })

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view))
  })

  document.getElementById('logout-btn').addEventListener('click', async () => {
    await apiFetch('/rest/user/logout', { method: 'POST' })
    state.user = null
    updateAuthUI()
    showToast('Logged out securely.')
    switchView('catalogue')
  })

  document.getElementById('search-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const q = document.getElementById('search-input').value
    const cat = document.getElementById('category-filter').value
    await loadProducts(q, cat)
  })

  document.getElementById('detail-close-btn').addEventListener('click', () => {
    document.getElementById('product-detail-card').classList.add('hidden')
  })

  document.getElementById('detail-add-btn').addEventListener('click', () => {
    if (state.selectedProduct) addToCart(state.selectedProduct.id)
  })

  document.getElementById('review-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    if (!state.selectedProduct) return
    try {
      await apiFetch(`/rest/products/${state.selectedProduct.id}/reviews`, {
        method: 'POST',
        json: {
          rating: Number(document.getElementById('review-rating').value),
          message: document.getElementById('review-message').value
        }
      })
      document.getElementById('review-message').value = ''
      showToast('Review posted.')
      await openProductDetail(state.selectedProduct)
    } catch (err) {
      showToast(err.message, true)
    }
  })

  document.getElementById('newsletter-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    try {
      const res = await apiFetch('/rest/newsletter/subscribe', {
        method: 'POST',
        json: { email: document.getElementById('newsletter-email').value }
      })
      const out = document.getElementById('newsletter-result')
      out.textContent = res.couponCode
        ? `${res.message} Your code: ${res.couponCode}`
        : res.message
      out.classList.remove('hidden')
    } catch (err) {
      showToast(err.message, true)
    }
  })

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    try {
      await apiFetch('/rest/user/login', {
        method: 'POST',
        json: {
          email: document.getElementById('login-email').value,
          password: document.getElementById('login-password').value
        }
      })
      await refreshSession()
      showToast('Welcome back!')
      switchView('catalogue')
    } catch (err) {
      showToast(err.message, true)
    }
  })

  document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    try {
      const res = await apiFetch('/rest/user/register', {
        method: 'POST',
        json: {
          name: document.getElementById('reg-name').value,
          email: document.getElementById('reg-email').value,
          password: document.getElementById('reg-password').value
        }
      })
      if (res.devVerificationToken) {
        document.getElementById('verify-token').value = res.devVerificationToken
      }
      showToast(res.message)
    } catch (err) {
      showToast(err.message, true)
    }
  })

  document.getElementById('verify-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    try {
      const res = await apiFetch('/rest/user/verify-email', {
        method: 'POST',
        json: { token: document.getElementById('verify-token').value }
      })
      showToast(res.message)
    } catch (err) {
      showToast(err.message, true)
    }
  })

  document.getElementById('coupon-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    try {
      const res = await apiFetch('/rest/basket/coupon', {
        method: 'POST',
        json: { code: document.getElementById('coupon-input').value }
      })
      showToast(res.message)
      await loadCart()
    } catch (err) {
      showToast(err.message, true)
    }
  })

  document.getElementById('remove-coupon-btn').addEventListener('click', async () => {
    try {
      await apiFetch('/rest/basket/coupon', { method: 'DELETE' })
      showToast('Coupon removed.')
      await loadCart()
    } catch (err) {
      showToast(err.message, true)
    }
  })

  document.getElementById('checkout-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    try {
      const res = await apiFetch('/rest/checkout', {
        method: 'POST',
        json: { shippingAddress: document.getElementById('checkout-address').value }
      })
      const box = document.getElementById('order-confirmation')
      box.textContent = `${res.message} Paid: $${res.data.totalPaid.toFixed(2)}. Remaining wallet: $${res.data.remainingBalance.toFixed(2)}.`
      box.classList.remove('hidden')
      await refreshSession()
    } catch (err) {
      showToast(err.message, true)
    }
  })

  document.getElementById('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    try {
      await apiFetch('/rest/user/profile', {
        method: 'PUT',
        json: { name: document.getElementById('account-name').value }
      })
      showToast('Profile updated.')
      await loadAccount()
    } catch (err) {
      showToast(err.message, true)
    }
  })

  document.getElementById('avatar-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const fileInput = document.getElementById('avatar-file')
    if (!fileInput.files.length) return
    try {
      const formData = new FormData()
      formData.append('file', fileInput.files[0])
      const res = await apiFetch('/rest/file-upload', { method: 'POST', body: formData })
      document.getElementById('avatar-status').textContent = `Uploaded: ${res.url}`
      showToast('Avatar uploaded securely.')
    } catch (err) {
      showToast(err.message, true)
    }
  })

  document.getElementById('admin-product-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    try {
      await apiFetch('/api/admin/products', {
        method: 'POST',
        json: {
          name: document.getElementById('admin-prod-name').value,
          description: document.getElementById('admin-prod-desc').value,
          category: document.getElementById('admin-prod-cat').value,
          price: Number(document.getElementById('admin-prod-price').value),
          stock: Number(document.getElementById('admin-prod-stock').value)
        }
      })
      showToast('Product created.')
      await loadAdmin()
      await loadProducts()
    } catch (err) {
      showToast(err.message, true)
    }
  })

  document.getElementById('admin-coupon-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    try {
      await apiFetch('/api/admin/coupons', {
        method: 'POST',
        json: {
          code: document.getElementById('admin-coup-code').value,
          discountPercent: Number(document.getElementById('admin-coup-pct').value),
          maxUses: Number(document.getElementById('admin-coup-uses').value)
        }
      })
      showToast('Coupon created.')
      await loadAdmin()
    } catch (err) {
      showToast(err.message, true)
    }
  })
})
