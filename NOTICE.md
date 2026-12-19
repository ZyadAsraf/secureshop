# Attribution & License Notice

**SecureShop** is an educational hardened e-commerce application developed for **CET431 – Software Security (Fall 2026)** at Elsewedy University of Technology – Polytechnic of Egypt.

## Upstream Open-Source Attribution

In accordance with CET431 academic integrity requirements and Section 3 of the project specification, SecureShop adapts and hardens the architecture of **OWASP Juice Shop**:

- **Upstream Project:** OWASP Juice Shop (`https://github.com/juice-shop/juice-shop`)
- **Upstream Authors:** Björn Kimminich & the OWASP Juice Shop contributors
- **Upstream License:** MIT License (`Copyright (c) 2014-2026 Björn Kimminich & the OWASP Juice Shop contributors`)

Unmodified OWASP Juice Shop serves as the intentionally vulnerable `baseline-naive` reference, while SecureShop implements parameterized queries, secure password hashing, pinned JWT `HttpOnly` cookie sessions, server-side revocation, CSRF protection, strict RBAC & ownership enforcement, atomic store-credit transactions, email verification, newsletter-issued single-use coupons, and full Admin CRUD.
