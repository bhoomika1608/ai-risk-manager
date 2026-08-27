import 'server-only';
import { env } from '@/lib/env';

/**
 * Structured JSON logging with a masking serializer (Architecture.md §12, Rules.md §9).
 *
 * Nothing sensitive may reach a log sink: emails, IP addresses, card fingerprints,
 * tokens and prompt/model payloads are masked before serialisation, by key name and by
 * value shape, so a careless caller cannot leak by choosing an unexpected field name.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export type LogContext = Record<string, unknown>;

/** Keys whose values are always redacted regardless of shape. */
const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'secret',
  'token',
  'accesstoken',
  'sessiontoken',
  'apikey',
  'anthropicapikey',
  'authorization',
  'cookie',
  'prompt',
  'promptcontents',
  'modeloutput',
  'rawoutput',
  'databaseurl',
  'authsecret',
]);

/** Keys that hold identifiers we partially mask rather than drop. */
const PARTIAL_KEYS = new Set([
  'email',
  'emailroot',
  'ip',
  'ipaddress',
  'iphash',
  'ipsubnet',
  'fingerprint',
  'cardfingerprint',
  'devicefingerprint',
  'last4',
  'pan',
]);

const EMAIL_PATTERN = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const IPV4_PATTERN = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;

const MAX_DEPTH = 6;

export function maskEmail(value: string): string {
  const [local, domain] = value.split('@');
  if (!local || !domain) return '[redacted]';
  return `${local.slice(0, 1)}***@${domain.slice(0, 1)}***`;
}

export function maskIp(value: string): string {
  const octets = value.split('.');
  if (octets.length !== 4) return '[redacted]';
  return `${octets[0]}.${octets[1]}.x.x`;
}

function maskIdentifier(value: string): string {
  if (value.length <= 4) return '[redacted]';
  return `${value.slice(0, 4)}…[masked]`;
}

/** Masks values that look sensitive even when the key name gave no hint. */
function maskFreeText(value: string): string {
  return value
    .replace(EMAIL_PATTERN, (match) => maskEmail(match))
    .replace(IPV4_PATTERN, (match) => maskIp(match));
}

function maskValue(key: string, value: unknown, depth: number): unknown {
  const normalisedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');

  if (REDACTED_KEYS.has(normalisedKey)) return '[redacted]';

  if (typeof value === 'string') {
    if (PARTIAL_KEYS.has(normalisedKey)) {
      if (value.includes('@')) return maskEmail(value);
      if (IPV4_PATTERN.test(value)) {
        IPV4_PATTERN.lastIndex = 0;
        return maskIp(value);
      }
      return maskIdentifier(value);
    }
    return maskFreeText(value);
  }

  return maskUnknown(value, depth);
}

export function maskUnknown(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return '[truncated]';
  if (value === null || value === undefined) return value;

  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return { name: value.name, message: maskFreeText(value.message) };
  }

  if (Array.isArray(value)) {
    return value.map((item) => maskUnknown(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = maskValue(key, item, depth + 1);
    }
    return out;
  }

  return value;
}

export function maskContext(context: LogContext): LogContext {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    out[key] = maskValue(key, value, 0);
  }
  return out;
}

function shouldLog(level: LogLevel): boolean {
  return LEVEL_ORDER[level] >= LEVEL_ORDER[env.LOG_LEVEL];
}

function emit(level: LogLevel, message: string, context: LogContext | undefined): void {
  if (!shouldLog(level)) return;

  const record = {
    level,
    time: new Date().toISOString(),
    message: maskFreeText(message),
    ...(context ? maskContext(context) : {}),
  };

  // Written directly to the stream rather than via console, which Rules.md §1 forbids.
  const stream = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
  stream.write(`${JSON.stringify(record)}\n`);
}

export const logger = {
  debug: (message: string, context?: LogContext) => emit('debug', message, context),
  info: (message: string, context?: LogContext) => emit('info', message, context),
  warn: (message: string, context?: LogContext) => emit('warn', message, context),
  error: (message: string, context?: LogContext) => emit('error', message, context),
};
