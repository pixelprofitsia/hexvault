import type { GearSlot, RaidBiomeId } from '@data/schemas';

export const SAVE_VERSION = 1;

export interface VisualSettings {
  /** 0.1..1.0 player attack VFX opacity ceiling. */
  playerVfxOpacity: number;
  damageNumbers: 'all' | 'crits' | 'off';
  /** Disables heavy flash & chromatic aberration split when true. */
  reducedFlash: boolean;
  halftoneIntensity: 'full' | 'subtle' | 'off';
  screenShake: boolean;
  /** Optional chill/mobile assist: automatically casts off-cooldown Active Spells. */
  autoCastActives: boolean;
  /** Halls of Torment-style Auto-Aim toggle (true = smart target, false = cursor/stick aim). */
  autoAim: boolean;
  /** Halls of Torment-style Auto-Attack toggle (true = auto-fire, false = hold primary fire). */
  autoAttack: boolean;
  masterVolume: number;
  sfxVolume: number;
  muted: boolean;
}

export interface OwnedGearEntry {
  /** Capped Hub Forge level (1..5). */
  level: number;
}

export type OwnedGearRecord = Record<string, OwnedGearEntry>;

export interface BestRunStats {
  runsPlayed: number;
  extractionsCompleted: number;
  bossesDefeated: number;
  bestKills: number;
  bestShardsInRun: number;
  fastestBossSec: number | null;
}

export interface SaveState {
  version: number;
  shards: number;
  bossCores: number;
  unlockedClasses: string[];
  unlockedBlueprints: string[];
  ownedGear: OwnedGearRecord;
  selectedClassId: string;
  selectedBiomeId: RaidBiomeId;
  equippedGear: Record<GearSlot, string>;
  deedsCompleted: string[];
  bestRunStats: BestRunStats;
  settings: VisualSettings;
}

export const DEFAULT_EQUIPPED_GEAR: Readonly<Record<GearSlot, string>> = {
  weapon: 'arc_cleaver',
  offhand: 'aegis_grimoire',
  cape: 'slipstream_mantle',
  mount: 'volt_strider',
};

export function createDefaultSettings(): VisualSettings {
  return {
    playerVfxOpacity: 0.85,
    damageNumbers: 'all',
    reducedFlash: false,
    halftoneIntensity: 'full',
    screenShake: true,
    autoCastActives: false,
    autoAim: true,
    autoAttack: true,
    masterVolume: 0.8,
    sfxVolume: 0.85,
    muted: false,
  };
}

export function createDefaultSave(): SaveState {
  return {
    version: SAVE_VERSION,
    shards: 0,
    bossCores: 0,
    unlockedClasses: ['vanguard', 'huntress_archer', 'arc_smith'],
    unlockedBlueprints: [],
    ownedGear: {
      arc_cleaver: { level: 1 },
      silver_warbow: { level: 1 },
      aegis_grimoire: { level: 1 },
      slipstream_mantle: { level: 1 },
      volt_strider: { level: 1 },
    },
    selectedClassId: 'vanguard',
    selectedBiomeId: 'ashwood_citadel',
    equippedGear: { ...DEFAULT_EQUIPPED_GEAR },
    deedsCompleted: [],
    bestRunStats: {
      runsPlayed: 0,
      extractionsCompleted: 0,
      bossesDefeated: 0,
      bestKills: 0,
      bestShardsInRun: 0,
      fastestBossSec: null,
    },
    settings: createDefaultSettings(),
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function asNonNegInt(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.floor(val)) : fallback;
}

function asStringArray(val: unknown, fallback: string[]): string[] {
  if (!Array.isArray(val)) return [...fallback];
  const unique = new Set<string>();
  for (const item of val) {
    if (typeof item === 'string' && item.length > 0) unique.add(item);
  }
  return Array.from(unique);
}

/**
 * Safely migrates and sanitizes any persisted/unknown JSON value into a valid SaveState v1.
 */
export function migrateSave(raw: unknown): SaveState {
  const base = createDefaultSave();
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  const obj = raw as Record<string, unknown>;

  const unlockedClasses = asStringArray(obj.unlockedClasses, base.unlockedClasses);
  if (!unlockedClasses.includes('vanguard')) {
    unlockedClasses.unshift('vanguard');
  }
  if (!unlockedClasses.includes('huntress_archer')) {
    unlockedClasses.push('huntress_archer');
  }
  if (!unlockedClasses.includes('arc_smith')) {
    unlockedClasses.push('arc_smith');
  }

  const ownedGear: OwnedGearRecord = { ...base.ownedGear };
  if (obj.ownedGear && typeof obj.ownedGear === 'object') {
    for (const [gearId, entry] of Object.entries(obj.ownedGear as Record<string, unknown>)) {
      if (entry && typeof entry === 'object' && 'level' in entry) {
        const lvl = (entry as { level?: unknown }).level;
        if (typeof lvl === 'number' && Number.isFinite(lvl)) {
          ownedGear[gearId] = { level: clamp(Math.floor(lvl), 1, 5) };
        }
      }
    }
  }

  const equippedGear: Record<GearSlot, string> = { ...base.equippedGear };
  if (obj.equippedGear && typeof obj.equippedGear === 'object') {
    const rawEq = obj.equippedGear as Record<string, unknown>;
    const slots: GearSlot[] = ['weapon', 'offhand', 'cape', 'mount'];
    for (const slot of slots) {
      const candidate = rawEq[slot];
      if (typeof candidate === 'string' && ownedGear[candidate]) {
        equippedGear[slot] = candidate;
      }
    }
  }

  const rawSelectedClass = typeof obj.selectedClassId === 'string' ? obj.selectedClassId : base.selectedClassId;
  const selectedClassId = unlockedClasses.includes(rawSelectedClass) ? rawSelectedClass : 'vanguard';

  const selectedBiomeId: RaidBiomeId =
    obj.selectedBiomeId === 'brimstone_sanctum' ? 'brimstone_sanctum' : 'ashwood_citadel';

  const rawBest = (obj.bestRunStats && typeof obj.bestRunStats === 'object'
    ? obj.bestRunStats
    : {}) as Record<string, unknown>;

  const rawSettings = (obj.settings && typeof obj.settings === 'object'
    ? obj.settings
    : {}) as Record<string, unknown>;

  const damageNumbers =
    rawSettings.damageNumbers === 'all' ||
    rawSettings.damageNumbers === 'crits' ||
    rawSettings.damageNumbers === 'off'
      ? rawSettings.damageNumbers
      : base.settings.damageNumbers;

  const halftoneIntensity =
    rawSettings.halftoneIntensity === 'full' ||
    rawSettings.halftoneIntensity === 'subtle' ||
    rawSettings.halftoneIntensity === 'off'
      ? rawSettings.halftoneIntensity
      : base.settings.halftoneIntensity;

  return {
    version: SAVE_VERSION,
    shards: asNonNegInt(obj.shards, base.shards),
    bossCores: asNonNegInt(obj.bossCores, base.bossCores),
    unlockedClasses,
    unlockedBlueprints: asStringArray(obj.unlockedBlueprints, base.unlockedBlueprints),
    ownedGear,
    selectedClassId,
    selectedBiomeId,
    equippedGear,
    deedsCompleted: asStringArray(obj.deedsCompleted, base.deedsCompleted),
    bestRunStats: {
      runsPlayed: asNonNegInt(rawBest.runsPlayed, 0),
      extractionsCompleted: asNonNegInt(rawBest.extractionsCompleted, 0),
      bossesDefeated: asNonNegInt(rawBest.bossesDefeated, 0),
      bestKills: asNonNegInt(rawBest.bestKills, 0),
      bestShardsInRun: asNonNegInt(rawBest.bestShardsInRun, 0),
      fastestBossSec:
        typeof rawBest.fastestBossSec === 'number' && Number.isFinite(rawBest.fastestBossSec)
          ? Math.max(0, rawBest.fastestBossSec)
          : null,
    },
    settings: {
      playerVfxOpacity:
        typeof rawSettings.playerVfxOpacity === 'number' && Number.isFinite(rawSettings.playerVfxOpacity)
          ? clamp(rawSettings.playerVfxOpacity, 0.1, 1.0)
          : base.settings.playerVfxOpacity,
      damageNumbers,
      reducedFlash:
        typeof rawSettings.reducedFlash === 'boolean' ? rawSettings.reducedFlash : base.settings.reducedFlash,
      halftoneIntensity,
      screenShake:
        typeof rawSettings.screenShake === 'boolean' ? rawSettings.screenShake : base.settings.screenShake,
      autoCastActives:
        typeof rawSettings.autoCastActives === 'boolean'
          ? rawSettings.autoCastActives
          : base.settings.autoCastActives,
      autoAim:
        typeof rawSettings.autoAim === 'boolean' ? rawSettings.autoAim : base.settings.autoAim,
      autoAttack:
        typeof rawSettings.autoAttack === 'boolean'
          ? rawSettings.autoAttack
          : base.settings.autoAttack,
      masterVolume:
        typeof rawSettings.masterVolume === 'number' && Number.isFinite(rawSettings.masterVolume)
          ? clamp(rawSettings.masterVolume, 0, 1)
          : base.settings.masterVolume,
      sfxVolume:
        typeof rawSettings.sfxVolume === 'number' && Number.isFinite(rawSettings.sfxVolume)
          ? clamp(rawSettings.sfxVolume, 0, 1)
          : base.settings.sfxVolume,
      muted: typeof rawSettings.muted === 'boolean' ? rawSettings.muted : base.settings.muted,
    },
  };
}
