import 'server-only';
import type { EntityType } from '@prisma/client';
import { db } from '@/lib/db';
import {
  buildClusters,
  deriveLinks,
  type CustomerLink,
  type LinkObservation,
  type LinkType,
} from '@/domain/graph/link';
import { MAX_DEPTH, MAX_NODES } from '@/domain/graph/expand';
import type { ClusterInfo } from '@/domain/risk-engine/types';

/**
 * Entity resolution and traversal (Architecture.md §5).
 *
 * Links are derived in one pass over the payment records and materialised, so scoring
 * and the investigation UI read the same graph rather than each deriving their own.
 */

const CUSTOMER: EntityType = 'CUSTOMER';

export interface GraphRebuildResult {
  links: number;
  clusters: number;
  largestCluster: number;
}

export async function rebuildEntityGraph(): Promise<GraphRebuildResult> {
  const [transactions, methods, customers] = await Promise.all([
    db.transaction.findMany({
      select: { customerId: true, deviceId: true, ipSubnet: true, createdAt: true },
    }),
    db.paymentMethod.findMany({ select: { customerId: true, fingerprint: true, createdAt: true } }),
    db.customer.findMany({ select: { id: true, emailRoot: true, createdAt: true } }),
  ]);

  const deviceObservations: LinkObservation[] = [];
  const subnetObservations: LinkObservation[] = [];
  for (const transaction of transactions) {
    if (transaction.deviceId) {
      deviceObservations.push({
        customerId: transaction.customerId,
        value: transaction.deviceId,
        observedAt: transaction.createdAt,
      });
    }
    subnetObservations.push({
      customerId: transaction.customerId,
      value: transaction.ipSubnet,
      observedAt: transaction.createdAt,
    });
  }

  const links: CustomerLink[] = [
    ...deriveLinks('SHARED_DEVICE', deviceObservations),
    ...deriveLinks('SHARED_IP_SUBNET', subnetObservations),
    ...deriveLinks(
      'SHARED_CARD_FP',
      methods.map((method) => ({
        customerId: method.customerId,
        value: method.fingerprint,
        observedAt: method.createdAt,
      })),
    ),
    ...deriveLinks(
      'SHARED_EMAIL_ROOT',
      customers.map((customer) => ({
        customerId: customer.id,
        value: customer.emailRoot,
        observedAt: customer.createdAt,
      })),
    ),
  ];

  await db.entityLink.deleteMany();
  const rows = links.map((link) => ({
    id: linkId(link),
    fromType: CUSTOMER,
    fromId: link.fromId,
    toType: CUSTOMER,
    toId: link.toId,
    // The domain link union is a subset of the Prisma enum, so this needs no cast.
    linkType: link.linkType,
    strength: link.strength,
    firstSeenAt: link.firstSeenAt,
  }));

  for (let offset = 0; offset < rows.length; offset += 2_000) {
    await db.entityLink.createMany({
      data: rows.slice(offset, offset + 2_000),
      skipDuplicates: true,
    });
  }

  const clusters = buildClusters(links, new Map(customers.map((c) => [c.id, c.createdAt])));
  const distinct = new Set([...clusters.values()].map((cluster) => cluster.memberIds.join('|')));

  return {
    links: rows.length,
    clusters: distinct.size,
    largestCluster: Math.max(0, ...[...clusters.values()].map((cluster) => cluster.size)),
  };
}

/** Cluster membership keyed by customer id, for the scoring pass. */
export async function loadClusters(): Promise<Map<string, ClusterInfo>> {
  const [links, customers] = await Promise.all([
    db.entityLink.findMany({
      where: { fromType: CUSTOMER, toType: CUSTOMER },
      select: { fromId: true, toId: true, linkType: true, strength: true, firstSeenAt: true },
    }),
    db.customer.findMany({ select: { id: true, createdAt: true } }),
  ]);

  return buildClusters(
    links.flatMap((link) =>
      // SHARED_BILLING_HASH exists in the schema but has no source field yet, so a row
      // carrying it is skipped rather than coerced into a link type we cannot derive.
      isDerivableLinkType(link.linkType)
        ? [
            {
              fromId: link.fromId,
              toId: link.toId,
              linkType: link.linkType,
              strength: link.strength,
              firstSeenAt: link.firstSeenAt,
            },
          ]
        : [],
    ),
    new Map(customers.map((customer) => [customer.id, customer.createdAt])),
  );
}

export interface ExpandedGraphNode {
  id: string;
  depth: number;
  linkType: string | null;
  strength: number | null;
  viaId: string | null;
}

/**
 * Bounded neighbourhood around one entity.
 *
 * Raw SQL is used here because the traversal is genuinely recursive and Prisma has no
 * expression for a recursive CTE; both bounds are parameterised, and Rules.md §6 allows
 * exactly this case. Depth and node count are clamped in code as well as in the query.
 */
export async function expandEntity(
  entityId: string,
  options: { depth?: number; maxNodes?: number } = {},
): Promise<ExpandedGraphNode[]> {
  const depth = Math.min(Math.max(1, options.depth ?? MAX_DEPTH), MAX_DEPTH);
  const maxNodes = Math.min(Math.max(1, options.maxNodes ?? MAX_NODES), MAX_NODES);

  return db.$queryRaw<ExpandedGraphNode[]>`
    WITH RECURSIVE undirected AS (
      SELECT "fromId" AS a, "toId" AS b, "linkType"::text AS link_type, "strength"
      FROM "EntityLink" WHERE "fromType" = 'CUSTOMER' AND "toType" = 'CUSTOMER'
      UNION ALL
      SELECT "toId" AS a, "fromId" AS b, "linkType"::text AS link_type, "strength"
      FROM "EntityLink" WHERE "fromType" = 'CUSTOMER' AND "toType" = 'CUSTOMER'
    ),
    walk AS (
      SELECT ${entityId}::text AS id, 0 AS depth,
             NULL::text AS link_type, NULL::double precision AS strength, NULL::text AS via_id,
             ARRAY[${entityId}::text] AS path
      UNION ALL
      SELECT u.b, w.depth + 1, u.link_type, u.strength, w.id, w.path || u.b
      FROM walk w
      JOIN undirected u ON u.a = w.id
      WHERE w.depth < ${depth} AND NOT u.b = ANY(w.path)
    )
    SELECT DISTINCT ON (id)
      id, depth, link_type AS "linkType", strength, via_id AS "viaId"
    FROM walk
    ORDER BY id, depth ASC
    LIMIT ${maxNodes}`;
}

const DERIVABLE_LINK_TYPES: readonly LinkType[] = [
  'SHARED_DEVICE',
  'SHARED_IP_SUBNET',
  'SHARED_CARD_FP',
  'SHARED_EMAIL_ROOT',
];

function isDerivableLinkType(value: string): value is LinkType {
  return (DERIVABLE_LINK_TYPES as readonly string[]).includes(value);
}

/**
 * The neighbourhood around any investigable subject.
 *
 * `EntityLink` is a customer-to-customer graph, so a transaction or a device is first
 * resolved to the customers it belongs to and the traversal runs from there. A device
 * used by several accounts contributes all of them, which is the whole point of asking
 * about a device at all.
 */
export async function expandForSubject(
  subjectType: 'TRANSACTION' | 'CUSTOMER' | 'DEVICE',
  subjectId: string,
  options: { depth?: number; maxNodes?: number } = {},
): Promise<ExpandedGraphNode[]> {
  const root = await resolveGraphRoot(subjectType, subjectId);
  if (!root) return [];

  // Expanded from a single root on purpose. Walking from several and merging by shortest
  // depth would put every root at depth 0 with no incoming edge, which loses exactly the
  // thing the graph is for: what connects these accounts. The other accounts on a shared
  // device are reached through the SHARED_DEVICE links the graph already holds.
  return expandEntity(root, options);
}

async function resolveGraphRoot(
  subjectType: 'TRANSACTION' | 'CUSTOMER' | 'DEVICE',
  subjectId: string,
): Promise<string | null> {
  if (subjectType === 'CUSTOMER') {
    const customer = await db.customer.findUnique({
      where: { id: subjectId },
      select: { id: true },
    });
    return customer?.id ?? null;
  }

  if (subjectType === 'TRANSACTION') {
    const transaction = await db.transaction.findUnique({
      where: { id: subjectId },
      select: { customerId: true },
    });
    return transaction?.customerId ?? null;
  }

  // Sorted, so a device always expands from the same account and the graph is stable.
  const rows = await db.transaction.findMany({
    where: { deviceId: subjectId },
    distinct: ['customerId'],
    select: { customerId: true },
  });
  return rows.map((row) => row.customerId).sort()[0] ?? null;
}

function linkId(link: CustomerLink): string {
  return `lnk_${link.linkType}_${link.fromId}_${link.toId}`;
}
