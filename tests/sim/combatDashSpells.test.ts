import { describe, expect, it } from 'vitest';
import { LEVEL1_MAP } from '@data/index';
import type { LevelMapDef } from '@data/schemas';
import type { SimEvent } from '@engine/EventBus';
import { FIXED_DT } from '@engine/GameLoop';
import { createEmptyInputFrame } from '@input/types';
import { createDefaultSave } from '@sim/meta/SaveSchema';
import { SimWorld } from '@sim/SimWorld';
import {
  checkProjectileWallCollision,
  createCircleCollisionResult,
  createProjectileCollisionResult,
  resolveCircleObstacles,
} from '@sim/spatial/MapCollision';
import { DASH_IFRAMES_SEC, DASH_LOCKOUT_SEC } from '@sim/systems/DashSystem';

function stepTicks(world: SimWorld, ticks: number, overrides?: Partial<ReturnType<typeof createEmptyInputFrame>>): SimEvent[] {
  const collected: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const input = createEmptyInputFrame('kbm');
    if (overrides) {
      Object.assign(input, overrides);
    }
    // Edge-triggered presses apply only on tick 0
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
    const drained = world.events.drain();
    for (let j = 0; j < drained.length; j++) {
      collected.push(drained[j]!);
    }
  }
  return collected;
}

describe('Combat, i-Frame Dash, Active Spells, Vaulting & Pillar Ricochet', () => {
  it('enforces 220ms Dash i-frames, 2 charges, sequential recharge, and 120ms input buffer', () => {
    const world = new SimWorld(createDefaultSave());
    world.startRun(101);

    expect(world.player.maxDashCharges).toBe(2);
    expect(world.player.dashCharges).toBe(2);

    // 1. Trigger Dash #1
    const events1 = stepTicks(world, 1, { moveX: 1, dashPressed: true });
    expect(events1.some((e) => e.type === 'dash')).toBe(true);
    expect(world.player.dashCharges).toBe(1);
    expect(world.player.invulnTimer).toBeCloseTo(DASH_IFRAMES_SEC - FIXED_DT, 2);

    // Place an enemy right on top of player during i-frames -> zero damage taken!
    world.debugSpawnEnemies(1, 'swarmer');
    const enemy = world.enemies.find((e) => e.active)!;
    const hpBefore = world.player.hp;
    const shieldBefore = world.player.shieldPips;
    enemy.x = world.player.x;
    enemy.y = world.player.y;
    stepTicks(world, 4); // still inside 220ms i-frame window
    expect(world.player.hp).toBe(hpBefore);
    expect(world.player.shieldPips).toBe(shieldBefore);

    // 2. Test 120ms Input Buffer: finish dash travel (0.155s ~ 10 ticks), press Dash during lockout
    // At tick 5 of dash, press Dash while still active/locked out (~100ms remaining < 120ms buffer)
    stepTicks(world, 2);
    const pressTickEvents = stepTicks(world, 1, { moveX: 1, dashPressed: true });
    // Should NOT fire immediately because dash #1 is still travelling / in lockout
    expect(pressTickEvents.some((e) => e.type === 'dash')).toBe(false);
    expect(world.player.dashCharges).toBe(1);

    // Advance enough ticks for dash #1 + lockout to finish -> buffered dash #2 fires automatically!
    const afterLockoutEvents = stepTicks(world, Math.ceil((DASH_LOCKOUT_SEC + 0.16) / FIXED_DT));
    expect(afterLockoutEvents.some((e) => e.type === 'dash')).toBe(true);
    expect(world.player.dashCharges).toBe(0);

    // 3. Recharge restores charges sequentially after dashRechargeDuration (~1.8s adjusted by cape)
    const rechargeDuration = world.player.dashRechargeDuration;
    expect(rechargeDuration).toBeGreaterThan(1.4);
    expect(rechargeDuration).toBeLessThanOrEqual(1.85);
    stepTicks(world, Math.ceil((rechargeDuration + 0.1) / FIXED_DT));
    expect(world.player.dashCharges).toBeGreaterThanOrEqual(1);
    stepTicks(world, Math.ceil((rechargeDuration + 0.1) / FIXED_DT));
    expect(world.player.dashCharges).toBe(2);
  });

  it('triggers Comic Graze CDR and Vanguard 35% active cooldown refund + crit buff', () => {
    const world = new SimWorld(createDefaultSave());
    world.startRun(202);
    expect(world.player.classId).toBe('vanguard');

    // Put Weapon & Offhand active spells on cooldown first
    stepTicks(world, 1, {
      weaponActivePressed: true,
      offhandActivePressed: true,
      hasManualAim: true,
      aimDirX: 1,
      aimDirY: 0,
    });
    const weaponCdBefore = world.player.spells.weapon.cooldownRemaining;
    const offhandCdBefore = world.player.spells.offhand.cooldownRemaining;
    expect(weaponCdBefore).toBeGreaterThan(4.0);
    expect(offhandCdBefore).toBeGreaterThan(8.0);

    // Place a bulky Shielder directly along the player's dash line so Dash passes through it
    world.debugSpawnEnemies(1, 'shielder');
    const target = world.enemies.find((e) => e.active && e.role === 'shielder')!;
    target.x = world.player.x + 70;
    target.y = world.player.y;
    target.hp = 5000;
    target.maxHp = 5000;

    const dashEvents = stepTicks(world, 10, { moveX: 1, moveY: 0, dashPressed: true });
    expect(dashEvents.some((e) => e.type === 'graze')).toBe(true);

    // Vanguard passive refunds 35% of active spell max cooldowns and activates graze crit buff!
    expect(world.player.grazeBuffTimer).toBeGreaterThan(2.0);
    expect(world.player.spells.weapon.cooldownRemaining).toBeLessThan(
      weaponCdBefore - world.player.spells.weapon.cooldownMax * 0.3,
    );
    expect(world.player.spells.offhand.cooldownRemaining).toBeLessThan(
      offhandCdBefore - world.player.spells.offhand.cooldownMax * 0.3,
    );
  });

  it('activates all 3 Active Item Spells on cooldown and scales spell damage with in-run power', () => {
    const save = createDefaultSave();
    save.settings.autoAim = false; // Manual aim east (+X) to test deterministic spell scaling against target dummies
    const world = new SimWorld(save);
    world.startRun(303);

    // 1. Cast Weapon Active alone against a high-HP target to measure clean Lv 1 baseline damage
    world.debugSpawnEnemies(1, 'swarmer');
    const dummy1 = world.enemies.find((e) => e.active && e.role === 'swarmer')!;
    dummy1.x = world.player.x + 110;
    dummy1.y = world.player.y;
    dummy1.hp = 10000;
    dummy1.maxHp = 10000;

    const weaponOnlyEvents = stepTicks(world, 2, {
      weaponActivePressed: true,
      hasManualAim: true,
      aimDirX: 1,
      aimDirY: 0,
    });
    expect(weaponOnlyEvents.some((e) => e.type === 'spell_cast' && e.slot === 'weapon')).toBe(true);
    expect(world.player.spells.weapon.cooldownRemaining).toBeGreaterThan(0);

    const lowHit = weaponOnlyEvents.find(
      (e) => e.type === 'hit' && e.sourceId === 'flash_cleave' && e.enemyId === dummy1.id,
    );
    expect(lowHit).toBeDefined();
    const lowBaseDamage =
      lowHit && lowHit.type === 'hit'
        ? lowHit.isCrit
          ? lowHit.damage / world.player.critDamageMult
          : lowHit.damage
        : 0;
    expect(lowBaseDamage).toBeGreaterThan(0);

    // 2. Also cast Offhand & Mount Active Spells and verify cooldowns + active Mount surge timer
    const utilityEvents = stepTicks(world, 2, {
      offhandActivePressed: true,
      mountActivePressed: true,
      hasManualAim: true,
      aimDirX: 1,
      aimDirY: 0,
    });
    expect(utilityEvents.some((e) => e.type === 'spell_cast' && e.slot === 'offhand')).toBe(true);
    expect(utilityEvents.some((e) => e.type === 'spell_cast' && e.slot === 'mount')).toBe(true);
    expect(world.player.spells.offhand.cooldownRemaining).toBeGreaterThan(0);
    expect(world.player.spells.mount.cooldownRemaining).toBeGreaterThan(0);
    expect(world.player.mountActiveTimer).toBeGreaterThan(2.5);

    // 3. Level up in-run 5 times to scale live in-run weapon power, cool down weapon active, and recast
    for (let lv = 0; lv < 5; lv++) {
      world.debugTriggerLevelUp();
      const upgradeWep =
        world.draftOptions.find((o) => o.targetId === 'arc_cleaver') ?? world.draftOptions[0]!;
      world.selectDraftOption(upgradeWep.id);
    }

    world.debugToggleGodMode();
    for (let t = 0; t < Math.ceil(7.0 / FIXED_DT); t++) {
      if (world.phase === 'level_up') {
        const opt = world.draftOptions[0];
        if (opt) world.selectDraftOption(opt.id);
      }
      stepTicks(world, 1);
    }
    expect(world.player.spells.weapon.cooldownRemaining).toBe(0);

    const existingIds = new Set(world.enemies.filter((e) => e.active).map((e) => e.id));
    world.debugSpawnEnemies(1, 'swarmer');
    const dummy2 = world.enemies.find((e) => e.active && !existingIds.has(e.id))!;
    expect(dummy2).toBeDefined();

    // Aim east (+X) on tick N, position target east, then cast Flash-Cleave on tick N+1
    stepTicks(world, 1, { hasManualAim: true, aimDirX: 1, aimDirY: 0 });
    dummy2.x = world.player.x + 110;
    dummy2.y = world.player.y;
    dummy2.hp = 10000;
    dummy2.maxHp = 10000;

    const castEventsHigh = stepTicks(world, 2, {
      weaponActivePressed: true,
      hasManualAim: true,
      aimDirX: 1,
      aimDirY: 0,
    });
    const highHit = castEventsHigh.find(
      (e) => e.type === 'hit' && e.sourceId === 'flash_cleave' && e.enemyId === dummy2.id,
    );
    expect(highHit).toBeDefined();
    const highBaseDamage =
      highHit && highHit.type === 'hit'
        ? highHit.isCrit
          ? highHit.damage / world.player.critDamageMult
          : highHit.damage
        : 0;
    expect(highBaseDamage).toBeGreaterThan(lowBaseDamage * 1.25);
  });

  it('distinguishes SOLID_WALL vs LOW_BARRIER vaulting and safely pushes out when ending inside a barrier', () => {
    const fixtureMap: LevelMapDef = {
      ...LEVEL1_MAP,
      id: 'fixture_collision_map',
      obstacles: [
        {
          id: 'fixture_solid_wall',
          kind: 'SOLID_WALL',
          shape: 'rect',
          x: 600,
          y: 500,
          width: 120,
          height: 120,
          blocksProjectiles: true,
          vaultableByDash: false,
        },
        {
          id: 'fixture_low_barrier',
          kind: 'LOW_BARRIER',
          shape: 'rect',
          x: 900,
          y: 500,
          width: 140,
          height: 36,
          blocksProjectiles: false,
          vaultableByDash: true,
        },
      ],
    };

    const solid = fixtureMap.obstacles[0]!;
    const low = fixtureMap.obstacles[1]!;

    const col = createCircleCollisionResult();

    // Walking (canVault=false) is blocked by BOTH SOLID_WALL and LOW_BARRIER
    resolveCircleObstacles(solid.x, solid.y, 18, false, fixtureMap, col);
    expect(col.hit).toBe(true);
    expect(col.hitSolidWall).toBe(true);

    resolveCircleObstacles(low.x, low.y, 18, false, fixtureMap, col);
    expect(col.hit).toBe(true);
    expect(col.hitSolidWall).toBe(false);
    // Safe nearest-edge pushout moves circle outside the barrier footprint
    const pushedDist = Math.hypot(col.x - low.x, col.y - low.y);
    expect(pushedDist).toBeGreaterThan(10);

    // Vaulting (canVault=true) passes freely over LOW_BARRIER...
    resolveCircleObstacles(low.x, low.y, 18, true, fixtureMap, col);
    expect(col.hit).toBe(false);
    expect(col.x).toBe(low.x);
    expect(col.y).toBe(low.y);

    // ...while STILL colliding with SOLID_WALL!
    resolveCircleObstacles(solid.x, solid.y, 18, true, fixtureMap, col);
    expect(col.hit).toBe(true);
    expect(col.hitSolidWall).toBe(true);
  });

  it('ricochets ricochet_repeater bolts off LEVEL1_MAP arena perimeter walls', () => {
    const rightWallX = LEVEL1_MAP.width - LEVEL1_MAP.perimeterInset;
    const midY = LEVEL1_MAP.playerSpawn.y;

    // 1. Unit-check checkProjectileWallCollision reflection normal on arena right perimeter
    const projHit = createProjectileCollisionResult();
    const hit = checkProjectileWallCollision(
      rightWallX - 30,
      midY,
      rightWallX + 4,
      midY,
      6,
      LEVEL1_MAP,
      projHit,
    );
    expect(hit).toBe(true);
    expect(projHit.normalX).toBeLessThan(-0.5);

    // 2. End-to-end live sim check with equipped ricochet_repeater firing Fan the Hammer into the perimeter wall
    const save = createDefaultSave();
    save.settings.autoAim = false;
    save.ownedGear['ricochet_repeater'] = { level: 1 };
    save.equippedGear.weapon = 'ricochet_repeater';
    const world = new SimWorld(save);
    world.debugToggleGodMode();
    world.startRun(404);

    // Position player near the right arena perimeter and fire Fan the Hammer straight east (+X)
    const p = world.player as { x: number; y: number; prevX: number; prevY: number };
    p.x = rightWallX - 60;
    p.y = midY;
    p.prevX = p.x;
    p.prevY = p.y;

    stepTicks(world, 1, {
      weaponActivePressed: true,
      hasManualAim: true,
      aimDirX: 1,
      aimDirY: 0,
    });

    const initialBolts = world.projectiles.filter(
      (pr) => pr.active && pr.friendly && pr.sourceId === 'fan_the_hammer',
    );
    expect(initialBolts.length).toBeGreaterThanOrEqual(8);
    const maxBouncesInitial = Math.max(...initialBolts.map((b) => b.bouncesLeft));
    expect(maxBouncesInitial).toBeGreaterThanOrEqual(2);

    // Step forward ~12 ticks so bolts strike the right perimeter wall and reflect backward (vx < 0)
    stepTicks(world, 12);
    const bouncedBolt = world.projectiles.find(
      (pr) =>
        pr.active &&
        pr.friendly &&
        pr.sourceId === 'fan_the_hammer' &&
        pr.bouncesLeft < maxBouncesInitial &&
        pr.vx < 0,
    );
    expect(bouncedBolt).toBeDefined();
  });

  it('guarantees Plague Abomination (splitter) fuses, stops chasing, and detonates cleanly under continuous lethal hits + bleed', () => {
    const save = createDefaultSave();
    save.settings.autoAim = false; // Deterministic manual aim east (+X) for Case B
    const world = new SimWorld(save);
    world.debugToggleGodMode();
    world.startRun(505);

    // Clear initial opening swarmers far away so we isolate the splitter regression cleanly
    for (const e of world.enemies) {
      if (e.active) {
        (e as { x: number; y: number }).x = 150;
        (e as { x: number; y: number }).y = 150;
      }
    }

    // --- Case A: Exact iPhone bug reproduction (bleed DoT drops splitter HP <= 0!) ---
    world.debugSpawnEnemies(1, 'splitter');
    const splitterA = world.enemies.find((e) => e.active && e.role === 'splitter')! as {
      id: number;
      active: boolean;
      role: string;
      x: number;
      y: number;
      vx: number;
      vy: number;
      hp: number;
      state: string;
      stateTimer: number;
      bleedTimer: number;
      bleedDps: number;
      hitstopTimer: number;
    };
    expect(splitterA).toBeDefined();
    splitterA.x = world.player.x + 95;
    splitterA.y = world.player.y;
    splitterA.hp = 2;
    splitterA.bleedTimer = 3.0;
    splitterA.bleedDps = 250; // Lethal bleed on tick 1!

    const killsBefore = world.player.kills;
    const splitterAId = splitterA.id;

    // Step 1 tick: bleed drops HP <= 0 -> MUST enter 'fuse' immediately (never stuck chasing at <= 0 HP!)
    stepTicks(world, 1);
    expect(splitterA.state).toBe('fuse');
    const fusePosX = splitterA.x;
    const fusePosY = splitterA.y;

    // Now bombard continuously for 2.5s (150 ticks) with auto-weapons, actives, bleed, & heavy hitstop attempts
    let movedWhileFusing = false;
    for (let t = 0; t < 150; t++) {
      if (splitterA.active && splitterA.id === splitterAId && splitterA.state === 'fuse') {
        // Attempt to disrupt fuse with bleed & hitstop just like Vortex/Crit-Edge spam
        splitterA.bleedTimer = 2.0;
        splitterA.bleedDps = 500;
        splitterA.hitstopTimer = 0.05;
        if (Math.hypot(splitterA.x - fusePosX, splitterA.y - fusePosY) > 1.0) {
          movedWhileFusing = true;
        }
      }
      stepTicks(world, 1, {
        moveX: 1,
        moveY: 0,
        weaponActivePressed: t % 30 === 0,
        offhandActivePressed: t % 45 === 0,
      });
      if (world.phase === 'level_up' && world.draftOptions.length > 0) {
        world.selectDraftOption(world.draftOptions[0]!.id);
      }
    }

    // Must have stopped chasing while fusing, detonated cleanly, incremented kills, and released slot!
    expect(movedWhileFusing).toBe(false);
    const stillAliveA = world.enemies.find((e) => e.active && e.id === splitterAId);
    expect(stillAliveA).toBeUndefined();
    expect(world.player.kills).toBeGreaterThan(killsBefore);

    // --- Case B: Direct lethal weapon hit into fuse under continuous active/weapon bombardment ---
    (world.player.spells.weapon as { cooldownRemaining: number }).cooldownRemaining = 0;
    world.debugSpawnEnemies(1, 'splitter');
    const splitterB = world.enemies.find(
      (e) => e.active && e.role === 'splitter' && e.id !== splitterAId,
    )! as typeof splitterA;
    expect(splitterB).toBeDefined();
    const splitterBId = splitterB.id;
    splitterB.x = world.player.x + 95;
    splitterB.y = world.player.y;
    splitterB.hp = 5;

    const killsBeforeB = world.player.kills;
    let enteredFuseB = false;
    for (let t = 0; t < 150; t++) {
      if (splitterB.active && splitterB.id === splitterBId && splitterB.state === 'fuse') {
        enteredFuseB = true;
      }
      stepTicks(world, 1, {
        hasManualAim: true,
        aimDirX: 1,
        aimDirY: 0,
        weaponActivePressed: t === 0,
      });
      if (world.phase === 'level_up' && world.draftOptions.length > 0) {
        world.selectDraftOption(world.draftOptions[0]!.id);
      }
    }

    expect(enteredFuseB).toBe(true);
    const stillAliveB = world.enemies.find((e) => e.active && e.id === splitterBId);
    expect(stillAliveB).toBeUndefined();
    expect(world.player.kills).toBeGreaterThan(killsBeforeB);
  });
});
