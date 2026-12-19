import { Router } from 'express'
import { z } from 'zod'
import { Coupon, NewsletterSubscription, sequelize } from '../models'
import { generateCouponCode } from '../lib/security'
import { validateBody } from '../middleware/validate'
import { sensitiveActionLimiter } from '../middleware/rateLimit'

const router = Router()

const subscribeSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(180).transform((v) => v.toLowerCase())
}).strict()

/**
 * E10: POST /rest/newsletter/subscribe
 * Prevents duplicate coupon farming via unique normalized email and issues
 * a single-use CSPRNG 15% coupon code (CWE-330 / CWE-840).
 */
router.post('/rest/newsletter/subscribe', sensitiveActionLimiter, validateBody(subscribeSchema), async (req, res, next) => {
  try {
    const { email } = req.body as z.infer<typeof subscribeSchema>
    const existing = await NewsletterSubscription.findOne({ where: { email } })
    if (existing) {
      res.status(409).json({
        error: 'This email is already subscribed and has received its welcome coupon.',
        code: 'ALREADY_SUBSCRIBED'
      })
      return
    }

    const code = generateCouponCode()
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)

    await sequelize.transaction(async (t) => {
      const coupon = await Coupon.create(
        {
          code,
          discountPercent: 15,
          maxUses: 1,
          usedCount: 0,
          expiresAt,
          isActive: true
        },
        { transaction: t }
      )
      await NewsletterSubscription.create(
        { email, couponId: coupon.id, subscribedAt: new Date() },
        { transaction: t }
      )
    })

    if (process.env.DEV_MAIL_MODE === 'console' && process.env.NODE_ENV !== 'test') {
      console.log(`[DEV MAIL] Newsletter welcome coupon for ${email}: ${code} (15% off, single-use)`)
    }

    const payload: Record<string, unknown> = {
      message: 'Subscribed to newsletter! Your single-use 15% welcome coupon has been issued.'
    }
    if (process.env.DEV_MAIL_MODE === 'console' && process.env.NODE_ENV !== 'production') {
      payload.couponCode = code
      payload.discountPercent = 15
    }
    res.status(201).json(payload)
  } catch (err) {
    next(err)
  }
})

export default router
