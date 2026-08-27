import type { RiskNetwork } from '@/types/network';
import type { RiskBand } from '@/types';

/**
 * The network behind the sign-in page.
 *
 * Generated rather than queried, because sign-in happens before there is a session and
 * nothing on that page may read customer data. It is shaped like the real thing — a loose
 * field of accounts with one tight, high-risk cluster inside it — so the first thing
 * someone sees is the product's actual subject rather than an abstract particle field.
 *
 * Deterministic, so the page looks the same on every visit and in every screenshot.
 */

const BANDS: RiskBand[] = ['LOW', 'LOW', 'LOW', 'ELEVATED', 'HIGH'];

/** A small deterministic PRNG. No `Math.random()`: the page must not shimmer between loads. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

export function loginNetwork(): RiskNetwork {
  const random = seeded(20_260_825);
  const nodes = [];
  const links = [];

  const BACKGROUND = 46;
  const RING = 6;

  for (let index = 0; index < BACKGROUND; index += 1) {
    nodes.push({
      id: `n${index}`,
      kind: 'CUSTOMER' as const,
      band: BANDS[Math.floor(random() * BANDS.length)] ?? 'LOW',
      weight: random() * 0.5,
      group: 1 + (index % 5),
    });
  }

  // The ring: six accounts, all critical, all connected to each other. This is scenario C
  // in miniature — the shape the product exists to find.
  for (let index = 0; index < RING; index += 1) {
    nodes.push({
      id: `r${index}`,
      kind: index === 0 ? ('DEVICE' as const) : ('CUSTOMER' as const),
      band: 'CRITICAL' as const,
      weight: 0.75 + random() * 0.25,
      group: 0,
    });
  }

  for (let a = 0; a < RING; a += 1) {
    for (let b = a + 1; b < RING; b += 1) links.push({ source: `r${a}`, target: `r${b}` });
  }

  // Sparse links through the background, so the ring reads as unusually dense.
  for (let index = 0; index < BACKGROUND; index += 1) {
    if (random() > 0.45) continue;
    const other = Math.floor(random() * BACKGROUND);
    if (other !== index) links.push({ source: `n${index}`, target: `n${other}` });
  }

  return { nodes, links, focusGroup: 0 };
}
