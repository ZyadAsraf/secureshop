import type { NextFunction, Request, Response } from 'express'

/**
 * Server-side Role-Based Access Control (RBAC) guard (CWE-862).
 */
export function requireRole (role: 'admin' | 'customer') {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' })
      return
    }
    if (req.user.role !== role) {
      res.status(403).json({ error: 'Forbidden: insufficient privileges', code: 'FORBIDDEN' })
      return
    }
    next()
  }
}
