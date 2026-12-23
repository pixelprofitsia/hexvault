/**
 * Canonical data-driven content schemas for HEXVAULT.
 * Pure TypeScript — zero imports from pixi.js, react, or DOM.
 */

export type GearSlot = 'weapon' | 'offhand' | 'cape' | 'mount';

export type BuildTag = 'kinetic' | 'spark' | 'void' | 'pyro';

export type EnemyRole = 'swarmer' | 'charger' | 'sniper' | 'shielder' | 'splitter' | 'boss';

export type WeaponArchetype =
  | 'cleave'
  | 'ricochet'
  | 'orbital'
  | 'ground_dot'
  | 'chain_arc'
  | 'homing_drone'
  | 'warbow_volley'
  | 'phantom_needles'
  | 'transfixion';

export type AutoWeaponArchetype = WeaponArchetype;

export type ActiveSpellBehavior =
  | 'cleave_wave'
  | 'fan_burst'
  | 'gravity_well'
  | 'projectile_erase_nova'
  | 'trample_surge'
  | 'phase_glide';

export type CapeDashHookType = 'decoy_burst' | 'xp_vacuum_haste' | 'static_trail';

export type GearStatKey =
  | 'moveSpeedPct'
  | 'areaPct'
  | 'dashCdPct'
  | 'satchelBonusPct'
  | 'pickupRadiusPct'
  | 'damagePct'
  | 'maxHpFlat'
  | 'critChancePct'
  | 'hazardSlowResistPct'
  | 'shieldRegenSec';

export interface ActiveSpellDef {
  id: string;
  name: string;
  description: string;
  slotSource: 'weapon' | 'offhand' | 'mount';
  cooldownSec: number;
  durationSec?: number;
  /** Scales dynamically with the player's live in-run weapon power multiplier. */
  damageCoeff: number;
  behaviorType: ActiveSpellBehavior;
  /** Optional cooldown refund per enemy kill (e.g., Mount Surge -0.12s/kill). */
  killCdRefundSec?: number;
  accentColor: string;
  params: Record<string, number>;
}

export interface GearUpgradeTier {
  level: 1 | 2 | 3 | 4 | 5;
  shardCost: number;
  bossCoreCost?: number;
  statDelta: Partial<Record<GearStatKey, number>>;
  cdReductionPct?: number;
  perkId?: string;
  perkText?: string;
}

export interface CapeDashHookDef {
  type: CapeDashHookType;
  name: string;
  description: string;
  params: Record<string, number>;
}

export interface GearItemDef {
  id: string;
  name: string;
  slot: GearSlot;
  tagline: string;
  description: string;
  starter: boolean;
  tags: readonly BuildTag[];
  accentColor: string;
  /** Required when slot === 'weapon'; occupies In-Run Auto-Weapon Slot 1. */
  autoWeaponId?: string;
  /** Active cooldown spell granted by weapon, offhand, or mount. */
  activeSpell?: ActiveSpellDef;
  /** Dash-trigger hook granted by cape (hooks directly into Dash, zero extra button). */
  dashHook?: CapeDashHookDef;
  baseStats: Partial<Record<GearStatKey, number>>;
  /** Exactly 5 capped upgrade tiers (Lv 1..Lv 5). */
  upgradeTiers: readonly GearUpgradeTier[];
  craftCost?: {
    shards: number;
    bossCores?: number;
    blueprintId: string;
  };
}

export interface EvolutionDef {
  id: string;
  name: string;
  branch: 'A' | 'B';
  summary: string;
  mutationType: string;
  accentColor: string;
  statMultipliers: Partial<{
    dmgMult: number;
    cdMult: number;
    areaMult: number;
    countDelta: number;
    pierceDelta: number;
    bounceDelta: number;
    speedMult: number;
    critChanceBonus: number;
  }>;
  params?: Record<string, number>;
}

export interface AutoWeaponLevelDef {
  level: 1 | 2 | 3 | 4;
  dmgMult: number;
  cdMult: number;
  countDelta?: number;
  areaDelta?: number;
  pierceDelta?: number;
  bounceDelta?: number;
  desc: string;
}

export interface AutoWeaponDef {
  id: string;
  name: string;
  description: string;
  tags: readonly BuildTag[];
  archetype: WeaponArchetype;
  accentColor: string;
  baseDamage: number;
  baseCooldownSec: number;
  baseRange: number;
  baseArea: number;
  baseCount: number;
  baseSpeed: number;
  basePierce: number;
  baseBounces?: number;
  levels: readonly [
    AutoWeaponLevelDef,
    AutoWeaponLevelDef,
    AutoWeaponLevelDef,
    AutoWeaponLevelDef,
  ];
  evolutions: readonly [EvolutionDef, EvolutionDef];
}

export interface PassiveStatPerLevel {
  hastePct?: number;
  areaPct?: number;
  multishotCount?: number;
  critChancePct?: number;
  critDmgPct?: number;
  bleedDpsRatio?: number;
  pickupRadiusPct?: number;
  xpGainPct?: number;
  activeCdrPct?: number;
  moveSpeedPct?: number;
  maxHpFlat?: number;
}

export interface PassiveDef {
  id: string;
  name: string;
  description: string;
  maxLevel: number;
  accentColor: string;
  tags?: readonly BuildTag[];
  statPerLevel: PassiveStatPerLevel;
}

export interface TagPerkDef {
  id: string;
  tag: BuildTag;
  threshold: 2 | 4;
  name: string;
  description: string;
  accentColor: string;
  params: Record<string, number>;
}

export type TraitCategory = 'weapon_proficiency' | 'proficient_stance' | 'dedication';

export interface TraitStatDelta {
  mainDamagePct?: number;
  pierceBonus?: number;
  critChancePct?: number;
  critDmgPct?: number;
  baseArrowsBonus?: number;
  spreadAngleBonusDeg?: number;
  hastePct?: number;
  moveSpeedPct?: number;
  multistrikeChancePct?: number;
  pickupRadiusPct?: number;
  maxHpFlat?: number;
  regenPerSec?: number;
  activeCdrPct?: number;
}

export interface TraitDef {
  id: string;
  name: string;
  category: TraitCategory;
  tier: 'core' | 'capstone';
  maxRank: number;
  requiresCategoryRanks?: number;
  exclusiveGroup?: string;
  accentColor: string;
  desc: string;
  statsPerRank: TraitStatDelta;
}

export interface ClassDef {
  id: string;
  name: string;
  title: string;
  tagline: string;
  accentColor: string;
  capeColor: string;
  unlockDeedId?: string;
  unlockHint?: string;
  baseHp: number;
  baseMoveSpeed: number;
  baseCritChance?: number;
  dashCharges: number;
  dashCooldownSec: number;
  autoWeaponSlots: number;
  passiveSlots: number;
  rerolls: number;
  banishes: number;
  startingLoadout: Record<GearSlot, string>;
  passiveRule: {
    id: string;
    name: string;
    desc: string;
    params: Record<string, number>;
  };
}

export interface DeedDef {
  id: string;
  name: string;
  description: string;
  rewardType: 'class' | 'shards' | 'blueprint';
  rewardId?: string;
  rewardAmount?: number;
}

export type EnemySizeTier = 'small' | 'big' | 'huge';
export type EnemyCombatStyle = 'melee' | 'mage';
export type EnemyFaction = 'undead' | 'demon';
export type RaidBiomeId = 'ashwood_citadel' | 'brimstone_sanctum';

export interface EnemyDef {
  id: string;
  name: string;
  role: EnemyRole;
  sizeTier?: EnemySizeTier;
  combatStyle?: EnemyCombatStyle;
  faction?: EnemyFaction;
  maxHp: number;
  speed: number;
  radius: number;
  contactDamage: number;
  /** 1.0 = full knockback (fodder), 0.3 = heavy (charger), 0.0 = immune (boss). */
  knockbackMult: number;
  xpValue: number;
  shardDropChance: number;
  shardDropAmount: number;
  threatWeight: number;
  bodyColor: string;
  accentColor: string;
  params: Record<string, number>;
}

export interface BossPatternDef {
  id: string;
  name: string;
  phase: 1 | 2 | 'both';
  telegraphSec: number;
  durationSec: number;
  recoverySec: number;
  damage: number;
  params: Record<string, number>;
}

export interface BossDef {
  id: string;
  name: string;
  subtitle: string;
  maxHp: number;
  speed: number;
  radius: number;
  contactDamage: number;
  phase2ThresholdRatio: number;
  containmentRadius: number;
  shardReward: number;
  bossCoreReward: number;
  bodyColor: string;
  accentColor: string;
  patterns: readonly BossPatternDef[];
}

export type FormationKind = 'stampede' | 'closing_ring' | 'ambush_pincer' | 'burst_gate';

export interface FormationDef {
  id: string;
  kind: FormationKind;
  triggerSec: number;
  warningSec: number;
  enemies: readonly { enemyId: string; count: number; isElite?: boolean }[];
  calloutText?: string;
  params: Record<string, number>;
}

export interface EliteSpawnDef {
  atSec: number;
  enemyId: string;
  name: string;
  hpMult: number;
  dmgMult: number;
  guaranteedBlueprint?: boolean;
}

export interface WaveDef {
  index: number;
  title: string;
  startSec: number;
  endSec: number;
  spawnIntervalSec: number;
  maxConcurrent: number;
  weights: readonly { enemyId: string; weight: number }[];
  eliteSpawns?: readonly EliteSpawnDef[];
  opensEarlyExtractionAtSec?: number;
  spawnsBossId?: string;
}

export type MapObstacleKind = 'SOLID_WALL' | 'LOW_BARRIER';
export type MapObstacleShape = 'rect' | 'circle';

export interface MapObstacle {
  id: string;
  kind: MapObstacleKind;
  shape: MapObstacleShape;
  /** Center X in world units. */
  x: number;
  /** Center Y in world units. */
  y: number;
  /** Required when shape === 'rect'. */
  width?: number;
  /** Required when shape === 'rect'. */
  height?: number;
  /** Required when shape === 'circle'. */
  radius?: number;
  cornerRadius?: number;
  blocksProjectiles: boolean;
  vaultableByDash: boolean;
  label?: string;
  propSprite?: string;
}

export type MapInteractableKind = 'EXTRACTION_PAD' | 'RISK_SHRINE' | 'EXPLOSIVE_PYLON';

export interface MapInteractable {
  id: string;
  kind: MapInteractableKind;
  x: number;
  y: number;
  radius: number;
  respawnSec?: number;
  zoneId?: string;
  label?: string;
  propSprite?: string;
  params?: Record<string, number>;
}

export interface MapZoneDef {
  id: string;
  name: string;
  /** Top-left X in world units. */
  x: number;
  /** Top-left Y in world units. */
  y: number;
  width: number;
  height: number;
  floorTint?: string;
  accentStripeColor?: string;
  spawnPoints: readonly { x: number; y: number }[];
}

export type CampStationKind = 'armory' | 'stables' | 'deeds' | 'raid_gate';

export interface CampStationDef {
  id: string;
  kind: CampStationKind;
  x: number;
  y: number;
  radius: number;
  label: string;
  subtitle: string;
  accentColor: string;
  propSprite?: string;
}

export interface LevelMapDef {
  id: string;
  name: string;
  subtitle: string;
  biomeId?: RaidBiomeId;
  groundTexture?: string;
  themeAccentColor?: string;
  abyssColor?: string;
  width: number;
  height: number;
  perimeterInset: number;
  playerSpawn: { x: number; y: number };
  bossId: string;
  isCamp?: boolean;
  campStations?: readonly CampStationDef[];
  zones: readonly MapZoneDef[];
  obstacles: readonly MapObstacle[];
  interactables: readonly MapInteractable[];
}

export interface RaidBiomeDef {
  id: RaidBiomeId;
  name: string;
  shortName: string;
  subtitle: string;
  factionLabel: string;
  accentColor: string;
  map: LevelMapDef;
  waves: readonly WaveDef[];
  formations: readonly FormationDef[];
  boss: BossDef;
  openingEnemyId: string;
  openingPackCount: number;
  shrineEliteId: string;
  shrineEliteName: string;
  shrineSwarmerId: string;
  bossAddEnemyId: string;
  debugRoleMap: Record<EnemyRole, string>;
}
