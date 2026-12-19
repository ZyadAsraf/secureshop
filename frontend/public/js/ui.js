export function h (tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue
    if (key === 'className') node.className = String(value)
    else if (key === 'text') node.textContent = String(value)
    else if (key === 'on' && typeof value === 'object') {
      for (const [event, listener] of Object.entries(value)) node.addEventListener(event, listener)
    } else if (key in node && !key.startsWith('aria-') && !key.startsWith('data-')) {
      try { node[key] = value } catch { node.setAttribute(key, String(value)) }
    } else {
      const attribute = key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
      node.setAttribute(attribute, value === true ? '' : String(value))
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue
    node.appendChild(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  return node
}

export function toast (message, isError = false) {
  const stack = document.getElementById('toast-stack')
  const item = h('div', { className: `toast${isError ? ' toast-error' : ''}`, role: 'status', text: message })
  stack.appendChild(item)
  window.setTimeout(() => item.remove(), 4200)
}

export function showSkeletons (container, count = 8) {
  container.replaceChildren(...Array.from({ length: count }, () => h('div', { className: 'skeleton', ariaHidden: 'true' })))
}

export function createModal () {
  const root = document.getElementById('modal-root')
  let backdrop = null
  let previousFocus = null

  function close () {
    if (!backdrop) return
    document.removeEventListener('keydown', onKeydown)
    backdrop.remove()
    backdrop = null
    previousFocus?.focus()
  }

  function onKeydown (event) {
    if (event.key === 'Escape') { close(); return }
    if (event.key !== 'Tab' || !backdrop) return
    const focusable = [...backdrop.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    if (!focusable.length) { event.preventDefault(); return }
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }

  function open (title, content) {
    close()
    previousFocus = document.activeElement
    const closeButton = h('button', { className: 'button button-outline modal-close', type: 'button', text: 'Close', on: { click: close } })
    const panel = h('section', { className: 'modal-panel', role: 'dialog', ariaModal: 'true', ariaLabel: title, tabIndex: -1 }, closeButton, h('h2', { text: title }), content)
    backdrop = h('div', { className: 'modal-backdrop', on: { click: (event) => { if (event.target === backdrop) close() } } }, panel)
    root.replaceChildren(backdrop)
    document.addEventListener('keydown', onKeydown)
    closeButton.focus()
  }

  return { open, close }
}
