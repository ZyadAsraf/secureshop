import type { NextFunction, Request, Response } from 'express'
import { RevokedToken, User } from '../models'
import { verifyJwt } from '../lib/security'

export interface AuthenticatedUser {
  id: number
  email: string
  role: 'customer' | 'admin'
  name: string
  jti: string
  exp: number
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser
    }
  }
}

/**
 * Verifies the HttpOnly JWT cookie, pins HS256 algorithm, checks RevokedToken
 * blocklist (CWE-613), and confirms active/verified account state.
 */
export async function requireAuth (req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.jwt
    if (typeof token !== 'string' || !token) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' })
      return
    }

    const payload = verifyJwt(token)
    const revoked = await RevokedToken.findByPk(payload.jti)
    if (revoked) {
      res.status(401).json({ error: 'Session has been revoked', code: 'TOKEN_REVOKED' })
      return
    }

    const user = await User.findByPk(payload.sub)
    if (!user || !user.isActive || !user.isVerified) {
      res.status(401).json({ error: 'Account inactive or unverified', code: 'UNAUTHORIZED' })
      return
    }
    if ((payload.tv ?? 0) !== user.tokenVersion) {
      res.status(401).json({ error: 'Session has been revoked', code: 'TOKEN_REVOKED' })
      return
    }

    req.user = {
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
      jti: payload.jti,
      exp: payload.exp ?? Math.floor(Date.now() / 1000) + 1800
    }
    next()
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token', code: 'INVALID_TOKEN' })
  }
}
