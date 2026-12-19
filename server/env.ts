import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const isProd = process.env.NODE_ENV === 'production';

function resolvePath(raw: string | undefined, fallback: string): string {
  const target = path.resolve(process.cwd(), raw || fallback);
  return target;
}

function getOrGenerateSecret(envName: string, byteLength: number): string {
  const val = process.env[envName]?.trim();
  if (val && val.length >= 32 && !val.startsWith('replace-with-')) {
    return val;
  }
  if (isProd) {
    throw new Error(`Missing secure ${envName} environment variable in production.`);
  }
  // Persist a locally generated random secret inside data/.dev-secrets so restarts keep sessions & encrypted codes valid
  const dataDir = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const secretFile = path.join(dataDir, '.dev-secrets.json');
  let store: Record<string, string> = {};
  if (fs.existsSync(secretFile)) {
    try {
      store = JSON.parse(fs.readFileSync(secretFile, 'utf8'));
    } catch {
      store = {};
    }
  }
  if (!store[envName]) {
    store[envName] = crypto.randomBytes(byteLength).toString('hex');
    fs.writeFileSync(secretFile, JSON.stringify(store, null, 2), { mode: 0o600 });
  }
  return store[envName];
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd,
  port: Number(process.env.PORT || 4000),
  appOrigin: (process.env.APP_ORIGIN || 'http://localhost:5173').replace(/\/+$/, ''),
  publicAppUrl: (process.env.PUBLIC_APP_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  databasePath: resolvePath(process.env.DATABASE_PATH, './data/mecorpay.sqlite'),
  uploadDir: resolvePath(process.env.UPLOAD_DIR, './uploads'),
  backupDir: resolvePath(process.env.BACKUP_DIR, './data/backups'),
  sessionSecret: getOrGenerateSecret('SESSION_SECRET', 32),
  encryptionKeyHex: (() => {
    const raw = process.env.ENCRYPTION_KEY?.trim();
    if (raw && /^[0-9a-fA-F]{64}$/.test(raw)) return raw;
    if (isProd) {
      throw new Error('ENCRYPTION_KEY must be a 64-character hex string (32 bytes) in production.');
    }
    return getOrGenerateSecret('ENCRYPTION_KEY', 32).slice(0, 64);
  })(),
  smtp: {
    host: process.env.SMTP_HOST?.trim() || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER?.trim() || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM?.trim() || 'MecorPay <no-reply@mecorpay.local>',
  },
  giftCardProvider: process.env.GIFT_CARD_PROVIDER?.trim() || 'manual',
  giftCardApiBaseUrl: process.env.GIFT_CARD_API_BASE_URL?.trim() || '',
  giftCardApiKey: process.env.GIFT_CARD_API_KEY?.trim() || '',
  defaults: {
    bep20Address: process.env.USDT_BEP20_ADDRESS?.trim() || '',
    trc20Address: process.env.USDT_TRC20_ADDRESS?.trim() || '',
    erc20Address: process.env.USDT_ERC20_ADDRESS?.trim() || '',
  },
};

fs.mkdirSync(path.dirname(env.databasePath), { recursive: true });
fs.mkdirSync(env.uploadDir, { recursive: true });
fs.mkdirSync(path.join(env.uploadDir, 'proofs'), { recursive: true });
fs.mkdirSync(path.join(env.uploadDir, 'logos'), { recursive: true });
fs.mkdirSync(env.backupDir, { recursive: true });
