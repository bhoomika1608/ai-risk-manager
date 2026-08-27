import { describe, expect, it } from 'vitest';
import {
  formatPaise,
  formatPaiseCompact,
  groupIndianDigits,
  parseRupeesToPaise,
  paiseToWholeRupees,
  rupeesToPaise,
} from '@/lib/money';

describe('groupIndianDigits', () => {
  it('leaves short numbers alone', () => {
    expect(groupIndianDigits('0')).toBe('0');
    expect(groupIndianDigits('999')).toBe('999');
  });

  it('groups the final three digits, then in twos', () => {
    expect(groupIndianDigits('1000')).toBe('1,000');
    expect(groupIndianDigits('284500')).toBe('2,84,500');
    expect(groupIndianDigits('610000')).toBe('6,10,000');
    expect(groupIndianDigits('14200000')).toBe('1,42,00,000');
  });
});

describe('formatPaise', () => {
  it('renders whole rupees at or above the decimal threshold', () => {
    expect(formatPaise(28_450_000n)).toBe('₹2,84,500');
    expect(formatPaise(100_000n)).toBe('₹1,000');
  });

  it('keeps paise below ₹1,000', () => {
    expect(formatPaise(45_075n)).toBe('₹450.75');
    expect(formatPaise(5n)).toBe('₹0.05');
  });

  it('truncates paise at or above ₹1,000 so columns stay scannable', () => {
    expect(formatPaise(129_950n)).toBe('₹1,299');
  });

  it('drops decimals when there are no paise', () => {
    expect(formatPaise(45_000n)).toBe('₹450');
  });

  it('handles zero and negatives', () => {
    expect(formatPaise(0n)).toBe('₹0');
    expect(formatPaise(-28_450_000n)).toBe('-₹2,84,500');
  });
});

describe('formatPaiseCompact', () => {
  it('abbreviates lakh and crore with one decimal', () => {
    expect(formatPaiseCompact(28_450_000n)).toBe('₹2.8L');
    expect(formatPaiseCompact(61_000_000n)).toBe('₹6.1L');
    expect(formatPaiseCompact(10_000_000n)).toBe('₹1L');
    expect(formatPaiseCompact(1_420_000_000n)).toBe('₹1.4Cr');
  });

  it('falls back to full formatting below one lakh', () => {
    expect(formatPaiseCompact(4_500_000n)).toBe('₹45,000');
  });

  it('preserves the sign', () => {
    expect(formatPaiseCompact(-61_000_000n)).toBe('-₹6.1L');
  });
});

describe('conversions', () => {
  it('round-trips rupees through paise', () => {
    expect(rupeesToPaise(284_500n)).toBe(28_450_000n);
    expect(paiseToWholeRupees(28_450_000n)).toBe(284_500n);
  });

  it('parses rupee strings without floating point', () => {
    expect(parseRupeesToPaise('2,84,500')).toBe(28_450_000n);
    expect(parseRupeesToPaise('₹450.75')).toBe(45_075n);
    expect(parseRupeesToPaise('0.05')).toBe(5n);
    expect(parseRupeesToPaise('-1,000')).toBe(-100_000n);
  });

  it('rejects malformed amounts rather than guessing', () => {
    expect(() => parseRupeesToPaise('12.345')).toThrow();
    expect(() => parseRupeesToPaise('abc')).toThrow();
    expect(() => parseRupeesToPaise('')).toThrow();
  });
});
