import 'server-only';
import type { z } from 'zod';
import { citableIds, quotableNumbers, type EvidencePack } from '@/types/evidence';
import { logger } from '@/lib/logger';

/**
 * The grounding validator (Architecture.md §8, Rules.md §7.4).
 *
 * This is the single most important safeguard in the codebase. Model output is treated as
 * a proposal, never as fact:
 *
 *  1. Every cited identifier must exist in the pack the model was given.
 *  2. Every numeral in the prose must appear in the pack's computed values.
 *  3. A claim failing either is dropped and logged, never repaired or softened.
 *  4. If half or more of the claims drop, the whole generation is rejected — a
 *     half-hallucinated brief is worse than none at all.
 *
 * Resolving against the pack rather than re-querying is deliberate: the pack was itself
 * built from the database moments earlier and is hashed, so it *is* the record set, and
 * checking against it cannot drift between the two reads.
 */

export const MAX_DROPPED_SHARE = 0.5;

export interface Claim {
  /** Where this claim sits in the output, for the drop log. */
  path: string;
  text: string;
  evidenceRefs: string[];
}

export interface GroundingFailure {
  path: string;
  reason: 'UNRESOLVABLE_REFERENCE' | 'INVENTED_NUMBER' | 'UNKNOWN_METRIC';
  detail: string;
}

export interface GroundingReport<T> {
  /** Null when the generation was rejected outright. */
  output: T | null;
  keptClaims: number;
  droppedClaims: number;
  failures: GroundingFailure[];
  rejected: boolean;
}

/**
 * Numerals a model may write without citing anything.
 *
 * Ordinals and small counts ("the first of three accounts") are language, not data. The
 * threshold is deliberately low: anything that could be a metric must come from the pack.
 */
const FREE_NUMERALS = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);

const NUMERAL_PATTERN = /\d[\d,.]*/g;

/**
 * Record identifiers contain digits — `cust_5d5641`, `dev_7f31` — and a model naming one
 * in its prose is doing exactly what this product asks of it. Scanning the raw text would
 * read "5641" out of a cited identifier and reject the claim as an invented figure, which
 * cost a fully grounded copilot answer before this existed. Identifiers are removed first;
 * whether each one is real is `unresolvableRefs`' job, not this one's.
 */
const IDENTIFIER_PATTERN = /\b(?:txn|cust|dev|pm|dsp|alr|sig)_[a-z0-9]+\b/gi;

/** Numbers written into prose that are absent from the pack. */
export function inventedNumbers(text: string, allowed: ReadonlySet<string>): string[] {
  const prose = text.replaceAll(IDENTIFIER_PATTERN, ' ');
  const found = prose.match(NUMERAL_PATTERN) ?? [];
  const invented: string[] = [];

  for (const raw of found) {
    const bare = raw.replace(/[.,]$/, '');
    const stripped = bare.replaceAll(',', '');

    if (FREE_NUMERALS.has(stripped)) continue;
    if (allowed.has(bare) || allowed.has(stripped)) continue;

    const numeric = Number(stripped);
    if (Number.isFinite(numeric) && allowed.has(String(numeric))) continue;
    if (Number.isFinite(numeric) && allowed.has(String(Math.round(numeric)))) continue;

    invented.push(bare);
  }

  return invented;
}

export function unresolvableRefs(refs: readonly string[], citable: ReadonlySet<string>): string[] {
  return refs.filter((ref) => !citable.has(ref));
}

export interface ValidateOptions<TIn, TOut> {
  pack: EvidencePack;
  /** Pulls the checkable claims out of a parsed output. */
  claimsOf: (output: TIn) => Claim[];
  /** Rebuilds the output with the failing claims removed. Returns null if nothing usable remains. */
  withoutClaims: (output: TIn, dropped: ReadonlySet<string>) => TOut | null;
  /** Metric keys the output names, checked against the pack. */
  metricRefsOf?: (output: TIn) => Array<{ path: string; key: string }>;
}

export function groundOutput<TIn, TOut>(
  parsed: TIn,
  options: ValidateOptions<TIn, TOut>,
): GroundingReport<TOut> {
  const citable = citableIds(options.pack);
  const quotable = quotableNumbers(options.pack);
  const metricKeys = new Set(Object.keys(options.pack.computed.metrics));

  const failures: GroundingFailure[] = [];
  const dropped = new Set<string>();
  const claims = options.claimsOf(parsed);

  for (const claim of claims) {
    const badRefs = unresolvableRefs(claim.evidenceRefs, citable);
    if (badRefs.length === claim.evidenceRefs.length) {
      // Nothing it cited exists. The claim has no support at all.
      dropped.add(claim.path);
      failures.push({
        path: claim.path,
        reason: 'UNRESOLVABLE_REFERENCE',
        detail: `cited ${badRefs.join(', ')}`,
      });
      continue;
    }

    const invented = inventedNumbers(claim.text, quotable);
    if (invented.length > 0) {
      dropped.add(claim.path);
      failures.push({
        path: claim.path,
        reason: 'INVENTED_NUMBER',
        detail: `wrote ${invented.join(', ')}`,
      });
    }
  }

  for (const { path, key } of options.metricRefsOf?.(parsed) ?? []) {
    if (metricKeys.has(key)) continue;
    dropped.add(path);
    failures.push({ path, reason: 'UNKNOWN_METRIC', detail: `named ${key}` });
  }

  const total = claims.length;
  const droppedCount = dropped.size;
  const rejected = total === 0 || droppedCount / total >= MAX_DROPPED_SHARE;

  if (failures.length > 0) {
    logger.warn('grounding failure', {
      scope: options.pack.scope.type,
      scopeId: options.pack.scope.id,
      evidenceHash: options.pack.hash,
      total,
      dropped: droppedCount,
      rejected,
      reasons: failures.map((failure) => `${failure.path}:${failure.reason}`),
    });
  }

  if (rejected) {
    return {
      output: null,
      keptClaims: total - droppedCount,
      droppedClaims: droppedCount,
      failures,
      rejected: true,
    };
  }

  const output = options.withoutClaims(parsed, dropped);
  return {
    output,
    keptClaims: total - droppedCount,
    droppedClaims: droppedCount,
    failures,
    rejected: output === null,
  };
}

/**
 * Parses model output against its schema, with one repair attempt.
 *
 * The repair only strips the wrappers a model commonly adds — a prose preamble, a fenced
 * code block. It never edits the content: repairing the *substance* of a malformed answer
 * would be the model's job done by us, and we would have no idea what we had changed.
 */
export function parseModelJson<T>(
  raw: string,
  schema: z.ZodType<T>,
): { ok: true; value: T } | { ok: false; reason: string } {
  const attempts = [raw, extractJsonBlock(raw)].filter(
    (candidate): candidate is string => typeof candidate === 'string' && candidate.length > 0,
  );

  for (const attempt of attempts) {
    try {
      const parsed: unknown = JSON.parse(attempt);
      const result = schema.safeParse(parsed);
      if (result.success) return { ok: true, value: result.data };
    } catch {
      // Try the next candidate.
    }
  }

  return { ok: false, reason: 'Model output did not match the required schema' };
}

function extractJsonBlock(raw: string): string | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) return fenced[1].trim();

  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  return start !== -1 && end > start ? raw.slice(start, end + 1) : null;
}
