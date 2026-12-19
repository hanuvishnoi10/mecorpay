import { Router } from 'express';
import { z } from 'zod';
import { execute, getSetting, nowIso, queryAll, queryOne } from '../db.js';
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

export async function buildWalletSummary(userId: number) {
  const wallet = await queryOne<{
    available_micro: string;
    pending_withdrawal_micro: string;
    total_deposited_micro: string;
    total_withdrawn_micro: string;
    updated_at: string;
  }>(
    `SELECT available_micro::text, pending_withdrawal_micro::text, total_deposited_micro::text, total_withdrawn_micro::text, updated_at
     FROM wallets WHERE user_id = $1`,
    [userId],
  );

  const w = wallet || {
    available_micro: '0',
    pending_withdrawal_micro: '0',
    total_deposited_micro: '0',
    total_withdrawn_micro: '0',
    updated_at: nowIso(),
  };

  const pendingDepRow = await queryOne<{ total_micro: string; count: string }>(
    `SELECT COALESCE(SUM(amount_micro), 0)::text AS total_micro, COUNT(*)::text AS count
     FROM deposits
     WHERE user_id = $1 AND status IN ('pending_review', 'under_verification', 'requires_attention')`,
    [userId],
  );

  const pendingInrDepRow = await queryOne<{ total_micro: string; count: string }>(
    `SELECT COALESCE(SUM(amount_micro), 0)::text AS total_micro, COUNT(*)::text AS count
     FROM inr_deposits
     WHERE user_id = $1 AND status IN ('pending_review', 'under_verification', 'requires_attention')`,
    [userId],
  );

  const pendingWdRow = await queryOne<{ total_micro: string; count: string }>(
    `SELECT COALESCE(SUM(amount_micro), 0)::text AS total_micro, COUNT(*)::text AS count
     FROM withdrawals
     WHERE user_id = $1 AND status IN ('pending', 'processing', 'approved')`,
    [userId],
  );

  const activeRate = getActiveRateScaled();
  const availBig = BigInt(w.available_micro);
  const pendingWdBig = BigInt(w.pending_withdrawal_micro);
  const totalBalanceBig = availBig + pendingWdBig;
  const pendingDepBig = BigInt(pendingDepRow?.total_micro || '0') + BigInt(pendingInrDepRow?.total_micro || '0');
  const totalPendingDepCount = Number(pendingDepRow?.count || 0) + Number(pendingInrDepRow?.count || 0);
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
    pendingWithdrawalCount: Number(pendingWdRow?.count || 0),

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

walletRouter.get('/summary', async (req, res) => {
  res.json(await buildWalletSummary(req.user!.id));
});

walletRouter.get('/daily-details', async (req, res) => {
  const userId = req.user!.id;
  const dateParam =
    typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : new Date().toISOString().slice(0, 10);

  const startIso = `${dateParam}T00:00:00.000Z`;
  const endIso = `${dateParam}T23:59:59.999Z`;
  const activeRate = getActiveRateScaled();

  const depositsByNet = await queryAll<{ network: string; count: string; total_micro: string }>(
    `SELECT network, COUNT(*)::text AS count, COALESCE(SUM(amount_micro), 0)::text AS total_micro
     FROM deposits
     WHERE user_id = $1 AND status = 'approved' AND approved_at BETWEEN $2 AND $3
     GROUP BY network`,
    [userId, startIso, endIso],
  );

  const pendingDepCount = await queryOne<{ count: string; total_micro: string }>(
    `SELECT COUNT(*)::text AS count, COALESCE(SUM(amount_micro), 0)::text AS total_micro
     FROM deposits
     WHERE user_id = $1 AND status IN ('pending_review', 'under_verification', 'requires_attention')`,
    [userId],
  );

  const bankWdToday = await queryOne<{ count: string; total_micro: string; total_inr_paise: string }>(
    `SELECT COUNT(*)::text AS count, COALESCE(SUM(amount_micro), 0)::text AS total_micro, COALESCE(SUM(inr_paise_payable), 0)::text AS total_inr_paise
     FROM withdrawals
     WHERE user_id = $1 AND category = 'bank_upi' AND created_at BETWEEN $2 AND $3 AND status != 'rejected'`,
    [userId, startIso, endIso],
  );

  const gcWdToday = await queryOne<{ count: string; total_micro: string; total_inr_paise: string }>(
    `SELECT COUNT(*)::text AS count, COALESCE(SUM(amount_micro), 0)::text AS total_micro, COALESCE(SUM(inr_paise_payable), 0)::text AS total_inr_paise
     FROM withdrawals
     WHERE user_id = $1 AND category = 'gift_card' AND created_at BETWEEN $2 AND $3 AND status != 'rejected'`,
    [userId, startIso, endIso],
  );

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
    totalApprovedCount += Number(row.count);
    netMap[row.network] = {
      count: Number(row.count),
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
    pendingDepositsCount: Number(pendingDepCount?.count || 0),
    pendingDepositsUsdt: usdtMicroToNumber(BigInt(pendingDepCount?.total_micro || '0')),
    byNetwork: netMap,
    bankWithdrawals: {
      count: Number(bankWdToday?.count || 0),
      usdt: usdtMicroToNumber(BigInt(bankWdToday?.total_micro || '0')),
      inr: inrPaiseToNumber(BigInt(bankWdToday?.total_inr_paise || '0')),
    },
    giftCardWithdrawals: {
      count: Number(gcWdToday?.count || 0),
      usdt: usdtMicroToNumber(BigInt(gcWdToday?.total_micro || '0')),
      inr: inrPaiseToNumber(BigInt(gcWdToday?.total_inr_paise || '0')),
    },
  });
});

walletRouter.get('/transactions', async (req, res) => {
  const userId = req.user!.id;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
  const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : '';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));

  const clauses: string[] = ['user_id = $1'];
  const params: unknown[] = [userId];
  let idx = 2;

  if (typeFilter && typeFilter !== 'all') {
    clauses.push(`type = $${idx++}`);
    params.push(typeFilter);
  }
  if (statusFilter && statusFilter !== 'all') {
    clauses.push(`status = $${idx++}`);
    params.push(statusFilter);
  }
  if (search) {
    clauses.push(`(reference_code ILIKE $${idx} OR description ILIKE $${idx})`);
    params.push(`%${search}%`);
    idx++;
  }

  params.push(limit);
  const rows = await queryAll<{
    id: number;
    reference_code: string;
    type: string;
    direction: string;
    amount_micro: string;
    inr_paise_snapshot: string;
    rate_scaled_snapshot: string;
    balance_before_micro: string;
    balance_after_micro: string;
    status: string;
    entity_type: string | null;
    entity_id: number | null;
    description: string;
    metadata_json: string | null;
    created_at: string;
  }>(
    `SELECT id, reference_code, type, direction,
            amount_micro::text, inr_paise_snapshot::text, rate_scaled_snapshot::text,
            balance_before_micro::text, balance_after_micro::text,
            status, entity_type, entity_id, description, metadata_json, created_at
     FROM wallet_transactions
     WHERE ${clauses.join(' AND ')}
     ORDER BY id DESC
     LIMIT $${idx}`,
    params,
  );

  res.json({
    transactions: rows.map((r) => ({
      id: r.id,
      referenceCode: r.reference_code,
      type: r.type,
      direction: r.direction,
      amountUsdt: usdtMicroToNumber(BigInt(r.amount_micro)),
      amountUsdtFormatted: formatUsdt(BigInt(r.amount_micro)),
      inrSnapshot: inrPaiseToNumber(BigInt(r.inr_paise_snapshot)),
      rateSnapshot: rateScaledToNumber(BigInt(r.rate_scaled_snapshot)),
      balanceBeforeUsdt: usdtMicroToNumber(BigInt(r.balance_before_micro)),
      balanceAfterUsdt: usdtMicroToNumber(BigInt(r.balance_after_micro)),
      status: r.status,
      entityType: r.entity_type,
      entityId: r.entity_id,
      description: r.description,
      metadata: r.metadata_json ? JSON.parse(r.metadata_json) : null,
      createdAt: r.created_at,
    })),
  });
});

walletRouter.get('/payment-methods', async (req, res) => {
  const rows = await queryAll<{
    id: number;
    method_type: string;
    label: string;
    account_holder_name: string;
    bank_account_number: string;
    ifsc_code: string;
    upi_id: string;
    is_default: number;
    created_at: string;
  }>(
    `SELECT id, method_type, label, account_holder_name, bank_account_number, ifsc_code, upi_id, is_default, created_at
     FROM payment_methods
     WHERE user_id = $1
     ORDER BY is_default DESC, id DESC`,
    [req.user!.id],
  );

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

walletRouter.post('/payment-methods', async (req, res) => {
  const parsed = paymentMethodSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payment method details.' });
    return;
  }

  const { label, accountHolderName, bankAccountNumber, confirmBankAccountNumber, ifscCode, upiId, isDefault } =
    parsed.data;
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
    await execute('UPDATE payment_methods SET is_default = 0 WHERE user_id = $1', [req.user!.id]);
  }

  const methodType = hasUpi ? 'both' : 'bank';
  const row = await queryOne<{ id: number }>(
    `INSERT INTO payment_methods (user_id, method_type, label, account_holder_name, bank_account_number, ifsc_code, upi_id, is_default, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [req.user!.id, methodType, label, accountHolderName, cleanAccount, ifscCode.toUpperCase(), upiId, isDefault ? 1 : 0, nowIso()],
  );

  res.status(201).json({ id: row!.id, message: 'Bank account saved.' });
});

walletRouter.delete('/payment-methods/:id', async (req, res) => {
  const id = Number(req.params.id);
  const result = await execute('DELETE FROM payment_methods WHERE id = $1 AND user_id = $2', [id, req.user!.id]);
  if (result.rowCount === 0) {
    res.status(404).json({ error: 'Payment method not found.' });
    return;
  }
  res.json({ ok: true });
});
