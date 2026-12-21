import type { AutoWeaponDef, DeedDef, PassiveDef, TagPerkDef } from '@data/schemas';

/**
 * HEXVAULT M1 Auto-Weapons (5 weapons × 2 Lv 5 Branching Evolutions = 10 evolved forms).
 * Every weapon levels Lv 1..4 via XP drafts and unlocks a Branch A vs Branch B comic Evolution at Lv 5.
 */
export const AUTO_WEAPONS: readonly AutoWeaponDef[] = [
  {
    id: 'arc_cleaver',
    name: 'Arc Cleaver',
    description: 'Sweeps razor-sharp crescent ink slashes through nearby packs.',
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
      { level: 1, dmgMult: 1.0, cdMult: 1.0, desc: 'Wide kinetic crescent cleave.' },
      { level: 2, dmgMult: 1.25, cdMult: 0.92, areaDelta: 0.12, desc: '+25% damage, +12% reach, faster swing.' },
      { level: 3, dmgMult: 1.5, cdMult: 0.85, countDelta: 1, desc: 'Sweeps a twin backhand follow-up slash.' },
      { level: 4, dmgMult: 1.8, cdMult: 0.78, areaDelta: 0.18, desc: '+30% damage & wide sweep. Ready for Lv 5 Evolution!' },
    ],
    evolutions: [
      {
        id: 'guillotine_orbit',
        name: 'Guillotine Orbit',
        branch: 'A',
        summary: 'Every swing unleashes a massive 360° crimson-gold crescent wave with heavy knockback.',
        mutationType: 'orbit_360_finisher',
        accentColor: '#FFE600',
        statMultipliers: { dmgMult: 2.35, cdMult: 0.7, areaMult: 1.45, critChanceBonus: 0.12 },
        params: { arcDeg: 360, knockbackMult: 1.5 },
      },
      {
        id: 'phantom_echoes',
        name: 'Phantom Echoes',
        branch: 'B',
        summary: 'Slashes project twin piercing comic-ink shockwaves 380u downrange.',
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
    description: 'Fires crisp high-velocity bolts that bank off arena walls and pillars.',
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
      { level: 1, dmgMult: 1.0, cdMult: 1.0, desc: 'High-speed bolt with 2 wall ricochets.' },
      { level: 2, dmgMult: 1.22, cdMult: 0.9, countDelta: 1, desc: 'Fires +1 extra bolt per volley, faster fire rate.' },
      { level: 3, dmgMult: 1.45, cdMult: 0.84, bounceDelta: 2, pierceDelta: 1, desc: '+2 wall bounces & +1 pierce.' },
      { level: 4, dmgMult: 1.75, cdMult: 0.76, countDelta: 1, desc: '3-bolt trick volley. Ready for Lv 5 Evolution!' },
    ],
    evolutions: [
      {
        id: 'pinball_barrage',
        name: 'Pinball Barrage',
        branch: 'A',
        summary: 'Wall & pillar bounces split into extra kinetic shards that flood corridors.',
        mutationType: 'wall_split_ricochet',
        accentColor: '#00F0FF',
        statMultipliers: { dmgMult: 2.0, cdMult: 0.65, countDelta: 2, bounceDelta: 4, speedMult: 1.15 },
        params: { splitCount: 2, splitDmgRatio: 0.65 },
      },
      {
        id: 'railgun_puncture',
        name: 'Railgun Puncture',
        branch: 'B',
        summary: 'Hyper-velocity rail slugs pierce 8 foes with +25% Crit Chance.',
        mutationType: 'hyper_pierce_beam',
        accentColor: '#FFE600',
        statMultipliers: { dmgMult: 2.65, cdMult: 0.72, pierceDelta: 7, speedMult: 1.4, critChanceBonus: 0.25 },
        params: { knockbackMult: 1.35 },
      },
    ],
  },
  {
    id: 'saw_orbitals',
    name: 'Saw-Disc Orbitals',
    description: 'Razor graphic-novel discs orbit you, shredding swarmers and knocking back flyers.',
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
      { level: 1, dmgMult: 1.0, cdMult: 1.0, desc: '2 spinning saw-discs guard your perimeter.' },
      { level: 2, dmgMult: 1.25, cdMult: 0.92, countDelta: 1, desc: '+1 saw-disc and +25% shred damage.' },
      { level: 3, dmgMult: 1.5, cdMult: 0.85, areaDelta: 0.18, desc: 'Larger blades & faster orbit RPM.' },
      { level: 4, dmgMult: 1.8, cdMult: 0.78, countDelta: 1, desc: '4 razor orbitals. Ready for Lv 5 Evolution!' },
    ],
    evolutions: [
      {
        id: 'chainsaw_halo',
        name: 'Chainsaw Halo',
        branch: 'A',
        summary: 'Ignites a blazing 6-blade hyper-RPM halo that shreds anything approaching.',
        mutationType: 'high_rpm_shredder',
        accentColor: '#3A86FF',
        statMultipliers: { dmgMult: 2.35, cdMult: 0.65, areaMult: 1.32, countDelta: 2, speedMult: 1.65 },
        params: { knockbackMult: 1.4 },
      },
      {
        id: 'ricochet_yoyo',
        name: 'Ricochet Yo-Yo',
        branch: 'B',
        summary: 'Periodically slings spinning discs outward to bounce off arena pillars and boomerang back.',
        mutationType: 'crit_launch_yoyo',
        accentColor: '#A855F7',
        statMultipliers: { dmgMult: 2.45, cdMult: 0.72, areaMult: 1.2, bounceDelta: 3, critChanceBonus: 0.15 },
        params: { slingIntervalSec: 1.15, slingSpeed: 640 },
      },
    ],
  },
  {
    id: 'arc_chain_coil',
    name: 'Arc-Chain Coil',
    description: 'Zaps priority foes with jagged ink lightning that leaps across packs.',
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
      { level: 1, dmgMult: 1.0, cdMult: 1.0, desc: 'Lightning arcs jump between 3 enemies.' },
      { level: 2, dmgMult: 1.25, cdMult: 0.9, countDelta: 1, desc: '+1 chain jump & faster recharge.' },
      { level: 3, dmgMult: 1.5, cdMult: 0.82, countDelta: 2, desc: '+2 chain jumps & higher zap damage.' },
      { level: 4, dmgMult: 1.85, cdMult: 0.75, areaDelta: 0.2, desc: '6-target lightning web. Ready for Lv 5 Evolution!' },
    ],
    evolutions: [
      {
        id: 'tesla_cascade',
        name: 'Tesla Cascade',
        branch: 'A',
        summary: 'Chains across 10 foes and detonates an electric nova on the final target.',
        mutationType: 'super_chain_nova',
        accentColor: '#00F0FF',
        statMultipliers: { dmgMult: 2.25, cdMult: 0.68, countDelta: 4, areaMult: 1.35 },
        params: { novaRadius: 135, novaDmgMult: 1.3 },
      },
      {
        id: 'overcharge_spire',
        name: 'Overcharge Spire',
        branch: 'B',
        summary: 'Drops high-crit thunderbolts that blast a 120u zone and apply Marked (+25% dmg).',
        mutationType: 'marked_thunder_strike',
        accentColor: '#FFE600',
        statMultipliers: { dmgMult: 2.8, cdMult: 0.74, areaMult: 1.4, critChanceBonus: 0.22 },
        params: { blastRadius: 125, markDurationSec: 4.0 },
      },
    ],
  },
  {
    id: 'acid_ink_pool',
    name: 'Acid Ink-Pool',
    description: 'Lob corrosive halftone ink puddles that melt and slow pursuing hordes.',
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
      { level: 1, dmgMult: 1.0, cdMult: 1.0, desc: 'Throws a corrosive 78u ink puddle (3.4s, 20% slow).' },
      { level: 2, dmgMult: 1.25, cdMult: 0.9, areaDelta: 0.16, desc: 'Wider puddles & +25% melt DPS.' },
      { level: 3, dmgMult: 1.5, cdMult: 0.84, countDelta: 1, desc: 'Throws 2 corrosive ink puddles per volley.' },
      { level: 4, dmgMult: 1.85, cdMult: 0.76, areaDelta: 0.18, desc: 'Massive melting slicks. Ready for Lv 5 Evolution!' },
    ],
    evolutions: [
      {
        id: 'corrosive_bloom',
        name: 'Corrosive Bloom',
        branch: 'A',
        summary: 'Enemies dying inside ink pools explode and splash fresh mini-pools outward.',
        mutationType: 'chain_death_puddle',
        accentColor: '#00F5A0',
        statMultipliers: { dmgMult: 2.3, cdMult: 0.72, areaMult: 1.35, countDelta: 1 },
        params: { bloomRadius: 95, bloomDmgMult: 1.4, slowPct: 0.3 },
      },
      {
        id: 'singularity_mire',
        name: 'Singularity Mire',
        branch: 'B',
        summary: 'Giant void-ink mires slow by 45% and steadily pull enemies toward the core.',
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
 * HEXVAULT M1 Passives (5 punchy in-run upgrades).
 */
export const PASSIVES: readonly PassiveDef[] = [
  {
    id: 'haste',
    name: 'Turbo Rhythm',
    description: '+12% Auto-Weapon attack speed per rank.',
    maxLevel: 5,
    accentColor: '#FFE600',
    tags: ['spark'],
    statPerLevel: { hastePct: 0.12 },
  },
  {
    id: 'area',
    name: 'Broadside Ink',
    description: '+15% weapon & spell area of effect per rank.',
    maxLevel: 5,
    accentColor: '#A855F7',
    tags: ['void'],
    statPerLevel: { areaPct: 0.15 },
  },
  {
    id: 'multishot',
    name: 'Double Print',
    description: '+1 extra projectile, blade, pool, or chain jump per rank.',
    maxLevel: 3,
    accentColor: '#00F0FF',
    tags: ['kinetic'],
    statPerLevel: { multishotCount: 1 },
  },
  {
    id: 'crit_edge',
    name: 'Halftone Edge',
    description: '+8% Crit Chance, +15% Crit Damage & bleeding ink DoT on crit.',
    maxLevel: 5,
    accentColor: '#FF4D3D',
    tags: ['kinetic'],
    statPerLevel: { critChancePct: 0.08, critDmgPct: 0.15, bleedDpsRatio: 0.2 },
  },
  {
    id: 'active_cdr',
    name: 'Quickdraw Coil',
    description: '-10% Active Spell cooldowns & +12% XP Pickup Magnet per rank.',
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
    description: '+20% Knockback force and +15% Damage against stunned or wall-slammed foes.',
    accentColor: '#FFE600',
    params: { knockbackBonusPct: 0.2, stunnedDmgBonusPct: 0.15 },
  },
  {
    id: 'tag_spark_2',
    tag: 'spark',
    threshold: 2,
    name: 'Arc Resonance (2)',
    description: 'Spark & Chain attacks gain +2 extra jumps and crits shave 0.08s off Active CDs.',
    accentColor: '#00F0FF',
    params: { extraChainJumps: 2, critActiveCdRefundSec: 0.08 },
  },
  {
    id: 'tag_void_2',
    tag: 'void',
    threshold: 2,
    name: 'Ink Undertow (2)',
    description: '+18% Area on all weapons & +15% Damage against Slowed or Marked enemies.',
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
    description: 'Successfully extract from Shattered Clocktower Plaza.',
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
    description: 'Defeat 250 enemies in a single raid.',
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
    name: 'Clockbreaker',
    description: 'Defeat The Bailiff of Clocks to unlock the Hex-Broker class.',
    rewardType: 'class',
    rewardId: 'hex_broker',
  },
];
