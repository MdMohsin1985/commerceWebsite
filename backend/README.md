# Backend API — Tools, Libraries & Setup Guide

The `backend/` service powers the e-commerce REST API, PostgreSQL persistence, Redis catalog caching, Razorpay payment & refund orchestration, PDF invoice generation, media uploads, and email/WhatsApp notifications.

The primary API server entrypoint is [`src/server.js`](src/server.js), supported by schema definitions in [`db/schema.sql`](db/schema.sql) and utility/migration scripts in [`scripts/`](scripts/).

> **Note on TypeScript files:** `package.json` scripts (`build`, `start`, `db:migrate`) compile/run the initial TypeScript starter files (`src/index.ts`, `src/db/migrate.ts`). The full commerce API server runs directly via `node src/server.js`.

---

## Included Tools & Libraries

### Production Dependencies (`package.json`)

| Package | Purpose in This Project |
| :--- | :--- |
| **`express`** (`^5.3.0`) | Core HTTP server and router handling `/api/auth`, `/api/products`, `/api/orders`, `/api/upload`, `/api/webhooks`, and `/health`. |
| **`pg`** (`^8.23.1`) | PostgreSQL client and connection pool (`src/config/db.js`, `src/db/pool.ts`) used for ACID transactions, row-level stock locking (`FOR UPDATE`), and relational queries against Neon Postgres. |
| **`ioredis`** (`^6.1.0`) | Redis client (`src/config/redis.js`, `src/config/cache.js`) implementing cache-aside caching for active storefront products (`catalog:products:active`, 300s TTL) with automatic invalidation on catalog or inventory mutations. |
| **`razorpay`** (`^2.9.8`) | Official Razorpay Node SDK (`src/config/razorpay.js`) for creating payment orders and issuing full or itemized partial refunds. |
| **`pdfkit`** (`^0.21.0`) | Generates downloadable A4 PDF invoices in memory (`src/services/invoice.js`) containing store header, customer billing/shipping info, itemized prices, payment capture ID, and refund deductions. |
| **`multer`** (`^2.5.0`) | Multipart/form-data upload middleware (`src/routes/upload.js`) configured with in-memory storage, a 5 MB file size limit, and image-only MIME filtering. |
| **`cloudinary`** (`^2.11.0`) | Uploads base64 image buffers from `multer` directly into the `commerce-poc` Cloudinary folder for product thumbnails and customer return/damage proof photos. |
| **`helmet`** (`^8.3.0`) | Sets security-hardened HTTP response headers in `src/server.js`. |
| **`cors`** (`^2.8.6`) | Enables cross-origin API requests from the Vercel / localhost frontend. |
| **`express-rate-limit`** (`^8.7.5`) | Protects `/api/*` endpoints against abuse (`100` requests per minute per IP). |
| **`dotenv`** (`^18.0.10`) | Loads environment configuration from the repository root `.env`. |

### Development Dependencies (`package.json`)

| Package | Purpose |
| :--- | :--- |
| **`typescript`** (`^7.0.2`) | Compiles TypeScript database/boot modules (`src/index.ts`, `src/db/migrate.ts`, `src/db/pool.ts`, `src/config/env.ts`) into `dist/` via `npm run build`. |
| **`@types/node`** (`^26.6.11`), **`@types/pg`** (`^8.23.1`) | TypeScript definitions for Node.js APIs and `pg`. |

### Built-in Node APIs & External HTTP Integrations

- **Password Hashing (`node:crypto`):** Salted `scrypt` password hashing (`N=16384, r=8, p=1`) with constant-time verification via `crypto.timingSafeEqual` (`src/utils/password.js`).
- **Stateless JWT Auth (`node:crypto`):** Custom HS256 JWT creation and signature verification (`7`-day expiration) without extra JWT dependencies (`src/utils/authToken.js`), enforced by `requireAuth` / `optionalAuth` (`src/middleware/userAuth.js`) and `requireAdmin` (`src/middleware/adminAuth.js`).
- **HMAC Webhook & Payment Verification (`node:crypto`):** Timing-safe HMAC-SHA256 verification for both checkout payment capture (`POST /api/orders/verify-payment`) and Razorpay server-to-server webhooks (`POST /api/webhooks/razorpay` using `express.raw` before `express.json()`).
- **Brevo Transactional Email API (`fetch`):** Sends HTML + plain-text 6-digit password reset emails via `https://api.brevo.com/v3/smtp/email` (`src/services/email.js`), backed by SHA-256 hashed single-use reset tokens in Postgres (`15`-minute expiry).
- **Meta WhatsApp Cloud API (`v25.0`, `fetch`):** Sends template/text order confirmations and refund initiation messages to customers (`src/services/whatsapp.js`).

---

## Setup Commands

### 1. Install Backend Dependencies

```bash
cd backend
npm install
```

### 2. Configure Root `.env`

All backend modules and scripts load `../.env` (i.e. `commerceWebsite/.env` at the repository root). Create `.env` in the parent root folder with these variables:

```env
PORT=5000

# Neon PostgreSQL
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require
DATABASE_URL_UNPOOLED=postgresql://USER:PASSWORD@DIRECT_HOST/DBNAME?sslmode=require

# Redis
REDIS_URL=redis://default:PASSWORD@HOST:PORT

# Auth & Admin
JWT_SECRET=replace-with-long-random-secret
ADMIN_API_KEY=replace-with-admin-api-key
ADMIN_EMAIL=mohsinsang@gmail.com

# Razorpay
RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx
RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxx
RAZORPAY_WEBHOOK_SECRET=replace-with-webhook-secret

# Cloudinary
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret

# Brevo (Email Password Resets)
BREVO_API_KEY=xkeysib-xxxxxxxxxxxxxxxxxxxx
BREVO_SENDER_EMAIL=verified-sender@yourdomain.com
BREVO_SENDER_NAME=Fitness Store

# Meta WhatsApp Cloud API (Optional)
WHATSAPP_PHONE_NUMBER_ID=your_phone_number_id
WHATSAPP_TOKEN=your_meta_access_token
WHATSAPP_TEST_RECIPIENT=9198XXXXXXXX
```

### 3. Initialize or Migrate PostgreSQL Database

Run from inside `backend/`:

- **Fresh installation (drops existing tables, creates full schema from `db/schema.sql`, and loads `db/seed.sql`):**
  ```bash
  node scripts/init-db.js
  ```
- **Incremental migrations on an existing database:**
  ```bash
  node scripts/migrate-users.js
  node scripts/migrate-user-profile.js
  node scripts/migrate-password-reset.js
  node scripts/migrate-partial-refunds.js
  node scripts/migrate-product-order.js
  ```

### 4. Run Unit Tests & Verify Connected Services

Run unit tests (uses Node's built-in `node:test` runner — no live DB/network required):

```bash
npm test
```

Verify live service connectivity from inside `backend/` (note: several `test-*.js` scripts resolve `../.env` relative to the current working directory):

```bash
# Service connectivity checks
node scripts/test-db.js
node scripts/test-redis.js
node scripts/test-razorpay.js
node scripts/test-cloudinary.js
node scripts/test-whatsapp.js

# End-to-end API checks (requires server running on http://localhost:5000)
node scripts/test-concurrency.js
node scripts/test-webhook.js
```

### 5. Start the API Server

```bash
# Main Express Commerce API (http://localhost:5000)
node src/server.js
```

Verify health check:

```bash
curl http://localhost:5000/health
```

TypeScript build & migration scripts (`src/*.ts`):

```bash
npm run build       # Compiles TypeScript files into dist/
npm run db:migrate  # Runs dist/db/migrate.js
npm start           # Runs dist/index.js
```

---

## Directory Structure

```text
backend/
├── db/
│   ├── schema.sql                # Full PostgreSQL schema (8 tables + indexes + CHECK constraints)
│   └── seed.sql                  # Initial product catalog seed SQL
├── scripts/
│   ├── init-db.js                # Database initialization & seed runner
│   ├── migrate-users.js          # Adds users table & orders.user_id FK
│   ├── migrate-user-profile.js   # Adds shipping address columns to users
│   ├── migrate-password-reset.js # Adds password_reset_tokens table
│   ├── migrate-partial-refunds.js# Adds refund_items & partial refund tracking
│   ├── migrate-product-order.js  # Adds sort_order to products
│   └── test-*.js                 # Connectivity & integration tests (DB, Redis, Razorpay, Cloudinary, WhatsApp, concurrency, webhooks)
└── src/
    ├── server.js                 # Main Express API application entrypoint
    ├── config/                   # DB pool, Redis client, catalog cache helpers, Razorpay client
    ├── middleware/               # JWT user auth & dual-mode admin auth (x-admin-key or admin JWT)
    ├── routes/
    │   ├── auth.js               # Signup, login, forgot/reset/change password, /me, profile, address
    │   ├── products.js           # Cached catalog reads & admin CRUD / reordering
    │   ├── orders.js             # Order creation, payment verification, cancellation, refunds, PDF invoices
    │   ├── upload.js             # Cloudinary image upload endpoint
    │   └── webhooks.js           # Raw-body Razorpay webhook receiver
    ├── services/
    │   ├── email.js              # Brevo password reset email delivery
    │   ├── invoice.js            # PDFKit A4 invoice builder
    │   └── whatsapp.js           # WhatsApp Cloud API notifications
    └── utils/                    # scrypt password & HS256 JWT helpers
```

---

## Core API Endpoints

- **Health:** `GET /health` (checks PostgreSQL `SELECT 1` and Redis `PING`)
- **Auth (`/api/auth`):** `POST /signup`, `POST /login`, `POST /forgot-password`, `POST /reset-password`, `GET /me`, `PATCH /profile`, `PUT /address`, `POST /change-password`
- **Products (`/api/products`):** `GET /` (cached active products), `GET /all` (admin), `POST /` (admin), `POST /reorder` (admin), `PATCH /:id` (admin)
- **Orders (`/api/orders`):** `POST /create`, `GET /my`, `GET /:orderNumber/invoice`, `GET /:orderNumber`, `GET /` (admin), `POST /:orderNumber/refund`, `POST /verify-payment`, `POST /:orderNumber/cancel`
- **Uploads & Webhooks:** `POST /api/upload`, `POST /api/webhooks/razorpay`

---

## Database Schema (`db/schema.sql`)

- `users` — Accounts, `scrypt` hashes, role (`CUSTOMER` / `ADMIN`), phone, and shipping address fields.
- `password_reset_tokens` — Single-use SHA-256 token hashes with expiration timestamps.
- `products` — Catalog SKUs, descriptions, price in paise, non-negative `stock_qty` constraint, image URLs, `is_active`, and `sort_order`.
- `orders` — Order numbers, optional `user_id`, customer contact snapshot, total in paise, lifecycle status (`CREATED`, `PAID`, `PARTIALLY_REFUNDED`, `FAILED`, `REFUND_REQUESTED`, `REFUNDED`), and `razorpay_order_id`.
- `order_items` — Per-item quantity, `refunded_quantity`, and snapshot `unit_price_paise`.
- `payments` — Razorpay payment IDs, signatures, captured/failed amounts.
- `refunds` & `refund_items` — Itemized refund records, reasons, Cloudinary evidence links, and Razorpay refund references.
