# MecorPay — USDT Deposit, Wallet & Gift Card Platform

A full-stack, mobile-first and desktop-responsive USDT deposit and withdrawal web application inspired by the provided reference video design (soft light surfaces, deep Royal Plum `#260744` accents, emerald USDT top-up highlights, obsidian dark summary hero cards, pill filter tabs, and crisp tabular numerals).

---

## Key Features

- **User Authentication & Security**: Registration, Login, Forgot Password, Reset Password, Email OTP Verification, Change Password, `scrypt` password hashing, server-side `HttpOnly` sessions, CSRF protection, rate limiting, and separate user/admin role-based access control.
- **USDT Deposit System (BEP20 / TRC20 / ERC20)**: Admin-configurable wallet addresses, local QR code generation (`qrcode`), copy address button, minimum deposit validation, important network warnings, optional payment screenshot upload (validated PNG/JPEG/WebP, max 5 MB), and duplicate TXID prevention.
- **2-Hour Manual Deposit Review System**: Every deposit enters `pending_review` with an exact 2-hour deadline (`review_deadline_at`), live ticking countdown on both user and admin dashboards, background overdue monitor that automatically promotes expired reviews to `requires_attention` (**never auto-approves**), blockchain explorer verification gate, mandatory decline reason, atomic idempotent wallet crediting, and immutable audit logs.
- **Wallet & USD → INR Conversion**: Exact fixed-point `BigInt` decimal arithmetic (micro-USDT, paise, basis-point fees). Initial configurable rate `1 USD = ₹140.00`. Separate tracking for total balance, available balance, pending deposits, pending withdrawals, total deposits, and total withdrawals backed by an immutable `wallet_transactions` ledger.
- **Bank Transfer / UPI Withdrawals**: Save/manage payment methods (`Add Wallet`), validate bank account numbers/IFSC/UPI IDs, compute fees & payable INR server-side, confirmation modal, atomic balance reservation, admin completion with UTR/payment reference, and atomic refund on rejection.
- **Gift Card Withdrawals**: Pre-seeded catalog (**Zepto, Blinkit, Instamart, Flipkart Minutes, Google Play Store, Zomato, Swiggy, Amazon Pay**), admin-uploadable custom logos, denominations & custom INR amounts, mandatory Email OTP verification (6-digit random cryptographic OTP, hashed at rest, 10-minute expiry, 5-attempt cap, 60s resend cooldown — never returned in API responses or logs), AES-256-GCM encrypted genuine voucher inventory, and manual admin fulfillment delivering real voucher codes via email (zero fake generated codes).
- **Separate Admin Control Panel (`/admin/login`)**: Overview KPIs & overdue alerts, User Management (search, ledger inspection, suspend/activate), Deposit Management (filters, explorer verification, screenshot viewer, approve/decline), Withdrawal Management (Bank/UPI + Gift Cards), Gift Card & Encrypted Inventory Management, Platform Settings (wallet addresses, rate, fees, limits, SMTP), Audit & Email Logs, and one-click SQLite database backups.

---

## Project Structure

```text
mecorpay/
├── package.json
├── tsconfig.json
├── tsconfig.server.json
├── vite.config.ts
├── index.html
├── .env.example
├── server/
│   ├── index.ts                 # Express API server, Helmet, CSRF, rate limits, static SPA
│   ├── env.ts                   # Environment loader & directory initialization
│   ├── db.ts                    # node:sqlite WAL schema, seeds, transactions, backup
│   ├── decimal.ts               # Exact BigInt fixed-point USDT / INR / rate math
│   ├── security.ts              # scrypt, HMAC OTP, AES-256-GCM encryption, masking
│   ├── auth.ts                  # User & Admin server-side session + CSRF middleware
│   ├── email.ts                 # Nodemailer SMTP integration + HTML email templates
│   ├── scheduler.ts             # 2-hour overdue deposit review monitor & session cleanup
│   ├── routes/
│   │   ├── auth.ts
│   │   ├── wallet.ts
│   │   ├── deposits.ts
│   │   ├── withdrawals.ts
│   │   └── admin.ts
│   └── scripts/
│       └── seed-admin.ts        # CLI tool to create/update super_admin account
├── src/
│   ├── index.css                # Tailwind v4 + reference video design tokens
│   ├── App.tsx                  # Protected user & admin routing
│   ├── context/                 # AuthContext & ToastContext
│   ├── lib/                     # Typed API client, formatters, shared types
│   ├── components/              # UserLayout, AdminLayout, QrCode, Modal, StatusBadge, etc.
│   └── pages/
│       ├── auth/                # Login, Register, Forgot, Reset, Verify Email
│       ├── user/                # Home, DailyDetails, Deposit, Withdraw, GiftCards, History, Profile
│       └── admin/               # Login, Overview, Deposits, Withdrawals, GiftCards, Users, Settings, Logs
├── data/                        # Runtime SQLite database & backups (gitignored)
└── uploads/                     # Uploaded proof screenshots & gift card logos (gitignored)
```

---

## Technologies Used

- **Frontend**: React 19, TypeScript, Vite 6, Tailwind CSS v4, React Router 7, Lucide Icons, `qrcode`.
- **Backend**: Node.js 24 (`node:sqlite` built-in ACID WAL SQLite), Express 5, TypeScript, Zod, Multer, Nodemailer, Helmet, Express Rate Limit.

---

## Environment Variables

Copy `.env.example` to `.env` and configure your values:

```bash
cp .env.example .env
```

Required / key variables:

| Variable | Description |
| --- | --- |
| `NODE_ENV` | `development` or `production` |
| `PORT` | Backend API port (default `4000`) |
| `APP_ORIGIN` / `PUBLIC_APP_URL` | Allowed origin for CSRF protection |
| `DATABASE_PATH` | SQLite file path (default `./data/mecorpay.sqlite`) |
| `UPLOAD_DIR` | Proof screenshots & gift card logo directory |
| `BACKUP_DIR` | Directory for SQLite `VACUUM INTO` backups |
| `SESSION_SECRET` | Strong 32+ byte random hex string (required in production) |
| `ENCRYPTION_KEY` | 64-character hex string (32 bytes) for AES-256-GCM encryption |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | Initial super admin account credentials for `seed:admin` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | SMTP email server credentials |
| `USDT_BEP20_ADDRESS`, `USDT_TRC20_ADDRESS`, `USDT_ERC20_ADDRESS` | Optional initial deposit addresses (editable live in Admin → Settings) |
| `GIFT_CARD_PROVIDER` | `manual` (genuine encrypted admin inventory) or `provider_api` |

Generate strong secrets with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## Database Setup & Admin Account Setup

The SQLite schema, default platform settings (`1 USD = ₹140.00`), and 8 gift card categories are initialized automatically on first server start with WAL mode and foreign keys enabled.

Create or update your Super Admin account:

```bash
npm run seed:admin -- admin@yourdomain.com "YourStrongPassword123!" "Platform Admin"
```

---

## Local Development

```bash
npm install
npm run dev
```

- Frontend (Vite dev server): `http://localhost:5173`
- Backend API (Express): `http://127.0.0.1:4000`
- User Login: `http://localhost:5173/login`
- Admin Login: `http://localhost:5173/admin/login`

Run typechecking and production build:

```bash
npm run typecheck
npm run build
```

---

## Production Deployment

1. Set `NODE_ENV=production` and configure strong `SESSION_SECRET`, `ENCRYPTION_KEY`, `APP_ORIGIN`, `PUBLIC_APP_URL`, and SMTP credentials.
2. Put Express behind an HTTPS reverse proxy (Nginx / Caddy / Cloudflare) so `Secure` session cookies transmit safely over TLS.
3. Build and start the unified production server (serves both `/api/*` and the built React SPA from `dist/`):
   ```bash
   npm run build
   npm start
   ```
4. Run periodic database backups via `POST /api/admin/backup` (or **Admin → Settings → Backup Database**).

---

## Integrations Requiring External Credentials / Configuration

The core platform, database, manual deposit workflow, ledger, wallet, and admin console run completely out of the box. To enable live external delivery, configure:

1. **USDT Deposit Wallet Addresses**: Add your real BEP20, TRC20, and ERC20 USDT receiving addresses in **Admin → Platform Settings** (or `.env`).
2. **SMTP Email Service**: Provide real SMTP credentials (Gmail App Password, Resend SMTP, Brevo, SendGrid, or Amazon SES) in `.env` or **Admin → Platform Settings** to send live OTPs, deposit notifications, withdrawal updates, and gift card delivery emails.
3. **Genuine Gift Card Inventory / Provider API**: Upload real purchased gift card codes in **Admin → Gift Cards & Stock** (stored AES-256-GCM encrypted) for manual fulfillment, or connect an authorized gift card distributor API (`GIFT_CARD_API_BASE_URL`, `GIFT_CARD_API_KEY`).
