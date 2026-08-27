/**
 * Money is bigint paise everywhere internally and is converted only at the display
 * boundary (Rules.md §3). No floating-point arithmetic appears in this module.
 *
 * Formatting follows Design.md §3: Indian digit grouping, no decimals at or above
 * ₹1,000, and lakh/crore abbreviation reserved for metric tiles.
 */

const PAISE_PER_RUPEE = 100n;
const DECIMAL_THRESHOLD_RUPEES = 1_000n;
const PAISE_PER_LAKH = 10_000_000n; // ₹1,00,000
const PAISE_PER_CRORE = 1_000_000_000n; // ₹1,00,00,000

export const RUPEE = '₹';

export function rupeesToPaise(rupees: bigint): bigint {
  return rupees * PAISE_PER_RUPEE;
}

export function paiseToWholeRupees(paise: bigint): bigint {
  return paise / PAISE_PER_RUPEE;
}

/**
 * Indian digit grouping: the final three digits, then groups of two.
 * 284500 -> "2,84,500"
 */
export function groupIndianDigits(digits: string): string {
  if (digits.length <= 3) return digits;
  const head = digits.slice(0, -3);
  const tail = digits.slice(-3);
  const groupedHead = head.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedHead},${tail}`;
}

function splitSign(paise: bigint): { negative: boolean; magnitude: bigint } {
  return paise < 0n ? { negative: true, magnitude: -paise } : { negative: false, magnitude: paise };
}

/**
 * Full-precision display used in tables and detail views.
 * Sub-₹1,000 amounts keep their paise; larger amounts truncate to whole rupees so a
 * column of figures stays scannable at a glance.
 */
export function formatPaise(paise: bigint): string {
  const { negative, magnitude } = splitSign(paise);
  const rupees = magnitude / PAISE_PER_RUPEE;
  const remainder = magnitude % PAISE_PER_RUPEE;

  const showDecimals = remainder !== 0n && rupees < DECIMAL_THRESHOLD_RUPEES;
  const body = showDecimals
    ? `${groupIndianDigits(rupees.toString())}.${remainder.toString().padStart(2, '0')}`
    : groupIndianDigits(rupees.toString());

  return `${negative ? '-' : ''}${RUPEE}${body}`;
}

/** One decimal place, computed with integer maths so no float ever touches currency. */
function oneDecimal(magnitude: bigint, unit: bigint): string {
  const tenths = (magnitude * 10n) / unit;
  const whole = tenths / 10n;
  const fraction = tenths % 10n;
  return fraction === 0n ? whole.toString() : `${whole}.${fraction}`;
}

/**
 * Abbreviated display for metric tiles only (Design.md §3): ₹2.8L, ₹1.4Cr.
 * Tables never abbreviate.
 */
export function formatPaiseCompact(paise: bigint): string {
  const { negative, magnitude } = splitSign(paise);
  const sign = negative ? '-' : '';

  if (magnitude >= PAISE_PER_CRORE) {
    return `${sign}${RUPEE}${oneDecimal(magnitude, PAISE_PER_CRORE)}Cr`;
  }
  if (magnitude >= PAISE_PER_LAKH) {
    return `${sign}${RUPEE}${oneDecimal(magnitude, PAISE_PER_LAKH)}L`;
  }
  return formatPaise(paise);
}

/** Parses a rupee string such as "2,84,500.25" into paise. Rejects anything else. */
export function parseRupeesToPaise(input: string): bigint {
  const cleaned = input.replace(/[,\s₹]/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`Not a valid rupee amount: ${input}`);
  }
  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [whole = '0', fraction = ''] = unsigned.split('.');
  const paise = BigInt(whole) * PAISE_PER_RUPEE + BigInt(fraction.padEnd(2, '0'));
  return negative ? -paise : paise;
}
