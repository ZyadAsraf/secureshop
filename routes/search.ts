import { Router } from 'express'
import { Op } from 'sequelize'
import { z } from 'zod'
import { Product, Quantity } from '../models'
import { escapeLikePattern } from '../lib/security'
import { validateParams, validateQuery } from '../middleware/validate'

const router = Router()

const productIdSchema = z.object({
  id: z.coerce.number().int().positive()
}).strict()

const searchQuerySchema = z.object({
  q: z.string().max(100).optional().default(''),
  category: z.string().max(60).optional().default('')
}).strict()

function serializeProduct (p: Product & { stock?: Quantity | null }) {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    price: p.price,
    category: p.category,
    imageUrl: p.imageUrl,
    stock: p.stock?.quantity ?? 0
  }
}

/**
 * E06: GET /api/Products & GET /api/Products/:id
 */
router.get('/api/Products', async (_req, res, next) => {
  try {
    const products = await Product.findAll({
      where: { isDeleted: false },
      include: [{ model: Quantity, as: 'stock', attributes: ['quantity'] }],
      order: [['id', 'ASC']]
    })
    res.json({ data: products.map((p) => serializeProduct(p as Product & { stock?: Quantity })) })
  } catch (err) {
    next(err)
  }
})

router.get('/api/Products/:id', validateParams(productIdSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof productIdSchema>
    const product = await Product.findOne({
      where: { id, isDeleted: false },
      include: [{ model: Quantity, as: 'stock', attributes: ['quantity'] }]
    })
    if (!product) {
      res.status(404).json({ error: 'Product not found', code: 'NOT_FOUND' })
      return
    }
    res.json({ data: serializeProduct(product as Product & { stock?: Quantity }) })
  } catch (err) {
    next(err)
  }
})

/**
 * E07: GET /rest/products/search
 * Parameterized Sequelize Op.like query replacing Juice Shop's raw SQL concatenation (CWE-89).
 */
router.get('/rest/products/search', validateQuery(searchQuerySchema), async (req, res, next) => {
  try {
    const { q, category } = req.query as unknown as z.infer<typeof searchQuerySchema>
    const where: Record<string, unknown> = { isDeleted: false }

    const trimmedQ = q.trim()
    if (trimmedQ) {
      const pattern = `%${escapeLikePattern(trimmedQ)}%`
      Object.assign(where, {
        [Op.or]: [
          { name: { [Op.like]: pattern } },
          { description: { [Op.like]: pattern } }
        ]
      })
    }

    const trimmedCat = category.trim()
    if (trimmedCat && trimmedCat.toLowerCase() !== 'all') {
      where.category = trimmedCat
    }

    const products = await Product.findAll({
      where,
      include: [{ model: Quantity, as: 'stock', attributes: ['quantity'] }],
      order: [['name', 'ASC']]
    })
    res.json({ data: products.map((p) => serializeProduct(p as Product & { stock?: Quantity })) })
  } catch (err) {
    next(err)
  }
})

export default router
