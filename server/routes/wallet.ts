import { Router } from 'express';
import { z } from 'zod';
import { db, getSetting } from '../db.js';
import { requireUser } from '../auth.js';
import {
  formatInr,
  formatUsdt,
  inrPaiseToNumber,
  parseRateToScaled,
  rateScaledToNumber,
  usdtMicroToInrPaise,
  usdtMicroToNumber,
} from '../decimal.js';
import { maskAccountNumber } from '../security.js';

export const walletRouter = Router();

walletRouter.use(requireUser);

function getActiveRateScaled(): bigint {
  const raw = getSetting('usd_inr_rate', '140.00');
  try {
    return parseRateToScaled(raw);
  } catch {
    return 1_400_000n;
  }
}

export function buildWalletSummary(userId: number) {
  const wallet = db.prepare(`
    SELECT available_micro, pending_withdrawal_micro, total_deposited_micro, total_withdrawn_micro, updated_at
    FROM wallets WHERE user_id = ?
  `).get(userId) as
    | {
        available_micro: number;
        pending_withdrawal_micro: number;
        total_deposited_micro: number;
        total_withdrawn_micro: number;
        updated_at: string;
      }
    | undefined;

  const w = wallet || {
    available_micro: 0,
    pending_withdrawal_micro: 0,
    total_deposited_micro: 0,
    total_withdrawn_micro: 0,
    updated_at: new Date().toISOString(),
  };

  const pendingDepRow = db.prepare(`
    SELECT COALESCE(SUM(amount_micro), 0) AS total_micro, COUNT(*) AS count
    FROM deposits
    WHERE user_id = ? AND status IN ('pending_review', 'under_verification', 'requires_attention')
  `).get(userId) as { total_micro: number; count: number };

  const pendingInrDepRow = db.prepare(`
    SELECT COALESCE(SUM(amount_micro), 0) AS total_micro, COUNT(*) AS count
    FROM inr_deposits
    WHERE user_id = ? AND status IN ('pending_review', 'under_verification', 'requires_attention')
  `).get(userId) as { total_micro: number; count: number };

  const pendingWdRow = db.prepare(`
    SELECT COALESCE(SUM(amount_micro), 0) AS total_micro, COUNT(*) AS count
    FROM withdrawals
    WHERE user_id = ? AND status IN ('pending', 'processing', 'approved')
  `).get(userId) as { total_micro: number; count: number };

  const activeRate = getActiveRateScaled();
  const availBig = BigInt(w.available_micro);
  const pendingWdBig = BigInt(w.pending_withdrawal_micro);
  const totalBalanceBig = availBig + pendingWdBig;
  const pendingDepBig = BigInt(pendingDepRow.total_micro) + BigInt(pendingInrDepRow.total_micro);
  const totalPendingDepCount = pendingDepRow.count + pendingInrDepRow.count;
  const totalDepBig = BigInt(w.total_deposited_micro);
  const totalWdBig = BigInt(w.total_withdrawn_micro);

  return {
    rate: {
      usdToInr: rateScaledToNumber(activeRate),
      usdToInrFormatted: Number(rateScaledToNumber(activeRate)).toFixed(2),
    },
    availableUsdt: usdtMicroToNumber(availBig),
    availableUsdtFormatted: formatUsdt(availBig),
    availableInr: inrPaiseToNumber(usdtMicroToInrPaise(availBig, activeRate)),
    availableInrFormatted: formatInr(usdtMicroToInrPaise(availBig, activeRate)),

    pendingWithdrawalUsdt: usdtMicroToNumber(pendingWdBig),
    pendingWithdrawalUsdtFormatted: formatUsdt(pendingWdBig),
    pendingWithdrawalInr: inrPaiseToNumber(usdtMicroToInrPaise(pendingWdBig, activeRate)),
    pendingWithdrawalCount: pendingWdRow.count,

    totalBalanceUsdt: usdtMicroToNumber(totalBalanceBig),
    totalBalanceUsdtFormatted: formatUsdt(totalBalanceBig),
    totalBalanceInr: inrPaiseToNumber(usdtMicroToInrPaise(totalBalanceBig, activeRate)),
    totalBalanceInrFormatted: formatInr(usdtMicroToInrPaise(totalBalanceBig, activeRate)),

    pendingDepositUsdt: usdtMicroToNumber(pendingDepBig),
    pendingDepositUsdtFormatted: formatUsdt(pendingDepBig),
    pendingDepositInr: inrPaiseToNumber(usdtMicroToInrPaise(pendingDepBig, activeRate)),
    pendingDepositCount: totalPendingDepCount,

    totalDepositedUsdt: usdtMicroToNumber(totalDepBig),
    totalDepositedUsdtFormatted: formatUsdt(totalDepBig),
    totalDepositedInr: inrPaiseToNumber(usdtMicroToInrPaise(totalDepBig, activeRate)),

    totalWithdrawnUsdt: usdtMicroToNumber(totalWdBig),
    totalWithdrawnUsdtFormatted: formatUsdt(totalWdBig),
    totalWithdrawnInr: inrPaiseToNumber(usdtMicroToInrPaise(totalWdBig, activeRate)),

    bankWithdrawalFeeBps: Number(getSetting('bank_withdrawal_fee_bps', '0')),
    giftCardFeeBps: Number(getSetting('gift_card_fee_bps', '0')),
    minWithdrawalUsdt: Number(getSetting('min_withdrawal_usdt', '5.00')),
    maxWithdrawalUsdt: Number(getSetting('max_withdrawal_usdt', '5000.00')),
    reviewWindowMinutes: Number(getSetting('review_window_minutes', '120')),
    updatedAt: w.updated_at,
  };
}

walletRouter.get('/summary', (req, res) => {
  res.json(buildWalletSummary(req.user!.id));
});

walletRouter.get('/daily-details', (req, res) => {
  const userId = req.user!.id;
  const dateParam = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
    ? req.query.date
    : new Date().toISOString().slice(0, 10);

  const startIso = `${dateParam}T00:00:00.000Z`;
  const endIso = `${dateParam}T23:59:59.999Z`;
  const activeRate = getActiveRateScaled();

  const depositsByNet = db.prepare(`
    SELECT network, COUNT(*) AS count, COALESCE(SUM(amount_micro), 0) AS total_micro
    FROM deposits
    WHERE user_id = ? AND status = 'approved' AND approved_at BETWEEN ? AND ?
    GROUP BY network
  `).all(userId, startIso, endIso) as Array<{ network: string; count: number; total_micro: number }>;

  const pendingDepCount = db.prepare(`
    SELECT COUNT(*) AS count, COALESCE(SUM(amount_micro), 0) AS total_micro
    FROM deposits
    WHERE user_id = ? AND status IN ('pending_review', 'under_verification', 'requires_attention')
  `).get(userId) as { count: number; total_micro: number };

  const bankWdToday = db.prepare(`
    SELECT COUNT(*) AS count, COALESCE(SUM(amount_micro), 0) AS total_micro, COALESCE(SUM(inr_paise_payable), 0) AS total_inr_paise
    FROM withdrawals
    WHERE user_id = ? AND category = 'bank_upi' AND created_at BETWEEN ? AND ? AND status != 'rejected'
  `).get(userId, startIso, endIso) as { count: number; total_micro: number; total_inr_paise: number };

  const gcWdToday = db.prepare(`
    SELECT COUNT(*) AS count, COALESCE(SUM(amount_micro), 0) AS total_micro, COALESCE(SUM(inr_paise_payable), 0) AS total_inr_paise
    FROM withdrawals
    WHERE user_id = ? AND category = 'gift_card' AND created_at BETWEEN ? AND ? AND status != 'rejected'
  `).get(userId, startIso, endIso) as { count: number; total_micro: number; total_inr_paise: number };

  const netMap: Record<string, { count: number; usdt: number; inr: number }> = {
    BEP20: { count: 0, usdt: 0, inr: 0 },
    TRC20: { count: 0, usdt: 0, inr: 0 },
    ERC20: { count: 0, usdt: 0, inr: 0 },
  };
  let totalApprovedTodayMicro = 0n;
  let totalApprovedCount = 0;
  for (const row of depositsByNet) {
    const big = BigInt(row.total_micro);
    totalApprovedTodayMicro += big;
    totalApprovedCount += row.count;
    netMap[row.network] = {
      count: row.count,
      usdt: usdtMicroToNumber(big),
      inr: inrPaiseToNumber(usdtMicroToInrPaise(big, activeRate)),
    };
  }

  res.json({
    date: dateParam,
    rate: rateScaledToNumber(activeRate),
    todayApprovedDepositUsdt: usdtMicroToNumber(totalApprovedTodayMicro),
    todayApprovedDepositInr: inrPaiseToNumber(usdtMicroToInrPaise(totalApprovedTodayMicro, activeRate)),
    todayApprovedDepositCount: totalApprovedCount,
    pendingDepositsCount: pendingDepCount.count,
    pendingDepositsUsdt: usdtMicroToNumber(pendingDepCount.total_micro),
    byNetwork: netMap,
    bankWithdrawals: {
      count: bankWdToday.count,
      usdt: usdtMicroToNumber(bankWdToday.total_micro),
      inr: inrPaiseToNumber(bankWdToday.total_inr_paise),
    },
    giftCardWithdrawals: {
      count: gcWdToday.count,
      usdt: usdtMicroToNumber(gcWdToday.total_micro),
      inr: inrPaiseToNumber(gcWdToday.total_inr_paise),
    },
  });
});

walletRouter.get('/transactions', (req, res) => {
  const userId = req.user!.id;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
  const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : '';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));

  const clauses: string[] = ['user_id = ?'];
  const params: Array<string | number> = [userId];

  if (typeFilter && typeFilter !== 'all') {
    clauses.push('type = ?');
    params.push(typeFilter);
  }
  if (statusFilter && statusFilter !== 'all') {
    clauses.push('status = ?');
    params.push(statusFilter);
  }
  if (search) {
    clauses.push('(reference_code LIKE ? OR description LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }

  const rows = db.prepare(`
    SELECT id, reference_code, type, direction, amount_micro, inr_paise_snapshot, rate_scaled_snapshot,
           balance_before_micro, balance_after_micro, status, entity_type, entity_id, description, metadata_json, created_at
    FROM wallet_transactions
    WHERE ${clauses.join(' AND ')}
    ORDER BY id DESC
    LIMIT ?
  `).all(...params, limit) as Array<{
    id: number;
    reference_code: string;
    type: string;
    direction: string;
    amount_micro: number;
    inr_paise_snapshot: number;
    rate_scaled_snapshot: number;
    balance_before_micro: number;
    balance_after_micro: number;
    status: string;
    entity_type: string | null;
    entity_id: number | null;
    description: string;
    metadata_json: string | null;
    created_at: string;
  }>;

  res.json({
    transactions: rows.map((r) => ({
      id: r.id,
      referenceCode: r.reference_code,
      type: r.type,
      direction: r.direction,
      amountUsdt: usdtMicroToNumber(r.amount_micro),
      amountUsdtFormatted: formatUsdt(r.amount_micro),
      inrSnapshot: inrPaiseToNumber(r.inr_paise_snapshot),
      rateSnapshot: rateScaledToNumber(r.rate_scaled_snapshot),
      balanceBeforeUsdt: usdtMicroToNumber(r.balance_before_micro),
      balanceAfterUsdt: usdtMicroToNumber(r.balance_after_micro),
      status: r.status,
      entityType: r.entity_type,
      entityId: r.entity_id,
      description: r.description,
      metadata: r.metadata_json ? JSON.parse(r.metadata_json) : null,
      createdAt: r.created_at,
    })),
  });
});

// Saved Bank / UPI Payment Methods ("+ Add Wallet" screen)
walletRouter.get('/payment-methods', (req, res) => {
  const rows = db.prepare(`
    SELECT id, method_type, label, account_holder_name, bank_account_number, ifsc_code, upi_id, is_default, created_at
    FROM payment_methods
    WHERE user_id = ?
    ORDER BY is_default DESC, id DESC
  `).all(req.user!.id) as Array<{
    id: number;
    method_type: string;
    label: string;
    account_holder_name: string;
    bank_account_number: string;
    ifsc_code: string;
    upi_id: string;
    is_default: number;
    created_at: string;
  }>;

  res.json({
    methods: rows.map((m) => ({
      id: m.id,
      methodType: m.method_type,
      label: m.label,
      accountHolderName: m.account_holder_name,
      bankAccountNumber: m.bank_account_number,
      bankAccountMasked: m.bank_account_number ? maskAccountNumber(m.bank_account_number) : '',
      ifscCode: m.ifsc_code,
      upiId: m.upi_id,
      isDefault: Boolean(m.is_default),
      createdAt: m.created_at,
    })),
  });
});

const paymentMethodSchema = z.object({
  label: z.string().trim().min(2, 'Enter a label for this account').max(40),
  accountHolderName: z.string().trim().min(2, 'Account holder name is required').max(80),
  bankAccountNumber: z.string().trim().min(9, 'Bank account number is required (9–18 digits)').max(30),
  confirmBankAccountNumber: z.string().trim().min(9, 'Please re-enter your bank account number to confirm').max(30),
  ifscCode: z.string().trim().min(11, 'IFSC code is required').max(15),
  upiId: z.string().trim().max(80).optional().default(''),
  isDefault: z.boolean().optional().default(false),
});

walletRouter.post('/payment-methods', (req, res) => {
  const parsed = paymentMethodSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment method details.' });
    return;
  }

  const { label, accountHolderName, bankAccountNumber, confirmBankAccountNumber, ifscCode, upiId, isDefault } = parsed.data;
  const cleanAccount = bankAccountNumber.replace(/\s+/g, '');
  const cleanConfirm = confirmBankAccountNumber.replace(/\s+/g, '');
  const hasUpi = Boolean(upiId);

  if (!/^\d{9,18}$/.test(cleanAccount)) {
    res.status(400).json({ error: 'Bank account number must be 9 to 18 digits.' });
    return;
  }
  if (cleanAccount !== cleanConfirm) {
    res.status(400).json({ error: 'Bank account numbers do not match. Please re-enter carefully.' });
    return;
  }
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(ifscCode)) {
    res.status(400).json({ error: 'Enter a valid 11-character Indian IFSC code (e.g., HDFC0001234).' });
    return;
  }
  if (hasUpi && !/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(upiId)) {
    res.status(400).json({ error: 'Enter a valid UPI ID (e.g., name@okhdfcbank).' });
    return;
  }

  if (isDefault) {
    db.prepare('UPDATE payment_methods SET is_default = 0 WHERE user_id = ?').run(req.user!.id);
  }

  const methodType = hasUpi ? 'both' : 'bank';
  const result = db.prepare(`
    INSERT INTO payment_methods (user_id, method_type, label, account_holder_name, bank_account_number, ifsc_code, upi_id, is_default)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    req.user!.id,
    methodType,
    label,
    accountHolderName,
    cleanAccount,
    ifscCode.toUpperCase(),
    upiId,
    isDefault ? 1 : 0,
  );

  res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Bank account saved.' });
});

walletRouter.delete('/payment-methods/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM payment_methods WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Payment method not found.' });
    return;
  }
  res.json({ ok: true });
});
