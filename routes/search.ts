import { Router } from 'express'
import { Op, QueryTypes } from 'sequelize'
import { z } from 'zod'
import { Product, Quantity, Review, sequelize } from '../models'
import { escapeLikePattern } from '../lib/security'
import { validateParams, validateQuery } from '../middleware/validate'

const router = Router()

const productIdSchema = z.object({
  id: z.coerce.number().int().positive()
}).strict()

const searchQuerySchema = z.object({
  q: z.string().max(100).optional(),
  category: z.string().max(60).optional(),
  sort: z.enum(['featured', 'price-asc', 'price-desc', 'newest', 'in-stock']).optional(),
  minPrice: z.coerce.number().min(0).max(100000).optional(),
  maxPrice: z.coerce.number().min(0).max(100000).optional(),
  inStock: z.enum(['true', 'false']).optional()
}).strict().refine((value) => value.minPrice === undefined || value.maxPrice === undefined || value.minPrice <= value.maxPrice, {
  message: 'minPrice must be less than or equal to maxPrice'
})

function serializeProduct (p: Product & { stock?: Quantity | null, reviews?: Review[] }) {
  const ratings = p.reviews ?? []
  const averageRating = ratings.length
    ? Number((ratings.reduce((sum, review) => sum + review.rating, 0) / ratings.length).toFixed(1))
    : 0
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    price: p.price,
    category: p.category,
    imageUrl: p.imageUrl,
    stock: p.stock?.quantity ?? 0,
    averageRating,
    reviewCount: ratings.length
  }
}

/**
 * E06: GET /api/Products & GET /api/Products/:id
 */
router.get('/api/Products', async (_req, res, next) => {
  try {
    const products = await Product.findAll({
      where: { isDeleted: false },
      include: [
        { model: Quantity, as: 'stock', attributes: ['quantity'] },
        { model: Review, as: 'reviews', attributes: ['rating'] }
      ],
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
      include: [
        { model: Quantity, as: 'stock', attributes: ['quantity'] },
        { model: Review, as: 'reviews', attributes: ['rating'] }
      ]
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
    const query = req.query as unknown as z.infer<typeof searchQuerySchema>
    const q = query.q ?? ''
    const category = query.category ?? ''
    const sort = query.sort ?? 'featured'
    const { minPrice, maxPrice, inStock } = query
    const where: Record<string, unknown> = { isDeleted: false }

    if (minPrice !== undefined || maxPrice !== undefined) {
      const price: Record<symbol, number> = {}
      if (minPrice !== undefined) price[Op.gte] = minPrice
      if (maxPrice !== undefined) price[Op.lte] = maxPrice
      where.price = price
    }

    const trimmedQ = q.trim()
    if (trimmedQ) {
      const pattern = `%${escapeLikePattern(trimmedQ.toLowerCase())}%`
      const matched = await sequelize.query<{ id: number }>(
        "SELECT id FROM Products WHERE isDeleted = 0 AND (LOWER(name) LIKE :pattern ESCAPE '\\' OR LOWER(description) LIKE :pattern ESCAPE '\\')",
        {
          replacements: { pattern },
          type: QueryTypes.SELECT
        }
      )
      if (matched.length === 0) {
        res.json({ data: [] })
        return
      }
      where.id = { [Op.in]: matched.map((row) => row.id) }
    }

    const trimmedCat = category.trim()
    if (trimmedCat && trimmedCat.toLowerCase() !== 'all') {
      where.category = trimmedCat
    }

    const requireInStock = inStock !== undefined || sort === 'in-stock'
    const products = await Product.findAll({
      where,
      include: [{
        model: Quantity,
        as: 'stock',
        attributes: ['quantity'],
        ...(requireInStock
          ? { where: { quantity: inStock === 'false' ? { [Op.lte]: 0 } : { [Op.gt]: 0 } }, required: true }
          : {})
      }, { model: Review, as: 'reviews', attributes: ['rating'] }],
      order: sort === 'price-asc'
        ? [['price', 'ASC'], ['id', 'ASC']]
        : sort === 'price-desc'
          ? [['price', 'DESC'], ['id', 'ASC']]
          : sort === 'newest'
            ? [['createdAt', 'DESC'], ['id', 'DESC']]
            : [['id', 'ASC']],
      limit: 200
    })
    res.json({ data: products.map((p) => serializeProduct(p as Product & { stock?: Quantity })) })
  } catch (err) {
    next(err)
  }
})

export default router
