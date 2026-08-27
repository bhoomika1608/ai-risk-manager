import { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError } from '@/lib/errors';
import type * as AiClient from '@/ai/client';

type AiClientModule = typeof AiClient;

/**
 * The generation pipeline end to end against the seeded database, with the provider
 * stubbed. No test here calls a live model (Rules.md §11) — what is under test is the
 * pipeline's treatment of a given response, not the model.
 */

const provider = vi.hoisted(() => ({
  reply: '' as string,
  fail: null as Error | null,
  calls: 0,
}));

vi.mock('@/ai/client', async () => {
  const actual = await vi.importActual<AiClientModule>('@/ai/client');
  return {
    ...actual,
    isAiEnabled: () => true,
    complete: vi.fn(async () => {
      provider.calls += 1;
      if (provider.fail) throw provider.fail;
      return {
        text: provider.reply,
        model: 'claude-opus-5',
        inputTokens: 1_200,
        outputTokens: 300,
        latencyMs: 42,
      };
    }),
  };
});

const { buildEvidencePack } = await import('@/server/services/evidence.service');
const { generateRiskBrief } = await import('@/ai/brief');
const { citableIds, quotableNumbers } = await import('@/types/evidence');

const db = new PrismaClient();
afterAll(async () => db.$disconnect());

beforeEach(() => {
  provider.calls = 0;
  provider.fail = null;
});

afterEach(async () => {
  await db.aiGeneration.deleteMany({});
});

/** Builds a reply that cites real records from the pack it was given. */
function goodReply(refs: string[], metricKey: string): string {
  return JSON.stringify({
    headline: 'Risk is concentrated in a small number of accounts this week.',
    drivers: [
      {
        claim: 'A single device is being used by several separate customer accounts.',
        evidenceRefs: refs.slice(0, 2),
        metricRef: metricKey,
        direction: 'UP',
      },
      {
        claim: 'High-scoring payments cluster in one merchant category.',
        evidenceRefs: refs.slice(0, 1),
        metricRef: metricKey,
        direction: 'UP',
      },
    ],
    whatChanged: 'The concentration appeared inside the current window.',
    recommendedFocus: ['Review the accounts sharing that device.'],
    insufficientEvidence: [],
    confidence: 0.5,
  });
}

describe('evidence pack', () => {
  it('is bounded, hashed and carries computed metrics with stable record ids', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    expect(pack).not.toBeNull();
    if (!pack) return;

    expect(pack.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(pack.confidence).toBeGreaterThan(0);
    expect(pack.confidence).toBeLessThanOrEqual(0.95);
    expect(Object.keys(pack.computed.metrics).length).toBeGreaterThan(3);
    expect(pack.records.transactions.length).toBeLessThanOrEqual(12);
    expect(pack.records.alerts.length).toBeLessThanOrEqual(8);

    for (const id of citableIds(pack)) {
      expect(id).toMatch(/^(txn|cust|dev|alr)_/);
    }
  });

  it('is deterministic: the same window hashes the same twice', async () => {
    const first = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '7d' });
    const second = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '7d' });
    expect(second?.hash).toBe(first?.hash);
  });

  it('carries no raw contact detail to the model', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    for (const customer of pack?.records.customers ?? []) {
      // Masked form only — the model never sees an address (Rules.md §7.16).
      expect(customer.emailMasked).toMatch(/^.\*\*\*@.\*\*\*$/);
    }
    expect(JSON.stringify(pack)).not.toMatch(/@(gmail|outlook|yahoo|protonmail|rediffmail)/);
  });

  it('builds a transaction pack whose signals match the stored decomposition', async () => {
    const scored = await db.riskScore.findFirst({
      where: { score: { gte: 60 } },
      orderBy: { score: 'desc' },
      select: { transactionId: true },
    });
    if (!scored) throw new Error('no scored transactions');

    const pack = await buildEvidencePack({
      scopeType: 'TRANSACTION',
      scopeId: scored.transactionId,
    });
    const stored = await db.signal.count({ where: { transactionId: scored.transactionId } });

    expect(pack?.scope).toEqual({ type: 'TRANSACTION', id: scored.transactionId });
    expect(pack?.computed.topSignals).toHaveLength(stored);
    expect(citableIds(pack!).has(scored.transactionId)).toBe(true);
  });

  it('collapses a subject signal that recurs into one finding with a fire count', async () => {
    // A rule fires per payment, so a busy customer can carry the same wording dozens of
    // times. The pack must read as one finding that recurred, not dozens of findings.
    const busiest = await db.signal.groupBy({
      by: ['ruleId'],
      _count: true,
      orderBy: { _count: { ruleId: 'desc' } },
      take: 1,
    });
    const ruleId = busiest[0]?.ruleId;
    if (!ruleId) throw new Error('no signals');

    const sample = await db.signal.findFirst({
      where: { ruleId },
      select: { transaction: { select: { customerId: true } } },
    });
    const customerId = sample?.transaction.customerId;
    if (!customerId) throw new Error('no customer');

    const pack = await buildEvidencePack({ scopeType: 'CUSTOMER', scopeId: customerId });
    if (!pack) throw new Error('no pack');

    const keys = pack.computed.topSignals.map((signal) => `${signal.ruleId}::${signal.label}`);
    expect(new Set(keys).size).toBe(keys.length);

    for (const signal of pack.computed.topSignals) {
      expect(signal.fires).toBeGreaterThanOrEqual(1);
      expect(signal.ruleName.length).toBeGreaterThan(0);
    }
  });

  it('returns null for a transaction that does not exist', async () => {
    expect(await buildEvidencePack({ scopeType: 'TRANSACTION', scopeId: 'txn_nope' })).toBeNull();
  });
});

describe('generation pipeline', () => {
  it('renders a grounded brief and records its provenance', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    provider.reply = goodReply([...citableIds(pack)], 'compositeScore');
    const result = await generateRiskBrief(pack, { allowCache: false });

    expect(result.output.drivers.length).toBeGreaterThan(0);
    expect(result.cached).toBe(false);
    expect(result.droppedClaims).toBe(0);

    // Every claim cites a record that exists in the pack.
    const citable = citableIds(pack);
    for (const driver of result.output.drivers) {
      expect(driver.evidenceRefs.length).toBeGreaterThan(0);
      expect(driver.evidenceRefs.some((ref) => citable.has(ref))).toBe(true);
    }

    const row = await db.aiGeneration.findFirst({ where: { kind: 'BRIEF' } });
    expect(row?.evidenceHash).toBe(pack.hash);
    expect(row?.model).toBe('claude-opus-5');
    expect(row?.promptVersion).toContain('brief-v1');
    expect(row?.inputTokens).toBe(1_200);
    expect(row?.latencyMs).toBe(42);
  });

  it('substitutes every displayed figure from the pack, never from the model', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    provider.reply = goodReply([...citableIds(pack)], 'exposure');
    const result = await generateRiskBrief(pack, { allowCache: false });

    for (const driver of result.output.drivers) {
      expect(driver.metricValue).toBe(pack.computed.metrics.exposure?.display);
      expect(driver.metricLabel).toBe(pack.computed.metrics.exposure?.label);
    }
    // Confidence is computed from evidence completeness, not taken from the reply's 0.5.
    expect(result.output.confidence).toBe(pack.confidence);
  });

  it('leaves no AI-originated numeral in the rendered output', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    provider.reply = goodReply([...citableIds(pack)], 'compositeScore');
    const result = await generateRiskBrief(pack, { allowCache: false });

    const quotable = quotableNumbers(pack);
    const prose = [
      result.output.headline,
      result.output.whatChanged,
      ...result.output.drivers.map((driver) => driver.claim),
    ].join(' ');

    const { inventedNumbers } = await import('@/ai/grounding');
    expect(inventedNumbers(prose, quotable)).toEqual([]);
  });

  it('rejects a reply whose claims cite fabricated records', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    provider.reply = goodReply(['txn_fabricated', 'cust_fabricated'], 'compositeScore');

    await expect(generateRiskBrief(pack, { allowCache: false })).rejects.toMatchObject({
      code: 'AI_UNGROUNDED',
    });

    // The failure is recorded, which is what makes drift measurable.
    const row = await db.aiGeneration.findFirst({ where: { kind: 'BRIEF' } });
    expect(row?.groundingFailures).toBeGreaterThan(0);
    expect(row?.output).toMatchObject({ withheld: true });
  });

  it('rejects a reply that invents a number', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    const refs = [...citableIds(pack)];
    provider.reply = JSON.stringify({
      headline: 'Risk rose sharply across the window.',
      drivers: [
        {
          claim: 'Exposure reached 987654321 rupees across the flagged accounts.',
          evidenceRefs: refs.slice(0, 1),
          metricRef: 'compositeScore',
          direction: 'UP',
        },
        {
          claim: 'A further 55555 payments were affected by the same pattern.',
          evidenceRefs: refs.slice(0, 1),
          metricRef: 'compositeScore',
          direction: 'UP',
        },
      ],
      whatChanged: 'The concentration appeared inside the current window.',
      recommendedFocus: ['Review the accounts.'],
      insufficientEvidence: [],
      confidence: 0.9,
    });

    await expect(generateRiskBrief(pack, { allowCache: false })).rejects.toMatchObject({
      code: 'AI_UNGROUNDED',
    });
  });

  it('rejects a malformed reply rather than repairing it', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    provider.reply = 'I am unable to produce that analysis.';
    await expect(generateRiskBrief(pack, { allowCache: false })).rejects.toMatchObject({
      code: 'AI_MALFORMED',
    });
  });

  it('surfaces a provider failure as AI_UNAVAILABLE', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    provider.fail = new AiError(
      'AI_UNAVAILABLE',
      'timeout',
      'AI analysis is unavailable right now.',
    );
    await expect(generateRiskBrief(pack, { allowCache: false })).rejects.toMatchObject({
      code: 'AI_UNAVAILABLE',
    });
  });

  it('never fabricates a fallback when a generation fails', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    provider.reply = 'not json';
    const outcome = await generateRiskBrief(pack, { allowCache: false }).catch(
      (error: unknown) => error,
    );
    // The pipeline throws; it does not return plausible-looking prose (Rules.md §7.11).
    expect(outcome).toBeInstanceOf(AiError);
  });
});

describe('caching', () => {
  it('reuses a generation for the same evidence and marks it cached', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    provider.reply = goodReply([...citableIds(pack)], 'compositeScore');
    const first = await generateRiskBrief(pack, { allowCache: false });
    expect(provider.calls).toBe(1);

    const second = await generateRiskBrief(pack);
    expect(provider.calls).toBe(1);
    expect(second.cached).toBe(true);
    expect(second.output.headline).toBe(first.output.headline);
  });

  it('does not reuse a generation once the evidence has changed', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    provider.reply = goodReply([...citableIds(pack)], 'compositeScore');
    await generateRiskBrief(pack, { allowCache: false });

    // A different hash is a different pack; the cache is keyed on it precisely so a
    // brief cannot outlive the numbers it describes.
    const moved = { ...pack, hash: 'b'.repeat(64) };
    await generateRiskBrief(moved);
    expect(provider.calls).toBe(2);
  });

  it('never serves a withheld generation from the cache', async () => {
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    provider.reply = goodReply(['txn_fabricated'], 'compositeScore');
    await generateRiskBrief(pack, { allowCache: false }).catch(() => null);

    provider.reply = goodReply([...citableIds(pack)], 'compositeScore');
    const result = await generateRiskBrief(pack);
    expect(result.cached).toBe(false);
    expect(provider.calls).toBe(2);
  });
});

describe('investigation synthesis', () => {
  it('renders a finding whose figures come from the pack and always offers alternatives', async () => {
    const { synthesizeInvestigation } = await import('@/ai/investigate');
    const customer = await db.customer.findFirstOrThrow({
      where: { transactions: { some: {} } },
      select: { id: true },
    });

    const pack = await buildEvidencePack({ scopeType: 'CUSTOMER', scopeId: customer.id });
    if (!pack) throw new Error('no pack');

    const refs = [...citableIds(pack)];
    provider.reply = JSON.stringify({
      patternName: 'Shared device across accounts',
      finding: 'Several accounts appear to be operated from a single device.',
      scope: {
        entityRefs: refs.slice(0, 3),
        transactionCountRef: 'transactionCount',
        exposureRef: 'totalValue',
      },
      narrative: [
        {
          step: 'The accounts first transacted within a short span of each other.',
          evidenceRefs: refs.slice(0, 2),
        },
        {
          step: 'Their payments share a device fingerprint.',
          evidenceRefs: refs.slice(0, 1),
        },
      ],
      alternativeExplanations: ['A shared household or office device.'],
      confidence: 0.7,
    });

    const result = await synthesizeInvestigation(pack, { allowCache: false });

    expect(result.output.alternativeExplanations.length).toBeGreaterThan(0);
    expect(result.output.narrative.length).toBeGreaterThan(0);
    expect(result.output.scope.transactionCountValue).toBe(
      pack.computed.metrics.transactionCount?.display,
    );
    expect(result.output.scope.exposureValue).toBe(pack.computed.metrics.totalValue?.display);
    // Confidence is computed from evidence completeness, not taken from the reply's 0.7.
    expect(result.output.confidence).toBe(pack.confidence);

    const row = await db.aiGeneration.findFirst({ where: { kind: 'INVESTIGATION' } });
    expect(row?.promptVersion).toContain('investigate-v1');
  });

  it('rejects a synthesis with no alternative explanation at the schema', async () => {
    const { investigateSchema } = await import('@/ai/schemas/investigate');
    const base = {
      patternName: 'Shared device',
      finding: 'Several accounts share one device.',
      scope: { entityRefs: ['cust_a1'], transactionCountRef: 'x', exposureRef: 'y' },
      narrative: [{ step: 'They transacted together in one hour.', evidenceRefs: ['cust_a1'] }],
      confidence: 0.5,
    };

    expect(investigateSchema.safeParse({ ...base, alternativeExplanations: [] }).success).toBe(
      false,
    );
    expect(
      investigateSchema.safeParse({ ...base, alternativeExplanations: ['A shared office.'] })
        .success,
    ).toBe(true);
  });
});

describe('recommendation', () => {
  it('renders advice grounded in the frozen evidence, with a non-empty verify list', async () => {
    const { recommendAction } = await import('@/ai/recommend');
    const customer = await db.customer.findFirstOrThrow({
      where: { transactions: { some: {} } },
      select: { id: true },
    });

    const pack = await buildEvidencePack({ scopeType: 'CUSTOMER', scopeId: customer.id });
    if (!pack) throw new Error('no pack');

    const refs = [...citableIds(pack)];
    provider.reply = JSON.stringify({
      action: 'ESCALATE',
      headline: 'Escalate for a second review of the shared-device link.',
      rationale:
        'The accounts share a device and formed close together, but nothing here rules out a shared household.',
      evidenceRefs: refs.slice(0, 3),
      reversible: true,
      humanMustVerify: [
        'Whether the billing addresses corroborate the device link.',
        'Whether any of these accounts has prior successful history.',
      ],
      confidence: 0.8,
    });

    const result = await recommendAction(pack, {
      caseId: 'CASE-2026-9999',
      reason: 'Four accounts share one device.',
      allowCache: false,
    });

    expect(result.output.action).toBe('ESCALATE');
    expect(result.output.humanMustVerify.length).toBeGreaterThan(0);
    expect(result.output.confidence).toBe(pack.confidence);
    for (const ref of result.output.evidenceRefs) {
      expect(citableIds(pack).has(ref)).toBe(true);
    }

    const row = await db.aiGeneration.findFirst({ where: { kind: 'RECOMMENDATION' } });
    expect(row?.promptVersion).toContain('recommend-v1');
    // Attached to the case, so it appears in that case's audit trail.
    expect(row?.caseId).toBe('CASE-2026-9999');
    expect(result.generationId).toBe(row?.id);
  });

  it('rejects a recommendation with an empty verify list at the schema', async () => {
    const { recommendSchema } = await import('@/ai/schemas/recommend');
    const base = {
      action: 'APPROVE' as const,
      headline: 'Approve as confirmed fraud.',
      rationale: 'The device link and the timing together are convincing enough to act.',
      evidenceRefs: ['cust_a1'],
      reversible: false,
      confidence: 0.7,
    };

    expect(recommendSchema.safeParse({ ...base, humanMustVerify: [] }).success).toBe(false);
    expect(
      recommendSchema.safeParse({
        ...base,
        humanMustVerify: ['Whether the addresses corroborate the link.'],
      }).success,
    ).toBe(true);
  });

  it('withholds a recommendation whose rationale cites nothing real', async () => {
    const { recommendAction } = await import('@/ai/recommend');
    const pack = await buildEvidencePack({ scopeType: 'PORTFOLIO', window: '30d' });
    if (!pack) throw new Error('no pack');

    provider.reply = JSON.stringify({
      action: 'APPROVE',
      headline: 'Approve; this account ring is plainly coordinated.',
      rationale: 'The accounts moved money in lockstep across three days, which is decisive.',
      evidenceRefs: ['txn_fabricated1', 'cust_fabricated2'],
      reversible: false,
      humanMustVerify: ['Whether the accounts have any legitimate shared history.'],
      confidence: 0.95,
    });

    await expect(
      recommendAction(pack, { caseId: 'CASE-2026-9998', reason: 'Test', allowCache: false }),
    ).rejects.toBeInstanceOf(AiError);
  });
});
