import { describe, expect, it } from 'vitest';
import { parseEnv } from '@/lib/env';

const VALID: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://risk:risk@localhost:5432/ai_risk_manager',
  AUTH_SECRET: 'a'.repeat(32),
  AUTH_URL: 'http://localhost:3000',
  AI_ENABLED: 'false',
  AI_MODEL_SYNTHESIS: 'claude-opus-5',
  AI_MODEL_COPILOT: 'claude-sonnet-5',
  RULE_SET_VERSION: 'v1',
};

describe('parseEnv', () => {
  it('accepts a complete configuration and applies documented defaults', () => {
    const env = parseEnv(VALID);
    expect(env.AI_ENABLED).toBe(false);
    expect(env.AI_MAX_CONTEXT_TOKENS).toBe(12_000);
    expect(env.SEED_RANDOM_SEED).toBe(42);
    expect(env.RATE_LIMIT_AI_PER_MIN).toBe(20);
    expect(env.LOG_LEVEL).toBe('info');
  });

  it('fails when a required variable is missing, naming the variable', () => {
    const { DATABASE_URL: _omitted, ...withoutDatabase } = VALID;
    expect(() => parseEnv(withoutDatabase)).toThrow(/DATABASE_URL: is required but was not set/);
  });

  it('treats an empty API key as absent so AI_ENABLED=false still boots', () => {
    expect(parseEnv({ ...VALID, ANTHROPIC_API_KEY: '' }).ANTHROPIC_API_KEY).toBeUndefined();
    expect(() => parseEnv({ ...VALID, AI_ENABLED: 'true', ANTHROPIC_API_KEY: '' })).toThrow(
      /ANTHROPIC_API_KEY/,
    );
  });

  it('rejects a weak AUTH_SECRET', () => {
    expect(() => parseEnv({ ...VALID, AUTH_SECRET: 'short' })).toThrow(/AUTH_SECRET/);
  });

  it('rejects a malformed AUTH_URL', () => {
    expect(() => parseEnv({ ...VALID, AUTH_URL: 'not-a-url' })).toThrow(/AUTH_URL/);
  });

  it('requires an API key only when AI is enabled', () => {
    expect(() => parseEnv({ ...VALID, AI_ENABLED: 'true' })).toThrow(/ANTHROPIC_API_KEY/);
    expect(
      parseEnv({ ...VALID, AI_ENABLED: 'true', ANTHROPIC_API_KEY: 'sk-ant-test' }).AI_ENABLED,
    ).toBe(true);
  });

  it('names the key the selected provider actually needs', () => {
    // A two-key schema that said only "a key is missing" would send an operator to the
    // wrong variable, so the boot error names the one that matters for this provider.
    expect(() => parseEnv({ ...VALID, AI_ENABLED: 'true', AI_PROVIDER: 'gemini' })).toThrow(
      /GEMINI_API_KEY/,
    );

    // An Anthropic key does not satisfy a Gemini deployment, and the reverse holds too.
    expect(() =>
      parseEnv({
        ...VALID,
        AI_ENABLED: 'true',
        AI_PROVIDER: 'gemini',
        ANTHROPIC_API_KEY: 'sk-ant-test',
      }),
    ).toThrow(/GEMINI_API_KEY/);

    expect(
      parseEnv({
        ...VALID,
        AI_ENABLED: 'true',
        AI_PROVIDER: 'gemini',
        GEMINI_API_KEY: 'g-test',
        AI_MODEL_SYNTHESIS: 'gemini-2.5-pro',
        AI_MODEL_COPILOT: 'gemini-2.5-flash',
      }).AI_PROVIDER,
    ).toBe('gemini');
  });

  it('refuses a provider and model set that do not belong together', () => {
    // The easy mistake: switch AI_PROVIDER and forget the model names, which ship as
    // Claude defaults. Unchecked this fails at the first generation, not at boot.
    expect(() =>
      parseEnv({
        ...VALID,
        AI_ENABLED: 'true',
        AI_PROVIDER: 'gemini',
        GEMINI_API_KEY: 'g-test',
      }),
    ).toThrow(/AI_MODEL_SYNTHESIS/);

    expect(() =>
      parseEnv({
        ...VALID,
        AI_PROVIDER: 'gemini',
        AI_ENABLED: 'true',
        GEMINI_API_KEY: 'g-test',
        AI_MODEL_SYNTHESIS: 'gemini-2.5-pro',
        AI_MODEL_COPILOT: 'claude-sonnet-5',
      }),
    ).toThrow(/AI_MODEL_COPILOT/);

    expect(
      parseEnv({
        ...VALID,
        AI_PROVIDER: 'gemini',
        AI_ENABLED: 'true',
        GEMINI_API_KEY: 'g-test',
        AI_MODEL_SYNTHESIS: 'gemini-2.5-pro',
        AI_MODEL_COPILOT: 'gemini-2.5-flash',
      }).AI_MODEL_COPILOT,
    ).toBe('gemini-2.5-flash');
  });

  it('defaults to anthropic and rejects a provider that does not exist', () => {
    expect(parseEnv(VALID).AI_PROVIDER).toBe('anthropic');
    expect(() => parseEnv({ ...VALID, AI_PROVIDER: 'openai' })).toThrow(/AI_PROVIDER/);
  });

  it('rejects a non-positive rate limit rather than silently defaulting', () => {
    expect(() => parseEnv({ ...VALID, RATE_LIMIT_AI_PER_MIN: '0' })).toThrow(
      /RATE_LIMIT_AI_PER_MIN/,
    );
  });
});
