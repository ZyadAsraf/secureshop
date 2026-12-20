import { Router } from 'express'
import { z } from 'zod'
import { Basket, EmailConfirmationToken, User, Wallet, sequelize } from '../models'
import { generateRandomToken, hashPassword, sanitizePlainText, sha256, shouldExposeDevTokens } from '../lib/security'
import { validateBody, validateQuery } from '../middleware/validate'
import { sensitiveActionLimiter } from '../middleware/rateLimit'

const router = Router()

const registerSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(180).transform((v) => v.toLowerCase()),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[0-9]/, 'Password must include a number')
    .regex(/[^A-Za-z0-9]/, 'Password must include a special character'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80)
}).strict()

const verifyBodySchema = z.object({
  token: z.string().trim().min(32).max(128)
}).strict()

const verifyQuerySchema = z.object({
  token: z.string().trim().min(32).max(128)
}).strict()

/**
 * E01: POST /rest/user/register
 * Prevents Mass Assignment (CWE-915) via Zod .strict() and hardcoded customer role.
 */
router.post('/rest/user/register', sensitiveActionLimiter, validateBody(registerSchema), async (req, res, next) => {
  try {
    const { email, password, name } = req.body as z.infer<typeof registerSchema>
    const cleanName = sanitizePlainText(name)
    if (cleanName.length < 2) {
      res.status(400).json({ error: 'Name must contain at least 2 valid characters', code: 'VALIDATION_ERROR' })
      return
    }

    const existing = await User.findOne({ where: { email } })
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists', code: 'EMAIL_EXISTS' })
      return
    }

    const passwordHash = await hashPassword(password)
    const rawToken = generateRandomToken(32)
    const tokenHash = sha256(rawToken)
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)

    const user = await sequelize.transaction(async (t) => {
      const created = await User.create(
        {
          email,
          passwordHash,
          name: cleanName,
          role: 'customer',
          isVerified: false,
          isActive: true
        },
        { transaction: t }
      )
      await Wallet.create({ userId: created.id, balance: 100.0 }, { transaction: t })
      await Basket.create({ userId: created.id }, { transaction: t })
      await EmailConfirmationToken.create(
        { userId: created.id, tokenHash, expiresAt, usedAt: null },
        { transaction: t }
      )
      return created
    })

    if (process.env.DEV_MAIL_MODE === 'console' && process.env.NODE_ENV !== 'test') {
      console.log(`[DEV MAIL] Verify ${user.email}: /rest/user/verify-email?token=${rawToken}`)
    }

    const payload: Record<string, unknown> = {
      message: 'Account created. Please confirm your email before logging in.',
      userId: user.id
    }
    if (shouldExposeDevTokens()) {
      payload.devVerificationToken = rawToken
    }
    res.status(201).json(payload)
  } catch (err) {
    next(err)
  }
})

async function handleVerifyToken (rawToken: string): Promise<{ status: number, body: Record<string, string> }> {
  const tokenHash = sha256(rawToken)
  const record = await EmailConfirmationToken.findOne({ where: { tokenHash } })
  if (!record || record.usedAt !== null || record.expiresAt.getTime() < Date.now()) {
    return { status: 400, body: { error: 'Invalid or expired verification token', code: 'INVALID_TOKEN' } }
  }

  await sequelize.transaction(async (t) => {
    await User.update({ isVerified: true }, { where: { id: record.userId }, transaction: t })
    await record.update({ usedAt: new Date() }, { transaction: t })
  })
  return { status: 200, body: { message: 'Email verified successfully. You may now log in.' } }
}

/**
 * E02: GET /rest/user/verify-email & POST /rest/user/verify-email
 */
router.get('/rest/user/verify-email', sensitiveActionLimiter, validateQuery(verifyQuerySchema), async (req, res, next) => {
  try {
    const { token } = req.query as unknown as z.infer<typeof verifyQuerySchema>
    const result = await handleVerifyToken(token)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

router.post('/rest/user/verify-email', sensitiveActionLimiter, validateBody(verifyBodySchema), async (req, res, next) => {
  try {
    const { token } = req.body as z.infer<typeof verifyBodySchema>
    const result = await handleVerifyToken(token)
    res.status(result.status).json(result.body)
  } catch (err) {
    next(err)
  }
})

export default router
