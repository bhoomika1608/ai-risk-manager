/**
 * Display formatting only (Design.md §3). Presentation lives here; nothing in this
 * module decides anything about risk.
 *
 * Uses Intl rather than a date library: the product needs three fixed formats, which
 * Rules.md §13 says is not worth a dependency.
 */

const DISPLAY_TIME_ZONE = 'Asia/Kolkata';
const LOCALE = 'en-IN';

const listDateFormatter = new Intl.DateTimeFormat(LOCALE, {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: DISPLAY_TIME_ZONE,
});

const dayFormatter = new Intl.DateTimeFormat(LOCALE, {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: DISPLAY_TIME_ZONE,
});

/** "22 Aug, 14:32 IST" — the list and table timestamp. */
export function formatTimestamp(value: Date): string {
  return `${listDateFormatter.format(value).replace(/,?\s+/, ' ')} IST`;
}

/** "22 Aug 2026" — used where a time of day adds nothing. */
export function formatDay(value: Date): string {
  return dayFormatter.format(value);
}

/** Full ISO, shown on hover so an operator can always recover the exact instant. */
export function formatIsoTitle(value: Date): string {
  return value.toISOString();
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat(LOCALE).format(value);
}

export function formatPercent(value: number, fractionDigits = 1): string {
  return `${value.toFixed(fractionDigits)}%`;
}

export type DeltaDirection = 'WORSE' | 'BETTER' | 'FLAT';

/** Deltas are flat within ±2% (Design.md §2.7); a risk product treats "up" as worse. */
const FLAT_BAND_PERCENT = 2;

export function deltaDirection(percentChange: number): DeltaDirection {
  if (Math.abs(percentChange) < FLAT_BAND_PERCENT) return 'FLAT';
  return percentChange > 0 ? 'WORSE' : 'BETTER';
}

const DELTA_GLYPH: Record<DeltaDirection, string> = {
  WORSE: '▲',
  BETTER: '▼',
  FLAT: '—',
};

/** "▲ 18%" — always rendered beside an explicit comparison label, never alone. */
export function formatDelta(percentChange: number, fractionDigits = 1): string {
  const direction = deltaDirection(percentChange);
  const magnitude = Math.abs(percentChange).toFixed(fractionDigits);
  return `${DELTA_GLYPH[direction]} ${magnitude}%`;
}

const ID_DISPLAY_LENGTH = 12;

/** IDs render in mono, truncated, with the full value available on hover. */
export function truncateId(id: string, length = ID_DISPLAY_LENGTH): string {
  return id.length <= length ? id : `${id.slice(0, length)}…`;
}

/** Sentence-case a screaming-snake enum for display: CRITICAL -> Critical. */
export function humaniseEnum(value: string): string {
  const words = value.toLowerCase().split('_');
  const [first = '', ...rest] = words;
  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(' ');
}
