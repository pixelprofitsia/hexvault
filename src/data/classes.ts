import type { ClassDef } from '@data/schemas';

/**
 * Playable HEXVAULT M1 Classes.
 * Each class rewrites either combat rhythm, draft geometry, or extraction stakes.
 * Vanguard & Arc-Smith are unlocked immediately in M1; Hex-Broker unlocks on Boss kill.
 */
export const CLASSES: readonly ClassDef[] = [
  {
    id: 'vanguard',
    name: 'White Paladin',
    title: 'Ivory Plate Knight',
    tagline: 'Graze undead strikes in ivory plate to snap Holy Spells off cooldown and crit hard.',
    accentColor: '#00F0FF',
    capeColor: '#F4F6FF',
    baseHp: 150,
    baseMoveSpeed: 225,
    dashCharges: 2,
    dashCooldownSec: 1.8,
    autoWeaponSlots: 4,
    passiveSlots: 4,
    rerolls: 2,
    banishes: 1,
    startingLoadout: {
      weapon: 'arc_cleaver',
      offhand: 'aegis_grimoire',
      cape: 'slipstream_mantle',
      mount: 'volt_strider',
    },
    passiveRule: {
      id: 'graze_overclock',
      name: 'Graze Overclock',
      desc: 'Dashing through enemies or attacks refunds 35% of all Active Spell cooldowns and grants +30% Crit Chance for 2.5s.',
      params: {
        activeCdRefundPct: 0.35,
        critBonusPct: 0.3,
        buffDurationSec: 2.5,
      },
    },
  },
  {
    id: 'arc_smith',
    name: 'Arc-Smith',
    title: 'Overclock Architect',
    tagline: 'Pack 5 Auto-Weapons and dump Active Spells to trigger hyper-fire overdrive.',
    accentColor: '#FFE600',
    capeColor: '#3A86FF',
    baseHp: 135,
    baseMoveSpeed: 220,
    dashCharges: 2,
    dashCooldownSec: 1.8,
    autoWeaponSlots: 5,
    passiveSlots: 4,
    rerolls: 4,
    banishes: 2,
    startingLoadout: {
      weapon: 'arc_cleaver',
      offhand: 'aegis_grimoire',
      cape: 'slipstream_mantle',
      mount: 'volt_strider',
    },
    passiveRule: {
      id: 'overload_chassis',
      name: 'Overload Chassis',
      desc: '+1 Auto-Weapon slot (5), +2 Rerolls, +1 Banish. While all Active Spells are on cooldown, Auto-Weapons gain +35% Fire Rate.',
      params: {
        allOnCdHasteBonus: 0.35,
      },
    },
  },
  {
    id: 'hex_broker',
    name: 'Hex-Broker',
    title: 'High-Roller Raider',
    tagline: 'Convert Unbanked Vault Shards into escalating firepower — double down or bust.',
    accentColor: '#A855F7',
    capeColor: '#FFB703',
    unlockDeedId: 'deed_boss_slayer',
    unlockHint: 'Defeat FRANKENSTEIN to unlock.',
    baseHp: 130,
    baseMoveSpeed: 235,
    dashCharges: 2,
    dashCooldownSec: 1.75,
    autoWeaponSlots: 4,
    passiveSlots: 4,
    rerolls: 2,
    banishes: 1,
    startingLoadout: {
      weapon: 'arc_cleaver',
      offhand: 'aegis_grimoire',
      cape: 'slipstream_mantle',
      mount: 'volt_strider',
    },
    passiveRule: {
      id: 'greed_dividend',
      name: 'Greed Dividend',
      desc: '+15% Elite spawns. Gain +4% Damage & +2% Area per 100 Unbanked Shards (cap +60% / +30%). Skipping Early Extract adds +50% Active AoE.',
      params: {
        eliteSpawnBonusPct: 0.15,
        dmgPer100Shards: 0.04,
        areaPer100Shards: 0.02,
        maxDmgBonus: 0.6,
        maxAreaBonus: 0.3,
        skipExtractAreaBonus: 0.5,
      },
    },
  },
];

const CLASS_MAP = new Map<string, ClassDef>(CLASSES.map((c) => [c.id, c]));

export function getClassDef(id: string): ClassDef {
  return CLASS_MAP.get(id) ?? CLASSES[0]!;
}
