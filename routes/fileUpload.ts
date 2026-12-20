import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { Router } from 'express'
import multer from 'multer'
import { User } from '../models'
import { validateMagicBytes } from '../lib/security'
import { requireAuth } from '../middleware/auth'
import { sensitiveActionLimiter } from '../middleware/rateLimit'

const router = Router()

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads')
const ALLOWED_EXT_MIMES: Record<string, string[]> = {
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
  '.pdf': ['application/pdf']
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 } // 2 MB cap
})

/**
 * E15: POST /rest/file-upload & GET /assets/uploads/:filename
 * Enforces extension + MIME + magic-byte validation (CWE-434), rejects XML/XXE (CWE-611)
 * and SVG XSS, uses UUID filenames, and confines paths via path.resolve() (CWE-22).
 */
router.post('/rest/file-upload', requireAuth, sensitiveActionLimiter, upload.single('file'), async (req, res, next) => {
  try {
    const file = req.file
    if (!file) {
      res.status(400).json({ error: 'No file provided', code: 'VALIDATION_ERROR' })
      return
    }

    const ext = path.extname(file.originalname).toLowerCase()
    const allowedMimes = ALLOWED_EXT_MIMES[ext]
    if (!allowedMimes || !allowedMimes.includes(file.mimetype)) {
      res.status(400).json({
        error: 'Unsupported file type. Allowed formats: .jpg, .jpeg, .png, .pdf',
        code: 'UNSUPPORTED_FILE_TYPE'
      })
      return
    }

    if (!validateMagicBytes(file.buffer, ext)) {
      res.status(400).json({
        error: 'File content does not match its declared format',
        code: 'INVALID_FILE_SIGNATURE'
      })
      return
    }

    await fs.mkdir(UPLOADS_DIR, { recursive: true })
    const safeFilename = `${crypto.randomUUID()}${ext}`
    const targetPath = path.resolve(UPLOADS_DIR, safeFilename)
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload path', code: 'INVALID_PATH' })
      return
    }

    await fs.writeFile(targetPath, file.buffer)
    const publicUrl = `/assets/uploads/${safeFilename}`

    if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
      await User.update({ avatarUrl: publicUrl }, { where: { id: req.user!.id } })
    }

    res.status(201).json({
      message: 'File uploaded securely',
      filename: safeFilename,
      url: publicUrl
    })
  } catch (err) {
    next(err)
  }
})

router.get('/assets/uploads/:filename', async (req, res, next) => {
  try {
    const rawName = String(req.params.filename || '')
    if (!/^[a-f0-9-]{36}\.(jpg|jpeg|png|pdf)$/i.test(rawName)) {
      res.status(400).json({ error: 'Invalid filename', code: 'INVALID_FILENAME' })
      return
    }
    const resolved = path.resolve(UPLOADS_DIR, rawName)
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid path', code: 'INVALID_PATH' })
      return
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
    if (rawName.toLowerCase().endsWith('.pdf')) {
      res.setHeader('Content-Disposition', `attachment; filename="${rawName}"`)
    }
    res.sendFile(resolved, (err) => {
      if (err) {
        if (!res.headersSent) {
          res.status(404).json({ error: 'File not found', code: 'NOT_FOUND' })
        }
      }
    })
  } catch (err) {
    next(err)
  }
})

export default router
