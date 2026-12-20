import { Router } from 'express'
import { z } from 'zod'
import { Notification } from '../models'
import { requireAuth } from '../middleware/auth'
import { sensitiveActionLimiter } from '../middleware/rateLimit'
import { validateParams } from '../middleware/validate'

const router = Router()
const idSchema = z.object({ id: z.coerce.number().int().positive() }).strict()

router.get('/rest/notifications', requireAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    const userId = req.user!.id
    const [notifications, unreadCount] = await Promise.all([
      Notification.findAll({
        where: { userId },
        attributes: ['id', 'title', 'message', 'type', 'isRead', 'createdAt'],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit: 50
      }),
      Notification.count({ where: { userId, isRead: false } })
    ])
    res.json({ data: notifications, unreadCount })
  } catch (err) { next(err) }
})

router.patch('/rest/notifications/:id/read', requireAuth, sensitiveActionLimiter, validateParams(idSchema), async (req, res, next) => {
  try {
    const { id } = req.params as unknown as z.infer<typeof idSchema>
    const notification = await Notification.findByPk(id)
    if (!notification) {
      res.status(404).json({ error: 'Notification not found', code: 'NOT_FOUND' })
      return
    }
    if (notification.userId !== req.user!.id) {
      res.status(403).json({ error: 'Forbidden: cannot update another user notification', code: 'FORBIDDEN' })
      return
    }
    await notification.update({ isRead: true })
    res.json({ message: 'Notification marked as read.' })
  } catch (err) { next(err) }
})

router.post('/rest/notifications/read-all', requireAuth, sensitiveActionLimiter, async (req, res, next) => {
  try {
    await Notification.update({ isRead: true }, { where: { userId: req.user!.id, isRead: false } })
    res.json({ message: 'All notifications marked as read.' })
  } catch (err) { next(err) }
})

export default router
