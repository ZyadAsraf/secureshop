import { Router } from 'express'
import { z } from 'zod'
import { PasswordResetToken, User, sequelize } from '../models'
import { generateRandomToken, hashPassword, sha256, shouldExposeDevTokens } from '../lib/security'
import { validateBody } from '../middleware/validate'
import { sensitiveActionLimiter } from '../middleware/rateLimit'

const router = Router()

const requestResetSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(180).transform((v) => v.toLowerCase())
}).strict()

const confirmResetSchema = z.object({
  token: z.string().trim().min(32).max(128),
  newPassword: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[0-9]/, 'Password must include a number')
    .regex(/[^A-Za-z0-9]/, 'Password must include a special character')
}).strict()

/**
 * E05: POST /rest/user/reset-password
 * Anti-enumeration response; replaces guessable security questions with 15-min token.
 */
router.post('/rest/user/reset-password', sensitiveActionLimiter, validateBody(requestResetSchema), async (req, res, next) => {
  try {
    const { email } = req.body as z.infer<typeof requestResetSchema>
    const user = await User.findOne({ where: { email } })

    let devResetToken: string | undefined
    if (user && user.isActive) {
      const rawToken = generateRandomToken(32)
      await PasswordResetToken.create({
        userId: user.id,
        tokenHash: sha256(rawToken),
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        usedAt: null
      })
      if (process.env.DEV_MAIL_MODE === 'console' && process.env.NODE_ENV !== 'test') {
        console.log(`[DEV MAIL] Password reset for ${user.email}: token=${rawToken}`)
      }
      if (shouldExposeDevTokens()) {
        devResetToken = rawToken
      }
    }

    const body: Record<string, unknown> = {
      message: 'If that email is registered, a password reset link has been sent.'
    }
    if (devResetToken) {
      body.devResetToken = devResetToken
    }
    res.json(body)
  } catch (err) {
    next(err)
  }
})

router.post('/rest/user/reset-password/confirm', sensitiveActionLimiter, validateBody(confirmResetSchema), async (req, res, next) => {
  try {
    const { token, newPassword } = req.body as z.infer<typeof confirmResetSchema>
    const record = await PasswordResetToken.findOne({ where: { tokenHash: sha256(token) } })
    if (!record || record.usedAt !== null || record.expiresAt.getTime() < Date.now()) {
      res.status(400).json({ error: 'Invalid or expired reset token', code: 'INVALID_RESET_TOKEN' })
      return
    }

    const passwordHash = await hashPassword(newPassword)
    await sequelize.transaction(async (t) => {
      const user = await User.findByPk(record.userId, { transaction: t })
      if (user) {
        await user.update(
          {
            passwordHash,
            failedLoginAttempts: 0,
            lockedUntil: null,
            tokenVersion: (user.tokenVersion ?? 0) + 1
          },
          { transaction: t }
        )
      }
      await record.update({ usedAt: new Date() }, { transaction: t })
    })
    res.json({ message: 'Password updated successfully.' })
  } catch (err) {
    next(err)
  }
})

export default router
