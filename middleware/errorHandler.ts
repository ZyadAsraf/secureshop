import type { NextFunction, Request, Response } from 'express'
import multer from 'multer'

/**
 * Centralized error handler preventing Express stack trace or SQL leaks (CWE-209).
 */
export function errorHandler (err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Malformed JSON request body', code: 'INVALID_JSON' })
    return
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'Uploaded file exceeds the 2 MB limit', code: 'FILE_TOO_LARGE' })
      return
    }
    res.status(400).json({ error: 'Invalid file upload request', code: 'UPLOAD_ERROR' })
    return
  }

  if (typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'Uploaded file exceeds the 2 MB limit', code: 'FILE_TOO_LARGE' })
    return
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error('[SecureShop Error]', err instanceof Error ? err.message : 'Unknown error')
  }

  res.status(500).json({ error: 'An internal server error occurred', code: 'INTERNAL_ERROR' })
}
