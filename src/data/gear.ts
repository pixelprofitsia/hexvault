import type { GearItemDef, GearSlot } from '@data/schemas';

/**
 * HEXVAULT M1 Hub Gear Catalog — 8 Items (2 per Slot: 1 Starter + 1 Craftable Blueprint).
 * Upgrade tiers are strictly capped at Lv 1..5 (+25–30% max floor across a full set) so
 * in-run Vampire Survivors leveling & evolutions remain the primary exponential power curve.
 */
export const GEAR_ITEMS: readonly GearItemDef[] = [
  // =========================================================================
  // WEAPONS (Occupy In-Run Auto-Slot 1 + Active Spell #1)
  // =========================================================================
  {
    id: 'arc_cleaver',
    name: 'Ivory Greatsword',
    slot: 'weapon',
    tagline: 'Wide Cleave Blade',
    description: 'Wide sword slashes + heavy crit arc',
    starter: true,
    tags: ['kinetic', 'spark'],
    accentColor: '#FFE600',
    autoWeaponId: 'arc_cleaver',
    activeSpell: {
      id: 'flash_cleave',
      name: 'Flash-Cleave',
      description: 'Wide shield-piercing crit slash wave',
      slotSource: 'weapon',
      cooldownSec: 5.5,
      damageCoeff: 2.6,
      behaviorType: 'cleave_wave',
      accentColor: '#FFE600',
      params: {
        range: 245,
        arcDeg: 115,
        knockback: 520,
        executeThreshold: 0.3,
        critMult: 2.0,
        armorPierce: 1,
      },
    },
    baseStats: {
      damagePct: 0.04,
      critChancePct: 0.03,
    },
    upgradeTiers: [
      { level: 1, shardCost: 0, statDelta: {} },
      { level: 2, shardCost: 35, statDelta: { damagePct: 0.04 }, cdReductionPct: 0.04 },
      {
        level: 3,
        shardCost: 75,
        statDelta: { critChancePct: 0.03 },
        cdReductionPct: 0.04,
        perkId: 'cleaver_wide_arc',
        perkText: 'Wider arc • +15% reach',
      },
      { level: 4, shardCost: 130, statDelta: { damagePct: 0.05 }, cdReductionPct: 0.05 },
      {
        level: 5,
        shardCost: 200,
        bossCoreCost: 1,
        statDelta: { damagePct: 0.05, critChancePct: 0.04 },
        cdReductionPct: 0.05,
        perkId: 'cleaver_double_echo',
        perkText: 'Sends a trailing spark wave',
      },
    ],
  },
  {
    id: 'ricochet_repeater',
    name: 'Ricochet Repeater',
    slot: 'weapon',
    tagline: 'Wall-Bounce Repeater',
    description: 'Piercing bolts bounce off walls & trees',
    starter: false,
    tags: ['kinetic'],
    accentColor: '#00F0FF',
    autoWeaponId: 'ricochet_repeater',
    activeSpell: {
      id: 'fan_the_hammer',
      name: 'Fan the Hammer',
      description: '8-bolt bouncing fan spread',
      slotSource: 'weapon',
      cooldownSec: 6.0,
      durationSec: 0.4,
      damageCoeff: 1.05,
      behaviorType: 'fan_burst',
      accentColor: '#00F0FF',
      params: {
        shots: 8,
        spreadDeg: 48,
        extraBounces: 3,
        speed: 880,
        pierce: 2,
        knockback: 260,
      },
    },
    baseStats: {
      critChancePct: 0.05,
      moveSpeedPct: 0.03,
    },
    upgradeTiers: [
      { level: 1, shardCost: 0, statDelta: {} },
      { level: 2, shardCost: 40, statDelta: { damagePct: 0.04 }, cdReductionPct: 0.04 },
      {
        level: 3,
        shardCost: 85,
        statDelta: { critChancePct: 0.04 },
        cdReductionPct: 0.04,
        perkId: 'repeater_trick_bounce',
        perkText: '+12% bolt damage per bounce',
      },
      { level: 4, shardCost: 145, statDelta: { damagePct: 0.05 }, cdReductionPct: 0.05 },
      {
        level: 5,
        shardCost: 220,
        bossCoreCost: 1,
        statDelta: { damagePct: 0.05, critChancePct: 0.04 },
        cdReductionPct: 0.05,
        perkId: 'repeater_overpen',
        perkText: '+4 extra bouncing fan bolts',
      },
    ],
    craftCost: {
      shards: 60,
      blueprintId: 'bp_ricochet_repeater',
    },
  },

  // =========================================================================
  // OFFHANDS (Active Spell #2 + Tactical Passive Hook)
  // =========================================================================
  {
    id: 'aegis_grimoire',
    name: 'Ivory Tower Shield',
    slot: 'offhand',
    tagline: 'Projectile-Erase Shield',
    description: 'Rechargeable ward + bullet-erasing nova',
    starter: true,
    tags: ['spark', 'void'],
    accentColor: '#00F0FF',
    activeSpell: {
      id: 'aegis_nova',
      name: 'Shield Nova',
      description: 'Erases enemy orbs + marks foes',
      slotSource: 'offhand',
      cooldownSec: 10.0,
      damageCoeff: 1.85,
      behaviorType: 'projectile_erase_nova',
      accentColor: '#00F0FF',
      params: {
        radius: 185,
        pushForce: 480,
        markDurationSec: 4.0,
        markBonusPct: 0.25,
      },
    },
    baseStats: {
      areaPct: 0.06,
      shieldRegenSec: 18,
    },
    upgradeTiers: [
      { level: 1, shardCost: 0, statDelta: {} },
      { level: 2, shardCost: 35, statDelta: { areaPct: 0.04 }, cdReductionPct: 0.05 },
      {
        level: 3,
        shardCost: 75,
        statDelta: { shieldRegenSec: -2 },
        cdReductionPct: 0.05,
        perkId: 'aegis_erase_refund',
        perkText: '-0.5s CD per orb erased',
      },
      { level: 4, shardCost: 130, statDelta: { areaPct: 0.05, maxHpFlat: 10 }, cdReductionPct: 0.05 },
      {
        level: 5,
        shardCost: 200,
        bossCoreCost: 1,
        statDelta: { areaPct: 0.05, shieldRegenSec: -2 },
        cdReductionPct: 0.05,
        perkId: 'aegis_deep_mark',
        perkText: 'Marked foes explode on death',
      },
    ],
  },
  {
    id: 'vortex_lantern',
    name: 'Vortex Lantern',
    slot: 'offhand',
    tagline: 'Gravity Pull Lantern',
    description: 'Boosts area + throws gravity snare',
    starter: false,
    tags: ['void'],
    accentColor: '#A855F7',
    activeSpell: {
      id: 'ink_singularity',
      name: 'Ink Singularity',
      description: 'Pulls nearby undead together & slows',
      slotSource: 'offhand',
      cooldownSec: 10.0,
      durationSec: 2.6,
      damageCoeff: 0.9,
      behaviorType: 'gravity_well',
      accentColor: '#A855F7',
      params: {
        radius: 175,
        pullStrength: 340,
        throwDist: 175,
        slowPct: 0.35,
      },
    },
    baseStats: {
      areaPct: 0.1,
      pickupRadiusPct: 0.15,
    },
    upgradeTiers: [
      { level: 1, shardCost: 0, statDelta: {} },
      { level: 2, shardCost: 40, statDelta: { areaPct: 0.04, pickupRadiusPct: 0.06 }, cdReductionPct: 0.05 },
      {
        level: 3,
        shardCost: 85,
        statDelta: { areaPct: 0.05 },
        cdReductionPct: 0.05,
        perkId: 'vortex_implosion',
        perkText: 'Explodes for heavy damage on end',
      },
      { level: 4, shardCost: 145, statDelta: { pickupRadiusPct: 0.08 }, cdReductionPct: 0.05 },
      {
        level: 5,
        shardCost: 220,
        bossCoreCost: 1,
        statDelta: { areaPct: 0.06, damagePct: 0.04 },
        cdReductionPct: 0.05,
        perkId: 'vortex_gem_siphon',
        perkText: 'Pulls nearby XP gems together',
      },
    ],
    craftCost: {
      shards: 60,
      blueprintId: 'bp_vortex_lantern',
    },
  },

  // =========================================================================
  // CAPES (Hook Directly into i-Frame Dash — Zero Extra Button!)
  // =========================================================================
  {
    id: 'slipstream_mantle',
    name: 'Paladin War-Cloak',
    slot: 'cape',
    tagline: 'Lightning Dash Cloak',
    description: 'Faster Dash + shocking slipstream trail',
    starter: true,
    tags: ['spark'],
    accentColor: '#F4F6FF',
    dashHook: {
      type: 'static_trail',
      name: 'Lightning Slipstream',
      description: 'Dash leaves shocking slow trail',
      params: {
        durationSec: 1.8,
        width: 44,
        slowPct: 0.35,
        damageCoeff: 1.2,
        dpsCoeff: 0.75,
      },
    },
    baseStats: {
      dashCdPct: 0.06,
      moveSpeedPct: 0.04,
    },
    upgradeTiers: [
      { level: 1, shardCost: 0, statDelta: {} },
      { level: 2, shardCost: 35, statDelta: { dashCdPct: 0.04 } },
      {
        level: 3,
        shardCost: 75,
        statDelta: { moveSpeedPct: 0.03 },
        perkId: 'slipstream_wide_wake',
        perkText: '+0.7s trail duration • +30% width',
      },
      { level: 4, shardCost: 130, statDelta: { dashCdPct: 0.04, maxHpFlat: 8 } },
      {
        level: 5,
        shardCost: 200,
        bossCoreCost: 1,
        statDelta: { dashCdPct: 0.05, moveSpeedPct: 0.04 },
        perkId: 'slipstream_arc_snap',
        perkText: 'Briefly stuns dashed-through foes',
      },
    ],
  },
  {
    id: 'afterimage_cloak',
    name: 'Afterimage Cloak',
    slot: 'cape',
    tagline: 'Decoy + Magnet Cloak',
    description: 'Drops exploding decoy + vacuums XP',
    starter: false,
    tags: ['void', 'kinetic'],
    accentColor: '#3A86FF',
    dashHook: {
      type: 'decoy_burst',
      name: 'Decoy & Vacuum',
      description: 'Dash drops exploding decoy + magnet',
      params: {
        decoyDurationSec: 1.2,
        tauntRadius: 240,
        detonateRadius: 145,
        detonateDamageCoeff: 1.9,
        xpVacuumWidth: 150,
        hasteBonusPct: 0.2,
        hasteDurationSec: 2.0,
      },
    },
    baseStats: {
      dashCdPct: 0.08,
      pickupRadiusPct: 0.12,
    },
    upgradeTiers: [
      { level: 1, shardCost: 0, statDelta: {} },
      { level: 2, shardCost: 40, statDelta: { dashCdPct: 0.04, pickupRadiusPct: 0.06 } },
      {
        level: 3,
        shardCost: 85,
        statDelta: { dashCdPct: 0.04 },
        perkId: 'afterimage_haste',
        perkText: '+20% Attack Speed after dash-through',
      },
      { level: 4, shardCost: 145, statDelta: { pickupRadiusPct: 0.08, moveSpeedPct: 0.03 } },
      {
        level: 5,
        shardCost: 220,
        bossCoreCost: 1,
        statDelta: { dashCdPct: 0.04, damagePct: 0.05 },
        perkId: 'afterimage_twin_pop',
        perkText: '+30% decoy blast • applies Marked',
      },
    ],
    craftCost: {
      shards: 60,
      blueprintId: 'bp_afterimage_cloak',
    },
  },

  // =========================================================================
  // MOUNTS (Passive Speed/Utility + Active Spell #3: Mount Surge!)
  // =========================================================================
  {
    id: 'volt_strider',
    name: 'Armored Warhorse',
    slot: 'mount',
    tagline: 'Trample Warhorse',
    description: 'Extra speed & loot + trample ride',
    starter: true,
    tags: ['kinetic', 'spark'],
    accentColor: '#FFE600',
    activeSpell: {
      id: 'trample_overdrive',
      name: 'Warhorse Charge',
      description: '3.5s trample ride + shock slam',
      slotSource: 'mount',
      cooldownSec: 18.0,
      durationSec: 3.5,
      damageCoeff: 1.65,
      behaviorType: 'trample_surge',
      killCdRefundSec: 0.12,
      accentColor: '#FFE600',
      params: {
        speedBonusPct: 0.6,
        drPct: 0.5,
        trampleRadius: 46,
        knockback: 680,
        slamRadius: 195,
        slamDamageCoeff: 2.4,
      },
    },
    baseStats: {
      moveSpeedPct: 0.06,
      satchelBonusPct: 0.1,
    },
    upgradeTiers: [
      { level: 1, shardCost: 0, statDelta: {} },
      { level: 2, shardCost: 35, statDelta: { moveSpeedPct: 0.02, satchelBonusPct: 0.05 }, cdReductionPct: 0.04 },
      {
        level: 3,
        shardCost: 75,
        statDelta: { maxHpFlat: 10 },
        cdReductionPct: 0.05,
        perkId: 'strider_spark_wake',
        perkText: 'Drops lightning hoof-tracks while riding',
      },
      { level: 4, shardCost: 130, statDelta: { moveSpeedPct: 0.03, satchelBonusPct: 0.05 }, cdReductionPct: 0.05 },
      {
        level: 5,
        shardCost: 200,
        bossCoreCost: 1,
        statDelta: { moveSpeedPct: 0.03, damagePct: 0.04 },
        cdReductionPct: 0.05,
        perkId: 'strider_mega_slam',
        perkText: '+35% slam radius • stuns Elites',
      },
    ],
  },
  {
    id: 'gale_manta',
    name: 'Gale Manta',
    slot: 'mount',
    tagline: 'Phase-Glide Steed',
    description: 'Slow resist + phasing needle glide',
    starter: false,
    tags: ['void', 'spark'],
    accentColor: '#00F5A0',
    activeSpell: {
      id: 'phase_glide',
      name: 'Rift Glide',
      description: '3.5s phase hover raining homing needles',
      slotSource: 'mount',
      cooldownSec: 18.0,
      durationSec: 3.5,
      damageCoeff: 1.15,
      behaviorType: 'phase_glide',
      killCdRefundSec: 0.12,
      accentColor: '#00F5A0',
      params: {
        speedBonusPct: 0.55,
        drPct: 0.55,
        needleIntervalSec: 0.22,
        needleCount: 3,
        needleRange: 270,
        needleSpeed: 740,
      },
    },
    baseStats: {
      moveSpeedPct: 0.06,
      hazardSlowResistPct: 0.3,
      maxHpFlat: 10,
    },
    upgradeTiers: [
      { level: 1, shardCost: 0, statDelta: {} },
      { level: 2, shardCost: 40, statDelta: { moveSpeedPct: 0.02, hazardSlowResistPct: 0.1 }, cdReductionPct: 0.04 },
      {
        level: 3,
        shardCost: 85,
        statDelta: { maxHpFlat: 10 },
        cdReductionPct: 0.05,
        perkId: 'manta_needle_fan',
        perkText: '+2 homing needles per volley',
      },
      { level: 4, shardCost: 145, statDelta: { moveSpeedPct: 0.03, areaPct: 0.04 }, cdReductionPct: 0.05 },
      {
        level: 5,
        shardCost: 220,
        bossCoreCost: 1,
        statDelta: { moveSpeedPct: 0.03, hazardSlowResistPct: 0.15 },
        cdReductionPct: 0.05,
        perkId: 'manta_vacuum_glide',
        perkText: '2x XP magnet radius while gliding',
      },
    ],
    craftCost: {
      shards: 75,
      blueprintId: 'bp_gale_manta',
    },
  },
];

const GEAR_MAP = new Map<string, GearItemDef>(GEAR_ITEMS.map((g) => [g.id, g]));

export function getGearDef(id: string): GearItemDef {
  return GEAR_MAP.get(id) ?? GEAR_ITEMS[0]!;
}

export function getGearBySlot(slot: GearSlot): GearItemDef[] {
  return GEAR_ITEMS.filter((g) => g.slot === slot);
}
