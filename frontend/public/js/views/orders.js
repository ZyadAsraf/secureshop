import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'

const returnReasons = [
  ['damaged', 'Damaged'],
  ['wrong_item', 'Wrong item'],
  ['not_as_described', 'Not as described'],
  ['no_longer_needed', 'No longer needed'],
  ['other', 'Other']
]
const statusSteps = ['Confirmed', 'Processing', 'Shipped', 'Delivered']

function money (value) {
  return `$${Number(value || 0).toFixed(2)}`
}

function orderTimeline (status) {
  const activeIndex = statusSteps.indexOf(status)
  return h('ol', { className: 'order-timeline', 'aria-label': `Order status: ${status}` },
    ...statusSteps.map((step, index) => h('li', {
      className: `order-timeline-step${index < activeIndex ? ' complete' : ''}${index === activeIndex ? ' current' : ''}`,
      text: step
    })),
    ...(status === 'Cancelled' ? [h('li', { className: 'order-timeline-step cancelled', text: 'Cancelled' })] : []))
}

function renderReturnHistory (container, entries) {
  if (!entries.length) {
    container.replaceChildren(h('p', { className: 'small muted', text: 'No return requests have been recorded for this order.' }))
    return
  }
  container.replaceChildren(...entries.map((entry) => h('article', { className: 'panel stack return-history-card' },
    h('div', { className: 'inline-actions' },
      h('strong', { text: entry.rmaNumber || 'Return request' }),
      h('span', { className: 'pill', text: entry.status || 'Submitted' })),
    ...(entry.settlementMethod ? [h('p', { className: 'small', text: `Settlement: ${entry.settlementMethod}` })] : []))))
}

function renderRmaReceipt (data) {
  const sections = [
    ['Return request', data.returnRequest],
    ['Credit memo', data.creditMemo],
    ['Loyalty adjustment', data.loyaltyAdjustment],
    ['Settlement summary', data.settlementSummary]
  ]
  return h('section', { className: 'panel stack rma-receipt' },
    h('p', { className: 'eyebrow', text: 'Return confirmation' }),
    h('h3', { text: 'RMA receipt' }),
    ...sections.flatMap(([title, values]) => {
      if (!values || typeof values !== 'object') return []
      const fields = Object.entries(values).filter(([, value]) => value !== null && value !== undefined)
      if (!fields.length) return []
      return [h('section', { className: 'stack rma-receipt-section' },
        h('h4', { text: title }),
        ...fields.map(([name, value]) => h('p', { className: 'summary-line' },
          h('span', { text: name.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`).replace(/^./, (letter) => letter.toUpperCase()) }),
          h('strong', { text: typeof value === 'number' && /amount|refund|paid|balance/i.test(name) ? money(value) : String(value) }))))]
    }))
}

function createReturnForm (order, onSubmitted) {
  const itemControls = (order.items || []).map((item) => {
    const checkbox = h('input', { type: 'checkbox', name: 'selectedItem', value: String(item.id), ariaLabel: `Select ${item.productName} for return` })
    const quantity = h('input', { type: 'number', name: `quantity-${item.id}`, min: '1', max: String(item.quantity), value: '1', disabled: true, ariaLabel: `Return quantity for ${item.productName}` })
    checkbox.addEventListener('change', () => { quantity.disabled = !checkbox.checked })
    return h('div', { className: 'return-item-row' },
      h('label', { className: 'return-item-choice' }, checkbox, h('span', { text: `${item.productName} · purchased ${item.quantity}` })),
      h('label', { className: 'return-quantity' }, 'Qty', quantity))
  })
  const reason = h('select', { name: 'reason', required: true }, ...returnReasons.map(([value, label]) => h('option', { value, text: label })))
  const settlement = h('fieldset', { className: 'return-items-fieldset' },
    h('legend', { text: 'Settlement preference' }),
    h('label', { className: 'return-radio-choice' }, h('input', { type: 'radio', name: 'settlementMethod', value: 'original_wallet', required: true }), 'Original Wallet Refund'),
    h('label', { className: 'return-radio-choice' }, h('input', { type: 'radio', name: 'settlementMethod', value: 'store_credit', required: true }), 'Store Credit (+5% Retention Bonus where eligible)'))
  const result = h('div', { className: 'return-result', ariaLive: 'polite' })
  const form = h('form', { className: 'stack return-form' },
    h('fieldset', { className: 'return-items-fieldset' }, h('legend', { text: 'Choose items and quantities' }), ...itemControls),
    h('label', {}, 'Reason', reason),
    settlement,
    h('button', { className: 'button button-accent', type: 'submit', text: 'Submit return request' }),
    result)
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const selected = [...form.querySelectorAll('input[name="selectedItem"]:checked')]
    if (!selected.length) {
      result.replaceChildren(h('p', { className: 'form-note', text: 'Select at least one item to continue.' }))
      return
    }
    const data = new FormData(form)
    const items = selected.map((checkbox) => ({
      orderItemId: Number(checkbox.value),
      quantity: Number(data.get(`quantity-${checkbox.value}`)),
      reason: String(data.get('reason'))
    }))
    try {
      const response = await apiFetch(`/rest/orders/${order.id}/returns`, {
        method: 'POST',
        json: { items, settlementMethod: String(data.get('settlementMethod')) }
      })
      toast('Return request submitted.')
      await onSubmitted(response.data || response)
    } catch (error) {
      if (error.status === 501 || error.code === 'NOT_IMPLEMENTED') {
        result.replaceChildren(h('p', { className: 'empty-state', text: 'Returns are not available yet. Your order has not been changed.' }))
        return
      }
      result.replaceChildren(h('p', { className: 'form-note', text: error.message }))
    }
  })
  return form
}

async function showInvoice (container, orderId) {
  try {
    const response = await apiFetch(`/rest/orders/${orderId}/invoice`)
    const invoice = response.data
    const rows = (invoice.items || []).map((item) => h('tr', {},
      h('td', { text: item.productName }),
      h('td', { text: String(item.quantity) }),
      h('td', { text: money(item.unitPrice) }),
      h('td', { text: money(item.lineTotal) })))
    const invoiceView = h('article', { className: 'invoice-print-view panel stack' },
      h('div', { className: 'invoice-heading' }, h('div', {}, h('p', { className: 'eyebrow', text: 'CircuitBay · Gear up. Lock down.' }), h('h1', { text: 'Order invoice' })), h('strong', { className: 'invoice-number', text: invoice.orderNumber })),
      h('div', { className: 'invoice-meta' },
        h('div', {}, h('strong', { text: 'Billed to' }), h('p', { text: invoice.customer?.name || 'Customer' }), h('p', { text: invoice.customer?.email || '' })),
        h('div', {}, h('strong', { text: 'Order details' }), h('p', { text: invoice.createdAt ? new Date(invoice.createdAt).toLocaleDateString() : '' }), h('p', { text: `Status: ${invoice.status}` }))),
      h('section', { className: 'stack' }, h('h2', { text: 'Shipping address' }), h('p', { text: invoice.shippingAddress })),
      h('table', { className: 'invoice-table' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Item' }), h('th', { scope: 'col', text: 'Qty' }), h('th', { scope: 'col', text: 'Unit price' }), h('th', { scope: 'col', text: 'Total' }))),
        h('tbody', {}, ...rows)),
      h('div', { className: 'invoice-totals' },
        h('p', {}, h('span', { text: 'Subtotal' }), h('strong', { text: money(invoice.subtotal) })),
        h('p', {}, h('span', { text: 'Discount' }), h('strong', { text: `−${money(invoice.discountAmount)}` })),
        h('p', { className: 'invoice-grand-total' }, h('span', { text: 'Total paid' }), h('strong', { text: money(invoice.totalPaid) }))),
      h('div', { className: 'inline-actions no-print' },
        h('button', { className: 'button button-outline', type: 'button', text: 'Back to orders', on: { click: () => { document.body.classList.remove('printing-invoice'); renderOrders(container) } } }),
        h('button', { className: 'button button-accent', type: 'button', text: 'Print invoice', on: { click: () => window.print() } })))
    document.body.classList.add('printing-invoice')
    container.replaceChildren(invoiceView)
  } catch (error) {
    toast(error.message, true)
  }
}

function createOrderCard (order) {
  const history = h('div', { className: 'stack return-history-list' })
  const receipt = h('div', { className: 'return-receipt-slot' })
  const historyToggle = h('button', { className: 'button button-outline', type: 'button', text: 'Refresh return history', on: { click: async () => {
    try { renderReturnHistory(history, (await apiFetch(`/rest/orders/${order.id}/returns`)).data || []) } catch (error) { history.replaceChildren(h('p', { className: 'form-note', text: error.message })) }
  } } })
  const returnForm = createReturnForm(order, async (data) => {
    receipt.replaceChildren(renderRmaReceipt(data))
    renderReturnHistory(history, (await apiFetch(`/rest/orders/${order.id}/returns`)).data || [])
  })
  void (async () => {
    try { renderReturnHistory(history, (await apiFetch(`/rest/orders/${order.id}/returns`)).data || []) } catch (error) { history.replaceChildren(h('p', { className: 'form-note', text: error.message })) }
  })()
  const itemRows = (order.items || []).map((item) => h('div', { className: 'summary-line small' },
    h('span', { text: `${item.productName} × ${item.quantity}` }),
    h('span', { text: money(Number(item.unitPriceAtPurchase) * item.quantity) })))
  const details = h('details', { className: 'order-details' },
    h('summary', { text: 'Order details, invoice and return options' }),
    orderTimeline(order.status),
    h('section', { className: 'stack order-line-items' }, h('h3', { text: 'Items' }), ...itemRows),
    h('p', { className: 'small muted', text: `Shipping to: ${order.shippingAddress}` }),
    h('div', { className: 'summary-line summary-total' }, h('span', { text: 'Paid' }), h('strong', { text: money(order.totalPaid) })),
    h('div', { className: 'inline-actions no-print' },
      h('button', { className: 'button button-outline', type: 'button', text: 'View / Print Invoice', on: { click: () => showInvoice(document.getElementById('route-view'), order.id) } })),
    h('section', { className: 'stack return-history-section' }, h('h3', { text: 'Return history' }), historyToggle, history),
    h('section', { className: 'stack return-request-section' }, h('h3', { text: 'Request return' }),
      h('p', { className: 'small muted', text: 'Select eligible order items and choose a preferred settlement method.' }), returnForm, receipt))
  return h('article', { className: 'panel stack order-card' },
    h('div', { className: 'order-row' },
      h('div', {}, h('strong', { text: order.orderNumber }), h('p', { className: 'small muted', text: `${order.createdAt ? new Date(order.createdAt).toLocaleDateString() : ''} · ${order.shippingAddress}` })),
      h('span', { className: 'order-status', text: order.status })),
    details)
}

export async function renderOrders (container) {
  document.body.classList.remove('printing-invoice')
  try {
    const response = await apiFetch('/rest/order-history')
    const orders = response.data || []
    const cards = orders.map(createOrderCard)
    container.replaceChildren(h('section', { className: 'stack' },
      h('p', { className: 'eyebrow', text: 'Your account' }),
      h('h1', { text: 'Order history' }),
      h('p', { className: 'muted', text: 'Review your purchases, print invoices, and view return request status.' }),
      h('a', { className: 'button button-outline no-print', href: '#/account/returns', text: 'Return history' }),
      ...(cards.length ? cards : [h('p', { className: 'empty-state', text: 'No orders to show yet.' })])))
  } catch (error) {
    container.replaceChildren(h('p', { className: 'empty-state', text: error.message }))
  }
}

export async function renderReturns (container) {
  document.body.classList.remove('printing-invoice')
  try {
    const response = await apiFetch('/rest/order-history')
    const orders = response.data || []
    const historyEntries = await Promise.all(orders.map(async (order) => {
      const returns = await apiFetch(`/rest/orders/${order.id}/returns`)
      return { order, entries: returns.data || [] }
    }))
    const cards = historyEntries.map(({ order, entries }) => h('article', { className: 'panel stack' },
      h('div', { className: 'inline-actions' }, h('strong', { text: order.orderNumber }), h('span', { className: 'pill', text: order.status })),
      h('p', { className: 'small muted', text: `${entries.length} return request${entries.length === 1 ? '' : 's'}` }),
      ...entries.map((entry) => h('div', { className: 'return-history-card' },
        h('strong', { text: entry.rmaNumber || 'Return request' }),
        h('p', { text: `Status: ${entry.status || 'Submitted'}` }))),
      h('a', { className: 'button button-outline', href: '#/account/orders', text: 'View order details' })))
    container.replaceChildren(h('section', { className: 'stack' },
      h('p', { className: 'eyebrow', text: 'Your account' }),
      h('h1', { text: 'Returns' }),
      h('p', { className: 'muted', text: 'Return requests and their current status appear here.' }),
      ...(cards.length ? cards : [h('p', { className: 'empty-state', text: 'You have no orders or return requests.' })])))
  } catch (error) {
    container.replaceChildren(h('p', { className: 'empty-state', text: error.message }))
  }
}
