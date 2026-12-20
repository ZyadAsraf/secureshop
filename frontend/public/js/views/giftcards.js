import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'

function formatDate (value) {
  return value ? new Date(value).toLocaleDateString() : '—'
}

function giftCardRow (card) {
  const code = h('code', { text: card.code })
  const copyButton = h('button', { className: 'button button-outline', type: 'button', text: 'Copy code', ariaLabel: `Copy gift card code ${card.code}` })
  copyButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(card.code)
      toast('Gift card code copied.')
    } catch {
      toast('Could not copy this code. Select and copy it manually.', true)
    }
  })
  return h('tr', {},
    h('td', {}, code, h('div', { className: 'gift-card-copy' }, copyButton)),
    h('td', { text: `$${Number(card.amount).toFixed(2)}` }),
    h('td', { text: card.status }),
    h('td', { text: formatDate(card.purchasedAt) }),
    h('td', { text: formatDate(card.expiresAt) }))
}

export async function renderGiftCards (container) {
  const section = h('section', { className: 'stack' },
    h('p', { className: 'eyebrow', text: 'A little extra' }),
    h('h1', { text: 'Gift cards' }),
    h('p', { className: 'muted', text: 'Purchase CircuitBay credit with your store-credit wallet. Gift card purchases are not eligible for coupons or discounts.' }),
    h('div', { className: 'collection-row gift-card-denominations' }, ...[25, 50, 100].map((amount) => {
      const button = h('button', { className: 'button button-accent', type: 'button', text: `Buy $${amount}` })
      button.addEventListener('click', async () => {
        button.disabled = true
        try {
          await apiFetch('/rest/gift-cards/purchase', { method: 'POST', json: { denomination: amount } })
          toast(`$${amount} gift card purchased.`)
          await renderGiftCards(container)
        } catch (error) {
          toast(error.message, true)
        } finally {
          button.disabled = false
        }
      })
      return h('article', { className: 'panel stack gift-card-denomination' },
        h('span', { className: 'eyebrow', text: 'CircuitBay credit' }),
        h('h2', { text: `$${amount}` }), button)
    })),
    h('section', { className: 'panel stack' },
      h('h2', { text: 'Redeem a gift card' }),
      h('form', { className: 'gift-card-redeem-form' },
        h('label', {}, 'Gift card code', h('input', { name: 'code', type: 'text', required: true, maxLength: 32, autoComplete: 'off', placeholder: 'GC-XXXX-XXXX-XXXX' })),
        h('button', { className: 'button button-ink', type: 'submit', text: 'Redeem' }))),
    h('section', { className: 'stack' },
      h('h2', { text: 'My Gift Cards' }),
      h('div', { className: 'gift-card-table-wrap' }, h('table', { className: 'gift-card-table' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Code' }), h('th', { scope: 'col', text: 'Value' }), h('th', { scope: 'col', text: 'Status' }), h('th', { scope: 'col', text: 'Purchased' }), h('th', { scope: 'col', text: 'Expires' }))),
        h('tbody', { id: 'gift-card-list' })))))

  container.replaceChildren(section)
  const redeemForm = section.querySelector('.gift-card-redeem-form')
  redeemForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    const formData = new FormData(redeemForm)
    const submitButton = redeemForm.querySelector('button[type="submit"]')
    submitButton.disabled = true
    try {
      const result = await apiFetch('/rest/gift-cards/redeem', { method: 'POST', json: { code: formData.get('code') } })
      toast(result.message || 'Gift card redeemed.')
      await renderGiftCards(container)
    } catch (error) {
      toast(error.message, true)
    } finally {
      submitButton.disabled = false
    }
  })

  const tbody = section.querySelector('#gift-card-list')
  try {
    const response = await apiFetch('/rest/gift-cards')
    const cards = response.data || []
    if (!cards.length) {
      tbody.append(h('tr', {}, h('td', { colSpan: 5, className: 'muted', text: 'You do not have any gift cards yet.' })))
      return
    }
    tbody.replaceChildren(...cards.map(giftCardRow))
  } catch (error) {
    tbody.append(h('tr', {}, h('td', { colSpan: 5, className: 'muted', text: error.message })))
    toast(error.message, true)
  }
}
