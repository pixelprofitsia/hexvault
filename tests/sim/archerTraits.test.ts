import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@engine/EventBus';
import { FIXED_DT } from '@engine/GameLoop';
import { SeededRng } from '@engine/Rng';
import { createEmptyInputFrame } from '@input/types';
import { createDefaultSave } from '@sim/meta/SaveSchema';
import { SimWorld } from '@sim/SimWorld';
import {
  applyDraftOption,
  generateDraftOptions,
  recalculatePlayerStats,
} from '@sim/systems/ProgressionSystem';
import type { DraftOption, PlayerState } from '@sim/types';

function stepTicks(
  world: SimWorld,
  ticks: number,
  overrides?: Partial<ReturnType<typeof createEmptyInputFrame>>,
): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    const inp = createEmptyInputFrame('kbm');
    if (overrides) Object.assign(inp, overrides);
    if (i > 0) {
      inp.dashPressed = false;
      inp.weaponActivePressed = false;
      inp.offhandActivePressed = false;
      inp.mountActivePressed = false;
      inp.autoAimLockToggle = false;
      inp.autoAttackToggle = false;
      inp.pausePressed = false;
    }
    world.step(FIXED_DT, inp);
    const drained = world.events.drain();
    for (let j = 0; j < drained.length; j++) out.push(drained[j]!);
  }
  return out;
}

describe('Silver Archer, Halls of Torment Trait Trees, Multistrike & Aim/Attack Modes', () => {
  it('initializes Silver Archer with 30% base crit, +18% Multistrike, +1 Pierce, and auto-equips Silver Warbow on class switch', () => {
    const world = new SimWorld(createDefaultSave());
    expect(world.save.unlockedClasses).toContain('huntress_archer');
    expect(world.save.ownedGear['silver_warbow']).toBeDefined();
    expect(world.player.equippedGear.weapon).toBe('arc_cleaver');

    // Switching to Silver Archer auto-equips Silver Warbow cleanly in Camp
    expect(world.selectClass('huntress_archer')).toBe(true);
    expect(world.player.classId).toBe('huntress_archer');
    expect(world.player.equippedGear.weapon).toBe('silver_warbow');
    expect(world.player.maxHp).toBe(115);
    expect(world.player.critChance).toBeGreaterThanOrEqual(0.3);
    expect(world.player.multistrikeChance).toBeCloseTo(0.18, 2);
    expect(world.player.forcePierceBonus).toBe(1);

    // Switching back to White Paladin restores Ivory Greatsword cleanly
    expect(world.selectClass('vanguard')).toBe(true);
    expect(world.player.equippedGear.weapon).toBe('arc_cleaver');
  });

  it('honors HoT Auto-Aim (locks onto nearest enemy) vs Manual Aim (strictly follows cursor/stick vector)', () => {
    const world = new SimWorld(createDefaultSave());
    world.selectClass('huntress_archer');
    world.debugToggleGodMode();
    world.startRun(701);

    // Move all existing mobs far away, place a single enemy directly SOUTH (+Y)
    for (const e of world.enemies) {
      if (e.active) {
        (e as { x: number; y: number }).x = 2400;
        (e as { x: number; y: number }).y = 2000;
      }
    }
    world.debugSpawnEnemies(1, 'swarmer');
    const southMob = world.enemies.find((e) => e.active && e.x < 2000)! as { x: number; y: number };
    southMob.x = world.player.x;
    southMob.y = world.player.y + 180;

    // 1. Auto-Aim ON (default): even with cursor pointing EAST (+X), aimAngle locks SOUTH (+PI/2)!
    expect(world.player.autoAimLocked).toBe(true);
    stepTicks(world, 2, { hasManualAim: true, aimDirX: 1, aimDirY: 0 });
    expect(Math.abs(world.player.aimAngle - Math.PI / 2)).toBeLessThan(0.15);

    // 2. Toggle to Manual Aim via toggleAutoAim(): aimAngle now strictly tracks EAST (0 rad) and persists!
    world.toggleAutoAim();
    expect(world.player.autoAimLocked).toBe(false);
    expect(world.save.settings.autoAim).toBe(false);
    stepTicks(world, 2, { hasManualAim: true, aimDirX: 1, aimDirY: 0 });
    expect(Math.abs(world.player.aimAngle)).toBeLessThan(0.05);
  });

  it('honors HoT Auto-Attack vs Manual Hold Fire (holds bow ready until primaryFireHeld)', () => {
    const world = new SimWorld(createDefaultSave());
    world.selectClass('huntress_archer');
    world.debugToggleGodMode();
    world.startRun(702);

    // Switch to Manual Fire (`autoAttackEnabled = false`)
    world.toggleAutoAttack();
    expect(world.player.autoAttackEnabled).toBe(false);
    expect(world.save.settings.autoAttack).toBe(false);

    // Step 40 ticks (~0.66s > 0.42s bow CD) WITHOUT holding primaryFireHeld -> primary bow MUST NOT fire!
    const idleEvents = stepTicks(world, 40, { primaryFireHeld: false });
    expect(idleEvents.some((e) => e.type === 'weapon_fire' && e.weaponId === 'silver_warbow')).toBe(
      false,
    );
    expect(world.player.weapons[0]!.cooldownTimer).toBe(0);

    // Now hold primaryFireHeld: true -> fires silver_arrow on frame 0!
    const holdEvents = stepTicks(world, 2, { primaryFireHeld: true });
    expect(holdEvents.some((e) => e.type === 'weapon_fire' && e.weaponId === 'silver_warbow')).toBe(
      true,
    );
    expect(world.projectiles.some((p) => p.active && p.kind === 'silver_arrow')).toBe(true);
  });

  it('triggers true staggered HoT Multistrike follow-up bursts when multistrikeChance >= 1.0', () => {
    const world = new SimWorld(createDefaultSave());
    world.selectClass('huntress_archer');
    world.debugToggleGodMode();
    world.startRun(703);

    // Stack 4 ranks of Barrage Stance (+80%) + Archer innate (+18%) + 1 extra -> 100%+ Multistrike!
    const pMut = world.player as PlayerState;
    pMut.traits['st_barrage'] = 4;
    recalculatePlayerStats(pMut, world.save);
    // 0.18 + 0.80 = 0.98; force 1.15 for deterministic guaranteed follow-up burst
    pMut.multistrikeChance = 1.15;

    // Step 12 ticks (0.2s — LESS than 0.42s base cooldown, MORE than 0.065s multistrike stagger!)
    const events = stepTicks(world, 12);
    const bowFires = events.filter(
      (e) => e.type === 'weapon_fire' && e.weaponId === 'silver_warbow',
    );
    // Initial shot + at least 1 staggered Multistrike burst inside 0.2s!
    expect(bowFires.length).toBeGreaterThanOrEqual(2);
  });

  it('applies Fragile (3.5s) on Transfixion bolt hits and deals +25% bonus damage to Fragile foes', () => {
    const world = new SimWorld(createDefaultSave());
    world.selectClass('huntress_archer');
    world.debugToggleGodMode();
    world.startRun(704);
    world.toggleAutoAim(); // Manual aim east (+X)

    // Equip Transfixion secondary ability
    const pMut = world.player as PlayerState;
    pMut.weapons.push({
      weaponId: 'transfixion',
      level: 1,
      evolutionId: null,
      cooldownTimer: 0,
      maxCooldown: 0.68,
      orbitAngle: 0,
      totalDamage: 0,
    });
    // Guarantee non-crit baseline for clean damage comparison
    pMut.critChance = 0;

    // Spawn two bulky dummies east
    world.debugSpawnEnemies(1, 'shielder');
    const target = world.enemies.find((e) => e.active && e.role === 'shielder')! as {
      id: number;
      x: number;
      y: number;
      hp: number;
      maxHp: number;
      fragileTimer: number;
      shieldArcAngle: number;
    };
    target.x = world.player.x + 120;
    target.y = world.player.y;
    target.hp = 5000;
    target.maxHp = 5000;
    target.shieldArcAngle = 0; // Facing away from player so no frontal shield reduction

    // Step forward until transfix_bolt strikes target and applies fragileTimer
    const events = stepTicks(world, 20, { hasManualAim: true, aimDirX: 1, aimDirY: 0 });
    expect(target.fragileTimer).toBeGreaterThan(2.5);

    const arrowHits = events.filter(
      (e): e is Extract<SimEvent, { type: 'hit' }> =>
        e.type === 'hit' && e.enemyId === target.id && e.sourceId === 'silver_warbow',
    );
    // Baseline non-crit warbow damage is 24; once Fragile applies, arrows deal ~30 (+25%)!
    expect(arrowHits.some((h) => h.damage >= 29)).toBe(true);
  });

  it('progresses HoT Trait Trees I->IV->Tier V Capstones (Spread Volley V vs Taking Aim V) with mutual exclusivity', () => {
    const world = new SimWorld(createDefaultSave());
    world.selectClass('huntress_archer');
    world.startRun(705);

    const pMut = world.player as PlayerState;
    const rng = new SeededRng(42);

    // 1. Fresh level-up draft includes HoT Core Trait cards!
    const earlyDraft = generateDraftOptions(pMut, rng, false);
    expect(earlyDraft).toHaveLength(3);
    expect(earlyDraft.some((o) => o.kind === 'trait' && !o.isCapstone)).toBe(true);

    // 2. Invest 4 ranks across Weapon Proficiency (2 Piercing Shafts + 2 Pinpoint Aim)
    const applyTrait = (id: string) => {
      const opt: DraftOption = {
        id: `t_${id}`,
        kind: 'trait',
        targetId: id,
        title: id,
        subtitle: 'WEAPON',
        badge: 'TRAIT',
        description: '',
        accentColor: '#FFE600',
        tags: [],
      };
      expect(applyDraftOption(pMut, opt, world.save, world.events)).toBe(true);
    };
    applyTrait('wp_pierce');
    applyTrait('wp_pierce');
    applyTrait('wp_pinpoint');
    applyTrait('wp_pinpoint');

    // 3. Next draft IMMEDIATELY offers BOTH competing Tier V Capstones side-by-side!
    const capDraft = generateDraftOptions(pMut, rng, false);
    const spreadCard = capDraft.find((o) => o.targetId === 'wp_v_spread');
    const takingAimCard = capDraft.find((o) => o.targetId === 'wp_v_taking_aim');
    expect(spreadCard).toBeDefined();
    expect(takingAimCard).toBeDefined();
    expect(spreadCard!.badge).toBe('CAPSTONE');
    expect(spreadCard!.isCapstone).toBe(true);

    // 4. Pick Spread Volley V -> grants +2 base arrows & +28° spread cone and locks out Taking Aim V!
    expect(applyDraftOption(pMut, spreadCard!, world.save, world.events)).toBe(true);
    expect(pMut.baseArrowsBonus).toBe(2);
    expect(pMut.spreadAngleBonusDeg).toBe(28);

    // Exclusive sibling must be rejected and no longer offered!
    expect(applyDraftOption(pMut, takingAimCard!, world.save, world.events)).toBe(false);
    const postCapDraft = generateDraftOptions(pMut, rng, false);
    expect(postCapDraft.some((o) => o.targetId === 'wp_v_taking_aim')).toBe(false);
    expect(postCapDraft.some((o) => o.targetId === 'wp_v_spread')).toBe(false);
  });
});
