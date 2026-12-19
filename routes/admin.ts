import { Router } from 'express'
import { z } from 'zod'
import { Coupon, Product, Quantity, User, sequelize } from '../models'
import { sanitizePlainText } from '../lib/security'
import { requireAuth } from '../middleware/auth'
import { requireRole } from '../middleware/rbac'
import { validateBody, validateParams } from '../middleware/validate'

const router = Router()

// All /api/admin/* endpoints require authentication + server-side admin RBAC (CWE-862)
router.use('/api/admin', requireAuth, requireRole('admin'))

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
}).strict()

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
    if (user.id === req.user!.id && (body.role === 'customer' || body.isActive === false)) {
      res.status(400).json({ error: 'Cannot demote or deactivate your own active admin session', code: 'SELF_MODIFICATION_BLOCKED' })
      return
    }
    await user.update(body)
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
    await user.update({ isActive: false })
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

    await sequelize.transaction(async (t) => {
      const updates: Record<string, unknown> = {}
      if (body.name !== undefined) updates.name = sanitizePlainText(body.name)
      if (body.description !== undefined) updates.description = sanitizePlainText(body.description)
      if (body.category !== undefined) updates.category = sanitizePlainText(body.category)
      if (body.price !== undefined) updates.price = Number(body.price.toFixed(2))
      if (Object.keys(updates).length > 0) {
        await product.update(updates, { transaction: t })
      }
      if (body.stock !== undefined) {
        await Quantity.update({ quantity: body.stock }, { where: { productId: product.id }, transaction: t })
      }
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
    await product.update({ isDeleted: true })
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
    const coupon = await Coupon.create({
      code: body.code,
      discountPercent: body.discountPercent,
      maxUses: body.maxUses,
      usedCount: 0,
      expiresAt,
      isActive: true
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
    await coupon.update(body)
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
    await coupon.update({ isActive: false })
    res.json({ message: 'Coupon deactivated' })
  } catch (err) {
    next(err)
  }
})

export default router
