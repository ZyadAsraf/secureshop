(() => {
  let theme = null
  try {
    const storedTheme = localStorage.getItem('cb-theme')
    if (storedTheme === 'light' || storedTheme === 'dark') theme = storedTheme
  } catch {
    theme = null
  }

  if (!theme) {
    theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }

  document.documentElement.setAttribute('data-theme', theme)
})()
