# SecureShop — Hardened E-Commerce Web Application

**Course:** CET431 – Software Security (Fall 2026)  
**Institution:** Elsewedy University of Technology – Polytechnic of Egypt (Department of Computer Engineering Technology)  
**Deliverable:** Phase 1 Documentation & Architecture Baseline

---

## 1. Project Overview & Open-Source Attribution

**SecureShop** is a full-stack e-commerce web application designed to fulfill all functional and security requirements of the **CET431 Software Security** course project. Every required feature—account registration with email verification, product catalogue and search, session-persistent shopping cart, newsletter-issued coupons, store-credit checkout and order history, user profile management, and an administrative panel—is engineered with defense-in-depth controls built directly into the application.

### Upstream Baseline Attribution (Comparative Methodology)

In accordance with CET431 academic integrity rules and Section 3 (*"show that the attack works against a naive implementation and fails against their own"*), SecureShop is built by **forking, hardening, and extending** the open-source **OWASP Juice Shop** project:

* **Upstream Project:** OWASP Juice Shop (`https://github.com/juice-shop/juice-shop`)
* **Authors / License:** Björn Kimminich & contributors, licensed under the **MIT License**.
* **Role in This Project:** Unmodified OWASP Juice Shop serves as the intentionally vulnerable **"naive baseline"** (`baseline-naive` branch). Our team is systematically replacing insecure patterns (such as `lib/insecurity.ts`, raw SQL queries in `routes/search.ts` and `routes/login.ts`, MarsDB NoSQL queries, Pug SSTI in `routes/userProfile.ts`, path traversal in `routes/fileServer.ts`, SSRF in `routes/profileImageUrlUpload.ts`, and forgeable Z85 coupons), removing CTF challenge scaffolding (`Challenge`/`Hint`/Scoreboard), and implementing missing CET431 features (email confirmation, newsletter-issued single-use coupons, and full admin CRUD).

---

## 2. Team Roster & Git Workflow

| Role | Team | Member Name | Primary Ownership |
| :--- | :--- | :--- | :--- |
| Member 1 | **Blue Team** | `[Student Name 1 — ID]` | System architecture, Express security middleware, Auth/JWT/Sessions, Email verification |
| Member 2 | **Blue Team** | `[Student Name 2 — ID]` | Cart, Checkout, Store Credit Wallet transactions, Coupons & Newsletter service |
| Member 3 | **Blue Team** | `[Student Name 3 — ID]` | Admin Panel CRUD & RBAC, Input validation (Zod), XSS/SQLi/SSRF/File hardening |
| Member 4 | **Red Team** | `[Student Name 4 — ID]` | Reconnaissance, SQLi / NoSQLi / XSS / SSTI testing & comparative baseline PoCs |
| Member 5 | **Red Team** | `[Student Name 5 — ID]` | Auth, Session/JWT, CSRF, IDOR & Privilege Escalation testing |
| Member 6 | **Red Team** | `[Student Name 6 — ID]` | Business Logic (Coupons, Negative Qty, Wallet Race Conditions), SSRF/Path Traversal & Report |

### Branching & Commit Policy

* `baseline-naive`: Preserves the upstream OWASP Juice Shop baseline for reproducible "naive fails / hardened passes" verification.
* `main`: Protected hardened SecureShop branch; all changes enter via Pull Requests with peer review.
* `feat/*` / `fix/*`: Individual member branches with atomic, meaningful commit messages tied to Security Coverage Matrix items.

---

## 3. Prerequisites & Setup Steps

### Prerequisites

* **Node.js:** v20 LTS or v22 LTS (`node --version` tested on `v22.19.0`)
* **npm:** v10+ (`npm --version`)
* **Git:** v2.40+
* **Optional (Baseline Comparison):** Docker Desktop or a separate checkout of the `baseline-naive` branch

### Local Installation & Startup (Hardened SecureShop)

```bash
# 1. Clone the repository and switch to main
git clone <YOUR_TEAM_REPO_URL> secureshop
cd secureshop
git checkout main

# 2. Configure environment secrets (never commit .env to Git)
cp .env.example .env
# Edit .env to set strong random secrets:
#   NODE_ENV=development
#   PORT=3000
#   JWT_SECRET=<64-hex-char-random-secret>
#   COOKIE_SECRET=<64-hex-char-random-secret>
#   CSRF_SECRET=<64-hex-char-random-secret>
#   CORS_ORIGIN=http://localhost:3000
#   DEV_MAIL_MODE=console   # Logs verification & coupon emails to local dev console

# 3. Install backend and Angular frontend dependencies
npm install
cd frontend && npm install && cd ..

# 4. Build frontend, initialize SQLite schema, and seed demo accounts/products
npm run build:frontend
npm run db:seed

# 5. Start the SecureShop server
npm start
```

SecureShop will be available at **`http://localhost:3000`**.

### Running the Naive Baseline Side-by-Side (For Comparative Testing)

To demonstrate that an exploit succeeds on the naive baseline and fails on SecureShop:

```bash
# Option A: Run unmodified OWASP Juice Shop on port 3001 via Docker
docker run --rm -p 3001:3000 bkimminich/juice-shop

# Option B: Run from a second worktree on the baseline-naive branch
git worktree add ../secureshop-naive baseline-naive
cd ../secureshop-naive && PORT=3001 npm install && PORT=3001 npm start
```

---

## 4. Seeded Test Accounts

SecureShop disables and replaces all default OWASP Juice Shop accounts (including `admin@juice-sh.op`) and enforces Argon2id/bcrypt password hashing, verified email flags, and strict RBAC.

| Account Type | Email | Password | Role | Verified | Initial Wallet | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Normal User** | `customer@secureshop.local` | `DemoCustomer#2026!` | `customer` | Yes | `$250.00` | Standard shopper; owns sample order history and basket |
| **Normal User 2** | `bob@secureshop.local` | `DemoBob#2026!` | `customer` | Yes | `$100.00` | Secondary account for Red Team IDOR / cross-user isolation tests |
| **Administrator** | `admin@secureshop.local` | `DemoAdmin#2026!` | `admin` | Yes | `$500.00` | Full access to `/administration` user, product, and coupon CRUD |
| **Legacy Baseline** | `admin@juice-sh.op` | *(Disabled)* | N/A | N/A | N/A | Upstream OWASP Juice Shop account; **removed/blocked** in SecureShop |

> **Note:** In `DEV_MAIL_MODE=console`, newly registered accounts log their one-time email verification link to the server terminal, and newsletter signups log their single-use coupon code so testers can verify end-to-end flows offline without an external SMTP server.

<!-- PAGE_BREAK -->

## 5. One-Page Architecture Overview

SecureShop follows a hardened **three-tier Single-Page Application (SPA) architecture** inherited from OWASP Juice Shop's Angular + Express + SQLite stack, restructured around explicit trust boundaries, centralized security middleware, and parameterized persistence.

```text
+-----------------------------------------------------------------------------------+
| TIER 1: CLIENT (Browser) — Angular + Angular Material SPA (Responsive)            |
|  - Views: Catalogue, Product Detail, Cart, Checkout, Account, Newsletter, Admin   |
|  - Controls: Angular contextual DOM escaping, CSP nonces/strict directives,       |
|              CSRF double-submit header (X-CSRF-Token), zero localStorage tokens   |
+-----------------------------------------+-----------------------------------------+
                                          | HTTPS / HTTP (Local) + HttpOnly Cookie
                                          v  [Trust Boundary 1: Untrusted Network Input]
+-----------------------------------------------------------------------------------+
| TIER 2: APPLICATION SERVER — Node.js / Express + TypeScript (server.ts)           |
|                                                                                   |
|  [Centralized Security Middleware Pipeline]                                       |
|   1. Helmet (CSP, HSTS, X-Frame-Options, nosniff) + Strict Origin CORS            |
|   2. Rate Limiter (login, registration, coupon, newsletter endpoints)             |
|   3. Cookie & CSRF Middleware (Signed HttpOnly/SameSite=Lax JWT + CSRF check)     |
|   4. Auth & RBAC Guard (Pinned JWT alg, RevokedToken check, requireRole('admin')) |
|   5. Zod Schema Validator (strict types, positive ints, allowlisted DTO fields)   |
|                                                                                   |
|  [Hardened Route Modules (routes/)]                                               |
|   - Auth & Account: login, register, verify-email, logout, profile (no eval/SSTI) |
|   - Storefront:     products, search (parameterized), basket, basketItems (IDOR-safe)|
|   - Commerce:       newsletter -> single-use coupon, applyCoupon, atomic checkout |
|   - Admin Panel:    /api/admin/{users, products, coupons} (RBAC + audit logging)  |
|   - File/Redirect:  safe MIME uploads, path-confined downloads, exact allowlist   |
+-----------------------------------------+-----------------------------------------+
                                          | Parameterized SQL / Sequelize Transactions
                                          v  [Trust Boundary 2: Persistence & OS]
+-----------------------------------------------------------------------------------+
| TIER 3: DATA & STORAGE LAYER — SQLite + Sequelize ORM (data/secureshop.sqlite)    |
|  - Core Models:   User, EmailConfirmationToken, RevokedToken, Product, Quantity   |
|  - Commerce/Cart: Basket, BasketItem, Wallet, Order, OrderItem                    |
|  - Promo/Audit:   Coupon, CouponRedemption, NewsletterSubscription, Feedback      |
|  - Removed/Fixed: Unsafe raw SQL removed; MarsDB NoSQL paths migrated/validated;  |
|                   CTF Challenge/Hint/Scoreboard tables & /ftp exposure removed    |
+-----------------------------------------------------------------------------------+
```

### Codebase Directory Map (Baseline vs. Hardened Changes)

| Path | Purpose | Hardening / Extension Over OWASP Juice Shop |
| :--- | :--- | :--- |
| `frontend/src/app/` | Angular SPA components & services | Added email-verification screen, newsletter coupon widget, full Admin CRUD UI; removed CTF scoreboard, hidden routes, and `localStorage` JWT storage |
| `server.ts` | Express bootstrap & middleware | Added Helmet CSP, strict CORS, rate limiting, CSRF protection, centralized safe error handler; removed `/ftp`, `/metrics`, `/encryptionkeys` exposure |
| `lib/security.ts` | Auth, hashing, crypto utilities | **Replaces `lib/insecurity.ts`**: Argon2id/bcrypt password hashing, env-driven JWT keys, pinned JWT algorithms, CSPRNG coupon/token generation, DOMPurify |
| `middleware/` | Reusable security guards | New `auth.ts`, `rbac.ts`, `csrf.ts`, `rateLimit.ts`, `validate.ts` (Zod schema enforcement on all inputs) |
| `routes/` | REST endpoint controllers | Parameterized queries in `search.ts`/`login.ts`; atomic transactions in `order.ts`; ownership checks in `basket.ts`/`orderHistory.ts`; removed SSTI & SSRF |
| `models/` | Sequelize relational schemas | Added `EmailConfirmationToken`, `Coupon`, `CouponRedemption`, `NewsletterSubscription`, `Order`, `OrderItem`, `RevokedToken` |

### Related Project Documentation

* **Security Design Report (Phase 1):** [`Security_Design_Report.md`](./Security_Design_Report.md) / [`Security_Design_Report.docx`](./Security_Design_Report.docx) — Functional gap analysis, attack surface, STRIDE threat model, and complete 12-topic Security Coverage Matrix.
* **Attack Evidence Report (Phase 2 — Upcoming):** Side-by-side proof that each attack succeeds on `baseline-naive` and fails on hardened SecureShop.
* **Red Team Penetration Test Report (Phase 2 — Upcoming):** Findings, reproducible requests, severity ratings, and verified fixes from the Red vs. Blue engagement.

---

## 6. Rules, Ethics & License

* **Course Compliance (CET431 Section 8):** Testing is strictly restricted to our team's local SecureShop and `baseline-naive` instances during authorized course windows. No external websites, university systems, or other teams' deployments are ever targeted.
* **Open-Source License:** Upstream OWASP Juice Shop code is used under the terms of the MIT License (`Copyright (c) 2014-2026 Björn Kimminich & the OWASP Juice Shop contributors`).
