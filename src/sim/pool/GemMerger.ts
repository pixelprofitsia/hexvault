import type { ObjectPool } from '@sim/pool/EntityPools';
import type { XpGemState } from '@sim/types';

export const MAX_ACTIVE_GROUND_GEMS = 250;
const TIER2_XP_THRESHOLD = 12;
const TIER3_XP_THRESHOLD = 45;

/** Pre-allocated scratch buffers so gem merging never triggers GC. */
const candidateSlots = new Int32Array(1500);
const candidateScores = new Float32Array(1500);

function tierForValue(value: number): 1 | 2 | 3 {
  if (value >= TIER3_XP_THRESHOLD) return 3;
  if (value >= TIER2_XP_THRESHOLD) return 2;
  return 1;
}

/**
 * Spatial XP gem coalescing: caps active ground XP gems at `maxGems` (default 250)
 * by merging the oldest/farthest unmagnetized gems into Tier 2/3 Prism Gems while
 * retaining 100% of total XP value.
 */
export function coalesceXpGems(
  gemsPool: ObjectPool<XpGemState>,
  playerX: number,
  playerY: number,
  maxGems: number = MAX_ACTIVE_GROUND_GEMS,
): number {
  const excess = gemsPool.activeCount - maxGems;
  if (excess <= 0) return 0;

  const items = gemsPool.items;
  const activeIndices = gemsPool.activeIndices;
  const activeCount = gemsPool.activeCount;

  // Gather unmagnetized gems and score them by distance + age (prefer off-screen/oldest)
  let candCount = 0;
  for (let k = 0; k < activeCount; k++) {
    const slot = activeIndices[k]!;
    const g = items[slot]!;
    if (g.magnetized) continue;
    const dx = g.x - playerX;
    const dy = g.y - playerY;
    const distSq = dx * dx + dy * dy;
    // Prefer off-screen gems (>500u) and older gems
    const score = distSq * 0.001 + g.age * 40;
    candidateSlots[candCount] = slot;
    candidateScores[candCount] = score;
    candCount++;
  }

  if (candCount < 2) return 0;

  // Merge up to `mergesNeeded` excess gems into spatially nearby anchors (or highest-score anchor)
  let merged = 0;
  const mergesNeeded = Math.min(excess + 16, candCount - 1);

  // Pick top-scoring gem slots via lightweight partial passes (avoids allocating JS sort arrays)
  while (merged < mergesNeeded && candCount >= 2) {
    // Pick highest-score candidate as donor
    let donorIdx = 0;
    let bestScore = candidateScores[0]!;
    for (let i = 1; i < candCount; i++) {
      if (candidateScores[i]! > bestScore) {
        bestScore = candidateScores[i]!;
        donorIdx = i;
      }
    }

    const donorSlot = candidateSlots[donorIdx]!;
    const donor = items[donorSlot]!;

    // Remove donor from candidate list via swap-remove
    candCount--;
    candidateSlots[donorIdx] = candidateSlots[candCount]!;
    candidateScores[donorIdx] = candidateScores[candCount]!;

    // Find closest remaining candidate to absorb donor's XP (preferring within 240u)
    let targetIdx = 0;
    let minDistSq = Infinity;
    for (let i = 0; i < candCount; i++) {
      const s = candidateSlots[i]!;
      const target = items[s]!;
      const dx = target.x - donor.x;
      const dy = target.y - donor.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < minDistSq) {
        minDistSq = d2;
        targetIdx = i;
      }
    }

    const anchorSlot = candidateSlots[targetIdx]!;
    const anchor = items[anchorSlot]!;

    // Preserve 100% XP value and upgrade Prism Gem tier
    anchor.value += donor.value;
    anchor.tier = tierForValue(anchor.value);
    // Keep anchor slightly biased toward midpoint when close
    if (minDistSq < 180 * 180) {
      anchor.x = anchor.x * 0.75 + donor.x * 0.25;
      anchor.y = anchor.y * 0.75 + donor.y * 0.25;
    }

    gemsPool.releaseSlot(donorSlot);
    merged++;
  }

  return merged;
}
