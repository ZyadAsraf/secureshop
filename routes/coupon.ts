import { Router } from 'express'
import { z } from 'zod'
import { Basket, Coupon, CouponRedemption, sequelize } from '../models'
import { requireAuth } from '../middleware/auth'
import { sensitiveActionLimiter } from '../middleware/rateLimit'
import { validateBody } from '../middleware/validate'
import { buildBasketSummary } from './basket'

const router = Router()

const applyCouponSchema = z.object({
  code: z.string().trim().min(4).max(32).regex(/^[A-Za-z0-9-]+$/, 'Alphanumeric and hyphens only').transform((v) => v.toUpperCase())
}).strict()

/**
 * E11: POST /rest/basket/coupon & DELETE /rest/basket/coupon
 * Validates coupon in SQLite (replacing Z85 forgery CWE-330) and enforces single-use redemption.
 */
router.post(
  '/rest/basket/coupon',
  requireAuth,
  sensitiveActionLimiter,
  validateBody(applyCouponSchema),
  async (req, res, next) => {
    try {
      const { code } = req.body as z.infer<typeof applyCouponSchema>

      await sequelize.transaction(async (t) => {
        const coupon = await Coupon.findOne({ where: { code }, transaction: t })
        if (!coupon || !coupon.isActive || coupon.expiresAt.getTime() <= Date.now()) {
          throw new CouponHttpError(400, 'INVALID_COUPON', 'Invalid or expired coupon code')
        }
        if (coupon.usedCount >= coupon.maxUses) {
          throw new CouponHttpError(409, 'COUPON_EXHAUSTED', 'Coupon usage limit has been reached')
        }

        const alreadyRedeemed = await CouponRedemption.findOne({
          where: { couponId: coupon.id, userId: req.user!.id },
          transaction: t
        })
        if (alreadyRedeemed) {
          throw new CouponHttpError(409, 'COUPON_ALREADY_REDEEMED', 'You have already redeemed this coupon')
        }

        const [basket] = await Basket.findOrCreate({
          where: { userId: req.user!.id },
          defaults: { userId: req.user!.id },
          transaction: t
        })
        await basket.update({ couponId: coupon.id }, { transaction: t })
      })

      const summary = await buildBasketSummary(req.user!.id)
      res.json({ message: `Coupon ${code} applied.`, data: summary })
    } catch (err) {
      if (err instanceof CouponHttpError) {
        res.status(err.status).json({ error: err.message, code: err.code })
        return
      }
      next(err)
    }
  }
)

router.get('/rest/basket/coupon', requireAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    const summary = await buildBasketSummary(req.user!.id)
    res.json({ data: summary.appliedCoupon })
  } catch (err) {
    next(err)
  }
})

router.delete('/rest/basket/coupon', requireAuth, sensitiveActionLimiter, async (req, res, next) => {
  try {
    const basket = await Basket.findOne({ where: { userId: req.user!.id } })
    if (basket) {
      await basket.update({ couponId: null })
    }
    const summary = await buildBasketSummary(req.user!.id)
    res.json({ message: 'Coupon removed.', data: summary })
  } catch (err) {
    next(err)
  }
})

class CouponHttpError extends Error {
  status: number
  code: string

  constructor (status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export default router
