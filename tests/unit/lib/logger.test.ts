import { describe, expect, it } from 'vitest';
import { maskContext, maskEmail, maskIp, maskUnknown } from '@/lib/logger';

describe('masking serializer', () => {
  it('masks emails by key and by value shape', () => {
    expect(maskEmail('priya.sharma@example.com')).toBe('p***@e***');
    expect(maskContext({ email: 'priya.sharma@example.com' }).email).toBe('p***@e***');
    expect(maskContext({ note: 'contact priya.sharma@example.com today' }).note).toBe(
      'contact p***@e*** today',
    );
  });

  it('masks IP addresses to the first two octets', () => {
    expect(maskIp('103.42.19.7')).toBe('103.42.x.x');
    expect(maskContext({ ipAddress: '103.42.19.7' }).ipAddress).toBe('103.42.x.x');
    expect(maskContext({ message: 'seen from 103.42.19.7' }).message).toBe('seen from 103.42.x.x');
  });

  it('partially masks device and card fingerprints', () => {
    expect(maskContext({ fingerprint: 'dev_7f31a9c2e5' }).fingerprint).toBe('dev_…[masked]');
    expect(maskContext({ cardFingerprint: 'cf_9b41d0aa' }).cardFingerprint).toBe('cf_9…[masked]');
    expect(maskContext({ last4: '4242' }).last4).toBe('[redacted]');
  });

  it('fully redacts secrets and model payloads', () => {
    const masked = maskContext({
      apiKey: 'sk-ant-secret',
      authorization: 'Bearer abc',
      prompt: 'system prompt with evidence',
      rawOutput: '{"claim":"..."}',
      password: 'hunter2',
    });
    expect(Object.values(masked).every((value) => value === '[redacted]')).toBe(true);
  });

  it('masks nested structures and arrays', () => {
    const masked = maskContext({
      user: { email: 'a.b@example.com', role: 'ANALYST' },
      devices: [{ fingerprint: 'dev_7f31a9c2e5' }],
    });
    expect(masked).toEqual({
      user: { email: 'a***@e***', role: 'ANALYST' },
      devices: [{ fingerprint: 'dev_…[masked]' }],
    });
  });

  it('serialises values JSON cannot hold', () => {
    expect(maskUnknown(28_450_000n)).toBe('28450000');
    expect(maskUnknown(new Date('2026-08-22T09:02:00Z'))).toBe('2026-08-22T09:02:00.000Z');
  });

  it('stops recursing on deeply nested input', () => {
    let nested: Record<string, unknown> = { value: 'leaf' };
    for (let i = 0; i < 12; i += 1) nested = { nested };
    expect(JSON.stringify(maskUnknown(nested))).toContain('[truncated]');
  });
});
