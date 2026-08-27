/**
 * Deterministic pseudo-random number generation for the synthetic dataset.
 *
 * Reproducibility is a hard requirement (Rules.md §16.8): the same seed must produce a
 * byte-identical dataset. Nothing here touches Math.random or the clock.
 *
 * Streams are forked by label rather than shared, so adding a generator does not shift
 * every value produced after it. That keeps existing scenarios stable as the seed grows.
 */

const UINT32 = 0x100000000;

/** FNV-1a, used to turn a stream label into a stable 32-bit offset. */
function hashLabel(label: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < label.length; i += 1) {
    hash ^= label.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export class Rng {
  private state: number;

  constructor(seed: number) {
    // A zero state would make mulberry32 degenerate.
    this.state = seed >>> 0 || 0x9e3779b9;
  }

  /** Independent stream derived from this seed and a label. */
  static forLabel(seed: number, label: string): Rng {
    return new Rng((seed ^ hashLabel(label)) >>> 0);
  }

  fork(label: string): Rng {
    return Rng.forLabel(this.state, label);
  }

  /** mulberry32 — small, fast, and adequate for shaping synthetic traffic. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / UINT32;
  }

  /** Inclusive on both ends. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  float(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  bool(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    const item = items[Math.floor(this.next() * items.length)];
    if (item === undefined) {
      throw new Error('Rng.pick called with an empty collection');
    }
    return item;
  }

  /** Picks by relative weight. Weights need not sum to one. */
  weighted<T>(entries: ReadonlyArray<readonly [T, number]>): T {
    const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
    let threshold = this.next() * total;
    for (const [value, weight] of entries) {
      threshold -= weight;
      if (threshold <= 0) return value;
    }
    const last = entries[entries.length - 1];
    if (!last) throw new Error('Rng.weighted called with an empty collection');
    return last[0];
  }

  /** Box–Muller. Used for amounts and inter-arrival jitter. */
  normal(mean: number, stdDev: number): number {
    const u1 = Math.max(this.next(), Number.EPSILON);
    const u2 = this.next();
    return mean + stdDev * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }

  /** Log-normal is a better fit than normal for payment amounts. */
  logNormal(medianValue: number, sigma: number): number {
    return medianValue * Math.exp(this.normal(0, sigma));
  }

  hex(length: number): string {
    let out = '';
    for (let i = 0; i < length; i += 1) {
      out += Math.floor(this.next() * 16).toString(16);
    }
    return out;
  }

  shuffle<T>(items: T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.next() * (i + 1));
      const a = out[i];
      const b = out[j];
      if (a === undefined || b === undefined) continue;
      out[i] = b;
      out[j] = a;
    }
    return out;
  }
}

/**
 * Issues collision-free prefixed identifiers of a fixed shape. Every entity of a kind
 * shares one shape, so no identifier reveals how the record was produced.
 */
export class IdFactory {
  private readonly used = new Set<string>();
  private readonly rng: Rng;

  constructor(rng: Rng) {
    this.rng = rng;
  }

  next(prefix: string, hexLength: number): string {
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const candidate = `${prefix}_${this.rng.hex(hexLength)}`;
      if (!this.used.has(candidate)) {
        this.used.add(candidate);
        return candidate;
      }
    }
    throw new Error(`Exhausted identifier space for prefix "${prefix}"`);
  }

  /** Reserves a specific identifier so a generator can never later collide with it. */
  reserve(id: string): string {
    if (this.used.has(id)) {
      throw new Error(`Identifier already in use: ${id}`);
    }
    this.used.add(id);
    return id;
  }
}
