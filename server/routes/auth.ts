import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { db, generateRefCode, runInTransaction } from '../db.js';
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

function createAndStoreOtp(params: {
  purpose: 'email_verify' | 'password_reset' | 'gift_card_withdrawal';
  email: string;
  userId?: number | null;
  context?: Record<string, unknown>;
}): { code: string; expiresAt: string } | { cooldownSeconds: number } {
  const email = params.email.trim().toLowerCase();
  const latest = db.prepare(`
    SELECT resend_available_at FROM email_otps
    WHERE purpose = ? AND email = ? AND used_at IS NULL
    ORDER BY id DESC LIMIT 1
  `).get(params.purpose, email) as { resend_available_at: string } | undefined;

  if (latest) {
    const remainingMs = new Date(latest.resend_available_at).getTime() - Date.now();
    if (remainingMs > 0) {
      return { cooldownSeconds: Math.ceil(remainingMs / 1000) };
    }
  }

  // Invalidate previous active OTPs for same purpose + email
  db.prepare(`
    UPDATE email_otps SET used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE purpose = ? AND email = ? AND used_at IS NULL
  `).run(params.purpose, email);

  const code = generateOtpCode(6);
  const now = Date.now();
  const expiresAt = new Date(now + OTP_EXPIRY_MINUTES * 60_000).toISOString();
  const resendAt = new Date(now + RESEND_COOLDOWN_SECONDS * 1000).toISOString();

  db.prepare(`
    INSERT INTO email_otps (purpose, email, user_id, otp_hash, context_json, expires_at, resend_available_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.purpose,
    email,
    params.userId ?? null,
    hashOtp(params.purpose, email, code),
    params.context ? JSON.stringify(params.context) : null,
    expiresAt,
    resendAt,
  );

  return { code, expiresAt };
}

export function consumeOtp(params: {
  purpose: 'email_verify' | 'password_reset' | 'gift_card_withdrawal';
  email: string;
  code: string;
}): { ok: true; context: Record<string, unknown> | null; otpId: number } | { ok: false; error: string } {
  const email = params.email.trim().toLowerCase();
  const row = db.prepare(`
    SELECT id, otp_hash, context_json, attempts, max_attempts, expires_at, used_at
    FROM email_otps
    WHERE purpose = ? AND email = ? AND used_at IS NULL
    ORDER BY id DESC LIMIT 1
  `).get(params.purpose, email) as
    | {
        id: number;
        otp_hash: string;
        context_json: string | null;
        attempts: number;
        max_attempts: number;
        expires_at: string;
        used_at: string | null;
      }
    | undefined;

  if (!row) {
    return { ok: false, error: 'No active verification code found. Please request a new OTP.' };
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare("UPDATE email_otps SET used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").run(row.id);
    return { ok: false, error: 'Verification code expired. Please request a new OTP.' };
  }

  if (row.attempts >= row.max_attempts) {
    db.prepare("UPDATE email_otps SET used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").run(row.id);
    return { ok: false, error: 'Maximum verification attempts exceeded. Please request a new OTP.' };
  }

  const valid = verifyOtpHash(params.purpose, email, params.code.trim(), row.otp_hash);
  if (!valid) {
    const nextAttempts = row.attempts + 1;
    db.prepare('UPDATE email_otps SET attempts = ? WHERE id = ?').run(nextAttempts, row.id);
    const remaining = Math.max(0, row.max_attempts - nextAttempts);
    return {
      ok: false,
      error: remaining > 0 ? `Invalid verification code. ${remaining} attempt(s) remaining.` : 'Too many invalid attempts. Please request a new OTP.',
    };
  }

  const res = db.prepare(`
    UPDATE email_otps SET used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ? AND used_at IS NULL
  `).run(row.id);
  if (res.changes !== 1) {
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
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const passwordHash = hashPassword(parsed.data.password);
  const publicId = generateRefCode('USR');
  const inviteCode = generateInviteCode();

  let userId = 0;
  runInTransaction(() => {
    const result = db.prepare(`
      INSERT INTO users (public_id, email, full_name, phone, password_hash, invite_code, email_verified, status)
      VALUES (?, ?, ?, ?, ?, ?, 1, 'active')
    `).run(publicId, email, parsed.data.fullName, parsed.data.phone || '', passwordHash, inviteCode);
    userId = Number(result.lastInsertRowid);
    db.prepare('INSERT INTO wallets (user_id) VALUES (?)').run(userId);
  });

  createSession(res, req, 'user', userId);

  const user = db.prepare(`
    SELECT id, public_id, email, full_name, phone, invite_code, email_verified, status, created_at
    FROM users WHERE id = ?
  `).get(userId);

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
  const user = db.prepare(`
    SELECT id, public_id, email, full_name, phone, password_hash, invite_code, email_verified, status, created_at
    FROM users WHERE email = ?
  `).get(email) as
    | {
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
      }
    | undefined;

  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  if (user.status !== 'active') {
    res.status(403).json({ error: 'Your account has been suspended. Please contact support.' });
    return;
  }

  db.prepare("UPDATE users SET last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").run(user.id);
  createSession(res, req, 'user', user.id);

  // Fire login security alert asynchronously without blocking login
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

authRouter.post('/logout', (req, res) => {
  clearSession(res, req, 'user');
  res.json({ ok: true });
});

authRouter.get('/me', requireUser, (req, res) => {
  res.json({ user: req.user, smtpConfigured: isSmtpConfigured() });
});

authRouter.post('/send-verification-otp', requireUser, otpLimiter, async (req, res) => {
  if (req.user!.email_verified) {
    res.json({ message: 'Your email is already verified.', alreadyVerified: true });
    return;
  }

  const otpRes = createAndStoreOtp({ purpose: 'email_verify', email: req.user!.email, userId: req.user!.id });
  if ('cooldownSeconds' in otpRes) {
    res.status(429).json({
      error: `Please wait ${otpRes.cooldownSeconds}s before requesting another code.`,
      cooldownSeconds: otpRes.cooldownSeconds,
    });
    return;
  }

  const mail = await sendOtpEmail({
    to: req.user!.email,
    purpose: 'email_verify',
    code: otpRes.code,
    expiresMinutes: OTP_EXPIRY_MINUTES,
    contextLabel: 'Use this code to verify your MecorPay email address.',
  });

  if (!mail.sent) {
    res.status(mail.status === 'smtp_not_configured' ? 503 : 502).json({
      error: mail.error || 'Could not send verification email.',
      status: mail.status,
    });
    return;
  }

  res.json({ message: 'Verification code sent to your email.', expiresAt: otpRes.expiresAt, cooldownSeconds: RESEND_COOLDOWN_SECONDS });
});

authRouter.post('/verify-email', requireUser, authLimiter, (req, res) => {
  const schema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit verification code') });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid code.' });
    return;
  }

  const result = consumeOtp({ purpose: 'email_verify', email: req.user!.email, code: parsed.data.code });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }

  db.prepare(`
    UPDATE users
    SET email_verified = 1,
        email_verified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
  `).run(req.user!.id);

  res.json({ message: 'Email verified successfully.', emailVerified: true });
});

authRouter.post('/forgot-password', otpLimiter, async (req, res) => {
  const schema = z.object({ email: z.string().trim().email('Enter a valid email address') });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid email.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  const user = db.prepare('SELECT id, email, status FROM users WHERE email = ?').get(email) as
    | { id: number; email: string; status: string }
    | undefined;

  // Always respond generically to prevent account enumeration
  const genericMsg = 'If an account exists for that email, a 6-digit password reset code has been sent.';
  if (!user || user.status !== 'active') {
    res.json({ message: genericMsg });
    return;
  }

  const otpRes = createAndStoreOtp({ purpose: 'password_reset', email, userId: user.id });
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

authRouter.post('/reset-password', authLimiter, (req, res) => {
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
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  if (!user) {
    res.status(400).json({ error: 'Invalid or expired reset code.' });
    return;
  }

  const otpCheck = consumeOtp({ purpose: 'password_reset', email, code: parsed.data.code });
  if (!otpCheck.ok) {
    res.status(400).json({ error: otpCheck.error });
    return;
  }

  runInTransaction(() => {
    db.prepare(`
      UPDATE users SET password_hash = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ?
    `).run(hashPassword(parsed.data.newPassword), user.id);
    revokeAllUserSessions(user.id);
  });

  clearSession(res, req, 'user');
  res.json({ message: 'Password reset successful. Please log in with your new password.' });
});

authRouter.patch('/profile', requireUser, (req, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(80),
    phone: z.string().trim().max(24).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile data.' });
    return;
  }

  db.prepare(`
    UPDATE users SET full_name = ?, phone = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
  `).run(parsed.data.fullName, parsed.data.phone || '', req.user!.id);

  const updated = db.prepare(`
    SELECT id, public_id, email, full_name, phone, invite_code, email_verified, status, created_at
    FROM users WHERE id = ?
  `).get(req.user!.id);
  res.json({ user: updated });
});

authRouter.post('/change-password', requireUser, authLimiter, (req, res) => {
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

  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string };
  if (!verifyPassword(parsed.data.currentPassword, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }

  db.prepare(`
    UPDATE users SET password_hash = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
  `).run(hashPassword(parsed.data.newPassword), req.user!.id);

  // Keep current session, revoke others
  db.prepare("DELETE FROM sessions WHERE actor_type = 'user' AND actor_id = ? AND token_hash != ?").run(
    req.user!.id,
    req.sessionTokenHash || '',
  );

  res.json({ message: 'Password updated successfully.' });
});

export { createAndStoreOtp };
