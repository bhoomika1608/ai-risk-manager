import 'server-only';
import { db } from '@/lib/db';
import { requireRole } from '@/server/auth/guard';
import type { NetworkLink, NetworkNode, RiskNetwork } from '@/types/network';
import type { RiskBand } from '@/types';

/**
 * The entity network the dashboard renders in three dimensions (Design.md §6a).
 *
 * Built from stored `EntityLink` rows and stored risk bands — the same tables the graph
 * tab and the alert queue read. The visual is a view of the data, not an illustration
 * beside it: if the scene shows a tight cluster of critical nodes, that cluster exists in
 * the database and can be opened.
 *
 * Bounded hard. A three-dimensional scene of five thousand nodes communicates nothing and
 * costs a frame budget, so this takes the most connected neighbourhood and stops.
 */

const MAX_NODES = 70;
const CANDIDATE_LINKS = 600;

export async function getRiskNetwork(): Promise<RiskNetwork> {
  await requireRole('VIEWER');

  const candidates = await db.entityLink.findMany({
    orderBy: [{ strength: 'desc' }, { firstSeenAt: 'desc' }],
    take: CANDIDATE_LINKS,
    select: { fromId: true, toId: true, fromType: true, toType: true },
  });

  // Nodes are admitted *through* their links, strongest first, rather than taken as the
  // first N ids and then filtered. Truncating the node list afterwards orphans nearly
  // every edge — an early version showed 70 nodes joined by 3 links, which is a dot field
  // pretending to be a network.
  const kept = new Set<string>();
  const links: NetworkLink[] = [];

  for (const link of candidates) {
    const room = kept.size + (kept.has(link.fromId) ? 0 : 1) + (kept.has(link.toId) ? 0 : 1);
    if (room > MAX_NODES) continue;

    kept.add(link.fromId);
    kept.add(link.toId);
    links.push({ source: link.fromId, target: link.toId });
  }

  const ids = [...kept];
  if (ids.length === 0) return { nodes: [], links: [], focusGroup: null };

  // The worst band each customer reached, so a node's colour is its real posture rather
  // than an average that hides the reason it is on screen.
  const scores = await db.riskScore.findMany({
    where: { transaction: { customerId: { in: ids } } },
    orderBy: { score: 'desc' },
    select: { score: true, band: true, transaction: { select: { customerId: true } } },
  });

  const worst = new Map<string, { score: number; band: RiskBand }>();
  for (const row of scores) {
    const id = row.transaction.customerId;
    const seen = worst.get(id);
    if (!seen || row.score > seen.score) worst.set(id, { score: row.score, band: row.band });
  }

  // Connected components over the kept edges: a "group" is a real cluster, not a colouring.
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root) ?? root;
    return root;
  };
  const union = (a: string, b: string) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent.set(ra, rb);
  };

  for (const link of links) union(link.source, link.target);

  const groupIds = new Map<string, number>();
  const groupOf = (id: string): number => {
    const root = find(id);
    if (!groupIds.has(root)) groupIds.set(root, groupIds.size);
    return groupIds.get(root) ?? 0;
  };

  const typeOf = new Map<string, 'CUSTOMER' | 'DEVICE' | 'TRANSACTION'>();
  for (const link of candidates) {
    typeOf.set(link.fromId, asKind(link.fromType));
    typeOf.set(link.toId, asKind(link.toType));
  }

  const nodes: NetworkNode[] = ids.map((id) => {
    const risk = worst.get(id);
    return {
      id,
      kind: typeOf.get(id) ?? 'CUSTOMER',
      band: risk?.band ?? 'LOW',
      weight: Math.min(1, (risk?.score ?? 0) / 100),
      group: groupOf(id),
    };
  });

  return { nodes, links, focusGroup: riskiestGroup(nodes) };
}

/**
 * The group the scene lights up: the cluster carrying the highest total risk, not the
 * biggest one. A large cluster of low-scoring accounts is a shared office, and drawing
 * the eye to it would be worse than drawing the eye nowhere.
 */
function riskiestGroup(nodes: NetworkNode[]): number | null {
  const totals = new Map<number, number>();
  for (const node of nodes) {
    if (node.band === 'LOW') continue;
    totals.set(node.group, (totals.get(node.group) ?? 0) + node.weight);
  }

  let best: number | null = null;
  let bestScore = 0;
  for (const [group, score] of totals) {
    if (score > bestScore) {
      best = group;
      bestScore = score;
    }
  }
  return best;
}

function asKind(value: string): 'CUSTOMER' | 'DEVICE' | 'TRANSACTION' {
  if (value === 'DEVICE') return 'DEVICE';
  if (value === 'TRANSACTION') return 'TRANSACTION';
  return 'CUSTOMER';
}
