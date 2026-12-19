import { Router } from 'express'
import { z } from 'zod'
import { validateQuery } from '../middleware/validate'

const router = Router()

const ALLOWED_REDIRECT_PATHS = new Set([
  '/',
  '/catalogue',
  '/cart',
  '/account',
  '/orders'
])

const redirectQuerySchema = z.object({
  to: z.string().trim().min(1).max(120)
}).strict()

/**
 * E16: GET /redirect
 * Replaces substring allowlist bypass (CWE-601) with exact internal relative-path allowlist.
 */
router.get('/redirect', validateQuery(redirectQuerySchema), (req, res) => {
  const { to } = req.query as unknown as z.infer<typeof redirectQuerySchema>
  if (!ALLOWED_REDIRECT_PATHS.has(to)) {
    res.status(400).json({ error: 'Redirect target is not in the allowed internal path list', code: 'INVALID_REDIRECT' })
    return
  }
  res.redirect(302, to)
})

export default router
