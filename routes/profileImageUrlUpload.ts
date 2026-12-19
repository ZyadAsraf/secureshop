import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth'
import { validateBody } from '../middleware/validate'

const router = Router()

const avatarUrlSchema = z.object({
  imageUrl: z.string().trim().min(1).max(500)
}).strict()

/**
 * T11: Remote avatar URL fetching disabled to eliminate SSRF (CWE-918).
 * Users must upload validated images via POST /rest/file-upload.
 */
router.post('/rest/user/avatar-url', requireAuth, validateBody(avatarUrlSchema), (_req, res) => {
  res.status(400).json({
    error: 'Remote avatar URL fetching is disabled for security (SSRF protection). Please upload an image file instead.',
    code: 'SSRF_BLOCKED'
  })
})

export default router
