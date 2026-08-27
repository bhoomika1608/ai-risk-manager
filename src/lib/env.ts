import 'server-only';
import { z } from 'zod';

/**
 * Environment contract (Architecture.md §15). Parsed once at module load so a missing
 * or malformed variable is a startup failure, not a runtime surprise.
 *
 * No variable here is NEXT_PUBLIC_ — nothing in this file belongs in a browser.
 */

const booleanish = z.enum(['true', 'false']).transform((value) => value === 'true');

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);

function emptyAsUndefined<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((value) => (value === '' ? undefined : value), schema);
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

    AUTH_SECRET: z.string().min(32, 'AUTH_SECRET must be at least 32 characters'),
    AUTH_URL: z.url('AUTH_URL must be a valid URL'),

    AI_ENABLED: booleanish.default(false),
    /**
     * Which provider the AI layer talks to. The rest of the product is unaffected by this
     * choice — grounding, schemas and provenance are identical either way, because the
     * guarantees live above the client rather than inside a vendor's SDK.
     */
    AI_PROVIDER: z.enum(['anthropic', 'gemini']).default('anthropic'),
    // An unset key is commonly spelled as an empty value in a .env file; treat it as
    // absent so AI_ENABLED=false boots cleanly against the shipped .env.example.
    ANTHROPIC_API_KEY: emptyAsUndefined(z.string().min(1).optional()),
    GEMINI_API_KEY: emptyAsUndefined(z.string().min(1).optional()),
    AI_MODEL_SYNTHESIS: z.string().min(1),
    AI_MODEL_COPILOT: z.string().min(1),
    AI_MAX_CONTEXT_TOKENS: positiveInt(12_000),

    SEED_RANDOM_SEED: z.coerce.number().int().default(42),
    /**
     * Password for the seeded demo accounts. Not a secret — it is published in the
     * README because the demo is meant to be signed into — but it lives in the
     * environment so no credential is ever written into the source (Rules.md §9).
     */
    SEED_DEMO_PASSWORD: z.string().min(8).default('demo-analyst-2026'),
    RULE_SET_VERSION: z.string().min(1),

    RATE_LIMIT_AI_PER_MIN: positiveInt(20),
    RATE_LIMIT_AUTH_PER_MIN: positiveInt(10),
  })
  .superRefine((value, ctx) => {
    // The key is only load-bearing when AI is switched on. With AI_ENABLED=false the
    // product must still boot and render every deterministic surface (Rules.md §0.4).
    if (!value.AI_ENABLED) return;

    // Named per provider so the boot error tells an operator exactly which variable to
    // set, rather than "a key is missing" for a two-key schema.
    const required = value.AI_PROVIDER === 'gemini' ? 'GEMINI_API_KEY' : 'ANTHROPIC_API_KEY';
    if (!value[required]) {
      ctx.addIssue({
        code: 'custom',
        path: [required],
        message: `${required} is required when AI_ENABLED=true and AI_PROVIDER=${value.AI_PROVIDER}`,
      });
    }

    // Switching provider without changing the model names is the easy mistake to make,
    // because `.env.example` ships Claude names. Left unchecked it fails at the first
    // generation with a provider 404 — long after boot, and only for whoever opens an AI
    // panel. Failing here names the problem at the moment it can still be fixed.
    const expected = value.AI_PROVIDER === 'gemini' ? 'gemini' : 'claude';
    for (const key of ['AI_MODEL_SYNTHESIS', 'AI_MODEL_COPILOT'] as const) {
      if (!value[key].toLowerCase().startsWith(expected)) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} is "${value[key]}", which is not a ${value.AI_PROVIDER} model. Set a ${expected}-* model or change AI_PROVIDER.`,
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const name = issue.path.join('.') || '(root)';
      // A missing variable reports as a type mismatch; say what actually went wrong.
      const detail =
        issue.code === 'invalid_type' && issue.message.toLowerCase().includes('invalid input')
          ? 'is required but was not set'
          : issue.message;
      return `  - ${name}: ${detail}`;
    })
    .join('\n');
}

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    throw new Error(
      `Invalid environment configuration:\n${formatIssues(result.error)}\n\n` +
        'See .env.example for the required variables.',
    );
  }

  return result.data;
}

export const env: Env = parseEnv(process.env);
