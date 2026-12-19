import { Router } from 'express'
import { z } from 'zod'
import { Basket, Coupon, CouponRedemption } from '../models'
import { requireAuth } from '../middleware/auth'
import { sensitiveActionLimiter } from '../middleware/rateLimit'
import { validateBody } from '../middleware/validate'
import { buildBasketSummary } from './basket'

const router = Router()

const applyCouponSchema = z.object({
  code: z.string().trim().min(4).max(32).transform((v) => v.toUpperCase())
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
      const coupon = await Coupon.findOne({ where: { code } })
      if (!coupon || !coupon.isActive || coupon.expiresAt.getTime() <= Date.now()) {
        res.status(400).json({ error: 'Invalid or expired coupon code', code: 'INVALID_COUPON' })
        return
      }
      if (coupon.usedCount >= coupon.maxUses) {
        res.status(409).json({ error: 'Coupon usage limit has been reached', code: 'COUPON_EXHAUSTED' })
        return
      }

      const alreadyRedeemed = await CouponRedemption.findOne({
        where: { couponId: coupon.id, userId: req.user!.id }
      })
      if (alreadyRedeemed) {
        res.status(409).json({ error: 'You have already redeemed this coupon', code: 'COUPON_ALREADY_REDEEMED' })
        return
      }

      const [basket] = await Basket.findOrCreate({
        where: { userId: req.user!.id },
        defaults: { userId: req.user!.id }
      })
      await basket.update({ couponId: coupon.id })

      const summary = await buildBasketSummary(req.user!.id)
      res.json({ message: `Coupon ${coupon.code} applied (${coupon.discountPercent}% off).`, data: summary })
    } catch (err) {
      next(err)
    }
  }
)

router.delete('/rest/basket/coupon', requireAuth, async (req, res, next) => {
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

export default router
