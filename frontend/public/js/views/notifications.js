import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'

function notificationCard (item, onRead) {
  const card = h('article', { className: `panel notification-card${item.isRead ? ' is-read' : ''}` },
    h('div', { className: 'notification-heading' }, h('strong', { text: item.title }), h('span', { className: 'pill', text: item.type })),
    h('p', { text: item.message }),
    h('time', { className: 'small muted', dateTime: item.createdAt, text: new Date(item.createdAt).toLocaleString() }))
  if (!item.isRead) card.append(h('button', { className: 'button button-outline', type: 'button', text: 'Mark as read', on: { click: () => onRead(item.id) } }))
  return card
}

export async function refreshNotificationBadge (badge, button) {
  if (!badge || !button) return
  try {
    const response = await apiFetch('/rest/notifications')
    const count = Number(response.unreadCount || 0)
    badge.textContent = String(count)
    badge.classList.toggle('hidden', count === 0)
    button.setAttribute('aria-label', `Notifications, ${count} unread`)
  } catch {
    badge.textContent = '0'
    badge.classList.add('hidden')
    button.setAttribute('aria-label', 'Notifications')
  }
}

export async function renderNotificationCenter (container, options = {}) {
  try {
    const response = await apiFetch('/rest/notifications')
    const items = response.data || []
    const section = h('section', { className: 'stack' },
      h('p', { className: 'eyebrow', text: 'Account' }),
      h('h1', { text: 'Notifications' }),
      h('div', { className: 'notification-actions' }, h('p', { className: 'muted', text: `${response.unreadCount || 0} unread` })))
    if (items.some((item) => !item.isRead)) {
      section.querySelector('.notification-actions').append(h('button', { className: 'button button-outline', type: 'button', text: 'Mark all read', on: { click: async () => {
        try { await apiFetch('/rest/notifications/read-all', { method: 'POST' }); await renderNotificationCenter(container, options); await options.onChange?.() } catch (error) { toast(error.message, true) }
      } } }))
    }
    if (!items.length) section.append(h('p', { className: 'empty-state', text: 'You are all caught up. New order and support updates will appear here.' }))
    else {
      const list = h('div', { className: 'stack notification-list' })
      const markRead = async (id) => {
        try { await apiFetch(`/rest/notifications/${id}/read`, { method: 'PATCH' }); await renderNotificationCenter(container, options); await options.onChange?.() } catch (error) { toast(error.message, true) }
      }
      list.append(...items.map((item) => notificationCard(item, markRead)))
      section.append(list)
    }
    container.replaceChildren(section)
  } catch (error) {
    container.replaceChildren(h('p', { className: 'empty-state', text: error.message }))
  }
}

export async function renderNotificationDrawer (drawer, options = {}) {
  try {
    const response = await apiFetch('/rest/notifications')
    const items = (response.data || []).slice(0, 8)
    const content = h('div', { className: 'notification-drawer-content' },
      h('div', { className: 'notification-drawer-heading' }, h('h2', { text: 'Notifications' }), h('button', { className: 'button button-outline', type: 'button', text: 'Close', on: { click: options.onClose } })))
    if (items.some((item) => !item.isRead)) content.append(h('button', { className: 'button button-outline', type: 'button', text: 'Mark all read', on: { click: async () => {
      try { await apiFetch('/rest/notifications/read-all', { method: 'POST' }); await renderNotificationDrawer(drawer, options); await options.onChange?.() } catch (error) { toast(error.message, true) }
    } } }))
    if (!items.length) content.append(h('p', { className: 'muted', text: 'No notifications yet.' }))
    else {
      const list = h('div', { className: 'stack notification-list' })
      for (const item of items) {
        const card = notificationCard(item, async (id) => {
          try { await apiFetch(`/rest/notifications/${id}/read`, { method: 'PATCH' }); await renderNotificationDrawer(drawer, options); await options.onChange?.() } catch (error) { toast(error.message, true) }
        })
        list.append(card)
      }
      content.append(list)
    }
    content.append(h('a', { className: 'button button-accent', href: '#/account/notifications', text: 'View all notifications', on: { click: options.onClose } }))
    drawer.replaceChildren(content)
  } catch (error) {
    drawer.replaceChildren(h('p', { className: 'empty-state', text: error.message }))
  }
}
