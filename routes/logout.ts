import { Router } from 'express'
import { RevokedToken } from '../models'
import { requireAuth } from '../middleware/auth'

const router = Router()

/**
 * E04: POST /rest/user/logout
 * Records token jti in RevokedTokens (CWE-613) and clears HttpOnly cookie.
 */
router.post('/rest/user/logout', requireAuth, async (req, res, next) => {
  try {
    if (req.user) {
      await RevokedToken.upsert({
        jti: req.user.jti,
        userId: req.user.id,
        expiresAt: new Date(req.user.exp * 1000)
      })
    }
    res.clearCookie('jwt', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/'
    })
    res.json({ message: 'Logged out successfully' })
  } catch (err) {
    next(err)
  }
})

export default router
