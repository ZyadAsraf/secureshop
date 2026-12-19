import { Router } from 'express'
import { z } from 'zod'
import { Basket, BasketItem, Coupon, Product } from '../models'
import { requireAuth } from '../middleware/auth'
import { validateParams } from '../middleware/validate'

const router = Router()

const basketIdParamSchema = z.object({
  id: z.coerce.number().int().positive()
}).strict()

export async function buildBasketSummary (userId: number) {
  let basket = await Basket.findOne({
    where: { userId },
    include: [
      {
        model: BasketItem,
        as: 'items',
        include: [{ model: Product, as: 'product' }]
      },
      {
        model: Coupon,
        as: 'coupon'
      }
    ]
  })

  if (!basket) {
    basket = await Basket.create({ userId })
    return {
      basketId: basket.id,
      items: [],
      subtotal: 0,
      discountAmount: 0,
      total: 0,
      appliedCoupon: null
    }
  }

  const rawItems = (basket as unknown as {
    items?: Array<BasketItem & { product?: Product }>
    coupon?: Coupon | null
  }).items ?? []

  const items = rawItems
    .filter((i) => i.product && !i.product.isDeleted)
    .map((i) => ({
      id: i.id,
      productId: i.productId,
      name: i.product!.name,
      unitPrice: i.product!.price,
      quantity: i.quantity,
      lineTotal: Number((i.product!.price * i.quantity).toFixed(2))
    }))

  const subtotal = Number(items.reduce((sum, i) => sum + i.lineTotal, 0).toFixed(2))
  const coupon = (basket as unknown as { coupon?: Coupon | null }).coupon ?? null
  let discountAmount = 0
  let appliedCoupon: { code: string, discountPercent: number } | null = null

  if (coupon && coupon.isActive && coupon.expiresAt.getTime() > Date.now() && coupon.usedCount < coupon.maxUses) {
    discountAmount = Number(((subtotal * coupon.discountPercent) / 100).toFixed(2))
    appliedCoupon = { code: coupon.code, discountPercent: coupon.discountPercent }
  }

  const total = Number(Math.max(0, subtotal - discountAmount).toFixed(2))

  return {
    basketId: basket.id,
    items,
    subtotal,
    discountAmount,
    total,
    appliedCoupon
  }
}

/**
 * E09: GET /rest/basket
 * Always resolves basket strictly from authenticated req.user.id (CWE-639).
 */
router.get('/rest/basket', requireAuth, async (req, res, next) => {
  try {
    const summary = await buildBasketSummary(req.user!.id)
    res.json({ data: summary })
  } catch (err) {
    next(err)
  }
})

/**
 * Legacy IDOR path /rest/basket/:id explicitly rejects cross-user access with HTTP 403.
 */
router.get('/rest/basket/:id', requireAuth, validateParams(basketIdParamSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof basketIdParamSchema>
    const requestedBasket = await Basket.findByPk(id)
    if (!requestedBasket || requestedBasket.userId !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden: cannot access another user basket', code: 'FORBIDDEN' })
      return
    }
    const summary = await buildBasketSummary(req.user!.id)
    res.json({ data: summary })
  } catch (err) {
    next(err)
  }
})

export default router
