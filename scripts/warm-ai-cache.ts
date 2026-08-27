import { readFileSync } from 'node:fs';
import { buildEvidencePack } from '@/server/services/evidence.service';
import { generateRiskBrief } from '@/ai/brief';
import { explainTransactionRisk } from '@/ai/explain';
import { synthesizeInvestigation } from '@/ai/investigate';
import { isAiEnabled } from '@/ai/client';
import { db } from '@/lib/db';
import type { SeedManifest } from '../prisma/seed/manifest.ts';

/**
 * Pre-generates the demo path's AI outputs (`pnpm ai:warm`, Phases.md Phase 10 task 7).
 *
 * The point is resilience, not speed. Every generation is keyed on its evidence hash, so a
 * warmed output is served later from `AiGeneration` with a visible "Cached" badge. If the
 * provider is unreachable during the demo, the panels show **genuinely generated** content
 * that was grounded and validated when it was made — never fabricated filler, and never
 * silently presented as fresh.
 *
 * Warming does not weaken any guarantee: each call goes through the same pipeline, so
 * anything that fails grounding is withheld here exactly as it would be live.
 */

async function main(): Promise<void> {
  const report = (line: string) => process.stdout.write(`${line}\n`);

  if (!isAiEnabled()) {
    report('');
    report('  AI is switched off (AI_ENABLED=false), so there is nothing to warm.');
    report('  Every panel will show its disabled state, which is the intended behaviour.');
    report('');
    return;
  }

  const manifest: SeedManifest = JSON.parse(
    readFileSync('prisma/seed-manifest.json', 'utf8'),
  ) as SeedManifest;

  let warmed = 0;
  let withheld = 0;

  const attempt = async (label: string, run: () => Promise<{ cached: boolean }>) => {
    try {
      const result = await run();
      warmed += 1;
      report(`  ok       ${label}${result.cached ? ' (already cached)' : ''}`);
    } catch (error) {
      // A withheld generation is a correct outcome, not a script failure: the pipeline
      // refused to show something it could not verify.
      withheld += 1;
      report(`  withheld ${label} — ${error instanceof Error ? error.message : 'failed'}`);
    }
  };

  report('');

  // 1. The portfolio brief, in the window the demo opens on.
  for (const window of ['7d', '30d'] as const) {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window });
    if (pack) await attempt(`brief ${window}`, () => generateRiskBrief(pack, { allowCache: true }));
  }

  // 2. The highest-scoring payment — the one a demo opens to show the decomposition.
  const scored = await db.riskScore.findFirst({
    orderBy: { score: 'desc' },
    select: { transactionId: true },
  });
  if (scored) {
    const pack = await buildEvidencePack({
      scopeType: 'TRANSACTION',
      scopeId: scored.transactionId,
    });
    if (pack) {
      await attempt(`explain ${scored.transactionId}`, () =>
        explainTransactionRisk(pack, { allowCache: true }),
      );
    }
  }

  // 3. The planted scenario subjects, which are what the investigation beats open.
  const subjects = new Set<string>();
  for (const scenario of manifest.scenarios) {
    for (const id of scenario.customerIds.slice(0, 1)) subjects.add(`CUSTOMER:${id}`);
    for (const id of scenario.deviceIds ?? []) subjects.add(`DEVICE:${id}`);
  }

  for (const subject of subjects) {
    const [type, id] = subject.split(':') as ['CUSTOMER' | 'DEVICE', string];
    const pack = await buildEvidencePack({ scopeType: type, scopeId: id, window: '30d' });
    if (pack) {
      await attempt(`investigate ${subject}`, () =>
        synthesizeInvestigation(pack, { allowCache: true }),
      );
    }
  }

  report('');
  report(`  ${warmed} generations cached, ${withheld} withheld as unverifiable.`);
  report('');
}

await main();
await db.$disconnect();
