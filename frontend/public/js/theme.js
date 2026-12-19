const THEME_KEY = 'cb-theme'

function systemTheme () {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme (theme) {
  const value = theme === 'light' || theme === 'dark' ? theme : systemTheme()
  document.documentElement.dataset.theme = value
  const button = document.getElementById('theme-toggle')
  if (button) {
    button.textContent = value === 'dark' ? 'Light mode' : 'Dark mode'
    button.setAttribute('aria-label', `Switch to ${value === 'dark' ? 'light' : 'dark'} theme`)
  }
  return value
}

export function initTheme () {
  let saved = null
  try {
    const value = localStorage.getItem(THEME_KEY)
    if (value === 'light' || value === 'dark') saved = value
  } catch {
    saved = null
  }
  applyTheme(saved || systemTheme())
  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    applyTheme(next)
    try { localStorage.setItem(THEME_KEY, next) } catch { /* Storage may be disabled by the browser. */ }
  })
}

initTheme()
