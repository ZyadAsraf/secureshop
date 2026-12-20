import crypto from 'node:crypto'
import { Router } from 'express'
import { QueryTypes, Transaction } from 'sequelize'
import { z } from 'zod'
import {
  Basket,
  BasketItem,
  Coupon,
  CouponRedemption,
  Order,
  OrderItem,
  Product,
  Quantity,
  Wallet,
  sequelize
} from '../models'
import { sanitizePlainText } from '../lib/security'
import { createNotification } from '../lib/notifications'
import { requireAuth } from '../middleware/auth'
import { checkoutLimiter } from '../middleware/rateLimit'
import { validateBody } from '../middleware/validate'

const router = Router()

const checkoutSchema = z.object({
  shippingAddress: z.string().trim().min(5, 'Shipping address is required').max(255)
}).strict()

// Per-user async queue prevents parallel checkout race conditions (TOCTOU CWE-362)
const userCheckoutLocks = new Map<number, Promise<void>>()

async function withUserCheckoutLock<T> (userId: number, task: () => Promise<T>): Promise<T> {
  const previous = userCheckoutLocks.get(userId) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  const chained = previous.then(() => current)
  userCheckoutLocks.set(userId, chained)

  await previous
  try {
    return await task()
  } finally {
    release()
    if (userCheckoutLocks.get(userId) === chained) {
      userCheckoutLocks.delete(userId)
    }
  }
}

class CheckoutHttpError extends Error {
  status: number
  code: string
  constructor (status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function affectedRows (result: unknown): number {
  return typeof result === 'number' ? result : 0
}

function sqliteDateTime (date: Date): string {
  return date.toISOString().replace('T', ' ').replace('Z', ' +00:00')
}

/**
 * E12: POST /rest/checkout
 * Recomputes prices & discounts server-side inside an atomic SQLite transaction
 * with conditional Wallet.balance >= totalPaid check to defeat TOCTOU double-spending.
 */
router.post('/rest/checkout', requireAuth, checkoutLimiter, validateBody(checkoutSchema), async (req, res, next) => {
  try {
    const { shippingAddress } = req.body as z.infer<typeof checkoutSchema>
    const cleanAddress = sanitizePlainText(shippingAddress)
    if (cleanAddress.length < 5) {
      res.status(400).json({ error: 'Valid shipping address is required', code: 'VALIDATION_ERROR' })
      return
    }

    const userId = req.user!.id
    const result = await withUserCheckoutLock(userId, async () => {
      return await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (t) => {
        const basket = await Basket.findOne({ where: { userId }, transaction: t })
        if (!basket) {
          throw new CheckoutHttpError(400, 'EMPTY_BASKET', 'Your shopping cart is empty')
        }

        const basketItems = await BasketItem.findAll({
          where: { basketId: basket.id },
          transaction: t
        })
        if (basketItems.length === 0) {
          throw new CheckoutHttpError(400, 'EMPTY_BASKET', 'Your shopping cart is empty')
        }

        let subtotal = 0
        const verifiedLines: Array<{
          product: Product
          stock: Quantity
          quantity: number
        }> = []

        for (const item of basketItems) {
          if (!Number.isInteger(item.quantity) || item.quantity < 1) {
            throw new CheckoutHttpError(400, 'INVALID_QUANTITY', 'Invalid cart item quantity')
          }
          const product = await Product.findOne({
            where: { id: item.productId, isDeleted: false },
            transaction: t
          })
          const stock = await Quantity.findOne({
            where: { productId: item.productId },
            transaction: t
          })
          if (!product || !stock || stock.quantity < item.quantity) {
            throw new CheckoutHttpError(
              409,
              'INSUFFICIENT_STOCK',
              `Insufficient stock for ${product?.name ?? 'requested product'}`
            )
          }
          subtotal += product.price * item.quantity
          verifiedLines.push({ product, stock, quantity: item.quantity })
        }

        subtotal = Number(subtotal.toFixed(2))
        let discountAmount = 0
        let appliedCoupon: Coupon | null = null

        if (basket.couponId) {
          const coupon = await Coupon.findByPk(basket.couponId, { transaction: t })
          if (!coupon || !coupon.isActive || coupon.expiresAt.getTime() <= Date.now()) {
            throw new CheckoutHttpError(400, 'INVALID_COUPON', 'Attached coupon is invalid or expired')
          }
          if (coupon.usedCount >= coupon.maxUses) {
            throw new CheckoutHttpError(409, 'COUPON_EXHAUSTED', 'Attached coupon has reached max uses')
          }
          const priorRedemption = await CouponRedemption.findOne({
            where: { couponId: coupon.id, userId },
            transaction: t
          })
          if (priorRedemption) {
            throw new CheckoutHttpError(409, 'COUPON_ALREADY_REDEEMED', 'Coupon already redeemed by this user')
          }
          discountAmount = Number(((subtotal * coupon.discountPercent) / 100).toFixed(2))
          appliedCoupon = coupon
        }

        const totalPaid = Number(Math.max(0, subtotal - discountAmount).toFixed(2))

        // Atomic conditional wallet deduction
        const wallet = await Wallet.findOne({ where: { userId }, transaction: t })
        if (!wallet || wallet.balance < totalPaid) {
          throw new CheckoutHttpError(409, 'INSUFFICIENT_FUNDS', 'Insufficient store credit balance')
        }

        const nowSql = sqliteDateTime(new Date())
        const walletResult = await sequelize.query(
          'UPDATE Wallets SET balance = ROUND(balance - :totalPaid, 2), updatedAt = :now WHERE userId = :userId AND balance >= :totalPaid',
          {
            replacements: { totalPaid, userId, now: nowSql },
            transaction: t,
            type: QueryTypes.BULKUPDATE
          }
        )
        if (affectedRows(walletResult) !== 1) {
          throw new CheckoutHttpError(409, 'INSUFFICIENT_FUNDS', 'Insufficient store credit balance')
        }

        for (const line of verifiedLines) {
          const stockResult = await sequelize.query(
            'UPDATE Quantities SET quantity = quantity - :qty, updatedAt = :now WHERE productId = :productId AND quantity >= :qty',
            {
              replacements: { qty: line.quantity, productId: line.product.id, now: nowSql },
              transaction: t,
              type: QueryTypes.BULKUPDATE
            }
          )
          if (affectedRows(stockResult) !== 1) {
            throw new CheckoutHttpError(409, 'INSUFFICIENT_STOCK', `Insufficient stock for ${line.product.name}`)
          }
        }

        const orderNumber = `ORD-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
        const order = await Order.create(
          {
            orderNumber,
            userId,
            subtotal,
            discountAmount,
            totalPaid,
            couponId: appliedCoupon?.id ?? null,
            shippingAddress: cleanAddress,
            status: 'Confirmed'
          },
          { transaction: t }
        )
        await createNotification(userId, 'Order placed', `Order ${order.orderNumber} has been confirmed.`, 'order', t)

        for (const line of verifiedLines) {
          await OrderItem.create(
            {
              orderId: order.id,
              productId: line.product.id,
              productName: line.product.name,
              unitPriceAtPurchase: line.product.price,
              quantity: line.quantity
            },
            { transaction: t }
          )
        }

        if (appliedCoupon) {
          const couponResult = await sequelize.query(
            'UPDATE Coupons SET usedCount = usedCount + 1, updatedAt = :now WHERE id = :couponId AND usedCount < maxUses AND isActive = 1',
            {
              replacements: { couponId: appliedCoupon.id, now: nowSql },
              transaction: t,
              type: QueryTypes.BULKUPDATE
            }
          )
          if (affectedRows(couponResult) !== 1) {
            throw new CheckoutHttpError(409, 'COUPON_EXHAUSTED', 'Attached coupon has reached max uses')
          }
          await CouponRedemption.create(
            {
              couponId: appliedCoupon.id,
              userId,
              orderId: order.id,
              redeemedAt: new Date()
            },
            { transaction: t }
          )
        }

        await BasketItem.destroy({ where: { basketId: basket.id }, transaction: t })
        await basket.update({ couponId: null }, { transaction: t })

        const updatedWallet = await Wallet.findOne({ where: { userId }, transaction: t })
        return {
          orderNumber: order.orderNumber,
          orderId: order.id,
          subtotal,
          discountAmount,
          totalPaid,
          remainingBalance: updatedWallet?.balance ?? 0
        }
      })
    })

    res.status(201).json({
      message: `Order ${result.orderNumber} confirmed!`,
      data: result
    })
  } catch (err) {
    if (err instanceof CheckoutHttpError) {
      res.status(err.status).json({ error: err.message, code: err.code })
      return
    }
    next(err)
  }
})

export default router
