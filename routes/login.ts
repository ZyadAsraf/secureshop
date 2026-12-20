import { Router } from 'express'
import { z } from 'zod'
import { Op } from 'sequelize'
import { RevokedToken, User } from '../models'
import { signJwt, verifyPassword } from '../lib/security'
import { validateBody } from '../middleware/validate'
import { authLimiter } from '../middleware/rateLimit'

const router = Router()

const DUMMY_PASSWORD_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8dP4fS1d6V3M0I9A1h0J9E3rB2gC8K'

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(180).transform((v) => v.toLowerCase()),
  password: z.string().min(1, 'Password is required').max(128)
}).strict()

const MAX_FAILED_ATTEMPTS = 5
const LOCKOUT_MS = 15 * 60 * 1000

/**
 * E03: POST /rest/user/login
 * Uses parameterized Sequelize lookup (blocks SQLi CWE-89), bcrypt verification,
 * account lockout (CWE-307), email verification gate (CWE-287), and HttpOnly cookie JWT.
 */
router.post('/rest/user/login', authLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = req.body as z.infer<typeof loginSchema>
    const user = await User.findOne({ where: { email } })

    if (!user) {
      await verifyPassword(password, DUMMY_PASSWORD_HASH)
      res.status(401).json({ error: 'Invalid email or password', code: 'INVALID_CREDENTIALS' })
      return
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      res.status(429).json({ error: 'Account temporarily locked due to failed logins', code: 'ACCOUNT_LOCKED' })
      return
    }

    const valid = await verifyPassword(password, user.passwordHash)
    if (!valid) {
      const nextFailures = user.failedLoginAttempts + 1
      const lockedUntil = nextFailures >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCKOUT_MS) : null
      await user.update({
        failedLoginAttempts: nextFailures >= MAX_FAILED_ATTEMPTS ? 0 : nextFailures,
        lockedUntil
      })
      res.status(401).json({ error: 'Invalid email or password', code: 'INVALID_CREDENTIALS' })
      return
    }

    if (!user.isActive) {
      res.status(403).json({ error: 'Account has been deactivated', code: 'ACCOUNT_INACTIVE' })
      return
    }

    if (!user.isVerified) {
      res.status(403).json({ error: 'Please verify your email address before logging in', code: 'EMAIL_NOT_VERIFIED' })
      return
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil !== null) {
      await user.update({ failedLoginAttempts: 0, lockedUntil: null })
    }

    await RevokedToken.destroy({ where: { expiresAt: { [Op.lt]: new Date() } } }).catch(() => undefined)
    const { token } = signJwt({ id: user.id, email: user.email, role: user.role, tokenVersion: user.tokenVersion })

    res.cookie('jwt', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 30 * 60 * 1000,
      path: '/'
    })

    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      }
    })
  } catch (err) {
    next(err)
  }
})

export default router
