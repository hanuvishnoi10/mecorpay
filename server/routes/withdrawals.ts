import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { execute, generateRefCode, getSetting, nowIso, queryAll, queryOne, runInTransaction } from '../db.js';
import { requireUser } from '../auth.js';
import { env } from '../env.js';
import {
  computeBpsFee,
  formatInr,
  formatUsdt,
  inrPaiseToNumber,
  inrPaiseToUsdtMicro,
  parseInrToPaise,
  parseRateToScaled,
  parseUsdtToMicro,
  rateScaledToNumber,
  usdtMicroToInrPaise,
  usdtMicroToNumber,
} from '../decimal.js';
import { sendOtpEmail, sendWithdrawalStatusEmail } from '../email.js';
import { decryptSecret } from '../security.js';
import { createAndStoreOtp } from './auth.js';

export const withdrawalsRouter = Router();

withdrawalsRouter.use(requireUser);

const withdrawLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many withdrawal requests. Please wait a few minutes.' },
});

const otpLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many OTP requests. Please wait a few minutes.' },
});

function getRateAndLimits() {
  const rateScaled = parseRateToScaled(getSetting('usd_inr_rate', '140.00'));
  const bankFeeBps = BigInt(Math.max(0, Number(getSetting('bank_withdrawal_fee_bps', '0'))));
  const defaultGiftCardFeeBps = BigInt(Math.max(0, Number(getSetting('gift_card_fee_bps', '0'))));
  const minUsdtMicro = parseUsdtToMicro(getSetting('min_withdrawal_usdt', '5.00'));
  const maxUsdtMicro = parseUsdtToMicro(getSetting('max_withdrawal_usdt', '5000.00'));
  return { rateScaled, bankFeeBps, defaultGiftCardFeeBps, minUsdtMicro, maxUsdtMicro };
}

const bankUpiSchema = z.object({
  amountUsdt: z.string().trim().min(1, 'Enter withdrawal amount'),
  accountHolderName: z.string().trim().min(2, 'Account holder name is required').max(80),
  bankAccountNumber: z.string().trim().min(9, 'Bank account number is required (9–18 digits)').max(30),
  confirmBankAccountNumber: z.string().trim().min(9, 'Please re-enter your bank account number to confirm').max(30),
  ifscCode: z.string().trim().min(11, 'IFSC code is required').max(15),
  upiId: z.string().trim().max(80).optional().default(''),
});

withdrawalsRouter.post('/bank-upi', withdrawLimiter, async (req, res) => {
  const parsed = bankUpiSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid withdrawal details.' });
    return;
  }

  const { amountUsdt, accountHolderName, bankAccountNumber, confirmBankAccountNumber, ifscCode, upiId } = parsed.data;
  const cleanAccount = bankAccountNumber.replace(/\s+/g, '');
  const cleanConfirm = confirmBankAccountNumber.replace(/\s+/g, '');
  const cleanIfsc = ifscCode.toUpperCase();
  const hasUpi = Boolean(upiId);

  if (!/^\d{9,18}$/.test(cleanAccount)) {
    res.status(400).json({ error: 'Bank account number must be 9 to 18 digits.' });
    return;
  }
  if (cleanAccount !== cleanConfirm) {
    res.status(400).json({ error: 'Bank account numbers do not match. Please re-enter carefully.' });
    return;
  }
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(cleanIfsc)) {
    res.status(400).json({ error: 'Enter a valid 11-character IFSC code (e.g. HDFC0001234).' });
    return;
  }
  if (hasUpi && !/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(upiId)) {
    res.status(400).json({ error: 'Enter a valid UPI ID (e.g. name@okaxis).' });
    return;
  }

  const { rateScaled, bankFeeBps, minUsdtMicro, maxUsdtMicro } = getRateAndLimits();
  let amountMicro: bigint;
  try {
    amountMicro = parseUsdtToMicro(amountUsdt);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid amount.' });
    return;
  }

  if (amountMicro < minUsdtMicro) {
    res.status(400).json({ error: `Minimum withdrawal amount is ${formatUsdt(minUsdtMicro)} USDT.` });
    return;
  }
  if (amountMicro > maxUsdtMicro) {
    res.status(400).json({ error: `Maximum single withdrawal amount is ${formatUsdt(maxUsdtMicro)} USDT.` });
    return;
  }

  const feeMicro = computeBpsFee(amountMicro, bankFeeBps);
  const netMicro = amountMicro - feeMicro;
  const inrGross = usdtMicroToInrPaise(amountMicro, rateScaled);
  const inrFee = usdtMicroToInrPaise(feeMicro, rateScaled);
  const inrPayable = inrGross - inrFee;
  const referenceCode = generateRefCode('WD');
  const ts = nowIso();

  let withdrawalId = 0;
  try {
    await runInTransaction(async (client) => {
      const walletBefore = await queryOne<{ available_micro: string }>(
        'SELECT available_micro::text FROM wallets WHERE user_id = $1 FOR UPDATE',
        [req.user!.id],
        client,
      );
      if (!walletBefore || BigInt(walletBefore.available_micro) < amountMicro) {
        throw new Error('INSUFFICIENT_BALANCE');
      }

      const debit = await execute(
        `UPDATE wallets
         SET available_micro = available_micro - $1,
             pending_withdrawal_micro = pending_withdrawal_micro + $1,
             updated_at = $2
         WHERE user_id = $3 AND available_micro >= $1`,
        [amountMicro.toString(), ts, req.user!.id],
        client,
      );
      if (debit.rowCount !== 1) throw new Error('INSUFFICIENT_BALANCE');

      const balanceBefore = BigInt(walletBefore.available_micro);
      const balanceAfter = balanceBefore - amountMicro;

      const wdRow = await queryOne<{ id: number }>(
        `INSERT INTO withdrawals (
          reference_code, user_id, category, amount_micro, fee_micro, net_amount_micro,
          rate_scaled_snapshot, inr_paise_gross, inr_paise_fee, inr_paise_payable,
          account_holder_name, bank_account_number, ifsc_code, upi_id, status, created_at, updated_at
        ) VALUES ($1,$2,'bank_upi',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending',$14,$14)
        RETURNING id`,
        [
          referenceCode,
          req.user!.id,
          amountMicro.toString(),
          feeMicro.toString(),
          netMicro.toString(),
          rateScaled.toString(),
          inrGross.toString(),
          inrFee.toString(),
          inrPayable.toString(),
          accountHolderName,
          cleanAccount,
          cleanIfsc,
          upiId,
          ts,
        ],
        client,
      );
      withdrawalId = wdRow!.id;

      await execute(
        `INSERT INTO wallet_transactions (
          reference_code, user_id, type, direction, amount_micro, inr_paise_snapshot, rate_scaled_snapshot,
          balance_before_micro, balance_after_micro, status, entity_type, entity_id, idempotency_key, description, metadata_json, created_at
        ) VALUES ($1,$2,'withdrawal_reserve','debit',$3,$4,$5,$6,$7,'pending','withdrawal',$8,$9,$10,$11,$12)`,
        [
          generateRefCode('TX'),
          req.user!.id,
          amountMicro.toString(),
          inrPayable.toString(),
          rateScaled.toString(),
          balanceBefore.toString(),
          balanceAfter.toString(),
          withdrawalId,
          `withdrawal_reserve:${withdrawalId}`,
          `Bank/UPI withdrawal request ${referenceCode}`,
          JSON.stringify({ category: 'bank_upi', feeMicro: feeMicro.toString(), upiId: upiId || undefined, ifsc: cleanIfsc }),
          ts,
        ],
        client,
      );

      await execute(
        `INSERT INTO admin_notifications (type, title, message, entity_type, entity_id, created_at)
         VALUES ('withdrawal_requested', $1, $2, 'withdrawal', $3, $4)`,
        [
          'New Bank/UPI Withdrawal Request',
          `${req.user!.email} requested ${formatUsdt(amountMicro)} USDT (₹${formatInr(inrPayable)} payable).`,
          withdrawalId,
          ts,
        ],
        client,
      );
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_BALANCE') {
      res.status(400).json({ error: 'Insufficient available wallet balance for this withdrawal.' });
      return;
    }
    throw err;
  }

  void sendWithdrawalStatusEmail({
    to: req.user!.email,
    referenceCode,
    categoryLabel: 'Bank Transfer / UPI',
    amountUsdt: formatUsdt(amountMicro),
    inrPayable: formatInr(inrPayable),
    status: 'pending',
  });

  res.status(201).json({
    message: 'Withdrawal request submitted and placed for admin review.',
    withdrawal: {
      id: withdrawalId,
      referenceCode,
      amountUsdt: usdtMicroToNumber(amountMicro),
      feeUsdt: usdtMicroToNumber(feeMicro),
      inrGross: inrPaiseToNumber(inrGross),
      inrFee: inrPaiseToNumber(inrFee),
      inrPayable: inrPaiseToNumber(inrPayable),
      rate: rateScaledToNumber(rateScaled),
      status: 'pending',
    },
  });
});

withdrawalsRouter.get('/gift-cards/catalog', async (_req, res) => {
  const { rateScaled, defaultGiftCardFeeBps } = getRateAndLimits();
  const cards = await queryAll<{
    id: number;
    slug: string;
    name: string;
    category: string;
    description: string;
    brand_color: string;
    brand_accent: string;
    logo_path: string | null;
    denominations_inr_json: string;
    allow_custom_amount: number;
    min_custom_inr: number;
    max_custom_inr: number;
    fee_bps: number;
    sort_order: number;
  }>(
    `SELECT id, slug, name, category, description, brand_color, brand_accent, logo_path,
            denominations_inr_json, allow_custom_amount, min_custom_inr, max_custom_inr, fee_bps, sort_order
     FROM gift_cards
     WHERE is_active = 1
     ORDER BY sort_order ASC, id ASC`,
  );

  const stockRows = await queryAll<{ gift_card_id: number; denomination_inr: number; available_count: string }>(
    `SELECT gift_card_id, denomination_inr, COUNT(*)::text AS available_count
     FROM gift_card_inventory
     WHERE status = 'available'
     GROUP BY gift_card_id, denomination_inr`,
  );

  const stockMap = new Map<string, number>();
  for (const s of stockRows) {
    stockMap.set(`${s.gift_card_id}:${s.denomination_inr}`, Number(s.available_count));
  }

  res.json({
    usdToInrRate: rateScaledToNumber(rateScaled),
    fulfillmentMode: env.giftCardProvider === 'manual' ? 'manual_inventory' : 'provider_api',
    fulfillmentNotice:
      env.giftCardProvider === 'manual'
        ? 'Gift cards are fulfilled manually by our admin team from verified genuine inventory and shown right inside your Orders tab.'
        : 'Gift cards are fulfilled via the configured authorised provider API.',
    giftCards: cards.map((c) => {
      const denoms = (JSON.parse(c.denominations_inr_json || '[]') as number[]).map((d) => ({
        denominationInr: d,
        availableStock: stockMap.get(`${c.id}:${d}`) || 0,
      }));
      const effectiveFeeBps = c.fee_bps > 0 ? c.fee_bps : Number(defaultGiftCardFeeBps);
      return {
        id: c.id,
        slug: c.slug,
        name: c.name,
        category: c.category,
        description: c.description,
        brandColor: c.brand_color,
        brandAccent: c.brand_accent,
        logoUrl: c.logo_path ? `/api/public/logos/${c.logo_path}` : null,
        denominations: denoms,
        allowCustomAmount: Boolean(c.allow_custom_amount),
        minCustomInr: c.min_custom_inr,
        maxCustomInr: c.max_custom_inr,
        feeBps: effectiveFeeBps,
      };
    }),
  });
});

const sendGcOtpSchema = z.object({
  giftCardId: z.number().int().positive(),
  denominationInr: z.number().int().positive(),
  recipientEmail: z.string().trim().email('Enter a valid email address for gift card delivery'),
});

withdrawalsRouter.post('/gift-cards/send-otp', otpLimiter, async (req, res) => {
  const parsed = sendGcOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid gift card OTP request.' });
    return;
  }
  const card = await queryOne<{
    id: number;
    name: string;
    denominations_inr_json: string;
    allow_custom_amount: number;
    min_custom_inr: number;
    max_custom_inr: number;
    is_active: number;
  }>('SELECT id, name, denominations_inr_json, allow_custom_amount, min_custom_inr, max_custom_inr, is_active FROM gift_cards WHERE id = $1', [parsed.data.giftCardId]);
  if (!card || !card.is_active) {
    res.status(404).json({ error: 'Gift card is unavailable.' });
    return;
  }
  const recipientEmail = parsed.data.recipientEmail.toLowerCase();
  const otpRes = await createAndStoreOtp({
    purpose: 'gift_card_withdrawal',
    email: recipientEmail,
    userId: req.user!.id,
    context: { giftCardId: card.id, denominationInr: parsed.data.denominationInr, userId: req.user!.id },
  });
  if ('cooldownSeconds' in otpRes) {
    res.status(429).json({ error: `Please wait ${otpRes.cooldownSeconds}s before requesting another OTP.`, cooldownSeconds: otpRes.cooldownSeconds });
    return;
  }
  const mail = await sendOtpEmail({
    to: recipientEmail,
    purpose: 'gift_card_withdrawal',
    code: otpRes.code,
    expiresMinutes: 10,
    contextLabel: `Confirm your ₹${parsed.data.denominationInr.toLocaleString('en-IN')} ${card.name} gift card order.`,
  });
  if (!mail.sent) {
    res.status(mail.status === 'smtp_not_configured' ? 503 : 502).json({ error: mail.error || 'Could not send OTP email.' });
    return;
  }
  res.json({ message: `OTP sent to ${recipientEmail}.`, expiresAt: otpRes.expiresAt, cooldownSeconds: 60 });
});

const createGcOrderSchema = z.object({
  giftCardId: z.number().int().positive(),
  denominationInr: z.number().int().positive(),
  recipientEmail: z.string().trim().email('Enter a valid delivery email address'),
});

withdrawalsRouter.post('/gift-cards/order', withdrawLimiter, async (req, res) => {
  const parsed = createGcOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid gift card order.' });
    return;
  }

  const card = await queryOne<{
    id: number;
    name: string;
    denominations_inr_json: string;
    allow_custom_amount: number;
    min_custom_inr: number;
    max_custom_inr: number;
    fee_bps: number;
    is_active: number;
  }>(
    `SELECT id, name, denominations_inr_json, allow_custom_amount, min_custom_inr, max_custom_inr, fee_bps, is_active
     FROM gift_cards WHERE id = $1`,
    [parsed.data.giftCardId],
  );

  if (!card || !card.is_active) {
    res.status(404).json({ error: 'Selected gift card is not available.' });
    return;
  }

  const denoms = JSON.parse(card.denominations_inr_json || '[]') as number[];
  const inPreset = denoms.includes(parsed.data.denominationInr);
  const inCustom =
    Boolean(card.allow_custom_amount) &&
    parsed.data.denominationInr >= card.min_custom_inr &&
    parsed.data.denominationInr <= card.max_custom_inr;
  if (!inPreset && !inCustom) {
    res.status(400).json({ error: 'Selected denomination is not supported.' });
    return;
  }

  const recipientEmail = parsed.data.recipientEmail.toLowerCase();
  const { rateScaled, defaultGiftCardFeeBps } = getRateAndLimits();
  const effectiveFeeBps = card.fee_bps > 0 ? BigInt(card.fee_bps) : defaultGiftCardFeeBps;
  const inrPayablePaise = parseInrToPaise(parsed.data.denominationInr);
  const baseUsdtMicro = inrPaiseToUsdtMicro(inrPayablePaise, rateScaled);
  const feeMicro = computeBpsFee(baseUsdtMicro, effectiveFeeBps);
  const totalDebitMicro = baseUsdtMicro + feeMicro;
  const inrFeePaise = usdtMicroToInrPaise(feeMicro, rateScaled);
  const inrGrossPaise = inrPayablePaise + inrFeePaise;

  const wdRef = generateRefCode('WD');
  const gcRef = generateRefCode('GC');
  const ts = nowIso();
  let orderId = 0;
  let withdrawalId = 0;

  try {
    await runInTransaction(async (client) => {
      const walletBefore = await queryOne<{ available_micro: string }>(
        'SELECT available_micro::text FROM wallets WHERE user_id = $1 FOR UPDATE',
        [req.user!.id],
        client,
      );
      if (!walletBefore || BigInt(walletBefore.available_micro) < totalDebitMicro) {
        throw new Error('INSUFFICIENT_BALANCE');
      }

      const debit = await execute(
        `UPDATE wallets
         SET available_micro = available_micro - $1,
             pending_withdrawal_micro = pending_withdrawal_micro + $1,
             updated_at = $2
         WHERE user_id = $3 AND available_micro >= $1`,
        [totalDebitMicro.toString(), ts, req.user!.id],
        client,
      );
      if (debit.rowCount !== 1) throw new Error('INSUFFICIENT_BALANCE');

      const balanceBefore = BigInt(walletBefore.available_micro);
      const balanceAfter = balanceBefore - totalDebitMicro;

      const wdRow = await queryOne<{ id: number }>(
        `INSERT INTO withdrawals (
          reference_code, user_id, category, amount_micro, fee_micro, net_amount_micro,
          rate_scaled_snapshot, inr_paise_gross, inr_paise_fee, inr_paise_payable,
          account_holder_name, status, created_at, updated_at
        ) VALUES ($1,$2,'gift_card',$3,$4,$5,$6,$7,$8,$9,$10,'pending',$11,$11)
        RETURNING id`,
        [
          wdRef,
          req.user!.id,
          totalDebitMicro.toString(),
          feeMicro.toString(),
          baseUsdtMicro.toString(),
          rateScaled.toString(),
          inrGrossPaise.toString(),
          inrFeePaise.toString(),
          inrPayablePaise.toString(),
          `${card.name} ₹${parsed.data.denominationInr}`,
          ts,
        ],
        client,
      );
      withdrawalId = wdRow!.id;

      const gcRow = await queryOne<{ id: number }>(
        `INSERT INTO gift_card_orders (
          reference_code, withdrawal_id, user_id, gift_card_id, denomination_inr, quantity,
          recipient_email, email_verified_via_otp, fulfillment_mode, status, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,1,$6,0,$7,'pending',$8,$8)
        RETURNING id`,
        [
          gcRef,
          withdrawalId,
          req.user!.id,
          card.id,
          parsed.data.denominationInr,
          recipientEmail,
          env.giftCardProvider === 'manual' ? 'manual_inventory' : 'provider_api',
          ts,
        ],
        client,
      );
      orderId = gcRow!.id;

      await execute(
        `INSERT INTO wallet_transactions (
          reference_code, user_id, type, direction, amount_micro, inr_paise_snapshot, rate_scaled_snapshot,
          balance_before_micro, balance_after_micro, status, entity_type, entity_id, idempotency_key, description, metadata_json, created_at
        ) VALUES ($1,$2,'gift_card_reserve','debit',$3,$4,$5,$6,$7,'pending','gift_card_order',$8,$9,$10,$11,$12)`,
        [
          generateRefCode('TX'),
          req.user!.id,
          totalDebitMicro.toString(),
          inrPayablePaise.toString(),
          rateScaled.toString(),
          balanceBefore.toString(),
          balanceAfter.toString(),
          orderId,
          `gift_card_reserve:${orderId}`,
          `${card.name} ₹${parsed.data.denominationInr} Gift Card Order (${gcRef})`,
          JSON.stringify({ giftCard: card.name, denominationInr: parsed.data.denominationInr, recipientEmail }),
          ts,
        ],
        client,
      );

      await execute(
        `INSERT INTO admin_notifications (type, title, message, entity_type, entity_id, created_at)
         VALUES ('gift_card_requested', $1, $2, 'gift_card_order', $3, $4)`,
        [
          'New Gift Card Order',
          `${req.user!.email} ordered ${card.name} ₹${parsed.data.denominationInr} (${formatUsdt(totalDebitMicro)} USDT).`,
          orderId,
          ts,
        ],
        client,
      );
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'INSUFFICIENT_BALANCE') {
      res.status(400).json({ error: 'Insufficient available wallet balance for this gift card.' });
      return;
    }
    throw err;
  }

  void sendWithdrawalStatusEmail({
    to: recipientEmail,
    referenceCode: gcRef,
    categoryLabel: `${card.name} Gift Card`,
    amountUsdt: formatUsdt(totalDebitMicro),
    inrPayable: formatInr(inrPayablePaise),
    status: 'pending',
  });

  res.status(201).json({
    message: `Order ${gcRef} placed! Your ${card.name} voucher will appear in your Orders tab after review.`,
    order: {
      id: orderId,
      withdrawalId,
      referenceCode: gcRef,
      brandName: card.name,
      denominationInr: parsed.data.denominationInr,
      totalUsdt: usdtMicroToNumber(totalDebitMicro),
      feeUsdt: usdtMicroToNumber(feeMicro),
      recipientEmail,
      status: 'pending',
    },
  });
});

withdrawalsRouter.get('/', async (req, res) => {
  const rows = await queryAll<{
    id: number;
    reference_code: string;
    category: string;
    amount_micro: string;
    fee_micro: string;
    net_amount_micro: string;
    rate_scaled_snapshot: string;
    inr_paise_gross: string;
    inr_paise_fee: string;
    inr_paise_payable: string;
    account_holder_name: string;
    bank_account_number: string;
    ifsc_code: string;
    upi_id: string;
    status: string;
    payment_reference: string | null;
    rejection_reason: string | null;
    processed_at: string | null;
    created_at: string;
    gc_order_id: number | null;
    gc_ref: string | null;
    denomination_inr: number | null;
    recipient_email: string | null;
    gc_status: string | null;
    gc_fulfilled_at: string | null;
    gc_brand_name: string | null;
    gc_brand_color: string | null;
    gc_code_encrypted: string | null;
    gc_pin_encrypted: string | null;
    gc_expires_on: string | null;
  }>(
    `SELECT w.id, w.reference_code, w.category,
            w.amount_micro::text, w.fee_micro::text, w.net_amount_micro::text,
            w.rate_scaled_snapshot::text, w.inr_paise_gross::text, w.inr_paise_fee::text, w.inr_paise_payable::text,
            w.account_holder_name, w.bank_account_number, w.ifsc_code, w.upi_id,
            w.status, w.payment_reference, w.rejection_reason, w.processed_at, w.created_at,
            gc.id AS gc_order_id, gc.reference_code AS gc_ref, gc.denomination_inr, gc.recipient_email,
            gc.status AS gc_status, gc.fulfilled_at AS gc_fulfilled_at,
            g.name AS gc_brand_name, g.brand_color AS gc_brand_color,
            inv.code_encrypted AS gc_code_encrypted, inv.pin_encrypted AS gc_pin_encrypted, inv.expires_on AS gc_expires_on
     FROM withdrawals w
     LEFT JOIN gift_card_orders gc ON gc.withdrawal_id = w.id
     LEFT JOIN gift_cards g ON g.id = gc.gift_card_id
     LEFT JOIN gift_card_inventory inv ON inv.id = gc.inventory_id
     WHERE w.user_id = $1
     ORDER BY w.id DESC
     LIMIT 100`,
    [req.user!.id],
  );

  res.json({
    withdrawals: rows.map((r) => {
      let voucherCode: string | null = null;
      let voucherPin: string | null = null;
      if (r.gc_status === 'completed' && r.gc_code_encrypted) {
        try { voucherCode = decryptSecret(r.gc_code_encrypted); } catch { voucherCode = null; }
        if (r.gc_pin_encrypted) {
          try { voucherPin = decryptSecret(r.gc_pin_encrypted); } catch { voucherPin = null; }
        }
      }
      return {
        id: r.id,
        referenceCode: r.reference_code,
        category: r.category,
        amountUsdt: usdtMicroToNumber(BigInt(r.amount_micro)),
        amountUsdtFormatted: formatUsdt(BigInt(r.amount_micro)),
        feeUsdt: usdtMicroToNumber(BigInt(r.fee_micro)),
        netUsdt: usdtMicroToNumber(BigInt(r.net_amount_micro)),
        rate: rateScaledToNumber(BigInt(r.rate_scaled_snapshot)),
        inrGross: inrPaiseToNumber(BigInt(r.inr_paise_gross)),
        inrFee: inrPaiseToNumber(BigInt(r.inr_paise_fee)),
        inrPayable: inrPaiseToNumber(BigInt(r.inr_paise_payable)),
        accountHolderName: r.account_holder_name,
        bankAccountNumber: r.bank_account_number ? `••••${r.bank_account_number.slice(-4)}` : '',
        ifscCode: r.ifsc_code,
        upiId: r.upi_id,
        status: r.status,
        paymentReference: r.payment_reference,
        rejectionReason: r.rejection_reason,
        processedAt: r.processed_at,
        createdAt: r.created_at,
        giftCardOrder: r.gc_order_id
          ? {
              id: r.gc_order_id,
              referenceCode: r.gc_ref,
              brandName: r.gc_brand_name,
              brandColor: r.gc_brand_color,
              denominationInr: r.denomination_inr,
              recipientEmail: r.recipient_email,
              status: r.gc_status,
              fulfilledAt: r.gc_fulfilled_at,
              voucherCode,
              voucherPin,
              expiresOn: r.gc_status === 'completed' ? r.gc_expires_on : null,
            }
          : null,
      };
    }),
  });
});
