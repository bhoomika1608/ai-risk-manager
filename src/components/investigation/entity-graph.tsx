import Link from 'next/link';
import { Link2, UserRound } from 'lucide-react';
import { cn } from '@/lib/utils';
import { humaniseEnum } from '@/lib/format';
import type { GraphNode } from '@/types/investigation';

/**
 * The bounded neighbourhood around the subject's customer (Architecture.md §5).
 *
 * Rendered as depth-grouped rows rather than a force layout: with a cap of two hops the
 * question an analyst is asking is "who else, and connected how" — and a labelled list
 * answers that more legibly than a diagram, without a charting dependency.
 *
 * Every edge names its type, so no link is asserted without saying what it is.
 */

const DEPTH_LABEL: Record<number, string> = {
  0: 'Subject',
  1: 'Directly linked',
  2: 'Two hops away',
};

export function EntityGraph({ nodes, emptyHint }: { nodes: GraphNode[]; emptyHint?: string }) {
  const linked = nodes.filter((node) => !node.isSubject);

  if (nodes.length === 0 || linked.length === 0) {
    return (
      <div className="px-5 py-8 text-center">
        <p className="text-body text-fg">No other account is linked to this one.</p>
        <p className="mt-1 text-body-sm text-fg-3">
          {emptyHint ??
            'Links form when accounts share a device, network, card fingerprint or email root.'}
        </p>
      </div>
    );
  }

  const byDepth = new Map<number, GraphNode[]>();
  for (const node of nodes) {
    const bucket = byDepth.get(node.depth) ?? [];
    bucket.push(node);
    byDepth.set(node.depth, bucket);
  }

  return (
    <div className="space-y-4 px-5 pb-5">
      <p className="text-body-sm text-fg-2">
        {linked.length} linked {linked.length === 1 ? 'account' : 'accounts'} within two hops.
      </p>

      {[...byDepth.entries()]
        .sort(([a], [b]) => a - b)
        .map(([depth, group]) => (
          <div key={depth}>
            <p className="mb-1.5 text-micro uppercase text-fg-3">
              {DEPTH_LABEL[depth] ?? `Depth ${depth}`}
            </p>
            <ul className="space-y-1.5">
              {group.map((node) => (
                <li
                  key={node.id}
                  className={cn(
                    'flex items-start justify-between gap-3 rounded-sm border px-3 py-2',
                    node.isSubject ? 'border-primary bg-primary-50' : 'border-line bg-sunken',
                  )}
                >
                  <div className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <UserRound className="size-3.5 shrink-0 text-fg-3" aria-hidden />
                      {node.isSubject ? (
                        <span className="font-mono text-mono-sm text-fg">{node.id}</span>
                      ) : (
                        <Link
                          href={`/investigations/CUSTOMER/${node.id}`}
                          className="font-mono text-mono-sm text-primary hover:underline underline-offset-2"
                        >
                          {node.id}
                        </Link>
                      )}
                    </span>

                    {node.viaId && node.linkType ? (
                      <p className="mt-1 flex items-center gap-1 text-body-sm text-fg-2">
                        <Link2 className="size-3 shrink-0" aria-hidden />
                        {describeLink(node.linkType)} with{' '}
                        <span className="font-mono text-mono-sm">{node.viaId}</span>
                      </p>
                    ) : (
                      <p className="mt-1 text-body-sm text-fg-3">Investigation subject</p>
                    )}
                  </div>

                  {node.strength !== null ? (
                    <span
                      className="shrink-0 text-body-sm text-fg-3 tabular"
                      title="Evidence strength of this link"
                    >
                      {node.strength.toFixed(2)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))}
    </div>
  );
}

/** "SHARED_DEVICE" reads as "Shares a device". */
function describeLink(linkType: string): string {
  switch (linkType) {
    case 'SHARED_DEVICE':
      return 'Shares a device';
    case 'SHARED_IP_SUBNET':
      return 'Shares a network';
    case 'SHARED_CARD_FP':
      return 'Shares a card';
    case 'SHARED_EMAIL_ROOT':
      return 'Shares an email root';
    default:
      return humaniseEnum(linkType);
  }
}
