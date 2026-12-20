import crypto from 'node:crypto'
import { Op, QueryTypes, Transaction } from 'sequelize'
import {
  AccountLedgerState,
  CouponRedemption,
  Order,
  OrderItem,
  OrderSettlementState,
  ReturnItem,
  ReturnRequest,
  Wallet,
  sequelize
} from '../models'
import { createNotification } from './notifications'

export interface ReturnSettlementInput {
  userId: number
  orderId: number
  items: Array<{
    orderItemId: number
    quantity: number
    reason: 'damaged' | 'wrong_item' | 'not_as_described' | 'no_longer_needed' | 'other'
  }>
  settlementMethod: 'original_wallet' | 'store_credit'
}

export interface ReturnSettlementSuccessBody {
  message: string
  data: {
    returnRequest: {
      id: number
      rmaNumber: string
      orderId: number
      status: string
      settlementMethod: 'original_wallet' | 'store_credit'
      createdAt: Date
    }
    creditMemo: {
      baseRefund: number
      discountOffsetApplied: number
      creditedAmount: number
      reconciliationCode: string
    }
    loyaltyAdjustment: {
      bonusRate: number
      bonusAmount: number
      tierNote: string
      auditReference: string | null
    }
    settlementSummary: {
      orderStatus: string
      totalPaid: number
      totalRefunded: number
      walletBalance: number
      couponStatus: 'none' | 'retained' | 'reinstated'
      treasuryReference: string | null
    }
  }
}

export type ReturnSettlementOutcome =
  | { status: 200, body: ReturnSettlementSuccessBody }
  | { status: 400 | 403 | 404 | 409, body: { error: string, code: string } }

// Per-user async queue serializes return settlements and avoids concurrent balance drift.
const userReturnLocks = new Map<number, Promise<void>>()

async function withUserReturnLock<T> (userId: number, task: () => Promise<T>): Promise<T> {
  const previous = userReturnLocks.get(userId) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  const chained = previous.then(() => current)
  userReturnLocks.set(userId, chained)

  await previous
  try {
    return await task()
  } finally {
    release()
    if (userReturnLocks.get(userId) === chained) {
      userReturnLocks.delete(userId)
    }
  }
}

class ReturnSettlementError extends Error {
  status: 400 | 403 | 404 | 409
  code: string
  constructor (status: 400 | 403 | 404 | 409, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function round2 (value: number): number {
  return Number(value.toFixed(2))
}

function affectedRows (result: unknown): number {
  return typeof result === 'number' ? result : 0
}

function sqliteDateTime (date: Date): string {
  return date.toISOString().replace('T', ' ').replace('Z', ' +00:00')
}

/**
 * Returns persisted RMA history for an order using an explicit public DTO.
 */
export async function getOrderReturnHistory (orderId: number) {
  const requests = await ReturnRequest.findAll({
    where: { orderId },
    include: [
      {
        model: ReturnItem,
        as: 'items',
        attributes: ['id', 'orderItemId', 'quantity', 'reason', 'unitPrice']
      }
    ],
    order: [['createdAt', 'DESC'], ['id', 'DESC']]
  })

  return requests.map((entry) => {
    const items = ((entry as ReturnRequest & { items?: ReturnItem[] }).items ?? []).map((item) => ({
      id: item.id,
      orderItemId: item.orderItemId,
      quantity: item.quantity,
      reason: item.reason,
      unitPrice: item.unitPrice
    }))
    return {
      id: entry.id,
      rmaNumber: entry.rmaNumber,
      orderId: entry.orderId,
      status: entry.status,
      settlementMethod: entry.settlementMethod,
      baseRefund: entry.baseRefund,
      discountOffsetApplied: entry.discountOffsetApplied,
      bonusAmount: entry.bonusAmount,
      creditedAmount: entry.creditedAmount,
      reconciliationCode: entry.reconciliationCode,
      auditReference: entry.auditReference,
      treasuryReference: entry.treasuryReference,
      createdAt: entry.createdAt,
      items
    }
  })
}

/**
 * Processes an order return request inside an atomic transaction.
 * Computes line refunds, promotional discount reconciliation, store-credit retention
 * adjustments, inventory restocking, and coupon reinstatement on full return.
 */
export async function processReturnSettlement (input: ReturnSettlementInput): Promise<ReturnSettlementOutcome> {
  try {
    return await withUserReturnLock(input.userId, async () => {
      return await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, async (t) => {
        const order = await Order.findByPk(input.orderId, {
          include: [{ model: OrderItem, as: 'items' }],
          transaction: t
        })
        if (!order) {
          throw new ReturnSettlementError(404, 'NOT_FOUND', 'Order not found')
        }
        if (order.userId !== input.userId) {
          throw new ReturnSettlementError(403, 'FORBIDDEN', 'Forbidden: cannot request a return for another user order')
        }
        if (order.status === 'Cancelled' || order.status === 'Fully Returned') {
          throw new ReturnSettlementError(409, 'ORDER_NOT_RETURNABLE', 'This order is not eligible for return')
        }

        const orderItems = (order as Order & { items?: OrderItem[] }).items ?? []
        const orderItemsById = new Map<number, OrderItem>()
        for (const item of orderItems) {
          orderItemsById.set(item.id, item)
        }

        const priorReturnItems = orderItems.length === 0
          ? []
          : await ReturnItem.findAll({
              where: { orderItemId: { [Op.in]: orderItems.map((i) => i.id) } },
              transaction: t
            })

        const returnedQtyByOrderItemId = new Map<number, number>()
        for (const prior of priorReturnItems) {
          returnedQtyByOrderItemId.set(
            prior.orderItemId,
            (returnedQtyByOrderItemId.get(prior.orderItemId) ?? 0) + prior.quantity
          )
        }

        const verifiedLines: Array<{
          orderItem: OrderItem
          quantity: number
          reason: ReturnSettlementInput['items'][number]['reason']
          unitPrice: number
        }> = []

        const newlyReturnedByOrderItemId = new Map<number, number>()
        for (const requested of input.items) {
          const orderItem = orderItemsById.get(requested.orderItemId)
          if (!orderItem) {
            throw new ReturnSettlementError(404, 'NOT_FOUND', 'Order item not found')
          }
          if (requested.quantity > orderItem.quantity) {
            throw new ReturnSettlementError(400, 'VALIDATION_ERROR', 'Return quantity exceeds the purchased quantity')
          }
          const alreadyReturned = returnedQtyByOrderItemId.get(orderItem.id) ?? 0
          if (alreadyReturned + requested.quantity > orderItem.quantity) {
            throw new ReturnSettlementError(409, 'RETURN_QUANTITY_EXCEEDED', 'Return quantity exceeds remaining returnable units')
          }
          newlyReturnedByOrderItemId.set(orderItem.id, requested.quantity)
          verifiedLines.push({
            orderItem,
            quantity: requested.quantity,
            reason: requested.reason,
            unitPrice: orderItem.unitPriceAtPurchase
          })
        }

        const grossLineValue = round2(
          verifiedLines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
        )

        const [settlementState] = await OrderSettlementState.findOrCreate({
          where: { orderId: order.id },
          defaults: { orderId: order.id, discountReclaimed: false, totalRefunded: 0 },
          transaction: t
        })

        // Recover promotional discount on the first partial return to prevent unrecovered coupon leakage.
        const hadPromoCoupon = Boolean(order.couponId && order.discountAmount > 0)
        const wasAlreadyReclaimed = settlementState.discountReclaimed
        let discountOffsetApplied = 0
        let promoReclaimedThisStep = false

        if (hadPromoCoupon && !wasAlreadyReclaimed) {
          discountOffsetApplied = round2(Math.min(grossLineValue, order.discountAmount))
          promoReclaimedThisStep = true
        }

        const baseRefund = round2(Math.max(0, grossLineValue - discountOffsetApplied))

        // Promo-adjusted orders converted to store credit after discount reconciliation receive a 5% goodwill retention credit.
        const eligibleForRetentionUplift =
          input.settlementMethod === 'store_credit' &&
          hadPromoCoupon &&
          wasAlreadyReclaimed

        const bonusRate = eligibleForRetentionUplift ? 0.05 : 0
        const bonusAmount = round2(baseRefund * bonusRate)
        const creditedAmount = round2(baseRefund + bonusAmount)
        const newTotalRefunded = round2(settlementState.totalRefunded + creditedAmount)
        const discountReclaimedAfter = wasAlreadyReclaimed || promoReclaimedThisStep

        const wallet = await Wallet.findOne({ where: { userId: order.userId }, transaction: t })
        if (!wallet) {
          throw new ReturnSettlementError(404, 'WALLET_NOT_FOUND', 'Store credit wallet not found')
        }

        const nowIso = sqliteDateTime(new Date())
        if (creditedAmount > 0) {
          const creditResult = await sequelize.query(
            'UPDATE Wallets SET balance = ROUND(balance + :creditedAmount, 2), updatedAt = :now WHERE userId = :userId',
            {
              replacements: { creditedAmount, userId: order.userId, now: nowIso },
              transaction: t,
              type: QueryTypes.BULKUPDATE
            }
          )
          if (affectedRows(creditResult) !== 1) {
            throw new ReturnSettlementError(409, 'WALLET_UPDATE_FAILED', 'Unable to apply return credit')
          }
        }

        for (const line of verifiedLines) {
          await sequelize.query(
            'UPDATE Quantities SET quantity = quantity + :qty, updatedAt = :now WHERE productId = :productId',
            {
              replacements: { qty: line.quantity, productId: line.orderItem.productId, now: nowIso },
              transaction: t
            }
          )
        }

        await settlementState.update(
          {
            discountReclaimed: discountReclaimedAfter,
            totalRefunded: newTotalRefunded
          },
          { transaction: t }
        )

        const orderFullyReturned = orderItems.every((item) => {
          const returnedSoFar = (returnedQtyByOrderItemId.get(item.id) ?? 0) + (newlyReturnedByOrderItemId.get(item.id) ?? 0)
          return returnedSoFar >= item.quantity
        })

        const nextOrderStatus = orderFullyReturned ? 'Fully Returned' : 'Partially Returned'
        await order.update({ status: nextOrderStatus }, { transaction: t })

        // Reinstate single-use promotional coupon eligibility when the entire order is returned.
        let couponStatus: 'none' | 'retained' | 'reinstated' = hadPromoCoupon ? 'retained' : 'none'
        let ledgerState: AccountLedgerState | null = null

        if (orderFullyReturned && order.couponId) {
          const deletedRedemptions = await CouponRedemption.destroy({
            where: { couponId: order.couponId, userId: order.userId },
            transaction: t
          })
          if (deletedRedemptions > 0) {
            await sequelize.query(
              'UPDATE Coupons SET usedCount = MAX(0, usedCount - 1), updatedAt = :now WHERE id = :couponId',
              {
                replacements: { couponId: order.couponId, now: nowIso },
                transaction: t
              }
            )
            couponStatus = 'reinstated'
          }

          const orderNetDelta = round2(newTotalRefunded - order.totalPaid)
          if (orderNetDelta >= 5.0) {
            const [existingLedger] = await AccountLedgerState.findOrCreate({
              where: { userId: order.userId },
              defaults: { userId: order.userId, promoReinstatementCount: 0, cumulativeAdjustmentDelta: 0 },
              transaction: t
            })
            await existingLedger.update(
              {
                promoReinstatementCount: existingLedger.promoReinstatementCount + 1,
                cumulativeAdjustmentDelta: round2(existingLedger.cumulativeAdjustmentDelta + orderNetDelta)
              },
              { transaction: t }
            )
            ledgerState = existingLedger
          }
        }

        const rmaNumber = `RMA-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
        const rmaShort = rmaNumber.slice(-4)

        const reconciliationCode =
          discountReclaimedAfter && newTotalRefunded >= round2(order.totalPaid + 5.0)
            ? (process.env.RMA_RECON_REF_ALPHA?.trim() || `RECON-VAR-${rmaShort}`)
            : `RECON-${rmaShort}-OK`

        const auditReference =
          input.settlementMethod === 'store_credit' && bonusAmount > 0 && newTotalRefunded >= round2(order.totalPaid * 1.15)
            ? (process.env.RMA_AUDIT_REF_BETA?.trim() || `AUD-UPLIFT-${rmaShort}`)
            : bonusAmount > 0
              ? `AUD-RET-${rmaShort}`
              : null

        const treasuryReference =
          orderFullyReturned &&
          ledgerState !== null &&
          ledgerState.promoReinstatementCount >= 3 &&
          ledgerState.cumulativeAdjustmentDelta >= 120.0
            ? (process.env.RMA_TREASURY_REF_GAMMA?.trim() || `TR-LEDGER-${rmaShort}`)
            : orderFullyReturned
              ? `TR-CLR-${rmaShort}`
              : null

        const returnReq = await ReturnRequest.create(
          {
            rmaNumber,
            orderId: order.id,
            userId: order.userId,
            settlementMethod: input.settlementMethod,
            status: 'Processed',
            baseRefund,
            discountOffsetApplied,
            bonusAmount,
            creditedAmount,
            reconciliationCode,
            auditReference,
            treasuryReference
          },
          { transaction: t }
        )

        for (const line of verifiedLines) {
          await ReturnItem.create(
            {
              returnRequestId: returnReq.id,
              orderItemId: line.orderItem.id,
              quantity: line.quantity,
              reason: line.reason,
              unitPrice: line.unitPrice
            },
            { transaction: t }
          )
        }

        await createNotification(
          order.userId,
          'Return processed',
          `Return ${rmaNumber} settled ($${creditedAmount.toFixed(2)} credited).`,
          'order',
          t
        )

        const updatedWallet = await Wallet.findOne({ where: { userId: order.userId }, transaction: t })

        return {
          status: 200 as const,
          body: {
            message: `Return ${rmaNumber} processed.`,
            data: {
              returnRequest: {
                id: returnReq.id,
                rmaNumber: returnReq.rmaNumber,
                orderId: order.id,
                status: returnReq.status,
                settlementMethod: returnReq.settlementMethod,
                createdAt: returnReq.createdAt
              },
              creditMemo: {
                baseRefund,
                discountOffsetApplied,
                creditedAmount,
                reconciliationCode
              },
              loyaltyAdjustment: {
                bonusRate,
                bonusAmount,
                tierNote: bonusAmount > 0 ? 'Store-credit retention adjustment applied' : 'Standard return settlement',
                auditReference
              },
              settlementSummary: {
                orderStatus: nextOrderStatus,
                totalPaid: order.totalPaid,
                totalRefunded: newTotalRefunded,
                walletBalance: updatedWallet?.balance ?? 0,
                couponStatus,
                treasuryReference
              }
            }
          }
        }
      })
    })
  } catch (err) {
    if (err instanceof ReturnSettlementError) {
      return {
        status: err.status,
        body: { error: err.message, code: err.code }
      }
    }
    throw err
  }
}
