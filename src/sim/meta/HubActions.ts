import { CLASSES } from '@data/classes';
import { GEAR_ITEMS, getGearDef } from '@data/gear';
import { DEEDS } from '@data/weapons';
import type { GearSlot, GearStatKey } from '@data/schemas';
import type { SaveState } from '@sim/meta/SaveSchema';
import type { RunSummary } from '@sim/types';

const ALL_SLOTS: readonly GearSlot[] = ['weapon', 'offhand', 'cape', 'mount'];

function createZeroGearStats(): Record<GearStatKey, number> {
  return {
    moveSpeedPct: 0,
    areaPct: 0,
    dashCdPct: 0,
    satchelBonusPct: 0,
    pickupRadiusPct: 0,
    damagePct: 0,
    maxHpFlat: 0,
    critChancePct: 0,
    hazardSlowResistPct: 0,
    shieldRegenSec: 0,
  };
}

/**
 * Aggregates capped Hub Gear base stats + unlocked upgrade tier deltas across all 4 equipped slots.
 */
export function computeHubGearStats(save: Readonly<SaveState>): Record<GearStatKey, number> {
  const totals = createZeroGearStats();

  for (const slot of ALL_SLOTS) {
    const gearId = save.equippedGear[slot];
    if (!gearId) continue;
    const def = GEAR_ITEMS.find((g) => g.id === gearId);
    if (!def) continue;

    const owned = save.ownedGear[gearId];
    const level = Math.max(1, Math.min(5, owned?.level ?? 1));

    for (const [k, v] of Object.entries(def.baseStats) as [GearStatKey, number][]) {
      totals[k] += v;
    }

    for (const tier of def.upgradeTiers) {
      if (tier.level <= level) {
        for (const [k, v] of Object.entries(tier.statDelta) as [GearStatKey, number][]) {
          totals[k] += v;
        }
      }
    }
  }

  // Clamp defensive/timer stats cleanly
  if (totals.shieldRegenSec < 0) totals.shieldRegenSec = 0;
  if (totals.dashCdPct > 0.45) totals.dashCdPct = 0.45;
  if (totals.hazardSlowResistPct > 0.85) totals.hazardSlowResistPct = 0.85;

  return totals;
}

/**
 * Computes total Active Spell cooldown reduction ratio (0..0.45) from a gear item's Forge level.
 */
export function getGearCdReduction(save: Readonly<SaveState>, gearId: string): number {
  const def = GEAR_ITEMS.find((g) => g.id === gearId);
  if (!def) return 0;
  const level = Math.max(1, Math.min(5, save.ownedGear[gearId]?.level ?? 1));
  let total = 0;
  for (const tier of def.upgradeTiers) {
    if (tier.level <= level && tier.cdReductionPct) {
      total += tier.cdReductionPct;
    }
  }
  return Math.max(0, Math.min(0.45, total));
}

/**
 * Checks whether the player has unlocked a specific Lv 3 Minor or Lv 5 Mastery perk on an equipped item.
 */
export function hasGearPerk(save: Readonly<SaveState>, gearId: string, perkId: string): boolean {
  const owned = save.ownedGear[gearId];
  if (!owned) return false;
  const def = getGearDef(gearId);
  if (def.id !== gearId) return false;
  for (const tier of def.upgradeTiers) {
    if (tier.level <= owned.level && tier.perkId === perkId) {
      return true;
    }
  }
  return false;
}

/**
 * Selects an unlocked playable class in the Hub.
 */
export function applySelectClass(save: SaveState, classId: string): boolean {
  const exists = CLASSES.some((c) => c.id === classId);
  if (!exists || !save.unlockedClasses.includes(classId)) {
    return false;
  }
  save.selectedClassId = classId;
  return true;
}

/**
 * Equips an owned gear item into its matching slot.
 */
export function applyEquipGear(save: SaveState, gearId: string): boolean {
  const def = GEAR_ITEMS.find((g) => g.id === gearId);
  if (!def || !save.ownedGear[gearId]) {
    return false;
  }
  save.equippedGear[def.slot] = gearId;
  return true;
}

/**
 * Upgrades an owned gear item by 1 Forge tier (capped at Lv 5) using banked Shards & Boss Cores.
 */
export function applyUpgradeGear(save: SaveState, gearId: string): boolean {
  const def = GEAR_ITEMS.find((g) => g.id === gearId);
  const owned = save.ownedGear[gearId];
  if (!def || !owned || owned.level >= 5) {
    return false;
  }

  const nextLevel = owned.level + 1;
  const nextTier = def.upgradeTiers.find((t) => t.level === nextLevel);
  if (!nextTier) {
    return false;
  }

  const bossCoreCost = nextTier.bossCoreCost ?? 0;
  if (save.shards < nextTier.shardCost || save.bossCores < bossCoreCost) {
    return false;
  }

  save.shards -= nextTier.shardCost;
  save.bossCores -= bossCoreCost;
  owned.level = nextLevel;
  return true;
}

/**
 * Crafts a new gear item at Lv 1 once its Blueprint is unlocked and Forge costs are met.
 */
export function applyCraftBlueprint(save: SaveState, gearId: string): boolean {
  const def = GEAR_ITEMS.find((g) => g.id === gearId);
  if (!def || !def.craftCost || save.ownedGear[gearId]) {
    return false;
  }

  const { shards, bossCores = 0, blueprintId } = def.craftCost;
  if (!save.unlockedBlueprints.includes(blueprintId)) {
    return false;
  }
  if (save.shards < shards || save.bossCores < bossCores) {
    return false;
  }

  save.shards -= shards;
  save.bossCores -= bossCores;
  save.ownedGear[gearId] = { level: 1 };
  return true;
}

/**
 * Banks extraction/tether run rewards into persistent SaveState, updates best stats,
 * evaluates M1 Deeds, grants Deed rewards, and returns newly unlocked Deed IDs.
 */
export function applyBankRunLoot(save: SaveState, summary: RunSummary): string[] {
  save.shards += Math.max(0, Math.floor(summary.shardsBanked));
  save.bossCores += Math.max(0, Math.floor(summary.bossCoresBanked));

  for (const bpId of summary.blueprintsBanked) {
    if (bpId && !save.unlockedBlueprints.includes(bpId)) {
      save.unlockedBlueprints.push(bpId);
    }
  }

  // Update persistent run statistics
  save.bestRunStats.runsPlayed += 1;
  if (summary.outcome === 'extracted') {
    save.bestRunStats.extractionsCompleted += 1;
  }
  if (summary.bossDefeated) {
    save.bestRunStats.bossesDefeated += 1;
    if (
      save.bestRunStats.fastestBossSec === null ||
      summary.elapsedSec < save.bestRunStats.fastestBossSec
    ) {
      save.bestRunStats.fastestBossSec = summary.elapsedSec;
    }
  }
  if (summary.kills > save.bestRunStats.bestKills) {
    save.bestRunStats.bestKills = summary.kills;
  }
  if (summary.shardsBanked > save.bestRunStats.bestShardsInRun) {
    save.bestRunStats.bestShardsInRun = summary.shardsBanked;
  }

  // Evaluate starter Deeds
  const newlyUnlocked: string[] = [];

  for (const deed of DEEDS) {
    if (save.deedsCompleted.includes(deed.id)) {
      continue;
    }

    let completed = false;
    switch (deed.id) {
      case 'deed_first_extract':
        completed = summary.outcome === 'extracted';
        break;
      case 'deed_evolution':
        completed = summary.newlyUnlockedDeeds.includes('deed_evolution');
        break;
      case 'deed_slayer_250':
        completed = summary.kills >= 250;
        break;
      case 'deed_high_roller':
        completed = summary.outcome === 'extracted' && summary.shardsBanked >= 150;
        break;
      case 'deed_boss_slayer':
        completed = summary.bossDefeated;
        break;
      default:
        completed = false;
        break;
    }

    if (!completed) continue;

    save.deedsCompleted.push(deed.id);
    newlyUnlocked.push(deed.id);

    if (deed.rewardType === 'shards' && deed.rewardAmount) {
      save.shards += deed.rewardAmount;
    } else if (deed.rewardType === 'blueprint' && deed.rewardId) {
      if (!save.unlockedBlueprints.includes(deed.rewardId)) {
        save.unlockedBlueprints.push(deed.rewardId);
      }
    } else if (deed.rewardType === 'class' && deed.rewardId) {
      if (!save.unlockedClasses.includes(deed.rewardId)) {
        save.unlockedClasses.push(deed.rewardId);
      }
    }
  }

  summary.newlyUnlockedDeeds = newlyUnlocked;
  return newlyUnlocked;
}
