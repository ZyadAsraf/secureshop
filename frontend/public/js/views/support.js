import { h } from '../ui.js'

export async function renderSupport (container) {
  const faq = [
    ['How do I protect my order?', 'Orders use your account session and store-credit wallet. Keep your sign-in details private.'],
    ['How do I get help?', 'Support tickets will be available in a later phase. For now, contact your course team for project testing help.'],
    ['Can I change my order?', 'Order management is not available in this foundation release.']
  ]
  container.replaceChildren(h('section', { className: 'stack' }, h('p', { className: 'eyebrow', text: 'We can help' }), h('h1', { text: 'Support center' }), h('p', { className: 'muted', text: 'Quick answers while the ticketing service is being prepared.' }), h('div', { className: 'stack' }, ...faq.map(([question, answer]) => h('details', { className: 'panel' }, h('summary', { text: question }), h('p', { text: answer }))))))
}
