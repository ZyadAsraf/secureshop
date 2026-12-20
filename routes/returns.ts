import { Router, type NextFunction, type Request, type Response } from 'express'
import { z } from 'zod'
import { Order, OrderItem } from '../models'
import { requireAuth } from '../middleware/auth'
import { rmaLimiter } from '../middleware/rateLimit'
import { validateBody, validateParams } from '../middleware/validate'
import { getOrderReturnHistory, processReturnSettlement } from '../lib/returnSettlement'

const router = Router()
const orderIdSchema = z.object({ id: z.coerce.number().int().positive() }).strict()
const returnRequestSchema = z.object({
  items: z.array(z.object({
    orderItemId: z.number().int().positive(),
    quantity: z.number().int().min(1).max(100),
    reason: z.enum(['damaged', 'wrong_item', 'not_as_described', 'no_longer_needed', 'other'])
  }).strict()).min(1).max(50),
  settlementMethod: z.enum(['original_wallet', 'store_credit'])
}).strict().superRefine((request, context) => {
  const ids = request.items.map((item) => item.orderItemId)
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Return items must be unique', path: ['items'] })
  }
})

async function findAccessibleOrder (id: number, userId: number, role: string, allowAdmin: boolean) {
  const order = await Order.findByPk(id)
  if (!order) return { order: null, status: 404 as const }
  if (order.userId !== userId && !(allowAdmin && role === 'admin')) return { order: null, status: 403 as const }
  return { order, status: 200 as const }
}

async function authorizeReturnOwner (req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params as unknown as z.infer<typeof orderIdSchema>
    const accessible = await findAccessibleOrder(id, req.user!.id, req.user!.role, false)
    if (!accessible.order) {
      res.status(accessible.status).json({
        error: accessible.status === 404 ? 'Order not found' : 'Forbidden: cannot request a return for another user order',
        code: accessible.status === 404 ? 'NOT_FOUND' : 'FORBIDDEN'
      })
      return
    }
    res.locals.returnOrder = accessible.order
    next()
  } catch (err) {
    next(err)
  }
}

router.get('/rest/orders/:id/returns', requireAuth, validateParams(orderIdSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof orderIdSchema>
    const accessible = await findAccessibleOrder(id, req.user!.id, req.user!.role, true)
    if (!accessible.order) {
      res.status(accessible.status).json({
        error: accessible.status === 404 ? 'Order not found' : 'Forbidden: cannot view another user returns',
        code: accessible.status === 404 ? 'NOT_FOUND' : 'FORBIDDEN'
      })
      return
    }
    const history = await getOrderReturnHistory(accessible.order.id)
    res.json({ data: history })
  } catch (err) {
    next(err)
  }
})

router.post(
  '/rest/orders/:id/returns',
  requireAuth,
  rmaLimiter,
  validateParams(orderIdSchema),
  authorizeReturnOwner,
  validateBody(returnRequestSchema),
  async (req, res, next) => {
    try {
      const order = res.locals.returnOrder as Order
      const payload = req.body as z.infer<typeof returnRequestSchema>

      for (const item of payload.items) {
        const orderItem = await OrderItem.findOne({ where: { id: item.orderItemId, orderId: order.id } })
        if (!orderItem) {
          res.status(404).json({ error: 'Order item not found', code: 'NOT_FOUND' })
          return
        }
        if (item.quantity > orderItem.quantity) {
          res.status(400).json({ error: 'Return quantity exceeds the purchased quantity', code: 'VALIDATION_ERROR' })
          return
        }
      }

      const outcome = await processReturnSettlement({
        userId: req.user!.id,
        orderId: order.id,
        ...payload
      })
      res.status(outcome.status).json(outcome.body)
    } catch (err) {
      next(err)
    }
  }
)

export default router
