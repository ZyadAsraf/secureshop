import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import sanitizeHtml from 'sanitize-html'

export interface JwtUserPayload {
  sub: number
  email: string
  role: 'customer' | 'admin'
  jti: string
  tv?: number
  iat?: number
  exp?: number
}

/**
 * Only return out-of-band tokens (email verification, password reset, newsletter coupon)
 * in JSON responses during automated tests or explicit local opt-in outside production.
 */
export function shouldExposeDevTokens (): boolean {
  return (
    process.env.DEV_MAIL_MODE === 'console' &&
    (process.env.NODE_ENV === 'test' ||
      (process.env.NODE_ENV !== 'production' && process.env.EXPOSE_DEV_TOKENS === 'true'))
  )
}

const BCRYPT_ROUNDS = process.env.NODE_ENV === 'test' ? 8 : 12
const JWT_EXPIRES_IN_SECONDS = 30 * 60 // 30 minutes

function getJwtSecret (): string {
  const secret = process.env.JWT_SECRET
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET must be configured with at least 32 characters')
  }
  return secret
}

/**
 * Hash a plaintext password using bcrypt with per-user random salt.
 * Replaces OWASP Juice Shop's insecure unsalted MD5 hashing (CWE-916).
 */
export async function hashPassword (plainPassword: string): Promise<string> {
  return await bcrypt.hash(plainPassword, BCRYPT_ROUNDS)
}

/**
 * Verify a plaintext password against a stored bcrypt hash.
 */
export async function verifyPassword (plainPassword: string, passwordHash: string): Promise<boolean> {
  return await bcrypt.compare(plainPassword, passwordHash)
}

/**
 * Sign a short-lived HS256 JWT with a unique jti for revocation support.
 */
export function signJwt (user: { id: number, email: string, role: 'customer' | 'admin', tokenVersion?: number }): {
  token: string
  jti: string
  expiresAt: Date
} {
  const jti = crypto.randomUUID()
  const expiresAt = new Date(Date.now() + JWT_EXPIRES_IN_SECONDS * 1000)
  const token = jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      jti,
      tv: user.tokenVersion ?? 0
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: JWT_EXPIRES_IN_SECONDS
    }
  )
  return { token, jti, expiresAt }
}

/**
 * Verify a JWT while pinning the allowed algorithm to HS256 to prevent
 * alg:none and RS256-to-HS256 key confusion attacks (CWE-345).
 */
export function verifyJwt (token: string): JwtUserPayload {
  const decoded = jwt.verify(token, getJwtSecret(), {
    algorithms: ['HS256']
  })
  if (typeof decoded !== 'object' || decoded === null) {
    throw new Error('Invalid token payload')
  }
  const payload = decoded as unknown as JwtUserPayload
  if (
    typeof payload.sub !== 'number' ||
    typeof payload.email !== 'string' ||
    (payload.role !== 'customer' && payload.role !== 'admin') ||
    typeof payload.jti !== 'string' ||
    (payload.tv !== undefined && (typeof payload.tv !== 'number' || !Number.isInteger(payload.tv) || payload.tv < 0))
  ) {
    throw new Error('Malformed token claims')
  }
  return payload
}

/**
 * Generate a cryptographically random URL-safe hex token.
 */
export function generateRandomToken (byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('hex')
}

/**
 * Compute SHA-256 hex digest for high-entropy confirmation/reset tokens.
 */
export function sha256 (value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex')
}

/**
 * Generate an unguessable 12-character coupon code (SS-XXXX-XXXX) using CSPRNG.
 * Replaces OWASP Juice Shop's forgeable Z85 coupon encoder (CWE-330).
 */
export function generateCouponCode (): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.randomBytes(8)
  let chars = ''
  for (let i = 0; i < 8; i++) {
    chars += alphabet[bytes[i] % alphabet.length]
  }
  return `SS-${chars.slice(0, 4)}-${chars.slice(4, 8)}`
}

/**
 * Strip all HTML tags and attributes server-side to neutralize Stored XSS (CWE-79).
 */
export function sanitizePlainText (input: string): string {
  return sanitizeHtml(input, {
    allowedTags: [],
    allowedAttributes: {}
  }).trim()
}

/**
 * Escape LIKE wildcards so user-supplied % or _ are treated literally.
 */
export function escapeLikePattern (input: string): string {
  return input.replace(/[\\%_]/g, '\\$&')
}

/**
 * Validate binary magic bytes for allowed upload extensions (.jpg, .jpeg, .png, .pdf).
 * Prevents polyglot/spoofed extension uploads such as HTML or SVG renamed to .jpg (CWE-434).
 */
export function validateMagicBytes (buffer: Buffer, ext: string): boolean {
  const lower = ext.toLowerCase()
  if (lower === '.jpg' || lower === '.jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  }
  if (lower === '.png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    )
  }
  if (lower === '.pdf') {
    return buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF'
  }
  return false
}
