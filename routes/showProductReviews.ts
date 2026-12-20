import { Router } from 'express'
import { z } from 'zod'
import { Product, Review } from '../models'
import { sanitizePlainText } from '../lib/security'
import { requireAuth } from '../middleware/auth'
import { sensitiveActionLimiter } from '../middleware/rateLimit'
import { validateBody, validateParams } from '../middleware/validate'

const router = Router()

const productParamsSchema = z.object({
  id: z.coerce.number().int().positive()
}).strict()

const reviewPatchParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  reviewId: z.coerce.number().int().positive()
}).strict()

const createReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  message: z.string().trim().min(2).max(500)
}).strict()

const patchReviewSchema = z.object({
  rating: z.number().int().min(1).max(5).optional(),
  message: z.string().trim().min(2).max(500).optional()
}).strict().refine((data) => data.rating !== undefined || data.message !== undefined, {
  message: 'At least one field (rating or message) is required'
})

/**
 * E08: Product Reviews
 * Replaces MarsDB NoSQL queries with parameterized SQLite Review model (CWE-943)
 * and strips XSS markup with sanitizePlainText (CWE-79).
 */
router.get('/rest/products/:id/reviews', validateParams(productParamsSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof productParamsSchema>
    const product = await Product.findOne({ where: { id, isDeleted: false }, attributes: ['id'] })
    if (!product) {
      res.status(404).json({ error: 'Product not found', code: 'NOT_FOUND' })
      return
    }
    const reviews = await Review.findAll({
      where: { productId: id },
      attributes: ['id', 'productId', 'authorName', 'rating', 'message', 'createdAt'],
      order: [['id', 'DESC']]
    })
    res.json({ data: reviews })
  } catch (err) {
    next(err)
  }
})

router.post(
  '/rest/products/:id/reviews',
  requireAuth,
  sensitiveActionLimiter,
  validateParams(productParamsSchema),
  validateBody(createReviewSchema),
  async (req, res, next) => {
    try {
      const { id } = req.params as unknown as z.infer<typeof productParamsSchema>
      const { rating, message } = req.body as z.infer<typeof createReviewSchema>
      const product = await Product.findOne({ where: { id, isDeleted: false } })
      if (!product) {
        res.status(404).json({ error: 'Product not found', code: 'NOT_FOUND' })
        return
      }

      const cleanMessage = sanitizePlainText(message)
      if (cleanMessage.length < 2) {
        res.status(400).json({ error: 'Review message cannot be empty after sanitization', code: 'VALIDATION_ERROR' })
        return
      }

      const review = await Review.create({
        productId: id,
        userId: req.user!.id,
        authorName: req.user!.name,
        rating,
        message: cleanMessage
      })

      res.status(201).json({
        data: {
          id: review.id,
          productId: review.productId,
          authorName: review.authorName,
          rating: review.rating,
          message: review.message
        }
      })
    } catch (err) {
      next(err)
    }
  }
)

router.patch(
  '/rest/products/:id/reviews/:reviewId',
  requireAuth,
  sensitiveActionLimiter,
  validateParams(reviewPatchParamsSchema),
  validateBody(patchReviewSchema),
  async (req, res, next) => {
    try {
      const { id, reviewId } = req.params as unknown as z.infer<typeof reviewPatchParamsSchema>
      const { rating, message } = req.body as z.infer<typeof patchReviewSchema>
      const review = await Review.findOne({ where: { id: reviewId, productId: id } })
      if (!review) {
        res.status(404).json({ error: 'Review not found', code: 'NOT_FOUND' })
        return
      }
      if (review.userId !== req.user!.id && req.user!.role !== 'admin') {
        res.status(403).json({ error: 'Forbidden: cannot edit another user review', code: 'FORBIDDEN' })
        return
      }

      const updates: { rating?: number, message?: string } = {}
      if (rating !== undefined) updates.rating = rating
      if (message !== undefined) {
        const clean = sanitizePlainText(message)
        if (clean.length < 2) {
          res.status(400).json({ error: 'Review message cannot be empty', code: 'VALIDATION_ERROR' })
          return
        }
        updates.message = clean
      }
      await review.update(updates)
      res.json({
        data: {
          id: review.id,
          productId: review.productId,
          authorName: review.authorName,
          rating: review.rating,
          message: review.message
        }
      })
    } catch (err) {
      next(err)
    }
  }
)

export default router
