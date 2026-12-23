import {
  CAMP_MAP,
  CLASSES,
  GEAR_ITEMS,
  getClassDef,
  getEnemyDef,
  getGearDef,
  getRaidBiome,
  isValidBiomeId,
  LEVEL1_MAP,
} from '@data/index';
import type { CampStationKind, EnemyRole, LevelMapDef, RaidBiomeId } from '@data/schemas';
import { EventBus, type LootDropKind } from '@engine/EventBus';
import { SeededRng } from '@engine/Rng';
import { createEmptyInputFrame, type InputFrame } from '@input/types';
import {
  applyBankRunLoot,
  applyCraftBlueprint,
  applyEquipGear,
  applySelectClass,
  applyUpgradeGear,
  computeHubGearStats,
  hasGearPerk,
} from '@sim/meta/HubActions';
import {
  createDefaultSave,
  migrateSave,
  type SaveState,
  type VisualSettings,
} from '@sim/meta/SaveSchema';
import { EntityPools } from '@sim/pool/EntityPools';
import { SpatialHash } from '@sim/spatial/SpatialHash';
import { ActiveSpellSystem } from '@sim/systems/ActiveSpellSystem';
import { AutoWeaponSystem } from '@sim/systems/AutoWeaponSystem';
import { BossSystem } from '@sim/systems/BossSystem';
import { DashSystem } from '@sim/systems/DashSystem';
import { EnemyAISystem } from '@sim/systems/EnemyAISystem';
import {
  finalizeRunSummary,
  handleLootCollection,
  updateExtractionAndShrine,
} from '@sim/systems/LootExtractionSystem';
import {
  damageExplosivePylon,
  updateMovementAndWorldTimers,
} from '@sim/systems/MovementSystem';
import {
  applyDraftOption,
  generateDraftOptions,
  recalculatePlayerStats,
  xpRequiredForLevel,
} from '@sim/systems/ProgressionSystem';
import {
  applyDamageToEnemy,
  updateDecoys,
  updateHazards,
  updateProjectiles,
  type CombatContext,
} from '@sim/systems/ProjectileSystem';
import { WaveDirector } from '@sim/systems/WaveDirector';
import type {
  BossState,
  DecoyState,
  DraftOption,
  EnemyState,
  HazardState,
  InteractableState,
  ISimWorld,
  LootDropState,
  PlayerState,
  ProjectileState,
  RunPhase,
  RunSummary,
  SimMetrics,
  TelegraphState,
  XpGemState,
} from '@sim/types';

const ALL_M1_BLUEPRINTS = [
  'bp_ricochet_repeater',
  'bp_vortex_lantern',
  'bp_afterimage_cloak',
  'bp_gale_manta',
] as const;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function createInitialPlayer(
  save: Readonly<SaveState>,
  map: LevelMapDef = LEVEL1_MAP,
): PlayerState {
  const cls = getClassDef(save.selectedClassId);
  const emptySpell = (slot: 'weapon' | 'offhand' | 'mount') => ({
    slot,
    spellId: '',
    name: '',
    cooldownRemaining: 0,
    cooldownMax: 1,
    activeRemaining: 0,
    activeDuration: 0,
    accentColor: '#00F0FF',
  });

  return {
    x: map.playerSpawn.x,
    y: map.playerSpawn.y,
    prevX: map.playerSpawn.x,
    prevY: map.playerSpawn.y,
    vx: 0,
    vy: 0,
    facingAngle: 0,
    aimAngle: 0,
    autoAimLocked: save.settings.autoAim ?? true,
    autoAttackEnabled: save.settings.autoAttack ?? true,
    hurtboxRadius: 12,
    visualRadius: 20,

    hp: cls.baseHp,
    maxHp: cls.baseHp,
    shieldPips: 0,
    maxShieldPips: 0,
    shieldRegenTimer: 0,
    invulnTimer: 0,
    hitFlashTimer: 0,

    moveSpeed: cls.baseMoveSpeed,
    pickupRadius: 110,
    damageMult: 1,
    areaMult: 1,
    hasteMult: 1,
    critChance: cls.baseCritChance ?? 0.08,
    critDamageMult: 1.75,
    activeCdrMult: 1,
    multistrikeChance: 0,
    forcePierceBonus: 0,
    mainDamageMult: 1,
    baseArrowsBonus: 0,
    spreadAngleBonusDeg: 0,
    regenPerSec: 0,
    traits: {},

    dashCharges: cls.dashCharges,
    maxDashCharges: cls.dashCharges,
    dashRechargeTimer: 0,
    dashRechargeDuration: cls.dashCooldownSec,
    dashActiveTimer: 0,
    dashDuration: 0.155,
    dashLockoutTimer: 0,
    dashDirX: 1,
    dashDirY: 0,
    dashStartX: map.playerSpawn.x,
    dashStartY: map.playerSpawn.y,
    isVaulting: false,
    grazeBuffTimer: 0,
    hasteBuffTimer: 0,

    mountActiveTimer: 0,
    mountDuration: 3.5,
    mountId: save.equippedGear.mount,

    level: 1,
    xp: 0,
    xpToNext: xpRequiredForLevel(1),
    rerollsRemaining: cls.rerolls,
    banishesRemaining: cls.banishes,
    banishedIds: [],

    classId: cls.id,
    equippedGear: { ...save.equippedGear },
    weapons: [],
    passives: [],
    spells: {
      weapon: emptySpell('weapon'),
      offhand: emptySpell('offhand'),
      mount: emptySpell('mount'),
    },
    activeTagCounts: { kinetic: 0, spark: 0, void: 0, pyro: 0 },
    activeTagPerks: [],

    unbankedShards: 0,
    unbankedBossCores: 0,
    unbankedBlueprints: [],
    greedMultiplier: 1,
    kills: 0,
    elitesKilled: 0,
    damageDealt: 0,
  };
}

function createInitialBoss(): BossState {
  return {
    active: false,
    defId: '',
    name: '',
    subtitle: '',
    enemyId: 0,
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    radius: 44,
    hp: 0,
    maxHp: 1,
    phase: 1,
    patternId: '',
    patternState: 'idle',
    patternTimer: 0,
    patternSubStep: 0,
    facingAngle: 0,
    arenaCenterX: LEVEL1_MAP.playerSpawn.x,
    arenaCenterY: LEVEL1_MAP.playerSpawn.y,
    arenaRadius: 560,
    hitFlashTimer: 0,
    invulnTimer: 0,
    outsideRingTimer: 0,
  };
}

function buildMapInteractables(map: LevelMapDef): InteractableState[] {
  return map.interactables.map((def) => ({
    id: def.id,
    kind: def.kind,
    x: def.x,
    y: def.y,
    radius: def.radius,
    active: true,
    available: def.kind !== 'EXTRACTION_PAD',
    progress: 0,
    channelSec: 0,
    hp: def.kind === 'EXPLOSIVE_PYLON' ? 2 : 999,
    maxHp: def.kind === 'EXPLOSIVE_PYLON' ? 2 : 999,
    armedTimer: 0,
    respawnTimer: 0,
    usedCount: 0,
    label: def.label ?? def.kind,
  }));
}

/**
 * Complete headless 60 Hz simulation world for HEXVAULT.
 * Zero imports from pixi.js, react, or DOM — 100% deterministic and Node/Vitest runnable.
 */
export class SimWorld implements ISimWorld {
  public readonly events = new EventBus();

  private _map: LevelMapDef = CAMP_MAP;
  private _phase: RunPhase = 'hub';
  private _activeCampStation: CampStationKind | null = null;
  private _campGateProgress = 0;
  private _elapsedSec = 0;
  private _save: SaveState;
  private readonly onSaveChanged?: (save: SaveState) => void;
  private _godMode = false;
  private _lastSummary: RunSummary | null = null;
  private _draftOptions: DraftOption[] = [];

  private readonly pools = new EntityPools();
  private readonly spatialHash: SpatialHash;
  private readonly rng = new SeededRng(0x5eed1234);

  private readonly _player: PlayerState;
  private readonly _boss: BossState;
  private _interactables: InteractableState[];
  private readonly _metrics: SimMetrics = {
    activeEnemies: 0,
    activeProjectiles: 0,
    activeGems: 0,
    activeLoot: 0,
    activeHazards: 0,
    activeTelegraphs: 0,
    activeDecoys: 0,
    simTickMs: 0,
    spatialCellsUsed: 0,
  };

  private readonly dashSystem = new DashSystem();
  private readonly activeSpellSystem = new ActiveSpellSystem();
  private readonly autoWeaponSystem = new AutoWeaponSystem();
  private readonly enemyAISystem = new EnemyAISystem();
  private readonly waveDirector = new WaveDirector();
  private readonly bossSystem = new BossSystem();

  private readonly ctx: CombatContext;
  private readonly campInputScratch: InputFrame = createEmptyInputFrame('kbm');
  private cachedShieldRegenSec = 0;

  constructor(initialSave?: SaveState, onSaveChanged?: (save: SaveState) => void) {
    this._save = initialSave ? migrateSave(initialSave) : createDefaultSave();
    this.onSaveChanged = onSaveChanged;
    this.spatialHash = new SpatialHash(LEVEL1_MAP.width, LEVEL1_MAP.height, 64, 2048);
    this._player = createInitialPlayer(this._save, CAMP_MAP);
    this._boss = createInitialBoss();
    this._interactables = buildMapInteractables(CAMP_MAP);

    this.ctx = {
      pools: this.pools,
      spatialHash: this.spatialHash,
      player: this._player,
      boss: this._boss,
      map: this._map,
      interactables: this._interactables,
      events: this.events,
      rng: this.rng,
      save: this._save,
      godMode: false,
      elapsedSec: 0,
      queryBuf: new Int32Array(2048),
      xpComboStep: 0,
      xpComboTimer: 0,
      sparkPerkCooldown: 0,
      bossDefeated: false,
      onEnemyKilled: (enemy, killerSourceId) => this.handleEnemyKilled(enemy, killerSourceId),
      onPlayerDamaged: () => {
        /* Death check happens cleanly at end of step() */
      },
      onGrazeTriggered: (x, y, sourceType) => {
        this.dashSystem.triggerGraze(this.ctx, x, y, sourceType);
      },
      onPylonDamaged: (inter, dmg) => {
        damageExplosivePylon(this.ctx, inter, dmg);
      },
      spawnXpGem: (x, y, value) => this.spawnXpGem(x, y, value),
      spawnLootDrop: (x, y, kind, value, blueprintId) =>
        this.spawnLootDrop(x, y, kind, value, blueprintId),
    };

    this.enterCampHub();
  }

  // =========================================================================
  // ISimWorld Read-Only Getters
  // =========================================================================

  get map(): LevelMapDef {
    return this._map;
  }

  get phase(): RunPhase {
    return this._phase;
  }

  get activeCampStation(): CampStationKind | null {
    return this._activeCampStation;
  }

  get campGateProgress(): number {
    return this._campGateProgress;
  }

  get elapsedSec(): number {
    return this._elapsedSec;
  }

  get waveIndex(): number {
    return this.waveDirector.currentWaveIndex;
  }

  get waveTitle(): string {
    return this.waveDirector.currentWave.title;
  }

  get totalWaves(): number {
    return this.waveDirector.totalWaves;
  }

  get player(): Readonly<PlayerState> {
    return this._player;
  }

  get boss(): Readonly<BossState> {
    return this._boss;
  }

  get enemies(): readonly EnemyState[] {
    return this.pools.enemies.items;
  }

  get projectiles(): readonly ProjectileState[] {
    return this.pools.projectiles.items;
  }

  get xpGems(): readonly XpGemState[] {
    return this.pools.xpGems.items;
  }

  get lootDrops(): readonly LootDropState[] {
    return this.pools.lootDrops.items;
  }

  get hazards(): readonly HazardState[] {
    return this.pools.hazards.items;
  }

  get telegraphs(): readonly TelegraphState[] {
    return this.pools.telegraphs.items;
  }

  get decoys(): readonly DecoyState[] {
    return this.pools.decoys.items;
  }

  get interactables(): readonly InteractableState[] {
    return this._interactables;
  }

  get draftOptions(): readonly DraftOption[] {
    return this._draftOptions;
  }

  get lastSummary(): RunSummary | null {
    return this._lastSummary;
  }

  get save(): Readonly<SaveState> {
    return this._save;
  }

  get metrics(): Readonly<SimMetrics> {
    return this._metrics;
  }

  get earlyExtractionRemainingSec(): number {
    return this.waveDirector.earlyExtractionRemainingSec;
  }

  get extractionOpen(): boolean {
    return this.waveDirector.earlyExtractionRemainingSec > 0 || this.ctx.bossDefeated;
  }

  get bossDefeated(): boolean {
    return this.ctx.bossDefeated;
  }

  // =========================================================================
  // Run Lifecycle
  // =========================================================================

  startRun(seed?: number, biomeId?: RaidBiomeId): void {
    const runSeed =
      seed !== undefined ? seed >>> 0 : (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    this.rng.setState(runSeed);

    const biome = getRaidBiome(biomeId ?? this._save.selectedBiomeId);
    if (biomeId && isValidBiomeId(biomeId) && this._save.selectedBiomeId !== biomeId) {
      this._save.selectedBiomeId = biomeId;
      this.notifySaveChanged();
    }

    this._map = biome.map;
    this.ctx.map = biome.map;
    this._activeCampStation = null;
    this._campGateProgress = 0;

    this.pools.clearAll();
    this.spatialHash.clear();
    this.events.clear();
    this.dashSystem.reset();
    this.activeSpellSystem.reset();
    this.autoWeaponSystem.reset();
    this.enemyAISystem.reset();
    this.waveDirector.configureForBiome(biome);
    this.waveDirector.reset();
    this.bossSystem.reset();

    this._elapsedSec = 0;
    this._lastSummary = null;
    this._draftOptions = [];
    this.ctx.elapsedSec = 0;
    this.ctx.xpComboStep = 0;
    this.ctx.xpComboTimer = 0;
    this.ctx.sparkPerkCooldown = 0;
    this.ctx.bossDefeated = false;

    // Reset map interactables
    this._interactables = buildMapInteractables(this._map);
    this.ctx.interactables = this._interactables;

    // Reset BossState
    Object.assign(this._boss, createInitialBoss());

    // Initialize Player from selected Class & Hub Gear
    const freshPlayer = createInitialPlayer(this._save, this._map);
    Object.assign(this._player, freshPlayer);

    const weaponGear = getGearDef(this._save.equippedGear.weapon);
    const startAutoWeaponId = weaponGear.autoWeaponId ?? 'arc_cleaver';
    this._player.weapons = [
      {
        weaponId: startAutoWeaponId,
        level: 1,
        evolutionId: null,
        cooldownTimer: 0,
        maxCooldown: 0.6,
        orbitAngle: 0,
        totalDamage: 0,
      },
    ];
    this._player.passives = [];
    this._player.traits = {};
    this._player.banishedIds = [];
    this._player.unbankedBlueprints = [];
    this._player.autoAimLocked = this._save.settings.autoAim;
    this._player.autoAttackEnabled = this._save.settings.autoAttack;

    const hubStats = computeHubGearStats(this._save);
    this.cachedShieldRegenSec = hubStats.shieldRegenSec;
    this._player.greedMultiplier = 1 + hubStats.satchelBonusPct;

    recalculatePlayerStats(this._player, this._save);
    this._player.hp = this._player.maxHp;
    this._player.shieldPips = this._player.maxShieldPips;
    this._player.dashCharges = this._player.maxDashCharges;
    this._player.dashRechargeTimer = 0;
    this.activeSpellSystem.syncSpellSlots(this._player, this._save);

    this._phase = 'running';
    this.waveDirector.startOpeningWave(this.ctx);
    this.syncMetrics(0);
  }

  step(dt: number, input: InputFrame): void {
    if (this._phase === 'hub') {
      this.stepCampHub(dt, input);
      return;
    }

    if (input.pausePressed) {
      if (this._phase === 'running') {
        this._phase = 'paused';
        return;
      } else if (this._phase === 'paused') {
        this._phase = 'running';
        return;
      }
    }

    if (this._phase !== 'running') {
      return;
    }

    const t0 = nowMs();
    this._elapsedSec += dt;
    this.ctx.elapsedSec = this._elapsedSec;
    this.ctx.godMode = this._godMode;

    // 1. Rebuild enemy SpatialHash (O(N), zero GC)
    this.rebuildEnemySpatialHash();

    // 2. Player Dash, Movement, Pylons, XP Gems & Shared Timers
    this.dashSystem.update(this.ctx, input, dt);
    const prevAutoAim = this._player.autoAimLocked;
    const prevAutoAttack = this._player.autoAttackEnabled;
    const leveledUp = updateMovementAndWorldTimers(
      this.ctx,
      input,
      dt,
      this.cachedShieldRegenSec,
    );
    if (
      this._player.autoAimLocked !== prevAutoAim ||
      this._player.autoAttackEnabled !== prevAutoAttack
    ) {
      this._save.settings.autoAim = this._player.autoAimLocked;
      this._save.settings.autoAttack = this._player.autoAttackEnabled;
      this.notifySaveChanged();
    }

    // 3. Resolve current-tick Aim (manual override or smart auto-target), then Active Spells & Auto-Weapons
    this.autoWeaponSystem.updateAim(this.ctx, input);
    this.activeSpellSystem.update(this.ctx, input, dt);
    this.autoWeaponSystem.update(this.ctx, input, dt, true);

    // 4. Projectiles, Hazards, Decoys
    updateProjectiles(this.ctx, dt);
    updateHazards(this.ctx, dt);
    updateDecoys(this.ctx, dt);

    // 5. Enemy AI & Boss AI
    this.enemyAISystem.update(this.ctx, dt);
    this.bossSystem.update(this.ctx, dt);

    // 6. Wave Director (waves, formations, elites, early portal, boss spawn)
    this.waveDirector.update(this.ctx, dt, () => {
      this.bossSystem.spawnBoss(this.ctx);
    });

    // 7. Telegraph timers decay
    this.updateTelegraphs(dt);

    // 8. Loot Collection + Extraction Pad & Risk Shrine
    const prevShards = this._player.unbankedShards;
    handleLootCollection(this._player, this.pools.lootDrops.items, dt, this.events);
    this.syncReleasedLootPoolSlots();
    if (this._player.classId === 'hex_broker' && this._player.unbankedShards !== prevShards) {
      recalculatePlayerStats(this._player, this._save);
    }

    const interRes = updateExtractionAndShrine(
      this._player,
      this._interactables,
      this._elapsedSec,
      this.waveDirector.earlyExtractionRemainingSec > 0,
      this.ctx.bossDefeated,
      dt,
      this.events,
    );

    if (interRes.shrineTriggered) {
      for (let i = 0; i < this._interactables.length; i++) {
        const inter = this._interactables[i]!;
        if (inter.kind === 'RISK_SHRINE') {
          this.waveDirector.triggerRiskShrineAmbush(this.ctx, inter.x, inter.y);
          break;
        }
      }
    }

    // 9. Terminal & Modal State Transitions
    if (interRes.extracted) {
      this.finishRun('extracted');
    } else if (this._player.hp <= 0) {
      this.finishRun('dead');
    } else if (leveledUp) {
      this._draftOptions = generateDraftOptions(this._player, this.rng, false);
      this._phase = 'level_up';
    }

    this.syncMetrics(nowMs() - t0);
  }

  setPaused(paused: boolean): void {
    if (paused && this._phase === 'running') {
      this._phase = 'paused';
    } else if (!paused && this._phase === 'paused') {
      this._phase = 'running';
    }
  }

  selectDraftOption(optionId: string): boolean {
    if (this._phase !== 'level_up') return false;
    const option = this._draftOptions.find((o) => o.id === optionId);
    if (!option) return false;

    const applied = applyDraftOption(this._player, option, this._save, this.events);
    if (!applied) return false;

    this._draftOptions = [];
    this._phase = 'running';
    return true;
  }

  rerollDraft(): boolean {
    if (this._phase !== 'level_up' || this._player.rerollsRemaining <= 0) return false;
    this._player.rerollsRemaining -= 1;
    this._draftOptions = generateDraftOptions(this._player, this.rng, false);
    return true;
  }

  banishDraftOption(optionId: string): boolean {
    if (this._phase !== 'level_up' || this._player.banishesRemaining <= 0) return false;
    const option = this._draftOptions.find((o) => o.id === optionId);
    if (
      !option ||
      option.kind === 'heal_shards' ||
      option.kind === 'evolution' ||
      option.isCapstone
    ) {
      return false;
    }

    this._player.banishesRemaining -= 1;
    if (!this._player.banishedIds.includes(option.targetId)) {
      this._player.banishedIds.push(option.targetId);
    }
    this._draftOptions = generateDraftOptions(this._player, this.rng, false);
    return true;
  }

  returnToHub(): void {
    this.enterCampHub();
  }

  toggleAutoAim(): void {
    this._player.autoAimLocked = !this._player.autoAimLocked;
    this._save.settings.autoAim = this._player.autoAimLocked;
    this.events.emit({
      type: 'callout',
      x: this._player.x,
      y: this._player.y - 34,
      text: this._player.autoAimLocked ? 'AUTO-AIM ON' : 'MANUAL AIM',
      color: this._player.autoAimLocked ? '#00F0FF' : '#FFE600',
      scale: 0.95,
    });
    this.notifySaveChanged();
  }

  toggleAutoAttack(): void {
    this._player.autoAttackEnabled = !this._player.autoAttackEnabled;
    this._save.settings.autoAttack = this._player.autoAttackEnabled;
    this.events.emit({
      type: 'callout',
      x: this._player.x,
      y: this._player.y - 46,
      text: this._player.autoAttackEnabled ? 'AUTO-ATTACK ON' : 'MANUAL FIRE',
      color: this._player.autoAttackEnabled ? '#00F5A0' : '#FFE600',
      scale: 0.95,
    });
    this.notifySaveChanged();
  }

  // =========================================================================
  // Hub & Meta Commands
  // =========================================================================

  selectClass(classId: string): boolean {
    const ok = applySelectClass(this._save, classId);
    if (ok) {
      this._player.classId = classId;
      // Ergonomic class weapon auto-pairing: Silver Archer <-> Silver Warbow, White Paladin <-> Ivory Greatsword
      if (
        classId === 'huntress_archer' &&
        this._save.ownedGear['silver_warbow'] &&
        this._save.equippedGear.weapon === 'arc_cleaver'
      ) {
        applyEquipGear(this._save, 'silver_warbow');
        this._player.equippedGear = { ...this._save.equippedGear };
      } else if (
        classId === 'vanguard' &&
        this._save.ownedGear['arc_cleaver'] &&
        this._save.equippedGear.weapon === 'silver_warbow'
      ) {
        applyEquipGear(this._save, 'arc_cleaver');
        this._player.equippedGear = { ...this._save.equippedGear };
      }
      this.refreshCampPlayerStatsInPlace();
      this.notifySaveChanged();
    }
    return ok;
  }

  selectBiome(biomeId: string): boolean {
    if (!isValidBiomeId(biomeId)) return false;
    if (this._save.selectedBiomeId === biomeId) return true;
    this._save.selectedBiomeId = biomeId;
    const biome = getRaidBiome(biomeId);
    this.events.emit({
      type: 'callout',
      x: this._player.x,
      y: this._player.y - 42,
      text: `RAID: ${biome.name.toUpperCase()}`,
      color: biome.accentColor,
      scale: 1.15,
    });
    this.notifySaveChanged();
    return true;
  }

  equipGear(gearId: string): boolean {
    const ok = applyEquipGear(this._save, gearId);
    if (ok) {
      this._player.equippedGear = { ...this._save.equippedGear };
      this.refreshCampPlayerStatsInPlace();
      this.notifySaveChanged();
    }
    return ok;
  }

  upgradeGear(gearId: string): boolean {
    const ok = applyUpgradeGear(this._save, gearId);
    if (ok) {
      this.refreshCampPlayerStatsInPlace();
      this.notifySaveChanged();
    }
    return ok;
  }

  craftBlueprint(gearId: string): boolean {
    const ok = applyCraftBlueprint(this._save, gearId);
    if (ok) {
      this.notifySaveChanged();
    }
    return ok;
  }

  updateSettings(patch: Partial<VisualSettings>): void {
    this._save.settings = { ...this._save.settings, ...patch };
    if (patch.autoAim !== undefined) {
      this._player.autoAimLocked = patch.autoAim;
    }
    if (patch.autoAttack !== undefined) {
      this._player.autoAttackEnabled = patch.autoAttack;
    }
    this.notifySaveChanged();
  }

  // =========================================================================
  // Debug Sandbox Controls
  // =========================================================================

  debugSpawnEnemies(count: number, role?: EnemyRole, explicitEnemyId?: string): void {
    if (this._phase !== 'running') return;
    this.waveDirector.spawnDebugEnemies(
      this.ctx,
      Math.max(1, Math.min(2000, count)),
      role,
      explicitEnemyId,
    );
    this.syncMetrics(this._metrics.simTickMs);
  }

  debugTriggerLevelUp(): void {
    if (this._phase !== 'running') return;
    this._player.level += 1;
    this._player.xp = 0;
    this._player.xpToNext = xpRequiredForLevel(this._player.level);
    this.events.emit({
      type: 'level_up',
      level: this._player.level,
      x: this._player.x,
      y: this._player.y,
    });
    this._draftOptions = generateDraftOptions(this._player, this.rng, false);
    this._phase = 'level_up';
  }

  debugOpenPortal(): void {
    if (this._phase !== 'running') return;
    this.waveDirector.openEarlyExtraction(this.ctx, 60);
  }

  debugSpawnBoss(): void {
    if (this._phase !== 'running') return;
    this.waveDirector.bossSpawned = true;
    this.bossSystem.spawnBoss(this.ctx);
  }

  debugUnlockAll(): void {
    for (const c of CLASSES) {
      if (!this._save.unlockedClasses.includes(c.id)) {
        this._save.unlockedClasses.push(c.id);
      }
    }
    for (const bp of ALL_M1_BLUEPRINTS) {
      if (!this._save.unlockedBlueprints.includes(bp)) {
        this._save.unlockedBlueprints.push(bp);
      }
    }
    for (const g of GEAR_ITEMS) {
      if (!this._save.ownedGear[g.id]) {
        this._save.ownedGear[g.id] = { level: 1 };
      }
    }
    this._save.shards += 500;
    this._save.bossCores += 3;
    this.notifySaveChanged();
  }

  debugGiveShards(amount: number, bossCores = 0): void {
    this._save.shards += Math.max(0, Math.floor(amount));
    this._save.bossCores += Math.max(0, Math.floor(bossCores));
    this.notifySaveChanged();
  }

  debugToggleGodMode(): boolean {
    this._godMode = !this._godMode;
    this.ctx.godMode = this._godMode;
    return this._godMode;
  }

  getGodMode(): boolean {
    return this._godMode;
  }

  // =========================================================================
  // Walkable Camp Hub Simulation (Halls of Torment Sanctuary)
  // =========================================================================

  private enterCampHub(): void {
    this._phase = 'hub';
    this._map = CAMP_MAP;
    this.ctx.map = CAMP_MAP;
    this._activeCampStation = null;
    this._campGateProgress = 0;
    this._elapsedSec = 0;
    this.ctx.elapsedSec = 0;
    this._draftOptions = [];

    this.pools.clearAll();
    this.spatialHash.clear();
    this.events.clear();
    this.dashSystem.reset();
    this.activeSpellSystem.reset();
    this.autoWeaponSystem.reset();
    this.enemyAISystem.reset();
    this.waveDirector.reset();
    this.bossSystem.reset();

    this._interactables = buildMapInteractables(CAMP_MAP);
    this.ctx.interactables = this._interactables;
    Object.assign(this._boss, createInitialBoss());
    this.ctx.bossDefeated = false;

    const freshPlayer = createInitialPlayer(this._save, CAMP_MAP);
    Object.assign(this._player, freshPlayer);
    this._player.facingAngle = 0;
    this._player.aimAngle = 0;
    this._player.weapons = [];
    this._player.passives = [];
    this._player.traits = {};
    this._player.banishedIds = [];
    this._player.unbankedBlueprints = [];
    this._player.autoAimLocked = this._save.settings.autoAim;
    this._player.autoAttackEnabled = this._save.settings.autoAttack;

    const hubStats = computeHubGearStats(this._save);
    this.cachedShieldRegenSec = hubStats.shieldRegenSec;
    this._player.greedMultiplier = 1 + hubStats.satchelBonusPct;

    recalculatePlayerStats(this._player, this._save);
    this._player.hp = this._player.maxHp;
    this._player.shieldPips = this._player.maxShieldPips;
    this._player.dashCharges = this._player.maxDashCharges;
    this._player.dashRechargeTimer = 0;
    this.activeSpellSystem.syncSpellSlots(this._player, this._save);
    this._player.spells.weapon.cooldownRemaining = 0;
    this._player.spells.offhand.cooldownRemaining = 0;
    this._player.spells.mount.cooldownRemaining = 0;

    this.syncMetrics(0);
  }

  private refreshCampPlayerStatsInPlace(): void {
    const hubStats = computeHubGearStats(this._save);
    this.cachedShieldRegenSec = hubStats.shieldRegenSec;
    recalculatePlayerStats(this._player, this._save);
    this.activeSpellSystem.syncSpellSlots(this._player, this._save);
    if (this._phase === 'hub') {
      this._player.hp = this._player.maxHp;
      this._player.shieldPips = this._player.maxShieldPips;
      this._player.dashCharges = this._player.maxDashCharges;
      this._player.dashRechargeTimer = 0;
      this._player.mountId = this._save.equippedGear.mount;
    }
  }

  private stepCampHub(dt: number, input: InputFrame): void {
    const t0 = nowMs();
    this._elapsedSec += dt;
    this.ctx.elapsedSec = this._elapsedSec;

    // Copy input into zero-GC scratch frame with Q/E combat spells suppressed so [E] cleanly interacts with stations
    const campInput = this.campInputScratch;
    campInput.moveX = input.moveX;
    campInput.moveY = input.moveY;
    campInput.aimWorldX = input.aimWorldX;
    campInput.aimWorldY = input.aimWorldY;
    campInput.aimDirX = input.aimDirX;
    campInput.aimDirY = input.aimDirY;
    campInput.hasManualAim = input.hasManualAim;
    campInput.dashDirX = input.dashDirX;
    campInput.dashDirY = input.dashDirY;
    campInput.hasDashAim = input.hasDashAim;
    campInput.autoAimLockToggle = false;
    campInput.autoAttackToggle = false;
    campInput.primaryFireHeld = false;
    campInput.dashPressed = input.dashPressed;
    campInput.weaponActivePressed = false;
    campInput.offhandActivePressed = false;
    campInput.mountActivePressed = input.mountActivePressed;
    campInput.pausePressed = false;
    campInput.debugTogglePressed = false;
    campInput.deviceType = input.deviceType;

    // 1. Cape Dash + Crisp Wall-Slide Movement + Warhorse Mount Surge (ZERO enemies/waves/combat!)
    this.dashSystem.update(this.ctx, campInput, dt);
    updateMovementAndWorldTimers(this.ctx, campInput, dt, this.cachedShieldRegenSec);
    this._player.aimAngle = this._player.facingAngle;
    this.activeSpellSystem.update(this.ctx, campInput, dt);

    // Keep Camp Sanctuary peaceful: clear any cape trail/decoy/needle combat entities immediately
    if (this.pools.projectiles.activeCount > 0) this.pools.projectiles.clear();
    if (this.pools.hazards.activeCount > 0) this.pools.hazards.clear();
    if (this.pools.decoys.activeCount > 0) this.pools.decoys.clear();

    // 2. Compute closest Camp Station within proximity radius
    let activeStation: CampStationKind | null = null;
    const stations = this._map.campStations;
    if (stations && stations.length > 0) {
      let bestDistSq = Infinity;
      const px = this._player.x;
      const py = this._player.y;
      for (let i = 0; i < stations.length; i++) {
        const st = stations[i]!;
        const dx = px - st.x;
        const dy = py - st.y;
        const d2 = dx * dx + dy * dy;
        if (d2 <= st.radius * st.radius && d2 < bestDistSq) {
          bestDistSq = d2;
          activeStation = st.kind;
        }
      }
    }
    this._activeCampStation = activeStation;

    // 3. North Citadel Raid Gate channel -> seamless raid transition!
    if (activeStation === 'raid_gate') {
      this._campGateProgress = Math.min(1, this._campGateProgress + dt / 0.85);
      if (this._campGateProgress >= 1) {
        this.startRun();
        return;
      }
    } else {
      this._campGateProgress = Math.max(0, this._campGateProgress - dt * 2.5);
    }

    this.syncMetrics(nowMs() - t0);
  }

  // =========================================================================
  // Internal Simulation Helpers
  // =========================================================================

  private rebuildEnemySpatialHash(): void {
    this.spatialHash.clear();
    const pool = this.pools.enemies;
    const items = pool.items;
    const active = pool.activeIndices;
    for (let k = 0; k < pool.activeCount; k++) {
      const slot = active[k]!;
      const e = items[slot]!;
      this.spatialHash.insert(slot, e.x, e.y);
    }
  }

  private updateTelegraphs(dt: number): void {
    const pool = this.pools.telegraphs;
    const items = pool.items;
    const active = pool.activeIndices;
    for (let k = pool.activeCount - 1; k >= 0; k--) {
      const slot = active[k]!;
      const t = items[slot]!;
      t.elapsed += dt;
      if (t.elapsed >= t.duration) {
        pool.releaseSlot(slot);
      }
    }
  }

  private syncReleasedLootPoolSlots(): void {
    const pool = this.pools.lootDrops;
    const items = pool.items;
    const active = pool.activeIndices;
    for (let k = pool.activeCount - 1; k >= 0; k--) {
      const slot = active[k]!;
      if (!items[slot]!.active) {
        pool.releaseSlot(slot);
      }
    }
  }

  private handleEnemyKilled(enemy: EnemyState, killerSourceId?: string): void {
    if (!enemy.active) return;

    const ex = enemy.x;
    const ey = enemy.y;
    const role = enemy.role;
    const defId = enemy.defId;
    const isElite = enemy.isElite;
    const isBoss = role === 'boss';
    const wasMarked = enemy.markedTimer > 0;
    const wasFragile = enemy.fragileTimer > 0;
    const enemyId = enemy.id;

    // Release enemy slot immediately so recursive AoE death effects never re-kill it
    this.pools.enemies.releaseById(enemyId);

    this._player.kills += 1;
    if (isElite && !isBoss) {
      this._player.elitesKilled += 1;
    }

    // Shave Mount Surge CD (-0.12s/kill)
    this.activeSpellSystem.onEnemyKillRefund(this._player);

    this.events.emit({
      type: 'kill',
      x: ex,
      y: ey,
      enemyId,
      enemyDefId: defId,
      role,
      isElite,
      isBoss,
      killerSourceId,
    });

    if (isBoss) {
      this.bossSystem.onBossDefeated(this.ctx, ex, ey);
      return;
    }

    // XP Gem & Extraction Loot Drops
    const def = getEnemyDef(defId);
    const xpVal = isElite ? Math.round(def.xpValue * 3.0) : def.xpValue;
    this.spawnXpGem(ex, ey, xpVal);

    if (isElite) {
      this.spawnLootDrop(ex - 16, ey, 'shard', 28);
      this.spawnLootDrop(ex + 16, ey, 'health_orb', 25);

      // Guaranteed unowned Blueprint drop from Elites
      for (const bp of ALL_M1_BLUEPRINTS) {
        if (
          !this._save.unlockedBlueprints.includes(bp) &&
          !this._player.unbankedBlueprints.includes(bp)
        ) {
          this.spawnLootDrop(ex, ey - 18, 'blueprint', 1, bp);
          break;
        }
      }
    } else if (this.rng.chance(def.shardDropChance)) {
      this.spawnLootDrop(ex, ey, 'shard', Math.max(1, def.shardDropAmount));
    }

    // Lv 5 Corrosive Bloom Evolution: enemies dying inside ink pools explode & splash mini-pool!
    if (killerSourceId === 'acid_ink_pool:bloom') {
      const bloomR = 95 * this._player.areaMult;
      const bloomDmg = Math.round(30 * this._player.damageMult);
      const count = this.spatialHash.queryRadius(ex, ey, bloomR + 24, this.ctx.queryBuf);
      const enemies = this.pools.enemies.items;
      for (let i = 0; i < count; i++) {
        const other = enemies[this.ctx.queryBuf[i]!]!;
        if (!other.active || other.hp <= 0) continue;
        const dx = other.x - ex;
        const dy = other.y - ey;
        const r = bloomR + other.radius;
        if (dx * dx + dy * dy <= r * r) {
          applyDamageToEnemy(this.ctx, other, bloomDmg, 'acid_ink_pool', {
            bypassShield: true,
            knockback: 140,
            kbFromX: ex,
            kbFromY: ey,
          });
        }
      }
      const mini = this.pools.hazards.acquire();
      if (mini) {
        mini.friendly = true;
        mini.kind = 'acid_pool';
        mini.sourceId = 'acid_ink_pool';
        mini.x = ex;
        mini.y = ey;
        mini.radius = 64 * this._player.areaMult;
        mini.damagePerSec = Math.round(24 * this._player.damageMult);
        mini.slowPct = 0.3;
        mini.pullStrength = 0;
        mini.life = 2.0;
        mini.maxLife = 2.0;
        mini.tickTimer = 0.1;
        mini.color = '#00F5A0';
      }
    }

    // Shatter Verdict Lv 5 Evolution (Transfixion): Fragile enemies erupt in a void blast on death!
    if (
      wasFragile &&
      killerSourceId !== 'transfixion_shatter' &&
      this._player.weapons.some((w) => w.evolutionId === 'shatter_verdict')
    ) {
      const blastR = 115 * this._player.areaMult;
      const blastDmg = Math.round(36 * this._player.damageMult);
      const count = this.spatialHash.queryRadius(ex, ey, blastR + 24, this.ctx.queryBuf);
      const enemies = this.pools.enemies.items;
      for (let i = 0; i < count; i++) {
        const other = enemies[this.ctx.queryBuf[i]!]!;
        if (!other.active || other.hp <= 0) continue;
        const dx = other.x - ex;
        const dy = other.y - ey;
        const r = blastR + other.radius;
        if (dx * dx + dy * dy <= r * r) {
          applyDamageToEnemy(this.ctx, other, blastDmg, 'transfixion_shatter', {
            bypassShield: true,
            knockback: 180,
            kbFromX: ex,
            kbFromY: ey,
          });
        }
      }
    }

    // Aegis Grimoire Lv 5 Mastery: Marked enemies shatter on death!
    if (
      wasMarked &&
      killerSourceId !== 'aegis_shatter' &&
      hasGearPerk(this._save, 'aegis_grimoire', 'aegis_deep_mark')
    ) {
      const count = this.spatialHash.queryRadius(ex, ey, 110, this.ctx.queryBuf);
      const enemies = this.pools.enemies.items;
      for (let i = 0; i < count; i++) {
        const other = enemies[this.ctx.queryBuf[i]!]!;
        if (!other.active || other.hp <= 0) continue;
        const dx = other.x - ex;
        const dy = other.y - ey;
        if (dx * dx + dy * dy <= 105 * 105) {
          applyDamageToEnemy(this.ctx, other, Math.round(28 * this._player.damageMult), 'aegis_shatter', {
            bypassShield: true,
            knockback: 160,
          });
        }
      }
    }
  }

  private spawnXpGem(x: number, y: number, value: number): void {
    const g = this.pools.xpGems.acquire();
    if (!g) return;
    g.x = x;
    g.y = y;
    g.prevX = x;
    g.prevY = y;
    g.vx = 0;
    g.vy = 0;
    g.value = Math.max(1, Math.round(value));
    g.tier = value >= 45 ? 3 : value >= 12 ? 2 : 1;
    g.magnetized = false;
    g.age = 0;
  }

  private spawnLootDrop(
    x: number,
    y: number,
    kind: LootDropKind,
    value: number,
    blueprintId?: string,
  ): void {
    const drop = this.pools.lootDrops.acquire();
    if (!drop) return;
    drop.kind = kind;
    drop.x = x;
    drop.y = y;
    drop.value = value;
    drop.blueprintId = blueprintId;
    drop.age = 0;
    drop.magnetized = false;

    this.events.emit({
      type: 'loot_drop',
      x,
      y,
      kind,
      amount: value,
      blueprintId,
    });
  }

  private finishRun(outcome: 'extracted' | 'dead'): void {
    this._phase = outcome;
    const summary = finalizeRunSummary(
      outcome,
      this._player,
      this._elapsedSec,
      this.waveDirector.currentWaveIndex,
      this.ctx.bossDefeated,
    );
    applyBankRunLoot(this._save, summary);
    this._lastSummary = summary;

    if (outcome === 'extracted') {
      this.events.emit({
        type: 'extract_success',
        shardsBanked: summary.shardsBanked,
        bossCoresBanked: summary.bossCoresBanked,
        blueprintsBanked: [...summary.blueprintsBanked],
        greedMultiplier: summary.greedMultiplier,
        bossDefeated: summary.bossDefeated,
      });
    } else {
      this.events.emit({
        type: 'player_death',
        x: this._player.x,
        y: this._player.y,
        shardsRetained: summary.shardsBanked,
        securedBlueprintId: summary.blueprintsBanked[0],
      });
    }

    this.notifySaveChanged();
  }

  private notifySaveChanged(): void {
    if (this.onSaveChanged) {
      this.onSaveChanged(this._save);
    }
  }

  private syncMetrics(simTickMs: number): void {
    this._metrics.activeEnemies = this.pools.enemies.activeCount;
    this._metrics.activeProjectiles = this.pools.projectiles.activeCount;
    this._metrics.activeGems = this.pools.xpGems.activeCount;
    this._metrics.activeLoot = this.pools.lootDrops.activeCount;
    this._metrics.activeHazards = this.pools.hazards.activeCount;
    this._metrics.activeTelegraphs = this.pools.telegraphs.activeCount;
    this._metrics.activeDecoys = this.pools.decoys.activeCount;
    this._metrics.simTickMs = simTickMs;
    this._metrics.spatialCellsUsed = this.spatialHash.cellsUsed;
  }
}
