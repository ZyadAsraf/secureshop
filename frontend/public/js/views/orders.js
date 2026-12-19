import { apiFetch } from '../api.js'
import { h } from '../ui.js'

export async function renderOrders (container) {
  try {
    const response = await apiFetch('/rest/order-history')
    const orders = response.data || []
    const cards = orders.map((order) => {
      const itemRows = (order.items || []).map((item) => h(
        'div',
        { className: 'summary-line small' },
        h('span', { text: `${item.productName} × ${item.quantity}` }),
        h('span', { text: `$${(Number(item.unitPriceAtPurchase) * item.quantity).toFixed(2)}` })
      ))

      return h(
        'article',
        { className: 'panel stack' },
        h(
          'div',
          { className: 'order-row' },
          h('div', {},
            h('strong', { text: order.orderNumber }),
            h('p', { className: 'small muted', text: `${order.createdAt ? new Date(order.createdAt).toLocaleDateString() : ''} · ${order.shippingAddress}` })
          ),
          h('span', { className: 'order-status', text: order.status })
        ),
        ...itemRows,
        h(
          'div',
          { className: 'summary-line summary-total' },
          h('span', { text: 'Paid' }),
          h('strong', { text: `$${Number(order.totalPaid).toFixed(2)}` })
        )
      )
    })
    container.replaceChildren(h('section', { className: 'stack' }, h('p', { className: 'eyebrow', text: 'Your account' }), h('h1', { text: 'Order history' }), ...(cards.length ? cards : [h('p', { className: 'empty-state', text: 'No orders to show yet.' })])))
  } catch (error) { container.replaceChildren(h('p', { className: 'empty-state', text: error.message })) }
}
