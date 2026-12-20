import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'

const faq = [
  ['How do I protect my order?', 'Orders use your account session and store-credit wallet. Keep your sign-in details private.'],
  ['How do I get help with an order?', 'Open a support ticket and optionally link it to one of your orders.'],
  ['Can I reply after sending a ticket?', 'Yes. Open the ticket below to see the thread and send a reply.']
]

function statusPill (status) {
  const className = status === 'resolved' || status === 'closed' ? 'pill pill-good' : status === 'pending' ? 'pill pill-warning' : 'pill'
  return h('span', { className, text: status })
}

export async function renderSupport (container, options = {}) {
  try {
    const [ticketsResponse, ordersResponse] = await Promise.all([
      apiFetch('/rest/support/tickets'),
      apiFetch('/rest/order-history')
    ])
    const tickets = ticketsResponse.data || []
    const orders = ordersResponse.data || []
    const section = h('section', { className: 'stack support-view' },
      h('p', { className: 'eyebrow', text: 'We can help' }),
      h('h1', { text: 'Support center' }),
      h('p', { className: 'muted', text: 'Browse quick answers or start a private conversation with our support team.' }),
      h('section', { className: 'stack' }, h('h2', { text: 'Frequently asked questions' }), ...faq.map(([question, answer]) => h('details', { className: 'panel' }, h('summary', { text: question }), h('p', { text: answer })))),
      h('div', { className: 'support-columns' }))
    const columns = section.querySelector('.support-columns')
    const ticketForm = h('form', { className: 'panel stack support-form' },
      h('p', { className: 'eyebrow', text: 'New conversation' }),
      h('h2', { text: 'Create a support ticket' }),
      h('label', {}, 'Subject', h('input', { name: 'subject', type: 'text', minlength: '3', maxlength: '160', required: true })),
      h('label', {}, 'Category', h('select', { name: 'category' },
        h('option', { value: 'order', text: 'Order' }), h('option', { value: 'account', text: 'Account' }),
        h('option', { value: 'product', text: 'Product' }), h('option', { value: 'payment', text: 'Payment' }), h('option', { value: 'other', text: 'Other' }))),
      h('label', {}, 'Related order (optional)', h('select', { name: 'orderId' },
        h('option', { value: '', text: 'No linked order' }),
        ...orders.map((order) => h('option', { value: String(order.id), text: `${order.orderNumber} · $${Number(order.totalPaid).toFixed(2)}` })))),
      h('label', {}, 'How can we help?', h('textarea', { name: 'body', minlength: '1', maxlength: '4000', rows: '5', required: true })),
      h('button', { className: 'button button-accent', type: 'submit', text: 'Send ticket' }))
    ticketForm.addEventListener('submit', async (event) => {
      event.preventDefault()
      const data = new FormData(ticketForm)
      const orderIdValue = String(data.get('orderId') || '')
      try {
        const result = await apiFetch('/rest/support/tickets', { method: 'POST', json: {
          subject: String(data.get('subject')),
          category: String(data.get('category')),
          orderId: orderIdValue ? Number(orderIdValue) : null,
          body: String(data.get('body'))
        } })
        toast(`Ticket ${result.data.ticketNumber} created.`)
        await renderSupport(container, options)
      } catch (error) { toast(error.message, true) }
    })
    const ticketSection = h('section', { className: 'panel stack' }, h('p', { className: 'eyebrow', text: 'Your conversations' }), h('h2', { text: 'Support tickets' }))
    if (!tickets.length) ticketSection.append(h('p', { className: 'muted', text: 'Your ticket history will appear here.' }))
    for (const ticket of tickets) {
      ticketSection.append(h('button', { className: 'ticket-row', type: 'button', on: { click: () => renderTicketThread(container, ticket, options) } },
        h('span', { className: 'ticket-main' }, h('strong', { text: `${ticket.ticketNumber} · ${ticket.subject}` }), h('small', { className: 'muted', text: `${ticket.category} · ${new Date(ticket.updatedAt).toLocaleDateString()}` })),
        statusPill(ticket.status)))
    }
    columns.append(ticketForm, ticketSection)
    container.replaceChildren(section)
  } catch (error) {
    container.replaceChildren(h('section', { className: 'stack' }, h('p', { className: 'eyebrow', text: 'We can help' }), h('h1', { text: 'Support center' }), h('p', { className: 'empty-state', text: error.message }), h('a', { className: 'button button-accent', href: '#/login', text: 'Sign in to manage support tickets' })))
  }
}

async function renderTicketThread (container, summary, options) {
  try {
    const response = await apiFetch(`/rest/support/tickets/${summary.id}`)
    const ticket = response.data
    const thread = h('section', { className: 'stack' },
      h('button', { className: 'button button-outline', type: 'button', text: '← All support tickets', on: { click: () => renderSupport(container, options) } }),
      h('p', { className: 'eyebrow', text: ticket.ticketNumber }),
      h('h1', { text: ticket.subject }),
      h('div', { className: 'inline-actions' }, statusPill(ticket.status), h('span', { className: 'pill', text: ticket.category })))
    if (ticket.orderId) thread.append(h('p', { className: 'muted small', text: `Related order #${ticket.orderId}` }))
    const messages = h('div', { className: 'stack ticket-messages' })
    for (const message of ticket.messages || []) {
      messages.append(h('article', { className: `panel ticket-message${message.senderRole === 'admin' ? ' staff-message' : ''}` },
        h('div', { className: 'notification-heading' }, h('strong', { text: message.senderName }), h('time', { className: 'small muted', dateTime: message.createdAt, text: new Date(message.createdAt).toLocaleString() })),
        h('p', { text: message.body })))
    }
    const reply = h('form', { className: 'panel stack' }, h('h2', { text: 'Reply' }), h('label', {}, 'Message', h('textarea', { name: 'body', minlength: '1', maxlength: '4000', rows: '4', required: true })), h('button', { className: 'button button-accent', type: 'submit', text: 'Send reply' }))
    reply.addEventListener('submit', async (event) => {
      event.preventDefault()
      const body = new FormData(reply).get('body')
      try { await apiFetch(`/rest/support/tickets/${ticket.id}/messages`, { method: 'POST', json: { body: String(body) } }); toast('Reply sent.'); await renderTicketThread(container, summary, options) } catch (error) { toast(error.message, true) }
    })
    thread.append(messages, reply)
    container.replaceChildren(thread)
  } catch (error) {
    toast(error.message, true)
    await renderSupport(container, options)
  }
}
