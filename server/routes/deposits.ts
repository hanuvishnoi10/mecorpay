import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import {
  execute,
  generateRefCode,
  getSetting,
  getStoredFile,
  nowIso,
  queryAll,
  queryOne,
  runInTransaction,
  saveStoredFile,
} from '../db.js';
import { requireUser } from '../auth.js';
import {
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
import { sendDepositSubmittedEmail } from '../email.js';
import { scanOverdueDeposits } from '../scheduler.js';

export const depositsRouter = Router();

depositsRouter.use(requireUser);

const submitLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many deposit submissions. Please wait a few minutes.' },
});

const allowedProofMimes = new Set(['image/png', 'image/jpeg', 'image/webp']);
const uploadProof = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!allowedProofMimes.has(file.mimetype)) {
      cb(new Error('Only PNG, JPEG, or WebP screenshots are allowed.'));
      return;
    }
    cb(null, true);
  },
});

export const NETWORK_META = {
  BEP20: {
    name: 'BNB Smart Chain (BEP20)',
    shortName: 'BEP20',
    token: 'USDT',
    confirmations: '15 confirmations (~1 min)',
    warning:
      'Send ONLY USDT over the BNB Smart Chain (BEP20) network. Sending tokens over TRC20, ERC20, or any other network may result in permanent loss.',
    explorerTxUrl: (txid: string) => `https://bscscan.com/tx/${encodeURIComponent(txid)}`,
  },
  TRC20: {
    name: 'TRON Network (TRC20)',
    shortName: 'TRC20',
    token: 'USDT',
    confirmations: '19 confirmations (~1 min)',
    warning:
      'Send ONLY USDT over the TRON (TRC20) network. Verify the address starts with "T" before sending. Wrong-network transfers cannot be recovered.',
    explorerTxUrl: (txid: string) => `https://tronscan.org/#/transaction/${encodeURIComponent(txid)}`,
  },
  ERC20: {
    name: 'Ethereum Network (ERC20)',
    shortName: 'ERC20',
    token: 'USDT',
    confirmations: '12 confirmations (~3 min)',
    warning:
      'Send ONLY USDT over the Ethereum (ERC20) network. Network gas fees are higher on Ethereum; double-check the address starts with "0x".',
    explorerTxUrl: (txid: string) => `https://etherscan.io/tx/${encodeURIComponent(txid)}`,
  },
} as const;

export type SupportedNetwork = keyof typeof NETWORK_META;

depositsRouter.get('/config', (_req, res) => {
  const rateScaled = parseRateToScaled(getSetting('usd_inr_rate', '140.00'));
  const reviewWindowMinutes = Number(getSetting('review_window_minutes', '120'));
  const networks = (['BEP20', 'TRC20', 'ERC20'] as SupportedNetwork[]).map((code) => ({
    code,
    ...NETWORK_META[code],
    explorerBase:
      code === 'BEP20'
        ? 'https://bscscan.com/tx/'
        : code === 'TRC20'
          ? 'https://tronscan.org/#/transaction/'
          : 'https://etherscan.io/tx/',
    walletAddress: getSetting(`usdt_${code.toLowerCase()}_address`, '').trim(),
    minDepositUsdt: Number(getSetting(`min_deposit_${code.toLowerCase()}_usdt`, '10.00')),
    instructions: [
      `Copy the ${code} USDT deposit address or scan the QR code from your wallet/exchange.`,
      `Send at least ${getSetting(`min_deposit_${code.toLowerCase()}_usdt`, '10.00')} USDT strictly on the ${NETWORK_META[code].name} network.`,
      'After broadcast, copy your Transaction Hash (TXID) and submit the deposit form below.',
      `Our verification team manually reviews every deposit within approximately ${Math.round(reviewWindowMinutes / 60)} hours.`,
    ],
  }));

  res.json({
    currency: 'USDT',
    usdToInrRate: rateScaledToNumber(rateScaled),
    reviewWindowMinutes,
    networks: networks.map(({ explorerTxUrl: _fn, ...rest }) => rest),
  });
});

const submitSchema = z.object({
  network: z.enum(['BEP20', 'TRC20', 'ERC20']),
  amountUsdt: z.string().trim().min(1, 'Enter deposit amount'),
  txid: z
    .string()
    .trim()
    .min(16, 'Enter a valid blockchain transaction hash (TXID)')
    .max(128, 'TXID is too long')
    .regex(/^[A-Za-z0-9x_-]+$/, 'TXID contains invalid characters'),
});

depositsRouter.post(
  '/submit',
  submitLimiter,
  (req, res, next) => {
    uploadProof.single('screenshot')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Invalid screenshot upload.' });
        return;
      }
      next();
    });
  },
  async (req, res) => {
    const parsed = submitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid deposit submission.' });
      return;
    }

    const { network, amountUsdt, txid } = parsed.data;
    const walletAddress = getSetting(`usdt_${network.toLowerCase()}_address`, '').trim();
    if (!walletAddress) {
      res.status(503).json({
        error: `Deposits on ${network} are temporarily unavailable because no deposit wallet address is configured.`,
      });
      return;
    }

    let amountMicro: bigint;
    let minMicro: bigint;
    let rateScaled: bigint;
    try {
      amountMicro = parseUsdtToMicro(amountUsdt);
      minMicro = parseUsdtToMicro(getSetting(`min_deposit_${network.toLowerCase()}_usdt`, '10.00'));
      rateScaled = parseRateToScaled(getSetting('usd_inr_rate', '140.00'));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid amount format.' });
      return;
    }

    if (amountMicro <= 0n) {
      res.status(400).json({ error: 'Deposit amount must be greater than zero.' });
      return;
    }
    if (amountMicro < minMicro) {
      res.status(400).json({ error: `Minimum deposit on ${network} is ${formatUsdt(minMicro)} USDT.` });
      return;
    }

    const existingTx = await queryOne('SELECT id FROM deposits WHERE LOWER(txid) = LOWER($1)', [txid]);
    if (existingTx) {
      res.status(409).json({ error: 'This transaction hash (TXID) has already been submitted.' });
      return;
    }

    const inrPaiseEstimate = usdtMicroToInrPaise(amountMicro, rateScaled);
    const reviewWindowMinutes = Math.max(1, Number(getSetting('review_window_minutes', '120')));
    const submittedAtDate = new Date();
    const submittedAt = submittedAtDate.toISOString();
    const reviewDeadlineAt = new Date(submittedAtDate.getTime() + reviewWindowMinutes * 60_000).toISOString();
    const referenceCode = generateRefCode('DEP');

    let screenshotKey: string | null = null;
    if (req.file) {
      const ext = req.file.mimetype === 'image/png' ? 'png' : req.file.mimetype === 'image/webp' ? 'webp' : 'jpg';
      screenshotKey = `proof:${crypto.randomUUID()}.${ext}`;
      await saveStoredFile(screenshotKey, req.file.mimetype, req.file.buffer);
    }

    let depositId = 0;
    try {
      await runInTransaction(async (client) => {
        const row = await queryOne<{ id: number }>(
          `INSERT INTO deposits (
            reference_code, user_id, network, wallet_address_used, amount_micro, inr_paise_estimate,
            rate_scaled_at_submit, txid, screenshot_path, status, submitted_at, review_deadline_at, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending_review',$10,$11,$10,$10)
          RETURNING id`,
          [
            referenceCode,
            req.user!.id,
            network,
            walletAddress,
            amountMicro.toString(),
            inrPaiseEstimate.toString(),
            rateScaled.toString(),
            txid,
            screenshotKey,
            submittedAt,
            reviewDeadlineAt,
          ],
          client,
        );
        depositId = row!.id;

        await execute(
          `INSERT INTO admin_notifications (type, title, message, entity_type, entity_id, created_at)
           VALUES ('deposit_submitted', $1, $2, 'deposit', $3, $4)`,
          [
            'New USDT Deposit Pending Review',
            `${req.user!.email} submitted ${formatUsdt(amountMicro)} USDT (${network}) — TXID ${txid.slice(0, 12)}...`,
            depositId,
            submittedAt,
          ],
          client,
        );
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === '23505') {
        res.status(409).json({ error: 'This transaction hash (TXID) has already been submitted.' });
        return;
      }
      throw err;
    }

    void sendDepositSubmittedEmail({
      to: req.user!.email,
      referenceCode,
      amountUsdt: formatUsdt(amountMicro),
      network,
      txid,
      reviewDeadline: reviewDeadlineAt,
    });

    res.status(201).json({
      message:
        'Your deposit has been submitted successfully. Your payment is currently under review. Our team will verify your transaction within approximately 2 hours.',
      deposit: {
        id: depositId,
        referenceCode,
        network,
        walletAddressUsed: walletAddress,
        amountUsdt: usdtMicroToNumber(amountMicro),
        amountUsdtFormatted: formatUsdt(amountMicro),
        inrEstimate: inrPaiseToNumber(inrPaiseEstimate),
        inrEstimateFormatted: formatInr(inrPaiseEstimate),
        rateAtSubmit: rateScaledToNumber(rateScaled),
        txid,
        hasScreenshot: Boolean(screenshotKey),
        screenshotUrl: screenshotKey ? `/api/deposits/${depositId}/proof` : null,
        status: 'pending_review',
        submittedAt,
        reviewDeadlineAt,
        explorerUrl: NETWORK_META[network].explorerTxUrl(txid),
      },
    });
  },
);

depositsRouter.get('/', async (req, res) => {
  await scanOverdueDeposits();
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const clauses = ['user_id = $1'];
  const params: unknown[] = [req.user!.id];

  if (statusFilter && statusFilter !== 'all') {
    clauses.push('status = $2');
    params.push(statusFilter);
  }

  const rows = await queryAll<{
    id: number;
    reference_code: string;
    network: SupportedNetwork;
    wallet_address_used: string;
    amount_micro: string;
    inr_paise_estimate: string;
    rate_scaled_at_submit: string;
    txid: string;
    screenshot_path: string | null;
    status: string;
    submitted_at: string;
    review_deadline_at: string;
    approved_at: string | null;
    rejected_at: string | null;
    rejection_reason: string | null;
  }>(
    `SELECT id, reference_code, network, wallet_address_used,
            amount_micro::text, inr_paise_estimate::text, rate_scaled_at_submit::text,
            txid, screenshot_path, status, submitted_at, review_deadline_at,
            approved_at, rejected_at, rejection_reason
     FROM deposits
     WHERE ${clauses.join(' AND ')}
     ORDER BY id DESC
     LIMIT 100`,
    params,
  );

  res.json({
    deposits: rows.map((d) => ({
      id: d.id,
      referenceCode: d.reference_code,
      network: d.network,
      walletAddressUsed: d.wallet_address_used,
      amountUsdt: usdtMicroToNumber(BigInt(d.amount_micro)),
      amountUsdtFormatted: formatUsdt(BigInt(d.amount_micro)),
      inrEstimate: inrPaiseToNumber(BigInt(d.inr_paise_estimate)),
      inrEstimateFormatted: formatInr(BigInt(d.inr_paise_estimate)),
      rateAtSubmit: rateScaledToNumber(BigInt(d.rate_scaled_at_submit)),
      txid: d.txid,
      hasScreenshot: Boolean(d.screenshot_path),
      screenshotUrl: d.screenshot_path ? `/api/deposits/${d.id}/proof` : null,
      status: d.status,
      submittedAt: d.submitted_at,
      reviewDeadlineAt: d.review_deadline_at,
      approvedAt: d.approved_at,
      rejectedAt: d.rejected_at,
      rejectionReason: d.rejection_reason,
      explorerUrl: NETWORK_META[d.network]?.explorerTxUrl(d.txid) || '',
    })),
  });
});

depositsRouter.get('/:id/proof', async (req, res) => {
  const id = Number(req.params.id);
  const row = await queryOne<{ user_id: number; screenshot_path: string | null }>(
    'SELECT user_id, screenshot_path FROM deposits WHERE id = $1',
    [id],
  );
  if (!row || row.user_id !== req.user!.id || !row.screenshot_path) {
    res.status(404).json({ error: 'Proof image not found.' });
    return;
  }
  const file = await getStoredFile(row.screenshot_path);
  if (!file) {
    res.status(404).json({ error: 'Proof file missing.' });
    return;
  }
  res.setHeader('Content-Type', file.mime_type);
  res.send(file.data);
});

// ======================== INR DEPOSITS (UPI / BANK) ========================
depositsRouter.get('/inr/config', (_req, res) => {
  const rateScaled = parseRateToScaled(getSetting('usd_inr_rate', '140.00'));
  const reviewWindowMinutes = Number(getSetting('review_window_minutes', '120'));
  const upiId = getSetting('inr_upi_id', '').trim();
  const upiName = getSetting('inr_upi_name', 'MecorPay').trim();
  const bankHolder = getSetting('inr_bank_holder', '').trim();
  const bankName = getSetting('inr_bank_name', '').trim();
  const bankAccount = getSetting('inr_bank_account', '').trim();
  const bankIfsc = getSetting('inr_bank_ifsc', '').trim();
  const minDepositInr = Number(getSetting('min_deposit_inr', '100.00'));

  res.json({
    currency: 'INR',
    usdToInrRate: rateScaledToNumber(rateScaled),
    reviewWindowMinutes,
    minDepositInr,
    upi: { configured: Boolean(upiId), upiId, payeeName: upiName },
    bank: {
      configured: Boolean(bankAccount && bankIfsc),
      accountHolder: bankHolder,
      bankName,
      accountNumber: bankAccount,
      ifscCode: bankIfsc,
    },
  });
});

const inrSubmitSchema = z.object({
  method: z.enum(['UPI', 'BANK']),
  amountInr: z.string().trim().min(1, 'Enter deposit amount in INR'),
  utrNumber: z
    .string()
    .trim()
    .min(6, 'Enter a valid UTR / Reference number (minimum 6 characters)')
    .max(64, 'UTR / Reference number is too long')
    .regex(/^[A-Za-z0-9\-_]+$/, 'UTR / Reference number contains invalid characters'),
});

depositsRouter.post(
  '/inr/submit',
  submitLimiter,
  (req, res, next) => {
    uploadProof.single('screenshot')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err.message || 'Invalid screenshot upload.' });
        return;
      }
      next();
    });
  },
  async (req, res) => {
    const parsed = inrSubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid INR deposit submission.' });
      return;
    }

    const { method, amountInr, utrNumber } = parsed.data;
    const destinationUsed =
      method === 'UPI'
        ? getSetting('inr_upi_id', '').trim()
        : `${getSetting('inr_bank_account', '').trim()} / ${getSetting('inr_bank_ifsc', '').trim()}`.replace(/^ \/ $/, '');

    if (!destinationUsed) {
      res.status(503).json({
        error: `${method} INR deposits are not configured yet. Please contact support.`,
      });
      return;
    }

    let amountInrPaise: bigint;
    let minInrPaise: bigint;
    let rateScaled: bigint;
    try {
      amountInrPaise = parseInrToPaise(amountInr);
      minInrPaise = parseInrToPaise(getSetting('min_deposit_inr', '100.00'));
      rateScaled = parseRateToScaled(getSetting('usd_inr_rate', '140.00'));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid INR amount format.' });
      return;
    }

    if (amountInrPaise < minInrPaise) {
      res.status(400).json({ error: `Minimum INR deposit is ₹${formatInr(minInrPaise)}.` });
      return;
    }

    const amountMicro = inrPaiseToUsdtMicro(amountInrPaise, rateScaled);
    if (amountMicro <= 0n) {
      res.status(400).json({ error: 'Amount is too small to convert.' });
      return;
    }

    const existingUtr = await queryOne('SELECT id FROM inr_deposits WHERE LOWER(utr_number) = LOWER($1)', [utrNumber]);
    if (existingUtr) {
      res.status(409).json({ error: 'This UTR / Reference number has already been submitted.' });
      return;
    }

    const reviewWindowMinutes = Math.max(1, Number(getSetting('review_window_minutes', '120')));
    const submittedAtDate = new Date();
    const submittedAt = submittedAtDate.toISOString();
    const reviewDeadlineAt = new Date(submittedAtDate.getTime() + reviewWindowMinutes * 60_000).toISOString();
    const referenceCode = generateRefCode('INR');

    let screenshotKey: string | null = null;
    if (req.file) {
      const ext = req.file.mimetype === 'image/png' ? 'png' : req.file.mimetype === 'image/webp' ? 'webp' : 'jpg';
      screenshotKey = `proof:${crypto.randomUUID()}.${ext}`;
      await saveStoredFile(screenshotKey, req.file.mimetype, req.file.buffer);
    }

    let depositId = 0;
    try {
      await runInTransaction(async (client) => {
        const row = await queryOne<{ id: number }>(
          `INSERT INTO inr_deposits (
            reference_code, user_id, method, amount_inr_paise, amount_micro,
            rate_scaled_at_submit, utr_number, payment_destination_used, screenshot_path,
            status, submitted_at, review_deadline_at, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending_review',$10,$11,$10,$10)
          RETURNING id`,
          [
            referenceCode,
            req.user!.id,
            method,
            amountInrPaise.toString(),
            amountMicro.toString(),
            rateScaled.toString(),
            utrNumber,
            destinationUsed,
            screenshotKey,
            submittedAt,
            reviewDeadlineAt,
          ],
          client,
        );
        depositId = row!.id;

        await execute(
          `INSERT INTO admin_notifications (type, title, message, entity_type, entity_id, created_at)
           VALUES ('inr_deposit_submitted', $1, $2, 'inr_deposit', $3, $4)`,
          [
            'New INR Deposit Pending Review',
            `${req.user!.email} submitted ₹${formatInr(amountInrPaise)} (${method}, ≈ ${formatUsdt(amountMicro)} USDT) — UTR ${utrNumber}.`,
            depositId,
            nowIso(),
          ],
          client,
        );
      });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === '23505') {
        res.status(409).json({ error: 'This UTR / Reference number has already been submitted.' });
        return;
      }
      throw err;
    }

    void sendDepositSubmittedEmail({
      to: req.user!.email,
      referenceCode,
      amountUsdt: formatUsdt(amountMicro),
      network: `INR ${method}`,
      txid: utrNumber,
      reviewDeadline: reviewDeadlineAt,
    });

    res.status(201).json({
      message:
        'Your INR deposit has been submitted successfully. Our team will verify your payment within approximately 2 hours and credit your wallet.',
      deposit: {
        id: depositId,
        referenceCode,
        method,
        amountInr: inrPaiseToNumber(amountInrPaise),
        amountInrFormatted: formatInr(amountInrPaise),
        amountUsdt: usdtMicroToNumber(amountMicro),
        amountUsdtFormatted: formatUsdt(amountMicro),
        rateAtSubmit: rateScaledToNumber(rateScaled),
        utrNumber,
        paymentDestinationUsed: destinationUsed,
        hasScreenshot: Boolean(screenshotKey),
        screenshotUrl: screenshotKey ? `/api/deposits/inr/${depositId}/proof` : null,
        status: 'pending_review',
        submittedAt,
        reviewDeadlineAt,
      },
    });
  },
);

depositsRouter.get('/inr', async (req, res) => {
  await scanOverdueDeposits();
  const rows = await queryAll<{
    id: number;
    reference_code: string;
    method: 'UPI' | 'BANK';
    amount_inr_paise: string;
    amount_micro: string;
    rate_scaled_at_submit: string;
    utr_number: string;
    payment_destination_used: string;
    screenshot_path: string | null;
    status: string;
    submitted_at: string;
    review_deadline_at: string;
    approved_at: string | null;
    rejected_at: string | null;
    rejection_reason: string | null;
  }>(
    `SELECT id, reference_code, method, amount_inr_paise::text, amount_micro::text, rate_scaled_at_submit::text,
            utr_number, payment_destination_used, screenshot_path, status, submitted_at, review_deadline_at,
            approved_at, rejected_at, rejection_reason
     FROM inr_deposits
     WHERE user_id = $1
     ORDER BY id DESC
     LIMIT 100`,
    [req.user!.id],
  );

  res.json({
    deposits: rows.map((d) => ({
      id: d.id,
      referenceCode: d.reference_code,
      method: d.method,
      amountInr: inrPaiseToNumber(BigInt(d.amount_inr_paise)),
      amountInrFormatted: formatInr(BigInt(d.amount_inr_paise)),
      amountUsdt: usdtMicroToNumber(BigInt(d.amount_micro)),
      amountUsdtFormatted: formatUsdt(BigInt(d.amount_micro)),
      rateAtSubmit: rateScaledToNumber(BigInt(d.rate_scaled_at_submit)),
      utrNumber: d.utr_number,
      paymentDestinationUsed: d.payment_destination_used,
      hasScreenshot: Boolean(d.screenshot_path),
      screenshotUrl: d.screenshot_path ? `/api/deposits/inr/${d.id}/proof` : null,
      status: d.status,
      submittedAt: d.submitted_at,
      reviewDeadlineAt: d.review_deadline_at,
      approvedAt: d.approved_at,
      rejectedAt: d.rejected_at,
      rejectionReason: d.rejection_reason,
    })),
  });
});

depositsRouter.get('/inr/:id/proof', async (req, res) => {
  const id = Number(req.params.id);
  const row = await queryOne<{ user_id: number; screenshot_path: string | null }>(
    'SELECT user_id, screenshot_path FROM inr_deposits WHERE id = $1',
    [id],
  );
  if (!row || row.user_id !== req.user!.id || !row.screenshot_path) {
    res.status(404).json({ error: 'Proof image not found.' });
    return;
  }
  const file = await getStoredFile(row.screenshot_path);
  if (!file) {
    res.status(404).json({ error: 'Proof file missing.' });
    return;
  }
  res.setHeader('Content-Type', file.mime_type);
  res.send(file.data);
});
