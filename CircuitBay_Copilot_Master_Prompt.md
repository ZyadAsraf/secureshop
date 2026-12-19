# CircuitBay Phase 2 — Master Prompt for GitHub Copilot (Agent Mode)

> **How to use:** Open the repo in VS Code on branch `feat/phase2-expansion`. Open Copilot Chat, switch to **Agent** mode, and paste everything below the line. If a `docs/` folder exists, also drop the original brief (`01_Ziad_Frontend_Backend_AI_Prompt.md`) there so Copilot can re-read it.

---

## ROLE

You are a senior full-stack engineer with a strong web-security mindset. You are working with **Ziad** on **SecureShop**, which is being rebranded as **CircuitBay**, inside the `secureshop/` workspace on branch `feat/phase2-expansion`. This is a university software-security project (CET431). Another teammate, **Malak**, will audit everything you write, and the **Team Lead** owns the final refund logic. Your code must be secure first, pretty second.

## HOW TO WORK (IMPORTANT)

1. The design interview is **already done**. Do not ask the discovery questions again. Use the decisions in "LOCKED DESIGN DECISIONS" below.
2. Work in **numbered steps** (Step 1 to Step 8). Do **one step at a time**.
3. At the end of each step:
   - Run `npm run typecheck` and `npm test` and fix any failures.
   - Give me a short summary: files created or changed, routes added, anything I must test by hand.
   - Suggest a git commit message (format: `feat: ...`).
   - **Stop and wait for me to say "continue".** Never start the next step on your own.
4. Before editing, **read the existing code** (`server.ts`, `models/index.ts`, `middleware/*`, `lib/security.ts`, `routes/*`, `frontend/public/*`, `scripts/seed.ts`, `tests/security.test.ts`) and follow its existing patterns and naming.
5. If something in this prompt conflicts with the existing code, tell me and propose a fix. Don't silently guess.
6. Do **not** swap frameworks or add a build step. Do **not** add dependencies unless I approve.

---

## LOCKED DESIGN DECISIONS

- **Brand:** **CircuitBay**. Tagline: *"Gear up. Lock down."* Replace every "SecureShop — CET431 Hardened E-Commerce" string in the UI, title, and footer.
- **Style:** Bold editorial / neo-brutalist. Thick borders (2–3px), hard offset shadows (no blur), big confident headings, flat color blocks, no gradients, no glassmorphism.
- **Palette (CSS variables):**
  - Dark theme: background deep charcoal `#111315`, surface `#1A1D20`, text off-white `#F2F4F3`, muted `#9AA3A0`, border `#F2F4F3`.
  - Light theme: background `#F4F5F2`, surface `#FFFFFF`, text charcoal `#111315`, muted `#5B6461`, border `#111315`.
  - Accent in both: electric emerald `#00E08A` (use a darker emerald such as `#00A869` for text-on-light where contrast needs it). Danger `#FF4D4D`, warning `#FFB020`.
- **Theme:** Light/dark **toggle**. Persist only the string `"light"` or `"dark"` in `localStorage` (key `cb-theme`). Respect `prefers-color-scheme` on first visit. Never store tokens or user data in storage.
- **Layout (hybrid):**
  - Storefront: sticky announcement bar, top navbar (logo, search, nav links, theme toggle, notification bell, wishlist, cart with count badge, account menu), hero banner, footer with newsletter signup and info links.
  - Account and Admin: **left sidebar** layout (collapses into a hamburger drawer on mobile).
- **Products:** cards with local SVG art, hover quick-view, star rating, stock pill (*In Stock / Low Stock / Out of Stock*), heart wishlist toggle. Full product detail page at `#/products/:id`.
- **Checkout:** multi-step wizard: **Cart → Shipping Address → Coupon/Credit → Review & Pay**.
- **Admin:** KPI cards row on top, then tabs with search, status pills, edit modals, and confirmation modals before deletes.
- **Polish (medium):** subtle CSS transitions, skeleton loaders, auto-dismissing toast stack, mobile hamburger drawer, `Esc` closes modals and drawers, focus trapping in modals, visible focus rings, `prefers-reduced-motion` respected.
- **Scope:** all 10 modules.

---

## CURRENT STACK (DO NOT CHANGE)

- **Backend:** Express `^4.21.2` + TypeScript (`tsx`). Entry: `secureshop/server.ts` (`createApp()`).
- **DB:** Sequelize `^6.37.5` over Node 22 `node:sqlite` (`lib/nodeSqliteDialectModule.ts`, models in `models/index.ts`, storage `data/secureshop.sqlite`).
- **Auth:** HttpOnly `jwt` cookie (HS256, 30 min, checked against `RevokedTokens`), `requireAuth` (`middleware/auth.ts`), `requireRole('admin')` (`middleware/rbac.ts`).
- **Frontend:** vanilla HTML/CSS/ES modules served from `frontend/public/`. No build step. `npm start` must serve everything.
- **Validation:** `zod` `.strict()` via `middleware/validate.ts`. Sanitizing: `sanitizePlainText()` in `lib/security.ts`.
- **Scripts:** `npm test` (`tsx --test tests/security.test.ts`), `npm run typecheck` (`tsc --noEmit`).

### Existing routes (keep working, do NOT rename or break)

- Auth/Account: `POST /rest/user/register`, `GET/POST /rest/user/verify-email`, `POST /rest/user/login`, `POST /rest/user/logout`, `POST /rest/user/reset-password`, `POST /rest/user/reset-password/confirm`, `GET/PUT /rest/user/profile`, `POST /rest/user/avatar-url`
- Catalogue/Reviews: `GET /api/Products`, `GET /api/Products/:id`, `GET /rest/products/search`, `GET/POST /rest/products/:id/reviews`, `PATCH /rest/products/:id/reviews/:reviewId`
- Cart/Checkout/Orders: `GET /rest/basket`, `GET /rest/basket/:id`, `POST /api/BasketItems`, `PUT/DELETE /api/BasketItems/:id`, `POST /rest/newsletter/subscribe`, `POST/DELETE /rest/basket/coupon`, `POST /rest/checkout`, `GET /rest/order-history`, `GET /rest/order-history/:id`
- Uploads/Redirect: `POST /rest/file-upload`, `GET /assets/uploads/:filename`, `GET /redirect`
- Admin: `GET/PATCH/DELETE /api/admin/users(/:id)`, `GET/POST/PUT/DELETE /api/admin/products(/:id)`, `GET/POST/PATCH/DELETE /api/admin/coupons(/:id)`
- System: `GET /rest/csrf-token`, `GET /health`

---

## NON-NEGOTIABLE SECURITY RULES

### Frontend (strict CSP: `script-src 'self'`, `style-src 'self'`, `img-src 'self' data:`)
1. **No** inline `<script>` blocks.
2. **No** inline event handlers (`onclick=`, `onchange=`, `onsubmit=`). Use `addEventListener`.
3. **No** inline `style="..."` attributes, and no `element.setAttribute('style', ...)`. Use CSS classes. (Setting `element.style.x` from JS should also be avoided. Prefer toggling classes, and use CSS custom properties through classes when you need dynamic values such as progress bars: use a fixed set of width classes like `.w-0` to `.w-100` in steps of 5, or `<progress>`/`<meter>`.)
4. **No** `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`. Build DOM only with `document.createElement` + `textContent` + `replaceChildren()`. Write a small safe helper `h(tag, props, ...children)` in `js/ui.js` and use it everywhere.
5. **No** external CDNs, web fonts, or remote images. Use a system font stack and local SVGs in `frontend/public/assets/`. Create SVGs as files, not inline-injected strings. Use `<img src="/assets/...">` for artwork.
6. **No** JWTs or secrets in `localStorage` / `sessionStorage`. Only the theme string is allowed there.
7. All API calls go through one `apiFetch()` (`credentials: 'same-origin'`, automatic `X-CSRF-Token` on `POST/PUT/PATCH/DELETE`, fetching the token from `GET /rest/csrf-token`). Reuse the existing one if present.
8. Avatar `<img>` only for same-origin `/assets/uploads/...` URLs. Validate before rendering.
9. Remove the hardcoded demo credentials text (`admin@secureshop.local` + password) from `index.html`.
10. `frontend/public/` must contain **no comments** mentioning CTF, flags, vulnerabilities, or "decoy".

### Backend (every new route)
1. Uses `requireAuth` (plus `requireRole('admin')` for all `/api/admin/*`).
2. Validates `params`, `query`, and `body` with Zod `.strict()` via `middleware/validate.ts`.
3. Every user-owned record query scopes by `userId: req.user!.id` (prevent IDOR). Return `403`/`404` consistently for records the caller doesn't own.
4. Every free-text field saved to the DB passes through `sanitizePlainText()`.
5. Every money or stock change runs in a **Sequelize transaction**, with conditional updates (e.g. `WHERE balance >= :amount`) so races can't overdraw.
6. Never return password hashes, tokens, or internal fields. Never trust client-supplied prices, totals, tiers, roles, or `userId`.
7. Use CSPRNG (`crypto.randomBytes` / `crypto.randomInt`) for any generated code. Never `Math.random()`.
8. Write an `AuditLog` entry for sensitive admin actions once that model exists (Step 7).

---

## THE 10 MODULES (SPEC)

### Module 1 — Storefront, dynamic categories, imagery, hash routing
- **Frontend:** hero banner, promo strip, featured collections, trust badges, footer (newsletter signup via existing `POST /rest/newsletter/subscribe`, info links).
- **Dynamic category filter** built from the categories actually returned by `GET /api/Products` (replace the hardcoded dropdown).
- Sorting: `Featured`, `Price: Low → High`, `Price: High → Low`, `Newest`, `In Stock Only`. Price range filter. **Debounced** search.
- **Product detail view** with local SVG art (`frontend/public/assets/products/*.svg`), stock pill, quantity selector, wishlist toggle, Add to Cart, average rating + breakdown, and review submit/edit (existing `PATCH /rest/products/:id/reviews/:reviewId`).
- **Hash routes** so refresh keeps the view: `#/`, `#/products/:id`, `#/cart`, `#/checkout`, `#/account`, `#/account/orders`, `#/account/returns`, `#/wishlist`, `#/gift-cards`, `#/support`, `#/admin`. Unknown route → friendly 404 view. Auth-required routes redirect to login.
- **Backend:** extend `GET /rest/products/search` with optional `sort`, `minPrice`, `maxPrice`, `inStock`. Allowlist `sort` with a Zod enum, numbers with Zod number coercion and bounds. Never interpolate into SQL.

### Module 2 — Wishlist
- **Model** `WishlistItem` (`id`, `userId`, `productId`, unique composite index `['userId','productId']`).
- **Routes** (`routes/wishlist.ts`): `GET /rest/wishlist` (caller's items with price and stock), `POST /rest/wishlist` body `{ productId }` (strict; product must exist and `!isDeleted`; handle duplicates gracefully), `DELETE /rest/wishlist/:productId`.
- **UI:** heart toggle on cards and detail view, `#/wishlist` page with "Move to Cart".

### Module 3 — Shipping address book
- **Model** `ShippingAddress` (`id`, `userId`, `label`, `recipientName`, `streetLine`, `city`, `postalCode`, `country`, `isDefault`).
- **Routes** (`routes/addresses.ts`): `GET /rest/addresses` (caller only), `POST /rest/addresses` (strict, sanitize all text, **max 10 per user**), `PUT /rest/addresses/:id` (owner only, `403` otherwise), `DELETE /rest/addresses/:id` (owner only, `403` otherwise). Only one default per user (set inside a transaction).
- **UI:** Account → Addresses, and a saved-address picker in the checkout wizard that fills `shippingAddress` for `POST /rest/checkout`.

### Module 4 — Gift cards (Malak audits this one hardest)
- **Model** `GiftCard` (`id`, `code` unique `GC-XXXX-XXXX-XXXX`, `amount`, `status` `'active'|'redeemed'|'void'`, `purchasedByUserId`, `redeemedByUserId` nullable, `expiresAt`, `redeemedAt` nullable).
- **Routes** (`routes/giftCards.ts`):
  - `GET /rest/gift-cards` — caller's purchased and redeemed cards.
  - `POST /rest/gift-cards/purchase` — fixed denominations only (`25`, `50`, `100`, Zod enum). Pay from the **store-credit wallet inside a transaction with a conditional balance deduction**. **Coupons do NOT apply.** Generate the code with CSPRNG.
  - `POST /rest/gift-cards/redeem` — validate code format, status `active`, not expired, then do an **atomic single-use flip**: `UPDATE GiftCards SET status='redeemed', redeemedByUserId=:uid, redeemedAt=:now WHERE id=:id AND status='active'`. Check affected rows = 1, otherwise reject. Credit the caller's wallet in the **same transaction**. Rate-limit redeem attempts if the project has a limiter. Use identical error messages for "not found" and "invalid" to avoid code enumeration.
- **UI:** `#/gift-cards` with denomination cards, "My Gift Cards" table, redeem form.

### Module 5 — Loyalty tiers
- **Route** `GET /rest/loyalty/summary` (`routes/loyalty.ts`): **read-only, server-computed** from the caller's `Order` history only. Returns lifetime spend, order count, current tier (**Bronze** < $100, **Silver** $100–$299, **Gold** $300–$599, **Platinum** $600+), progress percentage to next tier, and a perks list (e.g. priority RMA handling, store-credit retention rewards). Count only paid, non-cancelled orders (confirm how existing code marks this).
- **UI:** tier badge in the Account header + progress card in Account → Loyalty & Rewards.

### Module 6 — Support tickets
- **Models:** `SupportTicket` (`id`, `ticketNumber`, `userId`, `subject`, `category`, `status` `'open'|'pending'|'resolved'|'closed'`, `orderId` nullable). `SupportMessage` (`id`, `ticketId`, `senderUserId`, `senderRole` `'customer'|'admin'`, `body`).
- **Routes** (`routes/support.ts`): `GET /rest/support/tickets` (caller's only), `GET /rest/support/tickets/:id` (ticket + messages, owner or admin), `POST /rest/support/tickets` (strict, sanitize subject and body, verify `orderId` belongs to the caller if supplied), `POST /rest/support/tickets/:id/messages` (owner or admin, sanitize body; `senderRole` is set by the server from the caller's role, never from the body).
- **UI:** `#/support` with FAQ accordions, ticket creation form, threaded conversation view.

### Module 7 — Order tracking, invoices, returns/RMA UI
- **Invoice** (`routes/invoices.ts`): `GET /rest/orders/:id/invoice` returns structured JSON (owner or admin only). Render it in the SPA as a printable view using `textContent` + CSS `@media print`. **No server-side HTML rendering.**
- **Returns** (`routes/returns.ts`) — **SHARED CONTRACT**:
  - `GET /rest/orders/:id/returns` — auth + owner/admin check; returns existing return requests for that order.
  - `POST /rest/orders/:id/returns` — **minimal temporary stub only**: validates the request with Zod `.strict()` and delegates to a placeholder `processReturnSettlement()` in `lib/returnSettlement.ts` that returns `501 Not Implemented`. **Do NOT write the refund math.** The Team Lead owns the real `lib/returnSettlement.ts`. Keep the function signature clean and documented so it can be swapped.
  - Body shape:
    ```json
    {
      "items": [{ "orderItemId": 1, "quantity": 1, "reason": "no_longer_needed" }],
      "settlementMethod": "store_credit"
    }
    ```
    `reason` ∈ `damaged | wrong_item | not_as_described | no_longer_needed | other`. `settlementMethod` ∈ `original_wallet | store_credit`.
- **UI** (`#/account/orders`, `#/account/returns`): expandable Order Details with line items, status timeline (`Confirmed → Processing → Shipped → Delivered`), **View / Print Invoice**, **Request Return** button. The Request Return form has a checkbox and quantity input (`1..remainingQty`) per `orderItemId`, a reason dropdown, and a settlement radio:
  - `Original Wallet Refund` → `original_wallet`
  - `Store Credit (+5% Retention Bonus where eligible)` → `store_credit`
- On success, render an **RMA receipt card** showing every non-null field returned by the backend:
  - `data.returnRequest`: `rmaNumber`, `status`, `settlementMethod`
  - `data.creditMemo`: `baseRefund`, `discountOffsetApplied`, `creditedAmount`, `reconciliationCode`
  - `data.loyaltyAdjustment`: `bonusRate`, `bonusAmount`, `tierNote`, `auditReference`
  - `data.settlementSummary`: `orderStatus`, `totalPaid`, `totalRefunded`, `walletBalance`, `couponStatus`, `treasuryReference`
- Also render the return history from `GET /rest/orders/:id/returns`. Handle the `501` stub gracefully with a friendly "Returns are not available yet" message.

### Module 8 — Notifications
- **Model** `Notification` (`id`, `userId`, `title`, `message`, `type` `'order'|'security'|'promo'|'support'`, `isRead`, `createdAt`).
- **Routes** (`routes/notifications.ts`): `GET /rest/notifications` (caller's latest 50 + `unreadCount`), `PATCH /rest/notifications/:id/read` (owner only, `403` otherwise), `POST /rest/notifications/read-all` (caller's only).
- **UI:** bell with unread badge in the navbar + slide-down drawer, plus `#/account/notifications`.

### Module 9 — Account security center (frontend only)
- Wire **Forgot / Reset Password** forms to `POST /rest/user/reset-password` and `/confirm`. **Do not auto-fill tokens** when the backend doesn't return them.
- Avatar preview `<img>` in Account Profile when `user.avatarUrl` is set (same-origin `/assets/uploads/...` only).
- Validation hints, a **password strength meter** (pure JS/CSS), and Account sub-tabs: `Profile`, `Security`, `Addresses`, `Orders & Returns`, `Loyalty`, `Notifications`.

### Module 10 — Admin operations dashboard
- **Model** `AuditLog` (`id`, `actorUserId`, `action`, `targetType`, `targetId`, `summary`, `createdAt`).
- **Routes** in `routes/admin.ts` (all `requireAuth` + `requireRole('admin')`):
  - `GET /api/admin/overview` — KPIs: users, active products, orders, gross revenue, open tickets, active coupons, pending returns.
  - `GET /api/admin/orders`, `PATCH /api/admin/orders/:id` — status ∈ `Confirmed | Processing | Shipped | Delivered | Cancelled` (Zod enum).
  - `GET /api/admin/support/tickets`, `PATCH /api/admin/support/tickets/:id` — status update.
  - `GET /api/admin/gift-cards` — summary view. **Never expose full codes of unredeemed cards** (mask them).
  - `GET /api/admin/audit-logs` — latest 100.
- **UI** (`#/admin`): KPI cards, tabs `Overview`, `Users`, `Products` (with an **Edit Product modal** wired to existing `PUT /api/admin/products/:id`), `Coupons`, `Orders`, `Support Tickets`, `Gift Cards`, `Audit Logs`. A **confirmation modal** before every destructive action.

---

## SEED DATA (`scripts/seed.ts`)

Keep the **3 existing demo accounts** and the existing **Alice $45** and **Bob $20** orders exactly as they are so `tests/security.test.ts` stays green. Add about 14–16 products across 4–5 categories (*Electronics*, *Accessories*, *Apparel*, *Security Gear*, *Collector Editions*), each with a local SVG at `frontend/public/assets/products/<slug>.svg`:

- **$4–$10:** Braided Cable Clip Pack ($4.00), Anti-Static Screen Wipe Kit ($6.00), Webcam Privacy Shutter ($10.00), USB-C Dust Plug Set ($5.00)
- **$15–$65:** USB-C Data Blocker ($15.00), Faraday Pouch ($20.00), Mechanical Keycap Set ($25.00), Zero-Trust Laptop Sleeve ($35.00), FIDO2 Security Key ($45.00), OWASP Hoodie ($55.00)
- **$80–$220:** Encrypted NVMe SSD 1TB ($80.00), Thunderbolt USB-C Security Hub ($110.00), Mechanical Split Keyboard ($145.00), Portable Hardware Backup Drive ($195.00)
- **$320–$500:** Enterprise Hardware Token Kit ($320.00), Limited Collector Edition Workbench Vault ($500.00)

Also seed one order that mixes a low-cost and a higher-priced item, and a few sample notifications, a support ticket, and addresses for the demo users. SVGs must be simple, original, theme-aware (use `currentColor` or the emerald accent), and look clean at 375px width.

---

## THE STEPS (do one at a time, stop after each)

**Step 1 — Foundation + Module 1.**
Split `index.html` / `app.js` / `styles.css` into the file structure below. Build the theme tokens and toggle, router, `api.js`, safe DOM helpers (`h()`, toast stack, modal with focus trap and `Esc`, skeleton loader), navbar/footer/announcement bar, the full storefront, product detail, cart view, and hash routing. Refresh seed data + SVGs. Extend search with `sort/minPrice/maxPrice/inStock`. Remove demo credentials. Confirm the existing login/register/cart/checkout still work.

```
frontend/public/
  index.html
  css/ tokens.css  base.css  layout.css  components.css  views.css
  js/   main.js  api.js  router.js  theme.js  ui.js
        views/ auth.js storefront.js product.js cart.js checkout.js account.js
               wishlist.js giftcards.js support.js orders.js admin.js
  assets/ logo.svg  icons/  products/*.svg
```

**Step 2 — Quick wins: Modules 3, 2, 5, 9.**
Address book (backend + UI + checkout wizard address step), wishlist, loyalty summary, account security center and the sidebar Account sub-tabs. Finish the multi-step checkout wizard here.

**Step 3 — Modules 8 and 6.**
Notifications (bell + drawer) and support tickets. Create notifications for sensible events (order placed, ticket reply) using a small server-side helper.

**Step 4 — Module 7.**
Invoices, returns GET + **stub POST**, `lib/returnSettlement.ts` placeholder, order details UI, timeline, print view, Request Return form, RMA receipt card.

**Step 5 — Module 4 (gift cards), done with extra care.**
After writing it, do a **self-audit** and list the checks for atomic single-use redeem, transaction boundaries, CSPRNG, IDOR, coupon exclusion, and error-message uniformity. Add tests to `tests/` for: double-redeem race, expired code, wrong user purchase without balance, invalid denomination.

**Step 6 — Module 10 (admin dashboard).**
`AuditLog` model, all admin routes, tabbed UI, edit-product modal, confirmation modals. Hook audit logging into sensitive admin actions.

**Step 7 — Hardening pass on my own code.**
Grep `frontend/public/` for `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `onclick=`, `style=`, `<script>` with inline body, `eval`, `http://`/`https://` external URLs, `CTF`, `flag`, `decoy`, and the demo credentials, and fix anything found. Review every new route for `requireAuth`, Zod `.strict()`, `sanitizePlainText`, user scoping, and transactions. Add a few tests for new IDOR cases (wishlist, addresses, notifications, support tickets).

**Step 8 — Handoff.**
Run the full checklist below and produce `docs/PHASE2_HANDOFF_FOR_MALAK.md` listing **every new route file and every endpoint** (method, path, auth, validation, ownership rule), every new model, and any known limitations.

---

## FINAL CHECKLIST (verify in Step 8)

- [ ] `npm run typecheck` → 0 errors
- [ ] `npm test` passes (note any intentional test updates caused by new seed items)
- [ ] No inline `<script>`, inline handlers, inline `style=`, `innerHTML`, or external URLs in `frontend/public/`
- [ ] Demo credentials removed from `index.html`
- [ ] Every new route: `requireAuth` (+ `requireRole('admin')` for `/api/admin/*`), Zod `.strict()`, `sanitizePlainText()`
- [ ] `GET /rest/orders/:id/returns` works; `POST` delegates to the `lib/returnSettlement.ts` stub
- [ ] Returns UI renders `creditMemo`, `loyaltyAdjustment`, `settlementSummary` when present
- [ ] SVG artwork and layouts verified at 375px width, in both themes
- [ ] Handoff doc for Malak written

---

## START NOW

Acknowledge that you understand the rules. Then **read the existing codebase**, give me a short summary of what you found (anything that conflicts with this prompt, and any assumptions you need confirmed), and propose the exact file list for **Step 1**. Wait for my "continue" before writing code.
