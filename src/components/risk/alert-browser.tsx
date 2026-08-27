'use client';
import Link from 'next/link';
import { useTransition } from 'react';
import { parseAsStringLiteral, useQueryStates } from 'nuqs';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/primitives';
import { RiskBandBadge } from './risk-band-badge';
import { formatPaise } from '@/lib/money';
import { formatTimestamp, humaniseEnum } from '@/lib/format';
import type { AlertListItem } from '@/types/alerts';
import type { Page, Role } from '@/types';
const ANY = 'any';
const severity = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const status = ['OPEN', 'ACKNOWLEDGED', 'DISMISSED', 'ESCALATED'] as const;
const band = { LOW: 'LOW', MEDIUM: 'ELEVATED', HIGH: 'HIGH', CRITICAL: 'CRITICAL' } as const;
const parsers = {
  severity: parseAsStringLiteral([ANY, ...severity]).withDefault(ANY),
  status: parseAsStringLiteral([ANY, ...status]).withDefault(ANY),
};
export function AlertBrowser({
  page,
  actor,
}: {
  page: Page<AlertListItem>;
  actor: { id: string; role: Role };
}) {
  const [pending, startTransition] = useTransition();
  const [state, setState] = useQueryStates(parsers, {
    shallow: false,
    startTransition,
    clearOnDefault: true,
  });
  return (
    <div className={pending ? 'opacity-60' : undefined}>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Filter
          label="Severity"
          value={state.severity}
          values={severity}
          onChange={(value) => void setState({ severity: value === ANY ? null : value })}
        />
        <Filter
          label="Status"
          value={state.status}
          values={status}
          onChange={(value) => void setState({ status: value === ANY ? null : value })}
        />
        <span className="ml-auto text-body-sm text-fg-3">{page.total} alerts</span>
      </div>
      {page.items.length === 0 ? (
        <div className="rounded-md border border-line bg-surface p-6 text-body text-fg-2">
          No alerts match these filters.
        </div>
      ) : (
        <ul className="divide-y divide-line rounded-md border border-line bg-surface">
          {page.items.map((alert) => (
            <li key={alert.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="w-24">
                <RiskBandBadge band={band[alert.severity]} />
              </div>
              <Link href={`/alerts/${alert.id}`} className="min-w-52 flex-1">
                <p className="text-h3 text-fg hover:underline">{alert.title}</p>
                <p className="mt-1 text-body-sm text-fg-2">
                  {alert.entityType.toLowerCase()} · {alert.entityId} ·{' '}
                  {formatTimestamp(new Date(alert.createdAt))}
                  {alert.fires > 1 ? ` · repeated ${alert.fires} times` : ''}
                </p>
              </Link>
              <span className="tabular text-body text-fg">
                {formatPaise(BigInt(alert.exposurePaise))}
              </span>
              {alert.fires > 1 ? (
                <span className="rounded-xs bg-neutral-state px-1.5 py-0.5 text-micro tabular text-fg-inverse">
                  ×{alert.fires}
                </span>
              ) : null}
              {actor.role !== 'VIEWER' ? (
                <Button
                  onClick={() =>
                    void fetch(`/api/alerts/${alert.id}`, {
                      method: 'PATCH',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({
                        assigneeId: alert.assignee?.id === actor.id ? null : actor.id,
                      }),
                    }).then(() => location.reload())
                  }
                >
                  {alert.assignee?.id === actor.id ? 'Unassign' : 'Assign to me'}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
function Filter<T extends string>({
  label,
  value,
  values,
  onChange,
}: {
  label: string;
  value: T | typeof ANY;
  values: readonly T[];
  onChange: (value: T | typeof ANY) => void;
}) {
  return (
    <div className="w-40">
      <label className="mb-1 block text-label text-fg-2">{label}</label>
      <Select value={value} onValueChange={(next) => onChange(next === ANY ? ANY : (next as T))}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>Any</SelectItem>
          {values.map((entry) => (
            <SelectItem key={entry} value={entry}>
              {humaniseEnum(entry)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
