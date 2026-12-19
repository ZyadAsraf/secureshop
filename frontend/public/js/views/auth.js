import { apiFetch } from '../api.js'
import { h, toast } from '../ui.js'
import { navigate } from '../router.js'

export function renderAuth (container, options = {}) {
  const login = h('form', { className: 'panel stack auth-panel' }, h('p', { className: 'eyebrow', text: 'Welcome back' }), h('h2', { text: 'Sign in' }),
    h('label', {}, 'Email', h('input', { name: 'email', type: 'email', maxlength: '180', autocomplete: 'email', required: true })),
    h('label', {}, 'Password', h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
    h('button', { className: 'button button-ink', type: 'submit', text: 'Sign in' }))
  login.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(login)
    try { await apiFetch('/rest/user/login', { method: 'POST', json: { email: String(data.get('email')), password: String(data.get('password')) } }); await options.refreshSession(); toast('Signed in.'); navigate('account') } catch (error) { toast(error.message, true) }
  })
  const register = h('form', { className: 'panel stack auth-panel' }, h('p', { className: 'eyebrow', text: 'Join CircuitBay' }), h('h2', { text: 'Create an account' }),
    h('label', {}, 'Full name', h('input', { name: 'name', type: 'text', minlength: '2', maxlength: '80', autocomplete: 'name', required: true })),
    h('label', {}, 'Email', h('input', { name: 'email', type: 'email', maxlength: '180', autocomplete: 'email', required: true })),
    h('label', {}, 'Password', h('input', { name: 'password', type: 'password', minlength: '10', maxlength: '128', autocomplete: 'new-password', required: true })),
    h('p', { className: 'small muted', text: 'Use at least 10 characters with uppercase, lowercase, a number, and a symbol.' }),
    h('button', { className: 'button button-accent', type: 'submit', text: 'Create account' }), h('p', { className: 'small muted', text: 'Email verification may be required before signing in.' }))
  register.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(register)
    try {
      const result = await apiFetch('/rest/user/register', { method: 'POST', json: { name: String(data.get('name')), email: String(data.get('email')), password: String(data.get('password')) } })
      registrationNote.textContent = result.devVerificationToken ? `${result.message} Development verification token: ${result.devVerificationToken}` : result.message
      toast(result.message)
      register.reset()
    } catch (error) { toast(error.message, true) }
  })
  const registrationNote = h('p', { className: 'form-note', ariaLive: 'polite' })
  register.appendChild(registrationNote)
  const verify = h('form', { className: 'panel stack' }, h('h2', { text: 'Verify email' }), h('p', { className: 'muted small', text: 'Enter the one-time token from your verification email or development server response.' }), h('label', {}, 'Verification token', h('input', { name: 'token', type: 'text', minlength: '32', maxlength: '128', required: true })), h('button', { className: 'button button-outline', type: 'submit', text: 'Verify email' }))
  verify.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(verify)
    try { const result = await apiFetch('/rest/user/verify-email', { method: 'POST', json: { token: String(data.get('token')) } }); toast(result.message); verify.reset() } catch (error) { toast(error.message, true) }
  })
  const content = h('section', {}, h('p', { className: 'eyebrow', text: 'Your CircuitBay account' }), h('h1', { text: 'Sign in or get started.' }), h('div', { className: 'auth-layout' }, login, h('div', { className: 'stack' }, register, verify)))
  container.replaceChildren(content)
}
