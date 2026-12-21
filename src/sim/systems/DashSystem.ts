import { getGearDef } from '@data/index';
import type { InputFrame } from '@input/types';
import {
  createCircleCollisionResult,
  resolveCircleObstacles,
} from '@sim/spatial/MapCollision';
import { applyDamageToEnemy, type CombatContext } from '@sim/systems/ProjectileSystem';

/** Canonical M1 Dash parameters (60 Hz locked feel). */
export const DASH_TRAVEL_SEC = 0.155;
export const DASH_IFRAMES_SEC = 0.22;
export const DASH_LOCKOUT_SEC = 0.15;
export const DASH_INPUT_BUFFER_SEC = 0.12; // 7 ticks @ 60 Hz
export const DASH_START_SPEED = 2100;
export const DASH_GRAZE_RADIUS = 35;
export const DASH_GRAZE_CD_REFUND_SEC = 0.5;

const dashColRes = createCircleCollisionResult();

export class DashSystem {
  private dashBufferTimer = 0;
  private bufferedHasDashAim = false;
  private bufferedDashDirX = 0;
  private bufferedDashDirY = 0;
  private grazedThisDash = false;
  /** Zero-GC set of enemy IDs zapped during the active dash pass. */
  private readonly dashedEnemyIds = new Int32Array(32);
  private dashedEnemyCount = 0;

  reset(): void {
    this.dashBufferTimer = 0;
    this.bufferedHasDashAim = false;
    this.bufferedDashDirX = 0;
    this.bufferedDashDirY = 0;
    this.grazedThisDash = false;
    this.dashedEnemyCount = 0;
  }

  /**
   * Triggers Comic Graze bonus (callable from DashSystem enemy/projectile scan
   * or ProjectileSystem/HazardSystem shockwave ring graze).
   */
  triggerGraze(
    ctx: CombatContext,
    x: number,
    y: number,
    sourceType: 'enemy' | 'projectile' | 'shockwave',
  ): void {
    if (this.grazedThisDash) return;
    this.grazedThisDash = true;

    const player = ctx.player;
    // Refund 0.5s of dash cooldown (or immediately restore 1 charge if nearly ready)
    if (player.dashCharges < player.maxDashCharges) {
      player.dashRechargeTimer -= DASH_GRAZE_CD_REFUND_SEC;
      if (player.dashRechargeTimer <= 0) {
        player.dashCharges = Math.min(player.maxDashCharges, player.dashCharges + 1);
        player.dashRechargeTimer =
          player.dashCharges < player.maxDashCharges ? player.dashRechargeDuration : 0;
      }
    }

    ctx.events.emit({
      type: 'graze',
      x,
      y,
      cdRefundSec: DASH_GRAZE_CD_REFUND_SEC,
      sourceType,
    });

    ctx.events.emit({
      type: 'callout',
      x: player.x,
      y: player.y - 36,
      text: 'GRAZE!',
      color: '#00F0FF',
      scale: 1.05,
    });

    // Vanguard Class Rule: Dash-Graze refunds 35% cooldown on all active spells + +30% crit for 3s!
    if (player.classId === 'vanguard') {
      const slots = [player.spells.weapon, player.spells.offhand, player.spells.mount];
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i]!;
        if (s.cooldownRemaining > 0) {
          s.cooldownRemaining = Math.max(0, s.cooldownRemaining - s.cooldownMax * 0.35);
        }
      }
      player.grazeBuffTimer = 3.0;
    }
  }

  update(ctx: CombatContext, input: InputFrame, dt: number): void {
    const player = ctx.player;

    // 1. Sequential dash charge recharge
    if (player.dashCharges < player.maxDashCharges) {
      player.dashRechargeTimer -= dt;
      if (player.dashRechargeTimer <= 0) {
        player.dashCharges += 1;
        if (player.dashCharges < player.maxDashCharges) {
          player.dashRechargeTimer += player.dashRechargeDuration;
        } else {
          player.dashRechargeTimer = 0;
        }
      }
    }

    if (player.dashLockoutTimer > 0) {
      player.dashLockoutTimer = Math.max(0, player.dashLockoutTimer - dt);
    }

    // 2. 120ms input buffer (preserving directional touch drag-aim vector across buffered frames)
    if (input.dashPressed) {
      this.dashBufferTimer = DASH_INPUT_BUFFER_SEC;
      if (input.hasDashAim) {
        const aimLen = Math.hypot(input.dashDirX, input.dashDirY);
        if (aimLen > 0.05) {
          this.bufferedHasDashAim = true;
          this.bufferedDashDirX = input.dashDirX / aimLen;
          this.bufferedDashDirY = input.dashDirY / aimLen;
        } else {
          this.bufferedHasDashAim = false;
        }
      } else {
        this.bufferedHasDashAim = false;
      }
    } else if (this.dashBufferTimer > 0) {
      this.dashBufferTimer = Math.max(0, this.dashBufferTimer - dt);
      if (this.dashBufferTimer <= 0) {
        this.bufferedHasDashAim = false;
      }
    }

    // 3. Initiate new Dash if buffered & ready
    if (
      this.dashBufferTimer > 0 &&
      player.dashActiveTimer <= 0 &&
      player.dashLockoutTimer <= 0 &&
      player.dashCharges > 0
    ) {
      this.startDash(ctx, input);
    }

    // 4. Advance active dash burst
    if (player.dashActiveTimer > 0) {
      player.dashActiveTimer -= dt;
      const progress = Math.max(0, Math.min(1, 1 - player.dashActiveTimer / player.dashDuration));
      // Quadratic ease-out position curve: starts at 2100 u/s, settles seamlessly into moveSpeed (~185u total)
      const speed = player.moveSpeed + (DASH_START_SPEED - player.moveSpeed) * (1 - progress);
      player.vx = player.dashDirX * speed;
      player.vy = player.dashDirY * speed;
      player.x += player.vx * dt;
      player.y += player.vy * dt;
      player.isVaulting = true;

      // Vaults LOW_BARRIER obstacles cleanly; still respects SOLID_WALL & perimeter
      resolveCircleObstacles(player.x, player.y, player.visualRadius - 2, true, ctx.map, dashColRes);
      player.x = dashColRes.x;
      player.y = dashColRes.y;

      this.scanDashInteractions(ctx);

      if (player.dashActiveTimer <= 0) {
        player.dashActiveTimer = 0;
        this.finishDash(ctx);
      }
    }
  }

  private startDash(ctx: CombatContext, input: InputFrame): void {
    const player = ctx.player;
    this.dashBufferTimer = 0;
    this.grazedThisDash = false;
    this.dashedEnemyCount = 0;

    let dx: number;
    let dy: number;

    if (this.bufferedHasDashAim) {
      dx = this.bufferedDashDirX;
      dy = this.bufferedDashDirY;
      this.bufferedHasDashAim = false;
    } else if (input.hasDashAim && Math.hypot(input.dashDirX, input.dashDirY) > 0.05) {
      const aimLen = Math.hypot(input.dashDirX, input.dashDirY);
      dx = input.dashDirX / aimLen;
      dy = input.dashDirY / aimLen;
    } else {
      dx = input.moveX;
      dy = input.moveY;
      const len = Math.hypot(dx, dy);
      if (len > 0.15) {
        dx /= len;
        dy /= len;
      } else {
        dx = Math.cos(player.facingAngle);
        dy = Math.sin(player.facingAngle);
      }
    }

    player.dashDirX = dx;
    player.dashDirY = dy;
    player.facingAngle = Math.atan2(dy, dx);
    player.dashStartX = player.x;
    player.dashStartY = player.y;
    player.dashDuration = DASH_TRAVEL_SEC;
    player.dashActiveTimer = DASH_TRAVEL_SEC;
    player.dashLockoutTimer = DASH_LOCKOUT_SEC;
    player.invulnTimer = Math.max(player.invulnTimer, DASH_IFRAMES_SEC);
    player.isVaulting = true;

    const wasFull = player.dashCharges === player.maxDashCharges;
    player.dashCharges = Math.max(0, player.dashCharges - 1);
    if (wasFull) {
      player.dashRechargeTimer = player.dashRechargeDuration;
    }

    // Immediate Cape Hook on dash launch (Decoy spawns at origin!)
    const capeDef = getGearDef(player.equippedGear.cape);
    const hook = capeDef?.dashHook;
    if (hook && hook.type === 'decoy_burst') {
      this.spawnAfterimageDecoy(ctx, player.dashStartX, player.dashStartY, hook.params);
    }

    ctx.events.emit({
      type: 'dash',
      fromX: player.dashStartX,
      fromY: player.dashStartY,
      toX: player.dashStartX + dx * 185,
      toY: player.dashStartY + dy * 185,
      dirX: dx,
      dirY: dy,
      capeId: player.equippedGear.cape,
      chargesRemaining: player.dashCharges,
    });
  }

  private scanDashInteractions(ctx: CombatContext): void {
    const player = ctx.player;
    const enemies = ctx.pools.enemies.items;
    const capeDef = getGearDef(player.equippedGear.cape);
    const isStaticTrail = capeDef?.dashHook?.type === 'static_trail';

    // 1. Check enemies for Comic Graze & Slipstream Mantle dash-through zap
    const count = ctx.spatialHash.queryRadius(player.x, player.y, DASH_GRAZE_RADIUS + 36, ctx.queryBuf);
    for (let i = 0; i < count; i++) {
      const e = enemies[ctx.queryBuf[i]!]!;
      if (!e.active || e.hp <= 0) continue;
      const dx = e.x - player.x;
      const dy = e.y - player.y;
      const distSq = dx * dx + dy * dy;

      const grazeR = DASH_GRAZE_RADIUS + e.radius;
      if (!this.grazedThisDash && distSq <= grazeR * grazeR) {
        this.triggerGraze(ctx, e.x, e.y, 'enemy');
      }

      if (isStaticTrail && this.dashedEnemyCount < 32) {
        const passR = player.visualRadius + e.radius + 10;
        if (distSq <= passR * passR && !this.hasDashedEnemy(e.id)) {
          this.dashedEnemyIds[this.dashedEnemyCount++] = e.id;
          const zapDmg = Math.round(24 * player.damageMult * (1 + (player.level - 1) * 0.08));
          applyDamageToEnemy(ctx, e, zapDmg, player.equippedGear.cape, {
            bypassShield: true,
            applySlowSec: 1.4,
            knockback: 110,
          });
        }
      }
    }

    // 2. Dashing past Explosive Pylons arms them immediately!
    for (let j = 0; j < ctx.interactables.length; j++) {
      const inter = ctx.interactables[j]!;
      if (inter.kind !== 'EXPLOSIVE_PYLON' || !inter.active || inter.armedTimer > 0) continue;
      const dx = inter.x - player.x;
      const dy = inter.y - player.y;
      const r = player.visualRadius + inter.radius + 14;
      if (dx * dx + dy * dy <= r * r) {
        ctx.onPylonDamaged(inter, 99);
      }
    }
  }

  private finishDash(ctx: CombatContext): void {
    const player = ctx.player;
    const capeDef = getGearDef(player.equippedGear.cape);
    const hook = capeDef?.dashHook;

    if (hook) {
      if (hook.type === 'static_trail') {
        const trail = ctx.pools.hazards.acquire();
        if (trail) {
          const livePower = player.damageMult * (1 + (player.level - 1) * 0.08);
          trail.friendly = true;
          trail.kind = 'static_trail';
          trail.sourceId = player.equippedGear.cape;
          trail.x = player.dashStartX;
          trail.y = player.dashStartY;
          trail.endX = player.x;
          trail.endY = player.y;
          trail.radius = (hook.params.width ?? 44) * player.areaMult;
          trail.damagePerSec = Math.round(32 * (hook.params.dpsCoeff ?? 0.75) * livePower);
          trail.slowPct = hook.params.slowPct ?? 0.35;
          trail.pullStrength = 0;
          trail.life = hook.params.durationSec ?? 1.8;
          trail.maxLife = trail.life;
          trail.tickTimer = 0.05;
          trail.color = '#00F0FF';
        }
      } else if (hook.type === 'decoy_burst' || hook.type === 'xp_vacuum_haste') {
        const vacuumR = (hook.params.xpVacuumWidth ?? hook.params.vacuumRadius ?? 200) * player.areaMult;
        this.vacuumGemsAlongDash(ctx, vacuumR);
        player.hasteBuffTimer = Math.max(player.hasteBuffTimer, hook.params.hasteDurationSec ?? 2.0);
      }
    }

    // Safe nearest-edge pushout if dash ended while overlapping a LOW_BARRIER
    if (player.mountActiveTimer <= 0) {
      player.isVaulting = false;
      resolveCircleObstacles(player.x, player.y, player.visualRadius - 2, false, ctx.map, dashColRes);
      player.x = dashColRes.x;
      player.y = dashColRes.y;
    }
  }

  private spawnAfterimageDecoy(
    ctx: CombatContext,
    x: number,
    y: number,
    params: Record<string, number>,
  ): void {
    const decoy = ctx.pools.decoys.acquire();
    if (!decoy) return;
    const player = ctx.player;
    const livePower = player.damageMult * (1 + (player.level - 1) * 0.08);
    decoy.x = x;
    decoy.y = y;
    decoy.radius = 20;
    decoy.tauntRadius = params.tauntRadius ?? 240;
    decoy.life = params.decoyDurationSec ?? params.durationSec ?? 1.2;
    decoy.maxLife = decoy.life;
    const dmgCoeff = params.detonateDamageCoeff ?? 1.9;
    decoy.detonateDamage = Math.round(32 * dmgCoeff * livePower);
    decoy.detonateRadius = (params.detonateRadius ?? 145) * player.areaMult;
    decoy.color = '#00F0FF';
  }

  private vacuumGemsAlongDash(ctx: CombatContext, radius: number): void {
    const player = ctx.player;
    const midX = (player.dashStartX + player.x) * 0.5;
    const midY = (player.dashStartY + player.y) * 0.5;
    const rSq = radius * radius;
    const gems = ctx.pools.xpGems.items;
    const active = ctx.pools.xpGems.activeIndices;

    for (let k = 0; k < ctx.pools.xpGems.activeCount; k++) {
      const g = gems[active[k]!]!;
      if (g.magnetized) continue;
      const dx = g.x - midX;
      const dy = g.y - midY;
      if (dx * dx + dy * dy <= rSq) {
        g.magnetized = true;
      }
    }
  }

  private hasDashedEnemy(id: number): boolean {
    for (let i = 0; i < this.dashedEnemyCount; i++) {
      if (this.dashedEnemyIds[i] === id) return true;
    }
    return false;
  }
}
