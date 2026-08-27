import { describe, expect, it } from 'vitest';
import {
  MIN_CLUSTER_LINK_STRENGTH,
  buildClusters,
  deriveLinks,
  type LinkObservation,
} from '@/domain/graph/link';
import { MAX_DEPTH, MAX_NODES, expand, type GraphEdge } from '@/domain/graph/expand';

const at = (iso: string) => new Date(iso);

const observations = (entries: Array<[string, string, string]>): LinkObservation[] =>
  entries.map(([customerId, value, iso]) => ({ customerId, value, observedAt: at(iso) }));

describe('deriveLinks', () => {
  it('links every pair sharing an attribute', () => {
    const links = deriveLinks(
      'SHARED_DEVICE',
      observations([
        ['cust_a', 'dev_1', '2026-08-01T00:00:00Z'],
        ['cust_b', 'dev_1', '2026-08-02T00:00:00Z'],
        ['cust_c', 'dev_1', '2026-08-03T00:00:00Z'],
      ]),
    );
    expect(links).toHaveLength(3);
    expect(links.every((link) => link.linkType === 'SHARED_DEVICE')).toBe(true);
  });

  it('does not link an attribute only one customer has', () => {
    expect(
      deriveLinks('SHARED_DEVICE', observations([['cust_a', 'dev_1', '2026-08-01T00:00:00Z']])),
    ).toEqual([]);
  });

  it('ignores attributes shared so widely they must be infrastructure', () => {
    const many = Array.from({ length: 20 }, (_, index): [string, string, string] => [
      `cust_${index}`,
      '10.0.0.0/24',
      '2026-08-01T00:00:00Z',
    ]);
    // A carrier gateway is not evidence of common control.
    expect(deriveLinks('SHARED_IP_SUBNET', observations(many))).toEqual([]);
  });

  it('records the earliest moment the two were seen together', () => {
    const [link] = deriveLinks(
      'SHARED_CARD_FP',
      observations([
        ['cust_a', 'cf_1', '2026-08-05T00:00:00Z'],
        ['cust_b', 'cf_1', '2026-08-01T00:00:00Z'],
      ]),
    );
    expect(link?.firstSeenAt).toEqual(at('2026-08-01T00:00:00Z'));
  });

  it('scores a device link above a subnet link', () => {
    const device = deriveLinks(
      'SHARED_DEVICE',
      observations([
        ['a', 'd', '2026-08-01T00:00:00Z'],
        ['b', 'd', '2026-08-01T00:00:00Z'],
      ]),
    );
    const subnet = deriveLinks(
      'SHARED_IP_SUBNET',
      observations([
        ['a', 's', '2026-08-01T00:00:00Z'],
        ['b', 's', '2026-08-01T00:00:00Z'],
      ]),
    );
    expect(device[0]?.strength).toBeGreaterThan(subnet[0]?.strength ?? 1);
  });
});

describe('buildClusters', () => {
  const created = new Map([
    ['cust_a', at('2026-08-01T00:00:00Z')],
    ['cust_b', at('2026-08-01T12:00:00Z')],
    ['cust_c', at('2026-08-02T14:00:00Z')],
    ['cust_d', at('2026-06-01T00:00:00Z')],
  ]);

  it('groups connected accounts and reports the formation span', () => {
    const links = deriveLinks(
      'SHARED_DEVICE',
      observations([
        ['cust_a', 'dev_1', '2026-08-03T00:00:00Z'],
        ['cust_b', 'dev_1', '2026-08-03T00:00:00Z'],
        ['cust_c', 'dev_1', '2026-08-03T00:00:00Z'],
      ]),
    );
    const clusters = buildClusters(links, created);
    const cluster = clusters.get('cust_a');

    expect(cluster?.size).toBe(3);
    expect(cluster?.memberIds).toEqual(['cust_a', 'cust_b', 'cust_c']);
    expect(cluster?.formationSpanHours).toBeCloseTo(38, 0);
    expect(clusters.get('cust_c')).toBe(cluster);
  });

  it('excludes weak links so coincidental subnet pairs do not chain into one component', () => {
    // Without the strength floor, a -> b -> c -> d chains of coincidence merge into a
    // single meaningless cluster that swallows the real one.
    const chain = deriveLinks(
      'SHARED_IP_SUBNET',
      observations([
        ['cust_a', 'net_1', '2026-08-01T00:00:00Z'],
        ['cust_b', 'net_1', '2026-08-01T00:00:00Z'],
        ['cust_b', 'net_2', '2026-08-01T00:00:00Z'],
        ['cust_c', 'net_2', '2026-08-01T00:00:00Z'],
      ]),
    );
    expect(buildClusters(chain, created).size).toBe(0);
    expect(buildClusters(chain, created, 0).size).toBeGreaterThan(0);
    expect(MIN_CLUSTER_LINK_STRENGTH).toBeGreaterThan(0.35);
  });

  it('names the link types that bind a cluster', () => {
    const links = [
      ...deriveLinks(
        'SHARED_DEVICE',
        observations([
          ['cust_a', 'd', '2026-08-01T00:00:00Z'],
          ['cust_b', 'd', '2026-08-01T00:00:00Z'],
        ]),
      ),
      ...deriveLinks(
        'SHARED_CARD_FP',
        observations([
          ['cust_b', 'c', '2026-08-01T00:00:00Z'],
          ['cust_c', 'c', '2026-08-01T00:00:00Z'],
        ]),
      ),
    ];
    expect(buildClusters(links, created).get('cust_a')?.linkTypes).toEqual([
      'SHARED_CARD_FP',
      'SHARED_DEVICE',
    ]);
  });
});

describe('expand', () => {
  const edges: GraphEdge[] = [
    { fromId: 'a', toId: 'b', linkType: 'SHARED_DEVICE', strength: 0.9 },
    { fromId: 'b', toId: 'c', linkType: 'SHARED_CARD_FP', strength: 0.85 },
    { fromId: 'c', toId: 'd', linkType: 'SHARED_EMAIL_ROOT', strength: 0.7 },
  ];

  it('walks both directions from the root', () => {
    expect(
      expand('b', edges, { maxDepth: 1 })
        .map((node) => node.id)
        .sort(),
    ).toEqual(['a', 'b', 'c']);
  });

  it('stops at the documented depth', () => {
    const reached = expand('a', edges).map((node) => node.id);
    expect(reached).toContain('c');
    // 'd' sits three hops out and must not appear.
    expect(reached).not.toContain('d');
    expect(MAX_DEPTH).toBe(2);
  });

  it('records how each node was reached', () => {
    const nodes = expand('a', edges);
    expect(nodes.find((node) => node.id === 'a')?.via).toBeNull();
    expect(nodes.find((node) => node.id === 'b')?.via).toEqual({
      fromId: 'a',
      linkType: 'SHARED_DEVICE',
      strength: 0.9,
    });
  });

  it('caps the node count and never exceeds the documented ceiling', () => {
    const wide: GraphEdge[] = Array.from({ length: 400 }, (_, index) => ({
      fromId: 'hub',
      toId: `n${index}`,
      linkType: 'SHARED_DEVICE' as const,
      strength: 0.9,
    }));
    expect(expand('hub', wide, { maxNodes: 10 })).toHaveLength(10);
    expect(expand('hub', wide, { maxNodes: 5_000 }).length).toBeLessThanOrEqual(MAX_NODES);
  });

  it('does not revisit nodes in a cycle', () => {
    const cyclic: GraphEdge[] = [
      { fromId: 'a', toId: 'b', linkType: 'SHARED_DEVICE', strength: 0.9 },
      { fromId: 'b', toId: 'a', linkType: 'SHARED_DEVICE', strength: 0.9 },
    ];
    expect(expand('a', cyclic).map((node) => node.id)).toEqual(['a', 'b']);
  });
});
