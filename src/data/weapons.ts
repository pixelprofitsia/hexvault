import type { AutoWeaponDef, DeedDef, PassiveDef, TagPerkDef } from '@data/schemas';

/**
 * HEXVAULT Auto-Weapons (5 weapons × 2 Lv 5 Branching Evolutions = 10 evolved forms).
 * Ultra-concise 4-8 word copy for instant (<1s) scan on Level-Up & Evolution cards.
 */
export const AUTO_WEAPONS: readonly AutoWeaponDef[] = [
  {
    id: 'arc_cleaver',
    name: 'Ivory Greatsword',
    description: 'Wide sword slash in front',
    tags: ['kinetic', 'spark'],
    archetype: 'cleave',
    accentColor: '#FFE600',
    baseDamage: 28,
    baseCooldownSec: 0.78,
    baseRange: 135,
    baseArea: 1.0,
    baseCount: 1,
    baseSpeed: 0,
    basePierce: 99,
    levels: [
      { level: 1, dmgMult: 1.0, cdMult: 1.0, desc: 'Wide sword slash in front' },
      { level: 2, dmgMult: 1.25, cdMult: 0.92, areaDelta: 0.12, desc: '+25% Damage • Wider Slash' },
      { level: 3, dmgMult: 1.5, cdMult: 0.85, countDelta: 1, desc: 'Double Slash • Faster Swing' },
      { level: 4, dmgMult: 1.8, cdMult: 0.78, areaDelta: 0.18, desc: '+30% Damage • Ready to Evolve!' },
    ],
    evolutions: [
      {
        id: 'guillotine_orbit',
        name: 'Guillotine Orbit',
        branch: 'A',
        summary: '360° spinning sword storm around you',
        mutationType: 'orbit_360_finisher',
        accentColor: '#FFE600',
        statMultipliers: { dmgMult: 2.35, cdMult: 0.7, areaMult: 1.45, critChanceBonus: 0.12 },
        params: { arcDeg: 360, knockbackMult: 1.5 },
      },
      {
        id: 'phantom_echoes',
        name: 'Phantom Echoes',
        branch: 'B',
        summary: 'Fires twin piercing golden slash waves',
        mutationType: 'piercing_ink_wave',
        accentColor: '#00F0FF',
        statMultipliers: { dmgMult: 2.1, cdMult: 0.68, areaMult: 1.2, countDelta: 2, speedMult: 1.0 },
        params: { waveSpeed: 640, waveRange: 380, wavePierce: 6 },
      },
    ],
  },
  {
    id: 'ricochet_repeater',
    name: 'Ricochet Repeater',
    description: 'Bolts bounce off walls & trees',
    tags: ['kinetic'],
    archetype: 'ricochet',
    accentColor: '#00F0FF',
    baseDamage: 22,
    baseCooldownSec: 0.52,
    baseRange: 560,
    baseArea: 1.0,
    baseCount: 1,
    baseSpeed: 780,
    basePierce: 1,
    baseBounces: 2,
    levels: [
      { level: 1, dmgMult: 1.0, cdMult: 1.0, desc: 'Bolts bounce off walls & trees' },
      { level: 2, dmgMult: 1.22, cdMult: 0.9, countDelta: 1, desc: '+1 Bolt • Faster Fire Rate' },
      { level: 3, dmgMult: 1.45, cdMult: 0.84, bounceDelta: 2, pierceDelta: 1, desc: '+2 Wall Bounces • +1 Pierce' },
      { level: 4, dmgMult: 1.75, cdMult: 0.76, countDelta: 1, desc: '+1 Bolt • Ready to Evolve!' },
    ],
    evolutions: [
      {
        id: 'pinball_barrage',
        name: 'Pinball Barrage',
        branch: 'A',
        summary: 'Bolts split into 2 on every bounce',
        mutationType: 'wall_split_ricochet',
        accentColor: '#00F0FF',
        statMultipliers: { dmgMult: 2.0, cdMult: 0.65, countDelta: 2, bounceDelta: 4, speedMult: 1.15 },
        params: { splitCount: 2, splitDmgRatio: 0.65 },
      },
      {
        id: 'railgun_puncture',
        name: 'Railgun Puncture',
        branch: 'B',
        summary: 'Fast bolts pierce 8 foes • +25% Crit',
        mutationType: 'hyper_pierce_beam',
        accentColor: '#FFE600',
        statMultipliers: { dmgMult: 2.65, cdMult: 0.72, pierceDelta: 7, speedMult: 1.4, critChanceBonus: 0.25 },
        params: { knockbackMult: 1.35 },
      },
    ],
  },
  {
    id: 'saw_orbitals',
    name: 'Spinning Blades',
    description: 'Spinning blades circle around you',
    tags: ['kinetic', 'void'],
    archetype: 'orbital',
    accentColor: '#3A86FF',
    baseDamage: 18,
    baseCooldownSec: 0.16,
    baseRange: 98,
    baseArea: 1.0,
    baseCount: 2,
    baseSpeed: 3.6,
    basePierce: 99,
    levels: [
      { level: 1, dmgMult: 1.0, cdMult: 1.0, desc: '2 spinning blades circle around you' },
      { level: 2, dmgMult: 1.25, cdMult: 0.92, countDelta: 1, desc: '+1 Blade • +25% Damage' },
      { level: 3, dmgMult: 1.5, cdMult: 0.85, areaDelta: 0.18, desc: 'Bigger Blades • Faster Spin' },
      { level: 4, dmgMult: 1.8, cdMult: 0.78, countDelta: 1, desc: '+1 Blade • Ready to Evolve!' },
    ],
    evolutions: [
      {
        id: 'chainsaw_halo',
        name: 'Chainsaw Halo',
        branch: 'A',
        summary: 'Permanent 6-blade fast chainsaw ring',
        mutationType: 'high_rpm_shredder',
        accentColor: '#3A86FF',
        statMultipliers: { dmgMult: 2.35, cdMult: 0.65, areaMult: 1.32, countDelta: 2, speedMult: 1.65 },
        params: { knockbackMult: 1.4 },
      },
      {
        id: 'ricochet_yoyo',
        name: 'Ricochet Yo-Yo',
        branch: 'B',
        summary: 'Blades launch and bounce off walls',
        mutationType: 'crit_launch_yoyo',
        accentColor: '#A855F7',
        statMultipliers: { dmgMult: 2.45, cdMult: 0.72, areaMult: 1.2, bounceDelta: 3, critChanceBonus: 0.15 },
        params: { slingIntervalSec: 1.15, slingSpeed: 640 },
      },
    ],
  },
  {
    id: 'arc_chain_coil',
    name: 'Chain Lightning',
    description: 'Lightning chains between 3 nearby foes',
    tags: ['spark'],
    archetype: 'chain_arc',
    accentColor: '#00F0FF',
    baseDamage: 24,
    baseCooldownSec: 1.05,
    baseRange: 340,
    baseArea: 1.0,
    baseCount: 3,
    baseSpeed: 0,
    basePierce: 0,
    levels: [
      { level: 1, dmgMult: 1.0, cdMult: 1.0, desc: 'Lightning chains between 3 foes' },
      { level: 2, dmgMult: 1.25, cdMult: 0.9, countDelta: 1, desc: '+1 Lightning Jump • Faster Zap' },
      { level: 3, dmgMult: 1.5, cdMult: 0.82, countDelta: 2, desc: '+2 Lightning Jumps • +25% Damage' },
      { level: 4, dmgMult: 1.85, cdMult: 0.75, areaDelta: 0.2, desc: '6-Foe Storm • Ready to Evolve!' },
    ],
    evolutions: [
      {
        id: 'tesla_cascade',
        name: 'Tesla Cascade',
        branch: 'A',
        summary: 'Massive 10-target storm + shock blast',
        mutationType: 'super_chain_nova',
        accentColor: '#00F0FF',
        statMultipliers: { dmgMult: 2.25, cdMult: 0.68, countDelta: 4, areaMult: 1.35 },
        params: { novaRadius: 135, novaDmgMult: 1.3 },
      },
      {
        id: 'overcharge_spire',
        name: 'Thunder Spire',
        branch: 'B',
        summary: 'Lightning strikes explode & Mark foes',
        mutationType: 'marked_thunder_strike',
        accentColor: '#FFE600',
        statMultipliers: { dmgMult: 2.8, cdMult: 0.74, areaMult: 1.4, critChanceBonus: 0.22 },
        params: { blastRadius: 125, markDurationSec: 4.0 },
      },
    ],
  },
  {
    id: 'acid_ink_pool',
    name: 'Acid Pools',
    description: 'Toxic puddles burn and slow foes',
    tags: ['void'],
    archetype: 'ground_dot',
    accentColor: '#A855F7',
    baseDamage: 16,
    baseCooldownSec: 2.15,
    baseRange: 290,
    baseArea: 1.0,
    baseCount: 1,
    baseSpeed: 0,
    basePierce: 99,
    levels: [
      { level: 1, dmgMult: 1.0, cdMult: 1.0, desc: 'Toxic puddles burn and slow foes' },
      { level: 2, dmgMult: 1.25, cdMult: 0.9, areaDelta: 0.16, desc: 'Wider Puddles • +25% Burn' },
      { level: 3, dmgMult: 1.5, cdMult: 0.84, countDelta: 1, desc: 'Throws 2 Toxic Puddles' },
      { level: 4, dmgMult: 1.85, cdMult: 0.76, areaDelta: 0.18, desc: 'Huge Puddles • Ready to Evolve!' },
    ],
    evolutions: [
      {
        id: 'corrosive_bloom',
        name: 'Corrosive Bloom',
        branch: 'A',
        summary: 'Dying foes erupt into fresh pools',
        mutationType: 'chain_death_puddle',
        accentColor: '#00F5A0',
        statMultipliers: { dmgMult: 2.3, cdMult: 0.72, areaMult: 1.35, countDelta: 1 },
        params: { bloomRadius: 95, bloomDmgMult: 1.4, slowPct: 0.3 },
      },
      {
        id: 'singularity_mire',
        name: 'Gravity Mire',
        branch: 'B',
        summary: 'Giant pools slow & pull foes in',
        mutationType: 'pulling_ink_mire',
        accentColor: '#A855F7',
        statMultipliers: { dmgMult: 2.45, cdMult: 0.75, areaMult: 1.55 },
        params: { slowPct: 0.45, pullStrength: 185 },
      },
    ],
  },
];

const WEAPON_MAP = new Map<string, AutoWeaponDef>(AUTO_WEAPONS.map((w) => [w.id, w]));

export function getAutoWeaponDef(id: string): AutoWeaponDef {
  return WEAPON_MAP.get(id) ?? AUTO_WEAPONS[0]!;
}

/**
 * HEXVAULT M1 Passives (5 punchy, instantly scannable in-run upgrades).
 */
export const PASSIVES: readonly PassiveDef[] = [
  {
    id: 'haste',
    name: 'Attack Speed',
    description: '+12% Faster Auto-Attacks',
    maxLevel: 5,
    accentColor: '#FFE600',
    tags: ['spark'],
    statPerLevel: { hastePct: 0.12 },
  },
  {
    id: 'area',
    name: 'Attack Size',
    description: '+15% Larger Attacks & Skills',
    maxLevel: 5,
    accentColor: '#A855F7',
    tags: ['void'],
    statPerLevel: { areaPct: 0.15 },
  },
  {
    id: 'multishot',
    name: 'Extra Projectile',
    description: '+1 Extra Bolt, Blade, or Jump',
    maxLevel: 3,
    accentColor: '#00F0FF',
    tags: ['kinetic'],
    statPerLevel: { multishotCount: 1 },
  },
  {
    id: 'crit_edge',
    name: 'Critical Edge',
    description: '+8% Crit Chance • Bleed on Crit',
    maxLevel: 5,
    accentColor: '#FF4D3D',
    tags: ['kinetic'],
    statPerLevel: { critChancePct: 0.08, critDmgPct: 0.15, bleedDpsRatio: 0.2 },
  },
  {
    id: 'active_cdr',
    name: 'Quick Cooldowns',
    description: '-10% Skill Cooldowns • +12% Magnet',
    maxLevel: 5,
    accentColor: '#00F5A0',
    tags: ['spark'],
    statPerLevel: { activeCdrPct: 0.1, pickupRadiusPct: 0.12 },
  },
];

const PASSIVE_MAP = new Map<string, PassiveDef>(PASSIVES.map((p) => [p.id, p]));

export function getPassiveDef(id: string): PassiveDef {
  return PASSIVE_MAP.get(id) ?? PASSIVES[0]!;
}

/**
 * HEXVAULT M1 Tag Perks — aligned cleanly to 4 weapon slots (2-piece breakpoints).
 */
export const TAG_PERKS: readonly TagPerkDef[] = [
  {
    id: 'tag_kinetic_2',
    tag: 'kinetic',
    threshold: 2,
    name: 'Kinetic Momentum (2)',
    description: '+20% Knockback & +15% Damage vs stunned foes.',
    accentColor: '#FFE600',
    params: { knockbackBonusPct: 0.2, stunnedDmgBonusPct: 0.15 },
  },
  {
    id: 'tag_spark_2',
    tag: 'spark',
    threshold: 2,
    name: 'Arc Resonance (2)',
    description: '+2 Chain jumps & crits reduce Skill CDs.',
    accentColor: '#00F0FF',
    params: { extraChainJumps: 2, critActiveCdRefundSec: 0.08 },
  },
  {
    id: 'tag_void_2',
    tag: 'void',
    threshold: 2,
    name: 'Ink Undertow (2)',
    description: '+18% Attack Size & +15% Damage vs slowed/Marked.',
    accentColor: '#A855F7',
    params: { areaBonusPct: 0.18, debuffedDmgBonusPct: 0.15 },
  },
];

/**
 * HEXVAULT M1 Starter Deeds (Horizontal Action-Driven Unlocks).
 */
export const DEEDS: readonly DeedDef[] = [
  {
    id: 'deed_first_extract',
    name: 'Clean Getaway',
    description: 'Successfully extract from Ashwood Citadel.',
    rewardType: 'shards',
    rewardAmount: 60,
  },
  {
    id: 'deed_evolution',
    name: 'Break the Panel',
    description: 'Unlock a Lv 5 Branching Weapon Evolution during a raid.',
    rewardType: 'shards',
    rewardAmount: 45,
  },
  {
    id: 'deed_slayer_250',
    name: 'Ink Spill',
    description: 'Defeat 250 undead in a single raid.',
    rewardType: 'blueprint',
    rewardId: 'bp_ricochet_repeater',
  },
  {
    id: 'deed_high_roller',
    name: 'Vault Greed',
    description: 'Bank 150 or more Alloy Shards in a single extraction.',
    rewardType: 'blueprint',
    rewardId: 'bp_afterimage_cloak',
  },
  {
    id: 'deed_boss_slayer',
    name: 'Titan Slayer',
    description: 'Defeat FRANKENSTEIN to unlock the Hex-Broker class.',
    rewardType: 'class',
    rewardId: 'hex_broker',
  },
];
