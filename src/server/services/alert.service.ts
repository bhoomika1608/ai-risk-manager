import 'server-only';
import type { AlertSeverity, EntityType, RiskBand } from '@prisma/client';
import { db } from '@/lib/db';
import { logger } from '@/lib/logger';
import { RULES } from '@/domain/risk-engine/registry';
import { exposurePaise } from '@/domain/risk-engine/score';
import { MS_PER_HOUR } from '@/domain/stats/windows';
import type { AlertScope, RuleSeverity } from '@/domain/risk-engine/types';

/**
 * Alert generation (PRD §6.9).
 *
 * The queue is what an operator actually works, so its job is to be short and ordered,
 * not complete. Repeat fires of one rule against one entity collapse into a single item
 * with a count, and anomalies raise alerts alongside rules because some findings — a
 * platform-wide failure surge — exist only at the aggregate level.
 */

const DEDUP_BUCKET_MS = 6 * MS_PER_HOUR;

/**
 * Rules that observe a multi-day window describe a standing condition rather than an
 * event: a device shared across four accounts is one finding for as long as it is true.
 * Bucketing those at six hours would raise the same alert four times a day.
 */
const STANDING_CONDITION_RULES = new Set([
  'DEV_SHARED_MULTI_CUST',
  'NET_LINKED_CLUSTER',
  'CB_COHORT_RISK',
  'CB_HISTORY',
]);
const STANDING_BUCKET_MS = 7 * 24 * MS_PER_HOUR;

const RULE_BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

const SEVERITY_RANK: Record<AlertSeverity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

const RULE_SEVERITY_TO_ALERT: Record<RuleSeverity, AlertSeverity> = {
  CRITICAL: 'CRITICAL',
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  LOW: 'LOW',
};

const SCOPE_TO_ENTITY: Record<AlertScope, EntityType> = {
  CUSTOMER: 'CUSTOMER',
  DEVICE: 'DEVICE',
  TRANSACTION: 'TRANSACTION',
  COHORT: 'COHORT',
};

export interface AlertGenerationResult {
  alerts: number;
  fromSignals: number;
  fromAnomalies: number;
  collapsed: number;
}

interface AlertDraft {
  dedupKey: string;
  severity: AlertSeverity;
  title: string;
  entityType: EntityType;
  entityId: string;
  signalIds: string[];
  transactionIds: string[];
  peakScore: number;
  exposure: bigint;
  createdAt: Date;
  fires: number;
  /** Distinct entities folded into a rollup; absent on individual alerts. */
  entityIds?: Set<string>;
  /** Titles of every finding correlated into this alert, strongest first. */
  contributing?: string[];
}

export async function generateAlerts(): Promise<AlertGenerationResult> {
  const signals = await db.signal.findMany({
    select: {
      id: true,
      ruleId: true,
      transactionId: true,
      label: true,
      groupKey: true,
      createdAt: true,
      transaction: {
        select: {
          id: true,
          customerId: true,
          deviceId: true,
          amountPaise: true,
          status: true,
          createdAt: true,
          riskScore: { select: { score: true, band: true } },
        },
      },
    },
  });

  const drafts = new Map<string, AlertDraft>();
  let collapsed = 0;

  for (const signal of signals) {
    const rule = RULE_BY_ID.get(signal.ruleId);
    if (!rule) continue;

    const transaction = signal.transaction;
    const entityId = resolveEntityId(rule.alertScope, transaction, signal.groupKey);
    if (!entityId) continue;

    const bucketMs = STANDING_CONDITION_RULES.has(rule.id) ? STANDING_BUCKET_MS : DEDUP_BUCKET_MS;
    const bucket = Math.floor(transaction.createdAt.getTime() / bucketMs);
    const dedupKey = `${signal.ruleId}:${rule.alertScope}:${entityId}:${bucket}`;

    const score = transaction.riskScore?.score ?? 0;
    const band = transaction.riskScore?.band ?? 'LOW';
    const exposure = exposurePaise([
      { amountPaise: transaction.amountPaise, status: transaction.status, score, band },
    ]);

    const existing = drafts.get(dedupKey);
    if (existing) {
      collapsed += 1;
      existing.fires += 1;
      existing.entityIds?.add(transaction.customerId);
      if (existing.signalIds.length < 25) existing.signalIds.push(signal.id);
      if (existing.transactionIds.length < 25) existing.transactionIds.push(transaction.id);
      existing.peakScore = Math.max(existing.peakScore, score);
      existing.exposure += exposure;
      if (transaction.createdAt > existing.createdAt) existing.createdAt = transaction.createdAt;
      continue;
    }

    drafts.set(dedupKey, {
      dedupKey,
      severity: escalate(RULE_SEVERITY_TO_ALERT[rule.severity], band),
      title: `${rule.name} — ${signal.label}`,
      entityType: SCOPE_TO_ENTITY[rule.alertScope],
      entityId,
      signalIds: [signal.id],
      transactionIds: [transaction.id],
      peakScore: score,
      exposure,
      createdAt: transaction.createdAt,
      fires: 1,
      entityIds: new Set([transaction.customerId]),
    });
  }

  const anomalyDrafts = await draftsFromAnomalies();
  for (const draft of anomalyDrafts) drafts.set(draft.dedupKey, draft);

  const budgeted = applyAlertBudget([...drafts.values()]);
  const correlated = correlateBySubject(budgeted);
  const fromSignals = correlated.filter((draft) => !draft.dedupKey.startsWith('ROLLUP:')).length;
  const ranked = rankAlerts(correlated);

  await db.alert.deleteMany();
  await db.alert.createMany({
    data: ranked.map((draft) => ({
      id: `alr_${hash(draft.dedupKey)}`,
      severity: draft.severity,
      title: draft.title,
      entityType: draft.entityType,
      entityId: draft.entityId,
      exposurePaise: draft.exposure,
      dedupKey: draft.dedupKey,
      signalIds: {
        signalIds: draft.signalIds.slice(0, 25),
        transactionIds: draft.transactionIds.slice(0, 25),
        fires: draft.fires,
        peakScore: draft.peakScore,
        ...(draft.entityIds ? { relatedEntities: [...draft.entityIds].slice(0, 25) } : {}),
        ...(draft.contributing && draft.contributing.length > 1
          ? { contributingFindings: draft.contributing.slice(0, 10) }
          : {}),
      },
      status: 'OPEN' as const,
      createdAt: draft.createdAt,
    })),
    skipDuplicates: true,
  });

  logger.info('alert generation complete', {
    alerts: ranked.length,
    fromSignals,
    fromAnomalies: anomalyDrafts.length,
    collapsed,
  });

  return { alerts: ranked.length, fromSignals, fromAnomalies: anomalyDrafts.length, collapsed };
}

/**
 * The alert budget (PRD §6.9).
 *
 * Critical and High always surface as their own queue item. Everything below is grouped
 * into one rollup per rule, because two hundred separate "amount above average" items is
 * how a queue stops being read at all. The detail is not lost — every signal is still
 * stored against its transaction — it just stops competing for attention.
 */
export function applyAlertBudget(drafts: readonly AlertDraft[]): AlertDraft[] {
  const surfaced: AlertDraft[] = [];
  const rollups = new Map<string, AlertDraft>();

  for (const draft of drafts) {
    if (draft.severity === 'CRITICAL' || draft.severity === 'HIGH') {
      surfaced.push(draft);
      continue;
    }

    const ruleId = draft.dedupKey.split(':')[0] ?? 'UNKNOWN';
    const key = `ROLLUP:${ruleId}`;
    const existing = rollups.get(key);

    if (!existing) {
      rollups.set(key, {
        ...draft,
        dedupKey: key,
        entityType: 'RULE',
        entityId: ruleId,
        title: draft.title,
        entityIds: new Set([draft.entityId]),
      });
      continue;
    }

    existing.fires += draft.fires;
    existing.exposure += draft.exposure;
    existing.peakScore = Math.max(existing.peakScore, draft.peakScore);
    existing.signalIds.push(...draft.signalIds.slice(0, 2));
    existing.transactionIds.push(...draft.transactionIds.slice(0, 2));
    existing.entityIds?.add(draft.entityId);
    if (draft.createdAt > existing.createdAt) existing.createdAt = draft.createdAt;
  }

  for (const rollup of rollups.values()) {
    const entities = rollup.entityIds?.size ?? 1;
    const subject =
      RULE_BY_ID.get(rollup.entityId)?.name ?? ANOMALY_NAMES[rollup.entityId] ?? rollup.entityId;
    const noun = entities === 1 ? 'entity' : 'entities';
    rollup.title = `${subject} — ${rollup.fires} occurrences across ${entities} ${noun}`;
    surfaced.push(rollup);
  }

  return surfaced;
}

/**
 * Correlation by subject.
 *
 * Deduplication collapses repeat fires of one rule; this collapses different rules that
 * are describing the same thing. A card-testing account trips the burst rule, the
 * amount-clustering rule and the failure-rate rule within minutes, and an analyst does
 * not want three queue items — they want one account to look at, with the three findings
 * listed underneath. The contributing signals are all preserved on the alert.
 *
 * Rollups are left alone: they are already summaries, and their subject is a rule.
 */
export function correlateBySubject(drafts: readonly AlertDraft[]): AlertDraft[] {
  const bySubject = new Map<string, AlertDraft>();
  const out: AlertDraft[] = [];

  for (const draft of drafts) {
    if (draft.entityType === 'RULE') {
      out.push(draft);
      continue;
    }

    const key = `${draft.entityType}:${draft.entityId}`;
    const existing = bySubject.get(key);
    if (!existing) {
      bySubject.set(key, { ...draft, contributing: [draft.title] });
      continue;
    }

    // The strongest finding names the alert; the rest become contributing findings.
    const takesOver =
      SEVERITY_RANK[draft.severity] > SEVERITY_RANK[existing.severity] ||
      (draft.severity === existing.severity && draft.peakScore > existing.peakScore);

    existing.contributing = [...(existing.contributing ?? []), draft.title];
    if (takesOver) {
      existing.title = draft.title;
      existing.severity = draft.severity;
    }
    existing.peakScore = Math.max(existing.peakScore, draft.peakScore);
    existing.exposure += draft.exposure;
    existing.fires += draft.fires;
    if (existing.signalIds.length < 25) existing.signalIds.push(...draft.signalIds.slice(0, 5));
    if (existing.transactionIds.length < 25) {
      existing.transactionIds.push(...draft.transactionIds.slice(0, 5));
    }
    for (const id of draft.entityIds ?? []) existing.entityIds?.add(id);
    if (draft.createdAt > existing.createdAt) existing.createdAt = draft.createdAt;
  }

  return [...out, ...bySubject.values()];
}

/**
 * Ranking (Phase 2, task 8).
 *
 * Severity leads, then the peak transaction score, then money at risk. Multiplying
 * severity by exposure — the literal reading — would zero out every finding whose
 * transactions sit below the exposure floor, which is most network and card-testing
 * findings. Those are the ones an analyst most wants at the top, so the ordering is
 * lexicographic instead.
 */
export function rankAlerts(drafts: AlertDraft[]): AlertDraft[] {
  return [...drafts].sort(
    (a, b) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      b.peakScore - a.peakScore ||
      Number(b.exposure - a.exposure) ||
      (a.dedupKey < b.dedupKey ? -1 : 1),
  );
}

async function draftsFromAnomalies(): Promise<AlertDraft[]> {
  const anomalies = await db.anomaly.findMany({
    where: { classification: { in: ['HIGH_RISK', 'CRITICAL'] } },
    select: {
      id: true,
      type: true,
      classification: true,
      windowStart: true,
      windowEnd: true,
      observedValue: true,
      baseline: true,
      scope: true,
      entityType: true,
      entityId: true,
      evidenceRefs: true,
      createdAt: true,
    },
  });

  return anomalies.map((anomaly) => {
    const bucket = Math.floor(anomaly.windowStart.getTime() / DEDUP_BUCKET_MS);
    const scope = anomaly.scope ?? 'portfolio';
    const entityId = anomaly.entityId ?? scope;
    return {
      dedupKey: `${anomaly.type}:ANOMALY:${entityId}:${bucket}`,
      severity: anomalySeverity(anomaly.type, anomaly.classification),
      title: anomalyTitle(anomaly.type, anomaly.observedValue, anomaly.baseline, scope),
      entityType: anomaly.entityType ?? ('TRANSACTION' as const),
      entityId,
      signalIds: [],
      transactionIds: [],
      // An aggregate finding has no transaction score, so it is given a ranking value
      // from its classification. This orders it against transaction alerts in the queue;
      // it is not a risk score and is never displayed as one.
      peakScore: ANOMALY_RANKING_SCORE[anomaly.classification] ?? 0,
      exposure: 0n,
      createdAt: anomaly.windowEnd,
      fires: 1,
    };
  });
}

/** Readable names for anomaly series, used when they are grouped into a digest. */
const ANOMALY_NAMES: Record<string, string> = {
  VOLUME_SPIKE: 'Transaction volume spike',
  FAILURE_RATE_SHIFT: 'Payment failure surge',
  NEW_DEVICE_BURST: 'Burst of first-seen devices',
  GEO_MIX_SHIFT: 'Geographic mix shift',
  CHARGEBACK_STEP: 'Chargeback rate step change',
};

const ANOMALY_RANKING_SCORE: Record<string, number> = {
  CRITICAL: 86,
  HIGH_RISK: 68,
  SUSPICIOUS: 40,
  NORMAL: 0,
};

/**
 * Only series that describe money going wrong raise a queue item of their own.
 *
 * A volume spike, a shift in geographic mix or a burst of new devices is context an
 * analyst reads *alongside* a finding — throughput changing is not, by itself, evidence
 * of loss, and a busy Saturday should never outrank a compromised card range. Those
 * anomalies are still detected, still stored, and still drive the trends view; they are
 * simply grouped into the digest rather than competing for the top of the queue.
 */
const LOSS_BEARING_ANOMALIES = new Set(['FAILURE_RATE_SHIFT', 'CHARGEBACK_STEP']);

function anomalySeverity(type: string, classification: string): AlertSeverity {
  if (!LOSS_BEARING_ANOMALIES.has(type)) return 'MEDIUM';
  if (classification === 'CRITICAL') return 'CRITICAL';
  return classification === 'HIGH_RISK' ? 'HIGH' : 'MEDIUM';
}

function anomalyTitle(type: string, observed: number, baseline: number, scope: string): string {
  switch (type) {
    case 'FAILURE_RATE_SHIFT':
      return `Payment failure surge — ${(observed * 100).toFixed(1)}% of ${scope} payments failing against a usual ${(baseline * 100).toFixed(1)}%`;
    case 'VOLUME_SPIKE':
      return `Transaction volume spike — ${observed} payments against a usual ${baseline.toFixed(1)}`;
    case 'NEW_DEVICE_BURST':
      return `Burst of first-seen devices — ${observed} against a usual ${baseline.toFixed(1)}`;
    case 'GEO_MIX_SHIFT':
      return `Geographic mix shift — population stability index ${observed.toFixed(2)}`;
    case 'CHARGEBACK_STEP':
      return `Chargeback rate step change — ${observed} disputes against a usual ${baseline.toFixed(2)}`;
    default:
      return `${type} anomaly detected`;
  }
}

function resolveEntityId(
  scope: AlertScope,
  transaction: { id: string; customerId: string; deviceId: string | null },
  groupKey: string | null,
): string | null {
  switch (scope) {
    case 'CUSTOMER':
      return transaction.customerId;
    case 'DEVICE':
      return transaction.deviceId;
    case 'TRANSACTION':
      return transaction.id;
    case 'COHORT':
      return groupKey;
  }
}

/**
 * Severity is the rule's own, with one exception: a payment the engine has already
 * scored Critical outranks whatever the individual rule thought.
 *
 * Escalating on the High band as well was tried and abandoned — it promoted several
 * hundred routine findings into the tier that is supposed to be the short list, which is
 * precisely the alert fatigue the queue exists to prevent. A high-scoring payment still
 * sorts to the top of its tier through the ranking, which is the right lever.
 */
function escalate(base: AlertSeverity, band: RiskBand): AlertSeverity {
  if (band === 'CRITICAL' && SEVERITY_RANK[base] < SEVERITY_RANK.CRITICAL) return 'CRITICAL';
  return base;
}

/** Short stable identifier derived from the dedup key. */
function hash(value: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
