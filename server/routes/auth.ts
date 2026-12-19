import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { execute, generateRefCode, nowIso, queryOne, runInTransaction } from '../db.js';
import type { DbClient } from '../db.js';
import { clearSession, createSession, requireUser, revokeAllUserSessions } from '../auth.js';
import { isSmtpConfigured, sendLoginSecurityAlertEmail, sendOtpEmail } from '../email.js';
import {
  generateInviteCode,
  generateOtpCode,
  getClientIp,
  hashOtp,
  hashPassword,
  verifyOtpHash,
  verifyPassword,
} from '../security.js';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

const otpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many OTP requests. Please wait a few minutes.' },
});

const OTP_EXPIRY_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 60;

export async function createAndStoreOtp(params: {
  purpose: 'email_verify' | 'password_reset' | 'gift_card_withdrawal';
  email: string;
  userId?: number | null;
  context?: Record<string, unknown>;
}): Promise<{ code: string; expiresAt: string } | { cooldownSeconds: number }> {
  const email = params.email.trim().toLowerCase();
  const latest = await queryOne<{ resend_available_at: string }>(
    `SELECT resend_available_at FROM email_otps
     WHERE purpose = $1 AND LOWER(email) = LOWER($2) AND used_at IS NULL
     ORDER BY id DESC LIMIT 1`,
    [params.purpose, email],
  );

  if (latest) {
    const remainingMs = new Date(latest.resend_available_at).getTime() - Date.now();
    if (remainingMs > 0) {
      return { cooldownSeconds: Math.ceil(remainingMs / 1000) };
    }
  }

  const ts = nowIso();
  await execute(
    `UPDATE email_otps SET used_at = $1
     WHERE purpose = $2 AND LOWER(email) = LOWER($3) AND used_at IS NULL`,
    [ts, params.purpose, email],
  );

  const code = generateOtpCode(6);
  const now = Date.now();
  const expiresAt = new Date(now + OTP_EXPIRY_MINUTES * 60_000).toISOString();
  const resendAt = new Date(now + RESEND_COOLDOWN_SECONDS * 1000).toISOString();

  await execute(
    `INSERT INTO email_otps (purpose, email, user_id, otp_hash, context_json, expires_at, resend_available_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      params.purpose,
      email,
      params.userId ?? null,
      hashOtp(params.purpose, email, code),
      params.context ? JSON.stringify(params.context) : null,
      expiresAt,
      resendAt,
      ts,
    ],
  );

  return { code, expiresAt };
}

export async function consumeOtp(
  params: {
    purpose: 'email_verify' | 'password_reset' | 'gift_card_withdrawal';
    email: string;
    code: string;
  },
  client?: DbClient,
): Promise<{ ok: true; context: Record<string, unknown> | null; otpId: number } | { ok: false; error: string }> {
  const email = params.email.trim().toLowerCase();
  const row = await queryOne<{
    id: number;
    otp_hash: string;
    context_json: string | null;
    attempts: number;
    max_attempts: number;
    expires_at: string;
    used_at: string | null;
  }>(
    `SELECT id, otp_hash, context_json, attempts, max_attempts, expires_at, used_at
     FROM email_otps
     WHERE purpose = $1 AND LOWER(email) = LOWER($2) AND used_at IS NULL
     ORDER BY id DESC LIMIT 1`,
    [params.purpose, email],
    client,
  );

  if (!row) {
    return { ok: false, error: 'No active verification code found. Please request a new OTP.' };
  }

  const ts = nowIso();
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await execute('UPDATE email_otps SET used_at = $1 WHERE id = $2', [ts, row.id], client);
    return { ok: false, error: 'Verification code expired. Please request a new OTP.' };
  }

  if (row.attempts >= row.max_attempts) {
    await execute('UPDATE email_otps SET used_at = $1 WHERE id = $2', [ts, row.id], client);
    return { ok: false, error: 'Maximum verification attempts exceeded. Please request a new OTP.' };
  }

  const valid = verifyOtpHash(params.purpose, email, params.code.trim(), row.otp_hash);
  if (!valid) {
    const nextAttempts = row.attempts + 1;
    await execute('UPDATE email_otps SET attempts = $1 WHERE id = $2', [nextAttempts, row.id], client);
    const remaining = Math.max(0, row.max_attempts - nextAttempts);
    return {
      ok: false,
      error:
        remaining > 0
          ? `Invalid verification code. ${remaining} attempt(s) remaining.`
          : 'Too many invalid attempts. Please request a new OTP.',
    };
  }

  const res = await execute('UPDATE email_otps SET used_at = $1 WHERE id = $2 AND used_at IS NULL', [ts, row.id], client);
  if (res.rowCount !== 1) {
    return { ok: false, error: 'Verification code has already been used.' };
  }

  return {
    ok: true,
    otpId: row.id,
    context: row.context_json ? JSON.parse(row.context_json) : null,
  };
}

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(80),
  email: z.string().trim().email('Enter a valid email address').max(120),
  phone: z.string().trim().max(24).optional().default(''),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must contain a letter')
    .regex(/[0-9]/, 'Password must contain a number'),
});

authRouter.post('/register', authLimiter, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const existing = await queryOne('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email]);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const passwordHash = hashPassword(parsed.data.password);
  const publicId = generateRefCode('USR');
  const inviteCode = generateInviteCode();
  const ts = nowIso();

  const user = await runInTransaction(async (client) => {
    const inserted = await queryOne<{
      id: number;
      public_id: string;
      email: string;
      full_name: string;
      phone: string;
      invite_code: string;
      email_verified: number;
      status: string;
      created_at: string;
    }>(
      `INSERT INTO users (public_id, email, full_name, phone, password_hash, invite_code, email_verified, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 'active', $7, $7)
       RETURNING id, public_id, email, full_name, phone, invite_code, email_verified, status, created_at`,
      [publicId, email, parsed.data.fullName, parsed.data.phone || '', passwordHash, inviteCode, ts],
      client,
    );
    await execute(
      'INSERT INTO wallets (user_id, updated_at) VALUES ($1, $2)',
      [inserted!.id, ts],
      client,
    );
    return inserted!;
  });

  await createSession(res, req, 'user', user.id);

  res.status(201).json({
    user,
    message: 'Account created successfully.',
  });
});

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

authRouter.post('/login', authLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const user = await queryOne<{
    id: number;
    public_id: string;
    email: string;
    full_name: string;
    phone: string;
    password_hash: string;
    invite_code: string;
    email_verified: number;
    status: 'active' | 'suspended';
    created_at: string;
  }>(
    `SELECT id, public_id, email, full_name, phone, password_hash, invite_code, email_verified, status, created_at
     FROM users WHERE LOWER(email) = LOWER($1)`,
    [email],
  );

  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  if (user.status !== 'active') {
    res.status(403).json({ error: 'Your account has been suspended. Please contact support.' });
    return;
  }

  await execute('UPDATE users SET last_login_at = $1 WHERE id = $2', [nowIso(), user.id]);
  await createSession(res, req, 'user', user.id);

  void sendLoginSecurityAlertEmail({
    to: user.email,
    ipAddress: getClientIp(req),
    timestamp: new Date().toISOString(),
  });

  res.json({
    user: {
      id: user.id,
      public_id: user.public_id,
      email: user.email,
      full_name: user.full_name,
      phone: user.phone,
      invite_code: user.invite_code,
      email_verified: user.email_verified,
      status: user.status,
      created_at: user.created_at,
    },
  });
});

authRouter.post('/logout', async (req, res) => {
  await clearSession(res, req, 'user');
  res.json({ ok: true });
});

authRouter.get('/me', requireUser, (req, res) => {
  res.json({ user: req.user, smtpConfigured: isSmtpConfigured() });
});

authRouter.post('/forgot-password', otpLimiter, async (req, res) => {
  const schema = z.object({ email: z.string().trim().email('Enter a valid email address') });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const user = await queryOne<{ id: number; email: string; status: string }>(
    'SELECT id, email, status FROM users WHERE LOWER(email) = LOWER($1)',
    [email],
  );

  const genericMsg = 'If an account exists for that email, a 6-digit password reset code has been sent.';
  if (!user || user.status !== 'active') {
    res.json({ message: genericMsg });
    return;
  }

  const otpRes = await createAndStoreOtp({ purpose: 'password_reset', email, userId: user.id });
  if ('cooldownSeconds' in otpRes) {
    res.status(429).json({
      error: `Please wait ${otpRes.cooldownSeconds}s before requesting another code.`,
      cooldownSeconds: otpRes.cooldownSeconds,
    });
    return;
  }

  const mail = await sendOtpEmail({
    to: email,
    purpose: 'password_reset',
    code: otpRes.code,
    expiresMinutes: OTP_EXPIRY_MINUTES,
    contextLabel: 'You requested a password reset for your MecorPay account.',
  });

  if (!mail.sent && mail.status === 'smtp_not_configured') {
    res.status(503).json({ error: mail.error, status: mail.status });
    return;
  }

  res.json({ message: genericMsg, cooldownSeconds: RESEND_COOLDOWN_SECONDS });
});

authRouter.post('/reset-password', authLimiter, async (req, res) => {
  const schema = z.object({
    email: z.string().trim().email(),
    code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit reset code'),
    newPassword: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128)
      .regex(/[A-Za-z]/, 'Password must contain a letter')
      .regex(/[0-9]/, 'Password must contain a number'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const user = await queryOne<{ id: number }>('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [email]);
  if (!user) {
    res.status(400).json({ error: 'Invalid or expired reset code.' });
    return;
  }

  const otpCheck = await consumeOtp({ purpose: 'password_reset', email, code: parsed.data.code });
  if (!otpCheck.ok) {
    res.status(400).json({ error: otpCheck.error });
    return;
  }

  await runInTransaction(async (client) => {
    await execute(
      'UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3',
      [hashPassword(parsed.data.newPassword), nowIso(), user.id],
      client,
    );
    await execute("DELETE FROM sessions WHERE actor_type = 'user' AND actor_id = $1", [user.id], client);
  });

  await clearSession(res, req, 'user');
  res.json({ message: 'Password reset successful. Please log in with your new password.' });
});

authRouter.patch('/profile', requireUser, async (req, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(80),
    phone: z.string().trim().max(24).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile data.' });
    return;
  }

  await execute(
    'UPDATE users SET full_name = $1, phone = $2, updated_at = $3 WHERE id = $4',
    [parsed.data.fullName, parsed.data.phone || '', nowIso(), req.user!.id],
  );

  const updated = await queryOne(
    `SELECT id, public_id, email, full_name, phone, invite_code, email_verified, status, created_at
     FROM users WHERE id = $1`,
    [req.user!.id],
  );
  res.json({ user: updated });
});

authRouter.post('/change-password', requireUser, authLimiter, async (req, res) => {
  const schema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters')
      .max(128)
      .regex(/[A-Za-z]/, 'Password must contain a letter')
      .regex(/[0-9]/, 'Password must contain a number'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password request.' });
    return;
  }

  const row = await queryOne<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [req.user!.id]);
  if (!row || !verifyPassword(parsed.data.currentPassword, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }

  await execute(
    'UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3',
    [hashPassword(parsed.data.newPassword), nowIso(), req.user!.id],
  );

  await execute(
    "DELETE FROM sessions WHERE actor_type = 'user' AND actor_id = $1 AND token_hash != $2",
    [req.user!.id, req.sessionTokenHash || ''],
  );

  res.json({ message: 'Password updated successfully.' });
});

export { revokeAllUserSessions };
