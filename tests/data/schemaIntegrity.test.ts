import { describe, expect, it } from 'vitest';
import {
  AUTO_WEAPONS,
  BOSS_BAILIFF,
  CAMP_MAP,
  CLASSES,
  DEEDS,
  ENEMIES,
  GEAR_ITEMS,
  LEVEL1_FORMATIONS,
  LEVEL1_MAP,
  LEVEL1_WAVES,
  PASSIVES,
  TAG_PERKS,
} from '@data/index';
import type { GearSlot } from '@data/schemas';
import { createDefaultSave, DEFAULT_EQUIPPED_GEAR } from '@sim/meta/SaveSchema';
import { isPositionBlocked } from '@sim/spatial/MapCollision';

function expectUniqueIds(items: readonly { id: string }[], label: string): Set<string> {
  const seen = new Set<string>();
  for (const item of items) {
    expect(item.id.length, `${label} has empty id`).toBeGreaterThan(0);
    expect(seen.has(item.id), `${label} has duplicate id "${item.id}"`).toBe(false);
    seen.add(item.id);
  }
  return seen;
}

describe('HEXVAULT Data Schema & Cross-Reference Integrity', () => {
  it('ensures every catalog has unique non-empty IDs', () => {
    expectUniqueIds(CLASSES, 'CLASSES');
    expectUniqueIds(GEAR_ITEMS, 'GEAR_ITEMS');
    expectUniqueIds(AUTO_WEAPONS, 'AUTO_WEAPONS');
    expectUniqueIds(PASSIVES, 'PASSIVES');
    expectUniqueIds(TAG_PERKS, 'TAG_PERKS');
    expectUniqueIds(DEEDS, 'DEEDS');
    expectUniqueIds(ENEMIES, 'ENEMIES');
    expectUniqueIds(LEVEL1_FORMATIONS, 'LEVEL1_FORMATIONS');
    expectUniqueIds(LEVEL1_MAP.zones, 'LEVEL1_MAP.zones');
    expectUniqueIds(LEVEL1_MAP.obstacles, 'LEVEL1_MAP.obstacles');
    expectUniqueIds(LEVEL1_MAP.interactables, 'LEVEL1_MAP.interactables');
    expectUniqueIds(CAMP_MAP.zones, 'CAMP_MAP.zones');
    expectUniqueIds(CAMP_MAP.campStations ?? [], 'CAMP_MAP.campStations');
  });

  it('validates DEFAULT_EQUIPPED_GEAR and createDefaultSave() against Gear & Class tables', () => {
    const gearById = new Map(GEAR_ITEMS.map((g) => [g.id, g]));
    const classIds = new Set(CLASSES.map((c) => c.id));
    const slots: GearSlot[] = ['weapon', 'offhand', 'cape', 'mount'];

    for (const slot of slots) {
      const id = DEFAULT_EQUIPPED_GEAR[slot];
      const def = gearById.get(id);
      expect(def, `DEFAULT_EQUIPPED_GEAR.${slot} "${id}" missing from GEAR_ITEMS`).toBeDefined();
      expect(def!.slot).toBe(slot);
      expect(def!.starter).toBe(true);
    }

    const defaultSave = createDefaultSave();
    expect(classIds.has(defaultSave.selectedClassId)).toBe(true);
    for (const cid of defaultSave.unlockedClasses) {
      expect(classIds.has(cid)).toBe(true);
    }
    for (const slot of slots) {
      const equippedId = defaultSave.equippedGear[slot];
      expect(defaultSave.ownedGear[equippedId]).toBeDefined();
      expect(defaultSave.ownedGear[equippedId]!.level).toBeGreaterThanOrEqual(1);
      expect(defaultSave.ownedGear[equippedId]!.level).toBeLessThanOrEqual(5);
    }
  });

  it('validates Classes, Gear items, Auto-Weapons, Evolutions, Passives, and Deeds', () => {
    const gearById = new Map(GEAR_ITEMS.map((g) => [g.id, g]));
    const weaponById = new Map(AUTO_WEAPONS.map((w) => [w.id, w]));
    const deedIds = new Set(DEEDS.map((d) => d.id));
    const classIds = new Set(CLASSES.map((c) => c.id));

    // Classes
    for (const cls of CLASSES) {
      if (cls.unlockDeedId) {
        expect(deedIds.has(cls.unlockDeedId), `Class ${cls.id} unlockDeedId missing`).toBe(true);
      }
      const slots: GearSlot[] = ['weapon', 'offhand', 'cape', 'mount'];
      for (const slot of slots) {
        const gearId = cls.startingLoadout[slot];
        const gear = gearById.get(gearId);
        expect(gear, `Class ${cls.id} startingLoadout.${slot} "${gearId}" missing`).toBeDefined();
        expect(gear!.slot).toBe(slot);
      }
    }

    // Gear items (2 per slot in M1, 5 upgrade tiers, proper activeSpell / dashHook / autoWeaponId)
    for (const slot of ['weapon', 'offhand', 'cape', 'mount'] as GearSlot[]) {
      const itemsInSlot = GEAR_ITEMS.filter((g) => g.slot === slot);
      expect(itemsInSlot.length).toBeGreaterThanOrEqual(2);
      expect(itemsInSlot.some((g) => g.starter)).toBe(true);
    }

    for (const item of GEAR_ITEMS) {
      expect(item.upgradeTiers).toHaveLength(5);
      for (let i = 0; i < 5; i++) {
        expect(item.upgradeTiers[i]!.level).toBe(i + 1);
      }

      if (item.slot === 'weapon') {
        expect(item.autoWeaponId).toBeDefined();
        expect(weaponById.has(item.autoWeaponId!)).toBe(true);
      }

      if (item.slot === 'cape') {
        expect(item.dashHook).toBeDefined();
        expect(item.activeSpell).toBeUndefined();
      } else {
        expect(item.activeSpell).toBeDefined();
        expect(item.activeSpell!.slotSource).toBe(item.slot);
        expect(item.activeSpell!.cooldownSec).toBeGreaterThan(0);
      }

      if (!item.starter) {
        expect(item.craftCost).toBeDefined();
        expect(item.craftCost!.shards).toBeGreaterThan(0);
        expect(item.craftCost!.blueprintId.length).toBeGreaterThan(0);
      }
    }

    // Auto-weapons & Lv 5 Branching Evolutions
    const evoIds = new Set<string>();
    for (const weapon of AUTO_WEAPONS) {
      expect(weapon.levels).toHaveLength(4);
      for (let i = 0; i < 4; i++) {
        expect(weapon.levels[i]!.level).toBe(i + 1);
      }
      expect(weapon.evolutions).toHaveLength(2);
      expect(weapon.evolutions[0].branch).toBe('A');
      expect(weapon.evolutions[1].branch).toBe('B');
      for (const evo of weapon.evolutions) {
        expect(evoIds.has(evo.id)).toBe(false);
        evoIds.add(evo.id);
      }
    }

    // Deeds rewards
    for (const deed of DEEDS) {
      if (deed.rewardType === 'class') {
        expect(deed.rewardId && classIds.has(deed.rewardId)).toBe(true);
      }
    }

    expect(PASSIVES.length).toBeGreaterThanOrEqual(5);
    expect(TAG_PERKS.length).toBeGreaterThanOrEqual(3);
  });

  it('validates Enemies, Boss, Waves, Formations, and Level 1 Map integrity', () => {
    const enemyIds = new Set(ENEMIES.map((e) => e.id));

    expect(LEVEL1_MAP.bossId).toBe(BOSS_BAILIFF.id);
    expect(BOSS_BAILIFF.phase2ThresholdRatio).toBeGreaterThan(0);
    expect(BOSS_BAILIFF.phase2ThresholdRatio).toBeLessThan(1);
    expect(BOSS_BAILIFF.patterns.length).toBeGreaterThanOrEqual(4);

    // Waves timeline & enemy references (10-minute Halls-of-Torment curve)
    expect(LEVEL1_WAVES).toHaveLength(7);
    let prevStart = -1;
    let earlyExtractionAt: number | null = null;
    let bossWaveStart: number | null = null;
    let peakMaxConcurrent = 0;
    for (let i = 0; i < LEVEL1_WAVES.length; i++) {
      const wave = LEVEL1_WAVES[i]!;
      expect(wave.index).toBe(i);
      expect(wave.startSec).toBeGreaterThan(prevStart);
      expect(wave.endSec).toBeGreaterThan(wave.startSec);
      prevStart = wave.startSec;
      peakMaxConcurrent = Math.max(peakMaxConcurrent, wave.maxConcurrent);

      for (const w of wave.weights) {
        expect(enemyIds.has(w.enemyId), `Wave ${i} references unknown enemy "${w.enemyId}"`).toBe(
          true,
        );
        expect(w.weight).toBeGreaterThan(0);
      }

      if (wave.eliteSpawns) {
        for (const elite of wave.eliteSpawns) {
          expect(enemyIds.has(elite.enemyId)).toBe(true);
        }
      }

      if (wave.opensEarlyExtractionAtSec !== undefined) {
        earlyExtractionAt = wave.opensEarlyExtractionAtSec;
      }
      if (wave.spawnsBossId) {
        expect(wave.spawnsBossId).toBe(BOSS_BAILIFF.id);
        bossWaveStart = wave.startSec;
      }
    }
    expect(earlyExtractionAt).toBe(300);
    expect(bossWaveStart).toBe(600);
    expect(peakMaxConcurrent).toBeGreaterThanOrEqual(500);

    // 5 Choreographed HoT Formations
    expect(LEVEL1_FORMATIONS).toHaveLength(5);
    for (const form of LEVEL1_FORMATIONS) {
      expect(form.warningSec).toBeGreaterThanOrEqual(0.5);
      for (const entry of form.enemies) {
        expect(enemyIds.has(entry.enemyId)).toBe(true);
        expect(entry.count).toBeGreaterThan(0);
      }
    }

    // 100% Flat Open Painted Ground Maps (ZERO protruding obstacles!)
    expect(LEVEL1_MAP.zones.length).toBeGreaterThanOrEqual(5);
    expect(LEVEL1_MAP.obstacles.length).toBe(0);
    expect(CAMP_MAP.obstacles.length).toBe(0);
    expect(CAMP_MAP.isCamp).toBe(true);
    expect(CAMP_MAP.campStations?.length).toBe(4);
    expect(
      isPositionBlocked(CAMP_MAP.playerSpawn.x, CAMP_MAP.playerSpawn.y, 20, CAMP_MAP),
    ).toBe(false);

    expect(LEVEL1_MAP.interactables.some((i) => i.kind === 'EXTRACTION_PAD')).toBe(true);
    expect(LEVEL1_MAP.interactables.some((i) => i.kind === 'RISK_SHRINE')).toBe(true);
    expect(
      LEVEL1_MAP.interactables.filter((i) => i.kind === 'EXPLOSIVE_PYLON').length,
    ).toBeGreaterThanOrEqual(4);

    // Player spawn must be unobstructed
    expect(
      isPositionBlocked(LEVEL1_MAP.playerSpawn.x, LEVEL1_MAP.playerSpawn.y, 20, LEVEL1_MAP),
    ).toBe(false);

    // All zone spawn points must be inside map bounds
    for (const zone of LEVEL1_MAP.zones) {
      expect(zone.spawnPoints.length).toBeGreaterThan(0);
      for (const sp of zone.spawnPoints) {
        expect(sp.x).toBeGreaterThanOrEqual(LEVEL1_MAP.perimeterInset);
        expect(sp.x).toBeLessThanOrEqual(LEVEL1_MAP.width - LEVEL1_MAP.perimeterInset);
        expect(sp.y).toBeGreaterThanOrEqual(LEVEL1_MAP.perimeterInset);
        expect(sp.y).toBeLessThanOrEqual(LEVEL1_MAP.height - LEVEL1_MAP.perimeterInset);
      }
    }
  });
});
