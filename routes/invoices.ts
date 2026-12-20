import { Router } from 'express'
import { z } from 'zod'
import { Order, OrderItem, User } from '../models'
import { requireAuth } from '../middleware/auth'
import { validateParams } from '../middleware/validate'

const router = Router()
const orderIdSchema = z.object({ id: z.coerce.number().int().positive() }).strict()

router.get('/rest/orders/:id/invoice', requireAuth, validateParams(orderIdSchema), async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    const { id } = req.params as unknown as z.infer<typeof orderIdSchema>
    const order = await Order.findByPk(id, {
      include: [
        { model: OrderItem, as: 'items', attributes: ['id', 'productName', 'unitPriceAtPurchase', 'quantity'] }
      ]
    })
    if (!order) {
      res.status(404).json({ error: 'Order not found', code: 'NOT_FOUND' })
      return
    }
    if (order.userId !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: cannot view another user invoice', code: 'FORBIDDEN' })
      return
    }

    const customer = await User.findByPk(order.userId, { attributes: ['name', 'email'] })
    const items = (order.get('items') as OrderItem[] | undefined) || []
    res.json({
      data: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        createdAt: order.createdAt,
        customer: customer ? { name: customer.name, email: customer.email } : null,
        shippingAddress: order.shippingAddress,
        subtotal: order.subtotal,
        discountAmount: order.discountAmount,
        totalPaid: order.totalPaid,
        items: items.map((item) => ({
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPriceAtPurchase,
          lineTotal: Number((item.unitPriceAtPurchase * item.quantity).toFixed(2))
        }))
      }
    })
  } catch (err) {
    next(err)
  }
})

export default router