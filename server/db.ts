import pg from 'pg';
import type { PoolClient, QueryResultRow } from 'pg';
import { env } from './env.js';
import { hashPassword } from './security.js';

const { Pool } = pg;

const isLocalDb =
  env.databaseUrl.includes('localhost') ||
  env.databaseUrl.includes('127.0.0.1') ||
  env.databaseUrl.includes('sslmode=disable');

export const pool = new Pool({
  connectionString: env.databaseUrl,
  ssl: isLocalDb ? undefined : { rejectUnauthorized: false },
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000,
});

pool.on('error', (err) => {
  console.error('[pg pool error]', err.message);
});

export type DbClient = Pick<PoolClient, 'query'>;

export async function query<T extends QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
  client?: DbClient,
): Promise<{ rows: T[]; rowCount: number }> {
  const executor = client ?? pool;
  const res = await executor.query<T>(sql, params);
  return { rows: res.rows, rowCount: res.rowCount ?? 0 };
}

export async function queryOne<T extends QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
  client?: DbClient,
): Promise<T | null> {
  const res = await query<T>(sql, params, client);
  return res.rows[0] ?? null;
}

export async function queryAll<T extends QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
  client?: DbClient,
): Promise<T[]> {
  const res = await query<T>(sql, params, client);
  return res.rows;
}

export async function execute(
  sql: string,
  params: unknown[] = [],
  client?: DbClient,
): Promise<{ rowCount: number }> {
  const res = await query(sql, params, client);
  return { rowCount: res.rowCount };
}

export async function runInTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  } finally {
    client.release();
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function generateRefCode(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, '0');
  const rnd2 = Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, '0');
  return `${prefix}-${ts}${rnd}${rnd2}`;
}

// ======================== PERSISTENT FILE STORAGE (POSTGRES) ========================
export async function saveStoredFile(key: string, mimeType: string, data: Buffer): Promise<void> {
  await execute(
    `INSERT INTO stored_files (key, mime_type, data, created_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (key) DO UPDATE SET mime_type = EXCLUDED.mime_type, data = EXCLUDED.data`,
    [key, mimeType, data, nowIso()],
  );
}

export async function getStoredFile(key: string): Promise<{ mime_type: string; data: Buffer } | null> {
  return queryOne<{ mime_type: string; data: Buffer }>(
    'SELECT mime_type, data FROM stored_files WHERE key = $1',
    [key],
  );
}

// ======================== SCHEMA ========================
export async function initSchema(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS stored_files (
      key TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data BYTEA NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      public_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      invite_code TEXT NOT NULL UNIQUE,
      email_verified INTEGER NOT NULL DEFAULT 1,
      email_verified_at TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

    CREATE TABLE IF NOT EXISTS admin_users (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('super_admin', 'admin')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_email_lower ON admin_users (LOWER(email));

    CREATE TABLE IF NOT EXISTS sessions (
      id SERIAL PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'admin')),
      actor_id INTEGER NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_actor ON sessions (actor_type, actor_id);

    CREATE TABLE IF NOT EXISTS wallets (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      available_micro BIGINT NOT NULL DEFAULT 0 CHECK (available_micro >= 0),
      pending_withdrawal_micro BIGINT NOT NULL DEFAULT 0 CHECK (pending_withdrawal_micro >= 0),
      total_deposited_micro BIGINT NOT NULL DEFAULT 0 CHECK (total_deposited_micro >= 0),
      total_withdrawn_micro BIGINT NOT NULL DEFAULT 0 CHECK (total_withdrawn_micro >= 0),
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id SERIAL PRIMARY KEY,
      reference_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN (
        'deposit_credit',
        'withdrawal_reserve',
        'withdrawal_complete',
        'withdrawal_refund',
        'gift_card_reserve',
        'gift_card_complete',
        'gift_card_refund',
        'admin_adjustment'
      )),
      direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit', 'neutral')),
      amount_micro BIGINT NOT NULL CHECK (amount_micro >= 0),
      inr_paise_snapshot BIGINT NOT NULL DEFAULT 0,
      rate_scaled_snapshot BIGINT NOT NULL DEFAULT 0,
      balance_before_micro BIGINT NOT NULL,
      balance_after_micro BIGINT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'reversed', 'rejected')),
      entity_type TEXT,
      entity_id INTEGER,
      idempotency_key TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      metadata_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_wallet_tx_user_created ON wallet_transactions (user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS deposits (
      id SERIAL PRIMARY KEY,
      reference_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      network TEXT NOT NULL CHECK (network IN ('BEP20', 'TRC20', 'ERC20')),
      wallet_address_used TEXT NOT NULL,
      amount_micro BIGINT NOT NULL CHECK (amount_micro > 0),
      inr_paise_estimate BIGINT NOT NULL DEFAULT 0,
      rate_scaled_at_submit BIGINT NOT NULL,
      txid TEXT NOT NULL,
      screenshot_path TEXT,
      status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN (
        'pending_review',
        'under_verification',
        'approved',
        'rejected',
        'requires_attention'
      )),
      submitted_at TEXT NOT NULL,
      review_deadline_at TEXT NOT NULL,
      overdue_notified_at TEXT,
      reviewed_by_admin_id INTEGER REFERENCES admin_users(id),
      approved_at TEXT,
      rejected_at TEXT,
      rejection_reason TEXT,
      admin_notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_deposits_txid_lower ON deposits (LOWER(txid));
    CREATE INDEX IF NOT EXISTS idx_deposits_user ON deposits (user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_deposits_status_deadline ON deposits (status, review_deadline_at);

    CREATE TABLE IF NOT EXISTS inr_deposits (
      id SERIAL PRIMARY KEY,
      reference_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      method TEXT NOT NULL DEFAULT 'UPI' CHECK (method IN ('UPI', 'BANK')),
      amount_inr_paise BIGINT NOT NULL CHECK (amount_inr_paise > 0),
      amount_micro BIGINT NOT NULL CHECK (amount_micro > 0),
      rate_scaled_at_submit BIGINT NOT NULL,
      utr_number TEXT NOT NULL,
      payment_destination_used TEXT NOT NULL DEFAULT '',
      screenshot_path TEXT,
      status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN (
        'pending_review',
        'under_verification',
        'approved',
        'rejected',
        'requires_attention'
      )),
      submitted_at TEXT NOT NULL,
      review_deadline_at TEXT NOT NULL,
      overdue_notified_at TEXT,
      reviewed_by_admin_id INTEGER REFERENCES admin_users(id),
      approved_at TEXT,
      rejected_at TEXT,
      rejection_reason TEXT,
      admin_notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inr_deposits_utr_lower ON inr_deposits (LOWER(utr_number));
    CREATE INDEX IF NOT EXISTS idx_inr_deposits_user ON inr_deposits (user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_inr_deposits_status_deadline ON inr_deposits (status, review_deadline_at);

    CREATE TABLE IF NOT EXISTS payment_methods (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      method_type TEXT NOT NULL CHECK (method_type IN ('bank', 'upi', 'both')),
      label TEXT NOT NULL,
      account_holder_name TEXT NOT NULL,
      bank_account_number TEXT NOT NULL DEFAULT '',
      ifsc_code TEXT NOT NULL DEFAULT '',
      upi_id TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payment_methods_user ON payment_methods (user_id);

    CREATE TABLE IF NOT EXISTS withdrawals (
      id SERIAL PRIMARY KEY,
      reference_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK (category IN ('bank_upi', 'gift_card')),
      amount_micro BIGINT NOT NULL CHECK (amount_micro > 0),
      fee_micro BIGINT NOT NULL DEFAULT 0 CHECK (fee_micro >= 0),
      net_amount_micro BIGINT NOT NULL DEFAULT 0 CHECK (net_amount_micro >= 0),
      rate_scaled_snapshot BIGINT NOT NULL,
      inr_paise_gross BIGINT NOT NULL,
      inr_paise_fee BIGINT NOT NULL DEFAULT 0,
      inr_paise_payable BIGINT NOT NULL,
      account_holder_name TEXT NOT NULL DEFAULT '',
      bank_account_number TEXT NOT NULL DEFAULT '',
      ifsc_code TEXT NOT NULL DEFAULT '',
      upi_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'approved', 'completed', 'rejected')),
      payment_reference TEXT,
      rejection_reason TEXT,
      admin_notes TEXT,
      reviewed_by_admin_id INTEGER REFERENCES admin_users(id),
      processed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawals (user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals (status, created_at DESC);

    CREATE TABLE IF NOT EXISTS gift_cards (
      id SERIAL PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Quick Commerce',
      description TEXT NOT NULL DEFAULT '',
      brand_color TEXT NOT NULL DEFAULT '#0F3D6E',
      brand_accent TEXT NOT NULL DEFAULT '#1967D2',
      logo_path TEXT,
      denominations_inr_json TEXT NOT NULL DEFAULT '[]',
      allow_custom_amount INTEGER NOT NULL DEFAULT 0,
      min_custom_inr INTEGER NOT NULL DEFAULT 100,
      max_custom_inr INTEGER NOT NULL DEFAULT 10000,
      fee_bps INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gift_card_inventory (
      id SERIAL PRIMARY KEY,
      gift_card_id INTEGER NOT NULL REFERENCES gift_cards(id) ON DELETE CASCADE,
      denomination_inr INTEGER NOT NULL CHECK (denomination_inr > 0),
      code_encrypted TEXT NOT NULL,
      pin_encrypted TEXT,
      code_hash TEXT NOT NULL UNIQUE,
      code_masked TEXT NOT NULL,
      expires_on TEXT,
      status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reserved', 'delivered', 'disabled')),
      assigned_order_id INTEGER,
      added_by_admin_id INTEGER REFERENCES admin_users(id),
      delivered_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_gc_inventory_lookup ON gift_card_inventory (gift_card_id, denomination_inr, status);

    CREATE TABLE IF NOT EXISTS gift_card_orders (
      id SERIAL PRIMARY KEY,
      reference_code TEXT NOT NULL UNIQUE,
      withdrawal_id INTEGER NOT NULL UNIQUE REFERENCES withdrawals(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      gift_card_id INTEGER NOT NULL REFERENCES gift_cards(id),
      denomination_inr INTEGER NOT NULL CHECK (denomination_inr > 0),
      quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity = 1),
      recipient_email TEXT NOT NULL,
      email_verified_via_otp INTEGER NOT NULL DEFAULT 0,
      inventory_id INTEGER REFERENCES gift_card_inventory(id),
      fulfillment_mode TEXT NOT NULL DEFAULT 'manual_inventory' CHECK (fulfillment_mode IN ('manual_inventory', 'provider_api')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'approved', 'completed', 'rejected')),
      rejection_reason TEXT,
      admin_notes TEXT,
      fulfilled_by_admin_id INTEGER REFERENCES admin_users(id),
      fulfilled_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_gc_orders_user ON gift_card_orders (user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_gc_orders_status ON gift_card_orders (status, created_at DESC);

    CREATE TABLE IF NOT EXISTS email_otps (
      id SERIAL PRIMARY KEY,
      purpose TEXT NOT NULL CHECK (purpose IN ('email_verify', 'password_reset', 'gift_card_withdrawal')),
      email TEXT NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      otp_hash TEXT NOT NULL,
      context_json TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      used_at TEXT,
      expires_at TEXT NOT NULL,
      resend_available_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_otps_lookup ON email_otps (purpose, LOWER(email), created_at DESC);

    CREATE TABLE IF NOT EXISTS email_logs (
      id SERIAL PRIMARY KEY,
      recipient_email TEXT NOT NULL,
      template_name TEXT NOT NULL,
      subject TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('sent', 'smtp_not_configured', 'failed')),
      error_message TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      is_secret INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT '',
      updated_by_admin_id INTEGER REFERENCES admin_users(id),
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_activity_logs (
      id SERIAL PRIMARY KEY,
      admin_id INTEGER REFERENCES admin_users(id),
      admin_email TEXT,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      details_json TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_admin_logs_created ON admin_activity_logs (created_at DESC);

    CREATE TABLE IF NOT EXISTS admin_notifications (
      id SERIAL PRIMARY KEY,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      entity_type TEXT,
      entity_id INTEGER,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_admin_notif_unread ON admin_notifications (is_read, created_at DESC);

    CREATE TABLE IF NOT EXISTS support_tickets (
      id SERIAL PRIMARY KEY,
      reference_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'active', 'closed')),
      assigned_admin_id INTEGER REFERENCES admin_users(id),
      assigned_admin_name TEXT,
      accepted_at TEXT,
      closed_at TEXT,
      last_message_at TEXT NOT NULL,
      unread_for_admin INTEGER NOT NULL DEFAULT 0,
      unread_for_user INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets (user_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets (status, last_message_at DESC);

    CREATE TABLE IF NOT EXISTS support_messages (
      id SERIAL PRIMARY KEY,
      ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      sender_type TEXT NOT NULL CHECK (sender_type IN ('user', 'admin', 'system')),
      sender_id INTEGER,
      sender_name TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages (ticket_id, id ASC);
  `);
}

// ======================== SETTINGS CACHE ========================
const settingsCache = new Map<string, string>();

export async function loadSettingsCache(): Promise<void> {
  const rows = await queryAll<{ key: string; value: string }>('SELECT key, value FROM platform_settings');
  settingsCache.clear();
  for (const r of rows) {
    settingsCache.set(r.key, r.value);
  }
}

export function getSetting(key: string, fallback = ''): string {
  return settingsCache.has(key) ? (settingsCache.get(key) as string) : fallback;
}

export async function setSetting(key: string, value: string, adminId: number | null = null): Promise<void> {
  const ts = nowIso();
  await execute(
    `INSERT INTO platform_settings (key, value, updated_by_admin_id, updated_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (key) DO UPDATE SET
       value = EXCLUDED.value,
       updated_by_admin_id = EXCLUDED.updated_by_admin_id,
       updated_at = EXCLUDED.updated_at`,
    [key, value, adminId, ts],
  );
  settingsCache.set(key, value);
}

async function seedSettings(): Promise<void> {
  const ts = nowIso();
  const defaults: Array<[string, string, number, string]> = [
    ['usd_inr_rate', '140.00', 0, 'Platform USD/USDT to INR conversion rate (initial: 1 USD = ₹140)'],
    ['usdt_bep20_address', env.defaults.bep20Address, 0, 'BEP20 (BNB Smart Chain) USDT deposit address'],
    ['usdt_trc20_address', env.defaults.trc20Address, 0, 'TRC20 (TRON) USDT deposit address'],
    ['usdt_erc20_address', env.defaults.erc20Address, 0, 'ERC20 (Ethereum) USDT deposit address'],
    ['min_deposit_bep20_usdt', '10.00', 0, 'Minimum BEP20 USDT deposit'],
    ['min_deposit_trc20_usdt', '10.00', 0, 'Minimum TRC20 USDT deposit'],
    ['min_deposit_erc20_usdt', '25.00', 0, 'Minimum ERC20 USDT deposit'],
    ['inr_upi_id', '', 0, 'UPI ID for receiving INR deposits'],
    ['inr_upi_name', 'MecorPay', 0, 'Payee name shown on INR UPI QR'],
    ['inr_bank_holder', '', 0, 'Account holder name for INR bank transfer deposits'],
    ['inr_bank_name', '', 0, 'Bank name for INR bank transfer deposits'],
    ['inr_bank_account', '', 0, 'Bank account number for INR deposits'],
    ['inr_bank_ifsc', '', 0, 'IFSC code for INR bank transfer deposits'],
    ['min_deposit_inr', '100.00', 0, 'Minimum INR deposit amount'],
    ['bank_withdrawal_fee_bps', '0', 0, 'Bank/UPI withdrawal fee in basis points (100 bps = 1%)'],
    ['gift_card_fee_bps', '0', 0, 'Default gift card fee in basis points (100 bps = 1%)'],
    ['min_withdrawal_usdt', '5.00', 0, 'Minimum withdrawal amount in USDT'],
    ['max_withdrawal_usdt', '5000.00', 0, 'Maximum single withdrawal amount in USDT'],
    ['review_window_minutes', '120', 0, 'Estimated manual deposit review window in minutes'],
    ['platform_name', 'MecorPay', 0, 'Display name of the platform'],
    ['support_email', 'support@mecorpay.local', 0, 'User support email address'],
    ['smtp_host', env.smtp.host, 0, 'SMTP server hostname'],
    ['smtp_port', String(env.smtp.port), 0, 'SMTP server port'],
    ['smtp_secure', String(env.smtp.secure), 0, 'Use TLS/SSL on connect (true/false)'],
    ['smtp_user', env.smtp.user, 0, 'SMTP username'],
    ['smtp_pass_encrypted', '', 1, 'Encrypted SMTP password (set via Admin Settings or .env)'],
    ['smtp_from', env.smtp.from, 0, 'Sender From header for outbound emails'],
  ];

  for (const [k, v, isSecret, desc] of defaults) {
    await execute(
      `INSERT INTO platform_settings (key, value, is_secret, description, updated_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (key) DO NOTHING`,
      [k, v, isSecret, desc, ts],
    );
  }
}

async function seedGiftCards(): Promise<void> {
  const existing = await queryOne<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM gift_cards');
  if (Number(existing?.cnt || 0) > 0) return;

  const ts = nowIso();
  const cards = [
    { slug: 'zepto', name: 'Zepto', category: 'Quick Commerce', description: '10-minute grocery & daily essentials voucher', brand_color: '#3D0E66', brand_accent: '#FF3269', denominations: [100, 250, 500, 1000, 2000], allow_custom: 1, min_custom: 100, max_custom: 5000, sort_order: 1 },
    { slug: 'blinkit', name: 'Blinkit', category: 'Quick Commerce', description: 'Instant groceries, electronics & essentials', brand_color: '#F8CB46', brand_accent: '#0C831F', denominations: [100, 250, 500, 1000, 2000], allow_custom: 1, min_custom: 100, max_custom: 5000, sort_order: 2 },
    { slug: 'instamart', name: 'Instamart', category: 'Quick Commerce', description: 'Swiggy Instamart instant grocery gift card', brand_color: '#FF5200', brand_accent: '#0F3D6E', denominations: [150, 250, 500, 1000, 2000], allow_custom: 0, min_custom: 150, max_custom: 5000, sort_order: 3 },
    { slug: 'flipkart-minutes', name: 'Flipkart Minutes', category: 'Quick Commerce', description: 'Fast delivery voucher for Flipkart Minutes', brand_color: '#2874F0', brand_accent: '#FFE500', denominations: [250, 500, 1000, 2500], allow_custom: 1, min_custom: 100, max_custom: 10000, sort_order: 4 },
    { slug: 'google-play', name: 'Google Play Store', category: 'Digital', description: 'Apps, games, movies, and subscriptions', brand_color: '#0F172A', brand_accent: '#10B981', denominations: [100, 200, 500, 1000, 1500], allow_custom: 0, min_custom: 100, max_custom: 5000, sort_order: 5 },
    { slug: 'zomato', name: 'Zomato', category: 'Food & Dining', description: 'Food delivery & dining out gift voucher', brand_color: '#E23744', brand_accent: '#1C1C1C', denominations: [250, 500, 1000, 2000], allow_custom: 1, min_custom: 100, max_custom: 5000, sort_order: 6 },
    { slug: 'swiggy', name: 'Swiggy', category: 'Food & Dining', description: 'Meals, Dineout & Genie e-gift card', brand_color: '#FC8019', brand_accent: '#111827', denominations: [250, 500, 1000, 2000], allow_custom: 1, min_custom: 100, max_custom: 5000, sort_order: 7 },
    { slug: 'amazon-pay', name: 'Amazon Pay', category: 'Shopping', description: 'Shop across Amazon & pay bills directly', brand_color: '#131921', brand_accent: '#FF9900', denominations: [250, 500, 1000, 2000, 5000], allow_custom: 1, min_custom: 100, max_custom: 10000, sort_order: 8 },
    { slug: 'jiffy', name: 'Jiffy', category: 'Quick Commerce', description: 'Fast grocery & daily essentials voucher', brand_color: '#0E7490', brand_accent: '#06B6D4', denominations: [100, 250, 500, 1000, 2000], allow_custom: 1, min_custom: 100, max_custom: 5000, sort_order: 9 },
    { slug: 'bistro', name: 'Bistro', category: 'Food & Dining', description: 'Quick snacks, meals & beverages e-gift card', brand_color: '#B45309', brand_accent: '#F59E0B', denominations: [150, 250, 500, 1000, 2000], allow_custom: 1, min_custom: 100, max_custom: 5000, sort_order: 10 },
  ];

  for (const c of cards) {
    await execute(
      `INSERT INTO gift_cards (
        slug, name, category, description, brand_color, brand_accent,
        denominations_inr_json, allow_custom_amount, min_custom_inr, max_custom_inr, fee_bps, sort_order,
        created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$11,$12,$12)
      ON CONFLICT (slug) DO NOTHING`,
      [
        c.slug,
        c.name,
        c.category,
        c.description,
        c.brand_color,
        c.brand_accent,
        JSON.stringify(c.denominations),
        c.allow_custom,
        c.min_custom,
        c.max_custom,
        c.sort_order,
        ts,
      ],
    );
  }
}

export async function seedInitialAdminIfConfigured(): Promise<void> {
  const candidates: Array<{ email?: string; password?: string; name?: string }> = [
    {
      email: process.env.ADMIN_EMAIL?.trim(),
      password: process.env.ADMIN_PASSWORD,
      name: process.env.ADMIN_NAME?.trim() || 'Super Admin',
    },
    {
      email: process.env.ADMIN_2_EMAIL?.trim(),
      password: process.env.ADMIN_2_PASSWORD,
      name: process.env.ADMIN_2_NAME?.trim() || 'Admin',
    },
  ];

  const ts = nowIso();
  for (const c of candidates) {
    if (!c.email || !c.password) continue;
    const normalized = c.email.toLowerCase();
    const existing = await queryOne<{ id: number }>(
      'SELECT id FROM admin_users WHERE LOWER(email) = LOWER($1)',
      [normalized],
    );
    if (!existing) {
      await execute(
        `INSERT INTO admin_users (email, full_name, password_hash, role, status, created_at, updated_at)
         VALUES ($1, $2, $3, 'super_admin', 'active', $4, $4)`,
        [normalized, c.name || 'Admin', hashPassword(c.password), ts],
      );
    }
  }
}

export async function logAdminActivity(
  params: {
    adminId: number | null;
    adminEmail: string | null;
    action: string;
    entityType?: string;
    entityId?: string | number;
    details?: Record<string, unknown>;
    ipAddress?: string;
  },
  client?: DbClient,
): Promise<void> {
  await execute(
    `INSERT INTO admin_activity_logs (admin_id, admin_email, action, entity_type, entity_id, details_json, ip_address, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      params.adminId,
      params.adminEmail,
      params.action,
      params.entityType ?? null,
      params.entityId !== undefined ? String(params.entityId) : null,
      params.details ? JSON.stringify(params.details) : null,
      params.ipAddress ?? null,
      nowIso(),
    ],
    client,
  );
}

export async function initializeDatabase(): Promise<void> {
  await initSchema();
  await seedSettings();
  await loadSettingsCache();
  await seedGiftCards();
  await seedInitialAdminIfConfigured();
}
