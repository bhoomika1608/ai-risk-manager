import 'server-only';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { distinctStrings } from '@/lib/refs';
import { NotFoundError } from '@/lib/errors';
import { requireRole } from '@/server/auth/guard';
import type { AlertDetail, AlertListItem, AlertStatus } from '@/types/alerts';
import type { AlertSeverity, Page } from '@/types';

export interface AlertListOptions {
  severity?: AlertSeverity;
  status?: AlertStatus;
  category?: string;
  assigneeId?: string;
  offset?: number;
  limit?: number;
}

export async function listAlerts(options: AlertListOptions = {}): Promise<Page<AlertListItem>> {
  await requireRole('VIEWER');
  const where: Prisma.AlertWhereInput = {
    ...(options.severity ? { severity: options.severity } : {}),
    ...(options.status ? { status: options.status } : {}),
    ...(options.assigneeId === 'unassigned'
      ? { assigneeId: null }
      : options.assigneeId
        ? { assigneeId: options.assigneeId }
        : {}),
  };
  const limit = Math.min(Math.max(1, options.limit ?? 50), 200);
  const offset = Math.max(0, options.offset ?? 0);
  const [rows, total] = await Promise.all([
    db.alert.findMany({
      where,
      // The trailing id is what makes this a *total* order. Without it, alerts that tie
      // on severity, exposure and timestamp can come back in a different order on each
      // request, and a queue that reshuffles when an operator refreshes reads as a bug.
      orderBy: [
        { severity: 'desc' },
        { exposurePaise: 'desc' },
        { createdAt: 'desc' },
        { id: 'asc' },
      ],
      skip: offset,
      take: limit,
      select: alertSelect,
    }),
    db.alert.count({ where }),
  ]);
  const category = options.category;
  const filtered = category
    ? rows.filter((row) => meta(row.signalIds).ruleIds.includes(category))
    : rows;
  return { items: filtered.map(toItem), total: category ? filtered.length : total, offset, limit };
}

export async function getAlertDetail(id: string): Promise<AlertDetail | null> {
  await requireRole('VIEWER');
  const row = await db.alert.findUnique({
    where: { id },
    select: { ...alertSelect, signalIds: true },
  });
  if (!row) return null;
  const ids = meta(row.signalIds).signalIds;
  const signals =
    ids.length === 0
      ? []
      : await db.signal.findMany({
          where: { id: { in: ids } },
          select: {
            id: true,
            ruleId: true,
            label: true,
            observedValue: true,
            threshold: true,
            baseline: true,
            evidenceRefs: true,
            transactionId: true,
          },
        });
  return {
    ...toItem(row),
    signals: signals.map((signal) => ({
      ...signal,
      evidenceRefs: distinctStrings(signal.evidenceRefs),
    })),
  };
}

export async function assignAlert(
  id: string,
  assigneeId: string | null,
  status?: AlertStatus,
): Promise<void> {
  await requireRole('ANALYST');
  const alert = await db.alert.findUnique({ where: { id }, select: { id: true } });
  if (!alert) throw new NotFoundError('Alert not found');
  if (assigneeId) {
    const assignee = await db.user.findUnique({ where: { id: assigneeId }, select: { id: true } });
    if (!assignee) throw new NotFoundError('Assignee not found');
  }
  await db.alert.update({ where: { id }, data: { assigneeId, ...(status ? { status } : {}) } });
}

const alertSelect = {
  id: true,
  title: true,
  severity: true,
  status: true,
  exposurePaise: true,
  entityType: true,
  entityId: true,
  createdAt: true,
  signalIds: true,
  assignee: { select: { id: true, name: true } },
} satisfies Prisma.AlertSelect;
function meta(value: unknown) {
  const record =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    fires: typeof record.fires === 'number' ? record.fires : 1,
    signalIds: distinctStrings(record.signalIds),
    transactionIds: distinctStrings(record.transactionIds),
    relatedEntities: distinctStrings(record.relatedEntities),
    contributingFindings: distinctStrings(record.contributingFindings),
    ruleIds: distinctStrings(record.ruleIds),
  };
}
function toItem(row: Prisma.AlertGetPayload<{ select: typeof alertSelect }>): AlertListItem {
  const value = meta(row.signalIds);
  return {
    id: row.id,
    title: row.title,
    severity: row.severity,
    status: row.status,
    exposurePaise: row.exposurePaise.toString(),
    entityType: row.entityType,
    entityId: row.entityId,
    createdAt: row.createdAt.toISOString(),
    assignee: row.assignee,
    fires: value.fires,
    signalIds: value.signalIds,
    transactionIds: value.transactionIds,
    relatedEntityIds: value.relatedEntities,
    contributingFindings: value.contributingFindings,
  };
}
