import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '@engine/GameLoop';
import { createEmptyInputFrame } from '@input/types';
import { createDefaultSave } from '@sim/meta/SaveSchema';
import { SimWorld } from '@sim/SimWorld';

/**
 * Headless 60 Hz CPU performance budget benchmark.
 * Simulates peak bullet-heaven load (1,500 active enemies + 300 projectiles + 500 XP gems)
 * for 600 fixed ticks (10 full seconds) and asserts mean simTickMs < 4.0ms.
 */
describe('Headless 60 Hz Perf Budget Benchmark (1,500 Enemies + 300 Projectiles + 500 Gems)', () => {
  it('stays strictly under 4.0ms mean sim tick across 600 ticks at peak load', () => {
    const save = createDefaultSave();
    save.ownedGear['ricochet_repeater'] = { level: 5 };
    save.equippedGear.weapon = 'ricochet_repeater';
    const world = new SimWorld(save);
    world.debugToggleGodMode();
    world.startRun(777);

    // Spawn 1,500 active enemies (mix across roles)
    world.debugSpawnEnemies(1050, 'swarmer');
    world.debugSpawnEnemies(150, 'charger');
    world.debugSpawnEnemies(120, 'sniper');
    world.debugSpawnEnemies(90, 'shielder');
    world.debugSpawnEnemies(90, 'splitter');
    expect(world.metrics.activeEnemies).toBeGreaterThanOrEqual(1500);

    // Seed 300 active projectiles & 500 active XP gems directly into the world's pools
    const internals = world as unknown as {
      pools: {
        projectiles: { acquire: () => Record<string, unknown> | null; activeCount: number };
        xpGems: { acquire: () => Record<string, unknown> | null; activeCount: number };
      };
    };

    const seedProjectiles = (targetCount: number) => {
      while (internals.pools.projectiles.activeCount < targetCount) {
        const p = internals.pools.projectiles.acquire();
        if (!p) break;
        const idx = internals.pools.projectiles.activeCount;
        const angle = (idx * 2.39996) % (Math.PI * 2);
        const px = 400 + (idx * 53) % 1800;
        const py = 350 + (idx * 37) % 1400;
        p.friendly = idx % 2 === 0;
        p.kind = p.friendly ? 'bolt' : 'enemy_orb';
        p.sourceId = p.friendly ? 'bench_bolt' : 'sniper';
        p.x = px;
        p.y = py;
        p.prevX = px;
        p.prevY = py;
        p.vx = Math.cos(angle) * 320;
        p.vy = Math.sin(angle) * 320;
        p.angle = angle;
        p.radius = 8;
        p.damage = 1; // keep enemies alive so enemy load stays near 1,500!
        p.isCrit = false;
        p.knockback = 20;
        p.pierceLeft = 2;
        p.bouncesLeft = 2;
        p.life = 15;
        p.maxLife = 15;
        p.color = '#00F0FF';
        p.accentColor = '#F8F7FF';
        (p.hitEnemyIds as number[]).length = 0;
      }
    };

    const seedGems = (targetCount: number) => {
      while (internals.pools.xpGems.activeCount < targetCount) {
        const g = internals.pools.xpGems.acquire();
        if (!g) break;
        const idx = internals.pools.xpGems.activeCount;
        g.x = 200 + (idx * 67) % 2200;
        g.y = 200 + (idx * 41) % 1700;
        g.prevX = g.x;
        g.prevY = g.y;
        g.vx = 0;
        g.vy = 0;
        g.value = 5;
        g.tier = 1;
        g.magnetized = false;
        g.age = 0;
      }
    };

    seedProjectiles(300);
    seedGems(500);

    expect(internals.pools.projectiles.activeCount).toBeGreaterThanOrEqual(300);
    expect(internals.pools.xpGems.activeCount).toBeGreaterThanOrEqual(500);

    // Warm up JIT for 20 ticks before measuring
    for (let i = 0; i < 20; i++) {
      const input = createEmptyInputFrame('kbm');
      input.moveX = Math.cos(i * 0.05);
      input.moveY = Math.sin(i * 0.05);
      world.step(FIXED_DT, input);
      world.events.drain();
    }

    // Re-top pools right before the 600-tick benchmark window (overshoot slightly so >=300 survive tick 0 hits)
    if (world.metrics.activeEnemies < 1500) {
      world.debugSpawnEnemies(1500 - world.metrics.activeEnemies, 'swarmer');
    }
    seedProjectiles(340);
    seedGems(520);

    const measuredTicks = 600;
    const tickTimesMs = new Float64Array(measuredTicks);
    let peakEnemies = 0;
    let peakProjs = 0;
    let peakGems = 0;

    for (let tick = 0; tick < measuredTicks; tick++) {
      if (world.phase === 'level_up') {
        const opt = world.draftOptions[0];
        if (opt) world.selectDraftOption(opt.id);
      }

      // Keep sustained high entity pressure across all 600 ticks (re-top every 60 ticks)
      if (tick % 60 === 0) {
        if (world.metrics.activeEnemies < 1500) {
          world.debugSpawnEnemies(1500 - world.metrics.activeEnemies, 'swarmer');
        }
        seedProjectiles(340);
        seedGems(520);
      }

      const input = createEmptyInputFrame('kbm');
      input.moveX = Math.cos(tick * 0.04);
      input.moveY = Math.sin(tick * 0.04);
      input.dashPressed = tick % 120 === 0;
      input.weaponActivePressed = tick % 360 === 30;
      input.offhandActivePressed = tick % 480 === 60;

      const t0 = performance.now();
      world.step(FIXED_DT, input);
      world.events.drain();
      tickTimesMs[tick] = performance.now() - t0;

      if (world.metrics.activeEnemies > peakEnemies) peakEnemies = world.metrics.activeEnemies;
      if (world.metrics.activeProjectiles > peakProjs) peakProjs = world.metrics.activeProjectiles;
      if (world.metrics.activeGems > peakGems) peakGems = world.metrics.activeGems;
    }

    let sum = 0;
    for (let i = 0; i < measuredTicks; i++) {
      sum += tickTimesMs[i]!;
    }
    const meanMs = sum / measuredTicks;
    const sorted = Array.from(tickTimesMs).sort((a, b) => a - b);
    const p95Ms = sorted[Math.floor(measuredTicks * 0.95)]!;
    const maxMs = sorted[measuredTicks - 1]!;

    // Emit clear benchmark metrics for CI & release logs
    console.info(
      `[HEXVAULT PerfBench] 600 ticks | peak enemies=${peakEnemies}, projs=${peakProjs}, gems=${peakGems} | mean=${meanMs.toFixed(3)}ms, p95=${p95Ms.toFixed(3)}ms, max=${maxMs.toFixed(3)}ms`,
    );

    expect(peakEnemies).toBeGreaterThanOrEqual(1500);
    expect(peakProjs).toBeGreaterThanOrEqual(300);
    expect(peakGems).toBeGreaterThanOrEqual(250);
    expect(meanMs).toBeLessThan(4.0);
  });
});
