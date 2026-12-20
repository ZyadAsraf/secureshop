import { apiFetch } from '../api.js'
import { createModal, h, toast } from '../ui.js'

const tabs = ['Overview', 'Users', 'Products', 'Coupons', 'Orders', 'Support Tickets', 'Gift Cards', 'Audit Logs']
let modal = null

function money (value) {
  return `$${Number(value || 0).toFixed(2)}`
}

function table (headers, rows) {
  const head = h('thead', {}, h('tr', {}, ...headers.map((header) => h('th', { scope: 'col', text: header }))))
  const body = h('tbody', {}, ...rows)
  const search = h('input', { type: 'search', className: 'admin-table-search', placeholder: 'Search this section…', ariaLabel: 'Search this admin section' })
  search.addEventListener('input', () => {
    const query = search.value.trim().toLocaleLowerCase()
    for (const row of body.rows) row.hidden = !row.textContent.toLocaleLowerCase().includes(query)
  })
  return h('section', { className: 'admin-table-section stack' }, search,
    h('div', { className: 'admin-table-wrap' }, h('table', { className: 'admin-table' }, head, body)))
}

function statusPill (label, variant = '') {
  return h('span', { className: `admin-status-pill${variant ? ` ${variant}` : ''}`, text: label })
}

function confirmAction (title, message) {
  return new Promise((resolve) => {
    const onEscape = (event) => {
      if (event.key === 'Escape') finish(false)
    }
    const finish = (value) => {
      document.removeEventListener('keydown', onEscape)
      modal.close()
      resolve(value)
    }
    const content = h('div', { className: 'stack' },
      h('p', { text: message }),
      h('div', { className: 'inline-actions' },
        h('button', { className: 'button button-outline', type: 'button', text: 'Cancel', on: { click: () => finish(false) } }),
        h('button', { className: 'button button-danger', type: 'button', text: 'Confirm', on: { click: () => finish(true) } })))
    modal.open(title, content)
    document.addEventListener('keydown', onEscape)
  })
}

function productForm (product, onSave) {
  const form = h('form', { className: 'stack admin-product-form' },
    ...[
      ['name', 'Name', 'text', product?.name || ''],
      ['description', 'Description', 'text', product?.description || ''],
      ['category', 'Category', 'text', product?.category || ''],
      ['price', 'Price', 'number', product?.price ?? ''],
      ['stock', 'Stock', 'number', product?.stock ?? '']
    ].map(([name, label, type, value]) => h('label', {}, label, h('input', { name, type, value, required: true, ...(type === 'number' ? { min: '0', step: name === 'price' ? '0.01' : '1' } : {}) }))),
    h('div', { className: 'inline-actions' },
      h('button', { className: 'button button-accent', type: 'submit', text: product ? 'Save changes' : 'Create product' }),
      product ? h('button', { className: 'button button-outline', type: 'button', text: 'Cancel', on: { click: () => modal.close() } }) : null))
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(form)
    const payload = {
      name: String(data.get('name')),
      description: String(data.get('description')),
      category: String(data.get('category')),
      price: Number(data.get('price')),
      stock: Number(data.get('stock'))
    }
    await onSave(payload)
  })
  return form
}

export async function renderAdmin (container) {
  modal = createModal()
  const content = h('div', { className: 'admin-tab-content', 'aria-live': 'polite' })
  const tabList = h('div', { className: 'admin-tabs', role: 'tablist', ariaLabel: 'Admin dashboard sections' })
  const buttons = new Map()
  const section = h('section', { className: 'stack admin-dashboard' },
    h('p', { className: 'eyebrow', text: 'Operations' }),
    h('h1', { text: 'Admin dashboard' }),
    tabList,
    content)
  container.replaceChildren(section)

  async function loadTab (tabName) {
    for (const [label, button] of buttons) {
      const active = label === tabName
      button.classList.toggle('active', active)
      button.setAttribute('aria-selected', String(active))
      button.tabIndex = active ? 0 : -1
    }
    content.replaceChildren(h('p', { className: 'muted', text: 'Loading…' }))
    try {
      if (tabName === 'Overview') await renderOverview(content)
      else if (tabName === 'Users') await renderUsers(content)
      else if (tabName === 'Products') await renderProducts(content)
      else if (tabName === 'Coupons') await renderCoupons(content)
      else if (tabName === 'Orders') await renderOrders(content)
      else if (tabName === 'Support Tickets') await renderTickets(content)
      else if (tabName === 'Gift Cards') await renderGiftCards(content)
      else await renderAuditLogs(content)
    } catch (error) {
      content.replaceChildren(h('p', { className: 'empty-state', text: error.message }))
      toast(error.message, true)
    }
  }

  for (const [index, tabName] of tabs.entries()) {
    const button = h('button', {
      className: `button button-outline admin-tab${index === 0 ? ' active' : ''}`,
      type: 'button', role: 'tab', ariaSelected: String(index === 0), tabIndex: index === 0 ? 0 : -1,
      text: tabName,
      on: { click: () => loadTab(tabName), keydown: (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const current = tabs.indexOf(tabName)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length
        buttons.get(tabs[next]).focus()
        loadTab(tabs[next])
      } }
    })
    buttons.set(tabName, button)
    tabList.append(button)
  }
  await loadTab('Overview')
}

async function renderOverview (container) {
  const response = await apiFetch('/api/admin/overview')
  const labels = [
    ['Users', response.data.users], ['Active products', response.data.activeProducts],
    ['Orders', response.data.orders], ['Gross revenue', money(response.data.grossRevenue)],
    ['Open tickets', response.data.openTickets], ['Active coupons', response.data.activeCoupons],
    ['Pending returns', response.data.pendingReturns]
  ]
  container.replaceChildren(h('section', { className: 'admin-kpi-grid' }, ...labels.map(([label, value]) => h('article', { className: 'panel admin-kpi' }, h('span', { className: 'eyebrow', text: label }), h('strong', { text: value })))),
    h('p', { className: 'muted', text: 'Pending returns remain zero while the returns workflow is a non-persisting placeholder.' }))
}

async function renderUsers (container) {
  const response = await apiFetch('/api/admin/users')
  const rows = response.data.map((user) => h('tr', {},
    h('td', { text: user.name }), h('td', { text: user.email }), h('td', { text: user.role }), h('td', {}, statusPill(user.isActive ? 'Active' : 'Disabled', user.isActive ? 'is-active' : 'is-inactive')),
    h('td', {}, user.role === 'admin' ? h('span', { className: 'muted', text: 'Protected administrator' }) : h('button', {
      className: 'button button-outline', type: 'button', text: user.isActive ? 'Deactivate' : 'Activate',
      on: { click: async () => {
        if (user.isActive && !(await confirmAction('Deactivate account?', `Disable ${user.email}?`))) return
        try { await apiFetch(`/api/admin/users/${user.id}`, { method: 'PATCH', json: { isActive: !user.isActive } }); toast('Account updated.'); await renderUsers(container) } catch (error) { toast(error.message, true) }
      } }
    }))))
  container.replaceChildren(table(['Name', 'Email', 'Role', 'Status', 'Action'], rows))
}

async function renderProducts (container) {
  const response = await apiFetch('/api/admin/products')
  const create = h('button', { className: 'button button-accent', type: 'button', text: 'Add product', on: { click: () => modal.open('Add product', productForm(null, async (payload) => {
    try { await apiFetch('/api/admin/products', { method: 'POST', json: payload }); modal.close(); toast('Product created.'); await renderProducts(container) } catch (error) { toast(error.message, true) }
  })) } })
  const rows = response.data.map((product) => h('tr', {},
    h('td', { text: product.name }), h('td', { text: product.category }), h('td', { text: money(product.price) }), h('td', { text: product.stock }),
    h('td', {}, h('div', { className: 'inline-actions' },
      h('button', { className: 'button button-outline', type: 'button', text: 'Edit', on: { click: () => modal.open(`Edit ${product.name}`, productForm(product, async (payload) => {
        try { await apiFetch(`/api/admin/products/${product.id}`, { method: 'PUT', json: payload }); modal.close(); toast('Product updated.'); await renderProducts(container) } catch (error) { toast(error.message, true) }
      })) } }),
      h('button', { className: 'button button-danger', type: 'button', text: 'Delete', on: { click: async () => {
        if (!(await confirmAction('Delete product?', `Remove ${product.name} from the storefront?`))) return
        try { await apiFetch(`/api/admin/products/${product.id}`, { method: 'DELETE' }); toast('Product deleted.'); await renderProducts(container) } catch (error) { toast(error.message, true) }
      } } })))))
  container.replaceChildren(h('div', { className: 'admin-toolbar' }, create), table(['Product', 'Category', 'Price', 'Stock', 'Actions'], rows))
}

async function renderCoupons (container) {
  const response = await apiFetch('/api/admin/coupons')
  const form = h('form', { className: 'panel stack admin-inline-form' },
    h('h2', { text: 'Create coupon' }),
    ...[['code', 'Code', 'text'], ['discountPercent', 'Discount percent', 'number'], ['maxUses', 'Maximum uses', 'number']].map(([name, label, type]) => h('label', {}, label, h('input', { name, type, min: 1, max: name === 'discountPercent' ? 90 : undefined, required: true }))),
    h('button', { className: 'button button-accent', type: 'submit', text: 'Create coupon' }))
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(form)
    try {
      await apiFetch('/api/admin/coupons', { method: 'POST', json: { code: String(data.get('code')), discountPercent: Number(data.get('discountPercent')), maxUses: Number(data.get('maxUses')) } })
      toast('Coupon created.')
      await renderCoupons(container)
    } catch (error) { toast(error.message, true) }
  })
  const rows = response.data.map((coupon) => h('tr', {},
    h('td', { text: coupon.code }), h('td', { text: `${coupon.discountPercent}%` }), h('td', { text: `${coupon.usedCount}/${coupon.maxUses}` }), h('td', {}, statusPill(coupon.isActive ? 'Active' : 'Disabled', coupon.isActive ? 'is-active' : 'is-inactive')),
    h('td', {}, h('button', { className: 'button button-outline', type: 'button', text: coupon.isActive ? 'Deactivate' : 'Activate', on: { click: async () => {
      if (coupon.isActive && !(await confirmAction('Deactivate coupon?', `Disable ${coupon.code}?`))) return
      try { await apiFetch(`/api/admin/coupons/${coupon.id}`, { method: 'PATCH', json: { isActive: !coupon.isActive } }); toast('Coupon updated.'); await renderCoupons(container) } catch (error) { toast(error.message, true) }
    } } }))))
  container.replaceChildren(form, table(['Code', 'Discount', 'Uses', 'Status', 'Action'], rows))
}

async function renderOrders (container) {
  const response = await apiFetch('/api/admin/orders')
  const statuses = ['Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled']
  const rows = response.data.map((order) => {
    const select = h('select', { 'aria-label': `Status for order ${order.orderNumber}` }, ...statuses.map((status) => h('option', { value: status, selected: status === order.status, text: status })))
    return h('tr', {}, h('td', { text: order.orderNumber }), h('td', { text: order.User?.email || `User ${order.userId}` }), h('td', { text: money(order.totalPaid) }), h('td', {}, statusPill(order.status), select),
      h('td', {}, h('button', { className: 'button button-outline', type: 'button', text: 'Save', on: { click: async () => {
        if (select.value === 'Cancelled' && !(await confirmAction('Cancel order?', `Cancel order ${order.orderNumber}?`))) return
        try { await apiFetch(`/api/admin/orders/${order.id}`, { method: 'PATCH', json: { status: select.value } }); toast('Order status updated.'); await renderOrders(container) } catch (error) { toast(error.message, true) }
      } } })))
  })
  container.replaceChildren(table(['Order', 'Customer', 'Paid', 'Status', 'Action'], rows))
}

async function renderTickets (container) {
  const response = await apiFetch('/api/admin/support/tickets')
  const statuses = ['open', 'pending', 'resolved', 'closed']
  const rows = response.data.map((ticket) => {
    const select = h('select', { 'aria-label': `Status for ticket ${ticket.ticketNumber}` }, ...statuses.map((status) => h('option', { value: status, selected: status === ticket.status, text: status })))
    const messages = h('ul', {}, ...(ticket.messages || []).map((message) => h('li', { text: message.body })))
    return h('tr', {}, h('td', { text: ticket.ticketNumber }), h('td', { text: ticket.customer?.email || `User ${ticket.userId}` }), h('td', { text: ticket.subject }), h('td', {}, messages), h('td', {}, statusPill(ticket.status), select),
      h('td', {}, h('button', { className: 'button button-outline', type: 'button', text: 'Save', on: { click: async () => {
        if (select.value === 'closed' && !(await confirmAction('Close support ticket?', `Close ticket ${ticket.ticketNumber}?`))) return
        try { await apiFetch(`/api/admin/support/tickets/${ticket.id}`, { method: 'PATCH', json: { status: select.value } }); toast('Ticket status updated.'); await renderTickets(container) } catch (error) { toast(error.message, true) }
      } } })))
  })
  container.replaceChildren(table(['Ticket', 'Customer', 'Subject', 'Messages', 'Status', 'Action'], rows))
}

async function renderGiftCards (container) {
  const response = await apiFetch('/api/admin/gift-cards')
  const rows = response.data.map((card) => h('tr', {}, h('td', { text: card.code }), h('td', { text: money(card.amount) }), h('td', {}, statusPill(card.status)), h('td', { text: card.purchasedByUserId }), h('td', { text: card.redeemedByUserId ?? '—' }), h('td', { text: new Date(card.purchasedAt).toLocaleDateString() })))
  container.replaceChildren(h('p', { className: 'muted', text: 'Gift-card codes are masked in this administrative view.' }), table(['Code', 'Value', 'Status', 'Purchased by', 'Redeemed by', 'Purchased'], rows))
}

async function renderAuditLogs (container) {
  const response = await apiFetch('/api/admin/audit-logs')
  const rows = response.data.map((entry) => h('tr', {}, h('td', { text: new Date(entry.createdAt).toLocaleString() }), h('td', { text: entry.actorUserId }), h('td', { text: entry.action }), h('td', { text: `${entry.targetType}${entry.targetId ? ` #${entry.targetId}` : ''}` }), h('td', { text: entry.summary })))
  container.replaceChildren(table(['Time', 'Admin user ID', 'Action', 'Target', 'Summary'], rows))
}
