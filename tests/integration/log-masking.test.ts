import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '@/lib/logger';

/**
 * Log masking verified against a real dump (Phases.md Phase 10 task 1).
 *
 * The unit tests cover the masking functions. This covers the thing that actually matters:
 * that a careless caller — one who logs a whole row, or picks an unexpected field name —
 * still cannot put an email, an IP or a key into a sink.
 */

const captured: string[] = [];
let out: ReturnType<typeof vi.spyOn>;
let err: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  captured.length = 0;
  // The logger writes JSON lines to stdout, and warn/error to stderr. Both are sinks a
  // real deployment ships, so both are captured.
  const capture = (chunk: unknown) => {
    captured.push(String(chunk));
    return true;
  };
  out = vi.spyOn(process.stdout, 'write').mockImplementation(capture);
  err = vi.spyOn(process.stderr, 'write').mockImplementation(capture);
});

afterEach(() => {
  out.mockRestore();
  err.mockRestore();
});

const FORBIDDEN: Array<[string, RegExp]> = [
  ['a raw email address', /[\w.+-]+@[\w-]+\.[a-z]{2,}/i],
  ['a full IPv4 address', /\b(?:\d{1,3}\.){3}\d{1,3}\b/],
  ['an Anthropic key', /sk-ant-[\w-]+/],
  ['a bare password', /hunter2/],
  ['a card fingerprint', /fp_[a-z0-9]{12,}/],
];

function dump(): string {
  return captured.join('\n');
}

describe('a real log dump', () => {
  it('carries no email, IP, key, password or fingerprint from a whole-object log', () => {
    // Exactly the mistake a hurried caller makes: log the record, not the fields.
    logger.warn('customer lookup failed', {
      customer: {
        id: 'cust_88b6f3',
        email: 'priya.sharma@gmail.com',
        emailMasked: 'p***@g***',
        ipAddress: '103.42.19.77',
        fingerprint: 'fp_9a8b7c6d5e4f',
        password: 'hunter2',
      },
      apiKey: 'sk-ant-api03-verysecret',
      nested: { deeper: { alsoEmail: 'someone@example.org', clientIp: '10.0.0.4' } },
    });

    const output = dump();
    expect(output.length).toBeGreaterThan(0);

    for (const [what, pattern] of FORBIDDEN) {
      expect({ what, leaked: pattern.test(output) }).toEqual({ what, leaked: false });
    }

    // The non-sensitive parts survive, or the log would be useless.
    expect(output).toContain('cust_88b6f3');
    expect(output).toContain('customer lookup failed');
  });

  it('masks an email or an IP that arrives inside the message itself', () => {
    logger.info('sign-in attempt for priya.sharma@gmail.com from 103.42.19.77');

    const output = dump();
    for (const [what, pattern] of FORBIDDEN.slice(0, 2)) {
      expect({ what, leaked: pattern.test(output) }).toEqual({ what, leaked: false });
    }
  });

  it('never serialises a prompt or a model response', () => {
    logger.error('generation rejected', {
      prompt: 'You are a risk analyst. <untrusted_data>…</untrusted_data>',
      rawOutput: '{"headline":"this should never be logged"}',
      evidenceHash: 'a'.repeat(64),
    });

    const output = dump();
    expect(output).not.toContain('untrusted_data');
    expect(output).not.toContain('should never be logged');
    // Provenance is not sensitive and is the whole point of the record.
    expect(output).toContain('a'.repeat(64));
  });

  it('emits one JSON object per line, so a sink can parse it', () => {
    logger.info('one', { a: 1 });
    logger.info('two', { b: 2 });

    for (const line of dump().split('\n').filter(Boolean)) {
      expect(() => JSON.parse(line) as unknown).not.toThrow();
    }
  });
});
