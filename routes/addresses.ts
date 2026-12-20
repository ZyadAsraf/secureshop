import { Router } from 'express'
import { z } from 'zod'
import { Op } from 'sequelize'
import { ShippingAddress, sequelize } from '../models'
import { requireAuth } from '../middleware/auth'
import { sensitiveActionLimiter } from '../middleware/rateLimit'
import { validateBody, validateParams } from '../middleware/validate'
import { sanitizePlainText } from '../lib/security'

const router = Router()
const addressMutationLocks = new Map<number, Promise<void>>()

const addressBodySchema = z.object({
  label: z.string().trim().min(1).max(40),
  recipientName: z.string().trim().min(2).max(80),
  streetLine: z.string().trim().min(5).max(180),
  city: z.string().trim().min(2).max(80),
  postalCode: z.string().trim().min(2).max(20),
  country: z.string().trim().min(2).max(80),
  isDefault: z.boolean().optional().default(false)
}).strict()

const addressIdSchema = z.object({ id: z.coerce.number().int().positive() }).strict()

async function withAddressMutationLock<T> (userId: number, task: () => Promise<T>): Promise<T> {
  const previous = addressMutationLocks.get(userId) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => { release = resolve })
  const queued = previous.then(() => current)
  addressMutationLocks.set(userId, queued)
  await previous
  try {
    return await task()
  } finally {
    release()
    if (addressMutationLocks.get(userId) === queued) addressMutationLocks.delete(userId)
  }
}

function sanitizeAddress (body: z.infer<typeof addressBodySchema>) {
  return {
    label: sanitizePlainText(body.label),
    recipientName: sanitizePlainText(body.recipientName),
    streetLine: sanitizePlainText(body.streetLine),
    city: sanitizePlainText(body.city),
    postalCode: sanitizePlainText(body.postalCode),
    country: sanitizePlainText(body.country),
    isDefault: body.isDefault
  }
}

function addressHasRequiredText (address: ReturnType<typeof sanitizeAddress>): boolean {
  return address.label.length >= 1 && address.recipientName.length >= 2 &&
    address.streetLine.length >= 5 && address.city.length >= 2 &&
    address.postalCode.length >= 2 && address.country.length >= 2
}

router.get('/rest/addresses', requireAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    const addresses = await ShippingAddress.findAll({
      where: { userId: req.user!.id },
      attributes: ['id', 'label', 'recipientName', 'streetLine', 'city', 'postalCode', 'country', 'isDefault'],
      order: [['isDefault', 'DESC'], ['id', 'ASC']]
    })
    res.json({ data: addresses })
  } catch (err) { next(err) }
})

router.post('/rest/addresses', requireAuth, sensitiveActionLimiter, validateBody(addressBodySchema), async (req, res, next) => {
  try {
    const body = sanitizeAddress(req.body as z.infer<typeof addressBodySchema>)
    if (!addressHasRequiredText(body)) {
      res.status(400).json({ error: 'Address fields cannot be empty after sanitization', code: 'VALIDATION_ERROR' })
      return
    }
    const userId = req.user!.id
    const address = await withAddressMutationLock(userId, async () => {
      return await sequelize.transaction(async (t) => {
        const count = await ShippingAddress.count({ where: { userId }, transaction: t })
        if (count >= 10) {
          const error = new Error('Address limit reached') as Error & { status?: number, code?: string }
          error.status = 409
          error.code = 'ADDRESS_LIMIT_REACHED'
          throw error
        }
        const isDefault = body.isDefault || count === 0
        if (isDefault) {
          await ShippingAddress.update({ isDefault: false }, { where: { userId }, transaction: t })
        }
        return await ShippingAddress.create({ ...body, userId, isDefault }, { transaction: t })
      })
    })
    res.status(201).json({ data: address, message: 'Address saved.' })
  } catch (err) {
    const e = err as Error & { status?: number, code?: string }
    if (e.status) res.status(e.status).json({ error: e.message, code: e.code })
    else next(err)
  }
})

router.put('/rest/addresses/:id', requireAuth, sensitiveActionLimiter, validateParams(addressIdSchema), validateBody(addressBodySchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof addressIdSchema>
    const body = sanitizeAddress(req.body as z.infer<typeof addressBodySchema>)
    if (!addressHasRequiredText(body)) {
      res.status(400).json({ error: 'Address fields cannot be empty after sanitization', code: 'VALIDATION_ERROR' })
      return
    }
    const address = await ShippingAddress.findByPk(id)
    if (!address) {
      res.status(404).json({ error: 'Address not found', code: 'NOT_FOUND' })
      return
    }
    if (address.userId !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden: cannot update another user address', code: 'FORBIDDEN' })
      return
    }
    const updated = await withAddressMutationLock(req.user!.id, async () => {
      return await sequelize.transaction(async (t) => {
        const current = await ShippingAddress.findByPk(id, { transaction: t })
        if (!current) {
          const error = new Error('Address not found') as Error & { status?: number, code?: string }
          error.status = 404
          error.code = 'NOT_FOUND'
          throw error
        }
        if (current.userId !== req.user!.id) {
          const error = new Error('Forbidden: cannot update another user address') as Error & { status?: number, code?: string }
          error.status = 403
          error.code = 'FORBIDDEN'
          throw error
        }
        if (body.isDefault) {
          await ShippingAddress.update({ isDefault: false }, { where: { userId: req.user!.id }, transaction: t })
        }
        const wasDefault = current.isDefault
        await current.update(body, { transaction: t })
        if (wasDefault && !body.isDefault) {
          const replacement = await ShippingAddress.findOne({ where: { userId: req.user!.id, id: { [Op.ne]: id } }, order: [['id', 'ASC']], transaction: t })
          if (replacement) await replacement.update({ isDefault: true }, { transaction: t })
        }
        return current
      })
    })
    res.json({ data: updated, message: 'Address updated.' })
  } catch (err) {
    const e = err as Error & { status?: number, code?: string }
    if (e.status) res.status(e.status).json({ error: e.message, code: e.code })
    else next(err)
  }
})

router.delete('/rest/addresses/:id', requireAuth, sensitiveActionLimiter, validateParams(addressIdSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof addressIdSchema>
    const address = await ShippingAddress.findByPk(id)
    if (!address) {
      res.status(404).json({ error: 'Address not found', code: 'NOT_FOUND' })
      return
    }
    if (address.userId !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden: cannot delete another user address', code: 'FORBIDDEN' })
      return
    }
    await withAddressMutationLock(req.user!.id, async () => {
      await sequelize.transaction(async (t) => {
        const current = await ShippingAddress.findByPk(id, { transaction: t })
        if (!current) return
        if (current.userId !== req.user!.id) {
          const error = new Error('Forbidden: cannot delete another user address') as Error & { status?: number, code?: string }
          error.status = 403
          error.code = 'FORBIDDEN'
          throw error
        }
        await current.destroy({ transaction: t })
        if (current.isDefault) {
          const replacement = await ShippingAddress.findOne({ where: { userId: req.user!.id }, order: [['id', 'ASC']], transaction: t })
          if (replacement) await replacement.update({ isDefault: true }, { transaction: t })
        }
      })
    })
    res.json({ message: 'Address removed.' })
  } catch (err) {
    const e = err as Error & { status?: number, code?: string }
    if (e.status) res.status(e.status).json({ error: e.message, code: e.code })
    else next(err)
  }
})

export default router
