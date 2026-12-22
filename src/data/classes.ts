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
    tagline: 'Dash through danger for fast resets',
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
      desc: 'Dash through attacks: -35% Skill CDs & +30% Crit',
      params: {
        activeCdRefundPct: 0.35,
        critBonusPct: 0.3,
        buffDurationSec: 2.5,
      },
    },
  },
  {
    id: 'huntress_archer',
    name: 'Silver Archer',
    title: 'Bow of the White Order',
    tagline: '30% Crit • Rapid piercing arrow volleys',
    accentColor: '#00F5A0',
    capeColor: '#F4F6FF',
    baseHp: 115,
    baseMoveSpeed: 245,
    baseCritChance: 0.3,
    dashCharges: 2,
    dashCooldownSec: 1.65,
    autoWeaponSlots: 4,
    passiveSlots: 4,
    rerolls: 3,
    banishes: 2,
    startingLoadout: {
      weapon: 'silver_warbow',
      offhand: 'aegis_grimoire',
      cape: 'slipstream_mantle',
      mount: 'volt_strider',
    },
    passiveRule: {
      id: 'keen_hunter',
      name: 'Keen Hunter',
      desc: '30% Base Crit • +18% Multistrike • +1 Arrow Pierce',
      params: {
        baseMultistrikePct: 0.18,
        basePierceBonus: 1,
      },
    },
  },
  {
    id: 'arc_smith',
    name: 'Arc-Smith',
    title: 'Overclock Architect',
    tagline: '5 auto-weapons + cooldown overdrive',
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
      desc: '+1 Weapon Slot • +35% Fire Rate while skills cooling',
      params: {
        allOnCdHasteBonus: 0.35,
      },
    },
  },
  {
    id: 'hex_broker',
    name: 'Hex-Broker',
    title: 'High-Roller Raider',
    tagline: 'Hoard shards for massive firepower',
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
      desc: 'Unbanked Shards boost Damage & Skill Size',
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
