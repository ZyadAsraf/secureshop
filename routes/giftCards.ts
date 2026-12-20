import crypto from 'node:crypto'
import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { QueryTypes, Transaction, UniqueConstraintError, Op } from 'sequelize'
import { z } from 'zod'
import { GiftCard, Wallet, sequelize } from '../models'
import { requireAuth } from '../middleware/auth'
import { sensitiveActionLimiter } from '../middleware/rateLimit'
import { validateBody } from '../middleware/validate'

const router = Router()
const denominations = { TWENTY_FIVE: 25, FIFTY: 50, ONE_HUNDRED: 100 } as const
const purchaseSchema = z.object({ denomination: z.nativeEnum(denominations) }).strict()
const redeemSchema = z.object({
  code: z.string().max(64).transform((value) => value.replace(/\s+/g, '').toUpperCase()).pipe(z.string().regex(/^GC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/, 'Gift card code format is invalid'))
}).strict()
const giftCardCodeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const GENERIC_REDEEM_ERROR = 'Gift card code is invalid or unavailable'
const MAX_CODE_ATTEMPTS = 5
const giftCardRedeemLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => Number(process.env.GIFT_CARD_REDEEM_RATE_LIMIT_MAX || 15),
  keyGenerator: (req) => `${req.ip || 'unknown'}:${req.user ? `user:${req.user.id}` : 'anon'}`,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many gift card redemption attempts. Please try again later.', code: 'RATE_LIMITED' }
})

class GiftCardRouteError extends Error {
  constructor (readonly status: number, readonly code: string, message: string) {
    super(message)
  }
}

function generateGiftCardCode (): string {
  const random = crypto.randomBytes(12)
  let value = ''
  for (const byte of random) value += giftCardCodeAlphabet[byte % giftCardCodeAlphabet.length]
  return `GC-${value.slice(0, 4)}-${value.slice(4, 8)}-${value.slice(8, 12)}`
}

function affectedRows (result: unknown): number {
  return typeof result === 'number' ? result : 0
}

function sqliteDateTime (date: Date): string {
  return date.toISOString().replace('T', ' ').replace('Z', ' +00:00')
}

function giftCardDto (card: GiftCard) {
  return {
    id: card.id,
    code: card.code,
    amount: card.amount,
    status: card.status,
    purchasedAt: card.purchasedAt,
    redeemedAt: card.redeemedAt,
    expiresAt: card.expiresAt
  }
}

router.get('/rest/gift-cards', requireAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    const cards = await GiftCard.findAll({
      where: {
        [Op.or]: [
          { purchasedByUserId: req.user!.id },
          { redeemedByUserId: req.user!.id }
        ]
      },
      attributes: ['id', 'code', 'amount', 'status', 'purchasedAt', 'redeemedAt', 'expiresAt'],
      order: [['purchasedAt', 'DESC']],
      limit: 200
    })
    res.json({ data: cards.map(giftCardDto) })
  } catch (error) { next(error) }
})

router.post('/rest/gift-cards/purchase', requireAuth, sensitiveActionLimiter, validateBody(purchaseSchema), async (req, res, next) => {
  try {
    const denomination = req.body.denomination as number
    const result = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
      const deduction = await sequelize.query(
        'UPDATE Wallets SET balance = ROUND(balance - :amount, 2), updatedAt = :now WHERE userId = :userId AND balance >= :amount',
        {
          replacements: { amount: denomination, userId: req.user!.id, now: sqliteDateTime(new Date()) },
          transaction,
          type: QueryTypes.BULKUPDATE
        }
      )
      if (affectedRows(deduction) !== 1) {
        const wallet = await Wallet.findOne({ where: { userId: req.user!.id }, attributes: ['id'], transaction })
        if (!wallet) throw new GiftCardRouteError(404, 'WALLET_NOT_FOUND', 'Store-credit wallet not found')
        throw new GiftCardRouteError(409, 'INSUFFICIENT_FUNDS', 'Insufficient store credit balance')
      }

      const purchasedAt = new Date()
      for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
        try {
          const card = await GiftCard.create({
            code: generateGiftCardCode(),
            amount: denomination,
            purchasedByUserId: req.user!.id,
            status: 'active',
            purchasedAt,
            expiresAt: new Date(purchasedAt.getTime() + 5 * 365 * 24 * 60 * 60 * 1000)
          }, { transaction })
          return { card }
        } catch (error) {
          if (error instanceof UniqueConstraintError && attempt < MAX_CODE_ATTEMPTS - 1) continue
          throw error
        }
      }
      throw new Error('Unable to allocate a unique gift card code')
    })
    res.status(201).json({ message: 'Gift card purchased.', data: giftCardDto(result.card) })
  } catch (error) {
    if (error instanceof GiftCardRouteError) {
      res.status(error.status).json({ error: error.message, code: error.code })
      return
    }
    next(error)
  }
})

router.post('/rest/gift-cards/redeem', requireAuth, giftCardRedeemLimiter, validateBody(redeemSchema), async (req, res, next) => {
  try {
    const code = req.body.code as string
    const data = await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (transaction) => {
      const now = new Date()
      const databaseNow = sqliteDateTime(now)
      const claimedCards = await sequelize.query<{ amount: number }>(
        "UPDATE GiftCards SET status = 'redeemed', redeemedByUserId = :userId, redeemedAt = :now, updatedAt = :now WHERE id = (SELECT id FROM GiftCards WHERE code = :code) AND status = 'active' AND expiresAt > :now RETURNING amount",
        {
          replacements: { code, userId: req.user!.id, now: databaseNow },
          transaction,
          type: QueryTypes.SELECT
        }
      )
      if (claimedCards.length !== 1) {
        throw new GiftCardRouteError(400, 'INVALID_GIFT_CARD', GENERIC_REDEEM_ERROR)
      }
      const cardAmount = Number(claimedCards[0].amount)

      const credited = await sequelize.query(
        'UPDATE Wallets SET balance = ROUND(balance + :amount, 2), updatedAt = :now WHERE userId = :userId',
        {
          replacements: { amount: cardAmount, userId: req.user!.id, now: databaseNow },
          transaction,
          type: QueryTypes.BULKUPDATE
        }
      )
      if (affectedRows(credited) !== 1) {
        const wallet = await Wallet.findOne({ where: { userId: req.user!.id }, attributes: ['id'], transaction })
        if (!wallet) throw new GiftCardRouteError(404, 'WALLET_NOT_FOUND', 'Store-credit wallet not found')
        throw new Error('Gift card redemption wallet update failed')
      }
      return { amount: cardAmount }
    })
    res.json({ message: 'Gift card redeemed.', data })
  } catch (error) {
    if (error instanceof GiftCardRouteError) {
      res.status(error.status).json({ error: error.message, code: error.code })
      return
    }
    next(error)
  }
})

export default router
