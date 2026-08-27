import type { LinkType } from './link';

/**
 * Bounded graph traversal (Architecture.md §5): depth 2, at most 200 nodes.
 *
 * The service walks the same shape in SQL for large graphs; this pure version is what
 * the traversal rules are actually tested against.
 */

export const MAX_DEPTH = 2;
export const MAX_NODES = 200;

export interface GraphEdge {
  fromId: string;
  toId: string;
  linkType: LinkType;
  strength: number;
}

export interface ExpandedNode {
  id: string;
  depth: number;
  /** How this node was reached; the root has none. */
  via: { fromId: string; linkType: LinkType; strength: number } | null;
}

export function expand(
  rootId: string,
  edges: readonly GraphEdge[],
  options: { maxDepth?: number; maxNodes?: number } = {},
): ExpandedNode[] {
  const maxDepth = Math.min(options.maxDepth ?? MAX_DEPTH, MAX_DEPTH);
  const maxNodes = Math.min(options.maxNodes ?? MAX_NODES, MAX_NODES);

  const adjacency = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    for (const [from, to] of [
      [edge.fromId, edge.toId],
      [edge.toId, edge.fromId],
    ] as const) {
      const list = adjacency.get(from) ?? [];
      list.push({ ...edge, fromId: from, toId: to });
      adjacency.set(from, list);
    }
  }

  const seen = new Set<string>([rootId]);
  const out: ExpandedNode[] = [{ id: rootId, depth: 0, via: null }];
  let frontier: string[] = [rootId];

  for (let depth = 1; depth <= maxDepth; depth += 1) {
    const next: string[] = [];

    for (const nodeId of frontier) {
      // Deterministic ordering: strongest link first, then by identifier, so a truncated
      // traversal always truncates the same way.
      const neighbours = [...(adjacency.get(nodeId) ?? [])].sort(
        (a, b) => b.strength - a.strength || (a.toId < b.toId ? -1 : 1),
      );

      for (const edge of neighbours) {
        if (seen.has(edge.toId)) continue;
        if (out.length >= maxNodes) return out;
        seen.add(edge.toId);
        out.push({
          id: edge.toId,
          depth,
          via: { fromId: nodeId, linkType: edge.linkType, strength: edge.strength },
        });
        next.push(edge.toId);
      }
    }

    frontier = next;
    if (frontier.length === 0) break;
  }

  return out;
}
