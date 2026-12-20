import { Router } from 'express'
import { Op } from 'sequelize'
import { Order } from '../models'
import { requireAuth } from '../middleware/auth'

const router = Router()

router.get('/rest/loyalty/summary', requireAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    const orders = await Order.findAll({
      attributes: ['totalPaid'],
      where: {
        userId: req.user!.id,
        // Checkout deducts the wallet before creating a Confirmed order.
        status: { [Op.in]: ['Confirmed', 'Processing', 'Shipped', 'Delivered'] }
      }
    })
    const lifetimeSpend = Number(orders.reduce((sum, order) => sum + order.totalPaid, 0).toFixed(2))

    let currentTier = 'Bronze'
    let nextTier: string | null = 'Silver'
    let nextThreshold = 100
    let perks = ['Standard order support']

    if (lifetimeSpend >= 600) {
      currentTier = 'Platinum'
      nextTier = null
      nextThreshold = lifetimeSpend
      perks = ['Priority RMA handling', 'Store-credit retention rewards', 'Early access to limited releases']
    } else if (lifetimeSpend >= 300) {
      currentTier = 'Gold'
      nextTier = 'Platinum'
      nextThreshold = 600
      perks = ['Priority RMA handling', 'Store-credit retention rewards']
    } else if (lifetimeSpend >= 100) {
      currentTier = 'Silver'
      nextTier = 'Gold'
      nextThreshold = 300
      perks = ['Priority RMA handling']
    }

    let progressPercentage = 100
    if (nextTier) {
      const previousThreshold = currentTier === 'Bronze' ? 0 : currentTier === 'Silver' ? 100 : 300
      progressPercentage = nextThreshold === previousThreshold
        ? 100
        : Math.min(100, Math.max(0, Math.round(((lifetimeSpend - previousThreshold) / (nextThreshold - previousThreshold)) * 100)))
    }

    res.json({
      data: {
        lifetimeSpend,
        orderCount: orders.length,
        currentTier,
        nextTier,
        nextThreshold,
        progressPercentage,
        perks
      }
    })
  } catch (err) { next(err) }
})

export default router
