# Frontend Web App — Tools, Libraries & Setup Guide

The `frontend/` application is a responsive Single-Page Application (SPA) built with **React 19** and **Vite**, and also wraps the same UI as a native Android app via **Capacitor 9** (see **[Android App Documentation](./android/README.md)**). It delivers the customer storefront, Razorpay checkout, user account & order/refund portal, downloadable PDF invoices, and the role-restricted Admin Dashboard.

---

## Included Tools & Libraries

### Runtime Dependencies (`package.json`)

| Package | Purpose in This Project |
| :--- | :--- |
| **`react`** (`^19.3.1`) | Component-based UI rendering and state management (`useState`, `useEffect`, `useCallback`, `useRef`) across storefront, auth, account management, and admin workflows. |
| **`react-dom`** (`^19.3.1`) | Mounts the React component tree into `#root` (`src/main.jsx`). |

### Development & Build Tools (`package.json`)

| Package | Purpose in This Project |
| :--- | :--- |
| **`vite`** (`^8.4.0`) | Development server with Hot Module Replacement (HMR) and production bundler (`npm run build` -> `dist/`). |
| **`@vitejs/plugin-react`** (`^6.3.0`) | Enables React fast refresh and JSX compilation inside Vite. |
| **`oxlint`** (`^1.94.0`) | High-speed static analyzer configured via `.oxlintrc.json` (`react` and `oxc` plugins, enforcing `react/rules-of-hooks` and `react/only-export-components`). |
| **`@types/react`** (`^19.3.0`), **`@types/react-dom`** (`^19.3.0`) | Editor IntelliSense and React 19 type definitions. |
| **`@vitejs/devtools`**, **`@vitejs/devtools-rolldown`**, **`@vitejs/devtools-vite`** (`^0.8.3`) | Vite devtools integration active during development (`apply: 'serve'` in `vite.config.js`). |

### External SDKs & Browser APIs Used

- **Razorpay Checkout SDK (`https://checkout.razorpay.com/v1/checkout.js`):** Loaded in `index.html` and invoked via `window.Razorpay` in `src/App.jsx` to process online payments, verify signatures on completion, or cancel orders and restore stock when the modal is dismissed.
- **Native `fetch` & Blob File Downloads (`src/utils/format.js`):** Communicates with the backend API (`VITE_API_BASE_URL`), formats currency in INR (`₹`) and timestamps in IST (`Asia/Kolkata`), and triggers browser downloads for backend-generated `invoice-<ORDER_NUMBER>.pdf` files.
- **CSS Custom Properties & Media Queries (`src/App.css`, `src/index.css`):** Implements light/dark mode theming (persisted via `localStorage`), multi-column responsive grids, mobile-friendly wrapped controls, horizontally scrollable admin tables (`.table-scroll`), and auto-aligning navigation menus.

---

## Setup Commands

### 1. Install Frontend Dependencies

```bash
cd frontend
npm install
```

### 2. Configure Environment Variables

Create `frontend/.env` pointing to your running backend API server (defaults to `http://localhost:5000` if omitted):

```env
VITE_API_BASE_URL=http://localhost:5000
```

> When deploying to **Vercel**, set `VITE_API_BASE_URL` in the Vercel project's Environment Variables to your live backend URL (for example, your Render service URL).

### 3. Run, Lint, Build & Preview

Run from inside `frontend/`:

```bash
# Start local development server with HMR (default: http://localhost:5173)
npm run dev

# Run unit tests (built-in Node test runner, tests/*.test.js)
npm test

# Run static code & React hook checks via oxlint
npm run lint

# Build production bundle into frontend/dist/
npm run build

# Locally preview the production build
npm run preview
```

---

## Component & Module Structure

```text
frontend/
├── index.html                    # HTML shell + Razorpay Checkout script tag
├── vite.config.js                # Vite configuration with React plugin & dev-only devtools
├── .oxlintrc.json                # Oxlint rules configuration
└── src/
    ├── main.jsx                  # ReactDOM root mount
    ├── App.jsx                   # Top-level state, navigation bar & user hamburger menu,
    │                             # Storefront catalog/search/filters/checkout, guest Track & Refund
    ├── App.css                   # Responsive styling, theme variables, table scroll wrappers
    ├── index.css                 # Base root layout defaults
    ├── utils/
    │   └── format.js             # formatINR(), formatIST(), downloadOrderInvoice()
    └── components/
        ├── AuthPage.jsx          # Login, Signup, Forgot Password & 6-digit Email Reset Code flows
        ├── AccountPages.jsx      # ProfileView, AddressView, OrdersView (orders, 10-day returns,
        │                         # itemized refunds, PDF invoices), CartView, PasswordResetView
        └── AdminDashboard.jsx    # Restricted Admin panel: Add Product, Manage Products (edit,
                                  # hide/show, ↑/↓ reorder), Orders & Inline Order Details / Refunds
```

---

## Key UI Features Implemented

- **Storefront:** Partial-text product search bar, left-pane price sorting (*Featured*, *Low to High*, *High to Low*), *In stock only* filter, live cart quantity controls, and Razorpay checkout with post-purchase invoice download.
- **Navigation & Access Control:** `Hi, <Name> ☰` dropdown menu (Profile, Address, Orders, Cart, Password Reset, Logout) with automatic left/right viewport alignment on mobile; **Admin Dashboard** tab is shown only when logged in as the admin account.
- **Customer Orders Portal (`AccountPages.jsx`):** Tabbed view for **Orders**, **Return / Cancel Products** (with itemized checkbox & quantity selection, Cloudinary proof photo upload, and 10-day eligibility enforcement), **Refunds** history, and **Download Invoice (PDF)**.
- **Admin Dashboard (`AdminDashboard.jsx`):** Three dedicated sections (*Add Product*, *Manage Products*, *Orders and Refunds*) with horizontal table scrolling (`.table-scroll`) on mobile and inline expandable product editing & order detail views directly under the selected row.
