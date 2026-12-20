import rateLimit from 'express-rate-limit'

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => Number(process.env.AUTH_RATE_LIMIT_MAX || 5),
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.', code: 'RATE_LIMITED' }
})

export const sensitiveActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => Number(process.env.ACTION_RATE_LIMIT_MAX || 30),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.', code: 'RATE_LIMITED' }
})

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => Number(process.env.API_RATE_LIMIT_MAX || 300),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many API requests. Please try again later.', code: 'RATE_LIMITED' }
})

export const checkoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => Number(process.env.CHECKOUT_RATE_LIMIT_MAX || 60),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many checkout requests. Please try again later.', code: 'RATE_LIMITED' }
})

export const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => Number(process.env.ADMIN_RATE_LIMIT_MAX || 120),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many admin requests. Please slow down.', code: 'RATE_LIMITED' }
})

export const newsletterLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => Number(process.env.NEWSLETTER_RATE_LIMIT_MAX || 10),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many newsletter subscription attempts. Please try again later.', code: 'RATE_LIMITED' }
})

export const rmaLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: () => Number(process.env.RMA_RATE_LIMIT_MAX || 60),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many return requests. Please try again later.', code: 'RATE_LIMITED' }
})
