import { Router } from 'express'
import { z } from 'zod'
import { Basket, BasketItem, Product, Quantity } from '../models'
import { requireAuth } from '../middleware/auth'
import { validateBody, validateParams } from '../middleware/validate'

const router = Router()

const itemIdSchema = z.object({
  id: z.coerce.number().int().positive()
}).strict()

const addItemSchema = z.object({
  productId: z.number().int().positive(),
  quantity: z.number().int().min(1, 'Quantity must be at least 1').max(99)
}).strict()

const updateItemSchema = z.object({
  quantity: z.number().int().min(1, 'Quantity must be at least 1').max(99)
}).strict()

/**
 * E09: Cart Item Mutations
 * Rejects negative/float quantities (CWE-840) and enforces strict basket ownership (CWE-639).
 */
router.post('/api/BasketItems', requireAuth, validateBody(addItemSchema), async (req, res, next) => {
  try {
    const { productId, quantity } = req.body as z.infer<typeof addItemSchema>
    const product = await Product.findOne({
      where: { id: productId, isDeleted: false },
      include: [{ model: Quantity, as: 'stock' }]
    })
    if (!product) {
      res.status(404).json({ error: 'Product not found', code: 'NOT_FOUND' })
      return
    }

    const availableStock = (product as Product & { stock?: Quantity }).stock?.quantity ?? 0
    let [basket] = await Basket.findOrCreate({
      where: { userId: req.user!.id },
      defaults: { userId: req.user!.id }
    })

    const existing = await BasketItem.findOne({ where: { basketId: basket.id, productId } })
    const desiredQty = (existing?.quantity ?? 0) + quantity
    if (desiredQty > 99) {
      res.status(400).json({ error: 'Maximum quantity per cart item is 99', code: 'VALIDATION_ERROR' })
      return
    }
    if (desiredQty > availableStock) {
      res.status(409).json({ error: `Insufficient stock (available: ${availableStock})`, code: 'INSUFFICIENT_STOCK' })
      return
    }

    if (existing) {
      await existing.update({ quantity: desiredQty })
      res.status(200).json({ data: existing })
      return
    }

    const created = await BasketItem.create({ basketId: basket.id, productId, quantity: desiredQty })
    res.status(201).json({ data: created })
  } catch (err) {
    next(err)
  }
})

router.put(
  '/api/BasketItems/:id',
  requireAuth,
  validateParams(itemIdSchema),
  validateBody(updateItemSchema),
  async (req, res, next) => {
    try {
      const { id } = req.params as unknown as z.infer<typeof itemIdSchema>
      const { quantity } = req.body as z.infer<typeof updateItemSchema>
      const item = await BasketItem.findByPk(id, { include: [{ model: Basket }] })
      if (!item) {
        res.status(404).json({ error: 'Cart item not found', code: 'NOT_FOUND' })
        return
      }
      const parentBasket = (item as BasketItem & { Basket?: Basket }).Basket
      if (!parentBasket || parentBasket.userId !== req.user!.id) {
        res.status(403).json({ error: 'Forbidden: cannot modify another user basket', code: 'FORBIDDEN' })
        return
      }

      const product = await Product.findOne({ where: { id: item.productId, isDeleted: false } })
      if (!product) {
        res.status(404).json({ error: 'Product not found', code: 'NOT_FOUND' })
        return
      }
      const stock = await Quantity.findOne({ where: { productId: item.productId } })
      const available = stock?.quantity ?? 0
      if (quantity > available) {
        res.status(409).json({ error: `Insufficient stock (available: ${available})`, code: 'INSUFFICIENT_STOCK' })
        return
      }

      await item.update({ quantity })
      res.json({ data: item })
    } catch (err) {
      next(err)
    }
  }
)

router.delete('/api/BasketItems/:id', requireAuth, validateParams(itemIdSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof itemIdSchema>
    const item = await BasketItem.findByPk(id, { include: [{ model: Basket }] })
    if (!item) {
      res.status(404).json({ error: 'Cart item not found', code: 'NOT_FOUND' })
      return
    }
    const parentBasket = (item as BasketItem & { Basket?: Basket }).Basket
    if (!parentBasket || parentBasket.userId !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden: cannot remove another user basket item', code: 'FORBIDDEN' })
      return
    }

    await item.destroy()
    res.json({ message: 'Item removed from cart' })
  } catch (err) {
    next(err)
  }
})

export default router
