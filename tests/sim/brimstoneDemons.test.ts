import { describe, expect, it } from 'vitest';
import {
  BOSS_BAILIFF,
  BOSS_MALAKOR,
  ENEMIES,
  getRaidBiome,
  LEVEL1_MAP,
  LEVEL2_BRIMSTONE_MAP,
  LEVEL2_FORMATIONS,
  LEVEL2_WAVES,
  RAID_BIOMES,
} from '@data/index';
import { FIXED_DT } from '@engine/GameLoop';
import { createEmptyInputFrame } from '@input/types';
import { createDefaultSave, migrateSave } from '@sim/meta/SaveSchema';
import { isPositionBlocked } from '@sim/spatial/MapCollision';
import { SimWorld } from '@sim/SimWorld';

describe('Biome 2: Brimstone Sanctum & Ground-Only Demon Horde', () => {
  it('defines Small, Big, and Huge ground-only Melee & Mage demons plus Arch-Demon Malakor', () => {
    const demons = ENEMIES.filter((e) => e.faction === 'demon');
    expect(demons.map((d) => d.id).sort()).toEqual([
      'demon_brute',
      'demon_cultist',
      'demon_imp',
      'demon_juggernaut',
      'demon_warlock',
    ]);

    // Must cover all 3 requested size tiers (small, big, huge) and both melee + mage
    const sizes = new Set(demons.map((d) => d.sizeTier));
    const styles = new Set(demons.map((d) => d.combatStyle));
    expect(sizes).toEqual(new Set(['small', 'big', 'huge']));
    expect(styles).toEqual(new Set(['melee', 'mage']));

    // Verify clear physical size progression across small < big < huge < boss
    const byId = new Map(demons.map((d) => [d.id, d]));
    expect(byId.get('demon_imp')!.radius).toBeLessThan(byId.get('demon_brute')!.radius);
    expect(byId.get('demon_cultist')!.radius).toBeLessThan(byId.get('demon_warlock')!.radius);
    expect(byId.get('demon_brute')!.radius).toBeLessThan(byId.get('demon_juggernaut')!.radius);
    expect(byId.get('demon_juggernaut')!.radius).toBeLessThan(BOSS_MALAKOR.radius);
  });

  it('validates LEVEL2_BRIMSTONE_MAP, LEVEL2_WAVES, LEVEL2_FORMATIONS and RAID_BIOMES integrity', () => {
    const enemyIds = new Set(ENEMIES.map((e) => e.id));

    expect(RAID_BIOMES).toHaveLength(2);
    expect(getRaidBiome('ashwood_citadel').map.id).toBe(LEVEL1_MAP.id);
    expect(getRaidBiome('brimstone_sanctum').map.id).toBe(LEVEL2_BRIMSTONE_MAP.id);

    expect(LEVEL2_BRIMSTONE_MAP.obstacles).toHaveLength(0);
    expect(LEVEL2_BRIMSTONE_MAP.groundTexture).toBe('./assets/ground_brimstone.jpg');
    expect(LEVEL2_BRIMSTONE_MAP.bossId).toBe(BOSS_MALAKOR.id);
    expect(
      isPositionBlocked(
        LEVEL2_BRIMSTONE_MAP.playerSpawn.x,
        LEVEL2_BRIMSTONE_MAP.playerSpawn.y,
        20,
        LEVEL2_BRIMSTONE_MAP,
      ),
    ).toBe(false);

    expect(LEVEL2_WAVES).toHaveLength(7);
    let earlyAt: number | null = null;
    let bossWaveStart: number | null = null;
    let peakCap = 0;
    for (let i = 0; i < LEVEL2_WAVES.length; i++) {
      const w = LEVEL2_WAVES[i]!;
      expect(w.index).toBe(i);
      peakCap = Math.max(peakCap, w.maxConcurrent);
      for (const entry of w.weights) {
        expect(enemyIds.has(entry.enemyId)).toBe(true);
      }
      if (w.opensEarlyExtractionAtSec !== undefined) earlyAt = w.opensEarlyExtractionAtSec;
      if (w.spawnsBossId) {
        expect(w.spawnsBossId).toBe(BOSS_MALAKOR.id);
        bossWaveStart = w.startSec;
      }
    }
    expect(earlyAt).toBe(300);
    expect(bossWaveStart).toBe(600);
    expect(peakCap).toBeGreaterThanOrEqual(500);

    expect(LEVEL2_FORMATIONS).toHaveLength(5);
    for (const fmt of LEVEL2_FORMATIONS) {
      for (const e of fmt.enemies) {
        expect(enemyIds.has(e.enemyId)).toBe(true);
      }
    }
  });

  it('migrates legacy saves cleanly and launches Brimstone Sanctum with Demon mobs & Arch-Demon Malakor', () => {
    const migrated = migrateSave({ shards: 50 });
    expect(migrated.selectedBiomeId).toBe('ashwood_citadel');

    const world = new SimWorld(createDefaultSave());
    expect(world.selectBiome('brimstone_sanctum')).toBe(true);
    expect(world.save.selectedBiomeId).toBe('brimstone_sanctum');

    world.startRun(4242);
    expect(world.phase).toBe('running');
    expect(world.map.id).toBe(LEVEL2_BRIMSTONE_MAP.id);
    expect(world.waveTitle).toBe('Brimstone Approach');

    // Opening pack spawns Brimstone Imps + Ember Cultist
    const activeOpening = world.enemies.filter((e) => e.active);
    expect(activeOpening.length).toBeGreaterThanOrEqual(6);
    expect(activeOpening.some((e) => e.defId === 'demon_imp')).toBe(true);
    expect(activeOpening.some((e) => e.defId === 'demon_cultist')).toBe(true);

    // Spawn all 5 Demon classes via debug helper & verify 0 errors over 30 ticks
    world.debugSpawnEnemies(5, 'charger');
    world.debugSpawnEnemies(5, 'sniper');
    world.debugSpawnEnemies(3, 'shielder');
    world.debugSpawnBoss();

    expect(world.boss.active).toBe(true);
    expect(world.boss.defId).toBe(BOSS_MALAKOR.id);
    expect(world.boss.name).toBe('MALAKOR');
    expect(world.boss.maxHp).toBe(BOSS_MALAKOR.maxHp);

    const activeIds = new Set(world.enemies.filter((e) => e.active).map((e) => e.defId));
    expect(activeIds.has('demon_imp')).toBe(true);
    expect(activeIds.has('demon_cultist')).toBe(true);
    expect(activeIds.has('demon_brute')).toBe(true);
    expect(activeIds.has('demon_warlock')).toBe(true);
    expect(activeIds.has('demon_juggernaut')).toBe(true);
    expect(activeIds.has(BOSS_MALAKOR.id)).toBe(true);

    const input = createEmptyInputFrame('kbm');
    for (let i = 0; i < 30; i++) {
      world.step(FIXED_DT, input);
    }
    expect(world.boss.active).toBe(true);

    // Switching back to Ashwood Citadel still spawns Undead + Lord Frankenstein cleanly
    world.startRun(101, 'ashwood_citadel');
    expect(world.map.id).toBe(LEVEL1_MAP.id);
    world.debugSpawnBoss();
    expect(world.boss.defId).toBe(BOSS_BAILIFF.id);
    expect(world.boss.name).toBe('FRANKENSTEIN');
  });
});
