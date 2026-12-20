import 'dotenv/config'
import path from 'node:path'
import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'

import { initDatabase } from './models'
import { csrfProtection, issueCsrfToken } from './middleware/csrf'
import { apiLimiter } from './middleware/rateLimit'
import { errorHandler } from './middleware/errorHandler'

import registerRoutes from './routes/register'
import loginRoutes from './routes/login'
import logoutRoutes from './routes/logout'
import resetPasswordRoutes from './routes/resetPassword'
import searchRoutes from './routes/search'
import reviewRoutes from './routes/showProductReviews'
import couponRoutes from './routes/coupon'
import basketRoutes from './routes/basket'
import basketItemRoutes from './routes/basketItems'
import newsletterRoutes from './routes/newsletter'
import orderRoutes from './routes/order'
import orderHistoryRoutes from './routes/orderHistory'
import userProfileRoutes from './routes/userProfile'
import fileUploadRoutes from './routes/fileUpload'
import profileImageUrlRoutes from './routes/profileImageUrlUpload'
import redirectRoutes from './routes/redirect'
import adminRoutes from './routes/admin'
import addressRoutes from './routes/addresses'
import wishlistRoutes from './routes/wishlist'
import loyaltyRoutes from './routes/loyalty'
import notificationsRoutes from './routes/notifications'
import supportRoutes from './routes/support'
import invoiceRoutes from './routes/invoices'
import returnRoutes from './routes/returns'
import giftCardRoutes from './routes/giftCards'

export function createApp () {
  const app = express()

  // Disable X-Powered-By header (CWE-200)
  app.disable('x-powered-by')
  // Trust first reverse proxy hop (e.g. ngrok) for accurate client IP & HTTPS detection
  app.set('trust proxy', 1)

  // 1. Security Headers via Helmet (CWE-16 / CWE-79 / Clickjacking)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"]
        }
      },
      frameguard: { action: 'deny' },
      noSniff: true
    })
  )

  // 2. Strict CORS Allowlist (comma-separated origins via CORS_ORIGIN)
  const allowedOrigins = new Set(
    (process.env.CORS_ORIGIN || 'http://localhost:3000')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean)
  )
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true)
        } else {
          callback(null, false)
        }
      },
      credentials: true
    })
  )

  // 3. Body & Cookie Parsing
  app.use(express.json({ limit: '100kb' }))
  app.use(cookieParser(process.env.COOKIE_SECRET || undefined))

  // 4. Removed OWASP Juice Shop CTF / Debug Routes (T12 CWE-200)
  const blockedLegacyPaths = ['/ftp', '/encryptionkeys', '/metrics', '/score-board', '/b2b/v2/orders', '/api-docs', '/.env', '/.git', '/swagger', '/graphql', '/debug']
  for (const blockedPath of blockedLegacyPaths) {
    app.all(blockedPath, (_req, res) => {
      res.status(404).json({ error: 'Endpoint not found', code: 'NOT_FOUND' })
    })
    app.all(`${blockedPath}/*`, (_req, res) => {
      res.status(404).json({ error: 'Endpoint not found', code: 'NOT_FOUND' })
    })
  }

  // 5. CSRF Token Issuance, API Rate Limit & Global CSRF Protection (CWE-352)
  app.use(['/api', '/rest'], apiLimiter)
  app.get('/rest/csrf-token', issueCsrfToken)
  app.use(csrfProtection)

  // 6. Hardened Application Routes (E01 - E19)
  app.use(registerRoutes)
  app.use(loginRoutes)
  app.use(logoutRoutes)
  app.use(resetPasswordRoutes)
  app.use(searchRoutes)
  app.use(reviewRoutes)
  app.use(couponRoutes)
  app.use(basketRoutes)
  app.use(basketItemRoutes)
  app.use(newsletterRoutes)
  app.use(orderRoutes)
  app.use(orderHistoryRoutes)
  app.use(userProfileRoutes)
  app.use(fileUploadRoutes)
  app.use(profileImageUrlRoutes)
  app.use(redirectRoutes)
  app.use(adminRoutes)
  app.use(addressRoutes)
  app.use(wishlistRoutes)
  app.use(loyaltyRoutes)
  app.use(notificationsRoutes)
  app.use(supportRoutes)
  app.use(invoiceRoutes)
  app.use(returnRoutes)
  app.use(giftCardRoutes)

  // 7. Static Frontend SPA Assets
  const frontendDir = path.resolve(process.cwd(), 'frontend', 'public')
  app.use(express.static(frontendDir))

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'SecureShop' })
  })

  // API 404 fallback
  app.all(['/api/*', '/rest/*'], (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found', code: 'NOT_FOUND' })
  })

  // 8. Centralized Safe Error Handler (CWE-209)
  app.use(errorHandler)

  return app
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000)
  initDatabase(false)
    .then(() => {
      const app = createApp()
      app.listen(port, () => {
        console.log(`SecureShop listening on http://localhost:${port}`)
      })
    })
    .catch((err) => {
      console.error('Failed to start SecureShop:', err)
      process.exit(1)
    })
}
