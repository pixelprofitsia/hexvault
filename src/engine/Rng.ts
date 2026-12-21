/**
 * Deterministic seeded PRNG (Mulberry32).
 * Zero DOM/framework dependencies; safe for headless simulation & replays.
 */
export class SeededRng {
  private state: number;

  constructor(seed: number = 0x5eed1234) {
    this.state = seed >>> 0;
  }

  /** Returns a float in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns a float in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Returns an integer in [min, maxInclusive]. */
  int(min: number, maxInclusive: number): number {
    const lo = Math.ceil(min);
    const hi = Math.floor(maxInclusive);
    if (hi <= lo) return lo;
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  /** Returns true with the given probability in [0, 1]. */
  chance(probability: number): boolean {
    if (probability <= 0) return false;
    if (probability >= 1) return true;
    return this.next() < probability;
  }

  /** Uniformly picks one item from a non-empty array. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('SeededRng.pick called with empty array');
    }
    const idx = Math.floor(this.next() * items.length);
    return items[idx]!;
  }

  /** Picks one item according to positive weights aligned with `items`. */
  weightedPick<T>(items: readonly T[], weights: readonly number[]): T {
    if (items.length === 0 || items.length !== weights.length) {
      throw new Error('SeededRng.weightedPick requires non-empty arrays of equal length');
    }
    let total = 0;
    for (let i = 0; i < weights.length; i++) {
      const w = weights[i]!;
      if (w > 0) total += w;
    }
    if (total <= 0) {
      return items[0]!;
    }
    let roll = this.next() * total;
    let lastPositiveIndex = 0;
    for (let i = 0; i < weights.length; i++) {
      const w = weights[i]!;
      if (w <= 0) continue;
      lastPositiveIndex = i;
      roll -= w;
      if (roll <= 0) {
        return items[i]!;
      }
    }
    return items[lastPositiveIndex]!;
  }

  /** Fisher-Yates in-place shuffle returning the same array reference. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = items[i]!;
      items[i] = items[j]!;
      items[j] = tmp;
    }
    return items;
  }

  /** Returns the current uint32 internal PRNG state. */
  getState(): number {
    return this.state >>> 0;
  }

  /** Restores the internal uint32 PRNG state. */
  setState(state: number): void {
    this.state = state >>> 0;
  }
}
