/**
 * Shape of the synthetic world. Every tunable lives here rather than inside a
 * generator, so the dataset can be reshaped without hunting through code.
 *
 * Volumes and rates come from Phases.md Phase 1, task 3.
 */

export const VOLUMES = {
  customers: 1_200,
  devices: 900,
  /** Baseline traffic. Scenario traffic is planted on top and lands the total near 25,000. */
  baselineTransactions: 24_300,
  days: 90,
} as const;

export const RATES = {
  /** Portfolio-wide failure rate outside any incident window. */
  baseFailure: 0.04,
  /** Share of captured transactions that later attract a dispute. */
  dispute: 0.003,
  /** Share of captured transactions refunded through ordinary customer service. */
  refund: 0.012,
  /** Share of transactions arriving with no usable device fingerprint. */
  missingDevice: 0.03,
  /** Share of failures the customer immediately retries. */
  retryAfterFailure: 0.45,
  /** Share of customers who take at least one trip during the window. */
  customerTravels: 0.45,
} as const;

export interface City {
  name: string;
  country: string;
  lat: number;
  lon: number;
  weight: number;
}

/** Weighted to approximate where Indian online payment volume actually originates. */
export const CITIES: readonly City[] = [
  { name: 'Mumbai', country: 'IN', lat: 19.076, lon: 72.8777, weight: 18 },
  { name: 'Delhi', country: 'IN', lat: 28.6139, lon: 77.209, weight: 16 },
  { name: 'Bengaluru', country: 'IN', lat: 12.9716, lon: 77.5946, weight: 15 },
  { name: 'Hyderabad', country: 'IN', lat: 17.385, lon: 78.4867, weight: 9 },
  { name: 'Chennai', country: 'IN', lat: 13.0827, lon: 80.2707, weight: 8 },
  { name: 'Pune', country: 'IN', lat: 18.5204, lon: 73.8567, weight: 7 },
  { name: 'Kolkata', country: 'IN', lat: 22.5726, lon: 88.3639, weight: 6 },
  { name: 'Ahmedabad', country: 'IN', lat: 23.0225, lon: 72.5714, weight: 5 },
  { name: 'Jaipur', country: 'IN', lat: 26.9124, lon: 75.7873, weight: 4 },
  { name: 'Surat', country: 'IN', lat: 21.1702, lon: 72.8311, weight: 3 },
  { name: 'Lucknow', country: 'IN', lat: 26.8467, lon: 80.9462, weight: 3 },
  { name: 'Kochi', country: 'IN', lat: 9.9312, lon: 76.2673, weight: 2 },
  // A genuine diaspora tail. Without it, every cross-border transaction would be an
  // anomaly by construction and the geo rules would be untestable against normal noise.
  { name: 'Singapore', country: 'SG', lat: 1.3521, lon: 103.8198, weight: 2 },
  { name: 'Dubai', country: 'AE', lat: 25.2048, lon: 55.2708, weight: 2 },
  { name: 'London', country: 'GB', lat: 51.5072, lon: -0.1276, weight: 1 },
] as const;

export function cityByName(name: string): City {
  const city = CITIES.find((candidate) => candidate.name === name);
  if (!city) throw new Error(`Unknown city in world configuration: ${name}`);
  return city;
}

export interface MerchantCategory {
  key: string;
  weight: number;
  /** Median transaction value in paise; amounts are drawn log-normally around it. */
  medianPaise: number;
  sigma: number;
}

export const MERCHANT_CATEGORIES: readonly MerchantCategory[] = [
  { key: 'fashion', weight: 20, medianPaise: 179_900, sigma: 0.75 },
  { key: 'electronics', weight: 12, medianPaise: 1_249_000, sigma: 0.9 },
  { key: 'grocery', weight: 18, medianPaise: 84_500, sigma: 0.6 },
  { key: 'food_delivery', weight: 16, medianPaise: 46_500, sigma: 0.55 },
  { key: 'travel', weight: 10, medianPaise: 2_850_000, sigma: 1.0 },
  { key: 'digital_goods', weight: 11, medianPaise: 39_900, sigma: 0.7 },
  { key: 'pharmacy', weight: 8, medianPaise: 62_000, sigma: 0.65 },
  { key: 'education', weight: 5, medianPaise: 1_500_000, sigma: 0.85 },
] as const;

export function categoryByKey(key: string): MerchantCategory {
  const category = MERCHANT_CATEGORIES.find((candidate) => candidate.key === key);
  if (!category) throw new Error(`Unknown merchant category: ${key}`);
  return category;
}

/** Segments differ in how often they transact, which is what baselines learn. */
export const SEGMENTS = [
  { key: 'new', weight: 18, monthlyTransactions: 1.4, tenureDays: [1, 45] },
  { key: 'occasional', weight: 34, monthlyTransactions: 2.6, tenureDays: [46, 400] },
  { key: 'regular', weight: 33, monthlyTransactions: 6.5, tenureDays: [120, 900] },
  { key: 'high_value', weight: 15, monthlyTransactions: 9.0, tenureDays: [200, 1400] },
] as const;

export type SegmentKey = (typeof SEGMENTS)[number]['key'];

/** Relative volume by hour of day, IST. Quiet overnight, evening peak. */
export const DIURNAL_WEIGHTS: readonly number[] = [
  0.22, 0.14, 0.09, 0.07, 0.07, 0.1, 0.22, 0.42, 0.68, 0.9, 1.0, 1.02, 1.05, 0.98, 0.92, 0.95, 1.05,
  1.2, 1.45, 1.6, 1.5, 1.15, 0.75, 0.42,
];

/** Relative volume by weekday, Sunday first. Weekends run heavier. */
export const WEEKDAY_WEIGHTS: readonly number[] = [1.12, 0.9, 0.92, 0.95, 0.98, 1.08, 1.2];

export const DEVICE_TYPES = [
  { type: 'mobile', os: ['Android 14', 'Android 13', 'iOS 17'], weight: 72 },
  { type: 'desktop', os: ['Windows 11', 'macOS 14', 'Ubuntu 22.04'], weight: 22 },
  { type: 'tablet', os: ['iPadOS 17', 'Android 13'], weight: 6 },
] as const;

export const BROWSERS = ['Chrome', 'Safari', 'Firefox', 'Edge', 'Samsung Internet'] as const;

export const PAYMENT_METHOD_MIX = [
  ['UPI', 46],
  ['CARD', 34],
  ['NETBANKING', 12],
  ['WALLET', 8],
] as const;

export const CARD_ISSUERS = [
  'HDFC Bank',
  'ICICI Bank',
  'State Bank of India',
  'Axis Bank',
  'Kotak Mahindra',
  'IndusInd Bank',
] as const;

export const NETBANKING_ISSUERS = [
  'HDFC Bank',
  'State Bank of India',
  'Punjab National Bank',
  'Bank of Baroda',
] as const;

export const WALLET_ISSUERS = ['Paytm', 'PhonePe', 'Amazon Pay', 'Mobikwik'] as const;

/** Issuing country for cards. Non-IN issuance is uncommon but real. */
export const BIN_COUNTRY_MIX = [
  ['IN', 94],
  ['AE', 2],
  ['SG', 2],
  ['GB', 1],
  ['US', 1],
] as const;

export const DISPUTE_REASON_CODES = [
  'FRAUD_CARD_NOT_PRESENT',
  'PRODUCT_NOT_RECEIVED',
  'PRODUCT_UNACCEPTABLE',
  'DUPLICATE_PROCESSING',
  'CREDIT_NOT_PROCESSED',
  'SUBSCRIPTION_CANCELLED',
] as const;

export const REFUND_REASONS = [
  'customer_request',
  'out_of_stock',
  'delivery_failed',
  'duplicate_charge',
] as const;

export const ID_SHAPES = {
  customer: { prefix: 'cust', hex: 6 },
  device: { prefix: 'dev', hex: 4 },
  paymentMethod: { prefix: 'pm', hex: 6 },
  transaction: { prefix: 'txn', hex: 6 },
  dispute: { prefix: 'dsp', hex: 6 },
  refund: { prefix: 'rfd', hex: 6 },
} as const;

export const MS_PER_DAY = 86_400_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_MINUTE = 60_000;
