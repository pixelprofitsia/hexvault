import { getAutoWeaponDef } from '@data/index';
import type { AutoWeaponDef, EvolutionDef } from '@data/schemas';
import type { InputFrame } from '@input/types';
import {
  applyDamageToEnemy,
  hasTagPerk,
  type CombatContext,
} from '@sim/systems/ProjectileSystem';
import type { ActiveWeaponSlotState, EnemyState, ProjectileState } from '@sim/types';

/** Zero-GC scratch buffers for chain lightning bounces and orbital tracking. */
const chainVisitedIds = new Int32Array(32);

interface ComputedWeaponStats {
  damage: number;
  cooldownSec: number;
  range: number;
  area: number;
  count: number;
  speed: number;
  pierce: number;
  bounces: number;
  critBonus: number;
  evo: EvolutionDef | null;
}

const statsScratch: ComputedWeaponStats = {
  damage: 10,
  cooldownSec: 1,
  range: 100,
  area: 1,
  count: 1,
  speed: 500,
  pierce: 1,
  bounces: 0,
  critBonus: 0,
  evo: null,
};

interface PendingMultistrike {
  active: boolean;
  delaySec: number;
  weaponIndex: number;
}

const MULTISTRIKE_BUFFER_SIZE = 16;
const MULTISTRIKE_STAGGER_SEC = 0.065;

export class AutoWeaponSystem {
  private yoyoSlingTimer = 0;
  private orbitalHitResetTimer = 0;
  /** Zero-GC ring buffer for Halls of Torment staggered Multistrike follow-up volleys. */
  private readonly pendingBursts: PendingMultistrike[] = [];

  constructor() {
    for (let i = 0; i < MULTISTRIKE_BUFFER_SIZE; i++) {
      this.pendingBursts.push({ active: false, delaySec: 0, weaponIndex: 0 });
    }
  }

  reset(): void {
    this.yoyoSlingTimer = 0;
    this.orbitalHitResetTimer = 0;
    for (let i = 0; i < this.pendingBursts.length; i++) {
      this.pendingBursts[i]!.active = false;
      this.pendingBursts[i]!.delaySec = 0;
    }
  }

  /**
   * Halls of Torment Auto-Aim vs Manual Aim:
   * - When `autoAimLocked === true`: locks onto closest/highest-threat enemy inside 640u
   *   (unless an explicit one-frame touch drag-aim override arrived).
   * - When `autoAimLocked === false` (Manual Aim): strictly honors cursor / right-stick / touch manual aim.
   */
  updateAim(ctx: CombatContext, input: InputFrame): void {
    const player = ctx.player;
    const forceTouchAim = input.deviceType === 'touch' && input.hasManualAim;

    if (forceTouchAim || !player.autoAimLocked) {
      if (input.hasManualAim) {
        if (Math.hypot(input.aimDirX, input.aimDirY) > 0.1) {
          player.aimAngle = Math.atan2(input.aimDirY, input.aimDirX);
        } else {
          const dx = input.aimWorldX - player.x;
          const dy = input.aimWorldY - player.y;
          if (dx * dx + dy * dy > 4) {
            player.aimAngle = Math.atan2(dy, dx);
          }
        }
      }
      // In Manual Aim mode with no active cursor/stick input yet, keep current aimAngle steady
      if (!player.autoAimLocked) return;
      return;
    }

    // Smart Auto-Target: highest (threatWeight / dist) inside 640u
    const target = this.findBestTarget(ctx, player.x, player.y, 640);
    if (target) {
      player.aimAngle = Math.atan2(target.y - player.y, target.x - player.x);
    } else if (ctx.boss.active) {
      player.aimAngle = Math.atan2(ctx.boss.y - player.y, ctx.boss.x - player.x);
    } else {
      player.aimAngle = player.facingAngle;
    }
  }

  update(ctx: CombatContext, input: InputFrame, dt: number, skipAimUpdate = false): void {
    if (!skipAimUpdate) {
      this.updateAim(ctx, input);
    }

    const player = ctx.player;

    // Arc-Smith Class Rule: +35% fire rate while all 3 Active Spells are on cooldown!
    let arcSmithOverload = 0;
    if (
      player.classId === 'arc_smith' &&
      player.spells.weapon.cooldownRemaining > 0 &&
      player.spells.offhand.cooldownRemaining > 0 &&
      player.spells.mount.cooldownRemaining > 0
    ) {
      arcSmithOverload = 0.35;
    }
    const effectiveHaste = Math.max(0.45, player.hasteMult + arcSmithOverload);

    // Count Multishot passive stacks
    let multishotBonus = 0;
    for (let i = 0; i < player.passives.length; i++) {
      const ps = player.passives[i]!;
      if (ps.passiveId === 'multishot') {
        multishotBonus += ps.level;
      }
    }

    // Drain any queued staggered Multistrike follow-up bursts (zero GC)
    for (let b = 0; b < this.pendingBursts.length; b++) {
      const burst = this.pendingBursts[b]!;
      if (!burst.active) continue;
      burst.delaySec -= dt;
      if (burst.delaySec > 0) continue;
      burst.active = false;

      const slot = player.weapons[burst.weaponIndex];
      if (!slot) continue;
      const def = getAutoWeaponDef(slot.weaponId);
      const st = this.computeStats(
        slot,
        def,
        player,
        effectiveHaste,
        multishotBonus,
        burst.weaponIndex === 0,
      );
      this.dispatchWeaponFire(ctx, slot, def, st);
    }

    this.orbitalHitResetTimer -= dt;
    const resetOrbitalHits = this.orbitalHitResetTimer <= 0;
    if (resetOrbitalHits) {
      this.orbitalHitResetTimer = 0.28;
    }

    for (let i = 0; i < player.weapons.length; i++) {
      const slot = player.weapons[i]!;
      const def = getAutoWeaponDef(slot.weaponId);
      const isPrimary = i === 0;
      const st = this.computeStats(slot, def, player, effectiveHaste, multishotBonus, isPrimary);
      slot.maxCooldown = st.cooldownSec;

      if (def.archetype === 'orbital') {
        this.updateOrbitals(ctx, slot, def, st, dt, resetOrbitalHits);
        continue;
      }

      slot.cooldownTimer = Math.max(0, slot.cooldownTimer - dt);
      if (slot.cooldownTimer > 0) continue;

      // HoT Manual Attack mode: primary weapon stays primed at 0 cooldown until primaryFireHeld!
      if (isPrimary && !player.autoAttackEnabled && !input.primaryFireHeld) {
        continue;
      }

      slot.cooldownTimer = st.cooldownSec;
      this.dispatchWeaponFire(ctx, slot, def, st);

      // True HoT Multistrike: Primary weapon OR Phantom Needles roll staggered extra bursts!
      if ((isPrimary || def.archetype === 'phantom_needles') && player.multistrikeChance > 0) {
        const guaranteed = Math.floor(player.multistrikeChance);
        const frac = player.multistrikeChance - guaranteed;
        const extraBursts = Math.min(3, guaranteed + (ctx.rng.next() < frac ? 1 : 0));
        for (let m = 0; m < extraBursts; m++) {
          this.queueMultistrikeBurst(i, (m + 1) * MULTISTRIKE_STAGGER_SEC);
        }
      }
    }
  }

  private queueMultistrikeBurst(weaponIndex: number, delaySec: number): void {
    for (let i = 0; i < this.pendingBursts.length; i++) {
      const slot = this.pendingBursts[i]!;
      if (!slot.active) {
        slot.active = true;
        slot.weaponIndex = weaponIndex;
        slot.delaySec = delaySec;
        return;
      }
    }
  }

  private dispatchWeaponFire(
    ctx: CombatContext,
    slot: ActiveWeaponSlotState,
    def: AutoWeaponDef,
    st: ComputedWeaponStats,
  ): void {
    switch (def.archetype) {
      case 'cleave':
        this.fireCleave(ctx, slot, def, st);
        break;
      case 'ricochet':
        this.fireRicochet(ctx, slot, def, st);
        break;
      case 'warbow_volley':
        this.fireWarbowVolley(ctx, slot, def, st);
        break;
      case 'phantom_needles':
        this.firePhantomNeedles(ctx, slot, def, st);
        break;
      case 'transfixion':
        this.fireTransfixion(ctx, slot, def, st);
        break;
      case 'chain_arc':
        this.fireChainArc(ctx, slot, def, st);
        break;
      case 'ground_dot':
        this.fireGroundDot(ctx, slot, def, st);
        break;
      default:
        this.fireRicochet(ctx, slot, def, st);
        break;
    }
  }

  private computeStats(
    slot: ActiveWeaponSlotState,
    def: AutoWeaponDef,
    player: CombatContext['player'],
    effectiveHaste: number,
    multishotBonus: number,
    isPrimary: boolean,
  ): ComputedWeaponStats {
    const lvCap = Math.max(1, Math.min(4, slot.level));
    const lvDef = def.levels[lvCap - 1]!;

    let dmgMult = lvDef.dmgMult;
    let cdMult = lvDef.cdMult;
    let area = def.baseArea;
    let count = def.baseCount + multishotBonus + (isPrimary ? player.baseArrowsBonus : 0);
    let pierce = def.basePierce + (isPrimary ? player.forcePierceBonus : 0);
    let bounces = def.baseBounces ?? 0;
    let speed = def.baseSpeed;
    let critBonus = 0;

    // Accumulate incremental deltas from Lv 1..lvCap
    for (let k = 0; k < lvCap; k++) {
      const ld = def.levels[k]!;
      if (ld.areaDelta) area += ld.areaDelta;
      if (ld.countDelta) count += ld.countDelta;
      if (ld.pierceDelta) pierce += ld.pierceDelta;
      if (ld.bounceDelta) bounces += ld.bounceDelta;
    }

    let evo: EvolutionDef | null = null;
    if (slot.evolutionId) {
      for (let e = 0; e < def.evolutions.length; e++) {
        if (def.evolutions[e]!.id === slot.evolutionId) {
          evo = def.evolutions[e]!;
          break;
        }
      }
    }

    if (evo) {
      const m = evo.statMultipliers;
      if (m.dmgMult) dmgMult = m.dmgMult;
      if (m.cdMult) cdMult = m.cdMult;
      if (m.areaMult) area *= m.areaMult;
      if (m.countDelta) count += m.countDelta;
      if (m.pierceDelta) pierce += m.pierceDelta;
      if (m.bounceDelta) bounces += m.bounceDelta;
      if (m.speedMult) speed *= m.speedMult;
      if (m.critChanceBonus) critBonus += m.critChanceBonus;
    }

    const primaryDmgMult = isPrimary ? player.mainDamageMult : 1.0;
    statsScratch.damage = Math.max(
      2,
      Math.round(def.baseDamage * dmgMult * player.damageMult * primaryDmgMult),
    );
    statsScratch.cooldownSec = Math.max(0.11, (def.baseCooldownSec * cdMult) / effectiveHaste);
    statsScratch.range = def.baseRange * area * player.areaMult;
    statsScratch.area = area * player.areaMult;
    statsScratch.count = Math.max(1, Math.round(count));
    statsScratch.speed = speed;
    statsScratch.pierce = Math.max(0, Math.round(pierce));
    statsScratch.bounces = Math.max(0, Math.round(bounces));
    statsScratch.critBonus = critBonus;
    statsScratch.evo = evo;
    return statsScratch;
  }

  /**
   * Computes the exact incremental spawn-time crit probability so combined with
   * `applyDamageToEnemy`'s `player.critChance` roll, total crit equals `min(0.95, base + bonus)`
   * with zero double-roll inflation.
   */
  private rollIncrementalEvoCrit(ctx: CombatContext, critBonus: number): boolean {
    if (critBonus <= 0) return false;
    const base = Math.max(0, Math.min(0.95, ctx.player.critChance));
    const target = Math.min(0.95, base + critBonus);
    if (target <= base) return false;
    const incremental = Math.min(1, (target - base) / Math.max(0.05, 1 - base));
    return ctx.rng.chance(incremental);
  }

  private fireCleave(
    ctx: CombatContext,
    slot: ActiveWeaponSlotState,
    def: AutoWeaponDef,
    st: ComputedWeaponStats,
  ): void {
    const player = ctx.player;
    const evo = st.evo;
    const isGuillotine = evo?.mutationType === 'orbit_360_finisher';
    const isPhantomEcho = evo?.mutationType === 'piercing_ink_wave';
    const arcRad = isGuillotine ? Math.PI * 2 : (115 * Math.PI) / 180;
    const kb = 280 * (evo?.params?.knockbackMult ?? 1.0);
    const slashes = isGuillotine ? 1 : Math.min(3, st.count);

    for (let i = 0; i < slashes; i++) {
      const p = ctx.pools.projectiles.acquire();
      if (!p) break;
      // Alternating front & backhand cleave on multi-slash
      const ang =
        i === 0
          ? player.aimAngle
          : i === 1
            ? player.aimAngle + Math.PI
            : player.aimAngle + Math.PI * 0.5;
      const offset = isGuillotine ? 0 : 28;
      p.friendly = true;
      p.kind = 'cleave_arc';
      p.sourceId = def.id;
      p.x = player.x + Math.cos(ang) * offset;
      p.y = player.y + Math.sin(ang) * offset;
      p.prevX = p.x;
      p.prevY = p.y;
      p.vx = player.vx * 0.4;
      p.vy = player.vy * 0.4;
      p.angle = ang;
      p.radius = st.range;
      p.arcRadians = arcRad;
      p.damage = st.damage;
      p.isCrit = this.rollIncrementalEvoCrit(ctx, st.critBonus);
      p.knockback = kb;
      p.pierceLeft = 999;
      p.bouncesLeft = 0;
      p.life = 0.16;
      p.maxLife = 0.16;
      p.color = evo?.accentColor ?? def.accentColor;
      p.accentColor = '#00F0FF';
    }

    // Branch B Evolution (Phantom Echoes): launch twin piercing comic-ink shockwaves downrange!
    if (isPhantomEcho) {
      const waveSpeed = evo.params?.waveSpeed ?? 640;
      const waveRange = evo.params?.waveRange ?? 380;
      const waveLife = waveRange / waveSpeed;
      for (let w = 0; w < 2; w++) {
        const wave = ctx.pools.projectiles.acquire();
        if (!wave) break;
        const ang = player.aimAngle + (w === 0 ? -0.14 : 0.14);
        wave.friendly = true;
        wave.kind = 'wave_slash';
        wave.sourceId = `${def.id}:echo`;
        wave.x = player.x + Math.cos(ang) * 24;
        wave.y = player.y + Math.sin(ang) * 24;
        wave.prevX = wave.x;
        wave.prevY = wave.y;
        wave.vx = Math.cos(ang) * waveSpeed;
        wave.vy = Math.sin(ang) * waveSpeed;
        wave.angle = ang;
        wave.radius = 58 * player.areaMult;
        wave.arcRadians = Math.PI * 0.7;
        wave.damage = Math.round(st.damage * 0.85);
        wave.knockback = 240;
        wave.pierceLeft = evo.params?.wavePierce ?? 6;
        wave.bouncesLeft = 0;
        wave.life = waveLife;
        wave.maxLife = waveLife;
        wave.color = '#00F0FF';
        wave.accentColor = '#FFE600';
      }
    }

    ctx.events.emit({
      type: 'weapon_fire',
      weaponId: def.id,
      x: player.x,
      y: player.y,
      angle: player.aimAngle,
      count: slashes,
      evolved: evo !== null,
    });
  }

  private fireWarbowVolley(
    ctx: CombatContext,
    _slot: ActiveWeaponSlotState,
    def: AutoWeaponDef,
    st: ComputedWeaponStats,
  ): void {
    const player = ctx.player;
    const evo = st.evo;
    const isStarlight = evo?.mutationType === 'starlight_lance_arrow';
    const speed = st.speed || 920;
    const kb = (isStarlight ? 240 : 140) * (evo?.params?.knockbackMult ?? 1.0);
    const arrowCount = Math.max(1, st.count);

    // Spread cone widens naturally with extra arrows and Tier V Spread Volley (+28°)
    const baseSpreadDeg = arrowCount > 1 ? Math.min(28, (arrowCount - 1) * 7.5) : 0;
    const totalSpreadDeg = Math.min(
      76,
      Math.max(baseSpreadDeg, evo?.params?.spreadDeg ?? 0) + player.spreadAngleBonusDeg,
    );
    const spreadRad = (totalSpreadDeg * Math.PI) / 180;

    for (let i = 0; i < arrowCount; i++) {
      const p = ctx.pools.projectiles.acquire();
      if (!p) break;
      const frac = arrowCount > 1 ? i / (arrowCount - 1) - 0.5 : 0;
      const ang = player.aimAngle + frac * spreadRad;
      p.friendly = true;
      p.kind = 'silver_arrow';
      p.sourceId = def.id;
      p.x = player.x + Math.cos(ang) * 20;
      p.y = player.y + Math.sin(ang) * 20;
      p.prevX = p.x;
      p.prevY = p.y;
      p.vx = Math.cos(ang) * speed;
      p.vy = Math.sin(ang) * speed;
      p.angle = ang;
      p.radius = isStarlight ? 12 * Math.min(1.5, st.area) : 8;
      p.damage = st.damage;
      p.isCrit = this.rollIncrementalEvoCrit(ctx, st.critBonus);
      p.knockback = kb;
      p.pierceLeft = st.pierce;
      p.bouncesLeft = st.bounces;
      p.life = Math.max(0.65, st.range / speed);
      p.maxLife = p.life;
      p.color = evo?.accentColor ?? def.accentColor;
      p.accentColor = '#FFE600';
    }

    ctx.events.emit({
      type: 'weapon_fire',
      weaponId: def.id,
      x: player.x,
      y: player.y,
      angle: player.aimAngle,
      count: arrowCount,
      evolved: evo !== null,
    });
  }

  private firePhantomNeedles(
    ctx: CombatContext,
    _slot: ActiveWeaponSlotState,
    def: AutoWeaponDef,
    st: ComputedWeaponStats,
  ): void {
    const player = ctx.player;
    const evo = st.evo;
    const isCritSplit = evo?.mutationType === 'needle_crit_split';
    const speed = st.speed || 980;
    const count = Math.max(2, st.count);
    const spreadDeg = evo?.params?.spreadDeg ?? 28;
    const spreadRad = (spreadDeg * Math.PI) / 180;

    for (let i = 0; i < count; i++) {
      const p = ctx.pools.projectiles.acquire();
      if (!p) break;
      const frac = count > 1 ? i / (count - 1) - 0.5 : 0;
      const ang = player.aimAngle + frac * spreadRad;
      p.friendly = true;
      p.kind = 'phantom_needle';
      p.sourceId = isCritSplit ? 'phantom_needles:split' : def.id;
      p.x = player.x + Math.cos(ang) * 16;
      p.y = player.y + Math.sin(ang) * 16;
      p.prevX = p.x;
      p.prevY = p.y;
      p.vx = Math.cos(ang) * speed;
      p.vy = Math.sin(ang) * speed;
      p.angle = ang;
      p.radius = 6;
      p.damage = st.damage;
      p.isCrit = ctx.rng.chance(Math.min(0.95, player.critChance + st.critBonus));
      p.knockback = 85;
      p.pierceLeft = st.pierce;
      p.bouncesLeft = 0;
      p.life = Math.max(0.55, st.range / speed);
      p.maxLife = p.life;
      p.color = evo?.accentColor ?? def.accentColor;
      p.accentColor = '#00F0FF';
    }

    ctx.events.emit({
      type: 'weapon_fire',
      weaponId: def.id,
      x: player.x,
      y: player.y,
      angle: player.aimAngle,
      count,
      evolved: evo !== null,
    });
  }

  private fireTransfixion(
    ctx: CombatContext,
    _slot: ActiveWeaponSlotState,
    def: AutoWeaponDef,
    st: ComputedWeaponStats,
  ): void {
    const player = ctx.player;
    const evo = st.evo;
    const isLance = evo?.mutationType === 'wide_transfix_lance';
    const speed = st.speed || 840;
    const count = Math.max(1, st.count);
    const spreadRad = count > 1 ? (20 * Math.PI) / 180 : 0;

    for (let i = 0; i < count; i++) {
      const p = ctx.pools.projectiles.acquire();
      if (!p) break;
      const frac = count > 1 ? i / (count - 1) - 0.5 : 0;
      const ang = player.aimAngle + frac * spreadRad;
      p.friendly = true;
      p.kind = 'transfix_bolt';
      p.sourceId = isLance ? 'transfixion:lance' : def.id;
      p.x = player.x + Math.cos(ang) * 18;
      p.y = player.y + Math.sin(ang) * 18;
      p.prevX = p.x;
      p.prevY = p.y;
      p.vx = Math.cos(ang) * speed;
      p.vy = Math.sin(ang) * speed;
      p.angle = ang;
      p.radius = isLance ? 14 * Math.min(1.5, st.area) : 9;
      p.damage = st.damage;
      p.isCrit = this.rollIncrementalEvoCrit(ctx, st.critBonus);
      p.knockback = 130;
      p.pierceLeft = st.pierce;
      p.bouncesLeft = 0;
      p.life = Math.max(0.65, st.range / speed);
      p.maxLife = p.life;
      p.color = evo?.accentColor ?? def.accentColor;
      p.accentColor = '#FFE600';
    }

    ctx.events.emit({
      type: 'weapon_fire',
      weaponId: def.id,
      x: player.x,
      y: player.y,
      angle: player.aimAngle,
      count,
      evolved: evo !== null,
    });
  }

  private fireRicochet(
    ctx: CombatContext,
    _slot: ActiveWeaponSlotState,
    def: AutoWeaponDef,
    st: ComputedWeaponStats,
  ): void {
    const player = ctx.player;
    const evo = st.evo;
    const isWallSplit = evo?.mutationType === 'wall_split_ricochet';
    const isRailgun = evo?.mutationType === 'hyper_pierce_beam';
    const spreadStep = isRailgun ? 0.08 : 0.13;
    const speed = st.speed || 780;
    const kb = (isRailgun ? 240 : 140) * (evo?.params?.knockbackMult ?? 1.0);

    for (let i = 0; i < st.count; i++) {
      const p = ctx.pools.projectiles.acquire();
      if (!p) break;
      const offset = (i - (st.count - 1) * 0.5) * spreadStep;
      const ang = player.aimAngle + offset;
      p.friendly = true;
      p.kind = 'bolt';
      p.sourceId = isWallSplit ? 'ricochet_repeater:wall_split' : def.id;
      p.x = player.x + Math.cos(ang) * 18;
      p.y = player.y + Math.sin(ang) * 18;
      p.prevX = p.x;
      p.prevY = p.y;
      p.vx = Math.cos(ang) * speed;
      p.vy = Math.sin(ang) * speed;
      p.angle = ang;
      p.radius = isRailgun ? 10 : 7;
      p.damage = st.damage;
      p.isCrit = this.rollIncrementalEvoCrit(ctx, st.critBonus);
      p.knockback = kb;
      p.pierceLeft = st.pierce;
      p.bouncesLeft = st.bounces;
      p.life = Math.max(0.65, st.range / speed + st.bounces * 0.2);
      p.maxLife = p.life;
      p.color = evo?.accentColor ?? def.accentColor;
      p.accentColor = '#FFE600';
    }

    ctx.events.emit({
      type: 'weapon_fire',
      weaponId: def.id,
      x: player.x,
      y: player.y,
      angle: player.aimAngle,
      count: st.count,
      evolved: evo !== null,
    });
  }

  private updateOrbitals(
    ctx: CombatContext,
    slot: ActiveWeaponSlotState,
    def: AutoWeaponDef,
    st: ComputedWeaponStats,
    dt: number,
    resetHits: boolean,
  ): void {
    const player = ctx.player;
    const evo = st.evo;
    const rpmSpeed = st.speed || 3.6;
    slot.orbitAngle = (slot.orbitAngle + rpmSpeed * dt) % (Math.PI * 2);

    const orbitRadius = Math.max(72, def.baseRange * Math.min(1.8, st.area));
    const bladeRadius = 17 * Math.min(1.6, st.area);
    const kb = 220 * (evo?.params?.knockbackMult ?? 1.0);

    // Gather currently active orbital projectiles belonging to this weapon
    const pool = ctx.pools.projectiles;
    const items = pool.items;
    const active = pool.activeIndices;
    let found = 0;

    for (let k = pool.activeCount - 1; k >= 0; k--) {
      const pSlot = active[k]!;
      const p = items[pSlot]!;
      if (p.kind !== 'orbital' || p.sourceId !== def.id) continue;

      if (found >= st.count) {
        pool.releaseSlot(pSlot);
        continue;
      }

      const ang = slot.orbitAngle + (found / st.count) * Math.PI * 2;
      p.prevX = p.x;
      p.prevY = p.y;
      p.x = player.x + Math.cos(ang) * orbitRadius;
      p.y = player.y + Math.sin(ang) * orbitRadius;
      p.angle = ang + Math.PI * 0.5;
      p.radius = bladeRadius;
      p.damage = st.damage;
      p.knockback = kb;
      p.life = 1.0;
      p.maxLife = 1.0;
      p.color = evo?.accentColor ?? def.accentColor;
      if (resetHits) p.hitEnemyIds.length = 0;
      found++;
    }

    // Spawn missing blades up to `st.count`
    while (found < st.count) {
      const p = pool.acquire();
      if (!p) break;
      const ang = slot.orbitAngle + (found / st.count) * Math.PI * 2;
      p.friendly = true;
      p.kind = 'orbital';
      p.sourceId = def.id;
      p.x = player.x + Math.cos(ang) * orbitRadius;
      p.y = player.y + Math.sin(ang) * orbitRadius;
      p.prevX = p.x;
      p.prevY = p.y;
      p.vx = 0;
      p.vy = 0;
      p.angle = ang + Math.PI * 0.5;
      p.radius = bladeRadius;
      p.damage = st.damage;
      p.knockback = kb;
      p.pierceLeft = 999;
      p.bouncesLeft = 0;
      p.life = 1.0;
      p.maxLife = 1.0;
      p.color = evo?.accentColor ?? def.accentColor;
      p.accentColor = '#FFE600';
      found++;
    }

    // Branch B Evolution (Ricochet Yo-Yo): periodically slings a bouncing disc outward!
    if (evo?.mutationType === 'crit_launch_yoyo') {
      this.yoyoSlingTimer -= dt;
      if (this.yoyoSlingTimer <= 0) {
        this.yoyoSlingTimer = evo.params?.slingIntervalSec ?? 1.15;
        const yoyo = pool.acquire();
        if (yoyo) {
          const speed = evo.params?.slingSpeed ?? 640;
          const ang = player.aimAngle;
          yoyo.friendly = true;
          yoyo.kind = 'bolt';
          yoyo.sourceId = `${def.id}:yoyo`;
          yoyo.x = player.x + Math.cos(ang) * 26;
          yoyo.y = player.y + Math.sin(ang) * 26;
          yoyo.prevX = yoyo.x;
          yoyo.prevY = yoyo.y;
          yoyo.vx = Math.cos(ang) * speed;
          yoyo.vy = Math.sin(ang) * speed;
          yoyo.angle = ang;
          yoyo.radius = 18 * Math.min(1.4, st.area);
          yoyo.damage = Math.round(st.damage * 1.6);
          yoyo.isCrit = ctx.rng.chance(Math.min(0.95, player.critChance + st.critBonus));
          yoyo.knockback = 280;
          yoyo.pierceLeft = 5;
          yoyo.bouncesLeft = st.bounces || 3;
          yoyo.life = 1.35;
          yoyo.maxLife = 1.35;
          yoyo.color = '#A855F7';
          yoyo.accentColor = '#FFE600';
        }
      }
    }
  }

  private fireChainArc(
    ctx: CombatContext,
    _slot: ActiveWeaponSlotState,
    def: AutoWeaponDef,
    st: ComputedWeaponStats,
  ): void {
    const player = ctx.player;
    const evo = st.evo;
    const isSuperNova = evo?.mutationType === 'super_chain_nova';
    const isOverchargeSpire = evo?.mutationType === 'marked_thunder_strike';

    const first = this.findBestTarget(ctx, player.x, player.y, st.range);
    if (!first) return;

    const sparkExtra = hasTagPerk(player, 'spark') ? 2 : 0;
    const maxJumps = Math.min(24, st.count + sparkExtra);
    const jumpRadius = 230 * Math.min(1.75, st.area);

    let visitedCount = 0;
    let curX = player.x;
    let curY = player.y;
    let current: EnemyState | null = first;
    let lastTarget: EnemyState = first;

    while (current && visitedCount < maxJumps) {
      chainVisitedIds[visitedCount++] = current.id;
      lastTarget = current;

      // Spawn crackling visual arc segment for renderer
      const arc = ctx.pools.projectiles.acquire();
      if (arc) {
        arc.friendly = true;
        arc.kind = 'beam_spark';
        arc.sourceId = def.id;
        arc.x = curX;
        arc.y = curY;
        arc.prevX = curX;
        arc.prevY = curY;
        arc.vx = (current.x - curX) * 9;
        arc.vy = (current.y - curY) * 9;
        arc.angle = Math.atan2(current.y - curY, current.x - curX);
        arc.radius = 9;
        arc.damage = 0;
        arc.life = 0.11;
        arc.maxLife = 0.11;
        arc.color = evo?.accentColor ?? def.accentColor;
        arc.accentColor = '#FFE600';
      }

      const forceCrit =
        st.critBonus > 0 && ctx.rng.chance(Math.min(0.95, player.critChance + st.critBonus));

      applyDamageToEnemy(ctx, current, st.damage, def.id, {
        isCrit: forceCrit ? true : undefined,
        bypassShield: true,
        knockback: 95,
        kbFromX: curX,
        kbFromY: curY,
        applySlowSec: 0.45,
        applyMarkSec: isOverchargeSpire ? (evo?.params?.markDurationSec ?? 4.0) : undefined,
      });

      // Branch B Evolution (Overcharge Spire): AoE thunderbolt blast on struck target!
      if (isOverchargeSpire) {
        const blastR = (evo.params?.blastRadius ?? 125) * player.areaMult;
        this.applyElectricSplash(
          ctx,
          current.x,
          current.y,
          blastR,
          Math.round(st.damage * 0.7),
          def.id,
          current.id,
          evo.params?.markDurationSec ?? 4.0,
        );
      }

      curX = current.x;
      curY = current.y;
      current = this.findNextChainTarget(ctx, curX, curY, jumpRadius, visitedCount);
    }

    // Branch A Evolution (Tesla Cascade): electric nova on final chain target!
    if (isSuperNova && visitedCount > 0) {
      const novaR = (evo.params?.novaRadius ?? 135) * player.areaMult;
      const novaDmg = Math.round(st.damage * (evo.params?.novaDmgMult ?? 1.3));
      this.applyElectricSplash(ctx, lastTarget.x, lastTarget.y, novaR, novaDmg, def.id, -1, 0);
    }

    ctx.events.emit({
      type: 'weapon_fire',
      weaponId: def.id,
      x: player.x,
      y: player.y,
      angle: Math.atan2(first.y - player.y, first.x - player.x),
      count: visitedCount,
      evolved: evo !== null,
    });
  }

  private applyElectricSplash(
    ctx: CombatContext,
    cx: number,
    cy: number,
    radius: number,
    dmg: number,
    sourceId: string,
    excludeId: number,
    markSec: number,
  ): void {
    const count = ctx.spatialHash.queryRadius(cx, cy, radius + 24, ctx.queryBuf);
    const enemies = ctx.pools.enemies.items;
    for (let i = 0; i < count; i++) {
      const e = enemies[ctx.queryBuf[i]!]!;
      if (!e.active || e.hp <= 0 || e.id === excludeId) continue;
      const dx = e.x - cx;
      const dy = e.y - cy;
      const r = radius + e.radius;
      if (dx * dx + dy * dy <= r * r) {
        applyDamageToEnemy(ctx, e, dmg, sourceId, {
          bypassShield: true,
          knockback: 140,
          kbFromX: cx,
          kbFromY: cy,
          applyMarkSec: markSec > 0 ? markSec : undefined,
        });
      }
    }
  }

  private fireGroundDot(
    ctx: CombatContext,
    _slot: ActiveWeaponSlotState,
    def: AutoWeaponDef,
    st: ComputedWeaponStats,
  ): void {
    const player = ctx.player;
    const evo = st.evo;
    const isBloom = evo?.mutationType === 'chain_death_puddle';
    const isMire = evo?.mutationType === 'pulling_ink_mire';
    const poolCount = Math.min(4, st.count);

    for (let i = 0; i < poolCount; i++) {
      const h = ctx.pools.hazards.acquire();
      if (!h) break;

      let tx: number;
      let ty: number;
      const target = i === 0 ? this.findBestTarget(ctx, player.x, player.y, st.range) : null;
      if (target) {
        tx = target.x;
        ty = target.y;
      } else {
        const ang = player.aimAngle + ctx.rng.range(-Math.PI, Math.PI);
        const dist = ctx.rng.range(70, Math.min(280, st.range));
        tx = player.x + Math.cos(ang) * dist;
        ty = player.y + Math.sin(ang) * dist;
      }

      const inset = ctx.map.perimeterInset + 40;
      h.friendly = true;
      h.kind = 'acid_pool';
      h.sourceId = isBloom ? 'acid_ink_pool:bloom' : def.id;
      h.x = Math.max(inset, Math.min(ctx.map.width - inset, tx));
      h.y = Math.max(inset, Math.min(ctx.map.height - inset, ty));
      h.radius = 78 * Math.min(2.1, st.area);
      h.damagePerSec = st.damage * 2.1;
      h.slowPct = isMire ? (evo.params?.slowPct ?? 0.45) : isBloom ? 0.3 : 0.2;
      h.pullStrength = isMire ? (evo.params?.pullStrength ?? 185) : 0;
      h.life = 3.6;
      h.maxLife = 3.6;
      h.tickTimer = 0.05;
      h.color = evo?.accentColor ?? def.accentColor;
    }

    ctx.events.emit({
      type: 'weapon_fire',
      weaponId: def.id,
      x: player.x,
      y: player.y,
      angle: player.aimAngle,
      count: poolCount,
      evolved: evo !== null,
    });
  }

  private findBestTarget(
    ctx: CombatContext,
    originX: number,
    originY: number,
    radius: number,
  ): EnemyState | null {
    const count = ctx.spatialHash.queryRadius(originX, originY, radius, ctx.queryBuf);
    const enemies = ctx.pools.enemies.items;
    const radiusSq = radius * radius;
    let best: EnemyState | null = null;
    let bestScore = -1;

    for (let i = 0; i < count; i++) {
      const e = enemies[ctx.queryBuf[i]!]!;
      if (!e.active || e.hp <= 0) continue;
      const dx = e.x - originX;
      const dy = e.y - originY;
      const d2 = dx * dx + dy * dy;
      if (d2 > radiusSq) continue;

      const dist = Math.sqrt(d2);
      const roleWeight =
        e.role === 'boss'
          ? 5.0
          : e.role === 'shielder'
            ? 3.2
            : e.role === 'sniper'
              ? 2.5
              : e.role === 'splitter'
                ? 2.4
                : e.role === 'charger'
                  ? 2.2
                  : 1.0;
      const eliteMult = e.isElite ? 2.2 : 1.0;
      const score = (roleWeight * eliteMult) / Math.max(36, dist);
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }

    return best;
  }

  private findNextChainTarget(
    ctx: CombatContext,
    originX: number,
    originY: number,
    radius: number,
    visitedCount: number,
  ): EnemyState | null {
    const count = ctx.spatialHash.queryRadius(originX, originY, radius, ctx.queryBuf);
    const enemies = ctx.pools.enemies.items;
    let best: EnemyState | null = null;
    let bestDistSq = radius * radius;

    for (let i = 0; i < count; i++) {
      const e = enemies[ctx.queryBuf[i]!]!;
      if (!e.active || e.hp <= 0) continue;

      let seen = false;
      for (let v = 0; v < visitedCount; v++) {
        if (chainVisitedIds[v] === e.id) {
          seen = true;
          break;
        }
      }
      if (seen) continue;

      const dx = e.x - originX;
      const dy = e.y - originY;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = e;
      }
    }

    return best;
  }
}
