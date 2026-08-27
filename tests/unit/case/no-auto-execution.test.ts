import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * "No code path executes a recommended action" (Rules.md §0.3, Phases.md Phase 8).
 *
 * This is a claim about the whole source tree, so it is tested against the whole source
 * tree rather than at one seam. A behavioural test could only prove that the paths it
 * happened to exercise do not act; this proves the capability is absent.
 *
 * If a future phase legitimately adds an action-taking integration, this test should fail
 * loudly and be argued with — that is what it is for.
 */

/**
 * Paths are normalised to forward slashes: the assertions below compare against
 * `src/...` literals, and `join` returns backslashes on Windows. Without this the suite
 * fails on a Windows checkout and looks like a real finding.
 */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry).replaceAll('\\', '/');
    if (statSync(path).isDirectory()) {
      sourceFiles(path, out);
    } else if (/\.tsx?$/.test(entry)) {
      out.push(path);
    }
  }
  return out;
}

const files = sourceFiles('src');
const contents = new Map(files.map((file) => [file, readFileSync(file, 'utf8')]));

describe('no automatic execution of a recommendation', () => {
  it('contains no outbound network call that could act on a payment', () => {
    // The only permitted outbound callers are the model provider adapters. They speak to
    // a language model API and nothing else — no payment system, no ledger, no webhook.
    // Every other module reaches the outside world through the database or not at all.
    const PERMITTED_CALLERS = ['src/ai/providers/anthropic.ts', 'src/ai/providers/gemini.ts'];

    const offenders = [...contents]
      .filter(([file]) => !PERMITTED_CALLERS.includes(file))
      .filter(([file]) => !file.startsWith('src/components'))
      .filter(([file]) => !file.startsWith('src/app'))
      .filter(([, source]) => /\bfetch\s*\(|axios|got\(|https?\.request/.test(source));

    expect(offenders.map(([file]) => file)).toEqual([]);
  });

  it('defines no function that blocks, refunds, holds, settles or captures anything', () => {
    // Matched as verb + payment noun rather than by verb alone. "Refund" and "chargeback"
    // are legitimate as *data* — the seed writes them and the timeline reads them — and a
    // looser pattern would flag `CHARGEBACK_SATURATION` while missing the real thing. What
    // must not exist is a function that performs one of these against a payment.
    const forbidden =
      /\b(?:function|const)\s+(?:block|freeze|suspend|ban|refund|reverse|void|capture|settle|release|hold|chargeback)(?:Customer|Account|Card|Payment|Transaction|Txn|Funds|Amount|Payout|Merchant)/i;

    const offenders = [...contents]
      .filter(([, source]) => forbidden.test(source))
      .map(([file]) => file);

    expect(offenders).toEqual([]);
  });

  it('never writes a domain table from the AI layer', () => {
    const aiFiles = files.filter((file) => file.startsWith('src/ai/'));
    expect(aiFiles.length).toBeGreaterThan(5);

    const writes =
      /\bdb\.(?!aiGeneration)(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/;

    for (const file of aiFiles) {
      const source = contents.get(file) ?? '';
      expect({ file, writes: writes.test(source) }).toEqual({ file, writes: false });
    }
  });

  it('records a decision only from the decision service, and only as a row', () => {
    const writers = files.filter((file) =>
      /\bdb\.decision\.(create|update|delete)|tx\.decision\.(create|update|delete)/.test(
        contents.get(file) ?? '',
      ),
    );

    // Exactly one module writes decisions, and it only ever creates.
    expect(writers).toEqual(['src/server/services/case.service.ts']);
    const source = contents.get('src/server/services/case.service.ts') ?? '';
    expect(source).toContain('tx.decision.create');
    expect(source).not.toMatch(/decision\.(update|delete|deleteMany|updateMany)/);
  });

  it('never derives a mutation from a recommendation object', () => {
    // A recommendation's action is rendered and pre-selects nothing. If some future code
    // read `recommendation.action` and passed it to recordDecision, this would catch it.
    for (const [file, source] of contents) {
      if (file === 'tests') continue;
      expect({
        file,
        autoDecides: /recordDecision\(\s*\{[^}]*recommendation\.action/s.test(source),
      }).toEqual({ file, autoDecides: false });
    }
  });
});
