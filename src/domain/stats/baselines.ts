import { mean, percentile, stdDev } from './index';
import type { BaselineStats } from '@/domain/risk-engine/types';

/**
 * Baseline construction (Architecture.md §5, PRD RS-3).
 *
 * A personal baseline needs enough observations to mean anything. Below the minimum the
 * caller falls back to the portfolio baseline and the score's confidence drops — the
 * product says "thin history" rather than pretending to know the customer.
 */

export const MIN_CUSTOMER_SAMPLE = 5;
export const CUSTOMER_WINDOW_DAYS = 30;
export const PORTFOLIO_WINDOW_DAYS = 90;

export function buildBaseline(
  metric: string,
  values: readonly number[],
  windowDays: number,
): BaselineStats {
  return {
    metric,
    mean: mean(values),
    stdDev: stdDev(values),
    p90: percentile(values, 0.9),
    p95: percentile(values, 0.95),
    sampleSize: values.length,
    windowDays,
  };
}

/** Null when the sample is too thin to describe this customer (PRD RS-3). */
export function buildCustomerBaseline(
  metric: string,
  values: readonly number[],
  windowDays = CUSTOMER_WINDOW_DAYS,
  minSample = MIN_CUSTOMER_SAMPLE,
): BaselineStats | null {
  if (values.length < minSample) return null;
  return buildBaseline(metric, values, windowDays);
}

export const BASELINE_METRICS = {
  amount: 'transaction_amount_paise',
  dailyCount: 'daily_transaction_count',
  failureRate: 'failure_rate',
} as const;
