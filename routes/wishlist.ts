import { Router } from 'express'
import { z } from 'zod'
import { Op, UniqueConstraintError } from 'sequelize'
import { Product, Quantity, WishlistItem } from '../models'
import { requireAuth } from '../middleware/auth'
import { sensitiveActionLimiter } from '../middleware/rateLimit'
import { validateBody, validateParams } from '../middleware/validate'

const router = Router()

const productBodySchema = z.object({
  productId: z.number().int().positive()
}).strict()

const productParamSchema = z.object({
  productId: z.coerce.number().int().positive()
}).strict()

router.get('/rest/wishlist', requireAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    const items = await WishlistItem.findAll({
      where: { userId: req.user!.id },
      include: [{
        model: Product,
        as: 'product',
        where: { isDeleted: false },
        required: true,
        include: [{ model: Quantity, as: 'stock', required: false }]
      }],
      order: [['id', 'DESC']]
    })
    const data = items.map((item) => {
      const product = (item as unknown as { product: Product & { stock?: Quantity | null } }).product
      return {
        id: item.id,
        productId: item.productId,
        name: product.name,
        price: product.price,
        imageUrl: product.imageUrl,
        stock: product.stock?.quantity ?? 0
      }
    })
    res.json({ data })
  } catch (err) { next(err) }
})

router.post('/rest/wishlist', requireAuth, sensitiveActionLimiter, validateBody(productBodySchema), async (req, res, next) => {
  try {
    const { productId } = req.body as z.infer<typeof productBodySchema>
    const product = await Product.findOne({ where: { id: productId, isDeleted: false } })
    if (!product) {
      res.status(404).json({ error: 'Product not found', code: 'NOT_FOUND' })
      return
    }
    let item: WishlistItem
    let created = false
    try {
      [item, created] = await WishlistItem.findOrCreate({
        where: { userId: req.user!.id, productId }
      })
    } catch (err) {
      if (err instanceof UniqueConstraintError) {
        const existing = await WishlistItem.findOne({ where: { userId: req.user!.id, productId } })
        if (!existing) throw err
        item = existing
      } else {
        throw err
      }
    }
    res.status(created ? 201 : 200).json({ data: { id: item.id, productId: item.productId }, message: created ? 'Added to wishlist.' : 'Already in your wishlist.' })
  } catch (err) { next(err) }
})

router.delete('/rest/wishlist/:productId', requireAuth, sensitiveActionLimiter, validateParams(productParamSchema), async (req, res, next) => {
  try {
    const { productId } = req.params as unknown as z.infer<typeof productParamSchema>
    const removed = await WishlistItem.destroy({
      where: { userId: req.user!.id, productId: { [Op.eq]: productId } }
    })
    res.json({ message: removed ? 'Removed from wishlist.' : 'Wishlist item was already removed.' })
  } catch (err) { next(err) }
})

export default router
