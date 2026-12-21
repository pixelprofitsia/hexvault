import { describe, expect, it } from 'vitest';
import { DEEDS } from '@data/index';
import { FIXED_DT } from '@engine/GameLoop';
import { createEmptyInputFrame } from '@input/types';
import { createDefaultSave, type SaveState } from '@sim/meta/SaveSchema';
import { EntityPools } from '@sim/pool/EntityPools';
import { coalesceXpGems, MAX_ACTIVE_GROUND_GEMS } from '@sim/pool/GemMerger';
import { SimWorld } from '@sim/SimWorld';

function advance(world: SimWorld, seconds: number): void {
  const ticks = Math.ceil(seconds / FIXED_DT);
  const input = createEmptyInputFrame('kbm');
  for (let i = 0; i < ticks; i++) {
    if (world.phase === 'level_up') {
      const opt = world.draftOptions[0];
      if (opt) world.selectDraftOption(opt.id);
    }
    if (world.phase !== 'running') break;
    world.step(FIXED_DT, input);
    world.events.drain();
  }
}

describe('Extraction Loop, Boss Rewards, Death Emergency Tether, Hub Forge & GemMerger', () => {
  it('banks 100% of satchel shards & blueprints on Early Extraction and unlocks deed_first_extract', () => {
    let persisted: SaveState | null = null;
    const world = new SimWorld(createDefaultSave(), (s) => {
      persisted = s;
    });
    world.debugToggleGodMode();
    world.startRun(501);

    // Move onto Central Extraction Pad & seed unbanked loot
    const pad = world.interactables.find((i) => i.kind === 'EXTRACTION_PAD')!;
    const playerMut = world.player as {
      x: number;
      y: number;
      unbankedShards: number;
      unbankedBlueprints: string[];
    };
    playerMut.x = pad.x;
    playerMut.y = pad.y;
    playerMut.unbankedShards = 120;
    playerMut.unbankedBlueprints.push('bp_ricochet_repeater');

    const expectedGreed = world.player.greedMultiplier;
    world.debugOpenPortal();
    expect(world.extractionOpen).toBe(true);

    // Hold inside pad for >4.0s to trigger Early Extraction
    advance(world, 4.3);

    expect(world.phase).toBe('extracted');
    expect(world.lastSummary).not.toBeNull();
    expect(world.lastSummary!.outcome).toBe('extracted');
    expect(world.lastSummary!.bossDefeated).toBe(false);
    expect(world.lastSummary!.bossBonusMultiplier).toBe(1);
    expect(world.lastSummary!.shardsBanked).toBe(Math.round(120 * expectedGreed));
    expect(world.lastSummary!.shardsLost).toBe(0);
    expect(world.lastSummary!.blueprintsBanked).toContain('bp_ricochet_repeater');

    const firstExtractDeedBonus =
      DEEDS.find((d) => d.id === 'deed_first_extract')?.rewardAmount ?? 0;
    expect(world.save.shards).toBe(Math.round(120 * expectedGreed) + firstExtractDeedBonus);
    expect(world.save.unlockedBlueprints).toContain('bp_ricochet_repeater');
    expect(world.save.deedsCompleted).toContain('deed_first_extract');
    expect(persisted).not.toBeNull();
  });

  it('grants 2x Boss Extraction Bonus, Boss Core, and unlocks hex_broker on Final Boss defeat', () => {
    const world = new SimWorld(createDefaultSave());
    world.debugToggleGodMode();
    world.startRun(502);

    expect(world.save.unlockedClasses).not.toContain('hex_broker');

    // Spawn Final Boss (Bailiff of Clocks)
    world.debugSpawnBoss();
    expect(world.boss.active).toBe(true);
    expect(world.boss.phase).toBe(1);

    // Seed unbanked shards before boss kill
    const playerMut = world.player as {
      x: number;
      y: number;
      unbankedShards: number;
      unbankedBossCores: number;
    };
    playerMut.unbankedShards = 100;

    // Position player right next to boss & lower boss enemy HP to trigger Phase 2 then lethal defeat
    const bossEnemy = world.enemies.find((e) => e.active && e.role === 'boss')!;
    expect(bossEnemy).toBeDefined();

    // Drop to 45% HP and strike to trigger Phase 2 transition
    bossEnemy.hp = bossEnemy.maxHp * 0.45;
    playerMut.x = bossEnemy.x - 60;
    playerMut.y = bossEnemy.y;
    advance(world, 0.25);
    expect(world.boss.phase).toBe(2);

    // Clear phase invuln, lower boss HP to 1, and kill cleanly via Weapon Active
    advance(world, 0.9);
    bossEnemy.hp = 1;
    playerMut.x = bossEnemy.x - 50;
    playerMut.y = bossEnemy.y;
    const castInput = createEmptyInputFrame('kbm');
    castInput.weaponActivePressed = true;
    castInput.hasManualAim = true;
    castInput.aimDirX = 1;
    castInput.aimDirY = 0;
    world.step(FIXED_DT, castInput);
    world.events.drain();
    advance(world, 0.2);

    expect(world.bossDefeated).toBe(true);
    expect(world.extractionOpen).toBe(true);

    // Collect boss core drop (or verify boss core spawned & magnetize onto player)
    const coreDrop = world.lootDrops.find((d) => d.active && d.kind === 'boss_core');
    if (coreDrop) {
      playerMut.x = coreDrop.x;
      playerMut.y = coreDrop.y;
      advance(world, 0.25);
    }
    expect(world.player.unbankedBossCores).toBeGreaterThanOrEqual(1);

    // Stand on Victory Extraction Pad (1.5s hold after boss defeat)
    const pad = world.interactables.find((i) => i.kind === 'EXTRACTION_PAD')!;
    playerMut.x = pad.x;
    playerMut.y = pad.y;
    const preExtractRawShards = world.player.unbankedShards;
    const preExtractGreed = world.player.greedMultiplier;
    advance(world, 1.8);

    expect(world.phase).toBe('extracted');
    expect(world.lastSummary!.bossDefeated).toBe(true);
    expect(world.lastSummary!.bossBonusMultiplier).toBe(2);
    expect(world.lastSummary!.shardsBanked).toBe(Math.round(preExtractRawShards * preExtractGreed * 2));
    expect(world.lastSummary!.bossCoresBanked).toBeGreaterThanOrEqual(1);
    expect(world.save.bossCores).toBeGreaterThanOrEqual(1);
    expect(world.save.unlockedClasses).toContain('hex_broker');
  });

  it('triggers Emergency Tether on death: retains 35% shards + 1 secured blueprint and keeps all Hub gear', () => {
    const world = new SimWorld(createDefaultSave());
    world.startRun(503);

    const equippedBefore = { ...world.save.equippedGear };
    const ownedCountBefore = Object.keys(world.save.ownedGear).length;

    const playerMut = world.player as {
      hp: number;
      shieldPips: number;
      invulnTimer: number;
      unbankedShards: number;
      unbankedBlueprints: string[];
    };
    playerMut.unbankedShards = 200;
    playerMut.unbankedBlueprints.push('bp_vortex_lantern', 'bp_gale_manta');
    playerMut.shieldPips = 0;
    playerMut.invulnTimer = 0;
    playerMut.hp = 1;

    // Place a charger directly on player to deal lethal hit
    world.debugSpawnEnemies(1, 'charger');
    const killer = world.enemies.find((e) => e.active && e.role === 'charger')!;
    killer.x = world.player.x;
    killer.y = world.player.y;

    advance(world, 0.15);

    expect(world.phase).toBe('dead');
    expect(world.lastSummary).not.toBeNull();
    expect(world.lastSummary!.outcome).toBe('dead');
    expect(world.lastSummary!.shardsBanked).toBe(Math.floor(200 * 0.35)); // 70 shards
    expect(world.lastSummary!.shardsLost).toBe(200 - Math.floor(200 * 0.35));
    expect(world.lastSummary!.blueprintsBanked).toHaveLength(1);
    expect(world.lastSummary!.blueprintsBanked[0]).toBe('bp_vortex_lantern');

    expect(world.save.shards).toBe(70);
    expect(world.save.unlockedBlueprints).toContain('bp_vortex_lantern');
    expect(world.save.unlockedBlueprints).not.toContain('bp_gale_manta');
    // Equipped & owned Hub gear are NEVER lost on death
    expect(world.save.equippedGear).toEqual(equippedBefore);
    expect(Object.keys(world.save.ownedGear).length).toBe(ownedCountBefore);
  });

  it('enforces Hub Forge Lv 1..5 cap and supports Blueprint crafting + equipping', () => {
    const world = new SimWorld(createDefaultSave());
    world.debugGiveShards(1000, 3);

    // Upgrade starter arc_cleaver Lv 1 -> 2 -> 3 -> 4 -> 5
    expect(world.save.ownedGear['arc_cleaver']!.level).toBe(1);
    expect(world.upgradeGear('arc_cleaver')).toBe(true);
    expect(world.upgradeGear('arc_cleaver')).toBe(true);
    expect(world.upgradeGear('arc_cleaver')).toBe(true);
    expect(world.upgradeGear('arc_cleaver')).toBe(true);
    expect(world.save.ownedGear['arc_cleaver']!.level).toBe(5);
    // Capped at Lv 5
    expect(world.upgradeGear('arc_cleaver')).toBe(false);

    // Blueprint crafting fails before blueprint is unlocked
    expect(world.craftBlueprint('ricochet_repeater')).toBe(false);

    // Unlock blueprint in save via a clean save instance and craft
    const saveWithBp = createDefaultSave();
    saveWithBp.shards = 200;
    saveWithBp.unlockedBlueprints.push('bp_ricochet_repeater');
    const forgeWorld = new SimWorld(saveWithBp);

    expect(forgeWorld.craftBlueprint('ricochet_repeater')).toBe(true);
    expect(forgeWorld.save.ownedGear['ricochet_repeater']?.level).toBe(1);
    expect(forgeWorld.save.shards).toBe(140); // 200 - 60 craft cost
    expect(forgeWorld.equipGear('ricochet_repeater')).toBe(true);
    expect(forgeWorld.save.equippedGear.weapon).toBe('ricochet_repeater');
  });

  it('coalesces excess XP gems cleanly to <= 250 while preserving 100% of total XP', () => {
    const pools = new EntityPools();
    const totalSpawned = 600;
    let expectedTotalXp = 0;

    for (let i = 0; i < totalSpawned; i++) {
      const gem = pools.xpGems.acquire();
      expect(gem).not.toBeNull();
      const val = (i % 5) + 4; // 4..8 XP each
      gem!.x = 300 + (i % 30) * 60;
      gem!.y = 300 + Math.floor(i / 30) * 60;
      gem!.prevX = gem!.x;
      gem!.prevY = gem!.y;
      gem!.value = val;
      gem!.tier = 1;
      gem!.magnetized = false;
      gem!.age = i * 0.05;
      expectedTotalXp += val;
    }

    expect(pools.xpGems.activeCount).toBe(totalSpawned);
    const mergedCount = coalesceXpGems(pools.xpGems, 1300, 1050, MAX_ACTIVE_GROUND_GEMS);
    expect(mergedCount).toBeGreaterThan(0);
    expect(pools.xpGems.activeCount).toBeLessThanOrEqual(MAX_ACTIVE_GROUND_GEMS);

    let remainingXp = 0;
    let prismGems = 0;
    for (let k = 0; k < pools.xpGems.activeCount; k++) {
      const g = pools.xpGems.items[pools.xpGems.activeIndices[k]!]!;
      remainingXp += g.value;
      if (g.tier >= 2) prismGems++;
    }

    expect(remainingXp).toBe(expectedTotalXp);
    expect(prismGems).toBeGreaterThan(0);
  });
});
