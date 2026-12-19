import { Router } from 'express'
import { z } from 'zod'
import { Order, OrderItem } from '../models'
import { requireAuth } from '../middleware/auth'
import { validateParams } from '../middleware/validate'

const router = Router()

const orderIdSchema = z.object({
  id: z.coerce.number().int().positive()
}).strict()

/**
 * E13: Order History (strictly scoped to req.user.id to prevent IDOR CWE-639 & NoSQLi CWE-943).
 */
router.get('/rest/order-history', requireAuth, async (req, res, next) => {
  try {
    const orders = await Order.findAll({
      where: { userId: req.user!.id },
      include: [{ model: OrderItem, as: 'items' }],
      order: [['id', 'DESC']]
    })
    res.json({ data: orders })
  } catch (err) {
    next(err)
  }
})

router.get('/rest/order-history/:id', requireAuth, validateParams(orderIdSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof orderIdSchema>
    const order = await Order.findByPk(id, {
      include: [{ model: OrderItem, as: 'items' }]
    })
    if (!order) {
      res.status(404).json({ error: 'Order not found', code: 'NOT_FOUND' })
      return
    }
    if (order.userId !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: cannot view another user order', code: 'FORBIDDEN' })
      return
    }
    res.json({ data: order })
  } catch (err) {
    next(err)
  }
})

export default router
