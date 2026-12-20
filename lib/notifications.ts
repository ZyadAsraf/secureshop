import { Notification } from '../models'
import type { Transaction } from 'sequelize'
import { sanitizePlainText } from './security'

export type NotificationType = 'order' | 'security' | 'promo' | 'support'

export async function createNotification (userId: number, title: string, message: string, type: NotificationType, transaction?: Transaction): Promise<void> {
  const cleanTitle = sanitizePlainText(title).slice(0, 120)
  const cleanMessage = sanitizePlainText(message).slice(0, 500)
  if (!cleanTitle || !cleanMessage) return
  await Notification.create({ userId, title: cleanTitle, message: cleanMessage, type, isRead: false }, { transaction })
}
