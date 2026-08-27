import { MS_PER_HOUR } from '@/domain/stats/windows';
import type { ClusterInfo } from '@/domain/risk-engine/types';

/**
 * Entity resolution (Architecture.md §5). Links are derived deterministically from
 * attributes two customers demonstrably share — never inferred or scored by a model.
 *
 * SHARED_BILLING_HASH is defined in the schema but not derivable today: the data model
 * carries no billing address. It is left unimplemented rather than approximated.
 */

export type LinkType =
  'SHARED_DEVICE' | 'SHARED_IP_SUBNET' | 'SHARED_CARD_FP' | 'SHARED_EMAIL_ROOT';

export interface CustomerLink {
  fromId: string;
  toId: string;
  linkType: LinkType;
  strength: number;
  firstSeenAt: Date;
}

export interface LinkObservation {
  customerId: string;
  value: string;
  observedAt: Date;
}

/**
 * How much each kind of shared attribute actually implies about common control.
 * A device is the strongest ordinary evidence; a subnet is the weakest, because whole
 * buildings and mobile carriers share one.
 */
export const LINK_STRENGTH: Record<LinkType, number> = {
  SHARED_DEVICE: 0.9,
  SHARED_CARD_FP: 0.85,
  SHARED_EMAIL_ROOT: 0.7,
  SHARED_IP_SUBNET: 0.35,
};

/**
 * An attribute seen across more customers than this is shared infrastructure — a
 * corporate NAT, a carrier gateway — and linking every pair on it would bury the graph
 * in noise while proving nothing.
 */
export const MAX_CUSTOMERS_PER_ATTRIBUTE: Record<LinkType, number> = {
  SHARED_DEVICE: 8,
  SHARED_CARD_FP: 8,
  SHARED_EMAIL_ROOT: 8,
  SHARED_IP_SUBNET: 5,
};

/** Builds undirected customer-to-customer links from observations of one attribute kind. */
export function deriveLinks(
  linkType: LinkType,
  observations: readonly LinkObservation[],
): CustomerLink[] {
  const byValue = new Map<string, Map<string, Date>>();

  for (const observation of observations) {
    let customers = byValue.get(observation.value);
    if (!customers) {
      customers = new Map<string, Date>();
      byValue.set(observation.value, customers);
    }
    const existing = customers.get(observation.customerId);
    if (!existing || observation.observedAt < existing) {
      customers.set(observation.customerId, observation.observedAt);
    }
  }

  const links: CustomerLink[] = [];
  const cap = MAX_CUSTOMERS_PER_ATTRIBUTE[linkType];

  for (const customers of byValue.values()) {
    if (customers.size < 2 || customers.size > cap) continue;

    const entries = [...customers.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        const left = entries[i];
        const right = entries[j];
        if (!left || !right) continue;
        links.push({
          fromId: left[0],
          toId: right[0],
          linkType,
          strength: LINK_STRENGTH[linkType],
          firstSeenAt: left[1] < right[1] ? left[1] : right[1],
        });
      }
    }
  }

  return links;
}

/**
 * The evidence strength a link must carry to bind two accounts into one cluster.
 *
 * Subnet sharing sits below this deliberately. A /24 is shared by whole buildings and by
 * carrier gateways, so coincidental pairs are common — and because clustering is
 * transitive, chaining those pairs merges hundreds of unrelated accounts into a single
 * component that means nothing. Subnet links stay in the graph for an analyst to see;
 * they just do not, on their own, make a ring.
 */
export const MIN_CLUSTER_LINK_STRENGTH = 0.5;

/**
 * Connected components over the link graph. A cluster is only interesting if its members
 * were created close together, so the formation span travels with it.
 */
export function buildClusters(
  links: readonly CustomerLink[],
  customerCreatedAt: ReadonlyMap<string, Date>,
  minStrength = MIN_CLUSTER_LINK_STRENGTH,
): Map<string, ClusterInfo> {
  const adjacency = new Map<string, Set<string>>();
  const linkTypesBetween = new Map<string, Set<LinkType>>();

  const connect = (a: string, b: string, linkType: LinkType) => {
    const neighbours = adjacency.get(a) ?? new Set<string>();
    neighbours.add(b);
    adjacency.set(a, neighbours);
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    const types = linkTypesBetween.get(key) ?? new Set<LinkType>();
    types.add(linkType);
    linkTypesBetween.set(key, types);
  };

  for (const link of links) {
    if (link.strength < minStrength) continue;
    connect(link.fromId, link.toId, link.linkType);
    connect(link.toId, link.fromId, link.linkType);
  }

  const clusters = new Map<string, ClusterInfo>();
  const visited = new Set<string>();

  for (const start of adjacency.keys()) {
    if (visited.has(start)) continue;

    const members: string[] = [];
    const queue = [start];
    visited.add(start);

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) break;
      members.push(current);
      for (const neighbour of adjacency.get(current) ?? []) {
        if (visited.has(neighbour)) continue;
        visited.add(neighbour);
        queue.push(neighbour);
      }
    }

    members.sort();
    const timestamps = members
      .map((id) => customerCreatedAt.get(id))
      .filter((value): value is Date => value instanceof Date)
      .map((value) => value.getTime());

    const formationSpanHours =
      timestamps.length > 1 ? (Math.max(...timestamps) - Math.min(...timestamps)) / MS_PER_HOUR : 0;

    const types = new Set<string>();
    for (let i = 0; i < members.length; i += 1) {
      for (let j = i + 1; j < members.length; j += 1) {
        const a = members[i];
        const b = members[j];
        if (!a || !b) continue;
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        for (const type of linkTypesBetween.get(key) ?? []) types.add(type);
      }
    }

    const info: ClusterInfo = {
      memberIds: members,
      size: members.length,
      formationSpanHours,
      linkTypes: [...types].sort(),
    };
    for (const member of members) clusters.set(member, info);
  }

  return clusters;
}
