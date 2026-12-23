import type { BuildTag, CampStationKind, EnemyRole, GearSlot, RaidBiomeId } from '@data/schemas';
import { getTraitCategoryRanks } from '@data/traits';
import type { LoopMetrics } from '@engine/GameLoop';
import type { InputDeviceType } from '@input/types';
import { createDefaultSave, type SaveState, type VisualSettings } from '@sim/meta/SaveSchema';
import type {
  ActivePassiveSlotState,
  ActiveSpellSlotState,
  ActiveWeaponSlotState,
  DraftOption,
  ISimWorld,
  RunPhase,
  RunSummary,
} from '@sim/types';

export interface UiTelemetrySnapshot {
  fps: number;
  frameTimeMs: number;
  simTimeMs: number;
  renderTimeMs: number;
  activeEnemies: number;
  activeProjectiles: number;
  activeGems: number;
  drawCalls: number;
}

export interface UiPlayerSnapshot {
  hp: number;
  maxHp: number;
  shieldPips: number;
  maxShieldPips: number;
  level: number;
  xp: number;
  xpToNext: number;
  dashCharges: number;
  maxDashCharges: number;
  dashRechargeRatio: number;
  spells: {
    weapon: ActiveSpellSlotState;
    offhand: ActiveSpellSlotState;
    mount: ActiveSpellSlotState;
  };
  weapons: readonly ActiveWeaponSlotState[];
  passives: readonly ActivePassiveSlotState[];
  activeTagCounts: Record<BuildTag, number>;
  activeTagPerks: readonly string[];
  unbankedShards: number;
  unbankedBossCores: number;
  unbankedBlueprints: readonly string[];
  greedMultiplier: number;
  kills: number;
  elitesKilled: number;
  autoAimLocked: boolean;
  autoAttackEnabled: boolean;
  multistrikeChance: number;
  forcePierceBonus: number;
  traitRanks: Record<string, number>;
  weaponProficiencyRanks: number;
  stanceRanks: number;
  dedicationRanks: number;
  rerollsRemaining: number;
  banishesRemaining: number;
  classId: string;
  equippedGear: Record<GearSlot, string>;
}

export interface UiBossSnapshot {
  active: boolean;
  name: string;
  subtitle: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
}

export interface UiSnapshot {
  phase: RunPhase;
  biomeId: RaidBiomeId;
  biomeName: string;
  elapsedSec: number;
  waveIndex: number;
  waveNumber: number;
  waveTitle: string;
  totalWaves: number;
  extractionOpen: boolean;
  earlyExtractionRemainingSec: number;
  extractionProgress: number;
  bossDefeated: boolean;
  activeCampStation: CampStationKind | null;
  campGateProgress: number;
  player: UiPlayerSnapshot;
  boss: UiBossSnapshot;
  draftOptions: readonly DraftOption[];
  summary: RunSummary | null;
  save: SaveState;
  deviceType: InputDeviceType;
  debugOpen: boolean;
  godMode: boolean;
  telemetry: UiTelemetrySnapshot;
}

export type UiIntent =
  | { type: 'select_class'; classId: string }
  | { type: 'select_biome'; biomeId: RaidBiomeId }
  | { type: 'equip_gear'; gearId: string }
  | { type: 'upgrade_gear'; gearId: string }
  | { type: 'craft_blueprint'; gearId: string }
  | { type: 'deploy_run'; seed?: number; biomeId?: RaidBiomeId }
  | { type: 'pick_draft'; optionId: string }
  | { type: 'reroll_draft' }
  | { type: 'banish_draft'; optionId: string }
  | { type: 'toggle_pause' }
  | { type: 'return_hub' }
  | { type: 'redeploy' }
  | { type: 'update_settings'; patch: Partial<VisualSettings> }
  | { type: 'toggle_auto_aim' }
  | { type: 'toggle_auto_attack' }
  | { type: 'debug_spawn_enemies'; count: number; role?: EnemyRole }
  | { type: 'debug_trigger_levelup' }
  | { type: 'debug_open_portal' }
  | { type: 'debug_spawn_boss' }
  | { type: 'debug_unlock_all' }
  | { type: 'debug_give_shards'; amount: number; bossCores?: number }
  | { type: 'debug_toggle_godmode' }
  | { type: 'debug_toggle_hud' };

export type UiSnapshotListener = () => void;
export type UiIntentHandler = (intent: UiIntent) => void;

export interface UiPublishExtras {
  loopMetrics?: Readonly<LoopMetrics>;
  drawCalls?: number;
  deviceType?: InputDeviceType;
  debugOpen?: boolean;
  nowMs?: number;
}

function createInitialSnapshot(initialSave: SaveState = createDefaultSave()): UiSnapshot {
  const emptySpell = (slot: 'weapon' | 'offhand' | 'mount'): ActiveSpellSlotState => ({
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
    phase: 'hub',
    biomeId: initialSave.selectedBiomeId,
    biomeName:
      initialSave.selectedBiomeId === 'brimstone_sanctum'
        ? 'Brimstone Sanctum'
        : 'Ashwood Citadel',
    elapsedSec: 0,
    waveIndex: 0,
    waveNumber: 1,
    waveTitle: '',
    totalWaves: 6,
    extractionOpen: false,
    earlyExtractionRemainingSec: 0,
    extractionProgress: 0,
    bossDefeated: false,
    activeCampStation: null,
    campGateProgress: 0,
    player: {
      hp: 100,
      maxHp: 100,
      shieldPips: 0,
      maxShieldPips: 0,
      level: 1,
      xp: 0,
      xpToNext: 10,
      dashCharges: 2,
      maxDashCharges: 2,
      dashRechargeRatio: 1,
      spells: {
        weapon: emptySpell('weapon'),
        offhand: emptySpell('offhand'),
        mount: emptySpell('mount'),
      },
      weapons: [],
      passives: [],
      activeTagCounts: { kinetic: 0, spark: 0, void: 0, pyro: 0 },
      activeTagPerks: [],
      unbankedShards: 0,
      unbankedBossCores: 0,
      unbankedBlueprints: [],
      greedMultiplier: 1,
      kills: 0,
      elitesKilled: 0,
      autoAimLocked: initialSave.settings.autoAim,
      autoAttackEnabled: initialSave.settings.autoAttack,
      multistrikeChance: 0,
      forcePierceBonus: 0,
      traitRanks: {},
      weaponProficiencyRanks: 0,
      stanceRanks: 0,
      dedicationRanks: 0,
      rerollsRemaining: 2,
      banishesRemaining: 1,
      classId: initialSave.selectedClassId,
      equippedGear: { ...initialSave.equippedGear },
    },
    boss: {
      active: false,
      name: '',
      subtitle: '',
      hp: 0,
      maxHp: 1,
      phase: 1,
    },
    draftOptions: [],
    summary: null,
    save: initialSave,
    deviceType: 'kbm',
    debugOpen: false,
    godMode: false,
    telemetry: {
      fps: 60,
      frameTimeMs: 16.67,
      simTimeMs: 0,
      renderTimeMs: 0,
      activeEnemies: 0,
      activeProjectiles: 0,
      activeGems: 0,
      drawCalls: 0,
    },
  };
}

function cloneSave(save: Readonly<SaveState>): SaveState {
  const ownedGear: SaveState['ownedGear'] = {};
  for (const [k, v] of Object.entries(save.ownedGear)) {
    ownedGear[k] = { level: v.level };
  }
  return {
    version: save.version,
    shards: save.shards,
    bossCores: save.bossCores,
    unlockedClasses: [...save.unlockedClasses],
    unlockedBlueprints: [...save.unlockedBlueprints],
    ownedGear,
    selectedClassId: save.selectedClassId,
    selectedBiomeId: save.selectedBiomeId,
    equippedGear: { ...save.equippedGear },
    deedsCompleted: [...save.deedsCompleted],
    bestRunStats: { ...save.bestRunStats },
    settings: { ...save.settings },
  };
}

/**
 * Throttled (12 Hz) + instant-on-state-change bridge between the 60 Hz sim and React UI.
 * Compatible directly with React `useSyncExternalStore(bridge.subscribe, bridge.getSnapshot)`.
 */
export class UiBridge {
  public static readonly PUBLISH_HZ = 12;
  public static readonly MIN_INTERVAL_MS = 1000 / UiBridge.PUBLISH_HZ;

  private snapshot: UiSnapshot;
  private lastPublishMs = -Infinity;
  private lastPhase: RunPhase = 'hub';
  private lastDraftCount = 0;
  private lastWaveIndex = -1;
  private lastLevel = 1;
  private lastBossActive = false;
  private lastExtractionOpen = false;
  private lastCampStation: CampStationKind | null = null;
  private lastBiomeId: RaidBiomeId = 'ashwood_citadel';
  private lastAutoAimLocked = true;
  private lastAutoAttackEnabled = true;
  private lastDebugOpen = false;
  private lastDeviceType: InputDeviceType = 'kbm';

  private readonly listeners = new Set<UiSnapshotListener>();
  private readonly intentHandlers = new Set<UiIntentHandler>();

  constructor(initialSave?: SaveState) {
    this.snapshot = createInitialSnapshot(initialSave);
  }

  /** React-compatible subscribe method (bound arrow for direct passing to useSyncExternalStore). */
  public readonly subscribe = (listener: UiSnapshotListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** React-compatible snapshot getter (bound arrow for direct passing to useSyncExternalStore). */
  public readonly getSnapshot = (): UiSnapshot => {
    return this.snapshot;
  };

  /** Dispatches a typed user intent from React UI to the game controller/sim. */
  dispatch(intent: UiIntent): void {
    for (const handler of this.intentHandlers) {
      handler(intent);
    }
  }

  /** Registers a handler for incoming UI intents. Returns an unsubscribe function. */
  onIntent(handler: UiIntentHandler): () => void {
    this.intentHandlers.add(handler);
    return () => {
      this.intentHandlers.delete(handler);
    };
  }

  /**
   * Publishes a fresh immutable snapshot from `world` if either:
   * - `force` is true, OR
   * - A modal/phase/wave/level/boss/portal/debug/device transition occurred, OR
   * - At least `MIN_INTERVAL_MS` (~83.3 ms, 12 Hz) has elapsed since the previous publish.
   */
  publishFromWorld(world: ISimWorld, extras: UiPublishExtras = {}, force = false): boolean {
    const now =
      extras.nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const deviceType = extras.deviceType ?? this.snapshot.deviceType;
    const debugOpen = extras.debugOpen ?? this.snapshot.debugOpen;

    const activeBiomeId: RaidBiomeId = world.map.isCamp
      ? world.save.selectedBiomeId
      : (world.map.biomeId ?? world.save.selectedBiomeId);

    const structuralChange =
      force ||
      world.phase !== this.lastPhase ||
      activeBiomeId !== this.lastBiomeId ||
      world.draftOptions.length !== this.lastDraftCount ||
      world.waveIndex !== this.lastWaveIndex ||
      world.player.level !== this.lastLevel ||
      world.boss.active !== this.lastBossActive ||
      world.extractionOpen !== this.lastExtractionOpen ||
      world.activeCampStation !== this.lastCampStation ||
      world.player.autoAimLocked !== this.lastAutoAimLocked ||
      world.player.autoAttackEnabled !== this.lastAutoAttackEnabled ||
      debugOpen !== this.lastDebugOpen ||
      deviceType !== this.lastDeviceType;

    if (!structuralChange) {
      if (world.phase !== 'running' && world.phase !== 'hub' && !debugOpen) {
        return false;
      }
      if (now - this.lastPublishMs < UiBridge.MIN_INTERVAL_MS) {
        return false;
      }
    }

    this.lastPublishMs = now;
    this.lastPhase = world.phase;
    this.lastDraftCount = world.draftOptions.length;
    this.lastWaveIndex = world.waveIndex;
    this.lastLevel = world.player.level;
    this.lastBossActive = world.boss.active;
    this.lastExtractionOpen = world.extractionOpen;
    this.lastCampStation = world.activeCampStation;
    this.lastBiomeId = activeBiomeId;
    this.lastAutoAimLocked = world.player.autoAimLocked;
    this.lastAutoAttackEnabled = world.player.autoAttackEnabled;
    this.lastDebugOpen = debugOpen;
    this.lastDeviceType = deviceType;

    const p = world.player;
    let extractionProgress = 0;
    for (let i = 0; i < world.interactables.length; i++) {
      const inter = world.interactables[i]!;
      if (inter.kind === 'EXTRACTION_PAD') {
        extractionProgress = inter.progress;
        break;
      }
    }

    const dashRechargeRatio =
      p.dashCharges >= p.maxDashCharges
        ? 1
        : p.dashRechargeDuration > 0
          ? Math.max(0, Math.min(1, 1 - p.dashRechargeTimer / p.dashRechargeDuration))
          : 1;

    const loopMetrics = extras.loopMetrics;
    const catRanks = getTraitCategoryRanks(p.traits);

    this.snapshot = {
      phase: world.phase,
      biomeId: activeBiomeId,
      biomeName:
        activeBiomeId === 'brimstone_sanctum' ? 'Brimstone Sanctum' : 'Ashwood Citadel',
      elapsedSec: world.elapsedSec,
      waveIndex: world.waveIndex,
      waveNumber: world.waveIndex + 1,
      waveTitle: world.waveTitle,
      totalWaves: world.totalWaves,
      extractionOpen: world.extractionOpen,
      earlyExtractionRemainingSec: world.earlyExtractionRemainingSec,
      extractionProgress,
      bossDefeated: world.bossDefeated,
      activeCampStation: world.activeCampStation,
      campGateProgress: world.campGateProgress,
      player: {
        hp: p.hp,
        maxHp: p.maxHp,
        shieldPips: p.shieldPips,
        maxShieldPips: p.maxShieldPips,
        level: p.level,
        xp: p.xp,
        xpToNext: p.xpToNext,
        dashCharges: p.dashCharges,
        maxDashCharges: p.maxDashCharges,
        dashRechargeRatio,
        spells: {
          weapon: { ...p.spells.weapon },
          offhand: { ...p.spells.offhand },
          mount: { ...p.spells.mount },
        },
        weapons: p.weapons.map((w) => ({ ...w })),
        passives: p.passives.map((ps) => ({ ...ps })),
        activeTagCounts: { ...p.activeTagCounts },
        activeTagPerks: [...p.activeTagPerks],
        unbankedShards: p.unbankedShards,
        unbankedBossCores: p.unbankedBossCores,
        unbankedBlueprints: [...p.unbankedBlueprints],
        greedMultiplier: p.greedMultiplier,
        kills: p.kills,
        elitesKilled: p.elitesKilled,
        autoAimLocked: p.autoAimLocked,
        autoAttackEnabled: p.autoAttackEnabled,
        multistrikeChance: p.multistrikeChance,
        forcePierceBonus: p.forcePierceBonus,
        traitRanks: { ...p.traits },
        weaponProficiencyRanks: catRanks.weapon_proficiency,
        stanceRanks: catRanks.proficient_stance,
        dedicationRanks: catRanks.dedication,
        rerollsRemaining: p.rerollsRemaining,
        banishesRemaining: p.banishesRemaining,
        classId: p.classId,
        equippedGear: { ...p.equippedGear },
      },
      boss: {
        active: world.boss.active,
        name: world.boss.name,
        subtitle: world.boss.subtitle,
        hp: world.boss.hp,
        maxHp: world.boss.maxHp,
        phase: world.boss.phase,
      },
      draftOptions: world.draftOptions.map((opt) => ({ ...opt, tags: [...opt.tags] })),
      summary: world.lastSummary
        ? {
            ...world.lastSummary,
            blueprintsBanked: [...world.lastSummary.blueprintsBanked],
            newlyUnlockedDeeds: [...world.lastSummary.newlyUnlockedDeeds],
          }
        : null,
      save: cloneSave(world.save),
      deviceType,
      debugOpen,
      godMode: world.getGodMode(),
      telemetry: {
        fps: loopMetrics?.fps ?? 60,
        frameTimeMs: loopMetrics?.frameTimeMs ?? 16.67,
        simTimeMs: loopMetrics?.simTimeMs ?? world.metrics.simTickMs,
        renderTimeMs: loopMetrics?.renderTimeMs ?? 0,
        activeEnemies: world.metrics.activeEnemies,
        activeProjectiles: world.metrics.activeProjectiles,
        activeGems: world.metrics.activeGems,
        drawCalls: extras.drawCalls ?? 0,
      },
    };

    for (const listener of this.listeners) {
      listener();
    }
    return true;
  }
}
