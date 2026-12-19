import { h } from '../ui.js'

export async function renderGiftCards (container) {
  container.replaceChildren(h('section', { className: 'stack' }, h('p', { className: 'eyebrow', text: 'A little extra' }), h('h1', { text: 'Gift cards' }), h('p', { className: 'muted', text: 'Gift cards are coming soon. This page will support secure purchases and redemption in a later phase.' }), h('div', { className: 'collection-row' }, ...[25, 50, 100].map((amount) => h('article', { className: 'panel stack' }, h('span', { className: 'eyebrow', text: 'CircuitBay credit' }), h('h2', { text: `$${amount}` }), h('button', { className: 'button button-outline', type: 'button', disabled: true, text: 'Available soon' }))))))
}
