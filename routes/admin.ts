import { Router } from 'express'
import { Op } from 'sequelize'
import { z } from 'zod'
import { AuditLog, Coupon, GiftCard, Order, Product, Quantity, SupportMessage, SupportTicket, User, sequelize } from '../models'
import { sanitizePlainText } from '../lib/security'
import { requireAuth } from '../middleware/auth'
import { adminLimiter } from '../middleware/rateLimit'
import { requireRole } from '../middleware/rbac'
import { validateBody, validateParams } from '../middleware/validate'

const router = Router()

// All /api/admin/* endpoints require authentication + server-side admin RBAC (CWE-862)
router.use('/api/admin', requireAuth, requireRole('admin'), adminLimiter)

async function writeAuditLog (actorUserId: number, action: string, targetType: string, targetId: number | null, summary: string, transaction?: import('sequelize').Transaction): Promise<void> {
  await AuditLog.create({ actorUserId, action, targetType, targetId, summary: sanitizePlainText(summary) }, { transaction })
}

const idParamSchema = z.object({
  id: z.coerce.number().int().positive()
}).strict()

const updateUserSchema = z.object({
  role: z.enum(['customer', 'admin']).optional(),
  isActive: z.boolean().optional(),
  isVerified: z.boolean().optional()
}).strict().refine((v) => v.role !== undefined || v.isActive !== undefined || v.isVerified !== undefined, {
  message: 'At least one field must be provided'
})

const createProductSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(4).max(1000),
  price: z.number().positive('Price must be positive').max(100000),
  category: z.string().trim().min(2).max(60),
  stock: z.number().int().min(0).max(100000)
}).strict()

const updateProductSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().min(4).max(1000).optional(),
  price: z.number().positive('Price must be positive').max(100000).optional(),
  category: z.string().trim().min(2).max(60).optional(),
  stock: z.number().int().min(0).max(100000).optional()
}).strict().refine((v) => Object.keys(v).length > 0, {
  message: 'At least one field must be provided'
})

const createCouponSchema = z.object({
  code: z.string().trim().min(4).max(32).regex(/^[A-Za-z0-9-]+$/, 'Alphanumeric and hyphens only').transform((v) => v.toUpperCase()),
  discountPercent: z.number().int().min(1).max(90),
  maxUses: z.number().int().min(1).max(10000),
  expiresInDays: z.number().int().min(1).max(365).default(30)
}).strict()

const updateCouponSchema = z.object({
  isActive: z.boolean().optional(),
  maxUses: z.number().int().min(1).max(10000).optional()
}).strict().refine((v) => v.isActive !== undefined || v.maxUses !== undefined, {
  message: 'At least one field must be provided'
})

const updateOrderStatusSchema = z.object({
  status: z.enum(['Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'])
}).strict()

const updateSupportStatusSchema = z.object({
  status: z.enum(['open', 'pending', 'resolved', 'closed'])
}).strict()

// E17: Admin User Management
router.get('/api/admin/users', async (_req, res, next) => {
  try {
    const users = await User.findAll({
      attributes: ['id', 'email', 'name', 'role', 'isVerified', 'isActive', 'createdAt'],
      order: [['id', 'ASC']]
    })
    res.json({ data: users })
  } catch (err) {
    next(err)
  }
})

router.patch('/api/admin/users/:id', validateParams(idParamSchema), validateBody(updateUserSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof idParamSchema>
    const body = req.body as z.infer<typeof updateUserSchema>
    const user = await User.findByPk(id)
    if (!user) {
      res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' })
      return
    }
    if (user.id === req.user!.id && (body.role === 'customer' || body.isActive === false || body.isVerified === false)) {
      res.status(400).json({ error: 'Cannot demote, deactivate, or unverify your own active admin session', code: 'SELF_MODIFICATION_BLOCKED' })
      return
    }
    const shouldBumpTokenVersion = body.role !== undefined || body.isActive === false || body.isVerified === false
    await sequelize.transaction(async (transaction) => {
      await user.update(
        shouldBumpTokenVersion ? { ...body, tokenVersion: (user.tokenVersion ?? 0) + 1 } : body,
        { transaction }
      )
      await writeAuditLog(req.user!.id, 'user.updated', 'User', user.id, `Updated account ${user.id}`, transaction)
    })
    res.json({
      data: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isVerified: user.isVerified,
        isActive: user.isActive
      }
    })
  } catch (err) {
    next(err)
  }
})

router.delete('/api/admin/users/:id', validateParams(idParamSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof idParamSchema>
    if (id === req.user!.id) {
      res.status(400).json({ error: 'Cannot deactivate your own account', code: 'SELF_MODIFICATION_BLOCKED' })
      return
    }
    const user = await User.findByPk(id)
    if (!user) {
      res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' })
      return
    }
    await sequelize.transaction(async (transaction) => {
      await user.update({ isActive: false }, { transaction })
      await writeAuditLog(req.user!.id, 'user.deactivated', 'User', user.id, `Deactivated account ${user.id}`, transaction)
    })
    res.json({ message: 'User deactivated' })
  } catch (err) {
    next(err)
  }
})

// E18: Admin Product Management
router.get('/api/admin/products', async (_req, res, next) => {
  try {
    const products = await Product.findAll({
      where: { isDeleted: false },
      include: [{ model: Quantity, as: 'stock', attributes: ['quantity'] }],
      order: [['id', 'ASC']]
    })
    res.json({
      data: products.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        price: p.price,
        category: p.category,
        stock: (p as Product & { stock?: Quantity }).stock?.quantity ?? 0
      }))
    })
  } catch (err) {
    next(err)
  }
})

router.post('/api/admin/products', validateBody(createProductSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof createProductSchema>
    const cleanName = sanitizePlainText(body.name)
    const cleanDesc = sanitizePlainText(body.description)
    const cleanCat = sanitizePlainText(body.category)
    if (cleanName.length < 2 || cleanDesc.length < 4 || cleanCat.length < 2) {
      res.status(400).json({ error: 'Product fields cannot be empty after sanitization', code: 'VALIDATION_ERROR' })
      return
    }

    const created = await sequelize.transaction(async (t) => {
      const product = await Product.create(
        {
          name: cleanName,
          description: cleanDesc,
          price: Number(body.price.toFixed(2)),
          category: cleanCat,
          imageUrl: ''
        },
        { transaction: t }
      )
      await Quantity.create({ productId: product.id, quantity: body.stock }, { transaction: t })
      await writeAuditLog(req.user!.id, 'product.created', 'Product', product.id, `Created product ${product.id}`, t)
      return product
    })

    res.status(201).json({
      data: {
        id: created.id,
        name: created.name,
        description: created.description,
        price: created.price,
        category: created.category,
        stock: body.stock
      }
    })
  } catch (err) {
    next(err)
  }
})

router.put('/api/admin/products/:id', validateParams(idParamSchema), validateBody(updateProductSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof idParamSchema>
    const body = req.body as z.infer<typeof updateProductSchema>
    const product = await Product.findOne({ where: { id, isDeleted: false } })
    if (!product) {
      res.status(404).json({ error: 'Product not found', code: 'NOT_FOUND' })
      return
    }

    const updates: Record<string, unknown> = {}
    if (body.name !== undefined) {
      const cleanName = sanitizePlainText(body.name)
      if (cleanName.length < 2) {
        res.status(400).json({ error: 'Product name cannot be empty after sanitization', code: 'VALIDATION_ERROR' })
        return
      }
      updates.name = cleanName
    }
    if (body.description !== undefined) {
      const cleanDesc = sanitizePlainText(body.description)
      if (cleanDesc.length < 4) {
        res.status(400).json({ error: 'Product description cannot be empty after sanitization', code: 'VALIDATION_ERROR' })
        return
      }
      updates.description = cleanDesc
    }
    if (body.category !== undefined) {
      const cleanCat = sanitizePlainText(body.category)
      if (cleanCat.length < 2) {
        res.status(400).json({ error: 'Product category cannot be empty after sanitization', code: 'VALIDATION_ERROR' })
        return
      }
      updates.category = cleanCat
    }
    if (body.price !== undefined) updates.price = Number(body.price.toFixed(2))

    await sequelize.transaction(async (t) => {
      if (Object.keys(updates).length > 0) {
        await product.update(updates, { transaction: t })
      }
      if (body.stock !== undefined) {
        await Quantity.update({ quantity: body.stock }, { where: { productId: product.id }, transaction: t })
      }
      await writeAuditLog(req.user!.id, 'product.updated', 'Product', product.id, `Updated product ${product.id}`, t)
    })

    const stock = await Quantity.findOne({ where: { productId: product.id } })
    res.json({
      data: {
        id: product.id,
        name: product.name,
        description: product.description,
        price: product.price,
        category: product.category,
        stock: stock?.quantity ?? 0
      }
    })
  } catch (err) {
    next(err)
  }
})

router.delete('/api/admin/products/:id', validateParams(idParamSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof idParamSchema>
    const product = await Product.findOne({ where: { id, isDeleted: false } })
    if (!product) {
      res.status(404).json({ error: 'Product not found', code: 'NOT_FOUND' })
      return
    }
    await sequelize.transaction(async (transaction) => {
      await product.update({ isDeleted: true }, { transaction })
      await writeAuditLog(req.user!.id, 'product.deleted', 'Product', product.id, `Soft-deleted product ${product.id}`, transaction)
    })
    res.json({ message: 'Product deleted' })
  } catch (err) {
    next(err)
  }
})

// E19: Admin Coupon Management
router.get('/api/admin/coupons', async (_req, res, next) => {
  try {
    const coupons = await Coupon.findAll({ order: [['id', 'DESC']] })
    res.json({ data: coupons })
  } catch (err) {
    next(err)
  }
})

router.post('/api/admin/coupons', validateBody(createCouponSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof createCouponSchema>
    const existing = await Coupon.findOne({ where: { code: body.code } })
    if (existing) {
      res.status(409).json({ error: 'Coupon code already exists', code: 'COUPON_EXISTS' })
      return
    }
    const expiresAt = new Date(Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000)
    const coupon = await sequelize.transaction(async (transaction) => {
      const created = await Coupon.create({
        code: body.code,
        discountPercent: body.discountPercent,
        maxUses: body.maxUses,
        usedCount: 0,
        expiresAt,
        isActive: true
      }, { transaction })
      await writeAuditLog(req.user!.id, 'coupon.created', 'Coupon', created.id, `Created coupon ${created.id}`, transaction)
      return created
    })
    res.status(201).json({ data: coupon })
  } catch (err) {
    next(err)
  }
})

router.patch('/api/admin/coupons/:id', validateParams(idParamSchema), validateBody(updateCouponSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof idParamSchema>
    const body = req.body as z.infer<typeof updateCouponSchema>
    const coupon = await Coupon.findByPk(id)
    if (!coupon) {
      res.status(404).json({ error: 'Coupon not found', code: 'NOT_FOUND' })
      return
    }
    await sequelize.transaction(async (transaction) => {
      await coupon.update(body, { transaction })
      await writeAuditLog(req.user!.id, 'coupon.updated', 'Coupon', coupon.id, `Updated coupon ${coupon.id}`, transaction)
    })
    res.json({ data: coupon })
  } catch (err) {
    next(err)
  }
})

router.delete('/api/admin/coupons/:id', validateParams(idParamSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof idParamSchema>
    const coupon = await Coupon.findByPk(id)
    if (!coupon) {
      res.status(404).json({ error: 'Coupon not found', code: 'NOT_FOUND' })
      return
    }
    await sequelize.transaction(async (transaction) => {
      await coupon.update({ isActive: false }, { transaction })
      await writeAuditLog(req.user!.id, 'coupon.deactivated', 'Coupon', coupon.id, `Deactivated coupon ${coupon.id}`, transaction)
    })
    res.json({ message: 'Coupon deactivated' })
  } catch (err) {
    next(err)
  }
})

// Module 10: Admin operations dashboard
router.get('/api/admin/overview', async (_req, res, next) => {
  try {
    const paidStatuses = ['Confirmed', 'Processing', 'Shipped', 'Delivered']
    const [users, activeProducts, orders, grossRevenue, openTickets, activeCoupons] = await Promise.all([
      User.count(),
      Product.count({ where: { isDeleted: false } }),
      Order.count(),
      Order.sum('totalPaid', { where: { status: { [Op.in]: paidStatuses } } }),
      SupportTicket.count({ where: { status: { [Op.in]: ['open', 'pending'] } } }),
      Coupon.count({ where: { isActive: true } })
    ])
    // Returns remain a non-persisting 501 stub in Step 4, so no pending-return rows exist yet.
    res.json({ data: { users, activeProducts, orders, grossRevenue: Number((grossRevenue || 0).toFixed(2)), openTickets, activeCoupons, pendingReturns: 0 } })
  } catch (error) { next(error) }
})

router.get('/api/admin/orders', async (_req, res, next) => {
  try {
    const orders = await Order.findAll({
      attributes: ['id', 'orderNumber', 'userId', 'subtotal', 'discountAmount', 'totalPaid', 'couponId', 'shippingAddress', 'status', 'createdAt'],
      include: [{ model: User, attributes: ['name', 'email'] }],
      order: [['createdAt', 'DESC']],
      limit: 200
    })
    res.json({ data: orders })
  } catch (error) { next(error) }
})

router.patch('/api/admin/orders/:id', validateParams(idParamSchema), validateBody(updateOrderStatusSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof idParamSchema>
    const { status } = req.body as z.infer<typeof updateOrderStatusSchema>
    const order = await Order.findByPk(id)
    if (!order) {
      res.status(404).json({ error: 'Order not found', code: 'NOT_FOUND' })
      return
    }
    await sequelize.transaction(async (transaction) => {
      await order.update({ status }, { transaction })
      await writeAuditLog(req.user!.id, 'order.status_updated', 'Order', order.id, `Set order ${order.id} status to ${status}`, transaction)
    })
    res.json({ data: { id: order.id, orderNumber: order.orderNumber, status: order.status } })
  } catch (error) { next(error) }
})

router.get('/api/admin/support/tickets', async (_req, res, next) => {
  try {
    const tickets = await SupportTicket.findAll({
      attributes: ['id', 'ticketNumber', 'userId', 'subject', 'category', 'status', 'orderId', 'createdAt', 'updatedAt'],
      include: [{ model: User, as: 'customer', attributes: ['name', 'email'] }],
      order: [['updatedAt', 'DESC']],
      limit: 200
    })
    const messages = tickets.length === 0 ? [] : await SupportMessage.findAll({
      where: { ticketId: { [Op.in]: tickets.map((ticket) => ticket.id) } },
      attributes: ['id', 'ticketId', 'senderRole', 'body', 'createdAt'],
      order: [['createdAt', 'ASC'], ['id', 'ASC']]
    })
    const messagesByTicket = new Map<number, typeof messages>()
    for (const message of messages) {
      const ticketMessages = messagesByTicket.get(message.ticketId) || []
      ticketMessages.push(message)
      messagesByTicket.set(message.ticketId, ticketMessages)
    }
    res.json({ data: tickets.map((ticket) => ({
      id: ticket.id,
      ticketNumber: ticket.ticketNumber,
      userId: ticket.userId,
      customer: (ticket as SupportTicket & { customer?: User }).customer
        ? { name: (ticket as SupportTicket & { customer?: User }).customer!.name, email: (ticket as SupportTicket & { customer?: User }).customer!.email }
        : null,
      subject: sanitizePlainText(ticket.subject),
      category: ticket.category,
      status: ticket.status,
      orderId: ticket.orderId,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      messages: (messagesByTicket.get(ticket.id) || []).map((message) => ({
        id: message.id,
        senderRole: message.senderRole,
        body: sanitizePlainText(message.body),
        createdAt: message.createdAt
      }))
    })) })
  } catch (error) { next(error) }
})

router.patch('/api/admin/support/tickets/:id', validateParams(idParamSchema), validateBody(updateSupportStatusSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof idParamSchema>
    const { status } = req.body as z.infer<typeof updateSupportStatusSchema>
    const ticket = await SupportTicket.findByPk(id)
    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found', code: 'NOT_FOUND' })
      return
    }
    await sequelize.transaction(async (transaction) => {
      await ticket.update({ status }, { transaction })
      await writeAuditLog(req.user!.id, 'support.status_updated', 'SupportTicket', ticket.id, `Set ticket ${ticket.id} status to ${status}`, transaction)
    })
    res.json({ data: { id: ticket.id, ticketNumber: ticket.ticketNumber, status: ticket.status } })
  } catch (error) { next(error) }
})

router.get('/api/admin/gift-cards', async (_req, res, next) => {
  try {
    const cards = await GiftCard.findAll({
      attributes: ['id', 'code', 'amount', 'status', 'purchasedByUserId', 'redeemedByUserId', 'purchasedAt', 'redeemedAt', 'expiresAt'],
      order: [['purchasedAt', 'DESC']],
      limit: 500
    })
    const data = cards.map((card) => ({
      id: card.id,
      code: `GC-****-****-${card.code.slice(-4)}`,
      amount: card.amount,
      status: card.status,
      purchasedByUserId: card.purchasedByUserId,
      redeemedByUserId: card.redeemedByUserId,
      purchasedAt: card.purchasedAt,
      redeemedAt: card.redeemedAt,
      expiresAt: card.expiresAt
    }))
    res.json({ data })
  } catch (error) { next(error) }
})

router.get('/api/admin/audit-logs', async (_req, res, next) => {
  try {
    const entries = await AuditLog.findAll({
      attributes: ['id', 'actorUserId', 'action', 'targetType', 'targetId', 'summary', 'createdAt'],
      order: [['createdAt', 'DESC']],
      limit: 100
    })
    res.json({ data: entries })
  } catch (error) { next(error) }
})

export default router
