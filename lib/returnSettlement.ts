/**
 * Temporary return-settlement boundary owned by the Team Lead.
 * Keep this signature stable; do not add refund or wallet math here.
 */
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

export interface ReturnSettlementOutcome {
  status: 501
  body: {
    error: string
    code: 'NOT_IMPLEMENTED'
  }
}

export async function processReturnSettlement (_input: ReturnSettlementInput): Promise<ReturnSettlementOutcome> {
  return {
    status: 501,
    body: {
      error: 'Returns are not available yet.',
      code: 'NOT_IMPLEMENTED'
    }
  }
}