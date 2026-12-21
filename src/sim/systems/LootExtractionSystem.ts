import type { EventBus } from '@engine/EventBus';
import type { InteractableState, LootDropState, PlayerState, RunSummary } from '@sim/types';

const LOOT_MAGNET_SPEED = 560;
const LOOT_PICKUP_RADIUS = 28;
const EARLY_EXTRACT_HOLD_SEC = 4.0;
const BOSS_EXTRACT_HOLD_SEC = 1.5;
const EXTRACT_DECAY_DELAY_SEC = 1.5;
const EXTRACT_DECAY_RATE = 0.35;
const SHRINE_CHANNEL_SEC = 1.5;
const DEATH_TETHER_SHARD_RATIO = 0.35;

/**
 * Updates active extraction loot drops (Shards, Blueprints, Boss Cores, Health Orbs, Caches):
 * magnetizes pickups inside pickup range and collects them into the player's Unbanked Satchel.
 */
export function handleLootCollection(
  player: PlayerState,
  lootDrops: LootDropState[],
  dt: number,
  events: EventBus,
): void {
  const magnetDist = player.pickupRadius * 1.25;
  const magnetDistSq = magnetDist * magnetDist;
  const pickupDistSq = LOOT_PICKUP_RADIUS * LOOT_PICKUP_RADIUS;

  for (let i = 0; i < lootDrops.length; i++) {
    const drop = lootDrops[i]!;
    if (!drop.active) continue;

    drop.age += dt;
    const dx = player.x - drop.x;
    const dy = player.y - drop.y;
    const distSq = dx * dx + dy * dy;

    if (!drop.magnetized && distSq <= magnetDistSq) {
      drop.magnetized = true;
    }

    if (drop.magnetized && distSq > 1e-4) {
      const dist = Math.sqrt(distSq);
      const step = Math.min(dist, LOOT_MAGNET_SPEED * dt);
      drop.x += (dx / dist) * step;
      drop.y += (dy / dist) * step;
    }

    const postDx = player.x - drop.x;
    const postDy = player.y - drop.y;
    if (postDx * postDx + postDy * postDy > pickupDistSq) {
      continue;
    }

    // Collect drop into Unbanked Satchel or instant heal
    switch (drop.kind) {
      case 'shard': {
        const amount = Math.max(1, Math.round(drop.value));
        player.unbankedShards += amount;
        if (amount >= 15) {
          events.emit({
            type: 'callout',
            x: player.x,
            y: player.y - 26,
            text: `+${amount} SHARDS`,
            color: '#FFE600',
            scale: 1.0,
          });
        }
        break;
      }

      case 'boss_core': {
        const cores = Math.max(1, Math.round(drop.value));
        player.unbankedBossCores += cores;
        events.emit({
          type: 'callout',
          x: player.x,
          y: player.y - 34,
          text: 'BOSS CORE!',
          color: '#FF1E6E',
          scale: 1.35,
        });
        break;
      }

      case 'blueprint': {
        if (drop.blueprintId && !player.unbankedBlueprints.includes(drop.blueprintId)) {
          player.unbankedBlueprints.push(drop.blueprintId);
        }
        events.emit({
          type: 'callout',
          x: player.x,
          y: player.y - 34,
          text: 'BLUEPRINT SECURED!',
          color: '#00F0FF',
          scale: 1.25,
        });
        break;
      }

      case 'health_orb': {
        const heal = Math.max(15, Math.round(drop.value));
        player.hp = Math.min(player.maxHp, player.hp + heal);
        events.emit({
          type: 'callout',
          x: player.x,
          y: player.y - 28,
          text: `+${heal} HP`,
          color: '#00F5A0',
          scale: 1.05,
        });
        break;
      }

      case 'chest': {
        const bonusShards = Math.max(25, Math.round(drop.value));
        player.unbankedShards += bonusShards;
        if (drop.blueprintId && !player.unbankedBlueprints.includes(drop.blueprintId)) {
          player.unbankedBlueprints.push(drop.blueprintId);
        }
        events.emit({
          type: 'callout',
          x: player.x,
          y: player.y - 34,
          text: 'VAULT CACHE!',
          color: '#FFE600',
          scale: 1.3,
        });
        break;
      }
    }

    drop.active = false;
  }
}

/**
 * Updates physical Extraction Portal Pad (4.0s hold during early window / 1.5s post-boss,
 * pauses on exit, decays slowly after 1.5s away) and the NW Risk Shrine (1.5s stand channel).
 */
export function updateExtractionAndShrine(
  player: PlayerState,
  interactables: InteractableState[],
  _elapsedSec: number,
  earlyOpen: boolean,
  bossDefeated: boolean,
  dt: number,
  events: EventBus,
): { extracted: boolean; shrineTriggered: boolean } {
  let extracted = false;
  let shrineTriggered = false;

  for (let i = 0; i < interactables.length; i++) {
    const item = interactables[i]!;
    if (!item.active) continue;

    const dx = player.x - item.x;
    const dy = player.y - item.y;
    const inside = dx * dx + dy * dy <= item.radius * item.radius;

    if (item.kind === 'EXTRACTION_PAD') {
      item.available = earlyOpen || bossDefeated;

      if (!item.available) {
        item.progress = Math.max(0, item.progress - dt * 0.6);
        item.channelSec = 0;
        item.armedTimer = 0;
        continue;
      }

      const holdSec = bossDefeated ? BOSS_EXTRACT_HOLD_SEC : EARLY_EXTRACT_HOLD_SEC;
      if (inside) {
        item.armedTimer = 0;
        item.progress = Math.min(1, item.progress + dt / holdSec);
        item.channelSec = item.progress * holdSec;
        if (item.progress >= 1) {
          extracted = true;
        }
      } else {
        // Pause on exit, decay slowly only after 1.5s outside pad
        item.armedTimer += dt;
        if (item.armedTimer > EXTRACT_DECAY_DELAY_SEC) {
          item.progress = Math.max(0, item.progress - EXTRACT_DECAY_RATE * dt);
        }
        item.channelSec = item.progress * holdSec;
      }
    } else if (item.kind === 'RISK_SHRINE') {
      if (!item.available || item.usedCount > 0) {
        continue;
      }

      if (inside) {
        item.progress = Math.min(1, item.progress + dt / SHRINE_CHANNEL_SEC);
        item.channelSec = item.progress * SHRINE_CHANNEL_SEC;
        if (item.progress >= 1) {
          item.usedCount += 1;
          item.available = false;
          shrineTriggered = true;
          events.emit({
            type: 'shrine_trigger',
            shrineId: item.id,
            x: item.x,
            y: item.y,
            stage: 'activated',
          });
          events.emit({
            type: 'callout',
            x: item.x,
            y: item.y - 40,
            text: 'RISK SHRINE! ELITE AMBUSH!',
            color: '#FF1E6E',
            scale: 1.35,
          });
        }
      } else {
        item.progress = Math.max(0, item.progress - dt * 0.65);
        item.channelSec = item.progress * SHRINE_CHANNEL_SEC;
      }
    }
  }

  return { extracted, shrineTriggered };
}

/**
 * Produces the canonical post-run extraction or Emergency Tether breakdown:
 * - Extracted: 100% shards * greedMultiplier * (2x if Boss defeated) + Boss Cores + all Blueprints.
 * - Dead (Emergency Tether): 35% of raw shards + 1 Secured Pocket Blueprint (equipped gear never lost).
 */
export function finalizeRunSummary(
  outcome: 'extracted' | 'dead',
  player: PlayerState,
  elapsedSec: number,
  waveIndex: number,
  bossDefeated: boolean,
): RunSummary {
  const rawShards = Math.max(0, Math.round(player.unbankedShards));
  const greedMultiplier = Math.max(1, player.greedMultiplier);
  const bossBonusMultiplier = outcome === 'extracted' && bossDefeated ? 2.0 : 1.0;

  let shardsBanked: number;
  let shardsLost: number;
  let bossCoresBanked: number;
  let blueprintsBanked: string[];

  if (outcome === 'extracted') {
    shardsBanked = Math.round(rawShards * greedMultiplier * bossBonusMultiplier);
    shardsLost = 0;
    bossCoresBanked = Math.max(0, Math.round(player.unbankedBossCores));
    blueprintsBanked = [...player.unbankedBlueprints];
  } else {
    shardsBanked = Math.round(rawShards * DEATH_TETHER_SHARD_RATIO);
    shardsLost = Math.max(0, rawShards - shardsBanked);
    bossCoresBanked = 0;
    blueprintsBanked = player.unbankedBlueprints.slice(0, 1);
  }

  // Flag evolution deed cleanly if any equipped weapon reached Lv 5 evolution
  const newlyUnlockedDeeds: string[] = [];
  if (player.weapons.some((w) => w.evolutionId !== null)) {
    newlyUnlockedDeeds.push('deed_evolution');
  }

  return {
    outcome,
    elapsedSec,
    waveReached: waveIndex + 1,
    levelReached: player.level,
    kills: player.kills,
    elitesKilled: player.elitesKilled,
    bossDefeated,
    rawShards,
    greedMultiplier,
    bossBonusMultiplier,
    shardsBanked,
    shardsLost,
    bossCoresBanked,
    blueprintsBanked,
    newlyUnlockedDeeds,
  };
}
