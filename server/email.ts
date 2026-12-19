import nodemailer from 'nodemailer';
import { execute, getSetting, nowIso } from './db.js';
import { env } from './env.js';
import { decryptSecret } from './security.js';

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export function getEffectiveSmtpConfig(): SmtpConfig {
  const host = getSetting('smtp_host', env.smtp.host).trim() || env.smtp.host;
  const port = Number(getSetting('smtp_port', String(env.smtp.port)) || env.smtp.port || 587);
  const secureRaw = getSetting('smtp_secure', String(env.smtp.secure));
  const secure = secureRaw === 'true' || secureRaw === '1';
  const user = getSetting('smtp_user', env.smtp.user).trim() || env.smtp.user;
  const from = getSetting('smtp_from', env.smtp.from).trim() || env.smtp.from || 'MecorPay <no-reply@mecorpay.local>';

  let pass = env.smtp.pass;
  const encryptedPass = getSetting('smtp_pass_encrypted', '').trim();
  if (encryptedPass) {
    try {
      pass = decryptSecret(encryptedPass);
    } catch {
      pass = env.smtp.pass;
    }
  }

  return { host, port, secure, user, pass, from };
}

export function isSmtpConfigured(): boolean {
  const cfg = getEffectiveSmtpConfig();
  return Boolean(cfg.host && cfg.port);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapEmailLayout(title: string, bodyHtml: string): string {
  const platformName = escapeHtml(getSetting('platform_name', 'MecorPay'));
  const supportEmail = escapeHtml(getSetting('support_email', 'support@mecorpay.local'));
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
  </head>
  <body style="margin:0;padding:0;background:#F2F4F7;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#F2F4F7;padding:32px 16px;">
      <tr>
        <td align="center">
          <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #D9DFE6;box-shadow:0 8px 30px rgba(20,20,40,0.05);">
            <tr>
              <td style="background:#003366;padding:22px 28px;color:#FFFFFF;">
                <div style="font-size:18px;font-weight:800;letter-spacing:-0.02em;">${platformName}</div>
                <div style="font-size:12px;color:#B8CCE4;margin-top:4px;">Secure USDT Wallet &amp; Withdrawal Platform</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <h1 style="margin:0 0 14px 0;font-size:20px;font-weight:700;color:#111827;">${escapeHtml(title)}</h1>
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px;background:#F9FAFB;border-top:1px solid #D9DFE6;font-size:12px;color:#6B7280;line-height:1.5;">
                Need help? Contact <a href="mailto:${supportEmail}" style="color:#0044AA;text-decoration:none;font-weight:600;">${supportEmail}</a>.<br/>
                This is an automated security notification. Never share your OTP or password with anyone.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export interface EmailSendResult {
  sent: boolean;
  status: 'sent' | 'smtp_not_configured' | 'failed';
  error?: string;
}

export async function sendEmail(params: {
  to: string;
  templateName: string;
  subject: string;
  html: string;
  text: string;
}): Promise<EmailSendResult> {
  const cfg = getEffectiveSmtpConfig();

  if (!cfg.host) {
    await execute(
      `INSERT INTO email_logs (recipient_email, template_name, subject, status, error_message, created_at)
       VALUES ($1, $2, $3, 'smtp_not_configured', 'SMTP_HOST is not configured', $4)`,
      [params.to, params.templateName, params.subject, nowIso()],
    );
    return {
      sent: false,
      status: 'smtp_not_configured',
      error: 'Email service (SMTP) is not configured yet. Configure SMTP in .env or Admin Settings.',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });

    await transporter.sendMail({
      from: cfg.from,
      to: params.to,
      subject: params.subject,
      html: params.html,
      text: params.text,
    });

    await execute(
      `INSERT INTO email_logs (recipient_email, template_name, subject, status, created_at)
       VALUES ($1, $2, $3, 'sent', $4)`,
      [params.to, params.templateName, params.subject, nowIso()],
    );
    return { sent: true, status: 'sent' };
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : 'SMTP delivery error';
    await execute(
      `INSERT INTO email_logs (recipient_email, template_name, subject, status, error_message, created_at)
       VALUES ($1, $2, $3, 'failed', $4, $5)`,
      [params.to, params.templateName, params.subject, message, nowIso()],
    );
    return { sent: false, status: 'failed', error: message };
  }
}

export async function sendOtpEmail(params: {
  to: string;
  purpose: 'email_verify' | 'password_reset' | 'gift_card_withdrawal';
  code: string;
  expiresMinutes: number;
  contextLabel?: string;
}): Promise<EmailSendResult> {
  const titleMap = {
    email_verify: 'Verify Your Email Address',
    password_reset: 'Password Reset Verification Code',
    gift_card_withdrawal: 'Gift Card Withdrawal OTP Verification',
  };
  const title = titleMap[params.purpose];
  const note = params.contextLabel
    ? `<p style="margin:0 0 14px;font-size:14px;color:#374151;line-height:1.6;">${escapeHtml(params.contextLabel)}</p>`
    : '';
  const bodyHtml = `
    ${note}
    <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;">
      Use the one-time verification code below. It expires in <strong>${params.expiresMinutes} minutes</strong>.
    </p>
    <div style="background:#F2F4F7;border:1px solid #E5E7EB;border-radius:12px;padding:18px;text-align:center;margin:18px 0;">
      <span style="font-size:30px;font-weight:800;letter-spacing:0.28em;color:#003366;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(params.code)}</span>
    </div>
    <p style="margin:0;font-size:13px;color:#6B7280;line-height:1.5;">
      If you did not request this code, please ignore this email or review your account security immediately.
    </p>
  `;
  return sendEmail({
    to: params.to,
    templateName: `otp_${params.purpose}`,
    subject: `${title} — ${getSetting('platform_name', 'MecorPay')}`,
    html: wrapEmailLayout(title, bodyHtml),
    text: `${title}\n\nYour verification code is: ${params.code}\nIt expires in ${params.expiresMinutes} minutes.\n`,
  });
}

export async function sendDepositSubmittedEmail(params: {
  to: string;
  referenceCode: string;
  amountUsdt: string;
  network: string;
  txid: string;
  reviewDeadline: string;
}): Promise<EmailSendResult> {
  const html = wrapEmailLayout(
    'Deposit Submitted — Pending Review',
    `
      <p style="margin:0 0 14px;font-size:14px;color:#374151;line-height:1.6;">
        Your deposit has been submitted successfully. Your payment is currently under review. Our team will verify your transaction within approximately 2 hours.
      </p>
      <table width="100%" cellpadding="8" cellspacing="0" style="background:#F2F4F7;border-radius:12px;font-size:13px;margin:16px 0;">
        <tr><td style="color:#6B7280;">Reference</td><td align="right" style="font-weight:700;">${escapeHtml(params.referenceCode)}</td></tr>
        <tr><td style="color:#6B7280;">Amount</td><td align="right" style="font-weight:700;">${escapeHtml(params.amountUsdt)} USDT</td></tr>
        <tr><td style="color:#6B7280;">Network</td><td align="right" style="font-weight:700;">${escapeHtml(params.network)}</td></tr>
        <tr><td style="color:#6B7280;">TXID</td><td align="right" style="font-family:monospace;font-size:11px;word-break:break-all;">${escapeHtml(params.txid)}</td></tr>
        <tr><td style="color:#6B7280;">Estimated Review By</td><td align="right" style="font-weight:600;">${escapeHtml(params.reviewDeadline)}</td></tr>
      </table>
    `,
  );
  return sendEmail({
    to: params.to,
    templateName: 'deposit_submitted',
    subject: `Deposit Pending Review (${params.amountUsdt} USDT)`,
    html,
    text: `Your deposit ${params.referenceCode} of ${params.amountUsdt} USDT (${params.network}) has been submitted and is pending manual review. Estimated review deadline: ${params.reviewDeadline}.`,
  });
}

export async function sendDepositApprovedEmail(params: {
  to: string;
  referenceCode: string;
  amountUsdt: string;
  inrEquivalent: string;
  network: string;
}): Promise<EmailSendResult> {
  const html = wrapEmailLayout(
    'Deposit Approved & Credited',
    `
      <p style="margin:0 0 14px;font-size:14px;color:#065F46;background:#ECFDF5;border:1px solid #A7F3D0;border-radius:10px;padding:12px 14px;">
        Great news! Your USDT deposit has been manually verified on the blockchain and credited to your available balance.
      </p>
      <table width="100%" cellpadding="8" cellspacing="0" style="background:#F2F4F7;border-radius:12px;font-size:13px;margin:16px 0;">
        <tr><td style="color:#6B7280;">Reference</td><td align="right" style="font-weight:700;">${escapeHtml(params.referenceCode)}</td></tr>
        <tr><td style="color:#6B7280;">Credited Amount</td><td align="right" style="font-weight:800;color:#059669;">${escapeHtml(params.amountUsdt)} USDT</td></tr>
        <tr><td style="color:#6B7280;">INR Equivalent</td><td align="right" style="font-weight:700;">₹${escapeHtml(params.inrEquivalent)}</td></tr>
        <tr><td style="color:#6B7280;">Network</td><td align="right" style="font-weight:600;">${escapeHtml(params.network)}</td></tr>
      </table>
    `,
  );
  return sendEmail({
    to: params.to,
    templateName: 'deposit_approved',
    subject: `Deposit Approved: +${params.amountUsdt} USDT`,
    html,
    text: `Your deposit ${params.referenceCode} of ${params.amountUsdt} USDT (≈ ₹${params.inrEquivalent}) on ${params.network} has been approved and credited to your wallet.`,
  });
}

export async function sendDepositRejectedEmail(params: {
  to: string;
  referenceCode: string;
  amountUsdt: string;
  network: string;
  reason: string;
}): Promise<EmailSendResult> {
  const html = wrapEmailLayout(
    'Deposit Declined',
    `
      <p style="margin:0 0 14px;font-size:14px;color:#991B1B;background:#FEF2F2;border:1px solid #FECACA;border-radius:10px;padding:12px 14px;">
        Your deposit submission could not be verified and has been declined. No funds were credited to your wallet.
      </p>
      <table width="100%" cellpadding="8" cellspacing="0" style="background:#F2F4F7;border-radius:12px;font-size:13px;margin:16px 0;">
        <tr><td style="color:#6B7280;">Reference</td><td align="right" style="font-weight:700;">${escapeHtml(params.referenceCode)}</td></tr>
        <tr><td style="color:#6B7280;">Submitted Amount</td><td align="right" style="font-weight:700;">${escapeHtml(params.amountUsdt)} USDT (${escapeHtml(params.network)})</td></tr>
        <tr><td style="color:#6B7280;">Reason</td><td align="right" style="font-weight:600;color:#B91C1C;">${escapeHtml(params.reason)}</td></tr>
      </table>
    `,
  );
  return sendEmail({
    to: params.to,
    templateName: 'deposit_rejected',
    subject: `Deposit Declined (${params.referenceCode})`,
    html,
    text: `Your deposit ${params.referenceCode} of ${params.amountUsdt} USDT (${params.network}) was declined. Reason: ${params.reason}`,
  });
}

export async function sendWithdrawalStatusEmail(params: {
  to: string;
  referenceCode: string;
  categoryLabel: string;
  amountUsdt: string;
  inrPayable: string;
  status: string;
  paymentReference?: string | null;
  reason?: string | null;
}): Promise<EmailSendResult> {
  const extra = params.paymentReference
    ? `<tr><td style="color:#6B7280;">Payment Reference</td><td align="right" style="font-weight:700;">${escapeHtml(params.paymentReference)}</td></tr>`
    : '';
  const reasonRow = params.reason
    ? `<tr><td style="color:#6B7280;">Reason</td><td align="right" style="font-weight:600;color:#B91C1C;">${escapeHtml(params.reason)}</td></tr>`
    : '';
  const html = wrapEmailLayout(
    `Withdrawal Update: ${params.status.toUpperCase()}`,
    `
      <p style="margin:0 0 14px;font-size:14px;color:#374151;line-height:1.6;">
        Your <strong>${escapeHtml(params.categoryLabel)}</strong> withdrawal request status has been updated to <strong>${escapeHtml(params.status.toUpperCase())}</strong>.
      </p>
      <table width="100%" cellpadding="8" cellspacing="0" style="background:#F2F4F7;border-radius:12px;font-size:13px;margin:16px 0;">
        <tr><td style="color:#6B7280;">Reference</td><td align="right" style="font-weight:700;">${escapeHtml(params.referenceCode)}</td></tr>
        <tr><td style="color:#6B7280;">Amount</td><td align="right" style="font-weight:700;">${escapeHtml(params.amountUsdt)} USDT</td></tr>
        <tr><td style="color:#6B7280;">INR Payable</td><td align="right" style="font-weight:700;">₹${escapeHtml(params.inrPayable)}</td></tr>
        ${extra}
        ${reasonRow}
      </table>
    `,
  );
  return sendEmail({
    to: params.to,
    templateName: 'withdrawal_status',
    subject: `Withdrawal ${params.status.toUpperCase()} — ${params.referenceCode}`,
    html,
    text: `Your ${params.categoryLabel} withdrawal (${params.referenceCode}) of ${params.amountUsdt} USDT (₹${params.inrPayable}) is now ${params.status}.${params.paymentReference ? ` Ref: ${params.paymentReference}` : ''}${params.reason ? ` Reason: ${params.reason}` : ''}`,
  });
}

export async function sendGiftCardDeliveryEmail(params: {
  to: string;
  referenceCode: string;
  brandName: string;
  denominationInr: number;
  code: string;
  pin?: string | null;
  expiresOn?: string | null;
}): Promise<EmailSendResult> {
  const pinRow = params.pin
    ? `<div style="margin-top:8px;font-size:13px;color:#374151;">PIN: <strong style="font-family:monospace;font-size:15px;">${escapeHtml(params.pin)}</strong></div>`
    : '';
  const expiryRow = params.expiresOn
    ? `<div style="margin-top:6px;font-size:12px;color:#6B7280;">Valid until: ${escapeHtml(params.expiresOn)}</div>`
    : '';
  const html = wrapEmailLayout(
    `Your ${params.brandName} Gift Card is Ready`,
    `
      <p style="margin:0 0 14px;font-size:14px;color:#374151;line-height:1.6;">
        Your gift card order <strong>${escapeHtml(params.referenceCode)}</strong> has been fulfilled and delivered to your verified email address.
      </p>
      <div style="background:linear-gradient(135deg,#003366,#0044AA);color:#FFFFFF;border-radius:14px;padding:18px 20px;margin:16px 0;">
        <div style="font-size:12px;color:#B8CCE4;text-transform:uppercase;letter-spacing:0.06em;">${escapeHtml(params.brandName)}</div>
        <div style="font-size:26px;font-weight:800;margin-top:4px;">₹${params.denominationInr.toLocaleString('en-IN')}</div>
      </div>
      <div style="background:#F2F4F7;border:1px dashed #9CA3AF;border-radius:12px;padding:16px;text-align:center;">
        <div style="font-size:11px;color:#6B7280;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:6px;">Gift Card Voucher Code</div>
        <div style="font-size:20px;font-weight:800;letter-spacing:0.12em;color:#111827;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(params.code)}</div>
        ${pinRow}
        ${expiryRow}
      </div>
      <p style="margin:16px 0 0;font-size:12px;color:#6B7280;">
        Please redeem promptly and keep this voucher code confidential. Do not forward this email.
      </p>
    `,
  );
  return sendEmail({
    to: params.to,
    templateName: 'gift_card_delivery',
    subject: `Your ₹${params.denominationInr} ${params.brandName} Gift Card (${params.referenceCode})`,
    html,
    text: `Your ${params.brandName} Gift Card (₹${params.denominationInr}) for order ${params.referenceCode} is ready.\nCode: ${params.code}${params.pin ? `\nPIN: ${params.pin}` : ''}${params.expiresOn ? `\nExpires: ${params.expiresOn}` : ''}`,
  });
}

export async function sendLoginSecurityAlertEmail(params: {
  to: string;
  ipAddress: string;
  timestamp: string;
}): Promise<EmailSendResult> {
  const html = wrapEmailLayout(
    'New Sign-In Detected',
    `
      <p style="margin:0 0 12px;font-size:14px;color:#374151;line-height:1.6;">
        A new login occurred on your account. If this was you, no action is needed.
      </p>
      <table width="100%" cellpadding="8" cellspacing="0" style="background:#F2F4F7;border-radius:12px;font-size:13px;">
        <tr><td style="color:#6B7280;">Time</td><td align="right" style="font-weight:600;">${escapeHtml(params.timestamp)}</td></tr>
        <tr><td style="color:#6B7280;">IP Address</td><td align="right" style="font-family:monospace;">${escapeHtml(params.ipAddress)}</td></tr>
      </table>
    `,
  );
  return sendEmail({
    to: params.to,
    templateName: 'login_alert',
    subject: `New Sign-In Alert — ${getSetting('platform_name', 'MecorPay')}`,
    html,
    text: `New sign-in detected at ${params.timestamp} from IP ${params.ipAddress}.`,
  });
}
