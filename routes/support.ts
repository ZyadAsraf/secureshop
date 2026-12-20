import crypto from 'node:crypto'
import { Router } from 'express'
import { z } from 'zod'
import type { Transaction } from 'sequelize'
import { Order, SupportMessage, SupportTicket, User, sequelize } from '../models'
import { createNotification } from '../lib/notifications'
import { sanitizePlainText } from '../lib/security'
import { requireAuth } from '../middleware/auth'
import { sensitiveActionLimiter } from '../middleware/rateLimit'
import { validateBody, validateParams } from '../middleware/validate'

const router = Router()
const ticketIdSchema = z.object({ id: z.coerce.number().int().positive() }).strict()
const ticketBodySchema = z.object({
  subject: z.string().trim().min(3).max(160),
  category: z.enum(['order', 'account', 'product', 'payment', 'other']),
  orderId: z.number().int().positive().nullable().optional(),
  body: z.string().trim().min(1).max(4000)
}).strict()
const messageBodySchema = z.object({ body: z.string().trim().min(1).max(4000) }).strict()

function ticketNumber (): string {
  return `CB-${crypto.randomBytes(5).toString('hex').toUpperCase()}`
}

function ticketDto (ticket: SupportTicket) {
  return {
    id: ticket.id,
    ticketNumber: ticket.ticketNumber,
    userId: ticket.userId,
    subject: ticket.subject,
    category: ticket.category,
    status: ticket.status,
    orderId: ticket.orderId,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt
  }
}

function messageDto (message: SupportMessage & { sender?: User }, includeSenderId = false) {
  return {
    id: message.id,
    ticketId: message.ticketId,
    ...(includeSenderId ? { senderUserId: message.senderUserId } : {}),
    senderRole: message.senderRole,
    senderName: message.sender?.name ?? (message.senderRole === 'admin' ? 'CircuitBay Support' : 'Customer'),
    body: message.body,
    createdAt: message.createdAt
  }
}

async function notifyAdmins (title: string, message: string, transaction: Transaction): Promise<void> {
  const admins = await User.findAll({ where: { role: 'admin', isActive: true }, attributes: ['id'], transaction })
  for (const admin of admins) await createNotification(admin.id, title, message, 'support', transaction)
}

router.get('/rest/support/tickets', requireAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    const tickets = await SupportTicket.findAll({
      where: { userId: req.user!.id },
      attributes: ['id', 'ticketNumber', 'userId', 'subject', 'category', 'status', 'orderId', 'createdAt', 'updatedAt'],
      order: [['updatedAt', 'DESC'], ['id', 'DESC']],
      limit: 100
    })
    res.json({ data: tickets.map(ticketDto) })
  } catch (err) { next(err) }
})

router.get('/rest/support/tickets/:id', requireAuth, validateParams(ticketIdSchema), async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    const { id } = req.params as unknown as z.infer<typeof ticketIdSchema>
    const ticket = await SupportTicket.findByPk(id)
    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found', code: 'NOT_FOUND' })
      return
    }
    if (ticket.userId !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: cannot view another user support ticket', code: 'FORBIDDEN' })
      return
    }
    const messages = await SupportMessage.findAll({
      where: { ticketId: ticket.id },
      include: [{ model: User, as: 'sender', attributes: ['name'] }],
      order: [['createdAt', 'ASC'], ['id', 'ASC']]
    })
    const isAdmin = req.user!.role === 'admin'
    res.json({ data: { ...ticketDto(ticket), messages: messages.map((message) => messageDto(message as SupportMessage & { sender?: User }, isAdmin)) } })
  } catch (err) { next(err) }
})

router.post('/rest/support/tickets', requireAuth, sensitiveActionLimiter, validateBody(ticketBodySchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof ticketBodySchema>
    const subject = sanitizePlainText(body.subject) || 'Support request'
    const message = sanitizePlainText(body.body)
    if (!message) {
      res.status(400).json({ error: 'Ticket subject and message are required', code: 'VALIDATION_ERROR' })
      return
    }
    if (body.orderId !== undefined && body.orderId !== null) {
      const order = await Order.findOne({ where: { id: body.orderId, userId: req.user!.id } })
      if (!order) {
        res.status(404).json({ error: 'Order not found', code: 'NOT_FOUND' })
        return
      }
    }
    const openCount = await SupportTicket.count({ where: { userId: req.user!.id, status: ['open', 'pending'] } })
    if (openCount >= 20) {
      res.status(409).json({ error: 'Maximum open support tickets reached', code: 'TICKET_LIMIT_REACHED' })
      return
    }
    const ticket = await sequelize.transaction(async (transaction) => {
      const created = await SupportTicket.create({
        ticketNumber: ticketNumber(),
        userId: req.user!.id,
        subject,
        category: body.category,
        status: 'open',
        orderId: body.orderId ?? null
      }, { transaction })
      await SupportMessage.create({
        ticketId: created.id,
        senderUserId: req.user!.id,
        senderRole: req.user!.role === 'admin' ? 'admin' : 'customer',
        body: message
      }, { transaction })
      await notifyAdmins('New support ticket', `${created.ticketNumber}: ${created.subject}`, transaction)
      return created
    })
    res.status(201).json({ data: ticketDto(ticket), message: 'Support ticket created.' })
  } catch (err) { next(err) }
})

router.post('/rest/support/tickets/:id/messages', requireAuth, sensitiveActionLimiter, validateParams(ticketIdSchema), validateBody(messageBodySchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof ticketIdSchema>
    const body = req.body as z.infer<typeof messageBodySchema>
    const cleanBody = sanitizePlainText(body.body)
    if (!cleanBody) {
      res.status(400).json({ error: 'Message cannot be empty after sanitization', code: 'VALIDATION_ERROR' })
      return
    }
    const ticket = await SupportTicket.findByPk(id)
    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found', code: 'NOT_FOUND' })
      return
    }
    if (ticket.userId !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: cannot reply to another user support ticket', code: 'FORBIDDEN' })
      return
    }
    const senderRole = req.user!.role === 'admin' ? 'admin' : 'customer'
    if (ticket.status === 'closed' && senderRole !== 'admin') {
      res.status(409).json({ error: 'This support ticket is closed', code: 'TICKET_CLOSED' })
      return
    }
    const message = await sequelize.transaction(async (transaction) => {
      const created = await SupportMessage.create({
        ticketId: ticket.id,
        senderUserId: req.user!.id,
        senderRole,
        body: cleanBody
      }, { transaction })
      await ticket.update({ status: senderRole === 'admin' ? 'pending' : 'open' }, { transaction })
      if (senderRole === 'admin') {
        await createNotification(ticket.userId, 'Support replied', `There is a new reply on ${ticket.ticketNumber}.`, 'support', transaction)
      } else {
        await notifyAdmins('Customer replied', `There is a new reply on ${ticket.ticketNumber}.`, transaction)
      }
      return created
    })
    res.status(201).json({ data: messageDto(message, senderRole === 'admin'), message: 'Reply sent.' })
  } catch (err) { next(err) }
})

export default router
