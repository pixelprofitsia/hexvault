import { describe, expect, it } from 'vitest';
import { SeededRng } from '@engine/Rng';
import { SpatialHash } from '@sim/spatial/SpatialHash';

describe('SpatialHash Uniform Grid Accuracy vs Brute-Force O(N^2)', () => {
  it('matches brute-force radius queries 100% across 1,000 randomized entities with zero misses', () => {
    const worldWidth = 2600;
    const worldHeight = 2100;
    const entityCount = 1000;
    const rng = new SeededRng(0x1337c0de);
    const hash = new SpatialHash(worldWidth, worldHeight, 64, 2048);
    const queryBuf = new Int32Array(2048);

    const xs = new Float32Array(entityCount);
    const ys = new Float32Array(entityCount);

    for (let i = 0; i < entityCount; i++) {
      xs[i] = rng.range(0, worldWidth);
      ys[i] = rng.range(0, worldHeight);
      hash.insert(i, xs[i]!, ys[i]!);
    }

    expect(hash.cellsUsed).toBeGreaterThan(0);

    // Run 100 randomized + edge/corner radius queries
    const querySpecs: Array<{ x: number; y: number; r: number }> = [
      { x: 0, y: 0, r: 150 },
      { x: worldWidth, y: worldHeight, r: 150 },
      { x: worldWidth * 0.5, y: worldHeight * 0.5, r: 320 },
      { x: 64, y: 64, r: 64 },
    ];
    for (let q = 0; q < 96; q++) {
      querySpecs.push({
        x: rng.range(-50, worldWidth + 50),
        y: rng.range(-50, worldHeight + 50),
        r: rng.range(20, 360),
      });
    }

    for (const q of querySpecs) {
      const rSq = q.r * q.r;

      // 1. SpatialHash candidate query + exact circle filter
      const candCount = hash.queryRadius(q.x, q.y, q.r, queryBuf);
      const hashHits = new Set<number>();
      for (let k = 0; k < candCount; k++) {
        const idx = queryBuf[k]!;
        expect(hashHits.has(idx), 'SpatialHash returned duplicate entity index').toBe(false);
        const dx = xs[idx]! - q.x;
        const dy = ys[idx]! - q.y;
        if (dx * dx + dy * dy <= rSq) {
          hashHits.add(idx);
        }
      }

      // 2. Exact brute-force reference
      const bruteHits = new Set<number>();
      for (let i = 0; i < entityCount; i++) {
        const dx = xs[i]! - q.x;
        const dy = ys[i]! - q.y;
        if (dx * dx + dy * dy <= rSq) {
          bruteHits.add(i);
        }
      }

      expect(hashHits.size).toBe(bruteHits.size);
      for (const idx of bruteHits) {
        expect(hashHits.has(idx), `SpatialHash missed entity ${idx}`).toBe(true);
      }
    }
  });

  it('clears dirty cells cleanly across ticks with zero stale entries', () => {
    const hash = new SpatialHash(2600, 2100, 64, 256);
    const buf = new Int32Array(256);

    hash.insert(5, 100, 100);
    hash.insert(12, 120, 110);
    expect(hash.queryRadius(100, 100, 50, buf)).toBe(2);

    hash.clear();
    expect(hash.cellsUsed).toBe(0);
    expect(hash.queryRadius(100, 100, 50, buf)).toBe(0);

    hash.insert(5, 900, 900);
    expect(hash.queryRadius(100, 100, 50, buf)).toBe(0);
    expect(hash.queryRadius(900, 900, 50, buf)).toBe(1);
    expect(buf[0]).toBe(5);
  });
});
