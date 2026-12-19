/**
 * Exact fixed-point decimal arithmetic using BigInt.
 * Zero floating-point rounding drift for financial amounts!
 *
 * - USDT amounts are stored in micro-USDT (1 USDT = 1_000_000 micro-USDT, 6 decimals).
 * - USD->INR rate is stored scaled by 10_000 (140.0000 = 1_400_000).
 * - INR amounts are stored in paise (1 INR = 100 paise, 2 decimals).
 * - Fee percent is stored in basis points (1% = 100 bps, 100% = 10_000 bps).
 */

export const USDT_SCALE = 1_000_000n;
export const RATE_SCALE = 10_000n;
export const INR_SCALE = 100n;
export const BPS_SCALE = 10_000n;

export function parseDecimalToScaled(input: string | number, decimals: number): bigint {
  const str = String(input).trim();
  if (!/^\d+(\.\d+)?$/.test(str)) {
    throw new Error('Invalid positive decimal amount');
  }
  const [intPart, fracPart = ''] = str.split('.');
  if (fracPart.length > decimals) {
    throw new Error(`Amount cannot have more than ${decimals} decimal places`);
  }
  const paddedFrac = fracPart.padEnd(decimals, '0');
  const scale = 10n ** BigInt(decimals);
  return BigInt(intPart) * scale + BigInt(paddedFrac || '0');
}

export function formatScaled(value: bigint | number, decimals: number, maxDisplayDecimals = decimals): string {
  const big = typeof value === 'bigint' ? value : BigInt(Math.trunc(value));
  const negative = big < 0n;
  const abs = negative ? -big : big;
  const scale = 10n ** BigInt(decimals);
  const intPart = abs / scale;
  let fracPart = (abs % scale).toString().padStart(decimals, '0');
  if (maxDisplayDecimals < decimals) {
    fracPart = fracPart.slice(0, maxDisplayDecimals);
  }
  if (maxDisplayDecimals === 0) {
    return `${negative ? '-' : ''}${intPart}`;
  }
  return `${negative ? '-' : ''}${intPart}.${fracPart}`;
}

export function formatUsdt(micro: bigint | number, displayDecimals = 2): string {
  const full = formatScaled(micro, 6, 6);
  const negative = full.startsWith('-');
  const unsigned = negative ? full.slice(1) : full;
  const [i, f] = unsigned.split('.');
  const trimmed = f.replace(/0+$/, '');
  const finalFrac = trimmed.length > displayDecimals ? trimmed.slice(0, 6) : f.slice(0, displayDecimals);
  return `${negative ? '-' : ''}${i}.${finalFrac}`;
}

export function formatInr(paise: bigint | number): string {
  return formatScaled(paise, 2, 2);
}

/**
 * Convert micro-USDT (1e6) to INR paise (1e2) using scaled rate (1e4).
 * Rounds half-up deterministically.
 * Formula: (micro * rateScaled * 100) / (1_000_000 * 10_000) = (micro * rateScaled) / 100_000_000
 */
export function usdtMicroToInrPaise(micro: bigint, rateScaled: bigint): bigint {
  const numerator = micro * rateScaled;
  const divisor = 100_000_000n;
  return (numerator + divisor / 2n) / divisor;
}

/**
 * Convert INR paise (1e2) to micro-USDT (1e6) using scaled rate (1e4).
 * Rounds half-up deterministically.
 * Formula: (paise * 100_000_000) / rateScaled
 */
export function inrPaiseToUsdtMicro(paise: bigint, rateScaled: bigint): bigint {
  if (rateScaled <= 0n) throw new Error('Invalid conversion rate');
  const numerator = paise * 100_000_000n;
  return (numerator + rateScaled / 2n) / rateScaled;
}

/**
 * Apply basis-point fee (e.g., 150 bps = 1.50%).
 */
export function computeBpsFee(amountScaled: bigint, feeBps: bigint): bigint {
  if (feeBps <= 0n) return 0n;
  return (amountScaled * feeBps + BPS_SCALE / 2n) / BPS_SCALE;
}

export function parseUsdtToMicro(input: string | number): bigint {
  return parseDecimalToScaled(input, 6);
}

export function parseRateToScaled(input: string | number): bigint {
  return parseDecimalToScaled(input, 4);
}

export function parseInrToPaise(input: string | number): bigint {
  return parseDecimalToScaled(input, 2);
}

export function usdtMicroToNumber(micro: bigint | number): number {
  return Number(formatScaled(micro, 6, 6));
}

export function inrPaiseToNumber(paise: bigint | number): number {
  return Number(formatScaled(paise, 2, 2));
}

export function rateScaledToNumber(rateScaled: bigint | number): number {
  return Number(formatScaled(rateScaled, 4, 4));
}
