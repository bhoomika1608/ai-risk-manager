import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const compat = new FlatCompat({ baseDirectory: __dirname });

/**
 * Architectural boundaries from Rules.md §2. These are mechanical, not honour-system:
 * the dependency direction app/ -> server/ -> services/ -> domain/ -> types/ is enforced
 * here so no later phase can quietly invert it.
 */
const DOMAIN_FORBIDDEN = {
  paths: [
    {
      name: '@prisma/client',
      message: 'domain/ is pure. Take plain typed inputs; persist in server/services.',
    },
    {
      name: 'prisma',
      message: 'domain/ is pure. Take plain typed inputs; persist in server/services.',
    },
    {
      name: '@anthropic-ai/sdk',
      message: 'domain/ is deterministic. AI reasoning belongs in src/ai/.',
    },
    { name: 'react', message: 'domain/ is pure logic and must not depend on the view layer.' },
    {
      name: 'server-only',
      message: 'domain/ is environment-agnostic and must stay unit-testable.',
    },
    { name: 'fs', message: 'domain/ must not perform I/O.' },
    { name: 'node:fs', message: 'domain/ must not perform I/O.' },
  ],
  patterns: [
    { group: ['next', 'next/*'], message: 'domain/ must not depend on the framework.' },
    {
      group: ['@/lib/db', '@/server/*', '@/server/**', '@/ai/*', '@/ai/**'],
      message: 'domain/ sits below server/ and ai/. Invert the dependency.',
    },
  ],
};

const COMPONENT_FORBIDDEN = {
  paths: [
    {
      name: '@prisma/client',
      message: 'Components receive DTOs as props. Load data in server/queries.',
    },
    {
      name: '@anthropic-ai/sdk',
      message: 'The AI SDK is server-only (Rules.md §7.1). Never import it into a component.',
    },
  ],
  patterns: [
    {
      group: ['@/ai/*', '@/ai/**'],
      message: 'components/ must not import the AI tier. Pass validated output in as props.',
    },
    {
      group: ['@/server/services/*', '@/server/services/**'],
      message: 'components/ must not import services. Pass DTOs in as props.',
    },
    {
      group: ['@/lib/env', '@/lib/db'],
      message: 'Secrets and database access must never reach the client bundle.',
    },
  ],
};

const APP_FORBIDDEN = {
  paths: [
    {
      name: '@prisma/client',
      message: 'app/ must not touch Prisma directly. Go through server/queries or server/services.',
    },
  ],
};

const eslintConfig = [
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    ignores: ['.next/**', 'node_modules/**', 'coverage/**', 'next-env.d.ts'],
  },
  {
    rules: {
      'no-console': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'TSEnumDeclaration',
          message: 'Use string literal unions instead of TS enums (Rules.md §3).',
        },
      ],
    },
  },
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', DOMAIN_FORBIDDEN] },
  },
  {
    files: ['src/components/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', COMPONENT_FORBIDDEN] },
  },
  {
    files: ['src/app/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', APP_FORBIDDEN] },
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
];

export default eslintConfig;
