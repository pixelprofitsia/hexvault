import type { TraitCategory, TraitDef } from '@data/schemas';

/**
 * Halls of Torment-style In-Run Trait Tree (11 authentic nodes across 3 trees):
 * - Weapon Proficiency (2 core + 2 mutually exclusive Tier V Capstones at 4 ranks)
 * - Proficient Stance  (2 core + 2 mutually exclusive Tier V Capstones at 4 ranks)
 * - Dedication         (3 core survivability/tempo traits)
 */
export const TRAITS: readonly TraitDef[] = [
  // =========================================================================
  // WEAPON PROFICIENCY
  // =========================================================================
  {
    id: 'wp_pierce',
    name: 'Piercing Shafts',
    category: 'weapon_proficiency',
    tier: 'core',
    maxRank: 4,
    accentColor: '#FFE600',
    desc: '+20% Main Damage • +1 Pierce',
    statsPerRank: {
      mainDamagePct: 0.2,
      pierceBonus: 1,
    },
  },
  {
    id: 'wp_pinpoint',
    name: 'Pinpoint Aim',
    category: 'weapon_proficiency',
    tier: 'core',
    maxRank: 4,
    accentColor: '#FFE600',
    desc: '+10% Crit • +20% Crit Damage',
    statsPerRank: {
      critChancePct: 0.1,
      critDmgPct: 0.2,
    },
  },
  {
    id: 'wp_v_spread',
    name: 'Spread Volley V',
    category: 'weapon_proficiency',
    tier: 'capstone',
    maxRank: 1,
    requiresCategoryRanks: 4,
    exclusiveGroup: 'wp_capstone',
    accentColor: '#FFE600',
    desc: '+2 Base Arrows/Strikes • Wide Cone • -15% Spd',
    statsPerRank: {
      baseArrowsBonus: 2,
      spreadAngleBonusDeg: 28,
      hastePct: -0.15,
    },
  },
  {
    id: 'wp_v_taking_aim',
    name: 'Taking Aim V',
    category: 'weapon_proficiency',
    tier: 'capstone',
    maxRank: 1,
    requiresCategoryRanks: 4,
    exclusiveGroup: 'wp_capstone',
    accentColor: '#FFE600',
    desc: '+2 Base Pierce • +30% Crit • -15% Spd',
    statsPerRank: {
      pierceBonus: 2,
      critChancePct: 0.3,
      hastePct: -0.15,
    },
  },

  // =========================================================================
  // PROFICIENT STANCE
  // =========================================================================
  {
    id: 'st_barrage',
    name: 'Barrage Stance',
    category: 'proficient_stance',
    tier: 'core',
    maxRank: 4,
    accentColor: '#00F0FF',
    desc: '+20% Multistrike Volley Chance',
    statsPerRank: {
      multistrikeChancePct: 0.2,
    },
  },
  {
    id: 'st_quickdraw',
    name: 'Quickdraw',
    category: 'proficient_stance',
    tier: 'core',
    maxRank: 4,
    accentColor: '#00F0FF',
    desc: '+14% Attack Speed • +6% Move Speed',
    statsPerRank: {
      hastePct: 0.14,
      moveSpeedPct: 0.06,
    },
  },
  {
    id: 'st_v_deadeye',
    name: 'Deadeye Stance V',
    category: 'proficient_stance',
    tier: 'capstone',
    maxRank: 1,
    requiresCategoryRanks: 4,
    exclusiveGroup: 'st_capstone',
    accentColor: '#00F0FF',
    desc: '+35% Crit Chance • +45% Crit Damage',
    statsPerRank: {
      critChancePct: 0.35,
      critDmgPct: 0.45,
    },
  },
  {
    id: 'st_v_heavy_draw',
    name: 'Heavy Draw V',
    category: 'proficient_stance',
    tier: 'capstone',
    maxRank: 1,
    requiresCategoryRanks: 4,
    exclusiveGroup: 'st_capstone',
    accentColor: '#00F0FF',
    desc: '+75% Main Damage • +2 Pierce • -15% Crit',
    statsPerRank: {
      mainDamagePct: 0.75,
      pierceBonus: 2,
      critChancePct: -0.15,
    },
  },

  // =========================================================================
  // DEDICATION
  // =========================================================================
  {
    id: 'ded_agility',
    name: 'Swift Stride',
    category: 'dedication',
    tier: 'core',
    maxRank: 4,
    accentColor: '#00F5A0',
    desc: '+10% Move Speed • +12% Pickup Range',
    statsPerRank: {
      moveSpeedPct: 0.1,
      pickupRadiusPct: 0.12,
    },
  },
  {
    id: 'ded_survival',
    name: 'Iron Vigor',
    category: 'dedication',
    tier: 'core',
    maxRank: 4,
    accentColor: '#00F5A0',
    desc: '+25 Max HP • +1.2 HP/s Regen',
    statsPerRank: {
      maxHpFlat: 25,
      regenPerSec: 1.2,
    },
  },
  {
    id: 'ded_quickhands',
    name: 'Quick Hands',
    category: 'dedication',
    tier: 'core',
    maxRank: 4,
    accentColor: '#00F5A0',
    desc: '+12% Attack Speed • -10% Skill CDs',
    statsPerRank: {
      hastePct: 0.12,
      activeCdrPct: 0.1,
    },
  },
];

const TRAIT_MAP = new Map<string, TraitDef>(TRAITS.map((t) => [t.id, t]));

export function getTraitDef(id: string): TraitDef {
  return TRAIT_MAP.get(id) ?? TRAITS[0]!;
}

export function findTraitDef(id: string): TraitDef | undefined {
  return TRAIT_MAP.get(id);
}

/**
 * Aggregates total invested ranks per TraitCategory across a player's `traits` map.
 */
export function getTraitCategoryRanks(
  traits: Readonly<Record<string, number>>,
): Record<TraitCategory, number> {
  const totals: Record<TraitCategory, number> = {
    weapon_proficiency: 0,
    proficient_stance: 0,
    dedication: 0,
  };
  for (const [traitId, rank] of Object.entries(traits)) {
    if (!rank || rank <= 0) continue;
    const def = TRAIT_MAP.get(traitId);
    if (!def) continue;
    totals[def.category] += rank;
  }
  return totals;
}
