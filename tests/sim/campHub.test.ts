import { describe, expect, it } from 'vitest';
import { CAMP_MAP, LEVEL1_MAP } from '@data/index';
import { FIXED_DT } from '@engine/GameLoop';
import { createEmptyInputFrame } from '@input/types';
import { createDefaultSave } from '@sim/meta/SaveSchema';
import { SimWorld } from '@sim/SimWorld';

function stepCamp(
  world: SimWorld,
  ticks: number,
  overrides?: Partial<ReturnType<typeof createEmptyInputFrame>>,
): void {
  for (let i = 0; i < ticks; i++) {
    const input = createEmptyInputFrame('kbm');
    if (overrides) {
      Object.assign(input, overrides);
    }
    if (i > 0) {
      input.dashPressed = false;
      input.weaponActivePressed = false;
      input.offhandActivePressed = false;
      input.mountActivePressed = false;
      input.pausePressed = false;
      input.autoAimLockToggle = false;
      input.debugTogglePressed = false;
    }
    world.step(FIXED_DT, input);
  }
}

describe('Walkable Halls-of-Torment Camp Hub Simulation', () => {
  it('boots directly into CAMP_MAP at (700, 650) with peaceful sanctuary state', () => {
    const world = new SimWorld(createDefaultSave());

    expect(world.phase).toBe('hub');
    expect(world.map.id).toBe(CAMP_MAP.id);
    expect(world.map.isCamp).toBe(true);
    expect(world.player.x).toBe(700);
    expect(world.player.y).toBe(650);
    expect(world.player.hp).toBe(world.player.maxHp);
    expect(world.player.dashCharges).toBe(world.player.maxDashCharges);
    expect(world.activeCampStation).toBeNull();
    expect(world.campGateProgress).toBe(0);
    expect(world.metrics.activeEnemies).toBe(0);
  });

  it('detects Armory (west), Stables (east), and Deeds (southwest) proximity and preserves position on gear/class swap', () => {
    const world = new SimWorld(createDefaultSave());
    world.debugUnlockAll();

    // Walk west from (700, 650) toward Armory at (430, 610)
    stepCamp(world, 75, { moveX: -1, moveY: -0.15 });
    expect(world.activeCampStation).toBe('armory');

    // Equipping gear & upgrading while in Camp refreshes stats WITHOUT teleporting player away!
    const pxAtArmory = world.player.x;
    const pyAtArmory = world.player.y;
    expect(world.equipGear('ricochet_repeater')).toBe(true);
    expect(world.upgradeGear('ricochet_repeater')).toBe(true);
    expect(world.player.x).toBe(pxAtArmory);
    expect(world.player.y).toBe(pyAtArmory);
    expect(world.player.hp).toBe(world.player.maxHp);

    // Return to camp center, then walk east toward Stables at (975, 570)
    world.returnToHub();
    stepCamp(world, 80, { moveX: 1, moveY: -0.28 });
    expect(world.activeCampStation).toBe('stables');

    // Switching class at Stables updates stats in-place without teleporting!
    const pxAtStables = world.player.x;
    const pyAtStables = world.player.y;
    expect(world.selectClass('arc_smith')).toBe(true);
    expect(world.player.classId).toBe('arc_smith');
    expect(world.player.x).toBe(pxAtStables);
    expect(world.player.y).toBe(pyAtStables);

    // Return to camp center, then walk southwest toward Deeds Well at (460, 860)
    world.returnToHub();
    stepCamp(world, 95, { moveX: -0.75, moveY: 0.66 });
    expect(world.activeCampStation).toBe('deeds');
  });

  it('supports Cape Dash (with cooldown recovery) and Warhorse Mount Surge in Camp without triggering weapon/offhand attacks', () => {
    const world = new SimWorld(createDefaultSave());
    world.events.drain();

    const startX = world.player.x;
    // Dash east + also press Q/E (which must NOT fire combat spells in Camp!)
    stepCamp(world, 12, {
      moveX: 1,
      moveY: 0,
      dashPressed: true,
      weaponActivePressed: true,
      offhandActivePressed: true,
    });
    const events = world.events.drain();

    expect(events.some((e) => e.type === 'dash')).toBe(true);
    expect(events.some((e) => e.type === 'spell_cast' && e.slot === 'weapon')).toBe(false);
    expect(events.some((e) => e.type === 'spell_cast' && e.slot === 'offhand')).toBe(false);
    expect(world.player.x).toBeGreaterThan(startX + 120);
    expect(world.player.dashCharges).toBe(1);
    expect(world.metrics.activeProjectiles).toBe(0);
    expect(world.metrics.activeHazards).toBe(0);

    // Wait for Dash cooldown to recharge back to full 2 charges
    stepCamp(world, Math.ceil((world.player.dashRechargeDuration + 0.15) / FIXED_DT));
    expect(world.player.dashCharges).toBe(2);

    // Mount Surge (R) works inside Camp so player can ride the Warhorse!
    stepCamp(world, 5, { mountActivePressed: true });
    expect(world.player.mountActiveTimer).toBeGreaterThan(2.5);
    expect(world.metrics.activeEnemies).toBe(0);
  });

  it('ramps campGateProgress when walking north into Raid Gate and seamlessly launches a run on LEVEL1_MAP', () => {
    const world = new SimWorld(createDefaultSave());

    // Walk straight north from (700, 650) toward Raid Gate at (700, 345) (~305u -> ~1.35s)
    stepCamp(world, 85, { moveX: 0, moveY: -1 });
    expect(world.phase).toBe('hub');
    expect(world.activeCampStation).toBe('raid_gate');
    expect(world.campGateProgress).toBeGreaterThan(0);
    expect(world.campGateProgress).toBeLessThan(1);

    // Keep standing in Raid Gate (~0.85s total channel) -> automatically transitions into running raid!
    stepCamp(world, 60, { moveX: 0, moveY: 0 });
    expect(world.phase).toBe('running');
    expect(world.map.id).toBe(LEVEL1_MAP.id);
    expect(world.activeCampStation).toBeNull();
    expect(world.campGateProgress).toBe(0);
    expect(world.metrics.activeEnemies).toBeGreaterThan(0);
  });

  it('returns cleanly to CAMP_MAP via returnToHub() with cleared combat entities and null activeCampStation', () => {
    const world = new SimWorld(createDefaultSave());
    world.startRun(999);
    expect(world.phase).toBe('running');
    expect(world.map.id).toBe(LEVEL1_MAP.id);
    expect(world.metrics.activeEnemies).toBeGreaterThan(0);

    world.debugSpawnBoss();
    expect(world.boss.active).toBe(true);

    world.returnToHub();

    expect(world.phase).toBe('hub');
    expect(world.map.id).toBe(CAMP_MAP.id);
    expect(world.player.x).toBe(CAMP_MAP.playerSpawn.x);
    expect(world.player.y).toBe(CAMP_MAP.playerSpawn.y);
    expect(world.activeCampStation).toBeNull();
    expect(world.campGateProgress).toBe(0);
    expect(world.boss.active).toBe(false);
    expect(world.metrics.activeEnemies).toBe(0);
    expect(world.metrics.activeProjectiles).toBe(0);
    expect(world.metrics.activeHazards).toBe(0);
  });
});
