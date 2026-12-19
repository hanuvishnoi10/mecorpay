export function formatInrAmount(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatUsdtAmount(amount: number, decimals = 2): string {
  const n = Number.isFinite(amount) ? amount : 0;
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: Math.max(decimals, 4),
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatCountdown(deadlineIso: string, nowMs: number): {
  label: string;
  expired: boolean;
  percentRemaining: number;
  totalSeconds: number;
} {
  const deadlineMs = new Date(deadlineIso).getTime();
  const diffMs = deadlineMs - nowMs;
  if (diffMs <= 0) {
    return { label: 'Overdue', expired: true, percentRemaining: 0, totalSeconds: 0 };
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (v: number) => String(v).padStart(2, '0');
  const totalWindowSec = 2 * 3600;
  return {
    label: `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
    expired: false,
    percentRemaining: Math.min(100, Math.max(0, (totalSeconds / totalWindowSec) * 100)),
    totalSeconds,
  };
}

export function humanizeTxType(type: string): string {
  const map: Record<string, string> = {
    deposit_credit: 'USDT Deposit Credited',
    withdrawal_reserve: 'Withdrawal Reserved',
    withdrawal_complete: 'Withdrawal Paid',
    withdrawal_refund: 'Withdrawal Refunded',
    gift_card_reserve: 'Gift Card Order Reserved',
    gift_card_complete: 'Gift Card Delivered',
    gift_card_refund: 'Gift Card Refunded',
    admin_adjustment: 'Admin Adjustment',
  };
  return map[type] || type.replace(/_/g, ' ');
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
}
