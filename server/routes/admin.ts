import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import {
  createDatabaseBackup,
  db,
  generateRefCode,
  getSetting,
  logAdminActivity,
  runInTransaction,
  setSetting,
} from '../db.js';
import { clearSession, createSession, requireAdmin, revokeAllUserSessions } from '../auth.js';
import { env } from '../env.js';
import {
  formatInr,
  formatUsdt,
  inrPaiseToNumber,
  parseRateToScaled,
  parseUsdtToMicro,
  rateScaledToNumber,
  usdtMicroToInrPaise,
  usdtMicroToNumber,
} from '../decimal.js';
import {
  sendDepositApprovedEmail,
  sendDepositRejectedEmail,
  sendEmail,
  sendGiftCardDeliveryEmail,
  sendWithdrawalStatusEmail,
} from '../email.js';
import { decryptSecret, encryptSecret, getClientIp, maskCode, sha256Hex, verifyPassword } from '../security.js';
import { scanOverdueDeposits } from '../scheduler.js';
import { NETWORK_META, type SupportedNetwork } from './deposits.js';

export const adminRouter = Router();

const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many admin login attempts.' },
});

const allowedLogoMimes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
const uploadLogo = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(env.uploadDir, 'logos');
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      const ext =
        file.mimetype === 'image/png'
          ? '.png'
          : file.mimetype === 'image/webp'
            ? '.webp'
            : file.mimetype === 'image/svg+xml'
              ? '.svg'
              : '.jpg';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!allowedLogoMimes.has(file.mimetype)) {
      cb(new Error('Only PNG, JPEG, WebP, or SVG logos are allowed.'));
      return;
    }
    cb(null, true);
  },
});

// ======================== ADMIN AUTH ========================
adminRouter.post('/auth/login', adminLoginLimiter, (req, res) => {
  const schema = z.object({
    email: z.string().trim().min(3).max(120).regex(/^[^\s@]+@[^\s@]+$/, 'Enter a valid admin email/ID.'),
    password: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter valid admin email and password.' });
    return;
  }

  const admin = db.prepare(`
    SELECT id, email, full_name, password_hash, role, status, created_at
    FROM admin_users WHERE email = ?
  `).get(parsed.data.email.toLowerCase()) as
    | {
        id: number;
        email: string;
        full_name: string;
        password_hash: string;
        role: 'super_admin' | 'admin';
        status: 'active' | 'suspended';
        created_at: string;
      }
    | undefined;

  if (!admin || !verifyPassword(parsed.data.password, admin.password_hash)) {
    res.status(401).json({ error: 'Invalid admin credentials.' });
    return;
  }
  if (admin.status !== 'active') {
    res.status(403).json({ error: 'Admin account is suspended.' });
    return;
  }

  db.prepare("UPDATE admin_users SET last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").run(admin.id);
  createSession(res, req, 'admin', admin.id);
  logAdminActivity({
    adminId: admin.id,
    adminEmail: admin.email,
    action: 'admin_login',
    ipAddress: getClientIp(req),
  });

  res.json({
    admin: {
      id: admin.id,
      email: admin.email,
      full_name: admin.full_name,
      role: admin.role,
      status: admin.status,
      created_at: admin.created_at,
    },
  });
});

adminRouter.post('/auth/logout', (req, res) => {
  clearSession(res, req, 'admin');
  res.json({ ok: true });
});

adminRouter.get('/auth/me', requireAdmin, (req, res) => {
  res.json({ admin: req.admin });
});

// Protect all subsequent admin endpoints
adminRouter.use(requireAdmin);

// ======================== OVERVIEW ========================
adminRouter.get('/overview', (_req, res) => {
  scanOverdueDeposits();
  const rateScaled = parseRateToScaled(getSetting('usd_inr_rate', '140.00'));

  const totalUsers = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  const activeUsers = (db.prepare("SELECT COUNT(*) AS c FROM users WHERE status = 'active'").get() as { c: number }).c;

  const approvedDep = db.prepare(`
    SELECT COUNT(*) AS c, COALESCE(SUM(amount_micro), 0) AS m FROM deposits WHERE status = 'approved'
  `).get() as { c: number; m: number };

  const pendingDep = db.prepare(`
    SELECT COUNT(*) AS c, COALESCE(SUM(amount_micro), 0) AS m FROM deposits WHERE status IN ('pending_review', 'under_verification')
  `).get() as { c: number; m: number };

  const overdueDep = db.prepare(`
    SELECT COUNT(*) AS c, COALESCE(SUM(amount_micro), 0) AS m FROM deposits WHERE status = 'requires_attention'
  `).get() as { c: number; m: number };

  const rejectedDep = (db.prepare("SELECT COUNT(*) AS c FROM deposits WHERE status = 'rejected'").get() as { c: number }).c;

  const totalWd = db.prepare(`
    SELECT COUNT(*) AS c, COALESCE(SUM(amount_micro), 0) AS m FROM withdrawals WHERE status = 'completed'
  `).get() as { c: number; m: number };

  const pendingWd = db.prepare(`
    SELECT COUNT(*) AS c, COALESCE(SUM(amount_micro), 0) AS m FROM withdrawals WHERE status IN ('pending', 'processing', 'approved')
  `).get() as { c: number; m: number };

  const rejectedWd = (db.prepare("SELECT COUNT(*) AS c FROM withdrawals WHERE status = 'rejected'").get() as { c: number }).c;

  const completedGc = (db.prepare("SELECT COUNT(*) AS c FROM gift_card_orders WHERE status = 'completed'").get() as { c: number }).c;
  const pendingGc = (db.prepare("SELECT COUNT(*) AS c FROM gift_card_orders WHERE status IN ('pending', 'processing', 'approved')").get() as { c: number }).c;

  const unreadNotifs = db.prepare(`
    SELECT id, type, title, message, entity_type, entity_id, is_read, created_at
    FROM admin_notifications
    ORDER BY id DESC LIMIT 15
  `).all();

  const unreadCount = (db.prepare('SELECT COUNT(*) AS c FROM admin_notifications WHERE is_read = 0').get() as { c: number }).c;

  res.json({
    rateUsdInr: rateScaledToNumber(rateScaled),
    users: { total: totalUsers, active: activeUsers },
    deposits: {
      approvedCount: approvedDep.c,
      approvedUsdt: usdtMicroToNumber(approvedDep.m),
      approvedInr: inrPaiseToNumber(usdtMicroToInrPaise(BigInt(approvedDep.m), rateScaled)),
      pendingCount: pendingDep.c,
      pendingUsdt: usdtMicroToNumber(pendingDep.m),
      overdueCount: overdueDep.c,
      overdueUsdt: usdtMicroToNumber(overdueDep.m),
      rejectedCount: rejectedDep,
    },
    withdrawals: {
      completedCount: totalWd.c,
      completedUsdt: usdtMicroToNumber(totalWd.m),
      pendingCount: pendingWd.c,
      pendingUsdt: usdtMicroToNumber(pendingWd.m),
      rejectedCount: rejectedWd,
    },
    giftCards: {
      completedCount: completedGc,
      pendingCount: pendingGc,
    },
    rejectedTotal: rejectedDep + rejectedWd,
    notifications: unreadNotifs,
    unreadNotificationCount: unreadCount,
  });
});

adminRouter.post('/notifications/mark-read', (req, res) => {
  db.prepare('UPDATE admin_notifications SET is_read = 1 WHERE is_read = 0').run();
  res.json({ ok: true });
});

// ======================== USER MANAGEMENT ========================
adminRouter.get('/users', (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const clauses: string[] = [];
  const params: string[] = [];
  if (search) {
    clauses.push('(u.email LIKE ? OR u.full_name LIKE ? OR u.public_id LIKE ? OR u.phone LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`
    SELECT u.id, u.public_id, u.email, u.full_name, u.phone, u.invite_code, u.email_verified, u.status,
           u.last_login_at, u.created_at,
           COALESCE(w.available_micro, 0) AS available_micro,
           COALESCE(w.pending_withdrawal_micro, 0) AS pending_withdrawal_micro,
           COALESCE(w.total_deposited_micro, 0) AS total_deposited_micro,
           COALESCE(w.total_withdrawn_micro, 0) AS total_withdrawn_micro
    FROM users u
    LEFT JOIN wallets w ON w.user_id = u.id
    ${where}
    ORDER BY u.id DESC
    LIMIT 200
  `).all(...params) as Array<{
    id: number;
    public_id: string;
    email: string;
    full_name: string;
    phone: string;
    invite_code: string;
    email_verified: number;
    status: string;
    last_login_at: string | null;
    created_at: string;
    available_micro: number;
    pending_withdrawal_micro: number;
    total_deposited_micro: number;
    total_withdrawn_micro: number;
  }>;

  res.json({
    users: rows.map((u) => ({
      id: u.id,
      publicId: u.public_id,
      email: u.email,
      fullName: u.full_name,
      phone: u.phone,
      inviteCode: u.invite_code,
      emailVerified: Boolean(u.email_verified),
      status: u.status,
      lastLoginAt: u.last_login_at,
      createdAt: u.created_at,
      availableUsdt: usdtMicroToNumber(u.available_micro),
      pendingWithdrawalUsdt: usdtMicroToNumber(u.pending_withdrawal_micro),
      totalDepositedUsdt: usdtMicroToNumber(u.total_deposited_micro),
      totalWithdrawnUsdt: usdtMicroToNumber(u.total_withdrawn_micro),
    })),
  });
});

adminRouter.get('/users/:id', (req, res) => {
  const userId = Number(req.params.id);
  const user = db.prepare(`
    SELECT u.id, u.public_id, u.email, u.full_name, u.phone, u.invite_code, u.email_verified, u.status, u.last_login_at, u.created_at,
           COALESCE(w.available_micro, 0) AS available_micro,
           COALESCE(w.pending_withdrawal_micro, 0) AS pending_withdrawal_micro,
           COALESCE(w.total_deposited_micro, 0) AS total_deposited_micro,
           COALESCE(w.total_withdrawn_micro, 0) AS total_withdrawn_micro
    FROM users u LEFT JOIN wallets w ON w.user_id = u.id WHERE u.id = ?
  `).get(userId) as Record<string, unknown> | undefined;

  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const transactions = db.prepare(`
    SELECT reference_code, type, direction, amount_micro, inr_paise_snapshot, balance_before_micro, balance_after_micro, status, description, created_at
    FROM wallet_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 100
  `).all(userId);

  const deposits = db.prepare(`
    SELECT id, reference_code, network, amount_micro, txid, status, submitted_at, approved_at, rejection_reason
    FROM deposits WHERE user_id = ? ORDER BY id DESC LIMIT 50
  `).all(userId);

  const withdrawals = db.prepare(`
    SELECT id, reference_code, category, amount_micro, inr_paise_payable, status, payment_reference, rejection_reason, created_at
    FROM withdrawals WHERE user_id = ? ORDER BY id DESC LIMIT 50
  `).all(userId);

  res.json({
    user: {
      id: user.id,
      publicId: user.public_id,
      email: user.email,
      fullName: user.full_name,
      phone: user.phone,
      inviteCode: user.invite_code,
      emailVerified: Boolean(user.email_verified),
      status: user.status,
      lastLoginAt: user.last_login_at,
      createdAt: user.created_at,
      availableUsdt: usdtMicroToNumber(user.available_micro as number),
      pendingWithdrawalUsdt: usdtMicroToNumber(user.pending_withdrawal_micro as number),
      totalDepositedUsdt: usdtMicroToNumber(user.total_deposited_micro as number),
      totalWithdrawnUsdt: usdtMicroToNumber(user.total_withdrawn_micro as number),
    },
    transactions: (transactions as Array<Record<string, unknown>>).map((t) => ({
      referenceCode: t.reference_code,
      type: t.type,
      direction: t.direction,
      amountUsdt: usdtMicroToNumber(t.amount_micro as number),
      inrSnapshot: inrPaiseToNumber(t.inr_paise_snapshot as number),
      balanceBeforeUsdt: usdtMicroToNumber(t.balance_before_micro as number),
      balanceAfterUsdt: usdtMicroToNumber(t.balance_after_micro as number),
      status: t.status,
      description: t.description,
      createdAt: t.created_at,
    })),
    deposits: (deposits as Array<Record<string, unknown>>).map((d) => ({
      ...d,
      amountUsdt: usdtMicroToNumber(d.amount_micro as number),
    })),
    withdrawals: (withdrawals as Array<Record<string, unknown>>).map((w) => ({
      ...w,
      amountUsdt: usdtMicroToNumber(w.amount_micro as number),
      inrPayable: inrPaiseToNumber(w.inr_paise_payable as number),
    })),
  });
});

adminRouter.patch('/users/:id/status', (req, res) => {
  const userId = Number(req.params.id);
  const schema = z.object({ status: z.enum(['active', 'suspended']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }

  const update = db.prepare(`
    UPDATE users SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?
  `).run(parsed.data.status, userId);

  if (update.changes === 0) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  if (parsed.data.status === 'suspended') {
    revokeAllUserSessions(userId);
  }

  logAdminActivity({
    adminId: req.admin!.id,
    adminEmail: req.admin!.email,
    action: parsed.data.status === 'suspended' ? 'user_suspended' : 'user_activated',
    entityType: 'user',
    entityId: userId,
    ipAddress: getClientIp(req),
  });

  res.json({ ok: true, status: parsed.data.status });
});

// ======================== DEPOSIT MANAGEMENT ========================
adminRouter.get('/deposits', (req, res) => {
  scanOverdueDeposits();
  const filter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const clauses: string[] = [];
  const params: string[] = [];

  if (filter === 'pending') {
    clauses.push("d.status IN ('pending_review', 'under_verification')");
  } else if (filter === 'overdue') {
    clauses.push("d.status = 'requires_attention'");
  } else if (filter !== 'all' && ['pending_review', 'under_verification', 'approved', 'rejected', 'requires_attention'].includes(filter)) {
    clauses.push('d.status = ?');
    params.push(filter);
  }

  if (search) {
    clauses.push('(d.reference_code LIKE ? OR d.txid LIKE ? OR u.email LIKE ? OR u.public_id LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`
    SELECT d.id, d.reference_code, d.user_id, u.public_id AS user_public_id, u.email AS user_email, u.full_name AS user_name,
           d.network, d.wallet_address_used, d.amount_micro, d.inr_paise_estimate, d.rate_scaled_at_submit,
           d.txid, d.screenshot_path, d.status, d.submitted_at, d.review_deadline_at,
           d.reviewed_by_admin_id, a.email AS reviewed_by_email, d.approved_at, d.rejected_at, d.rejection_reason, d.admin_notes
    FROM deposits d
    JOIN users u ON u.id = d.user_id
    LEFT JOIN admin_users a ON a.id = d.reviewed_by_admin_id
    ${where}
    ORDER BY
      CASE d.status
        WHEN 'requires_attention' THEN 0
        WHEN 'pending_review' THEN 1
        WHEN 'under_verification' THEN 2
        ELSE 3
      END,
      d.id DESC
    LIMIT 200
  `).all(...params) as Array<{
    id: number;
    reference_code: string;
    user_id: number;
    user_public_id: string;
    user_email: string;
    user_name: string;
    network: SupportedNetwork;
    wallet_address_used: string;
    amount_micro: number;
    inr_paise_estimate: number;
    rate_scaled_at_submit: number;
    txid: string;
    screenshot_path: string | null;
    status: string;
    submitted_at: string;
    review_deadline_at: string;
    reviewed_by_admin_id: number | null;
    reviewed_by_email: string | null;
    approved_at: string | null;
    rejected_at: string | null;
    rejection_reason: string | null;
    admin_notes: string | null;
  }>;

  res.json({
    deposits: rows.map((d) => ({
      id: d.id,
      referenceCode: d.reference_code,
      userId: d.user_id,
      userPublicId: d.user_public_id,
      userEmail: d.user_email,
      userName: d.user_name,
      network: d.network,
      walletAddressUsed: d.wallet_address_used,
      amountUsdt: usdtMicroToNumber(d.amount_micro),
      amountUsdtFormatted: formatUsdt(d.amount_micro),
      inrEstimate: inrPaiseToNumber(d.inr_paise_estimate),
      rateAtSubmit: rateScaledToNumber(d.rate_scaled_at_submit),
      txid: d.txid,
      hasScreenshot: Boolean(d.screenshot_path),
      screenshotUrl: d.screenshot_path ? `/api/admin/deposits/${d.id}/proof` : null,
      status: d.status,
      submittedAt: d.submitted_at,
      reviewDeadlineAt: d.review_deadline_at,
      reviewedByAdminId: d.reviewed_by_admin_id,
      reviewedByEmail: d.reviewed_by_email,
      approvedAt: d.approved_at,
      rejectedAt: d.rejected_at,
      rejectionReason: d.rejection_reason,
      adminNotes: d.admin_notes,
      explorerUrl: NETWORK_META[d.network]?.explorerTxUrl(d.txid) || '',
    })),
  });
});

adminRouter.get('/deposits/:id/proof', (req, res) => {
  const row = db.prepare('SELECT screenshot_path FROM deposits WHERE id = ?').get(Number(req.params.id)) as
    | { screenshot_path: string | null }
    | undefined;
  if (!row || !row.screenshot_path) {
    res.status(404).json({ error: 'Proof image not found.' });
    return;
  }
  const fullPath = path.join(env.uploadDir, 'proofs', path.basename(row.screenshot_path));
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({ error: 'Proof file missing.' });
    return;
  }
  res.sendFile(fullPath);
});

adminRouter.post('/deposits/:id/under-verification', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare(`
    UPDATE deposits
    SET status = 'under_verification', reviewed_by_admin_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ? AND status IN ('pending_review', 'requires_attention')
  `).run(req.admin!.id, id);

  if (result.changes !== 1) {
    res.status(409).json({ error: 'Deposit cannot be moved to Under Verification from its current status.' });
    return;
  }

  logAdminActivity({
    adminId: req.admin!.id,
    adminEmail: req.admin!.email,
    action: 'deposit_under_verification',
    entityType: 'deposit',
    entityId: id,
    ipAddress: getClientIp(req),
  });

  res.json({ ok: true, status: 'under_verification' });
});

adminRouter.post('/deposits/:id/approve', async (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    adminNotes: z.string().trim().max(500).optional().default(''),
    explorerVerified: z.boolean().refine((v) => v === true, 'Confirm blockchain explorer verification first.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Verification confirmation required.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const activeRate = parseRateToScaled(getSetting('usd_inr_rate', '140.00'));

  let emailPayload: {
    to: string;
    referenceCode: string;
    amountUsdt: string;
    inrEquivalent: string;
    network: string;
  } | null = null;

  try {
    runInTransaction(() => {
      const dep = db.prepare(`
        SELECT d.id, d.reference_code, d.user_id, d.network, d.amount_micro, d.txid, d.status, u.email
        FROM deposits d
        JOIN users u ON u.id = d.user_id
        WHERE d.id = ?
      `).get(id) as
        | {
            id: number;
            reference_code: string;
            user_id: number;
            network: string;
            amount_micro: number;
            txid: string;
            status: string;
            email: string;
          }
        | undefined;

      if (!dep) throw new Error('NOT_FOUND');
      if (!['pending_review', 'under_verification', 'requires_attention'].includes(dep.status)) {
        throw new Error(`ALREADY_PROCESSED:${dep.status}`);
      }

      // Guard against duplicate credit atomically
      const upd = db.prepare(`
        UPDATE deposits
        SET status = 'approved',
            reviewed_by_admin_id = ?,
            approved_at = ?,
            admin_notes = ?,
            updated_at = ?
        WHERE id = ? AND status IN ('pending_review', 'under_verification', 'requires_attention')
      `).run(req.admin!.id, nowIso, parsed.data.adminNotes, nowIso, id);

      if (upd.changes !== 1) {
        throw new Error('ALREADY_PROCESSED:approved');
      }

      const amountBig = BigInt(dep.amount_micro);
      const inrPaise = usdtMicroToInrPaise(amountBig, activeRate);

      const wallet = db.prepare('SELECT available_micro FROM wallets WHERE user_id = ?').get(dep.user_id) as {
        available_micro: number;
      };
      const balBefore = BigInt(wallet.available_micro);
      const balAfter = balBefore + amountBig;

      db.prepare(`
        UPDATE wallets
        SET available_micro = available_micro + ?,
            total_deposited_micro = total_deposited_micro + ?,
            updated_at = ?
        WHERE user_id = ?
      `).run(amountBig.toString(), amountBig.toString(), nowIso, dep.user_id);

      // Unique idempotency key makes double-crediting structurally impossible
      db.prepare(`
        INSERT INTO wallet_transactions (
          reference_code, user_id, type, direction, amount_micro, inr_paise_snapshot, rate_scaled_snapshot,
          balance_before_micro, balance_after_micro, status, entity_type, entity_id, idempotency_key, description, metadata_json
        ) VALUES (?, ?, 'deposit_credit', 'credit', ?, ?, ?, ?, ?, 'completed', 'deposit', ?, ?, ?, ?)
      `).run(
        generateRefCode('TX'),
        dep.user_id,
        amountBig.toString(),
        inrPaise.toString(),
        activeRate.toString(),
        balBefore.toString(),
        balAfter.toString(),
        dep.id,
        `deposit_credit:${dep.id}`,
        `Verified USDT deposit (${dep.network}) ${dep.reference_code}`,
        JSON.stringify({ txid: dep.txid, network: dep.network, approvedByAdminId: req.admin!.id }),
      );

      logAdminActivity({
        adminId: req.admin!.id,
        adminEmail: req.admin!.email,
        action: 'deposit_approved',
        entityType: 'deposit',
        entityId: dep.id,
        details: { referenceCode: dep.reference_code, amountUsdt: formatUsdt(amountBig), txid: dep.txid },
        ipAddress: getClientIp(req),
      });

      emailPayload = {
        to: dep.email,
        referenceCode: dep.reference_code,
        amountUsdt: formatUsdt(amountBig),
        inrEquivalent: formatInr(inrPaise),
        network: dep.network,
      };
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Deposit not found.' });
        return;
      }
      if (err.message.startsWith('ALREADY_PROCESSED:')) {
        res.status(409).json({ error: 'This deposit has already been finalized and cannot be credited again.' });
        return;
      }
    }
    throw err;
  }

  if (emailPayload) {
    await sendDepositApprovedEmail(emailPayload);
  }

  res.json({ ok: true, status: 'approved', approvedAt: nowIso });
});

adminRouter.post('/deposits/:id/decline', async (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    reason: z.string().trim().min(5, 'Enter a clear rejection reason (minimum 5 characters).').max(400),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Rejection reason required.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const dep = db.prepare(`
    SELECT d.id, d.reference_code, d.network, d.amount_micro, d.status, u.email
    FROM deposits d JOIN users u ON u.id = d.user_id WHERE d.id = ?
  `).get(id) as
    | { id: number; reference_code: string; network: string; amount_micro: number; status: string; email: string }
    | undefined;

  if (!dep) {
    res.status(404).json({ error: 'Deposit not found.' });
    return;
  }

  const upd = db.prepare(`
    UPDATE deposits
    SET status = 'rejected',
        reviewed_by_admin_id = ?,
        rejected_at = ?,
        rejection_reason = ?,
        updated_at = ?
    WHERE id = ? AND status IN ('pending_review', 'under_verification', 'requires_attention')
  `).run(req.admin!.id, nowIso, parsed.data.reason, nowIso, id);

  if (upd.changes !== 1) {
    res.status(409).json({ error: 'This deposit has already been finalized.' });
    return;
  }

  logAdminActivity({
    adminId: req.admin!.id,
    adminEmail: req.admin!.email,
    action: 'deposit_declined',
    entityType: 'deposit',
    entityId: id,
    details: { referenceCode: dep.reference_code, reason: parsed.data.reason },
    ipAddress: getClientIp(req),
  });

  await sendDepositRejectedEmail({
    to: dep.email,
    referenceCode: dep.reference_code,
    amountUsdt: formatUsdt(dep.amount_micro),
    network: dep.network,
    reason: parsed.data.reason,
  });

  res.json({ ok: true, status: 'rejected', rejectedAt: nowIso });
});

// ======================== WITHDRAWAL MANAGEMENT ========================
adminRouter.get('/withdrawals', (req, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : 'all';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
  const clauses: string[] = [];
  const params: string[] = [];

  if (category === 'bank_upi' || category === 'gift_card') {
    clauses.push('w.category = ?');
    params.push(category);
  }
  if (status !== 'all' && ['pending', 'processing', 'approved', 'completed', 'rejected'].includes(status)) {
    clauses.push('w.status = ?');
    params.push(status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const rows = db.prepare(`
    SELECT w.id, w.reference_code, w.user_id, u.public_id AS user_public_id, u.email AS user_email, u.full_name AS user_name,
           w.category, w.amount_micro, w.fee_micro, w.net_amount_micro, w.rate_scaled_snapshot,
           w.inr_paise_gross, w.inr_paise_fee, w.inr_paise_payable,
           w.account_holder_name, w.bank_account_number, w.ifsc_code, w.upi_id,
           w.status, w.payment_reference, w.rejection_reason, w.admin_notes, w.processed_at, w.created_at,
           gc.id AS gc_order_id, gc.reference_code AS gc_ref, gc.gift_card_id, gc.denomination_inr,
           gc.recipient_email, gc.email_verified_via_otp, gc.status AS gc_status, gc.inventory_id,
           g.name AS gc_brand_name, inv.code_masked AS gc_code_masked
    FROM withdrawals w
    JOIN users u ON u.id = w.user_id
    LEFT JOIN gift_card_orders gc ON gc.withdrawal_id = w.id
    LEFT JOIN gift_cards g ON g.id = gc.gift_card_id
    LEFT JOIN gift_card_inventory inv ON inv.id = gc.inventory_id
    ${where}
    ORDER BY
      CASE w.status
        WHEN 'pending' THEN 0
        WHEN 'processing' THEN 1
        WHEN 'approved' THEN 2
        ELSE 3
      END,
      w.id DESC
    LIMIT 200
  `).all(...params) as Array<Record<string, unknown>>;

  res.json({
    withdrawals: rows.map((r) => ({
      id: r.id,
      referenceCode: r.reference_code,
      userId: r.user_id,
      userPublicId: r.user_public_id,
      userEmail: r.user_email,
      userName: r.user_name,
      category: r.category,
      amountUsdt: usdtMicroToNumber(r.amount_micro as number),
      feeUsdt: usdtMicroToNumber(r.fee_micro as number),
      netUsdt: usdtMicroToNumber(r.net_amount_micro as number),
      rate: rateScaledToNumber(r.rate_scaled_snapshot as number),
      inrGross: inrPaiseToNumber(r.inr_paise_gross as number),
      inrFee: inrPaiseToNumber(r.inr_paise_fee as number),
      inrPayable: inrPaiseToNumber(r.inr_paise_payable as number),
      accountHolderName: r.account_holder_name,
      bankAccountNumber: r.bank_account_number,
      ifscCode: r.ifsc_code,
      upiId: r.upi_id,
      status: r.status,
      paymentReference: r.payment_reference,
      rejectionReason: r.rejection_reason,
      adminNotes: r.admin_notes,
      processedAt: r.processed_at,
      createdAt: r.created_at,
      giftCardOrder: r.gc_order_id
        ? {
            id: r.gc_order_id,
            referenceCode: r.gc_ref,
            giftCardId: r.gift_card_id,
            brandName: r.gc_brand_name,
            denominationInr: r.denomination_inr,
            recipientEmail: r.recipient_email,
            emailVerifiedViaOtp: Boolean(r.email_verified_via_otp),
            status: r.gc_status,
            inventoryId: r.inventory_id,
            codeMasked: r.gc_code_masked,
          }
        : null,
    })),
  });
});

adminRouter.post('/withdrawals/:id/status', async (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    status: z.enum(['processing', 'approved', 'completed', 'rejected']),
    paymentReference: z.string().trim().max(120).optional().default(''),
    rejectionReason: z.string().trim().max(400).optional().default(''),
    adminNotes: z.string().trim().max(500).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid status update.' });
    return;
  }

  if (parsed.data.status === 'rejected' && parsed.data.rejectionReason.length < 5) {
    res.status(400).json({ error: 'Provide a clear rejection reason (minimum 5 characters).' });
    return;
  }

  const nowIso = new Date().toISOString();
  let emailInfo: {
    to: string;
    referenceCode: string;
    categoryLabel: string;
    amountUsdt: string;
    inrPayable: string;
    status: string;
    paymentReference?: string | null;
    reason?: string | null;
  } | null = null;

  try {
    runInTransaction(() => {
      const wd = db.prepare(`
        SELECT w.*, u.email AS user_email
        FROM withdrawals w JOIN users u ON u.id = w.user_id
        WHERE w.id = ?
      `).get(id) as
        | {
            id: number;
            reference_code: string;
            user_id: number;
            category: string;
            amount_micro: number;
            inr_paise_payable: number;
            rate_scaled_snapshot: number;
            status: string;
            user_email: string;
          }
        | undefined;

      if (!wd) throw new Error('NOT_FOUND');
      if (wd.status === 'completed' || wd.status === 'rejected') {
        throw new Error(`FINALIZED:${wd.status}`);
      }
      if (wd.category === 'gift_card' && parsed.data.status === 'completed') {
        throw new Error('GC_USE_FULFILL');
      }

      const amountBig = BigInt(wd.amount_micro);
      const wallet = db.prepare('SELECT available_micro, pending_withdrawal_micro FROM wallets WHERE user_id = ?').get(wd.user_id) as {
        available_micro: number;
        pending_withdrawal_micro: number;
      };
      const balAvail = BigInt(wallet.available_micro);

      if (parsed.data.status === 'completed') {
        const upd = db.prepare(`
          UPDATE withdrawals
          SET status = 'completed', payment_reference = ?, admin_notes = ?, reviewed_by_admin_id = ?, processed_at = ?, updated_at = ?
          WHERE id = ? AND status IN ('pending', 'processing', 'approved')
        `).run(parsed.data.paymentReference, parsed.data.adminNotes, req.admin!.id, nowIso, nowIso, id);
        if (upd.changes !== 1) throw new Error('FINALIZED:completed');

        db.prepare(`
          UPDATE wallets
          SET pending_withdrawal_micro = MAX(0, pending_withdrawal_micro - ?),
              total_withdrawn_micro = total_withdrawn_micro + ?,
              updated_at = ?
          WHERE user_id = ?
        `).run(amountBig.toString(), amountBig.toString(), nowIso, wd.user_id);

        db.prepare(`
          INSERT INTO wallet_transactions (
            reference_code, user_id, type, direction, amount_micro, inr_paise_snapshot, rate_scaled_snapshot,
            balance_before_micro, balance_after_micro, status, entity_type, entity_id, idempotency_key, description, metadata_json
          ) VALUES (?, ?, 'withdrawal_complete', 'neutral', ?, ?, ?, ?, ?, 'completed', 'withdrawal', ?, ?, ?, ?)
        `).run(
          generateRefCode('TX'),
          wd.user_id,
          amountBig.toString(),
          String(wd.inr_paise_payable),
          String(wd.rate_scaled_snapshot),
          balAvail.toString(),
          balAvail.toString(),
          wd.id,
          `withdrawal_complete:${wd.id}`,
          `Withdrawal completed ${wd.reference_code}`,
          JSON.stringify({ paymentReference: parsed.data.paymentReference || null }),
        );
      } else if (parsed.data.status === 'rejected') {
        const upd = db.prepare(`
          UPDATE withdrawals
          SET status = 'rejected', rejection_reason = ?, admin_notes = ?, reviewed_by_admin_id = ?, processed_at = ?, updated_at = ?
          WHERE id = ? AND status IN ('pending', 'processing', 'approved')
        `).run(parsed.data.rejectionReason, parsed.data.adminNotes, req.admin!.id, nowIso, nowIso, id);
        if (upd.changes !== 1) throw new Error('FINALIZED:rejected');

        db.prepare(`
          UPDATE gift_card_orders
          SET status = 'rejected', rejection_reason = ?, fulfilled_by_admin_id = ?, updated_at = ?
          WHERE withdrawal_id = ?
        `).run(parsed.data.rejectionReason, req.admin!.id, nowIso, wd.id);

        db.prepare(`
          UPDATE wallets
          SET available_micro = available_micro + ?,
              pending_withdrawal_micro = MAX(0, pending_withdrawal_micro - ?),
              updated_at = ?
          WHERE user_id = ?
        `).run(amountBig.toString(), amountBig.toString(), nowIso, wd.user_id);

        const txType = wd.category === 'gift_card' ? 'gift_card_refund' : 'withdrawal_refund';
        db.prepare(`
          INSERT INTO wallet_transactions (
            reference_code, user_id, type, direction, amount_micro, inr_paise_snapshot, rate_scaled_snapshot,
            balance_before_micro, balance_after_micro, status, entity_type, entity_id, idempotency_key, description, metadata_json
          ) VALUES (?, ?, ?, 'credit', ?, ?, ?, ?, ?, 'reversed', 'withdrawal', ?, ?, ?, ?)
        `).run(
          generateRefCode('TX'),
          wd.user_id,
          txType,
          amountBig.toString(),
          String(wd.inr_paise_payable),
          String(wd.rate_scaled_snapshot),
          balAvail.toString(),
          (balAvail + amountBig).toString(),
          wd.id,
          `withdrawal_refund:${wd.id}`,
          `Refund for rejected withdrawal ${wd.reference_code}`,
          JSON.stringify({ reason: parsed.data.rejectionReason }),
        );
      } else {
        db.prepare(`
          UPDATE withdrawals
          SET status = ?, payment_reference = COALESCE(NULLIF(?, ''), payment_reference), admin_notes = ?, reviewed_by_admin_id = ?, updated_at = ?
          WHERE id = ?
        `).run(parsed.data.status, parsed.data.paymentReference, parsed.data.adminNotes, req.admin!.id, nowIso, id);
        if (wd.category === 'gift_card') {
          db.prepare('UPDATE gift_card_orders SET status = ?, updated_at = ? WHERE withdrawal_id = ?').run(
            parsed.data.status,
            nowIso,
            wd.id,
          );
        }
      }

      logAdminActivity({
        adminId: req.admin!.id,
        adminEmail: req.admin!.email,
        action: `withdrawal_${parsed.data.status}`,
        entityType: 'withdrawal',
        entityId: wd.id,
        details: { referenceCode: wd.reference_code, paymentReference: parsed.data.paymentReference || undefined, reason: parsed.data.rejectionReason || undefined },
        ipAddress: getClientIp(req),
      });

      emailInfo = {
        to: wd.user_email,
        referenceCode: wd.reference_code,
        categoryLabel: wd.category === 'gift_card' ? 'Gift Card' : 'Bank Transfer / UPI',
        amountUsdt: formatUsdt(amountBig),
        inrPayable: formatInr(wd.inr_paise_payable),
        status: parsed.data.status,
        paymentReference: parsed.data.paymentReference || null,
        reason: parsed.data.rejectionReason || null,
      };
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Withdrawal not found.' });
        return;
      }
      if (err.message.startsWith('FINALIZED:')) {
        res.status(409).json({ error: 'Withdrawal is already finalized.' });
        return;
      }
      if (err.message === 'GC_USE_FULFILL') {
        res.status(400).json({ error: 'Use "Fulfill & Deliver Code" to assign a genuine gift card code and complete this order.' });
        return;
      }
    }
    throw err;
  }

  if (emailInfo) {
    await sendWithdrawalStatusEmail(emailInfo);
  }

  res.json({ ok: true, status: parsed.data.status });
});

// ======================== GIFT CARDS & INVENTORY ========================
adminRouter.get('/gift-cards', (_req, res) => {
  const cards = db.prepare(`
    SELECT id, slug, name, category, description, brand_color, brand_accent, logo_path,
           denominations_inr_json, allow_custom_amount, min_custom_inr, max_custom_inr, fee_bps, is_active, sort_order
    FROM gift_cards ORDER BY sort_order ASC, id ASC
  `).all() as Array<Record<string, unknown>>;

  const invStats = db.prepare(`
    SELECT gift_card_id, status, COUNT(*) AS cnt
    FROM gift_card_inventory GROUP BY gift_card_id, status
  `).all() as Array<{ gift_card_id: number; status: string; cnt: number }>;

  const statMap = new Map<number, { available: number; delivered: number; disabled: number }>();
  for (const s of invStats) {
    const entry = statMap.get(s.gift_card_id) || { available: 0, delivered: 0, disabled: 0 };
    if (s.status === 'available') entry.available = s.cnt;
    if (s.status === 'delivered') entry.delivered = s.cnt;
    if (s.status === 'disabled') entry.disabled = s.cnt;
    statMap.set(s.gift_card_id, entry);
  }

  res.json({
    giftCards: cards.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      category: c.category,
      description: c.description,
      brandColor: c.brand_color,
      brandAccent: c.brand_accent,
      logoUrl: c.logo_path ? `/api/public/logos/${c.logo_path}` : null,
      denominationsInr: JSON.parse((c.denominations_inr_json as string) || '[]'),
      allowCustomAmount: Boolean(c.allow_custom_amount),
      minCustomInr: c.min_custom_inr,
      maxCustomInr: c.max_custom_inr,
      feeBps: c.fee_bps,
      isActive: Boolean(c.is_active),
      sortOrder: c.sort_order,
      inventory: statMap.get(c.id as number) || { available: 0, delivered: 0, disabled: 0 },
    })),
  });
});

const giftCardSchema = z.object({
  name: z.string().trim().min(2).max(60),
  category: z.string().trim().min(2).max(40).default('Quick Commerce'),
  description: z.string().trim().max(180).optional().default(''),
  brandColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).default('#260744'),
  brandAccent: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).default('#5A8DEE'),
  denominationsInr: z.array(z.number().int().positive()).min(1),
  allowCustomAmount: z.boolean().default(false),
  minCustomInr: z.number().int().positive().default(100),
  maxCustomInr: z.number().int().positive().default(10000),
  feeBps: z.number().int().min(0).max(2000).default(0),
  isActive: z.boolean().default(true),
});

adminRouter.post('/gift-cards', (req, res) => {
  const parsed = giftCardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid gift card data.' });
    return;
  }
  const slugBase = parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const slug = `${slugBase}-${Date.now().toString(36).slice(-4)}`;
  const uniqueDenoms = [...new Set(parsed.data.denominationsInr)].sort((a, b) => a - b);

  const result = db.prepare(`
    INSERT INTO gift_cards (
      slug, name, category, description, brand_color, brand_accent,
      denominations_inr_json, allow_custom_amount, min_custom_inr, max_custom_inr, fee_bps, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    slug,
    parsed.data.name,
    parsed.data.category,
    parsed.data.description,
    parsed.data.brandColor,
    parsed.data.brandAccent,
    JSON.stringify(uniqueDenoms),
    parsed.data.allowCustomAmount ? 1 : 0,
    parsed.data.minCustomInr,
    parsed.data.maxCustomInr,
    parsed.data.feeBps,
    parsed.data.isActive ? 1 : 0,
  );

  logAdminActivity({
    adminId: req.admin!.id,
    adminEmail: req.admin!.email,
    action: 'gift_card_created',
    entityType: 'gift_card',
    entityId: Number(result.lastInsertRowid),
    details: { name: parsed.data.name },
    ipAddress: getClientIp(req),
  });

  res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Gift card category added.' });
});

adminRouter.patch('/gift-cards/:id', (req, res) => {
  const id = Number(req.params.id);
  const parsed = giftCardSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update data.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM gift_cards WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Gift card not found.' });
    return;
  }

  const d = parsed.data;
  if (d.name !== undefined) db.prepare('UPDATE gift_cards SET name = ? WHERE id = ?').run(d.name, id);
  if (d.category !== undefined) db.prepare('UPDATE gift_cards SET category = ? WHERE id = ?').run(d.category, id);
  if (d.description !== undefined) db.prepare('UPDATE gift_cards SET description = ? WHERE id = ?').run(d.description, id);
  if (d.brandColor !== undefined) db.prepare('UPDATE gift_cards SET brand_color = ? WHERE id = ?').run(d.brandColor, id);
  if (d.brandAccent !== undefined) db.prepare('UPDATE gift_cards SET brand_accent = ? WHERE id = ?').run(d.brandAccent, id);
  if (d.denominationsInr !== undefined) {
    db.prepare('UPDATE gift_cards SET denominations_inr_json = ? WHERE id = ?').run(
      JSON.stringify([...new Set(d.denominationsInr)].sort((a, b) => a - b)),
      id,
    );
  }
  if (d.allowCustomAmount !== undefined) db.prepare('UPDATE gift_cards SET allow_custom_amount = ? WHERE id = ?').run(d.allowCustomAmount ? 1 : 0, id);
  if (d.minCustomInr !== undefined) db.prepare('UPDATE gift_cards SET min_custom_inr = ? WHERE id = ?').run(d.minCustomInr, id);
  if (d.maxCustomInr !== undefined) db.prepare('UPDATE gift_cards SET max_custom_inr = ? WHERE id = ?').run(d.maxCustomInr, id);
  if (d.feeBps !== undefined) db.prepare('UPDATE gift_cards SET fee_bps = ? WHERE id = ?').run(d.feeBps, id);
  if (d.isActive !== undefined) db.prepare('UPDATE gift_cards SET is_active = ? WHERE id = ?').run(d.isActive ? 1 : 0, id);

  db.prepare("UPDATE gift_cards SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").run(id);
  logAdminActivity({
    adminId: req.admin!.id,
    adminEmail: req.admin!.email,
    action: 'gift_card_updated',
    entityType: 'gift_card',
    entityId: id,
    ipAddress: getClientIp(req),
  });
  res.json({ ok: true });
});

adminRouter.post('/gift-cards/:id/logo', (req, res, next) => {
  uploadLogo.single('logo')(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err.message });
      return;
    }
    next();
  });
}, (req, res) => {
  const id = Number(req.params.id);
  if (!req.file) {
    res.status(400).json({ error: 'Upload a logo image file.' });
    return;
  }
  const filename = path.basename(req.file.path);
  const resUpd = db.prepare('UPDATE gift_cards SET logo_path = ? WHERE id = ?').run(filename, id);
  if (resUpd.changes === 0) {
    fs.unlinkSync(req.file.path);
    res.status(404).json({ error: 'Gift card not found.' });
    return;
  }
  res.json({ logoUrl: `/api/public/logos/${filename}` });
});

// Add genuine gift card inventory (encrypted at rest!)
adminRouter.post('/gift-cards/:id/inventory', (req, res) => {
  const giftCardId = Number(req.params.id);
  const schema = z.object({
    denominationInr: z.number().int().positive(),
    code: z.string().trim().min(6, 'Enter a genuine gift card code').max(128),
    pin: z.string().trim().max(32).optional().default(''),
    expiresOn: z.string().trim().max(32).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid inventory item.' });
    return;
  }

  const card = db.prepare('SELECT id, name FROM gift_cards WHERE id = ?').get(giftCardId) as { id: number; name: string } | undefined;
  if (!card) {
    res.status(404).json({ error: 'Gift card not found.' });
    return;
  }

  const codeHash = sha256Hex(`${giftCardId}:${parsed.data.code.toUpperCase()}`);
  const dup = db.prepare('SELECT id FROM gift_card_inventory WHERE code_hash = ?').get(codeHash);
  if (dup) {
    res.status(409).json({ error: 'This gift card code is already in inventory.' });
    return;
  }

  const inserted = db.prepare(`
    INSERT INTO gift_card_inventory (
      gift_card_id, denomination_inr, code_encrypted, pin_encrypted, code_hash, code_masked,
      expires_on, status, added_by_admin_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'available', ?)
  `).run(
    giftCardId,
    parsed.data.denominationInr,
    encryptSecret(parsed.data.code),
    parsed.data.pin ? encryptSecret(parsed.data.pin) : null,
    codeHash,
    maskCode(parsed.data.code),
    parsed.data.expiresOn || null,
    req.admin!.id,
  );

  logAdminActivity({
    adminId: req.admin!.id,
    adminEmail: req.admin!.email,
    action: 'gift_card_inventory_added',
    entityType: 'gift_card_inventory',
    entityId: Number(inserted.lastInsertRowid),
    details: { brand: card.name, denominationInr: parsed.data.denominationInr, codeMasked: maskCode(parsed.data.code) },
    ipAddress: getClientIp(req),
  });

  res.status(201).json({
    id: Number(inserted.lastInsertRowid),
    codeMasked: maskCode(parsed.data.code),
    message: 'Genuine gift card code encrypted and added to inventory.',
  });
});

adminRouter.get('/gift-cards/inventory', (req, res) => {
  const giftCardId = req.query.giftCardId ? Number(req.query.giftCardId) : null;
  const rows = giftCardId
    ? db.prepare(`
        SELECT i.id, i.gift_card_id, g.name AS brand_name, i.denomination_inr, i.code_masked, i.expires_on,
               i.status, i.assigned_order_id, i.delivered_at, i.created_at
        FROM gift_card_inventory i
        JOIN gift_cards g ON g.id = i.gift_card_id
        WHERE i.gift_card_id = ?
        ORDER BY i.id DESC LIMIT 200
      `).all(giftCardId)
    : db.prepare(`
        SELECT i.id, i.gift_card_id, g.name AS brand_name, i.denomination_inr, i.code_masked, i.expires_on,
               i.status, i.assigned_order_id, i.delivered_at, i.created_at
        FROM gift_card_inventory i
        JOIN gift_cards g ON g.id = i.gift_card_id
        ORDER BY i.id DESC LIMIT 200
      `).all();

  res.json({ inventory: rows });
});

adminRouter.patch('/gift-cards/inventory/:id/disable', (req, res) => {
  const id = Number(req.params.id);
  const resUpd = db.prepare("UPDATE gift_card_inventory SET status = 'disabled' WHERE id = ? AND status = 'available'").run(id);
  if (resUpd.changes !== 1) {
    res.status(409).json({ error: 'Only available inventory items can be disabled.' });
    return;
  }
  res.json({ ok: true });
});

// Fulfill gift card order with a genuine encrypted code from inventory OR freshly entered real code
adminRouter.post('/gift-card-orders/:orderId/fulfill', async (req, res) => {
  const orderId = Number(req.params.orderId);
  const schema = z.object({
    inventoryId: z.number().int().positive().optional(),
    directCode: z.string().trim().min(6).max(128).optional(),
    directPin: z.string().trim().max(32).optional().default(''),
    expiresOn: z.string().trim().max(32).optional().default(''),
    adminNotes: z.string().trim().max(500).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid fulfillment request.' });
    return;
  }

  const nowIso = new Date().toISOString();
  let deliveryPayload: {
    to: string;
    referenceCode: string;
    brandName: string;
    denominationInr: number;
    code: string;
    pin?: string | null;
    expiresOn?: string | null;
  } | null = null;

  try {
    runInTransaction(() => {
      const order = db.prepare(`
        SELECT gc.*, g.name AS brand_name, w.amount_micro, w.inr_paise_payable, w.rate_scaled_snapshot, w.status AS wd_status
        FROM gift_card_orders gc
        JOIN gift_cards g ON g.id = gc.gift_card_id
        JOIN withdrawals w ON w.id = gc.withdrawal_id
        WHERE gc.id = ?
      `).get(orderId) as
        | {
            id: number;
            reference_code: string;
            withdrawal_id: number;
            user_id: number;
            gift_card_id: number;
            brand_name: string;
            denomination_inr: number;
            recipient_email: string;
            status: string;
            amount_micro: number;
            inr_paise_payable: number;
            rate_scaled_snapshot: number;
          }
        | undefined;

      if (!order) throw new Error('ORDER_NOT_FOUND');
      if (['completed', 'rejected'].includes(order.status)) {
        throw new Error('ORDER_FINALIZED');
      }

      let chosenInventoryId: number;
      let plainCode: string;
      let plainPin: string | null = null;
      let expiresOn: string | null = null;

      if (parsed.data.directCode) {
        const codeHash = sha256Hex(`${order.gift_card_id}:${parsed.data.directCode.toUpperCase()}`);
        const dup = db.prepare('SELECT id FROM gift_card_inventory WHERE code_hash = ?').get(codeHash);
        if (dup) throw new Error('DUPLICATE_CODE');

        const ins = db.prepare(`
          INSERT INTO gift_card_inventory (
            gift_card_id, denomination_inr, code_encrypted, pin_encrypted, code_hash, code_masked,
            expires_on, status, assigned_order_id, added_by_admin_id, delivered_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'delivered', ?, ?, ?)
        `).run(
          order.gift_card_id,
          order.denomination_inr,
          encryptSecret(parsed.data.directCode),
          parsed.data.directPin ? encryptSecret(parsed.data.directPin) : null,
          codeHash,
          maskCode(parsed.data.directCode),
          parsed.data.expiresOn || null,
          order.id,
          req.admin!.id,
          nowIso,
        );
        chosenInventoryId = Number(ins.lastInsertRowid);
        plainCode = parsed.data.directCode;
        plainPin = parsed.data.directPin || null;
        expiresOn = parsed.data.expiresOn || null;
      } else {
        const inv = parsed.data.inventoryId
          ? (db.prepare(`
              SELECT * FROM gift_card_inventory
              WHERE id = ? AND gift_card_id = ? AND denomination_inr = ? AND status = 'available'
            `).get(parsed.data.inventoryId, order.gift_card_id, order.denomination_inr) as Record<string, unknown> | undefined)
          : (db.prepare(`
              SELECT * FROM gift_card_inventory
              WHERE gift_card_id = ? AND denomination_inr = ? AND status = 'available'
              ORDER BY id ASC LIMIT 1
            `).get(order.gift_card_id, order.denomination_inr) as Record<string, unknown> | undefined);

        if (!inv) {
          throw new Error('OUT_OF_STOCK');
        }

        const claim = db.prepare(`
          UPDATE gift_card_inventory
          SET status = 'delivered', assigned_order_id = ?, delivered_at = ?
          WHERE id = ? AND status = 'available'
        `).run(order.id, nowIso, inv.id as number);
        if (claim.changes !== 1) throw new Error('OUT_OF_STOCK');

        chosenInventoryId = inv.id as number;
        plainCode = decryptSecret(inv.code_encrypted as string);
        plainPin = inv.pin_encrypted ? decryptSecret(inv.pin_encrypted as string) : null;
        expiresOn = (inv.expires_on as string | null) || null;
      }

      db.prepare(`
        UPDATE gift_card_orders
        SET status = 'completed', inventory_id = ?, admin_notes = ?, fulfilled_by_admin_id = ?, fulfilled_at = ?, updated_at = ?
        WHERE id = ?
      `).run(chosenInventoryId, parsed.data.adminNotes, req.admin!.id, nowIso, nowIso, order.id);

      db.prepare(`
        UPDATE withdrawals
        SET status = 'completed', payment_reference = ?, admin_notes = ?, reviewed_by_admin_id = ?, processed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(`INV-${chosenInventoryId}`, parsed.data.adminNotes, req.admin!.id, nowIso, nowIso, order.withdrawal_id);

      const amountBig = BigInt(order.amount_micro);
      const wallet = db.prepare('SELECT available_micro FROM wallets WHERE user_id = ?').get(order.user_id) as {
        available_micro: number;
      };
      db.prepare(`
        UPDATE wallets
        SET pending_withdrawal_micro = MAX(0, pending_withdrawal_micro - ?),
            total_withdrawn_micro = total_withdrawn_micro + ?,
            updated_at = ?
        WHERE user_id = ?
      `).run(amountBig.toString(), amountBig.toString(), nowIso, order.user_id);

      db.prepare(`
        INSERT INTO wallet_transactions (
          reference_code, user_id, type, direction, amount_micro, inr_paise_snapshot, rate_scaled_snapshot,
          balance_before_micro, balance_after_micro, status, entity_type, entity_id, idempotency_key, description, metadata_json
        ) VALUES (?, ?, 'gift_card_complete', 'neutral', ?, ?, ?, ?, ?, 'completed', 'gift_card_order', ?, ?, ?, ?)
      `).run(
        generateRefCode('TX'),
        order.user_id,
        amountBig.toString(),
        String(order.inr_paise_payable),
        String(order.rate_scaled_snapshot),
        String(wallet.available_micro),
        String(wallet.available_micro),
        order.id,
        `gift_card_complete:${order.id}`,
        `Delivered ${order.brand_name} ₹${order.denomination_inr} gift card (${order.reference_code})`,
        JSON.stringify({ inventoryId: chosenInventoryId, recipientEmail: order.recipient_email }),
      );

      logAdminActivity({
        adminId: req.admin!.id,
        adminEmail: req.admin!.email,
        action: 'gift_card_fulfilled',
        entityType: 'gift_card_order',
        entityId: order.id,
        details: { brand: order.brand_name, denominationInr: order.denomination_inr, inventoryId: chosenInventoryId, recipientEmail: order.recipient_email },
        ipAddress: getClientIp(req),
      });

      deliveryPayload = {
        to: order.recipient_email,
        referenceCode: order.reference_code,
        brandName: order.brand_name,
        denominationInr: order.denomination_inr,
        code: plainCode,
        pin: plainPin,
        expiresOn,
      };
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'ORDER_NOT_FOUND') {
        res.status(404).json({ error: 'Gift card order not found.' });
        return;
      }
      if (err.message === 'ORDER_FINALIZED') {
        res.status(409).json({ error: 'This gift card order is already finalized.' });
        return;
      }
      if (err.message === 'OUT_OF_STOCK') {
        res.status(409).json({
          error: 'No available genuine voucher code in inventory for this brand & denomination. Add stock or supply a genuine code directly.',
        });
        return;
      }
      if (err.message === 'DUPLICATE_CODE') {
        res.status(409).json({ error: 'That gift card code was already used/added in inventory.' });
        return;
      }
    }
    throw err;
  }

  let emailStatus = 'sent';
  let emailError: string | undefined;
  if (deliveryPayload) {
    const mail = await sendGiftCardDeliveryEmail(deliveryPayload);
    emailStatus = mail.status;
    emailError = mail.error;
  }

  res.json({
    ok: true,
    status: 'completed',
    emailStatus,
    emailNotice:
      emailStatus === 'sent'
        ? 'Genuine gift card delivered to the verified recipient email.'
        : `Order marked completed with assigned inventory code, but email status is "${emailStatus}"${emailError ? `: ${emailError}` : ''}. Configure SMTP to automate delivery.`,
  });
});

// ======================== PLATFORM SETTINGS ========================
adminRouter.get('/inr-deposits', (req, res) => {
  scanOverdueDeposits();
  const filter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

  const clauses: string[] = [];
  const params: string[] = [];
  if (filter === 'pending') {
    clauses.push("d.status IN ('pending_review', 'under_verification')");
  } else if (filter === 'overdue') {
    clauses.push("d.status = 'requires_attention'");
  } else if (filter !== 'all' && ['pending_review', 'under_verification', 'approved', 'rejected', 'requires_attention'].includes(filter)) {
    clauses.push('d.status = ?');
    params.push(filter);
  }
  if (search) {
    clauses.push('(d.reference_code LIKE ? OR d.utr_number LIKE ? OR u.email LIKE ? OR u.public_id LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`
    SELECT d.id, d.reference_code, d.user_id, u.public_id AS user_public_id, u.email AS user_email, u.full_name AS user_name,
           d.method, d.amount_inr_paise, d.amount_micro, d.rate_scaled_at_submit, d.utr_number,
           d.payment_destination_used, d.screenshot_path, d.status, d.submitted_at, d.review_deadline_at,
           d.reviewed_by_admin_id, a.email AS reviewed_by_email, d.approved_at, d.rejected_at, d.rejection_reason, d.admin_notes
    FROM inr_deposits d
    JOIN users u ON u.id = d.user_id
    LEFT JOIN admin_users a ON a.id = d.reviewed_by_admin_id
    ${where}
    ORDER BY
      CASE d.status
        WHEN 'requires_attention' THEN 0
        WHEN 'pending_review' THEN 1
        WHEN 'under_verification' THEN 2
        ELSE 3
      END,
      d.id DESC
    LIMIT 200
  `).all(...params) as Array<Record<string, unknown>>;

  res.json({
    deposits: rows.map((d) => ({
      id: d.id,
      referenceCode: d.reference_code,
      userId: d.user_id,
      userPublicId: d.user_public_id,
      userEmail: d.user_email,
      userName: d.user_name,
      method: d.method,
      amountInr: inrPaiseToNumber(d.amount_inr_paise as number),
      amountInrFormatted: formatInr(d.amount_inr_paise as number),
      amountUsdt: usdtMicroToNumber(d.amount_micro as number),
      amountUsdtFormatted: formatUsdt(d.amount_micro as number),
      rateAtSubmit: rateScaledToNumber(d.rate_scaled_at_submit as number),
      utrNumber: d.utr_number,
      paymentDestinationUsed: d.payment_destination_used,
      hasScreenshot: Boolean(d.screenshot_path),
      screenshotUrl: d.screenshot_path ? `/api/admin/inr-deposits/${d.id}/proof` : null,
      status: d.status,
      submittedAt: d.submitted_at,
      reviewDeadlineAt: d.review_deadline_at,
      reviewedByEmail: d.reviewed_by_email,
      approvedAt: d.approved_at,
      rejectedAt: d.rejected_at,
      rejectionReason: d.rejection_reason,
      adminNotes: d.admin_notes,
    })),
  });
});

adminRouter.get('/inr-deposits/:id/proof', (req, res) => {
  const row = db.prepare('SELECT screenshot_path FROM inr_deposits WHERE id = ?').get(Number(req.params.id)) as
    | { screenshot_path: string | null }
    | undefined;
  if (!row || !row.screenshot_path) {
    res.status(404).json({ error: 'Proof image not found.' });
    return;
  }
  const fullPath = path.join(env.uploadDir, 'proofs', path.basename(row.screenshot_path));
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({ error: 'Proof file missing.' });
    return;
  }
  res.sendFile(fullPath);
});

adminRouter.post('/inr-deposits/:id/approve', async (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    adminNotes: z.string().trim().max(500).optional().default(''),
    bankVerified: z.boolean().refine((v) => v === true, 'Confirm bank/UPI receipt first.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Verification confirmation required.' });
    return;
  }

  const nowIso = new Date().toISOString();
  let emailPayload: {
    to: string;
    referenceCode: string;
    amountUsdt: string;
    inrEquivalent: string;
    network: string;
  } | null = null;

  try {
    runInTransaction(() => {
      const dep = db.prepare(`
        SELECT d.id, d.reference_code, d.user_id, d.method, d.amount_inr_paise, d.amount_micro, d.rate_scaled_at_submit, d.utr_number, d.status, u.email
        FROM inr_deposits d
        JOIN users u ON u.id = d.user_id
        WHERE d.id = ?
      `).get(id) as
        | {
            id: number;
            reference_code: string;
            user_id: number;
            method: string;
            amount_inr_paise: number;
            amount_micro: number;
            rate_scaled_at_submit: number;
            utr_number: string;
            status: string;
            email: string;
          }
        | undefined;

      if (!dep) throw new Error('NOT_FOUND');
      if (!['pending_review', 'under_verification', 'requires_attention'].includes(dep.status)) {
        throw new Error('ALREADY_PROCESSED');
      }

      const upd = db.prepare(`
        UPDATE inr_deposits
        SET status = 'approved',
            reviewed_by_admin_id = ?,
            approved_at = ?,
            admin_notes = ?,
            updated_at = ?
        WHERE id = ? AND status IN ('pending_review', 'under_verification', 'requires_attention')
      `).run(req.admin!.id, nowIso, parsed.data.adminNotes, nowIso, id);

      if (upd.changes !== 1) throw new Error('ALREADY_PROCESSED');

      const amountBig = BigInt(dep.amount_micro);
      const wallet = db.prepare('SELECT available_micro FROM wallets WHERE user_id = ?').get(dep.user_id) as {
        available_micro: number;
      };
      const balBefore = BigInt(wallet.available_micro);
      const balAfter = balBefore + amountBig;

      db.prepare(`
        UPDATE wallets
        SET available_micro = available_micro + ?,
            total_deposited_micro = total_deposited_micro + ?,
            updated_at = ?
        WHERE user_id = ?
      `).run(amountBig.toString(), amountBig.toString(), nowIso, dep.user_id);

      db.prepare(`
        INSERT INTO wallet_transactions (
          reference_code, user_id, type, direction, amount_micro, inr_paise_snapshot, rate_scaled_snapshot,
          balance_before_micro, balance_after_micro, status, entity_type, entity_id, idempotency_key, description, metadata_json
        ) VALUES (?, ?, 'deposit_credit', 'credit', ?, ?, ?, ?, ?, 'completed', 'inr_deposit', ?, ?, ?, ?)
      `).run(
        generateRefCode('TX'),
        dep.user_id,
        amountBig.toString(),
        String(dep.amount_inr_paise),
        String(dep.rate_scaled_at_submit),
        balBefore.toString(),
        balAfter.toString(),
        dep.id,
        `inr_deposit_credit:${dep.id}`,
        `Verified INR deposit (${dep.method}) ₹${formatInr(dep.amount_inr_paise)} — ${dep.reference_code}`,
        JSON.stringify({ utrNumber: dep.utr_number, method: dep.method, approvedByAdminId: req.admin!.id }),
      );

      logAdminActivity({
        adminId: req.admin!.id,
        adminEmail: req.admin!.email,
        action: 'inr_deposit_approved',
        entityType: 'inr_deposit',
        entityId: dep.id,
        details: { referenceCode: dep.reference_code, amountInr: formatInr(dep.amount_inr_paise), amountUsdt: formatUsdt(amountBig), utrNumber: dep.utr_number },
        ipAddress: getClientIp(req),
      });

      emailPayload = {
        to: dep.email,
        referenceCode: dep.reference_code,
        amountUsdt: formatUsdt(amountBig),
        inrEquivalent: formatInr(dep.amount_inr_paise),
        network: `INR ${dep.method}`,
      };
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'INR deposit not found.' });
        return;
      }
      if (err.message === 'ALREADY_PROCESSED') {
        res.status(409).json({ error: 'This INR deposit has already been finalized.' });
        return;
      }
    }
    throw err;
  }

  if (emailPayload) {
    await sendDepositApprovedEmail(emailPayload);
  }
  res.json({ ok: true, status: 'approved', approvedAt: nowIso });
});

adminRouter.post('/inr-deposits/:id/decline', async (req, res) => {
  const id = Number(req.params.id);
  const schema = z.object({
    reason: z.string().trim().min(5, 'Enter a clear rejection reason (minimum 5 characters).').max(400),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Rejection reason required.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const dep = db.prepare(`
    SELECT d.id, d.reference_code, d.method, d.amount_micro, d.status, u.email
    FROM inr_deposits d JOIN users u ON u.id = d.user_id WHERE d.id = ?
  `).get(id) as
    | { id: number; reference_code: string; method: string; amount_micro: number; status: string; email: string }
    | undefined;

  if (!dep) {
    res.status(404).json({ error: 'INR deposit not found.' });
    return;
  }

  const upd = db.prepare(`
    UPDATE inr_deposits
    SET status = 'rejected',
        reviewed_by_admin_id = ?,
        rejected_at = ?,
        rejection_reason = ?,
        updated_at = ?
    WHERE id = ? AND status IN ('pending_review', 'under_verification', 'requires_attention')
  `).run(req.admin!.id, nowIso, parsed.data.reason, nowIso, id);

  if (upd.changes !== 1) {
    res.status(409).json({ error: 'This INR deposit has already been finalized.' });
    return;
  }

  logAdminActivity({
    adminId: req.admin!.id,
    adminEmail: req.admin!.email,
    action: 'inr_deposit_declined',
    entityType: 'inr_deposit',
    entityId: id,
    details: { referenceCode: dep.reference_code, reason: parsed.data.reason },
    ipAddress: getClientIp(req),
  });

  await sendDepositRejectedEmail({
    to: dep.email,
    referenceCode: dep.reference_code,
    amountUsdt: formatUsdt(dep.amount_micro),
    network: `INR ${dep.method}`,
    reason: parsed.data.reason,
  });

  res.json({ ok: true, status: 'rejected', rejectedAt: nowIso });
});

adminRouter.get('/settings', (_req, res) => {
  const keys = [
    'platform_name',
    'support_email',
    'usd_inr_rate',
    'usdt_bep20_address',
    'usdt_trc20_address',
    'usdt_erc20_address',
    'min_deposit_bep20_usdt',
    'min_deposit_trc20_usdt',
    'min_deposit_erc20_usdt',
    'inr_upi_id',
    'inr_upi_name',
    'inr_bank_holder',
    'inr_bank_name',
    'inr_bank_account',
    'inr_bank_ifsc',
    'min_deposit_inr',
    'bank_withdrawal_fee_bps',
    'gift_card_fee_bps',
    'min_withdrawal_usdt',
    'max_withdrawal_usdt',
    'review_window_minutes',
    'smtp_host',
    'smtp_port',
    'smtp_secure',
    'smtp_user',
    'smtp_from',
  ];
  const settings: Record<string, string> = {};
  for (const k of keys) {
    settings[k] = getSetting(k, '');
  }
  const hasSmtpPass = Boolean(getSetting('smtp_pass_encrypted', '').trim() || env.smtp.pass);
  res.json({ settings, hasSmtpPass, giftCardProvider: env.giftCardProvider });
});

adminRouter.patch('/settings', (req, res) => {
  const schema = z.object({
    platform_name: z.string().trim().min(2).max(60).optional(),
    support_email: z.string().trim().email().optional(),
    usd_inr_rate: z.string().trim().optional(),
    usdt_bep20_address: z.string().trim().max(128).optional(),
    usdt_trc20_address: z.string().trim().max(128).optional(),
    usdt_erc20_address: z.string().trim().max(128).optional(),
    min_deposit_bep20_usdt: z.string().trim().optional(),
    min_deposit_trc20_usdt: z.string().trim().optional(),
    min_deposit_erc20_usdt: z.string().trim().optional(),
    inr_upi_id: z.string().trim().max(100).optional(),
    inr_upi_name: z.string().trim().max(80).optional(),
    inr_bank_holder: z.string().trim().max(100).optional(),
    inr_bank_name: z.string().trim().max(100).optional(),
    inr_bank_account: z.string().trim().max(40).optional(),
    inr_bank_ifsc: z.string().trim().max(20).optional(),
    min_deposit_inr: z.string().trim().optional(),
    bank_withdrawal_fee_bps: z.string().trim().optional(),
    gift_card_fee_bps: z.string().trim().optional(),
    min_withdrawal_usdt: z.string().trim().optional(),
    max_withdrawal_usdt: z.string().trim().optional(),
    review_window_minutes: z.string().trim().optional(),
    smtp_host: z.string().trim().max(180).optional(),
    smtp_port: z.string().trim().max(10).optional(),
    smtp_secure: z.string().trim().optional(),
    smtp_user: z.string().trim().max(180).optional(),
    smtp_pass: z.string().max(300).optional(),
    smtp_from: z.string().trim().max(180).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings payload.' });
    return;
  }

  const data = parsed.data;
  if (data.usd_inr_rate !== undefined) {
    try {
      const r = parseRateToScaled(data.usd_inr_rate);
      if (r <= 0n) throw new Error('must be > 0');
    } catch {
      res.status(400).json({ error: 'USD to INR rate must be a positive decimal number.' });
      return;
    }
  }
  for (const field of ['min_deposit_bep20_usdt', 'min_deposit_trc20_usdt', 'min_deposit_erc20_usdt', 'min_withdrawal_usdt', 'max_withdrawal_usdt'] as const) {
    if (data[field] !== undefined) {
      try {
        parseUsdtToMicro(data[field]!);
      } catch {
        res.status(400).json({ error: `Invalid decimal amount for ${field}.` });
        return;
      }
    }
  }

  const changedKeys: string[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (key === 'smtp_pass') {
      if (value.length > 0) {
        setSetting('smtp_pass_encrypted', encryptSecret(value), req.admin!.id);
        changedKeys.push('smtp_pass');
      }
      continue;
    }
    setSetting(key, value, req.admin!.id);
    changedKeys.push(key);
  }

  logAdminActivity({
    adminId: req.admin!.id,
    adminEmail: req.admin!.email,
    action: 'settings_updated',
    entityType: 'platform_settings',
    details: { changedKeys },
    ipAddress: getClientIp(req),
  });

  res.json({ ok: true, changedKeys, message: 'Platform settings updated.' });
});

adminRouter.post('/settings/test-email', async (req, res) => {
  const schema = z.object({ to: z.string().trim().email() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid recipient email.' });
    return;
  }
  const result = await sendEmail({
    to: parsed.data.to,
    templateName: 'admin_smtp_test',
    subject: 'MecorPay SMTP Test Email',
    html: '<p>Your SMTP configuration is working properly.</p>',
    text: 'Your SMTP configuration is working properly.',
  });
  if (!result.sent) {
    res.status(502).json({ error: result.error || 'SMTP test failed.', status: result.status });
    return;
  }
  res.json({ ok: true, message: `Test email sent to ${parsed.data.to}.` });
});

// ======================== LOGS & BACKUP ========================
adminRouter.get('/activity-logs', (_req, res) => {
  const logs = db.prepare(`
    SELECT id, admin_id, admin_email, action, entity_type, entity_id, details_json, ip_address, created_at
    FROM admin_activity_logs
    ORDER BY id DESC LIMIT 200
  `).all();
  res.json({ logs });
});

adminRouter.get('/email-logs', (_req, res) => {
  const logs = db.prepare(`
    SELECT id, recipient_email, template_name, subject, status, error_message, created_at
    FROM email_logs
    ORDER BY id DESC LIMIT 200
  `).all();
  res.json({ logs });
});

adminRouter.post('/backup', (req, res) => {
  const backupPath = createDatabaseBackup();
  logAdminActivity({
    adminId: req.admin!.id,
    adminEmail: req.admin!.email,
    action: 'database_backup_created',
    details: { filename: path.basename(backupPath) },
    ipAddress: getClientIp(req),
  });
  res.json({ ok: true, filename: path.basename(backupPath), message: 'Database backup snapshot created.' });
});
