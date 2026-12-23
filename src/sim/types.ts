import type {
  BuildTag,
  CampStationKind,
  EnemyRole,
  GearSlot,
  LevelMapDef,
  MapInteractableKind,
  RaidBiomeId,
  TraitCategory,
} from '@data/schemas';
import type { EventBus, LootDropKind } from '@engine/EventBus';
import type { InputFrame } from '@input/types';
import type { SaveState, VisualSettings } from '@sim/meta/SaveSchema';

export type RunPhase = 'hub' | 'running' | 'level_up' | 'paused' | 'extracted' | 'dead';

export interface ActiveWeaponSlotState {
  weaponId: string;
  level: number;
  evolutionId: string | null;
  cooldownTimer: number;
  maxCooldown: number;
  orbitAngle: number;
  totalDamage: number;
}

export interface ActivePassiveSlotState {
  passiveId: string;
  level: number;
}

export interface ActiveSpellSlotState {
  slot: 'weapon' | 'offhand' | 'mount';
  spellId: string;
  name: string;
  cooldownRemaining: number;
  cooldownMax: number;
  activeRemaining: number;
  activeDuration: number;
  accentColor: string;
}

export interface PlayerState {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  facingAngle: number;
  aimAngle: number;
  autoAimLocked: boolean;
  autoAttackEnabled: boolean;
  hurtboxRadius: number;
  visualRadius: number;

  hp: number;
  maxHp: number;
  shieldPips: number;
  maxShieldPips: number;
  shieldRegenTimer: number;
  invulnTimer: number;
  hitFlashTimer: number;

  moveSpeed: number;
  pickupRadius: number;
  damageMult: number;
  areaMult: number;
  hasteMult: number;
  critChance: number;
  critDamageMult: number;
  activeCdrMult: number;
  multistrikeChance: number;
  forcePierceBonus: number;
  mainDamageMult: number;
  baseArrowsBonus: number;
  spreadAngleBonusDeg: number;
  regenPerSec: number;
  traits: Record<string, number>;

  dashCharges: number;
  maxDashCharges: number;
  dashRechargeTimer: number;
  dashRechargeDuration: number;
  dashActiveTimer: number;
  dashDuration: number;
  dashLockoutTimer: number;
  dashDirX: number;
  dashDirY: number;
  dashStartX: number;
  dashStartY: number;
  isVaulting: boolean;
  grazeBuffTimer: number;
  hasteBuffTimer: number;

  mountActiveTimer: number;
  mountDuration: number;
  mountId: string;

  level: number;
  xp: number;
  xpToNext: number;
  rerollsRemaining: number;
  banishesRemaining: number;
  banishedIds: string[];

  classId: string;
  equippedGear: Record<GearSlot, string>;
  weapons: ActiveWeaponSlotState[];
  passives: ActivePassiveSlotState[];
  spells: {
    weapon: ActiveSpellSlotState;
    offhand: ActiveSpellSlotState;
    mount: ActiveSpellSlotState;
  };
  activeTagCounts: Record<BuildTag, number>;
  activeTagPerks: string[];

  unbankedShards: number;
  unbankedBossCores: number;
  unbankedBlueprints: string[];
  greedMultiplier: number;
  kills: number;
  elitesKilled: number;
  damageDealt: number;
}

export type EnemyAIState = 'chase' | 'windup' | 'charge' | 'recover' | 'fuse' | 'stunned';

export interface EnemyState {
  id: number;
  active: boolean;
  defId: string;
  role: EnemyRole;
  isElite: boolean;
  eliteName?: string;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  kbVx: number;
  kbVy: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  contactDamage: number;
  knockbackMult: number;
  facingAngle: number;
  state: EnemyAIState;
  stateTimer: number;
  attackCooldown: number;
  aimX: number;
  aimY: number;
  shieldArcAngle: number;
  buffedTimer: number;
  markedTimer: number;
  fragileTimer: number;
  bleedTimer: number;
  bleedDps: number;
  slowTimer: number;
  hitFlashTimer: number;
  hitFlashCooldown: number;
  hitstopTimer: number;
  squashX: number;
  squashY: number;
  bodyColor: string;
  accentColor: string;
  /** Optional IDs of tethered allies for Shield/Buffer visuals. */
  tetherTargetIds: number[];
}

export type ProjectileKind =
  | 'bolt'
  | 'cleave_arc'
  | 'orbital'
  | 'boomerang'
  | 'drone'
  | 'enemy_orb'
  | 'wave_slash'
  | 'beam_spark'
  | 'silver_arrow'
  | 'phantom_needle'
  | 'transfix_bolt';

export interface ProjectileState {
  id: number;
  active: boolean;
  friendly: boolean;
  kind: ProjectileKind;
  sourceId: string;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  angle: number;
  radius: number;
  damage: number;
  isCrit: boolean;
  knockback: number;
  pierceLeft: number;
  bouncesLeft: number;
  life: number;
  maxLife: number;
  color: string;
  accentColor: string;
  arcRadians?: number;
  targetEnemyId?: number;
  hitEnemyIds: number[];
}

export interface XpGemState {
  id: number;
  active: boolean;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  value: number;
  tier: 1 | 2 | 3;
  magnetized: boolean;
  age: number;
}

export interface LootDropState {
  id: number;
  active: boolean;
  kind: LootDropKind;
  x: number;
  y: number;
  value: number;
  blueprintId?: string;
  age: number;
  magnetized: boolean;
}

export type HazardKind =
  | 'acid_pool'
  | 'gravity_well'
  | 'static_trail'
  | 'enemy_zone'
  | 'ember_strip'
  | 'shockwave_ring'
  | 'cross_beam';

export interface HazardState {
  id: number;
  active: boolean;
  friendly: boolean;
  kind: HazardKind;
  sourceId: string;
  x: number;
  y: number;
  endX?: number;
  endY?: number;
  radius: number;
  innerRadius?: number;
  maxRadius?: number;
  expandSpeed?: number;
  angle?: number;
  angularSpeed?: number;
  length?: number;
  width?: number;
  damagePerSec: number;
  slowPct: number;
  pullStrength: number;
  life: number;
  maxLife: number;
  tickTimer: number;
  color: string;
}

export type TelegraphShape = 'circle' | 'cone' | 'line' | 'ring';

export interface TelegraphState {
  id: number;
  active: boolean;
  shape: TelegraphShape;
  x: number;
  y: number;
  angle: number;
  radius: number;
  arcRadians?: number;
  length?: number;
  width?: number;
  elapsed: number;
  duration: number;
  color: string;
  ownerId: number;
  label?: string;
}

export interface DecoyState {
  id: number;
  active: boolean;
  x: number;
  y: number;
  radius: number;
  tauntRadius: number;
  life: number;
  maxLife: number;
  detonateDamage: number;
  detonateRadius: number;
  color: string;
}

export type BossPatternPhase =
  | 'idle'
  | 'windup'
  | 'execute'
  | 'recover'
  | 'phase_transition'
  | 'staggered';

export interface BossState {
  active: boolean;
  defId: string;
  name: string;
  subtitle: string;
  enemyId: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  radius: number;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
  patternId: string;
  patternState: BossPatternPhase;
  patternTimer: number;
  patternSubStep: number;
  facingAngle: number;
  arenaCenterX: number;
  arenaCenterY: number;
  arenaRadius: number;
  hitFlashTimer: number;
  invulnTimer: number;
  outsideRingTimer: number;
}

export interface InteractableState {
  id: string;
  kind: MapInteractableKind;
  x: number;
  y: number;
  radius: number;
  active: boolean;
  available: boolean;
  /** 0..1 channel or detonation fuse progress. */
  progress: number;
  channelSec: number;
  hp: number;
  maxHp: number;
  armedTimer: number;
  respawnTimer: number;
  usedCount: number;
  label: string;
}

export type DraftOptionKind =
  | 'new_weapon'
  | 'upgrade_weapon'
  | 'evolution'
  | 'new_passive'
  | 'upgrade_passive'
  | 'trait'
  | 'heal_shards';

export interface DraftOption {
  id: string;
  kind: DraftOptionKind;
  targetId: string;
  evolutionId?: string;
  title: string;
  subtitle: string;
  badge: 'NEW' | 'UPGRADE' | 'EVOLUTION' | 'PASSIVE' | 'TRAIT' | 'CAPSTONE' | 'BONUS';
  description: string;
  accentColor: string;
  tags: readonly BuildTag[];
  currentLevel?: number;
  nextLevel?: number;
  traitCategory?: TraitCategory;
  isCapstone?: boolean;
}

export interface RunSummary {
  outcome: 'extracted' | 'dead';
  elapsedSec: number;
  waveReached: number;
  levelReached: number;
  kills: number;
  elitesKilled: number;
  bossDefeated: boolean;
  rawShards: number;
  greedMultiplier: number;
  bossBonusMultiplier: number;
  shardsBanked: number;
  shardsLost: number;
  bossCoresBanked: number;
  blueprintsBanked: string[];
  newlyUnlockedDeeds: string[];
}

export interface SimMetrics {
  activeEnemies: number;
  activeProjectiles: number;
  activeGems: number;
  activeLoot: number;
  activeHazards: number;
  activeTelegraphs: number;
  activeDecoys: number;
  simTickMs: number;
  spatialCellsUsed: number;
}

/**
 * Canonical read & command contract implemented by headless `SimWorld`.
 * Renderer, Audio, UI, and Tests strictly depend on `ISimWorld` so all layers compile independently.
 */
export interface ISimWorld {
  readonly phase: RunPhase;
  readonly elapsedSec: number;
  readonly waveIndex: number;
  readonly waveTitle: string;
  readonly totalWaves: number;
  readonly map: LevelMapDef;
  readonly player: Readonly<PlayerState>;
  readonly boss: Readonly<BossState>;
  readonly enemies: readonly EnemyState[];
  readonly projectiles: readonly ProjectileState[];
  readonly xpGems: readonly XpGemState[];
  readonly lootDrops: readonly LootDropState[];
  readonly hazards: readonly HazardState[];
  readonly telegraphs: readonly TelegraphState[];
  readonly decoys: readonly DecoyState[];
  readonly interactables: readonly InteractableState[];
  readonly draftOptions: readonly DraftOption[];
  readonly lastSummary: RunSummary | null;
  readonly save: Readonly<SaveState>;
  readonly events: EventBus;
  readonly metrics: Readonly<SimMetrics>;
  readonly earlyExtractionRemainingSec: number;
  readonly extractionOpen: boolean;
  readonly bossDefeated: boolean;
  readonly activeCampStation: CampStationKind | null;
  readonly campGateProgress: number;

  // Run lifecycle
  startRun(seed?: number, biomeId?: RaidBiomeId): void;
  step(dt: number, input: InputFrame): void;
  setPaused(paused: boolean): void;
  selectDraftOption(optionId: string): boolean;
  rerollDraft(): boolean;
  banishDraftOption(optionId: string): boolean;
  returnToHub(): void;
  toggleAutoAim(): void;
  toggleAutoAttack(): void;

  // Hub & meta commands
  selectClass(classId: string): boolean;
  selectBiome(biomeId: string): boolean;
  equipGear(gearId: string): boolean;
  upgradeGear(gearId: string): boolean;
  craftBlueprint(gearId: string): boolean;
  updateSettings(patch: Partial<VisualSettings>): void;

  // Debug sandbox controls
  debugSpawnEnemies(count: number, role?: EnemyRole, explicitEnemyId?: string): void;
  debugTriggerLevelUp(): void;
  debugOpenPortal(): void;
  debugSpawnBoss(): void;
  debugUnlockAll(): void;
  debugGiveShards(amount: number, bossCores?: number): void;
  debugToggleGodMode(): boolean;
  getGodMode(): boolean;
}
