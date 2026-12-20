process.env.NODE_ENV = 'test'
process.env.DB_STORAGE = 'data/secureshop.test.sqlite'
process.env.JWT_SECRET = 'test_jwt_secret_key_with_at_least_64_characters_for_hs256_signing_0001'
process.env.COOKIE_SECRET = 'test_cookie_secret_key_with_at_least_32_characters_0002'
process.env.CSRF_SECRET = 'test_csrf_secret_key_with_at_least_32_characters_0003'
process.env.CORS_ORIGIN = 'http://localhost:3000'
process.env.DEV_MAIL_MODE = 'console'
process.env.AUTH_RATE_LIMIT_MAX = '5'
process.env.ACTION_RATE_LIMIT_MAX = '1000'
process.env.API_RATE_LIMIT_MAX = '5000'
process.env.CHECKOUT_RATE_LIMIT_MAX = '1000'
process.env.ADMIN_RATE_LIMIT_MAX = '1000'
process.env.NEWSLETTER_RATE_LIMIT_MAX = '1000'
process.env.RMA_RATE_LIMIT_MAX = '1000'
process.env.GIFT_CARD_REDEEM_RATE_LIMIT_MAX = '100'

import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { createApp } from '../server'
import { seedDatabase } from '../scripts/seed'
import { AuditLog, Basket, BasketItem, Coupon, GiftCard, Notification, Order, OrderItem, OrderSettlementState, Product, Quantity, ReturnItem, ReturnRequest, SupportMessage, SupportTicket, User, Wallet, sequelize } from '../models'
import { signJwt } from '../lib/security'

class TestClient {
  baseUrl: string
  cookies = new Map<string, string>()

  constructor (baseUrl: string) {
    this.baseUrl = baseUrl
  }

  private captureCookies (res: Response): string[] {
    const rawSetCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : []
    for (const raw of rawSetCookies) {
      const [pair] = raw.split(';')
      const eq = pair.indexOf('=')
      if (eq > 0) {
        const name = pair.slice(0, eq).trim()
        const value = pair.slice(eq + 1).trim()
        if (!value) {
          this.cookies.delete(name)
        } else {
          this.cookies.set(name, value)
        }
      }
    }
    return rawSetCookies
  }

  cookieHeader (): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ')
  }

  async ensureCsrf (): Promise<string> {
    if (!this.cookies.has('csrf_token')) {
      const res = await fetch(`${this.baseUrl}/rest/csrf-token`, {
        headers: this.cookies.size ? { Cookie: this.cookieHeader() } : {}
      })
      this.captureCookies(res)
    }
    return this.cookies.get('csrf_token') ?? ''
  }

  async request (
    method: string,
    urlPath: string,
    opts: {
      json?: unknown
      body?: BodyInit
      headers?: Record<string, string>
      skipCsrf?: boolean
    } = {}
  ): Promise<{ status: number, data: Record<string, unknown>, headers: Headers, setCookies: string[] }> {
    const upper = method.toUpperCase()
    const headers: Record<string, string> = { ...(opts.headers || {}) }

    if (upper !== 'GET' && upper !== 'HEAD' && !opts.skipCsrf) {
      const csrf = await this.ensureCsrf()
      if (!('X-CSRF-Token' in headers)) {
        headers['X-CSRF-Token'] = csrf
      }
    }

    if (this.cookies.size && !('Cookie' in headers)) {
      headers.Cookie = this.cookieHeader()
    }

    let body = opts.body
    if (opts.json !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(opts.json)
    }

    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method: upper,
      headers,
      body,
      redirect: 'manual'
    })
    const setCookies = this.captureCookies(res)
    const text = await res.text()
    let data: Record<string, unknown> = {}
    try {
      data = JSON.parse(text) as Record<string, unknown>
    } catch {
      data = { raw: text }
    }
    return { status: res.status, data, headers: res.headers, setCookies }
  }
}

async function requestWithCsrf (client: TestClient, method: string, urlPath: string, json: unknown) {
  const csrfToken = await client.ensureCsrf()
  assert.ok(csrfToken.length > 0, 'Expected a valid CSRF token for a write request')
  return await client.request(method, urlPath, { json, headers: { 'X-CSRF-Token': csrfToken } })
}

async function databaseTableCounts (): Promise<Map<string, number>> {
  const tables = await sequelize.getQueryInterface().showAllTables()
  const counts = await Promise.all(tables.map(async (table) => {
    const tableName = String(table).replace(/"/g, '""')
    const [rows] = await sequelize.query(`SELECT COUNT(*) AS count FROM "${tableName}"`)
    const row = (rows as Array<{ count: number | string }>)[0]
    return [String(table), Number(row.count)] as const
  }))
  return new Map(counts)
}

let server: http.Server
let baseUrl = ''

before(async () => {
  await seedDatabase(true)
  const app = createApp()
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number }
      baseUrl = `http://127.0.0.1:${addr.port}`
      resolve()
    })
  })
})

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
  await sequelize.close()
  const testDb = path.resolve(process.cwd(), 'data', 'secureshop.test.sqlite')
  if (fs.existsSync(testDb)) {
    fs.rmSync(testDb, { force: true })
  }
})

test('Functional E2E: Register, Verify Email, Login, Search, Review, Cart, Newsletter, Coupon, Checkout, Account & Admin CRUD', async () => {
  const client = new TestClient(baseUrl)

  const anonymousSession = await client.request('GET', '/rest/user/session')
  assert.equal(anonymousSession.status, 200)
  assert.equal(anonymousSession.data.data, null)
  assert.equal(anonymousSession.headers.get('cache-control'), 'no-store')

  // 1. Register new user
  const reg = await client.request('POST', '/rest/user/register', {
    json: {
      name: 'Charlie Tester',
      email: 'charlie@secureshop.local',
      password: 'CharlieStrong#2026!'
    }
  })
  assert.equal(reg.status, 201)
  const verifyToken = String(reg.data.devVerificationToken)
  assert.ok(verifyToken.length >= 32)

  // Unverified login blocked (T5)
  const preVerifyLogin = await client.request('POST', '/rest/user/login', {
    json: { email: 'charlie@secureshop.local', password: 'CharlieStrong#2026!' }
  })
  assert.equal(preVerifyLogin.status, 403)

  // Verify email
  const verified = await client.request('POST', '/rest/user/verify-email', {
    json: { token: verifyToken }
  })
  assert.equal(verified.status, 200)

  // Login succeeds with HttpOnly cookie
  const login = await client.request('POST', '/rest/user/login', {
    json: { email: 'charlie@secureshop.local', password: 'CharlieStrong#2026!' }
  })
  assert.equal(login.status, 200)
  const jwtCookieHeader = login.setCookies.find((c) => c.startsWith('jwt='))
  assert.ok(jwtCookieHeader && jwtCookieHeader.includes('HttpOnly') && jwtCookieHeader.includes('SameSite=Lax'))
  const authenticatedSession = await client.request('GET', '/rest/user/session')
  assert.equal(authenticatedSession.status, 200)
  assert.equal((authenticatedSession.data.data as { email: string }).email, 'charlie@secureshop.local')

  // 2. Search & Review product
  const search = await client.request('GET', '/rest/products/search?q=FIDO2&category=Electronics')
  assert.equal(search.status, 200)
  const products = search.data.data as Array<{ id: number, price: number }>
  assert.equal(products.length, 1)

  const review = await client.request('POST', `/rest/products/${products[0].id}/reviews`, {
    json: { rating: 5, message: 'Great hardware token!' }
  })
  assert.equal(review.status, 201)

  // 3. Add to cart & update qty
  const addCart = await client.request('POST', '/api/BasketItems', {
    json: { productId: products[0].id, quantity: 1 }
  })
  assert.equal(addCart.status, 201)

  // 4. Newsletter signup issues single-use 15% coupon
  const news = await client.request('POST', '/rest/newsletter/subscribe', {
    json: { email: 'charlie@secureshop.local' }
  })
  assert.equal(news.status, 201)
  const couponCode = String(news.data.couponCode)
  assert.match(couponCode, /^SS-[A-Z2-9]{4}-[A-Z2-9]{4}$/)

  const applyCoupon = await client.request('POST', '/rest/basket/coupon', {
    json: { code: couponCode }
  })
  assert.equal(applyCoupon.status, 200)

  // 5. Checkout with store credit ($100 start - ($45 * 0.85 = $38.25) = $61.75)
  const checkout = await client.request('POST', '/rest/checkout', {
    json: { shippingAddress: '100 Secure Way, Cairo' }
  })
  assert.equal(checkout.status, 201)
  const orderData = checkout.data.data as { totalPaid: number, remainingBalance: number }
  assert.equal(orderData.totalPaid, 38.25)
  assert.equal(orderData.remainingBalance, 61.75)
  const orderNotifications = await client.request('GET', '/rest/notifications')
  assert.equal(orderNotifications.status, 200)
  assert.ok((orderNotifications.data.data as Array<{ title: string, message: string }>).some((item) => item.title === 'Order placed' && item.message.includes('confirmed')))

  // 6. Profile update & order history
  const profUpdate = await client.request('PUT', '/rest/user/profile', {
    json: { name: 'Charlie Updated' }
  })
  assert.equal(profUpdate.status, 200)

  const orders = await client.request('GET', '/rest/order-history')
  assert.equal(orders.status, 200)
  assert.equal((orders.data.data as unknown[]).length, 1)

  // 7. Admin CRUD as admin@secureshop.local
  const adminClient = new TestClient(baseUrl)
  const adminLogin = await adminClient.request('POST', '/rest/user/login', {
    json: { email: 'admin@secureshop.local', password: 'DemoAdmin#2026!' }
  })
  assert.equal(adminLogin.status, 200)

  const createdProd = await adminClient.request('POST', '/api/admin/products', {
    json: {
      name: 'Admin Test Item',
      description: 'Created from admin CRUD verification.',
      category: 'Accessories',
      price: 19.99,
      stock: 10
    }
  })
  assert.equal(createdProd.status, 201)

  const createdCoupon = await adminClient.request('POST', '/api/admin/coupons', {
    json: { code: 'ADMIN25', discountPercent: 25, maxUses: 5 }
  })
  assert.equal(createdCoupon.status, 201)

  // Logout
  const logout = await client.request('POST', '/rest/user/logout')
  assert.equal(logout.status, 200)
})

test('T1 & T2: SQL Injection and NoSQL Injection Defenses', async () => {
  const client = new TestClient(baseUrl)

  // T1: SQLi on Login
  const sqliLogin = await client.request('POST', '/rest/user/login', {
    json: { email: "' OR 1=1--", password: 'anything' }
  })
  assert.equal(sqliLogin.status, 400)

  // T1: SQLi UNION on Search returns zero leaked records
  const sqliSearch = await client.request('GET', "/rest/products/search?q='))%20UNION%20SELECT%20email,password%20FROM%20Users--")
  assert.equal(sqliSearch.status, 200)
  assert.equal((sqliSearch.data.data as unknown[]).length, 0)

  // T2: NoSQL object injection on Reviews & Order History rejected with 400
  const alice = new TestClient(baseUrl)
  await alice.request('POST', '/rest/user/login', {
    json: { email: 'customer@secureshop.local', password: 'DemoCustomer#2026!' }
  })
  const nosqlReview = await alice.request('POST', '/rest/products/1/reviews', {
    json: { rating: 5, message: { $ne: '' } }
  })
  assert.equal(nosqlReview.status, 400)

  const nosqlOrder = await alice.request('GET', '/rest/order-history/%7B%22$ne%22:1%7D')
  assert.equal(nosqlOrder.status, 400)
})

test('T3 & T9: XSS Sanitization, SSTI/Eval Removal & Strict Zod Validation', async () => {
  const alice = new TestClient(baseUrl)
  await alice.request('POST', '/rest/user/login', {
    json: { email: 'customer@secureshop.local', password: 'DemoCustomer#2026!' }
  })

  // T3: Stored XSS stripped by sanitize-html
  const xssReview = await alice.request('POST', '/rest/products/1/reviews', {
    json: { rating: 5, message: 'Nice <script>alert(1)</script><b>item</b>!' }
  })
  assert.equal(xssReview.status, 201)
  const savedMsg = String((xssReview.data.data as { message: string }).message)
  assert.ok(!savedMsg.includes('<script>'))

  // T9: SSTI payload in profile returned literally as JSON, never evaluated
  const ssti = await alice.request('PUT', '/rest/user/profile', {
    json: { name: '#{7*7} Alice' }
  })
  assert.equal(ssti.status, 200)
  assert.equal((ssti.data.data as { name: string }).name, '#{7*7} Alice')

  // T9: Extra unknown field rejected by Zod .strict()
  const extraField = await alice.request('PUT', '/rest/user/profile', {
    json: { name: 'Alice', role: 'admin' }
  })
  assert.equal(extraField.status, 400)

  // T9: Removed unsafe b2bOrder eval endpoint returns 404
  const b2b = await alice.request('POST', '/b2b/v2/orders', { json: { orderLinesData: '1+1' } })
  assert.equal(b2b.status, 404)
})

test('T4, T5, T6, T7: CSRF, Auth Rate Limit, JWT Tampering/Logout Replay, IDOR, RBAC & Mass Assignment', async () => {
  const alice = new TestClient(baseUrl)
  await alice.request('POST', '/rest/user/login', {
    json: { email: 'customer@secureshop.local', password: 'DemoCustomer#2026!' }
  })

  // T4: Missing X-CSRF-Token returns 403
  const noCsrf = await alice.request('PUT', '/rest/user/profile', {
    json: { name: 'Attacker' },
    skipCsrf: true
  })
  assert.equal(noCsrf.status, 403)

  // T5: Bcrypt hash stored in DB (never plaintext or MD5)
  const dbAlice = await User.findOne({ where: { email: 'customer@secureshop.local' } })
  assert.ok(dbAlice && dbAlice.passwordHash.startsWith('$2'))

  // T6: Tampered alg:none JWT rejected with 401
  const fakeHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
  const fakePayload = Buffer.from(JSON.stringify({ sub: 1, email: 'admin@secureshop.local', role: 'admin', jti: 'x' })).toString('base64url')
  const algNoneRes = await fetch(`${baseUrl}/rest/user/profile`, {
    headers: { Cookie: `jwt=${fakeHeader}.${fakePayload}.` }
  })
  assert.equal(algNoneRes.status, 401)

  // T6: Logout invalidates JWT immediately via RevokedTokens
  const capturedJwtCookie = alice.cookies.get('jwt')
  const logoutRes = await alice.request('POST', '/rest/user/logout')
  assert.equal(logoutRes.status, 200)
  const replayRes = await fetch(`${baseUrl}/rest/user/profile`, {
    headers: { Cookie: `jwt=${capturedJwtCookie}` }
  })
  assert.equal(replayRes.status, 401)

  // Re-login Alice for IDOR & RBAC tests
  await alice.request('POST', '/rest/user/login', {
    json: { email: 'customer@secureshop.local', password: 'DemoCustomer#2026!' }
  })

  // T7: Mass Assignment on registration rejected with 400
  const massAssign = await alice.request('POST', '/rest/user/register', {
    json: {
      name: 'Evil',
      email: 'evil@secureshop.local',
      password: 'EvilPassword#2026!',
      role: 'admin'
    }
  })
  assert.equal(massAssign.status, 400)

  // T7: Customer calling Admin endpoint returns 403
  const adminAttempt = await alice.request('GET', '/api/admin/users')
  assert.equal(adminAttempt.status, 403)

  // T7: IDOR — Alice cannot read Bob's basket or Bob's order
  const bob = await User.findOne({ where: { email: 'bob@secureshop.local' } })
  const bobOrder = await Order.findOne({ where: { userId: bob!.id } })
  const bobBasketItem = await BasketItem.findOne({ where: { basketId: 2 } })

  const idorBasket = await alice.request('GET', '/rest/basket/2')
  assert.equal(idorBasket.status, 403)

  const idorBasketItem = await alice.request('PUT', `/api/BasketItems/${bobBasketItem!.id}`, {
    json: { quantity: 2 }
  })
  assert.equal(idorBasketItem.status, 403)

  const idorOrder = await alice.request('GET', `/rest/order-history/${bobOrder!.id}`)
  assert.equal(idorOrder.status, 403)
})

test('T8: Business Logic Defenses — Negative Qty, Forged Z85 Coupon, Reuse & Parallel Wallet Race Condition', async () => {
  const bobClient = new TestClient(baseUrl)
  await bobClient.request('POST', '/rest/user/login', {
    json: { email: 'bob@secureshop.local', password: 'DemoBob#2026!' }
  })

  // Negative quantity rejected
  const negQty = await bobClient.request('POST', '/api/BasketItems', {
    json: { productId: 1, quantity: -5 }
  })
  assert.equal(negQty.status, 400)

  // Forged Z85 / nonexistent coupon rejected
  const forgedCoupon = await bobClient.request('POST', '/rest/basket/coupon', {
    json: { code: 'NOV26-99' }
  })
  assert.equal(forgedCoupon.status, 400)

  // Newsletter duplicate rejected
  const n1 = await bobClient.request('POST', '/rest/newsletter/subscribe', {
    json: { email: 'bob-promo@secureshop.local' }
  })
  assert.equal(n1.status, 201)
  const n2 = await bobClient.request('POST', '/rest/newsletter/subscribe', {
    json: { email: 'BOB-PROMO@secureshop.local' }
  })
  assert.equal(n2.status, 409)

  // Parallel Checkout Race Condition (TOCTOU): Bob has $100.00 and seeded basket item worth $80.00
  const csrf = await bobClient.ensureCsrf()
  const cookie = bobClient.cookieHeader()
  const parallelResponses = await Promise.all(
    Array.from({ length: 5 }, () =>
      fetch(`${baseUrl}/rest/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf,
          Cookie: cookie
        },
        body: JSON.stringify({ shippingAddress: '22 Nile Corniche, Giza' })
      })
    )
  )
  const statuses = parallelResponses.map((r) => r.status)
  const successCount = statuses.filter((s) => s === 201).length
  assert.equal(successCount, 1, `Expected exactly 1 checkout to succeed, got statuses: ${statuses.join(',')}`)

  const bobUser = await User.findOne({ where: { email: 'bob@secureshop.local' } })
  const bobWallet = await Wallet.findOne({ where: { userId: bobUser!.id } })
  assert.equal(bobWallet!.balance, 20.0)

  // Coupon single-use enforcement
  const singleUseCoupon = await Coupon.create({
    code: 'ONCEONLY',
    discountPercent: 10,
    maxUses: 5,
    usedCount: 0,
    expiresAt: new Date(Date.now() + 86400000),
    isActive: true
  })
  await bobClient.request('POST', '/api/BasketItems', { json: { productId: 4, quantity: 1 } })
  const applyOnce = await bobClient.request('POST', '/rest/basket/coupon', {
    json: { code: singleUseCoupon.code }
  })
  assert.equal(applyOnce.status, 200)
  const payOnce = await bobClient.request('POST', '/rest/checkout', {
    json: { shippingAddress: '22 Nile Corniche, Giza' }
  })
  assert.equal(payOnce.status, 201)
  const applyTwice = await bobClient.request('POST', '/rest/basket/coupon', {
    json: { code: singleUseCoupon.code }
  })
  assert.equal(applyTwice.status, 409)
})

test('T10, T11, T12: File Uploads, Path Traversal, Open Redirect, SSRF, Headers & Error Handling', async () => {
  const alice = new TestClient(baseUrl)
  await alice.request('POST', '/rest/user/login', {
    json: { email: 'customer@secureshop.local', password: 'DemoCustomer#2026!' }
  })

  // T10: /ftp disabled
  const ftp = await alice.request('GET', '/ftp/package.json%2500.md')
  assert.equal(ftp.status, 404)

  // T10: Open Redirect rejected
  const openRedir = await alice.request('GET', '/redirect?to=https://evil.example?http://localhost:3000')
  assert.equal(openRedir.status, 400)

  // T10: Spoofed .jpg with HTML content (invalid magic bytes) rejected
  const fakeForm = new FormData()
  fakeForm.append('file', new Blob(['<html><script>alert(1)</script></html>'], { type: 'image/jpeg' }), 'evil.jpg')
  const fakeUpload = await alice.request('POST', '/rest/file-upload', { body: fakeForm })
  assert.equal(fakeUpload.status, 400)

  // T11: XML/XXE upload rejected
  const xmlForm = new FormData()
  xmlForm.append('file', new Blob(['<?xml version="1.0"?><!DOCTYPE foo>'], { type: 'application/xml' }), 'xxe.xml')
  const xmlUpload = await alice.request('POST', '/rest/file-upload', { body: xmlForm })
  assert.equal(xmlUpload.status, 400)

  // T10: Valid PNG magic bytes accepted
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
  const validForm = new FormData()
  validForm.append('file', new Blob([pngBytes], { type: 'image/png' }), 'avatar.png')
  const okUpload = await alice.request('POST', '/rest/file-upload', { body: validForm })
  assert.equal(okUpload.status, 201)

  const uploadedUrl = String(okUpload.data.url)
  const uploadedFile = await alice.request('GET', uploadedUrl)
  assert.equal(uploadedFile.status, 200)
  assert.match(uploadedFile.headers.get('content-type') || '', /image\/png/i)

  const missingUpload = await alice.request('GET', '/assets/uploads/00000000-0000-4000-8000-000000000000.png')
  assert.equal(missingUpload.status, 404)

  // Clean up uploaded file
  const uploadedName = String(okUpload.data.filename)
  const uploadedPath = path.resolve(process.cwd(), 'uploads', uploadedName)
  if (fs.existsSync(uploadedPath)) fs.rmSync(uploadedPath, { force: true })

  // T11: SSRF endpoint blocked
  const ssrf = await alice.request('POST', '/rest/user/avatar-url', {
    json: { imageUrl: 'http://127.0.0.1:3000/metrics' }
  })
  assert.equal(ssrf.status, 400)

  // T12: Helmet headers, no X-Powered-By, legacy routes 404, safe malformed JSON error
  const home = await alice.request('GET', '/health')
  assert.equal(home.status, 200)
  assert.ok(home.headers.get('content-security-policy')?.includes("script-src 'self'"))
  assert.equal(home.headers.get('x-frame-options'), 'DENY')
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(home.headers.get('x-powered-by'), null)

  for (const legacy of ['/encryptionkeys', '/metrics', '/score-board']) {
    const r = await alice.request('GET', legacy)
    assert.equal(r.status, 404)
  }

  const badJson = await alice.request('POST', '/rest/user/login', {
    body: '{bad_json',
    headers: { 'Content-Type': 'application/json' }
  })
  assert.equal(badJson.status, 400)
  assert.equal(badJson.data.code, 'INVALID_JSON')
})

test('T5: Login Brute-Force Rate Limiter triggers HTTP 429 after repeated failures', async () => {
  const bruteClient = new TestClient(baseUrl)
  let got429 = false
  for (let i = 0; i < 6; i++) {
    const attempt = await bruteClient.request('POST', '/rest/user/login', {
      json: { email: 'nonexistent@secureshop.local', password: 'WrongPassword#1!' }
    })
    if (attempt.status === 429) got429 = true
  }
  assert.equal(got429, true)
})

test('Product search validates sort, price range, and in-stock filters', async () => {
  const client = new TestClient(baseUrl)
  const filtered = await client.request('GET', '/rest/products/search?sort=price-asc&minPrice=4&maxPrice=10&inStock=true')
  assert.equal(filtered.status, 200)
  const products = filtered.data.data as Array<{ price: number, stock: number }>
  assert.ok(products.length >= 4)
  assert.ok(products.every((product) => product.price >= 4 && product.price <= 10 && product.stock > 0))
  assert.deepEqual(products.map((product) => product.price), [...products.map((product) => product.price)].sort((a, b) => a - b))

  const invalidRange = await client.request('GET', '/rest/products/search?minPrice=20&maxPrice=10')
  assert.equal(invalidRange.status, 400)
  const invalidSort = await client.request('GET', '/rest/products/search?sort=not-a-sort')
  assert.equal(invalidSort.status, 400)
})

test('Seeded and admin-created coupons apply and remove consistently', async () => {
  const customer = new TestClient(baseUrl)
  const customerUser = await User.findOne({ where: { email: 'customer@secureshop.local' } })
  customer.cookies.set('jwt', signJwt({ id: customerUser!.id, email: customerUser!.email, role: 'customer' }).token)

  const seeded = await customer.request('POST', '/rest/basket/coupon', {
    json: { code: 'welcome10' }
  })
  assert.equal(seeded.status, 200)

  const removed = await customer.request('DELETE', '/rest/basket/coupon')
  assert.equal(removed.status, 200)

  const admin = new TestClient(baseUrl)
  const adminUser = await User.findOne({ where: { email: 'admin@secureshop.local' } })
  admin.cookies.set('jwt', signJwt({ id: adminUser!.id, email: adminUser!.email, role: 'admin' }).token)

  const createdCode = `REG${Date.now().toString().slice(-6)}`
  const created = await admin.request('POST', '/api/admin/coupons', {
    json: { code: createdCode, discountPercent: 17, maxUses: 5 }
  })
  assert.equal(created.status, 201)

  const applied = await customer.request('POST', '/rest/basket/coupon', {
    json: { code: createdCode.toLowerCase() }
  })
  assert.equal(applied.status, 200)

  const status = await customer.request('GET', '/rest/basket/coupon')
  assert.equal(status.status, 200)
  assert.equal((status.data.data as { code: string }).code, createdCode)

  const expired = await customer.request('POST', '/rest/basket/coupon', {
    json: { code: 'EXPIRED50' }
  })
  assert.equal(expired.status, 400)
})

test('Step 2: Address ownership, wishlist persistence, and loyalty summary', async () => {
  const alice = new TestClient(baseUrl)
  const aliceUser = await User.findOne({ where: { email: 'customer@secureshop.local' } })
  alice.cookies.set('jwt', signJwt({ id: aliceUser!.id, email: aliceUser!.email, role: 'customer' }).token)

  const bob = new TestClient(baseUrl)
  const bobUser = await User.findOne({ where: { email: 'bob@secureshop.local' } })
  bob.cookies.set('jwt', signJwt({ id: bobUser!.id, email: bobUser!.email, role: 'customer' }).token)

  const addresses = await alice.request('GET', '/rest/addresses')
  assert.equal(addresses.status, 200)
  const aliceAddress = (addresses.data.data as Array<{ id: number }>)[0]
  assert.ok(aliceAddress)
  const bobCsrf = await bob.ensureCsrf()

  const bobUpdate = await bob.request('PUT', `/rest/addresses/${aliceAddress.id}`, {
    headers: { 'X-CSRF-Token': bobCsrf },
    json: {
      label: 'Stolen', recipientName: 'Mallory', streetLine: '999 Wrong Street',
      city: 'Giza', postalCode: '00000', country: 'Egypt', isDefault: false
    }
  })
  assert.ok([403, 404].includes(bobUpdate.status), `Expected forbidden/not-found, got ${bobUpdate.status}`)
  let savedAddresses = (await alice.request('GET', '/rest/addresses')).data.data as Array<{ id: number, label?: string, isDefault?: boolean }>
  assert.ok(savedAddresses.some((address) => address.id === aliceAddress.id && address.label === 'Home'))

  const bobDelete = await bob.request('DELETE', `/rest/addresses/${aliceAddress.id}`, {
    headers: { 'X-CSRF-Token': bobCsrf }
  })
  assert.ok([403, 404].includes(bobDelete.status), `Expected forbidden/not-found, got ${bobDelete.status}`)
  savedAddresses = (await alice.request('GET', '/rest/addresses')).data.data as Array<{ id: number, label?: string, isDefault?: boolean }>
  assert.ok(savedAddresses.some((address) => address.id === aliceAddress.id && address.label === 'Home'))

  const created = await alice.request('POST', '/rest/addresses', {
    json: {
      label: 'Office', recipientName: 'Alice Customer', streetLine: '25 Smart Security Road',
      city: 'Cairo', postalCode: '11522', country: 'Egypt', isDefault: false
    }
  })
  assert.equal(created.status, 201)
  const officeAddress = created.data.data as { id: number }
  const makeOfficeDefault = await alice.request('PUT', `/rest/addresses/${officeAddress.id}`, {
    json: {
      label: 'Office', recipientName: 'Alice Customer', streetLine: '25 Smart Security Road',
      city: 'Cairo', postalCode: '11522', country: 'Egypt', isDefault: true
    }
  })
  assert.equal(makeOfficeDefault.status, 200)
  savedAddresses = (await alice.request('GET', '/rest/addresses')).data.data as Array<{ id: number, label?: string, isDefault?: boolean }>
  assert.equal(savedAddresses.filter((address) => address.isDefault).length, 1)
  assert.equal(savedAddresses.find((address) => address.id === officeAddress.id)?.isDefault, true)
  const deleteDefault = await alice.request('DELETE', `/rest/addresses/${officeAddress.id}`)
  assert.equal(deleteDefault.status, 200)
  savedAddresses = (await alice.request('GET', '/rest/addresses')).data.data as Array<{ id: number, label?: string, isDefault?: boolean }>
  assert.equal(savedAddresses.find((address) => address.id === aliceAddress.id)?.isDefault, true)

  const wishlist = await alice.request('GET', '/rest/wishlist')
  assert.equal(wishlist.status, 200)
  const initialIds = (wishlist.data.data as Array<{ productId: number }>).map((item) => item.productId)
  const productId = initialIds[0] || 1

  const added = await alice.request('POST', '/rest/wishlist', { json: { productId } })
  assert.ok(added.status === 200 || added.status === 201)
  const duplicate = await alice.request('POST', '/rest/wishlist', { json: { productId } })
  assert.equal(duplicate.status, 200)

  const removed = await alice.request('DELETE', `/rest/wishlist/${productId}`)
  assert.equal(removed.status, 200)

  const loyalty = await alice.request('GET', '/rest/loyalty/summary')
  assert.equal(loyalty.status, 200)
  const summary = loyalty.data.data as { lifetimeSpend: number, currentTier: string, orderCount: number }
  assert.equal(summary.currentTier, 'Bronze')
  assert.equal(summary.orderCount, 1)
  assert.ok(summary.lifetimeSpend >= 45)
})

test('Step 3: Notification and support ticket ownership, validation, and event messages', async () => {
  const alice = new TestClient(baseUrl)
  const aliceUser = await User.findOne({ where: { email: 'customer@secureshop.local' } })
  alice.cookies.set('jwt', signJwt({ id: aliceUser!.id, email: aliceUser!.email, role: 'customer' }).token)

  const bob = new TestClient(baseUrl)
  const bobUser = await User.findOne({ where: { email: 'bob@secureshop.local' } })
  bob.cookies.set('jwt', signJwt({ id: bobUser!.id, email: bobUser!.email, role: 'customer' }).token)

  const aliceOrder = await Order.findOne({ where: { userId: aliceUser!.id } })
  const bobOrder = await Order.findOne({ where: { userId: bobUser!.id } })
  const createTicket = await alice.request('POST', '/rest/support/tickets', {
    json: { subject: 'Need setup help', category: 'product', orderId: aliceOrder!.id, body: 'Please share the setup guide.' }
  })
  assert.equal(createTicket.status, 201)
  const ticketId = (createTicket.data.data as { id: number }).id

  const wrongOrder = await alice.request('POST', '/rest/support/tickets', {
    json: { subject: 'Wrong order', category: 'order', orderId: bobOrder!.id, body: 'This order is not mine.' }
  })
  assert.equal(wrongOrder.status, 404)

  const xssTicket = await alice.request('POST', '/rest/support/tickets', {
    json: {
      subject: 'Help <img src=x onerror=alert(1)> setup',
      category: 'product',
      body: 'Please inspect <img src=x onerror=alert(1)> and <script>alert(1)</script> device.'
    }
  })
  assert.equal(xssTicket.status, 201)
  const xssTicketData = xssTicket.data.data as { id: number, subject: string }
  assert.ok(!/[<>]|onerror=|alert\(1\)/i.test(xssTicketData.subject))
  const xssThread = await alice.request('GET', `/rest/support/tickets/${xssTicketData.id}`)
  assert.equal(xssThread.status, 200)
  const xssMessages = (xssThread.data.data as { messages: Array<{ body: string }> }).messages
  assert.ok(!/[<>]|onerror=|alert\(1\)/i.test(xssMessages[0].body))

  const oversizedSubject = await alice.request('POST', '/rest/support/tickets', {
    json: { subject: 'S'.repeat(10000), category: 'other', body: 'Too long subject' }
  })
  assert.equal(oversizedSubject.status, 400)
  assert.equal(oversizedSubject.data.code, 'VALIDATION_ERROR')
  const oversizedMessage = await alice.request('POST', '/rest/support/tickets', {
    json: { subject: 'Too long message', category: 'other', body: 'M'.repeat(10000) }
  })
  assert.equal(oversizedMessage.status, 400)
  assert.equal(oversizedMessage.data.code, 'VALIDATION_ERROR')

  const bobTicket = await bob.request('GET', `/rest/support/tickets/${ticketId}`)
  assert.equal(bobTicket.status, 403)
  const bobReply = await bob.request('POST', `/rest/support/tickets/${ticketId}/messages`, { json: { body: 'Unauthorized reply' } })
  assert.equal(bobReply.status, 403)

  const forgedRole = await alice.request('POST', `/rest/support/tickets/${ticketId}/messages`, {
    json: { body: 'I am pretending to be support.', senderRole: 'admin' }
  })
  assert.equal(forgedRole.status, 400)
  const aliceReply = await alice.request('POST', `/rest/support/tickets/${ticketId}/messages`, { json: { body: 'Thanks for looking into it.' } })
  assert.equal(aliceReply.status, 201)
  assert.equal((aliceReply.data.data as { senderRole: string }).senderRole, 'customer')

  const adminUser = await User.findOne({ where: { email: 'admin@secureshop.local' } })
  const admin = new TestClient(baseUrl)
  admin.cookies.set('jwt', signJwt({ id: adminUser!.id, email: adminUser!.email, role: 'admin' }).token)
  const adminTicket = await admin.request('GET', `/rest/support/tickets/${ticketId}`)
  assert.equal(adminTicket.status, 200)
  const adminReply = await admin.request('POST', `/rest/support/tickets/${ticketId}/messages`, { json: { body: 'Here is the setup guide.' } })
  assert.equal(adminReply.status, 201)
  assert.equal((adminReply.data.data as { senderRole: string }).senderRole, 'admin')

  const aliceNotifications = await alice.request('GET', '/rest/notifications')
  assert.equal(aliceNotifications.status, 200)
  const bobNotifications = await bob.request('GET', '/rest/notifications')
  assert.equal(bobNotifications.status, 200)
  const unread = (aliceNotifications.data.data as Array<{ id: number, type: string, isRead: boolean }>).find((item) => item.type === 'support' && !item.isRead)
  assert.ok(unread)
  assert.ok(!(bobNotifications.data.data as Array<{ id: number }>).some((item) => item.id === unread.id))
  const bobNotificationIds = new Set((await Notification.findAll({ where: { userId: bobUser!.id }, attributes: ['id'] })).map((item) => item.id))
  assert.ok((bobNotifications.data.data as Array<{ id: number }>).every((item) => bobNotificationIds.has(item.id)))
  const bobCsrf = await bob.ensureCsrf()
  const forbiddenRead = await bob.request('PATCH', `/rest/notifications/${unread.id}/read`, { headers: { 'X-CSRF-Token': bobCsrf } })
  assert.equal(forbiddenRead.status, 403)
  const stillUnread = await Notification.findByPk(unread.id)
  assert.equal(stillUnread?.isRead, false)

  const markedRead = await alice.request('PATCH', `/rest/notifications/${unread.id}/read`, { json: {}, headers: { 'X-CSRF-Token': await alice.ensureCsrf() } })
  assert.equal(markedRead.status, 200)
  const readAll = await alice.request('POST', '/rest/notifications/read-all')
  assert.equal(readAll.status, 200)
  assert.equal((await alice.request('GET', '/rest/notifications')).data.unreadCount, 0)
  const aliceTickets = await alice.request('GET', '/rest/support/tickets')
  assert.ok((aliceTickets.data.data as Array<{ id: number }>).some((ticket) => ticket.id === ticketId))
  const bobTickets = await bob.request('GET', '/rest/support/tickets')
  const bobTicketIds = new Set((await SupportTicket.findAll({ where: { userId: bobUser!.id }, attributes: ['id'] })).map((ticket) => ticket.id))
  assert.ok((bobTickets.data.data as Array<{ id: number }>).every((ticket) => bobTicketIds.has(ticket.id)))
  assert.ok(!(bobTickets.data.data as Array<{ id: number }>).some((ticket) => ticket.id === ticketId))
  const adminNotifications = await admin.request('GET', '/rest/notifications')
  assert.ok((adminNotifications.data.data as Array<{ title: string, message: string }>).some((item) => item.title === 'Customer replied' && item.message.includes('new reply')))
  assert.ok(((await alice.request('GET', '/rest/notifications')).data.data as Array<{ title: string, message: string }>).some((item) => item.title === 'Support replied' && item.message.includes('new reply')))
  const storedTicket = await SupportTicket.findByPk(ticketId)
  assert.equal(storedTicket?.userId, aliceUser!.id)
})

test('Step 4: Invoice and returns access, validation, and no-settlement contract', async () => {
  const aliceUser = await User.findOne({ where: { email: 'customer@secureshop.local' } })
  const bobUser = await User.findOne({ where: { email: 'bob@secureshop.local' } })
  const adminUser = await User.findOne({ where: { email: 'admin@secureshop.local' } })
  const aliceOrder = await Order.findOne({ where: { userId: aliceUser!.id } })
  const bobOrder = await Order.findOne({ where: { userId: bobUser!.id } })
  assert.ok(aliceOrder && bobOrder)
  const aliceItems = await OrderItem.findAll({ where: { orderId: aliceOrder.id } })
  const bobItems = await OrderItem.findAll({ where: { orderId: bobOrder.id } })
  assert.ok(aliceItems.length > 0 && bobItems.length > 0)
  const aliceItem = aliceItems[0]
  const bobItem = bobItems[0]
  const alice = new TestClient(baseUrl)
  alice.cookies.set('jwt', signJwt({ id: aliceUser!.id, email: aliceUser!.email, role: 'customer' }).token)
  const bob = new TestClient(baseUrl)
  bob.cookies.set('jwt', signJwt({ id: bobUser!.id, email: bobUser!.email, role: 'customer' }).token)
  const admin = new TestClient(baseUrl)
  admin.cookies.set('jwt', signJwt({ id: adminUser!.id, email: adminUser!.email, role: 'admin' }).token)

  // Invoice authentication, owner DTO, cross-user denial, admin access, and malformed IDs.
  const unauthenticatedInvoice = await new TestClient(baseUrl).request('GET', `/rest/orders/${aliceOrder.id}/invoice`)
  assert.equal(unauthenticatedInvoice.status, 401)
  const invoice = await alice.request('GET', `/rest/orders/${aliceOrder.id}/invoice`)
  assert.equal(invoice.status, 200)
  const invoiceData = invoice.data.data as {
    orderId: number
    orderNumber: string
    customer: { name: string, email: string }
    shippingAddress: string
    items: Array<{ productName: string, quantity: number, unitPrice: number, lineTotal: number }>
    subtotal: number
    discountAmount: number
    totalPaid: number
  }
  assert.equal(invoiceData.orderId, aliceOrder.id)
  assert.equal(invoiceData.orderNumber, aliceOrder.orderNumber)
  assert.equal(invoiceData.customer.email, aliceUser!.email)
  assert.equal(invoiceData.shippingAddress, aliceOrder.shippingAddress)
  assert.ok(invoiceData.items.some((item) => item.productName === aliceItem.productName))
  assert.ok(invoiceData.items.every((item) => Number.isFinite(item.lineTotal) && Number.isFinite(item.unitPrice)))
  assert.equal(invoiceData.subtotal, aliceOrder.subtotal)
  assert.equal(invoiceData.discountAmount, aliceOrder.discountAmount)
  assert.equal(invoiceData.totalPaid, aliceOrder.totalPaid)
  const serializedInvoice = JSON.stringify(invoice.data)
  assert.ok(!serializedInvoice.includes('passwordHash'))
  assert.ok(!serializedInvoice.includes('tokenHash'))
  assert.ok(!serializedInvoice.includes('jwt'))
  assert.ok(!serializedInvoice.includes(bobUser!.email))
  assert.ok(!serializedInvoice.includes(bobUser!.name))
  assert.ok(!serializedInvoice.includes(adminUser!.email))
  assert.ok(!serializedInvoice.includes(adminUser!.name))

  const forbiddenInvoice = await bob.request('GET', `/rest/orders/${aliceOrder.id}/invoice`)
  assert.ok([403, 404].includes(forbiddenInvoice.status))
  const forbiddenInvoiceBody = JSON.stringify(forbiddenInvoice.data)
  assert.ok(!('data' in forbiddenInvoice.data))
  assert.ok(!forbiddenInvoiceBody.includes(aliceOrder.orderNumber))
  assert.ok(!forbiddenInvoiceBody.includes(aliceOrder.shippingAddress))
  assert.ok(!forbiddenInvoiceBody.includes(aliceItem.productName))
  const adminInvoice = await admin.request('GET', `/rest/orders/${aliceOrder.id}/invoice`)
  assert.equal(adminInvoice.status, 200)
  const adminOtherInvoice = await admin.request('GET', `/rest/orders/${bobOrder.id}/invoice`)
  assert.equal(adminOtherInvoice.status, 200)
  assert.equal((adminOtherInvoice.data.data as { orderId: number }).orderId, bobOrder.id)
  assert.equal((await alice.request('GET', '/rest/orders/999999/invoice')).status, 404)
  assert.equal((await alice.request('GET', '/rest/orders/abc/invoice')).status, 400)

  // Return history is owner/admin-only and authenticated.
  assert.equal((await new TestClient(baseUrl).request('GET', `/rest/orders/${aliceOrder.id}/returns`)).status, 401)
  const returnHistory = await alice.request('GET', `/rest/orders/${aliceOrder!.id}/returns`)
  assert.equal(returnHistory.status, 200)
  assert.deepEqual(returnHistory.data.data, [])
  assert.ok([403, 404].includes((await bob.request('GET', `/rest/orders/${aliceOrder.id}/returns`)).status))
  assert.equal((await admin.request('GET', `/rest/orders/${aliceOrder.id}/returns`)).status, 200)
  assert.equal((await alice.request('GET', '/rest/orders/999999/returns')).status, 404)

  // Even unauthenticated writes carry a valid CSRF token, so the request reaches auth/route logic.
  const validPayload = {
    items: [{ orderItemId: aliceItem.id, quantity: 1, reason: 'damaged' }],
    settlementMethod: 'store_credit'
  }
  const anonymousPost = await requestWithCsrf(new TestClient(baseUrl), 'POST', `/rest/orders/${aliceOrder.id}/returns`, validPayload)
  assert.equal(anonymousPost.status, 401)

  const beforeUnauthorizedPost = await databaseTableCounts()
  const aliceWallet = await Wallet.findOne({ where: { userId: aliceUser!.id } })
  const walletBeforeUnauthorized = aliceWallet!.balance
  const statusBeforeUnauthorized = aliceOrder.status
  const forbiddenPost = await requestWithCsrf(bob, 'POST', `/rest/orders/${aliceOrder.id}/returns`, validPayload)
  assert.ok([403, 404].includes(forbiddenPost.status))
  const forbiddenBeforePayloadValidation = await requestWithCsrf(bob, 'POST', `/rest/orders/${aliceOrder.id}/returns`, { refundAmount: 999 })
  assert.ok([403, 404].includes(forbiddenBeforePayloadValidation.status), 'Order ownership must be checked before processing the body')
  assert.deepEqual(await databaseTableCounts(), beforeUnauthorizedPost)
  assert.equal((await Wallet.findOne({ where: { userId: aliceUser!.id } }))!.balance, walletBeforeUnauthorized)
  assert.equal((await Order.findByPk(aliceOrder.id))!.status, statusBeforeUnauthorized)

  // Each strict-schema violation is sent with CSRF and rejected by route validation.
  const invalidBodies: Array<[string, unknown]> = [
    ['unknown extra field', { ...validPayload, refundAmount: 999 }],
    ['invalid reason', { ...validPayload, items: [{ ...validPayload.items[0], reason: 'because' }] }],
    ['invalid settlement method', { ...validPayload, settlementMethod: 'cash' }],
    ['quantity zero', { ...validPayload, items: [{ ...validPayload.items[0], quantity: 0 }] }],
    ['negative quantity', { ...validPayload, items: [{ ...validPayload.items[0], quantity: -1 }] }],
    ['non-integer quantity', { ...validPayload, items: [{ ...validPayload.items[0], quantity: 1.5 }] }],
    ['empty items', { ...validPayload, items: [] }],
    ['missing reason', { ...validPayload, items: [{ orderItemId: aliceItem.id, quantity: 1 }] }],
    ['client price and refund totals', { ...validPayload, items: [{ ...validPayload.items[0], unitPrice: 0.01, refundTotal: 0.01 }], refundAmount: 0.01 }],
    ['client user id', { ...validPayload, userId: bobUser!.id }]
  ]
  for (const [label, body] of invalidBodies) {
    const invalid = await requestWithCsrf(alice, 'POST', `/rest/orders/${aliceOrder.id}/returns`, body)
    assert.equal(invalid.status, 400, `Expected ${label} to fail strict validation`)
    assert.equal(invalid.data.code, 'VALIDATION_ERROR', `Expected validation error for ${label}`)
  }

  const wrongOrderItem = await requestWithCsrf(alice, 'POST', `/rest/orders/${aliceOrder.id}/returns`, {
    items: [{ orderItemId: bobItem.id, quantity: 1, reason: 'damaged' }],
    settlementMethod: 'store_credit'
  })
  assert.equal(wrongOrderItem.status, 404)
  const excessiveQuantity = await requestWithCsrf(alice, 'POST', `/rest/orders/${aliceOrder.id}/returns`, {
    items: [{ orderItemId: aliceItem.id, quantity: aliceItem.quantity + 1, reason: 'damaged' }],
    settlementMethod: 'store_credit'
  })
  assert.equal(excessiveQuantity.status, 400)

  // Valid non-discounted full return persists history, credits wallet once, and blocks duplicates.
  const aliceStockBefore = (await Quantity.findOne({ where: { productId: aliceItem.productId } }))!.quantity
  const walletBeforeReturn = (await Wallet.findOne({ where: { userId: aliceUser!.id } }))!.balance
  const notificationCountBefore = await Notification.count({ where: { userId: aliceUser!.id } })
  const validReturn = await requestWithCsrf(alice, 'POST', `/rest/orders/${aliceOrder.id}/returns`, validPayload)
  assert.equal(validReturn.status, 200)
  const returnData = validReturn.data.data as {
    returnRequest: { id: number, rmaNumber: string, status: string }
    creditMemo: { baseRefund: number, discountOffsetApplied: number, creditedAmount: number }
    loyaltyAdjustment: { bonusAmount: number }
    settlementSummary: { orderStatus: string, totalPaid: number, totalRefunded: number, walletBalance: number }
  }
  assert.equal(returnData.returnRequest.status, 'Processed')
  assert.equal(returnData.creditMemo.baseRefund, aliceOrder.totalPaid)
  assert.equal(returnData.creditMemo.discountOffsetApplied, 0)
  assert.equal(returnData.creditMemo.creditedAmount, aliceOrder.totalPaid)
  assert.equal(returnData.loyaltyAdjustment.bonusAmount, 0)
  assert.equal(returnData.settlementSummary.orderStatus, 'Fully Returned')
  assert.equal(returnData.settlementSummary.totalRefunded, aliceOrder.totalPaid)
  assert.equal((await Wallet.findOne({ where: { userId: aliceUser!.id } }))!.balance, Number((walletBeforeReturn + aliceOrder.totalPaid).toFixed(2)))
  assert.equal((await Quantity.findOne({ where: { productId: aliceItem.productId } }))!.quantity, aliceStockBefore + aliceItem.quantity)

  const persistedHistory = await alice.request('GET', `/rest/orders/${aliceOrder.id}/returns`)
  assert.equal(persistedHistory.status, 200)
  assert.equal((persistedHistory.data.data as Array<{ rmaNumber: string }>).length, 1)
  assert.equal((persistedHistory.data.data as Array<{ rmaNumber: string }>)[0].rmaNumber, returnData.returnRequest.rmaNumber)

  const duplicateReturn = await requestWithCsrf(alice, 'POST', `/rest/orders/${aliceOrder.id}/returns`, validPayload)
  assert.equal(duplicateReturn.status, 409)
  assert.equal(duplicateReturn.data.code, 'ORDER_NOT_RETURNABLE')

  // Concurrent full returns on a fresh order must credit the wallet exactly once.
  const raceOrder = await Order.create({
    orderNumber: `ORD-RMA-RACE-${Date.now().toString().slice(-6)}`,
    userId: bobUser!.id,
    subtotal: 20,
    discountAmount: 0,
    totalPaid: 20,
    couponId: null,
    shippingAddress: '22 Nile Corniche, Giza, Egypt',
    status: 'Confirmed'
  })
  const raceItem = await OrderItem.create({
    orderId: raceOrder.id,
    productId: bobItem.productId,
    productName: bobItem.productName,
    unitPriceAtPurchase: 20,
    quantity: 1
  })
  const bobWalletBeforeRace = (await Wallet.findOne({ where: { userId: bobUser!.id } }))!.balance
  const bobStockBeforeRace = (await Quantity.findOne({ where: { productId: bobItem.productId } }))!.quantity
  const bobNotifsBeforeRace = await Notification.count({ where: { userId: bobUser!.id } })
  const racePayload = {
    items: [{ orderItemId: raceItem.id, quantity: 1, reason: 'no_longer_needed' }],
    settlementMethod: 'original_wallet'
  }
  const raceResults = await Promise.all([
    requestWithCsrf(bob, 'POST', `/rest/orders/${raceOrder.id}/returns`, racePayload),
    requestWithCsrf(bob, 'POST', `/rest/orders/${raceOrder.id}/returns`, racePayload)
  ])
  assert.equal(raceResults.filter((r) => r.status === 200).length, 1)
  assert.equal(raceResults.filter((r) => r.status === 409).length, 1)
  assert.equal((await Wallet.findOne({ where: { userId: bobUser!.id } }))!.balance, Number((bobWalletBeforeRace + 20).toFixed(2)))

  // Restore seeded state so subsequent tests remain isolated.
  const raceRequests = await ReturnRequest.findAll({ where: { orderId: raceOrder.id } })
  await ReturnItem.destroy({ where: { returnRequestId: [returnData.returnRequest.id, ...raceRequests.map((r) => r.id)] } })
  await ReturnRequest.destroy({ where: { orderId: [aliceOrder.id, raceOrder.id] } })
  await OrderSettlementState.destroy({ where: { orderId: [aliceOrder.id, raceOrder.id] } })
  await OrderItem.destroy({ where: { id: raceItem.id } })
  await Order.destroy({ where: { id: raceOrder.id } })
  await Order.update({ status: statusBeforeUnauthorized }, { where: { id: aliceOrder.id } })
  await Wallet.update({ balance: walletBeforeReturn }, { where: { userId: aliceUser!.id } })
  await Wallet.update({ balance: bobWalletBeforeRace }, { where: { userId: bobUser!.id } })
  await Quantity.update({ quantity: aliceStockBefore }, { where: { productId: aliceItem.productId } })
  await Quantity.update({ quantity: bobStockBeforeRace }, { where: { productId: bobItem.productId } })
  const aliceNotifsAfter = await Notification.findAll({ where: { userId: aliceUser!.id }, order: [['id', 'ASC']] })
  if (aliceNotifsAfter.length > notificationCountBefore) {
    await Notification.destroy({ where: { id: aliceNotifsAfter.slice(notificationCountBefore).map((n) => n.id) } })
  }
  const bobNotifsAfter = await Notification.findAll({ where: { userId: bobUser!.id }, order: [['id', 'ASC']] })
  if (bobNotifsAfter.length > bobNotifsBeforeRace) {
    await Notification.destroy({ where: { id: bobNotifsAfter.slice(bobNotifsBeforeRace).map((n) => n.id) } })
  }
})

test('Step 5: Gift card purchase, redemption atomicity, generic errors, and ownership', async () => {
  const aliceUser = await User.findOne({ where: { email: 'customer@secureshop.local' } })
  const bobUser = await User.findOne({ where: { email: 'bob@secureshop.local' } })
  const adminUser = await User.findOne({ where: { email: 'admin@secureshop.local' } })
  assert.ok(aliceUser && bobUser && adminUser)
  const aliceWallet = await Wallet.findOne({ where: { userId: aliceUser.id } })
  const bobWallet = await Wallet.findOne({ where: { userId: bobUser.id } })
  const aliceBasket = await Basket.findOne({ where: { userId: aliceUser.id } })
  const coupon = await Coupon.findOne({ where: { code: 'WELCOME10' } })
  assert.ok(aliceWallet && bobWallet && aliceBasket && coupon)

  const originalAliceBalance = aliceWallet.balance
  const originalBobBalance = bobWallet.balance
  const originalCouponId = aliceBasket.couponId
  const originalCouponUses = coupon.usedCount
  await GiftCard.destroy({ where: {} })
  await aliceWallet.update({ balance: 0 })
  await bobWallet.update({ balance: 100 })

  const alice = new TestClient(baseUrl)
  alice.cookies.set('jwt', signJwt({ id: aliceUser.id, email: aliceUser.email, role: 'customer' }).token)
  const bob = new TestClient(baseUrl)
  bob.cookies.set('jwt', signJwt({ id: bobUser.id, email: bobUser.email, role: 'customer' }).token)
  const admin = new TestClient(baseUrl)
  admin.cookies.set('jwt', signJwt({ id: adminUser.id, email: adminUser.email, role: 'admin' }).token)

  // Every mutation below uses requestWithCsrf, including failures and concurrent attempts.
  await Wallet.destroy({ where: { userId: bobUser.id } })
  const purchaseWithoutWallet = await requestWithCsrf(bob, 'POST', '/rest/gift-cards/purchase', { denomination: 25 })
  assert.equal(purchaseWithoutWallet.status, 404)
  assert.equal(purchaseWithoutWallet.data.code, 'WALLET_NOT_FOUND')
  await Wallet.create({ userId: bobUser.id, balance: 100 })

  const insufficientCount = await GiftCard.count()
  const insufficient = await requestWithCsrf(alice, 'POST', '/rest/gift-cards/purchase', { denomination: 25 })
  assert.equal(insufficient.status, 409)
  assert.equal(await GiftCard.count(), insufficientCount)
  assert.equal((await Wallet.findOne({ where: { userId: aliceUser.id } }))!.balance, 0)

  const invalidDenomination = await requestWithCsrf(alice, 'POST', '/rest/gift-cards/purchase', { denomination: 75 })
  assert.equal(invalidDenomination.status, 400)
  assert.equal(await GiftCard.count(), insufficientCount)

  await aliceWallet.update({ balance: 50 })
  const beforeConcurrentPurchaseCount = await GiftCard.count()
  const concurrentPurchases = await Promise.all([
    requestWithCsrf(alice, 'POST', '/rest/gift-cards/purchase', { denomination: 50 }),
    requestWithCsrf(alice, 'POST', '/rest/gift-cards/purchase', { denomination: 50 })
  ])
  assert.equal(concurrentPurchases.filter((result) => result.status === 201).length, 1)
  assert.equal(concurrentPurchases.filter((result) => result.status === 409).length, 1)
  assert.equal(await GiftCard.count(), beforeConcurrentPurchaseCount + 1)
  assert.equal((await Wallet.findOne({ where: { userId: aliceUser.id } }))!.balance, 0, 'Concurrent purchase deducts the available balance exactly once')

  const clientCoupon = await requestWithCsrf(alice, 'POST', '/rest/gift-cards/purchase', { denomination: 25, couponCode: 'WELCOME10' })
  assert.equal(clientCoupon.status, 400, 'Strict schema rejects client-supplied coupon discounts')
  assert.equal(await GiftCard.count(), insufficientCount + 1, 'Rejected coupon purchase creates no additional card')

  await aliceBasket.update({ couponId: coupon.id })
  await aliceWallet.update({ balance: 300 })
  const purchase = await requestWithCsrf(alice, 'POST', '/rest/gift-cards/purchase', { denomination: 25 })
  assert.equal(purchase.status, 201)
  const purchasedCard = purchase.data.data as { id: number, code: string, amount: number, status: string }
  assert.match(purchasedCard.code, /^GC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
  assert.equal(purchasedCard.amount, 25)
  assert.equal(purchasedCard.status, 'active')
  assert.equal((await Wallet.findOne({ where: { userId: aliceUser.id } }))!.balance, 275)
  assert.equal((await Coupon.findByPk(coupon.id))!.usedCount, originalCouponUses, 'Basket coupon is ignored by gift-card purchase')
  assert.equal((await Basket.findByPk(aliceBasket.id))!.couponId, coupon.id)

  // Self-redemption is allowed: the purchased value is simply returned to the buyer's wallet once.
  const redeemOwn = await requestWithCsrf(alice, 'POST', '/rest/gift-cards/redeem', { code: `  ${purchasedCard.code.toLowerCase()}  ` })
  assert.equal(redeemOwn.status, 200, 'Redeem normalizes case and surrounding whitespace')
  assert.equal((redeemOwn.data.data as { amount: number }).amount, 25)
  assert.equal((await Wallet.findOne({ where: { userId: aliceUser.id } }))!.balance, 300)

  const genericError = 'Gift card code is invalid or unavailable'
  const beforeDoubleRedeemBalance = (await Wallet.findOne({ where: { userId: aliceUser.id } }))!.balance
  const doubleRedeem = await requestWithCsrf(alice, 'POST', '/rest/gift-cards/redeem', { code: purchasedCard.code })
  assert.equal(doubleRedeem.status, 400)
  assert.equal(doubleRedeem.data.error, genericError)
  assert.equal((await Wallet.findOne({ where: { userId: aliceUser.id } }))!.balance, beforeDoubleRedeemBalance)

  const crossUserRedeem = await requestWithCsrf(bob, 'POST', '/rest/gift-cards/redeem', { code: purchasedCard.code })
  assert.equal(crossUserRedeem.status, 400)
  assert.equal(crossUserRedeem.data.error, genericError)
  assert.equal((await Wallet.findOne({ where: { userId: bobUser.id } }))!.balance, 100)

  const alicePurchasedForBob = await GiftCard.create({
    code: 'GC-VVVV-VVVV-VVVV', amount: 25, purchasedByUserId: aliceUser.id,
    status: 'active', expiresAt: new Date(Date.now() + 60_000)
  })
  const bobRedeem = await requestWithCsrf(bob, 'POST', '/rest/gift-cards/redeem', { code: alicePurchasedForBob.code })
  assert.equal(bobRedeem.status, 200)
  assert.equal((await Wallet.findOne({ where: { userId: bobUser.id } }))!.balance, 125)

  const rollbackCard = await GiftCard.create({
    code: 'GC-UUUU-UUUU-UUUU', amount: 25, purchasedByUserId: aliceUser.id,
    status: 'active', expiresAt: new Date(Date.now() + 60_000)
  })
  await Wallet.destroy({ where: { userId: bobUser.id } })
  const failedWalletCredit = await requestWithCsrf(bob, 'POST', '/rest/gift-cards/redeem', { code: rollbackCard.code })
  assert.equal(failedWalletCredit.status, 404, 'A missing wallet must return a distinct error and abort redemption')
  assert.equal(failedWalletCredit.data.code, 'WALLET_NOT_FOUND')
  const cardAfterRollback = await GiftCard.findByPk(rollbackCard.id)
  assert.equal(cardAfterRollback?.status, 'active')
  assert.equal(cardAfterRollback?.redeemedByUserId, null)
  await Wallet.create({ userId: bobUser.id, balance: 125 })

  const concurrentCard = await GiftCard.create({
    code: 'GC-ZZZZ-ZZZZ-ZZZZ', amount: 50, purchasedByUserId: aliceUser.id,
    status: 'active', expiresAt: new Date(Date.now() + 60_000)
  })
  const beforeConcurrentBalance = (await Wallet.findOne({ where: { userId: aliceUser.id } }))!.balance
  const concurrentResults = await Promise.all([
    requestWithCsrf(alice, 'POST', '/rest/gift-cards/redeem', { code: concurrentCard.code }),
    requestWithCsrf(alice, 'POST', '/rest/gift-cards/redeem', { code: concurrentCard.code })
  ])
  assert.equal(concurrentResults.filter((result) => result.status === 200).length, 1, JSON.stringify(concurrentResults.map(({ status, data }) => ({ status, data }))))
  assert.equal(concurrentResults.filter((result) => result.status !== 200).length, 1)
  assert.equal((await Wallet.findOne({ where: { userId: aliceUser.id } }))!.balance, beforeConcurrentBalance + 50)

  const expiredCard = await GiftCard.create({
    code: 'GC-YYYY-YYYY-YYYY', amount: 25, purchasedByUserId: aliceUser.id,
    status: 'active', expiresAt: new Date(Date.now() - 60_000)
  })
  const voidCard = await GiftCard.create({
    code: 'GC-XXXX-XXXX-XXXX', amount: 25, purchasedByUserId: aliceUser.id,
    status: 'void', expiresAt: new Date(Date.now() + 60_000)
  })
  const unknownCode = await requestWithCsrf(alice, 'POST', '/rest/gift-cards/redeem', { code: 'GC-AAAA-AAAA-AAAA' })
  const expiredCode = await requestWithCsrf(alice, 'POST', '/rest/gift-cards/redeem', { code: expiredCard.code })
  const voidCode = await requestWithCsrf(alice, 'POST', '/rest/gift-cards/redeem', { code: voidCard.code })
  const redeemedCode = await requestWithCsrf(alice, 'POST', '/rest/gift-cards/redeem', { code: purchasedCard.code })
  for (const result of [unknownCode, expiredCode, voidCode, redeemedCode]) {
    assert.equal(result.status, 400)
    assert.equal(result.data.error, genericError)
    assert.equal(result.data.code, 'INVALID_GIFT_CARD')
  }
  assert.equal((await Wallet.findOne({ where: { userId: aliceUser.id } }))!.balance, beforeConcurrentBalance + 50)

  const bobPurchase = await requestWithCsrf(bob, 'POST', '/rest/gift-cards/purchase', { denomination: 25 })
  assert.equal(bobPurchase.status, 201)
  const bobCard = bobPurchase.data.data as { code: string }
  const aliceCards = (await alice.request('GET', '/rest/gift-cards')).data.data as Array<Record<string, unknown> & { code: string, status: string }>
  const bobCards = (await bob.request('GET', '/rest/gift-cards')).data.data as Array<Record<string, unknown> & { code: string, status: string }>
  assert.ok(aliceCards.some((card) => card.code === purchasedCard.code))
  assert.ok(aliceCards.some((card) => card.code === concurrentCard.code))
  assert.ok(aliceCards.some((card) => card.code === alicePurchasedForBob.code && card.status === 'redeemed'), 'The purchaser sees the redeemed status')
  assert.ok(!aliceCards.some((card) => card.code === bobCard.code), 'Alice must not see Bob\'s purchased code')
  assert.ok(bobCards.some((card) => card.code === bobCard.code), 'Bob sees cards he purchased')
  assert.ok(bobCards.some((card) => card.code === alicePurchasedForBob.code && card.status === 'redeemed'), 'The redeemer sees the same redeemed card')
  assert.ok(!bobCards.some((card) => card.code === concurrentCard.code), 'Bob does not see Alice\'s other cards')
  const publicCardFields = ['id', 'code', 'amount', 'status', 'purchasedAt', 'redeemedAt', 'expiresAt'].sort()
  for (const card of [...aliceCards, ...bobCards]) {
    assert.deepEqual(Object.keys(card).sort(), publicCardFields, 'Gift-card DTOs expose only the documented card fields')
  }

  const adminSecret = 'GC-NNNN-NNNN-NNNN'
  const adminVoidSecret = 'GC-MMMM-MMMM-MMMM'
  const adminBalanceBeforePurchase = (await Wallet.findOne({ where: { userId: adminUser.id } }))!.balance
  const adminPurchase = await requestWithCsrf(admin, 'POST', '/rest/gift-cards/purchase', { denomination: 25 })
  assert.equal(adminPurchase.status, 201)
  const adminPurchasedCard = adminPurchase.data.data as { code: string, amount: number, status: string }
  assert.match(adminPurchasedCard.code, /^GC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
  assert.equal(adminPurchasedCard.amount, 25)
  assert.equal(adminPurchasedCard.status, 'active')
  const adminRedeem = await requestWithCsrf(admin, 'POST', '/rest/gift-cards/redeem', { code: adminPurchasedCard.code })
  assert.equal(adminRedeem.status, 200, 'Admin can redeem the full code returned by purchase')
  assert.equal((await Wallet.findOne({ where: { userId: adminUser.id } }))!.balance, adminBalanceBeforePurchase)

  await GiftCard.create({ code: adminSecret, amount: 100, purchasedByUserId: adminUser.id, status: 'active', expiresAt: new Date(Date.now() + 60_000) })
  await GiftCard.create({ code: adminVoidSecret, amount: 100, purchasedByUserId: adminUser.id, status: 'void', expiresAt: new Date(Date.now() + 60_000) })
  const adminCards = (await admin.request('GET', '/rest/gift-cards')).data.data as Array<Record<string, unknown> & { code: string, status: string }>
  assert.ok(adminCards.some((card) => card.code === adminPurchasedCard.code && card.status === 'redeemed'))
  assert.ok(adminCards.some((card) => card.code === adminSecret && card.status === 'active'), 'Admin sees full code for own active card')
  assert.ok(adminCards.some((card) => card.code === adminVoidSecret && card.status === 'void'), 'Admin sees full code for own void card')
  for (const card of adminCards) {
    assert.deepEqual(Object.keys(card).sort(), publicCardFields, 'Admin owner response uses the same explicit DTO allowlist')
  }

  await GiftCard.destroy({ where: {} })
  await aliceWallet.update({ balance: originalAliceBalance })
  await Wallet.update({ balance: originalBobBalance }, { where: { userId: bobUser.id } })
  await aliceBasket.update({ couponId: originalCouponId })
})

test('Step 6: Admin access, atomic audits, safe support and gift-card responses, and KPI accuracy', async () => {
  await seedDatabase(true)
  const adminUser = await User.findOne({ where: { email: 'admin@secureshop.local' } })
  const aliceUser = await User.findOne({ where: { email: 'customer@secureshop.local' } })
  const bobUser = await User.findOne({ where: { email: 'bob@secureshop.local' } })
  assert.ok(adminUser && aliceUser && bobUser)
  const admin = new TestClient(baseUrl)
  admin.cookies.set('jwt', signJwt({ id: adminUser.id, email: adminUser.email, role: 'admin' }).token)
  const alice = new TestClient(baseUrl)
  alice.cookies.set('jwt', signJwt({ id: aliceUser.id, email: aliceUser.email, role: 'customer' }).token)
  const bob = new TestClient(baseUrl)
  bob.cookies.set('jwt', signJwt({ id: bobUser.id, email: bobUser.email, role: 'customer' }).token)
  const anonymous = new TestClient(baseUrl)
  const order = await Order.findOne({ where: { userId: aliceUser.id } })
  assert.ok(order)
  const [seedUsers, seedProducts, seedOrders, seedOpenTickets, seedActiveCoupons] = await Promise.all([
    User.count(), Product.count({ where: { isDeleted: false } }), Order.findAll(),
    SupportTicket.count({ where: { status: ['open', 'pending'] } }), Coupon.count({ where: { isActive: true } })
  ])
  const seededGrossRevenue = Number(seedOrders.filter((entry) => ['Confirmed', 'Processing', 'Shipped', 'Delivered'].includes(entry.status)).reduce((sum, entry) => sum + Number(entry.totalPaid), 0).toFixed(2))
  const seededKpis = (await admin.request('GET', '/api/admin/overview')).data.data as Record<string, number>
  assert.equal(seededKpis.users, seedUsers)
  assert.equal(seededKpis.activeProducts, seedProducts)
  assert.equal(seededKpis.orders, seedOrders.length)
  assert.equal(seededKpis.grossRevenue, seededGrossRevenue)
  assert.equal(seededKpis.openTickets, seedOpenTickets)
  assert.equal(seededKpis.activeCoupons, seedActiveCoupons)

  // Every Step 6 URL + method is tested independently for anonymous and regular-user access.
  const protectedReads: Array<[string, string]> = [
    ['GET', '/api/admin/overview'],
    ['GET', '/api/admin/orders'],
    ['GET', '/api/admin/support/tickets'],
    ['GET', '/api/admin/gift-cards'],
    ['GET', '/api/admin/audit-logs']
  ]
  const protectedWrites: Array<[string, string, unknown]> = [
    ['PATCH', `/api/admin/orders/${order.id}`, { status: order.status }],
    ['PATCH', `/api/admin/support/tickets/1`, { status: 'open' }]
  ]
  for (const [method, url] of protectedReads) {
    assert.equal((await anonymous.request(method, url)).status, 401, `Anonymous ${method} ${url}`)
    assert.equal((await alice.request(method, url)).status, 403, `Alice ${method} ${url}`)
    assert.equal((await bob.request(method, url)).status, 403, `Bob ${method} ${url}`)
  }
  for (const [method, url, body] of protectedWrites) {
    assert.equal((await requestWithCsrf(anonymous, method, url, body)).status, 401, `Anonymous ${method} ${url}`)
    assert.equal((await requestWithCsrf(alice, method, url, body)).status, 403, `Alice ${method} ${url}`)
    assert.equal((await requestWithCsrf(bob, method, url, body)).status, 403, `Bob ${method} ${url}`)
  }
  for (const [method, url] of protectedReads) assert.equal((await admin.request(method, url)).status, 200)

  // Order status schema rejects invalid values, extra fields, missing rows, and malformed IDs.
  const originalOrderStatus = order.status
  for (const status of ['Refunded', 'cancelled', '', null]) {
    assert.equal((await requestWithCsrf(admin, 'PATCH', `/api/admin/orders/${order.id}`, { status })).status, 400)
  }
  assert.equal((await requestWithCsrf(admin, 'PATCH', `/api/admin/orders/${order.id}`, { status: 'Processing', totalPaid: 0, userId: 2 })).status, 400)
  assert.equal((await requestWithCsrf(admin, 'PATCH', '/api/admin/orders/99999999', { status: 'Processing' })).status, 404)
  assert.equal((await requestWithCsrf(admin, 'PATCH', '/api/admin/orders/not-a-number', { status: 'Processing' })).status, 400)

  const auditCountBeforeOrderChange = await AuditLog.count({ where: { targetType: 'Order', targetId: order.id } })
  const statusChange = await requestWithCsrf(admin, 'PATCH', `/api/admin/orders/${order.id}`, { status: 'Processing' })
  assert.equal(statusChange.status, 200)
  assert.equal((await Order.findByPk(order.id))?.status, 'Processing')
  assert.equal(await AuditLog.count({ where: { targetType: 'Order', targetId: order.id } }), auditCountBeforeOrderChange + 1, 'A successful status change writes exactly one audit row')

  // Force the audit insert to fail and prove the status update rolls back with it.
  const auditCountBeforeRollback = await AuditLog.count({ where: { targetType: 'Order', targetId: order.id } })
  await sequelize.query('CREATE TRIGGER fail_admin_audit BEFORE INSERT ON AuditLogs BEGIN SELECT RAISE(FAIL, \'forced audit failure\'); END;')
  try {
    const failedAuditWrite = await requestWithCsrf(admin, 'PATCH', `/api/admin/orders/${order.id}`, { status: 'Shipped' })
    assert.equal(failedAuditWrite.status, 500)
  } finally {
    await sequelize.query('DROP TRIGGER IF EXISTS fail_admin_audit')
  }
  assert.equal((await Order.findByPk(order.id))?.status, 'Processing', 'Order update must roll back if its audit insert fails')
  assert.equal(await AuditLog.count({ where: { targetType: 'Order', targetId: order.id } }), auditCountBeforeRollback)

  // Cancellation changes only the order status + updatedAt and writes its audit row; it does not refund or adjust wallet balances.
  const walletBalancesBeforeCancel = (await Wallet.findAll({ attributes: ['userId', 'balance'], order: [['userId', 'ASC']] })).map((wallet) => [wallet.userId, wallet.balance])
  const orderSnapshotBeforeCancel = await Order.findByPk(order.id)
  assert.ok(orderSnapshotBeforeCancel)
  const rowCountsBeforeCancel = await databaseTableCounts()
  const grossBeforeCancel = Number(((await admin.request('GET', '/api/admin/overview')).data.data as { grossRevenue: number }).grossRevenue)
  const orderDataBeforeCancel = orderSnapshotBeforeCancel.toJSON() as Record<string, unknown>
  delete orderDataBeforeCancel.status
  delete orderDataBeforeCancel.updatedAt
  const cancel = await requestWithCsrf(admin, 'PATCH', `/api/admin/orders/${order.id}`, { status: 'Cancelled' })
  assert.equal(cancel.status, 200)
  const orderAfterCancel = await Order.findByPk(order.id)
  assert.equal(orderAfterCancel?.status, 'Cancelled')
  const orderDataAfterCancel = orderAfterCancel!.toJSON() as Record<string, unknown>
  delete orderDataAfterCancel.status
  delete orderDataAfterCancel.updatedAt
  assert.deepEqual(orderDataAfterCancel, orderDataBeforeCancel, 'Cancellation must not change any other order fields')
  assert.deepEqual((await Wallet.findAll({ attributes: ['userId', 'balance'], order: [['userId', 'ASC']] })).map((wallet) => [wallet.userId, wallet.balance]), walletBalancesBeforeCancel)
  const rowCountsAfterCancel = await databaseTableCounts()
  for (const [tableName, countBefore] of rowCountsBeforeCancel) {
    const expectedCount = tableName === 'AuditLogs' ? countBefore + 1 : countBefore
    assert.equal(rowCountsAfterCancel.get(tableName), expectedCount, `Cancellation must not add/remove rows in ${tableName}`)
  }
  const grossAfterCancel = Number(((await admin.request('GET', '/api/admin/overview')).data.data as { grossRevenue: number }).grossRevenue)
  assert.equal(grossAfterCancel, Number((grossBeforeCancel - orderSnapshotBeforeCancel.totalPaid).toFixed(2)), 'Cancelled order value is excluded from gross revenue')
  await requestWithCsrf(admin, 'PATCH', `/api/admin/orders/${order.id}`, { status: originalOrderStatus })

  // Support ticket status is strict and audited; customer-authored XSS is sanitized before storage and admin response.
  const ticketCreate = await requestWithCsrf(alice, 'POST', '/rest/support/tickets', {
    subject: '<img src=x onerror=alert(1)>', category: 'other', body: 'Initial question from Alice.'
  })
  assert.equal(ticketCreate.status, 201, JSON.stringify(ticketCreate.data))
  const ticketId = (ticketCreate.data.data as { id: number }).id
  const xssReply = await requestWithCsrf(alice, 'POST', `/rest/support/tickets/${ticketId}/messages`, { body: 'Please inspect <script>alert(1)</script>' })
  assert.equal(xssReply.status, 201, JSON.stringify(xssReply.data))
  const adminTickets = (await admin.request('GET', '/api/admin/support/tickets')).data.data as Array<{ id: number, subject: string, messages: Array<{ body: string }> }>
  const safeTicket = adminTickets.find((ticket) => ticket.id === ticketId)
  assert.ok(safeTicket)
  assert.equal(safeTicket.subject, 'Support request')
  assert.ok(safeTicket.messages.some((message) => message.body === 'Please inspect'))
  assert.ok(!JSON.stringify(safeTicket).match(/[<>]|onerror=|<script/i), 'Admin ticket response must contain no markup or executable attributes')

  const missingTicketId = 99999999
  const missingTicketAuditCount = await AuditLog.count({ where: { targetType: 'SupportTicket', targetId: missingTicketId } })
  const missingTicketUpdate = await requestWithCsrf(admin, 'PATCH', `/api/admin/support/tickets/${missingTicketId}`, { status: 'resolved' })
  assert.equal(missingTicketUpdate.status, 404)
  assert.equal(await AuditLog.count({ where: { targetType: 'SupportTicket', targetId: missingTicketId } }), missingTicketAuditCount)

  const ticketAuditCount = await AuditLog.count({ where: { targetType: 'SupportTicket', targetId: ticketId } })
  assert.equal((await requestWithCsrf(admin, 'PATCH', `/api/admin/support/tickets/${ticketId}`, { status: 'resolved' })).status, 200)
  assert.equal(await AuditLog.count({ where: { targetType: 'SupportTicket', targetId: ticketId } }), ticketAuditCount + 1)
  assert.equal((await requestWithCsrf(admin, 'PATCH', `/api/admin/support/tickets/${ticketId}`, { status: 'escalated' })).status, 400)
  assert.equal((await requestWithCsrf(admin, 'PATCH', `/api/admin/support/tickets/${ticketId}`, { status: 'closed', userId: bobUser.id })).status, 400)

  const adminViewSource = fs.readFileSync(path.resolve(process.cwd(), 'frontend', 'public', 'js', 'views', 'admin.js'), 'utf8')
  assert.ok(adminViewSource.includes("h('td', { text: ticket.subject })"))
  assert.ok(adminViewSource.includes("h('li', { text: message.body })"))
  assert.ok(!adminViewSource.includes('innerHTML'), 'Admin ticket fields must not be assigned through innerHTML')
  assert.ok(adminViewSource.includes("document.addEventListener('keydown', onEscape)"))
  assert.ok(adminViewSource.includes("event.key === 'Escape') finish(false)"))
  for (const confirmation of ['Deactivate account?', 'Delete product?', 'Deactivate coupon?', 'Cancel order?', 'Close support ticket?']) {
    assert.ok(adminViewSource.includes(confirmation), `Expected destructive action confirmation: ${confirmation}`)
  }
  assert.ok(adminViewSource.includes("apiFetch(`/api/admin/products/${product.id}`, { method: 'PUT', json: payload })"), 'Edit Product must save through apiFetch')
  const apiSource = fs.readFileSync(path.resolve(process.cwd(), 'frontend', 'public', 'js', 'api.js'), 'utf8')
  assert.ok(apiSource.includes("headers.set('X-CSRF-Token', csrfToken)"), 'apiFetch must attach CSRF tokens to writes')
  const mainSource = fs.readFileSync(path.resolve(process.cwd(), 'frontend', 'public', 'js', 'main.js'), 'utf8')
  assert.ok(mainSource.includes("classList.toggle('hidden', !isLoggedIn || user.role !== 'admin')"), 'Admin link is hidden for non-admin users')
  assert.ok(mainSource.includes("if (state.user?.role !== 'admin') { navigate('#/'); return }"), 'Non-admin #/admin access redirects before renderAdmin()')

  // Admin gift-card DTO masks all codes, including redeemed ones, and the codes do not escape through other admin payloads.
  const privateCodes = ['GC-ABCD-EFGH-JKLM', 'GC-NPQR-STUV-WXYZ', 'GC-2345-6789-ABCD', 'GC-EFGH-JKLM-NPQR']
  const testCards = await Promise.all([
    GiftCard.create({ code: privateCodes[0], amount: 25, purchasedByUserId: aliceUser.id, status: 'active', expiresAt: new Date(Date.now() + 60_000) }),
    GiftCard.create({ code: privateCodes[1], amount: 25, purchasedByUserId: aliceUser.id, status: 'void', expiresAt: new Date(Date.now() + 60_000) }),
    GiftCard.create({ code: privateCodes[2], amount: 25, purchasedByUserId: aliceUser.id, status: 'active', expiresAt: new Date(Date.now() - 60_000) }),
    GiftCard.create({ code: privateCodes[3], amount: 25, purchasedByUserId: aliceUser.id, redeemedByUserId: bobUser.id, status: 'redeemed', expiresAt: new Date(Date.now() + 60_000) })
  ])
  const cardResponse = await admin.request('GET', '/api/admin/gift-cards')
  assert.equal(cardResponse.status, 200)
  const adminCards = cardResponse.data.data as Array<{ id: number, code: string, status: string }>
  for (const [index, card] of testCards.entries()) {
    const dto = adminCards.find((entry) => entry.id === card.id)
    assert.ok(dto)
    assert.equal(dto.code, `GC-****-****-${privateCodes[index].slice(-4)}`)
    assert.ok(!JSON.stringify(dto).includes(privateCodes[index]))
  }
  const overviewResponse = await admin.request('GET', '/api/admin/overview')
  const preAuditResponse = await admin.request('GET', '/api/admin/audit-logs')
  const otherAdminResponses = await Promise.all([
    admin.request('GET', '/api/admin/users'), admin.request('GET', '/api/admin/products'),
    admin.request('GET', '/api/admin/coupons'), admin.request('GET', '/api/admin/orders'),
    admin.request('GET', '/api/admin/support/tickets')
  ])
  for (const payload of [cardResponse.data, overviewResponse.data, preAuditResponse.data, ...otherAdminResponses.map((response) => response.data)]) {
    for (const code of privateCodes) assert.ok(!JSON.stringify(payload).includes(code))
  }

  // All current admin mutation routes, including role change, have one audit row per successful operation.
  const bobRoleChange = await requestWithCsrf(admin, 'PATCH', `/api/admin/users/${bobUser.id}`, { role: 'admin' })
  assert.equal(bobRoleChange.status, 200)
  assert.equal(await AuditLog.count({ where: { targetType: 'User', targetId: bobUser.id, action: 'user.updated' } }), 1)
  assert.equal((await requestWithCsrf(admin, 'PATCH', `/api/admin/users/${bobUser.id}`, { role: 'customer' })).status, 200)
  const bobDeactivate = await requestWithCsrf(admin, 'DELETE', `/api/admin/users/${bobUser.id}`, {})
  assert.equal(bobDeactivate.status, 200)
  assert.equal(await AuditLog.count({ where: { targetType: 'User', targetId: bobUser.id, action: 'user.deactivated' } }), 1)
  assert.equal((await requestWithCsrf(admin, 'PATCH', `/api/admin/users/${bobUser.id}`, { isActive: true })).status, 200)

  // Self-demotion/deactivation/deletion are rejected even with a sole admin; this is stricter than a conditional last-admin check.
  assert.equal(await User.count({ where: { role: 'admin', isActive: true } }), 1)
  assert.equal((await requestWithCsrf(admin, 'PATCH', `/api/admin/users/${adminUser.id}`, { role: 'customer' })).status, 400)
  assert.equal((await requestWithCsrf(admin, 'PATCH', `/api/admin/users/${adminUser.id}`, { isActive: false })).status, 400)
  assert.equal((await requestWithCsrf(admin, 'DELETE', `/api/admin/users/${adminUser.id}`, {})).status, 400)
  assert.equal(await User.count({ where: { role: 'admin', isActive: true } }), 1)

  const createdProduct = await requestWithCsrf(admin, 'POST', '/api/admin/products', {
    name: 'Audit Test Product', description: 'Product for verifying audit coverage.', category: 'Testing', price: 12.5, stock: 3
  })
  assert.equal(createdProduct.status, 201)
  const productId = (createdProduct.data.data as { id: number }).id
  assert.equal(await AuditLog.count({ where: { targetType: 'Product', targetId: productId, action: 'product.created' } }), 1)
  assert.equal((await requestWithCsrf(admin, 'PUT', `/api/admin/products/${productId}`, { name: 'Updated Audit Product' })).status, 200)
  assert.equal(await AuditLog.count({ where: { targetType: 'Product', targetId: productId, action: 'product.updated' } }), 1)
  assert.equal((await requestWithCsrf(admin, 'DELETE', `/api/admin/products/${productId}`, {})).status, 200)
  assert.equal(await AuditLog.count({ where: { targetType: 'Product', targetId: productId, action: 'product.deleted' } }), 1)
  assert.ok(await Quantity.findOne({ where: { productId } }), 'Product deletion is a soft-delete; its stock row is retained')

  const couponCode = `AUDIT${Date.now().toString().slice(-6)}`
  const createdCoupon = await requestWithCsrf(admin, 'POST', '/api/admin/coupons', { code: couponCode, discountPercent: 12, maxUses: 5 })
  assert.equal(createdCoupon.status, 201)
  const couponId = (createdCoupon.data.data as { id: number }).id
  assert.equal(await AuditLog.count({ where: { targetType: 'Coupon', targetId: couponId, action: 'coupon.created' } }), 1)
  assert.equal((await requestWithCsrf(admin, 'PATCH', `/api/admin/coupons/${couponId}`, { maxUses: 6 })).status, 200)
  assert.equal(await AuditLog.count({ where: { targetType: 'Coupon', targetId: couponId, action: 'coupon.updated' } }), 1)
  assert.equal((await requestWithCsrf(admin, 'DELETE', `/api/admin/coupons/${couponId}`, {})).status, 200)
  assert.equal(await AuditLog.count({ where: { targetType: 'Coupon', targetId: couponId, action: 'coupon.deactivated' } }), 1)

  // The audit API is read-only: all conventional mutation methods return 404 and leave rows unchanged.
  const immutableAuditCount = await AuditLog.count()
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const url of ['/api/admin/audit-logs', `/api/admin/audit-logs/${ticketId}`]) {
      const result = await requestWithCsrf(admin, method, url, { summary: 'tamper attempt' })
      assert.equal(result.status, 404, `${method} ${url} mutation must not be routed`)
    }
  }
  assert.equal(await AuditLog.count(), immutableAuditCount)

  // Create more than 100 dated rows to verify cap and descending order deterministically.
  const timestampBase = Date.now() + 120_000
  const paginationRows = await AuditLog.bulkCreate(Array.from({ length: 105 }, (_, index) => ({
    actorUserId: adminUser.id, action: 'test.pagination', targetType: 'Test', targetId: index,
    summary: 'Safe pagination test summary', createdAt: new Date(timestampBase + index * 1000), updatedAt: new Date(timestampBase + index * 1000)
  })))
  const auditResponse = await admin.request('GET', '/api/admin/audit-logs')
  assert.equal(auditResponse.status, 200)
  const auditEntries = auditResponse.data.data as Array<{ actorUserId: number, action: string, targetId: number | null, summary: string, createdAt: string }>
  assert.equal(auditEntries.length, 100)
  assert.equal(auditEntries[0].targetId, 104, 'Newest audit row must be returned first')
  assert.ok(auditEntries.every((entry, index) => index === 0 || Date.parse(auditEntries[index - 1].createdAt) >= Date.parse(entry.createdAt)), 'Audit rows must be newest first')
  const alicePasswordHash = aliceUser.passwordHash
  const bobPasswordHash = bobUser.passwordHash
  const sensitiveValues = [adminUser.passwordHash, alicePasswordHash, bobPasswordHash, ...[admin, alice, bob].flatMap((client) => [client.cookies.get('jwt') || '', client.cookies.get('csrf_token') || '']), ...privateCodes].filter(Boolean)
  for (const entry of auditEntries) {
    for (const sensitiveValue of sensitiveValues) assert.ok(!entry.summary.includes(sensitiveValue), 'Audit summary must not contain credentials, tokens, or gift-card codes')
  }
  const allAuditRows = await AuditLog.findAll({ attributes: ['summary'] })
  for (const entry of allAuditRows) {
    for (const sensitiveValue of sensitiveValues) assert.ok(!entry.summary.includes(sensitiveValue), 'No stored audit summary may contain credentials, tokens, or gift-card codes')
  }

  // The KPI contract is computed from the current seeded/test database state; cancelled orders are excluded from gross revenue.
  const [expectedUsers, expectedProducts, currentOrders, expectedOpenTickets, expectedCoupons] = await Promise.all([
    User.count(), Product.count({ where: { isDeleted: false } }), Order.findAll(),
    SupportTicket.count({ where: { status: ['open', 'pending'] } }), Coupon.count({ where: { isActive: true } })
  ])
  const expectedGrossRevenue = Number(currentOrders.filter((entry) => ['Confirmed', 'Processing', 'Shipped', 'Delivered'].includes(entry.status)).reduce((sum, entry) => sum + Number(entry.totalPaid), 0).toFixed(2))
  const liveOverview = await admin.request('GET', '/api/admin/overview')
  const kpis = liveOverview.data.data as Record<string, number>
  assert.equal(kpis.users, expectedUsers)
  assert.equal(kpis.activeProducts, expectedProducts)
  assert.equal(kpis.orders, currentOrders.length)
  assert.equal(kpis.grossRevenue, expectedGrossRevenue)
  assert.equal(kpis.openTickets, expectedOpenTickets)
  assert.equal(kpis.activeCoupons, expectedCoupons)
  assert.ok(!currentOrders.filter((entry) => entry.status === 'Cancelled').some((entry) => Number(entry.totalPaid) > 0 && expectedGrossRevenue < Number(entry.totalPaid)), 'Cancelled order totals must not contribute to gross revenue')

  await AuditLog.destroy({ where: { id: paginationRows.map((entry) => entry.id) } })
  await GiftCard.destroy({ where: { id: testCards.map((card) => card.id) } })
  await SupportTicket.destroy({ where: { id: ticketId } })
  await SupportMessage.destroy({ where: { ticketId } })
  await Product.destroy({ where: { id: productId } })
  await Quantity.destroy({ where: { productId } })
  await Coupon.destroy({ where: { id: couponId } })
  await Order.update({ status: originalOrderStatus }, { where: { id: order.id } })
})

test('Step 7: Phase 2 hardening — token revocation, lockout, atomic stock/coupon races, uploads, search escaping, CSRF Referer & admin guards', async () => {
  const prevAuthLimit = process.env.AUTH_RATE_LIMIT_MAX
  process.env.AUTH_RATE_LIMIT_MAX = '100'
  try {
  await seedDatabase(true)
  const aliceUser = await User.findOne({ where: { email: 'customer@secureshop.local' } })
  const bobUser = await User.findOne({ where: { email: 'bob@secureshop.local' } })
  const adminUser = await User.findOne({ where: { email: 'admin@secureshop.local' } })
  assert.ok(aliceUser && bobUser && adminUser)

  // 1. Password reset revokes pre-reset JWTs via tokenVersion
  const resetClient = new TestClient(baseUrl)
  const reg = await resetClient.request('POST', '/rest/user/register', {
    json: {
      email: 'reset.hardening@example.com',
      password: 'OldPassword#2026!',
      name: 'Reset Hardening'
    }
  })
  assert.equal(reg.status, 201)
  assert.equal((await resetClient.request('POST', '/rest/user/verify-email', { json: { token: reg.data.devVerificationToken } })).status, 200)
  assert.equal((await resetClient.request('POST', '/rest/user/login', { json: { email: 'reset.hardening@example.com', password: 'OldPassword#2026!' } })).status, 200)
  assert.equal((await resetClient.request('GET', '/rest/user/profile')).status, 200)
  const resetReq = await resetClient.request('POST', '/rest/user/reset-password', { json: { email: 'reset.hardening@example.com' } })
  assert.equal(resetReq.status, 200)
  assert.ok(resetReq.data.devResetToken)
  const confirmReset = await resetClient.request('POST', '/rest/user/reset-password/confirm', {
    json: {
      token: resetReq.data.devResetToken,
      newPassword: 'NewPassword#2026!'
    }
  })
  assert.equal(confirmReset.status, 200)
  assert.equal((await resetClient.request('GET', '/rest/user/profile')).status, 401, 'Pre-reset JWT must be rejected on protected endpoints')
  assert.equal((await resetClient.request('GET', '/rest/user/session')).data.data, null, 'Pre-reset JWT must be cleared on session probe')

  // 2. Account lockout after 5 wrong passwords on an existing account
  const lockClient = new TestClient(baseUrl)
  const lockCsrf = await lockClient.ensureCsrf()
  const lockUser = await User.findOne({ where: { email: 'reset.hardening@example.com' } })
  assert.ok(lockUser)
  for (let i = 0; i < 5; i++) {
    await lockUser.update({ failedLoginAttempts: i, lockedUntil: null })
    const failed = await lockClient.request('POST', '/rest/user/login', {
      json: { email: 'reset.hardening@example.com', password: 'WrongPassword#123!' },
      headers: { 'X-CSRF-Token': lockCsrf }
    })
    assert.equal(failed.status, 401)
  }
  const lockedAttempt = await lockClient.request('POST', '/rest/user/login', {
    json: { email: 'reset.hardening@example.com', password: 'NewPassword#2026!' },
    headers: { 'X-CSRF-Token': lockCsrf }
  })
  assert.equal(lockedAttempt.status, 429)
  assert.equal(lockedAttempt.data.code, 'ACCOUNT_LOCKED')

  // 3. Production mode never leaks devVerificationToken, devResetToken, or couponCode
  const prevNodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  try {
    const prodClient = new TestClient(baseUrl)
    const prodReg = await prodClient.request('POST', '/rest/user/register', {
      json: {
        email: 'prod.check@example.com',
        password: 'ProdPassword#2026!',
        name: 'Prod Check'
      }
    })
    assert.equal(prodReg.status, 201)
    assert.equal('devVerificationToken' in prodReg.data, false)
    const prodReset = await prodClient.request('POST', '/rest/user/reset-password', { json: { email: 'prod.check@example.com' } })
    assert.equal(prodReset.status, 200)
    assert.equal('devResetToken' in prodReset.data, false)
    const prodNews = await prodClient.request('POST', '/rest/newsletter/subscribe', { json: { email: 'prod.news@example.com' } })
    assert.equal(prodNews.status, 201)
    assert.equal('couponCode' in prodNews.data, false)
  } finally {
    process.env.NODE_ENV = prevNodeEnv
  }

  // 4. Cross-user concurrent checkout race on 1 remaining stock unit
  const alice = new TestClient(baseUrl)
  alice.cookies.set('jwt', signJwt({ id: aliceUser.id, email: aliceUser.email, role: 'customer', tokenVersion: aliceUser.tokenVersion }).token)
  const bob = new TestClient(baseUrl)
  bob.cookies.set('jwt', signJwt({ id: bobUser.id, email: bobUser.email, role: 'customer', tokenVersion: bobUser.tokenVersion }).token)
  const admin = new TestClient(baseUrl)
  admin.cookies.set('jwt', signJwt({ id: adminUser.id, email: adminUser.email, role: 'admin', tokenVersion: adminUser.tokenVersion }).token)

  const scarceProduct = await Product.create({
    name: 'Scarce Hardening Item',
    description: 'Single-unit concurrency test item.',
    price: 10,
    category: 'Testing',
    imageUrl: ''
  })
  await Quantity.create({ productId: scarceProduct.id, quantity: 1 })
  await BasketItem.destroy({ where: { basketId: (await Basket.findOne({ where: { userId: aliceUser.id } }))!.id } })
  await BasketItem.destroy({ where: { basketId: (await Basket.findOne({ where: { userId: bobUser.id } }))!.id } })
  assert.equal((await alice.request('POST', '/api/BasketItems', { json: { productId: scarceProduct.id, quantity: 1 } })).status, 201)
  assert.equal((await bob.request('POST', '/api/BasketItems', { json: { productId: scarceProduct.id, quantity: 1 } })).status, 201)
  const stockRace = await Promise.all([
    requestWithCsrf(alice, 'POST', '/rest/checkout', { shippingAddress: '10 Alice Way, Cairo' }),
    requestWithCsrf(bob, 'POST', '/rest/checkout', { shippingAddress: '20 Bob Way, Giza' })
  ])
  assert.equal(stockRace.filter((r) => r.status === 201).length, 1)
  assert.equal(stockRace.filter((r) => r.status === 409 && r.data.code === 'INSUFFICIENT_STOCK').length, 1)
  assert.equal((await Quantity.findOne({ where: { productId: scarceProduct.id } }))!.quantity, 0)

  // 5. Cross-user concurrent checkout race on maxUses=1 coupon
  await Quantity.update({ quantity: 5 }, { where: { productId: scarceProduct.id } })
  await BasketItem.destroy({ where: { basketId: (await Basket.findOne({ where: { userId: aliceUser.id } }))!.id } })
  await BasketItem.destroy({ where: { basketId: (await Basket.findOne({ where: { userId: bobUser.id } }))!.id } })
  const oneShotCoupon = await Coupon.create({
    code: 'ONESHOT15',
    discountPercent: 15,
    maxUses: 1,
    usedCount: 0,
    expiresAt: new Date(Date.now() + 86_400_000),
    isActive: true
  })
  assert.equal((await alice.request('POST', '/api/BasketItems', { json: { productId: scarceProduct.id, quantity: 1 } })).status, 201)
  assert.equal((await bob.request('POST', '/api/BasketItems', { json: { productId: scarceProduct.id, quantity: 1 } })).status, 201)
  assert.equal((await alice.request('POST', '/rest/basket/coupon', { json: { code: 'ONESHOT15' } })).status, 200)
  assert.equal((await bob.request('POST', '/rest/basket/coupon', { json: { code: 'ONESHOT15' } })).status, 200)
  const couponRace = await Promise.all([
    requestWithCsrf(alice, 'POST', '/rest/checkout', { shippingAddress: '10 Alice Way, Cairo' }),
    requestWithCsrf(bob, 'POST', '/rest/checkout', { shippingAddress: '20 Bob Way, Giza' })
  ])
  assert.equal(couponRace.filter((r) => r.status === 201).length, 1)
  assert.equal(couponRace.filter((r) => r.status === 409 && r.data.code === 'COUPON_EXHAUSTED').length, 1)
  assert.equal((await Coupon.findByPk(oneShotCoupon.id))!.usedCount, 1)

  // 6. Upload security: ext/MIME mismatch, >2MB 413, PDF sandbox + attachment, traversal
  const aliceCsrf = await alice.ensureCsrf()
  const mismatchedForm = new FormData()
  mismatchedForm.append('file', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/png' }), 'mismatch.jpg')
  const mismatchRes = await fetch(`${baseUrl}/rest/file-upload`, {
    method: 'POST',
    headers: { Cookie: [...alice.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '), 'X-CSRF-Token': aliceCsrf },
    body: mismatchedForm
  })
  assert.equal(mismatchRes.status, 400)

  const hugeForm = new FormData()
  hugeForm.append('file', new Blob([Buffer.alloc(2 * 1024 * 1024 + 10, 0x41)], { type: 'application/pdf' }), 'huge.pdf')
  const hugeRes = await fetch(`${baseUrl}/rest/file-upload`, {
    method: 'POST',
    headers: { Cookie: [...alice.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '), 'X-CSRF-Token': aliceCsrf },
    body: hugeForm
  })
  assert.equal(hugeRes.status, 413)

  const pdfForm = new FormData()
  pdfForm.append('file', new Blob([Buffer.from('%PDF-1.4\n%%EOF')], { type: 'application/pdf' }), 'receipt.pdf')
  const pdfRes = await fetch(`${baseUrl}/rest/file-upload`, {
    method: 'POST',
    headers: { Cookie: [...alice.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '), 'X-CSRF-Token': aliceCsrf },
    body: pdfForm
  })
  assert.equal(pdfRes.status, 201)
  const pdfData = await pdfRes.json() as { filename: string, url: string }
  const servedPdf = await fetch(`${baseUrl}${pdfData.url}`)
  assert.equal(servedPdf.status, 200)
  assert.ok(servedPdf.headers.get('content-disposition')?.includes('attachment'))
  assert.ok(servedPdf.headers.get('content-security-policy')?.includes('sandbox'))
  const uploadedPath = path.resolve(process.cwd(), 'uploads', pdfData.filename)
  if (fs.existsSync(uploadedPath)) fs.unlinkSync(uploadedPath)

  const traversalRes = await fetch(`${baseUrl}/assets/uploads/..%2Fserver.ts`)
  assert.ok([400, 404].includes(traversalRes.status))

  // 7. Search LIKE wildcard escaping
  const pctSearch = await alice.request('GET', '/rest/products/search?q=%25')
  assert.equal(pctSearch.status, 200)
  assert.equal((pctSearch.data.data as unknown[]).length, 0)
  const underscoreSearch = await alice.request('GET', '/rest/products/search?q=_')
  assert.equal(underscoreSearch.status, 200)
  assert.equal((underscoreSearch.data.data as unknown[]).length, 0)

  // 8. CSRF Referer mismatch when Origin is omitted
  const badReferer = await fetch(`${baseUrl}/rest/user/profile`, {
    method: 'PUT',
    headers: {
      Cookie: [...alice.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; '),
      'X-CSRF-Token': aliceCsrf,
      'Content-Type': 'application/json',
      Referer: 'https://evil.example/attack'
    },
    body: JSON.stringify({ name: 'Mallory' })
  })
  assert.equal(badReferer.status, 403)
  assert.equal((await badReferer.json() as { code: string }).code, 'CSRF_ORIGIN_MISMATCH')

  // 9. Admin self-unverify blocked & empty/markup-only product PUT rejected
  assert.equal((await requestWithCsrf(admin, 'PATCH', `/api/admin/users/${adminUser.id}`, { isVerified: false })).status, 400)
  assert.equal((await requestWithCsrf(admin, 'PUT', `/api/admin/products/${scarceProduct.id}`, {})).status, 400)
  assert.equal((await requestWithCsrf(admin, 'PUT', `/api/admin/products/${scarceProduct.id}`, { name: '<script>x</script>' })).status, 400)

  // 10. Review PATCH omits userId, BasketItems rejects >99 accumulated qty, and recon paths return 404
  const reviewCreated = await requestWithCsrf(alice, 'POST', `/rest/products/${scarceProduct.id}/reviews`, { rating: 5, message: 'Great test item.' })
  assert.equal(reviewCreated.status, 201)
  const reviewId = (reviewCreated.data.data as { id: number }).id
  const reviewPatched = await requestWithCsrf(alice, 'PATCH', `/rest/products/${scarceProduct.id}/reviews/${reviewId}`, { message: 'Updated safe review.' })
  assert.equal(reviewPatched.status, 200)
  assert.equal('userId' in (reviewPatched.data.data as Record<string, unknown>), false)

  await Quantity.update({ quantity: 200 }, { where: { productId: scarceProduct.id } })
  const aliceBasket = await Basket.findOne({ where: { userId: aliceUser.id } })
  await BasketItem.destroy({ where: { basketId: aliceBasket!.id } })
  assert.equal((await alice.request('POST', '/api/BasketItems', { json: { productId: scarceProduct.id, quantity: 60 } })).status, 201)
  assert.equal((await alice.request('POST', '/api/BasketItems', { json: { productId: scarceProduct.id, quantity: 50 } })).status, 400)

  for (const reconPath of ['/.env', '/.git', '/swagger', '/graphql', '/debug']) {
    assert.equal((await fetch(`${baseUrl}${reconPath}`)).status, 404, `Expected ${reconPath} to be blocked`)
  }
  } finally {
    process.env.AUTH_RATE_LIMIT_MAX = prevAuthLimit
  }
})
