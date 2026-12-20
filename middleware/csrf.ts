import crypto from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Issues a cryptographically random CSRF token cookie (double-submit pattern).
 */
export function issueCsrfToken (_req: Request, res: Response): void {
  const token = crypto.randomBytes(32).toString('hex')
  res.cookie('csrf_token', token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/'
  })
  res.json({ csrfToken: token })
}

/**
 * Enforces double-submit X-CSRF-Token header + Origin/Referer check on all
 * state-changing HTTP methods (CWE-352).
 */
export function csrfProtection (req: Request, res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    next()
    return
  }

  const allowedOrigins = new Set(
    (process.env.CORS_ORIGIN || 'http://localhost:3000')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean)
  )
  const origin = req.headers.origin
  if (typeof origin === 'string') {
    if (!allowedOrigins.has(origin)) {
      res.status(403).json({ error: 'Invalid request origin', code: 'CSRF_ORIGIN_MISMATCH' })
      return
    }
  } else if (typeof req.headers.referer === 'string') {
    try {
      const refererOrigin = new URL(req.headers.referer).origin
      if (!allowedOrigins.has(refererOrigin)) {
        res.status(403).json({ error: 'Invalid request origin', code: 'CSRF_ORIGIN_MISMATCH' })
        return
      }
    } catch {
      res.status(403).json({ error: 'Invalid request origin', code: 'CSRF_ORIGIN_MISMATCH' })
      return
    }
  }

  const cookieToken = req.cookies?.csrf_token
  const headerToken = req.headers['x-csrf-token']
  if (
    typeof cookieToken !== 'string' ||
    typeof headerToken !== 'string' ||
    cookieToken.length < 32 ||
    cookieToken.length !== headerToken.length
  ) {
    res.status(403).json({ error: 'Invalid CSRF token', code: 'INVALID_CSRF_TOKEN' })
    return
  }

  const a = Buffer.from(cookieToken, 'utf8')
  const b = Buffer.from(headerToken, 'utf8')
  if (!crypto.timingSafeEqual(a, b)) {
    res.status(403).json({ error: 'Invalid CSRF token', code: 'INVALID_CSRF_TOKEN' })
    return
  }

  next()
}
