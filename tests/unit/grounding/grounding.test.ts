import { describe, expect, it } from 'vitest';
import {
  MAX_DROPPED_SHARE,
  groundOutput,
  inventedNumbers,
  parseModelJson,
  unresolvableRefs,
  type Claim,
} from '@/ai/grounding';
import { citableIds, quotableNumbers } from '@/types/evidence';
import { briefSchema } from '@/ai/schemas/brief';
import { pack } from './fixtures';

/**
 * The grounding validator (Architecture.md §8).
 *
 * These are the tests that decide whether the product's central promise holds: that no
 * claim reaches a reader without a record behind it, and no number reaches a reader that
 * the model made up.
 */

interface Output {
  claims: Array<{ text: string; evidenceRefs: string[] }>;
}

const claimsOf = (output: Output): Claim[] =>
  output.claims.map((claim, index) => ({
    path: `claims[${index}]`,
    text: claim.text,
    evidenceRefs: claim.evidenceRefs,
  }));

const withoutClaims = (output: Output, dropped: ReadonlySet<string>): Output | null => {
  const kept = output.claims.filter((_, index) => !dropped.has(`claims[${index}]`));
  return kept.length > 0 ? { claims: kept } : null;
};

function ground(output: Output) {
  return groundOutput(output, { pack: pack(), claimsOf, withoutClaims });
}

describe('citable identifiers', () => {
  it('are exactly the records in the pack', () => {
    const ids = citableIds(pack());
    expect(ids.has('txn_8f2a1c')).toBe(true);
    expect(ids.has('cust_31bd90')).toBe(true);
    expect(ids.has('dev_7f31')).toBe(true);
    expect(ids.has('alr_a0db5cef')).toBe(true);
    expect(ids.has('txn_notreal')).toBe(false);
  });
});

describe('unresolvableRefs', () => {
  it('finds identifiers the pack does not contain', () => {
    const citable = citableIds(pack());
    expect(unresolvableRefs(['txn_8f2a1c'], citable)).toEqual([]);
    expect(unresolvableRefs(['txn_fabricated'], citable)).toEqual(['txn_fabricated']);
  });
});

describe('inventedNumbers', () => {
  const allowed = quotableNumbers(pack());

  it('accepts a figure that appears in the pack', () => {
    expect(inventedNumbers('The score reached 88 on that payment.', allowed)).toEqual([]);
    expect(inventedNumbers('Exposure stands at ₹2,84,500.', allowed)).toEqual([]);
    expect(inventedNumbers('The device was used by 4 accounts.', allowed)).toEqual([]);
  });

  it('catches a figure the model made up', () => {
    expect(inventedNumbers('Risk rose by 37% this week.', allowed)).toEqual(['37']);
    expect(inventedNumbers('Some ₹9,99,999 is exposed.', allowed)).toEqual(['9,99,999']);
  });

  it('allows small ordinals, which are language rather than data', () => {
    // "the first of three accounts" must not be treated as a fabricated statistic.
    expect(
      inventedNumbers('The first of 3 accounts was created on a new device.', allowed),
    ).toEqual([]);
  });

  it('ignores trailing punctuation when matching', () => {
    expect(inventedNumbers('The score was 88.', allowed)).toEqual([]);
  });
});

describe('groundOutput', () => {
  it('keeps a claim that cites a real record and quotes a real number', () => {
    const report = ground({
      claims: [{ text: 'One device served 4 accounts.', evidenceRefs: ['dev_7f31'] }],
    });

    expect(report.rejected).toBe(false);
    expect(report.droppedClaims).toBe(0);
    expect(report.output?.claims).toHaveLength(1);
    expect(report.failures).toEqual([]);
  });

  it('drops a claim whose every reference is fabricated', () => {
    // Three claims, so one drop stays below the rejection threshold and the surviving
    // output can be inspected.
    const report = ground({
      claims: [
        { text: 'One device served 4 accounts.', evidenceRefs: ['dev_7f31'] },
        { text: 'The payment settled in Mumbai.', evidenceRefs: ['txn_8f2a1c'] },
        { text: 'A second ring was found.', evidenceRefs: ['dev_notreal', 'cust_notreal'] },
      ],
    });

    expect(report.rejected).toBe(false);
    expect(report.droppedClaims).toBe(1);
    expect(report.output?.claims).toHaveLength(2);
    expect(report.failures[0]?.reason).toBe('UNRESOLVABLE_REFERENCE');
    expect(report.failures[0]?.detail).toContain('dev_notreal');
  });

  it('keeps a claim that cites one real record alongside a bad one', () => {
    // Partial support is still support; the claim is not unfounded.
    const report = ground({
      claims: [
        { text: 'The device is shared.', evidenceRefs: ['dev_7f31', 'dev_notreal'] },
        { text: 'Another payment settled.', evidenceRefs: ['txn_8f2a1c'] },
      ],
    });

    expect(report.droppedClaims).toBe(0);
    expect(report.output?.claims).toHaveLength(2);
  });

  it('drops a claim quoting a number absent from the pack', () => {
    const report = ground({
      claims: [
        { text: 'One device served 4 accounts.', evidenceRefs: ['dev_7f31'] },
        { text: 'The payment settled in Mumbai.', evidenceRefs: ['txn_8f2a1c'] },
        { text: 'Exposure climbed to 45000000 this week.', evidenceRefs: ['txn_8f2a1c'] },
      ],
    });

    expect(report.rejected).toBe(false);
    expect(report.droppedClaims).toBe(1);
    expect(report.failures[0]?.reason).toBe('INVENTED_NUMBER');
    expect(report.output?.claims).toHaveLength(2);
  });

  it('rejects the whole generation when half or more of the claims drop', () => {
    const report = ground({
      claims: [
        { text: 'One device served 4 accounts.', evidenceRefs: ['dev_7f31'] },
        { text: 'A ring was found.', evidenceRefs: ['dev_notreal'] },
      ],
    });

    // A half-hallucinated brief is worse than none.
    expect(report.droppedClaims / 2).toBeGreaterThanOrEqual(MAX_DROPPED_SHARE);
    expect(report.rejected).toBe(true);
    expect(report.output).toBeNull();
  });

  it('rejects a generation in which every claim is fabricated', () => {
    const report = ground({
      claims: [
        { text: 'Alpha.', evidenceRefs: ['txn_nope'] },
        { text: 'Beta.', evidenceRefs: ['cust_nope'] },
      ],
    });

    expect(report.rejected).toBe(true);
    expect(report.output).toBeNull();
    expect(report.failures).toHaveLength(2);
  });

  it('rejects a generation with no claims at all', () => {
    expect(ground({ claims: [] }).rejected).toBe(true);
  });

  it('drops a claim naming a metric key the pack does not define', () => {
    const report = groundOutput(
      { claims: [{ text: 'Risk is rising.', evidenceRefs: ['dev_7f31'] }] },
      {
        pack: pack(),
        claimsOf,
        withoutClaims,
        metricRefsOf: () => [{ path: 'claims[0]', key: 'inventedMetric' }],
      },
    );

    expect(report.failures[0]?.reason).toBe('UNKNOWN_METRIC');
    expect(report.rejected).toBe(true);
  });

  it('accepts a metric key the pack does define', () => {
    const report = groundOutput(
      { claims: [{ text: 'Risk is rising.', evidenceRefs: ['dev_7f31'] }] },
      {
        pack: pack(),
        claimsOf,
        withoutClaims,
        metricRefsOf: () => [{ path: 'claims[0]', key: 'compositeScore' }],
      },
    );

    expect(report.rejected).toBe(false);
    expect(report.failures).toEqual([]);
  });
});

describe('parseModelJson', () => {
  const valid = {
    headline: 'Risk is concentrated in one shared device this week.',
    drivers: [
      {
        claim: 'A single device served four separate accounts.',
        evidenceRefs: ['dev_7f31'],
        metricRef: 'compositeScore',
        direction: 'UP',
      },
    ],
    whatChanged: 'The device appeared for the first time inside this window.',
    recommendedFocus: ['Review the four accounts on that device.'],
    insufficientEvidence: [],
    confidence: 0.74,
  };

  it('parses a clean JSON response', () => {
    const result = parseModelJson(JSON.stringify(valid), briefSchema);
    expect(result.ok).toBe(true);
  });

  it('recovers a response wrapped in a fenced code block', () => {
    const result = parseModelJson('```json\n' + JSON.stringify(valid) + '\n```', briefSchema);
    expect(result.ok).toBe(true);
  });

  it('recovers a response with a prose preamble', () => {
    const result = parseModelJson(
      `Here is the brief you asked for:\n${JSON.stringify(valid)}`,
      briefSchema,
    );
    expect(result.ok).toBe(true);
  });

  it('fails rather than repairing output that does not match the schema', () => {
    const result = parseModelJson(JSON.stringify({ headline: 'too short' }), briefSchema);
    expect(result.ok).toBe(false);
  });

  it('fails on output that is not JSON at all', () => {
    expect(parseModelJson('I cannot help with that.', briefSchema).ok).toBe(false);
  });

  it('rejects a driver that cites nothing', () => {
    // A claim with no evidence cannot be constructed; the schema stops it before
    // grounding ever sees it.
    const result = parseModelJson(
      JSON.stringify({ ...valid, drivers: [{ ...valid.drivers[0], evidenceRefs: [] }] }),
      briefSchema,
    );
    expect(result.ok).toBe(false);
  });

  it('rejects an identifier that is not shaped like a record id', () => {
    const result = parseModelJson(
      JSON.stringify({
        ...valid,
        drivers: [{ ...valid.drivers[0], evidenceRefs: ['the shared device'] }],
      }),
      briefSchema,
    );
    expect(result.ok).toBe(false);
  });
});

describe('numerals inside record identifiers', () => {
  it('does not read a figure out of an identifier the claim cites', () => {
    // `cust_5d5641` contains "5641" and `dev_7f31` contains "31". Naming a record in prose
    // is exactly what this product asks a model to do, and an earlier version of this
    // check rejected a fully grounded copilot answer for doing it.
    const text = 'Device dev_7f31 is linked to cust_5d5641, cust_4c613e and cust_88b6f3.';
    expect(inventedNumbers(text, new Set())).toEqual([]);
  });

  it('still catches a real figure written beside an identifier', () => {
    const text = 'Device dev_7f31 carried 4,820 payments.';
    expect(inventedNumbers(text, new Set())).toEqual(['4,820']);
    // And accepts it once the pack contains it.
    expect(inventedNumbers(text, new Set(['4820']))).toEqual([]);
  });

  it('is not fooled by something that merely looks like an identifier', () => {
    // Only the product's own prefixes are treated as identifiers; anything else is prose
    // and its numerals are still checked.
    expect(inventedNumbers('order_99812 was refunded.', new Set())).toEqual(['99812']);
  });
});
