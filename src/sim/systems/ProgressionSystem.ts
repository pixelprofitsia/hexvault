import { getClassDef } from '@data/classes';
import { getGearDef } from '@data/gear';
import {
  AUTO_WEAPONS,
  PASSIVES,
  TAG_PERKS,
  getAutoWeaponDef,
  getPassiveDef,
} from '@data/weapons';
import type { AutoWeaponDef, BuildTag } from '@data/schemas';
import type { EventBus } from '@engine/EventBus';
import type { SeededRng } from '@engine/Rng';
import { computeHubGearStats, getGearCdReduction } from '@sim/meta/HubActions';
import type { SaveState } from '@sim/meta/SaveSchema';
import type { DraftOption, PlayerState } from '@sim/types';

const BASE_PICKUP_RADIUS = 110;
const BASE_CRIT_CHANCE = 0.08;
const BASE_CRIT_DAMAGE = 1.75;

/**
 * Calibrated XP curve for a punchy 4.5-5.0 min M1 run (~12-16 level-ups):
 * - Lv 1->2: 45 XP (~5 swarmers — immediate first draft hook at ~8-10s)
 * - Hits Lv 8-10 around 2:15-2:30 for first Lv 5 Evolution right at Early Extraction.
 */
export function xpRequiredForLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return Math.round(45 + (lv - 1) * 32 + Math.pow(lv - 1, 1.55) * 14);
}

/**
 * Recomputes derived player combat stats, active tag counts/perks, and Active Spell max cooldowns
 * from Class + Hub Gear + In-Run Weapons & Passives + Hex-Broker satchel scaling.
 */
export function recalculatePlayerStats(player: PlayerState, save: Readonly<SaveState>): void {
  const classDef = getClassDef(player.classId);
  const hubStats = computeHubGearStats(save);

  // Aggregate in-run passive ranks
  let passiveHaste = 0;
  let passiveArea = 0;
  let passiveCritChance = 0;
  let passiveCritDmg = 0;
  let passivePickupRadius = 0;
  let passiveActiveCdr = 0;
  let passiveMoveSpeed = 0;
  let passiveMaxHp = 0;

  for (const pSlot of player.passives) {
    const def = getPassiveDef(pSlot.passiveId);
    const rank = Math.max(0, pSlot.level);
    const s = def.statPerLevel;
    if (s.hastePct) passiveHaste += s.hastePct * rank;
    if (s.areaPct) passiveArea += s.areaPct * rank;
    if (s.critChancePct) passiveCritChance += s.critChancePct * rank;
    if (s.critDmgPct) passiveCritDmg += s.critDmgPct * rank;
    if (s.pickupRadiusPct) passivePickupRadius += s.pickupRadiusPct * rank;
    if (s.activeCdrPct) passiveActiveCdr += s.activeCdrPct * rank;
    if (s.moveSpeedPct) passiveMoveSpeed += s.moveSpeedPct * rank;
    if (s.maxHpFlat) passiveMaxHp += s.maxHpFlat * rank;
  }

  // Recompute tag counts across equipped Auto-Weapons (aligned to 2-piece thresholds)
  const tagCounts: Record<BuildTag, number> = {
    kinetic: 0,
    spark: 0,
    void: 0,
    pyro: 0,
  };
  for (const wSlot of player.weapons) {
    const wDef = getAutoWeaponDef(wSlot.weaponId);
    for (const tag of wDef.tags) {
      tagCounts[tag] += 1;
    }
  }
  player.activeTagCounts = tagCounts;

  const activePerks: string[] = [];
  for (const perk of TAG_PERKS) {
    if (tagCounts[perk.tag] >= perk.threshold) {
      activePerks.push(perk.id);
    }
  }
  player.activeTagPerks = activePerks;

  const voidAreaBonus = activePerks.includes('tag_void_2') ? 0.18 : 0;

  // Hex-Broker passive: Greed Dividend scales Damage & Area from unbanked Shards
  let greedDmgBonus = 0;
  let greedAreaBonus = 0;
  if (player.classId === 'hex_broker') {
    const stacks = Math.floor(Math.max(0, player.unbankedShards) / 100);
    const dmgPer100 = classDef.passiveRule.params.dmgPer100Shards ?? 0.04;
    const areaPer100 = classDef.passiveRule.params.areaPer100Shards ?? 0.02;
    const maxDmg = classDef.passiveRule.params.maxDmgBonus ?? 0.6;
    const maxArea = classDef.passiveRule.params.maxAreaBonus ?? 0.3;
    greedDmgBonus = Math.min(maxDmg, stacks * dmgPer100);
    greedAreaBonus = Math.min(maxArea, stacks * areaPer100);
  }

  // Max HP (preserve extra HP gained cleanly without full-healing on stat refresh)
  const prevMaxHp = player.maxHp;
  const newMaxHp = Math.max(1, Math.round(classDef.baseHp + hubStats.maxHpFlat + passiveMaxHp));
  player.maxHp = newMaxHp;
  if (prevMaxHp > 0 && newMaxHp > prevMaxHp) {
    player.hp = Math.min(newMaxHp, player.hp + (newMaxHp - prevMaxHp));
  } else if (player.hp > newMaxHp) {
    player.hp = newMaxHp;
  }

  player.moveSpeed = classDef.baseMoveSpeed * (1 + hubStats.moveSpeedPct + passiveMoveSpeed);
  player.pickupRadius = BASE_PICKUP_RADIUS * (1 + hubStats.pickupRadiusPct + passivePickupRadius);
  player.damageMult = 1 + hubStats.damagePct + greedDmgBonus;
  player.areaMult = 1 + hubStats.areaPct + passiveArea + greedAreaBonus + voidAreaBonus;
  player.hasteMult = 1 + passiveHaste;
  player.critChance = Math.min(0.95, BASE_CRIT_CHANCE + hubStats.critChancePct + passiveCritChance);
  player.critDamageMult = BASE_CRIT_DAMAGE + passiveCritDmg;
  player.activeCdrMult = Math.max(0.45, 1 - passiveActiveCdr);

  player.maxDashCharges = classDef.dashCharges;
  player.dashRechargeDuration = Math.max(0.75, classDef.dashCooldownSec * (1 - hubStats.dashCdPct));
  if (player.dashCharges > player.maxDashCharges) {
    player.dashCharges = player.maxDashCharges;
  }

  player.maxShieldPips = hubStats.shieldRegenSec > 0 ? 1 : 0;
  if (player.shieldPips > player.maxShieldPips) {
    player.shieldPips = player.maxShieldPips;
  }

  // Sync Active Spell max cooldowns with Hub Forge CDR + In-Run Active CDR passive
  const syncSpellCd = (slot: 'weapon' | 'offhand' | 'mount'): void => {
    const gearId = player.equippedGear[slot];
    const gearDef = getGearDef(gearId);
    const active = gearDef.activeSpell;
    if (!active) return;
    const gearCdr = getGearCdReduction(save, gearId);
    const cd = Math.max(1.2, active.cooldownSec * (1 - gearCdr) * player.activeCdrMult);
    player.spells[slot].cooldownMax = cd;
    if (player.spells[slot].cooldownRemaining > cd) {
      player.spells[slot].cooldownRemaining = cd;
    }
  };
  syncSpellCd('weapon');
  syncSpellCd('offhand');
  syncSpellCd('mount');
}

/**
 * Adds XP to the player (applying any XP gain passive).
 * Returns true if a level-up occurred and emits a `level_up` SimEvent.
 */
export function grantXp(player: PlayerState, amount: number, events: EventBus): boolean {
  if (amount <= 0) return false;

  let xpBonusPct = 0;
  for (const pSlot of player.passives) {
    const def = getPassiveDef(pSlot.passiveId);
    if (def.statPerLevel.xpGainPct) {
      xpBonusPct += def.statPerLevel.xpGainPct * pSlot.level;
    }
  }

  player.xp += amount * (1 + xpBonusPct);

  if (player.xp >= player.xpToNext) {
    player.xp -= player.xpToNext;
    player.level += 1;
    player.xpToNext = xpRequiredForLevel(player.level);
    events.emit({
      type: 'level_up',
      level: player.level,
      x: player.x,
      y: player.y,
    });
    return true;
  }

  return false;
}

function buildEvolutionCards(
  weaponDef: AutoWeaponDef,
  currentLevel: number,
): [DraftOption, DraftOption] {
  const [evoA, evoB] = weaponDef.evolutions;
  const makeCard = (evo: typeof evoA): DraftOption => ({
    id: `evo_${weaponDef.id}_${evo.id}`,
    kind: 'evolution',
    targetId: weaponDef.id,
    evolutionId: evo.id,
    title: evo.name,
    subtitle: `${weaponDef.name} • Branch ${evo.branch}`,
    badge: 'EVOLUTION',
    description: evo.summary,
    accentColor: evo.accentColor,
    tags: weaponDef.tags,
    currentLevel,
    nextLevel: 5,
  });
  return [makeCard(evoA), makeCard(evoB)];
}

/**
 * Generates 3 crisp level-up draft cards with soft synergy weighting & zero dead-end evolutions:
 * - Any Lv 4 unevolved Auto-Weapon immediately surfaces BOTH Branch A & Branch B Evolution cards.
 * - `forceEvolution` (e.g., Elite Chest) evolves a Lv 4 weapon or boosts the highest-level unevolved weapon.
 * - Soft bias favors upgrading owned weapons (pushing toward Lv 5 Evolution) & matching active Tags.
 */
export function generateDraftOptions(
  player: PlayerState,
  rng: SeededRng,
  forceEvolution: boolean = false,
): DraftOption[] {
  const classDef = getClassDef(player.classId);
  const selected: DraftOption[] = [];
  const usedKeys = new Set<string>();

  // 1. Evolution priority: check for any Lv 4 unevolved weapon (or highest-level if forceEvolution)
  const lv4Ready = player.weapons.filter((w) => w.level >= 4 && w.evolutionId === null);
  let evoTarget = lv4Ready.length > 0 ? rng.pick(lv4Ready) : null;

  if (!evoTarget && forceEvolution) {
    const unevolved = player.weapons
      .filter((w) => w.evolutionId === null)
      .sort((a, b) => b.level - a.level);
    evoTarget = unevolved[0] ?? null;
  }

  if (evoTarget) {
    const weaponDef = getAutoWeaponDef(evoTarget.weaponId);
    const [cardA, cardB] = buildEvolutionCards(weaponDef, evoTarget.level);
    selected.push(cardA, cardB);
    usedKeys.add(`weapon:${weaponDef.id}`);
  }

  // Build weighted candidate pool for remaining card slots
  const candidates: DraftOption[] = [];
  const weights: number[] = [];

  const ownedWeaponIds = new Set(player.weapons.map((w) => w.weaponId));
  const ownedPassiveIds = new Set(player.passives.map((p) => p.passiveId));
  const ownedTags = new Set<BuildTag>();
  for (const wSlot of player.weapons) {
    const wDef = getAutoWeaponDef(wSlot.weaponId);
    for (const t of wDef.tags) ownedTags.add(t);
  }

  // Upgrade existing weapons (Lv 1..3 -> next)
  for (const wSlot of player.weapons) {
    if (wSlot.evolutionId !== null || wSlot.level >= 4) continue;
    const key = `weapon:${wSlot.weaponId}`;
    if (usedKeys.has(key) || player.banishedIds.includes(wSlot.weaponId)) continue;

    const wDef = getAutoWeaponDef(wSlot.weaponId);
    const nextLv = Math.min(4, wSlot.level + 1) as 1 | 2 | 3 | 4;
    const lvDef = wDef.levels[nextLv - 1]!;
    candidates.push({
      id: `upg_w_${wDef.id}_${nextLv}`,
      kind: 'upgrade_weapon',
      targetId: wDef.id,
      title: wDef.name,
      subtitle: nextLv === 4 ? 'LV 4 • EVO NEXT!' : `LV ${wSlot.level} → LV ${nextLv}`,
      badge: 'UPGRADE',
      description: lvDef.desc,
      accentColor: wDef.accentColor,
      tags: wDef.tags,
      currentLevel: wSlot.level,
      nextLevel: nextLv,
    });
    // Strongly favor completing a weapon to Lv 4 so evolutions pop by ~2:15
    weights.push(wSlot.level === 3 ? 4.8 : 3.6);
  }

  // Draft new Auto-Weapons if slots remain
  if (player.weapons.length < classDef.autoWeaponSlots) {
    for (const wDef of AUTO_WEAPONS) {
      if (ownedWeaponIds.has(wDef.id) || player.banishedIds.includes(wDef.id)) continue;
      const key = `weapon:${wDef.id}`;
      if (usedKeys.has(key)) continue;

      const sharesTag = wDef.tags.some((t) => ownedTags.has(t));
      candidates.push({
        id: `new_w_${wDef.id}`,
        kind: 'new_weapon',
        targetId: wDef.id,
        title: wDef.name,
        subtitle: sharesTag ? 'NEW WEAPON • TAG MATCH' : 'NEW AUTO-WEAPON',
        badge: 'NEW',
        description: wDef.description,
        accentColor: wDef.accentColor,
        tags: wDef.tags,
        currentLevel: 0,
        nextLevel: 1,
      });
      weights.push(sharesTag ? 3.5 : 2.3);
    }
  }

  // Upgrade owned passives
  for (const pSlot of player.passives) {
    const pDef = getPassiveDef(pSlot.passiveId);
    if (pSlot.level >= pDef.maxLevel || player.banishedIds.includes(pDef.id)) continue;
    candidates.push({
      id: `upg_p_${pDef.id}_${pSlot.level + 1}`,
      kind: 'upgrade_passive',
      targetId: pDef.id,
      title: pDef.name,
      subtitle: `RANK ${pSlot.level} → ${pSlot.level + 1}`,
      badge: 'PASSIVE',
      description: pDef.description,
      accentColor: pDef.accentColor,
      tags: pDef.tags ?? [],
      currentLevel: pSlot.level,
      nextLevel: pSlot.level + 1,
    });
    weights.push(2.3);
  }

  // Draft new passives if slots remain
  if (player.passives.length < classDef.passiveSlots) {
    for (const pDef of PASSIVES) {
      if (ownedPassiveIds.has(pDef.id) || player.banishedIds.includes(pDef.id)) continue;
      candidates.push({
        id: `new_p_${pDef.id}`,
        kind: 'new_passive',
        targetId: pDef.id,
        title: pDef.name,
        subtitle: 'NEW PASSIVE',
        badge: 'PASSIVE',
        description: pDef.description,
        accentColor: pDef.accentColor,
        tags: pDef.tags ?? [],
        currentLevel: 0,
        nextLevel: 1,
      });
      weights.push(1.7);
    }
  }

  // Weighted sample without replacement until 3 options are selected
  while (selected.length < 3 && candidates.length > 0) {
    const picked = rng.weightedPick(candidates, weights);
    const idx = candidates.indexOf(picked);
    if (idx >= 0) {
      candidates.splice(idx, 1);
      weights.splice(idx, 1);
    }
    selected.push(picked);
  }

  // Guaranteed fallback cards if every weapon & passive is maxed or banished
  const fallbacks: DraftOption[] = [
    {
      id: 'bonus_medkit_shards',
      kind: 'heal_shards',
      targetId: 'heal_shards',
      title: 'Vault Med-Cache',
      subtitle: 'EMERGENCY SUPPLY',
      badge: 'BONUS',
      description: 'Restore +35 HP and pocket +25 Unbanked Alloy Shards.',
      accentColor: '#00F5A0',
      tags: [],
    },
    {
      id: 'bonus_overclock_shards',
      kind: 'heal_shards',
      targetId: 'reset_cds_shards',
      title: 'Overclock Capacitor',
      subtitle: 'INSTANT CHARGE',
      badge: 'BONUS',
      description: 'Reset all Active Spell & Dash cooldowns and pocket +25 Shards.',
      accentColor: '#00F0FF',
      tags: ['spark'],
    },
    {
      id: 'bonus_gold_stash',
      kind: 'heal_shards',
      targetId: 'big_shards',
      title: 'Smuggler Stash',
      subtitle: 'PURE VAULT LOOT',
      badge: 'BONUS',
      description: 'Pocket +45 Unbanked Alloy Shards and restore +15 HP.',
      accentColor: '#FFE600',
      tags: [],
    },
  ];

  for (const fb of fallbacks) {
    if (selected.length >= 3) break;
    selected.push(fb);
  }

  return selected;
}

/**
 * Applies the chosen level-up DraftOption to the player, emits evolution events if applicable,
 * and recalculates derived player stats.
 */
export function applyDraftOption(
  player: PlayerState,
  option: DraftOption,
  save: Readonly<SaveState>,
  events: EventBus,
): boolean {
  const classDef = getClassDef(player.classId);

  switch (option.kind) {
    case 'new_weapon': {
      if (player.weapons.length >= classDef.autoWeaponSlots) return false;
      if (player.weapons.some((w) => w.weaponId === option.targetId)) return false;
      const wDef = getAutoWeaponDef(option.targetId);
      player.weapons.push({
        weaponId: wDef.id,
        level: 1,
        evolutionId: null,
        cooldownTimer: 0,
        maxCooldown: wDef.baseCooldownSec,
        orbitAngle: 0,
        totalDamage: 0,
      });
      break;
    }

    case 'upgrade_weapon': {
      const slot = player.weapons.find((w) => w.weaponId === option.targetId);
      if (!slot || slot.level >= 4) return false;
      slot.level += 1;
      break;
    }

    case 'evolution': {
      const slot = player.weapons.find((w) => w.weaponId === option.targetId);
      if (!slot || !option.evolutionId || slot.evolutionId !== null) return false;
      const wDef = getAutoWeaponDef(slot.weaponId);
      const evoDef = wDef.evolutions.find((e) => e.id === option.evolutionId);
      if (!evoDef) return false;

      slot.level = 5;
      slot.evolutionId = evoDef.id;
      slot.cooldownTimer = 0;

      events.emit({
        type: 'evolution',
        weaponId: wDef.id,
        evolutionId: evoDef.id,
        evolutionName: evoDef.name,
        x: player.x,
        y: player.y,
      });
      events.emit({
        type: 'callout',
        x: player.x,
        y: player.y - 38,
        text: `${evoDef.name.toUpperCase()}!`,
        color: evoDef.accentColor,
        scale: 1.4,
      });
      break;
    }

    case 'new_passive': {
      if (player.passives.length >= classDef.passiveSlots) return false;
      if (player.passives.some((p) => p.passiveId === option.targetId)) return false;
      player.passives.push({ passiveId: option.targetId, level: 1 });
      break;
    }

    case 'upgrade_passive': {
      const slot = player.passives.find((p) => p.passiveId === option.targetId);
      const pDef = getPassiveDef(option.targetId);
      if (!slot || slot.level >= pDef.maxLevel) return false;
      slot.level += 1;
      break;
    }

    case 'heal_shards': {
      if (option.targetId === 'reset_cds_shards') {
        player.spells.weapon.cooldownRemaining = 0;
        player.spells.offhand.cooldownRemaining = 0;
        player.spells.mount.cooldownRemaining = 0;
        player.dashCharges = player.maxDashCharges;
        player.dashRechargeTimer = 0;
        player.unbankedShards += 25;
      } else if (option.targetId === 'big_shards') {
        player.unbankedShards += 45;
        player.hp = Math.min(player.maxHp, player.hp + 15);
      } else {
        player.hp = Math.min(player.maxHp, player.hp + 35);
        player.unbankedShards += 25;
      }
      break;
    }

    default:
      return false;
  }

  recalculatePlayerStats(player, save);
  return true;
}
