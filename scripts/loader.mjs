import { stat } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

/**
 * Module resolution for the maintenance scripts.
 *
 * Node runs the TypeScript directly via native type stripping, but it does not read
 * tsconfig paths and it requires explicit file extensions. This hook teaches it the two
 * things it is missing — the `@/` alias and extensionless imports — and stubs the
 * `server-only` marker, which exists to fail a build rather than to do anything at run
 * time. Roughly forty lines, which is why there is no TypeScript-runner dependency.
 */

const SRC = new URL('../src/', import.meta.url);
const CANDIDATES = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];

async function firstExisting(baseUrl) {
  for (const suffix of CANDIDATES) {
    const candidate = new URL(`${baseUrl.href}${suffix}`);
    if (candidate.href.endsWith('/')) continue;
    try {
      // Must be a file: `@/domain/stats` names a directory as well as a module, and the
      // directory would otherwise win over its index.
      const stats = await stat(fileURLToPath(candidate));
      if (stats.isFile()) return candidate.href;
    } catch {
      // Try the next candidate extension.
    }
  }
  return null;
}

export async function resolve(specifier, context, next) {
  if (specifier === 'server-only') {
    return { url: new URL('./server-only-stub.mjs', import.meta.url).href, shortCircuit: true };
  }

  if (specifier.startsWith('@/')) {
    const resolved = await firstExisting(new URL(specifier.slice(2), SRC));
    if (resolved) return { url: resolved, shortCircuit: true };
  }

  if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const resolved = await firstExisting(pathToFileURL(path.resolve(parentDir, specifier)));
    if (resolved) return { url: resolved, shortCircuit: true };
  }

  return next(specifier, context);
}
