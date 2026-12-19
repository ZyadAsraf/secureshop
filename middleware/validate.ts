import type { NextFunction, Request, Response } from 'express'
import { type ZodSchema } from 'zod'

/**
 * Validates JSON body with strict Zod schema (rejecting extra fields & wrong types).
 */
export function validateBody<T> (schema: ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body)
    if (!result.success) {
      res.status(400).json({
        error: result.error.issues[0]?.message || 'Invalid request payload',
        code: 'VALIDATION_ERROR'
      })
      return
    }
    req.body = result.data
    next()
  }
}

export function validateQuery<T> (schema: ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query)
    if (!result.success) {
      res.status(400).json({
        error: result.error.issues[0]?.message || 'Invalid query parameters',
        code: 'VALIDATION_ERROR'
      })
      return
    }
    req.query = result.data as unknown as Request['query']
    next()
  }
}

export function validateParams<T> (schema: ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.params)
    if (!result.success) {
      res.status(400).json({
        error: result.error.issues[0]?.message || 'Invalid URL parameter',
        code: 'VALIDATION_ERROR'
      })
      return
    }
    req.params = result.data as unknown as Request['params']
    next()
  }
}
