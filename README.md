# Fitness Products E-Commerce Platform

A full-stack e-commerce web application (**"Fitness products for Healthy & well built body"**) built with a **React + Vite** frontend and a **Node.js + Express + Neon PostgreSQL + Redis** backend.

It supports end-to-end online shopping—from catalog browsing, search, and filtering through stock-reserved Razorpay checkout, downloadable PDF invoices, 10-day self-service returns/itemized refunds, WhatsApp & email notifications, to role-restricted Admin inventory and order management.

---

## Documentation Index

- **[Backend Documentation](./backend/README.md)** — API architecture, libraries, database schema, `.env` configuration, verification tests, and setup commands.
- **[Frontend Documentation](./frontend/README.md)** — UI stack, libraries, components, responsive layout features, `.env` configuration, and setup commands.
- **[Android App Documentation](./frontend/android/README.md)** — Capacitor 9 native Android architecture, Razorpay & Downloads PDF bridges, SDK/tool setup, APK build commands, and device/emulator installation.

---

## Architecture Overview

```text
┌────────────────────────────┐        HTTPS / JSON + Bearer JWT       ┌─────────────────────────────────┐
│  Frontend (React 19/Vite)  │ ─────────────────────────────────────► │   Backend (Node.js / Express)   │
│  • Storefront & Filters    │                                        │  • Auth (scrypt + HS256 JWT)    │
│  • Cart & Razorpay Modal   │ ◄───────────────────────────────────── │  • Orders & Row-Level Locking   │
│  • Account Portal & Orders │         PDF Invoices / Order Data      │  • Itemized Refunds & Invoices  │
│  • Admin Dashboard         │                                        │  • Cloudinary Upload & Webhooks │
└────────────────────────────┘                                        └───────────┬─────────────────────┘
                                                                                  │
                 ┌──────────────────────────┬─────────────────────┬───────────────┴───────────────┐
                 ▼                          ▼                     ▼                               ▼
     ┌──────────────────────┐   ┌───────────────────────┐   ┌──────────────┐   ┌────────────────────────────────┐
     │  Neon PostgreSQL     │   │  Redis (ioredis)      │   │  Razorpay    │   │  External Notifications/Media  │
     │  • Users & Addresses │   │  • Product Catalog    │   │  • Orders    │   │  • Brevo API (Reset Emails)    │
     │  • Products & Stock  │   │    Cache (300s TTL)   │   │  • Payments  │   │  • WhatsApp Cloud API (Alerts) │
     │  • Orders, Payments, │   │  • Auto-Invalidation  │   │  • Webhooks  │   │  • Cloudinary (Product &       │
     │    & Itemized Refunds│   │                       │   │  • Refunds   │   │    Damage Proof Photos)        │
     └──────────────────────┘   └───────────────────────┘   └──────────────┘   └────────────────────────────────┘
```

---

## Complete Project Purpose & Features

### 1. Customer Storefront & Discovery (Frontend + Backend)
- **Catalog & Redis Caching:** Displays active fitness products (`id`, `sku`, `name`, `description`, `price_paise`, `stock_qty`, `image_url`) sorted by admin-defined display order, backed by a Redis cache-aside layer with automatic invalidation on stock or catalog updates.
- **Search & Filtering:** Live partial-text product search above the catalog grid, left-hand price sorting (*Featured Order*, *Price: Low to High*, *Price: High to Low*), and *In stock only* filtering.
- **Light & Dark Theme:** User-selectable light/dark mode persisted in `localStorage`.

### 2. Accounts, Authentication & Password Recovery
- **Registration & Login:** Account signup/login backed by PostgreSQL (`users` table), `scrypt` salted password hashing, and signed HS256 JWT sessions (`7`-day expiry).
- **Profile & Shipping Address:** Signed-in users can manage their name, WhatsApp/phone number (pre-filled into checkout), and full shipping address (rendered on invoices).
- **Email Password Reset:** Both unauthenticated (*Forgot Password*) and signed-in (*Password Reset -> Using Email Reset Code*) flows issue single-use, SHA-256 hashed 6-digit codes stored in `password_reset_tokens` (15-minute expiry) and sent via **Brevo Transactional Email API**. Signed-in users can also change their password directly using their current password.

### 3. Stock-Reserved Checkout & Razorpay Payments
- **Atomic Stock Reservation:** Creating an order locks product rows in PostgreSQL (`SELECT ... FOR UPDATE`), validates availability, deducts stock inside a transaction, and creates a matching Razorpay order.
- **Payment Verification & Auto-Rollback:** Successful checkout verifies Razorpay HMAC-SHA256 signatures (`/api/orders/verify-payment`) and triggers a WhatsApp confirmation message. Dismissing the Razorpay modal calls `/api/orders/:orderNumber/cancel` to mark the order `FAILED` and immediately restore reserved stock.
- **Webhook Safety:** `/api/webhooks/razorpay` verifies raw-body HMAC signatures and handles idempotent `payment.captured` and `payment.failed` events.

### 4. Orders, 10-Day Returns, Itemized Refunds & PDF Invoices
- **Order History & Guest Lookup:** Signed-in customers view their orders, returnable items, and refund history in one portal; guest customers can look up any order by `ORD-...` number on *Track & Refund*.
- **Itemized Partial & Full Refunds:** Supports selecting specific products and quantities to return/refund, optional damage/proof image upload to **Cloudinary**, Razorpay refund execution, automatic stock restoration, and WhatsApp refund notifications.
- **10-Day Eligibility Policy:** Customer cancellations/returns via the logged-in portal enforce a 10-day window from purchase (`within_return_window`).
- **Downloadable PDF Invoices:** Generates formatted A4 PDF invoices via `pdfkit` immediately after purchase and from order history.

### 5. Role-Restricted Admin Dashboard
- Visible and accessible only to the configured admin account (`ADMIN_EMAIL`, default `mohsinsang@gmail.com`) or automation requests carrying a valid `x-admin-key`.
- **Add Product:** Create products with Cloudinary file upload or image URL, pricing, stock, and visibility.
- **Manage Products:** Inline product editing, active/hidden storefront visibility toggles, and storefront display reordering (`↑` / `↓`).
- **Orders & Itemized Refunds:** Filter orders by status (`CREATED`, `PAID`, `PARTIALLY_REFUNDED`, `REFUNDED`, `FAILED`) or search by order number/customer/phone, and expand any order inline to inspect line items, refund history, or jump straight into refund processing.

---

## Repository Structure

```text
commerceWebsite/
├── package.json         # Root scripts & Neon config/env packages
├── neon.ts              # Neon configuration entry
├── backend/             # Node.js / Express REST API server
│   └── README.md        # Backend-specific tools, libraries & setup commands
└── frontend/            # React + Vite single-page web application
    └── README.md        # Frontend-specific tools, libraries & setup commands
```

---

## Complete End-to-End Setup Guide

### Prerequisites & External Tools

- **Node.js** (v18+ / v20+ LTS recommended) & **npm**
- **Neon PostgreSQL** (or any PostgreSQL 15+ database) — provides `DATABASE_URL` (and optional `DATABASE_URL_UNPOOLED` for migrations)
- **Redis** (Upstash Redis, Redis Cloud, or local Redis) — provides `REDIS_URL`
- **Razorpay Account** (Test or Live keys + optional Webhook secret)
- **Cloudinary Account** (for product & damage-proof image uploads)
- **Brevo Account** (API key + verified sender email for password reset codes)
- **Meta WhatsApp Cloud API** *(optional)* — skips cleanly if unset

### 1. Install All Dependencies

Run from the repository root (`commerceWebsite/`):

```bash
npm install
npm --prefix backend install
npm --prefix frontend install
```

### 2. Configure Environment Variables

Create **`.env`** in the repository root (`commerceWebsite/.env`):

```env
PORT=5000

# PostgreSQL (Neon)
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require
DATABASE_URL_UNPOOLED=postgresql://USER:PASSWORD@DIRECT_HOST/DBNAME?sslmode=require

# Redis Cache
REDIS_URL=redis://default:PASSWORD@HOST:PORT

# Auth & Admin Access
JWT_SECRET=replace-with-long-random-secret
ADMIN_API_KEY=replace-with-admin-api-key
ADMIN_EMAIL=mohsinsang@gmail.com

# Razorpay
RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx
RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxx
RAZORPAY_WEBHOOK_SECRET=replace-with-webhook-secret

# Cloudinary Image Uploads
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret

# Brevo Transactional Email (Password Reset Codes)
BREVO_API_KEY=xkeysib-xxxxxxxxxxxxxxxxxxxx
BREVO_SENDER_EMAIL=verified-sender@yourdomain.com
BREVO_SENDER_NAME=Fitness Store

# Meta WhatsApp Cloud API (Optional)
WHATSAPP_PHONE_NUMBER_ID=your_phone_number_id
WHATSAPP_TOKEN=your_meta_access_token
WHATSAPP_TEST_RECIPIENT=9198XXXXXXXX
```

Create **`frontend/.env`**:

```env
VITE_API_BASE_URL=http://localhost:5000
```

> For production deployments (e.g., **Vercel** for `frontend/` and **Render** for `backend/`), set the backend variables in your backend host's Environment settings and set `VITE_API_BASE_URL` to your deployed backend URL in Vercel.

### 3. Initialize the Database

**Option A — Fresh database setup (creates all 8 tables cleanly and seeds initial products):**

> **Warning:** `init-db.js` runs `db/schema.sql`, which drops existing tables before recreating and seeding them. Only run on a fresh/reset database.

```bash
cd backend
node scripts/init-db.js
```

**Option B — Existing database incremental migrations (safe to re-run):**

```bash
cd backend
node scripts/migrate-users.js
node scripts/migrate-user-profile.js
node scripts/migrate-password-reset.js
node scripts/migrate-partial-refunds.js
node scripts/migrate-product-order.js
```

### 4. Verify Tool Connections (Optional)

Run from inside `backend/`:

```bash
cd backend
node scripts/test-db.js
node scripts/test-redis.js
node scripts/test-razorpay.js
node scripts/test-cloudinary.js
node scripts/test-whatsapp.js
```

### 5. Run the Project Locally

Open two terminals:

**Terminal 1 — Backend API (`http://localhost:5000`):**

```bash
cd backend
node src/server.js
```

Verify health endpoint:

```bash
curl http://localhost:5000/health
```

**Terminal 2 — Frontend Web App (`http://localhost:5173`):**

```bash
npm --prefix frontend run dev
```

### 6. Unit Tests, Lint & Production Build Commands

```bash
# Run all backend & frontend unit tests (built-in Node test runner)
npm test

# Lint & build frontend bundle (outputs to frontend/dist/)
npm --prefix frontend run lint
npm --prefix frontend run build

# Root helper scripts (for TypeScript starter modules in backend/src/*.ts)
npm run build
npm run db:migrate
npm start
```
