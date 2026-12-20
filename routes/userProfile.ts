import { Router } from 'express'
import { z } from 'zod'
import { RevokedToken, User, Wallet } from '../models'
import { sanitizePlainText, verifyJwt } from '../lib/security'
import { requireAuth } from '../middleware/auth'
import { sensitiveActionLimiter } from '../middleware/rateLimit'
import { validateBody } from '../middleware/validate'

const router = Router()

const updateProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80)
}).strict()

router.get('/rest/user/session', async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    const token = req.cookies?.jwt
    if (typeof token !== 'string' || !token) {
      res.json({ data: null })
      return
    }

    let payload
    try {
      payload = verifyJwt(token)
    } catch {
      res.clearCookie('jwt', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' })
      res.json({ data: null })
      return
    }

    const revoked = await RevokedToken.findByPk(payload.jti)
    const user = revoked ? null : await User.findByPk(payload.sub)
    if (!user || !user.isActive || !user.isVerified || (payload.tv ?? 0) !== user.tokenVersion) {
      res.clearCookie('jwt', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' })
      res.json({ data: null })
      return
    }

    const wallet = await Wallet.findOne({ where: { userId: user.id } })
    res.json({
      data: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isVerified: user.isVerified,
        avatarUrl: user.avatarUrl,
        walletBalance: wallet?.balance ?? 0
      }
    })
  } catch (err) {
    next(err)
  }
})

/**
 * E14: User Profile (JSON REST API replacing Pug SSTI CWE-1336).
 */
router.get('/rest/user/profile', requireAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store')
    const user = await User.findByPk(req.user!.id)
    const wallet = await Wallet.findOne({ where: { userId: req.user!.id } })
    if (!user) {
      res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' })
      return
    }
    res.json({
      data: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isVerified: user.isVerified,
        avatarUrl: user.avatarUrl,
        walletBalance: wallet?.balance ?? 0
      }
    })
  } catch (err) {
    next(err)
  }
})

router.put('/rest/user/profile', requireAuth, sensitiveActionLimiter, validateBody(updateProfileSchema), async (req, res, next) => {
  try {
    const { name } = req.body as z.infer<typeof updateProfileSchema>
    const cleanName = sanitizePlainText(name)
    if (cleanName.length < 2) {
      res.status(400).json({ error: 'Name must contain at least 2 valid characters', code: 'VALIDATION_ERROR' })
      return
    }

    const user = await User.findByPk(req.user!.id)
    if (!user) {
      res.status(404).json({ error: 'User not found', code: 'NOT_FOUND' })
      return
    }
    await user.update({ name: cleanName })

    res.json({
      message: 'Profile updated successfully',
      data: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        avatarUrl: user.avatarUrl
      }
    })
  } catch (err) {
    next(err)
  }
})

export default router
