import type { InputFrame } from '@input/types';
import { coalesceXpGems, MAX_ACTIVE_GROUND_GEMS } from '@sim/pool/GemMerger';
import {
  createCircleCollisionResult,
  resolveCircleObstacles,
} from '@sim/spatial/MapCollision';
import { grantXp } from '@sim/systems/ProgressionSystem';
import {
  applyDamageToEnemy,
  enterSplitterFuse,
  type CombatContext,
} from '@sim/systems/ProjectileSystem';
import type { InteractableState } from '@sim/types';

/** Crisp arcade acceleration & deceleration constants (55ms accel / 65ms decel). */
const ACCEL_TIME_SEC = 0.055;
const DECEL_TIME_SEC = 0.065;
const KNOCKBACK_DECAY_RATE = 14;
const PYLON_ARM_FUSE_SEC = 0.35;
const PYLON_BLAST_RADIUS = 190;
const PYLON_RESPAWN_SEC = 55;
const XP_COMBO_WINDOW_SEC = 0.35;

const moveColRes = createCircleCollisionResult();

/**
 * Updates player timers, crisp 55ms/65ms locomotion (when not mid-dash),
 * map wall-sliding, Explosive Pylon fuses/respawns, XP gem suction & coalescing,
 * and enemy knockback/flash/status decay.
 *
 * Returns `true` if collecting XP triggered a Level-Up on this tick.
 */
export function updateMovementAndWorldTimers(
  ctx: CombatContext,
  input: InputFrame,
  dt: number,
  shieldRegenSec: number,
): boolean {
  const player = ctx.player;

  // Store previous position for 60 Hz render interpolation
  player.prevX = player.x;
  player.prevY = player.y;

  // Player status & defensive timers
  if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - dt);
  if (player.hitFlashTimer > 0) player.hitFlashTimer = Math.max(0, player.hitFlashTimer - dt);
  if (player.grazeBuffTimer > 0) player.grazeBuffTimer = Math.max(0, player.grazeBuffTimer - dt);
  if (player.hasteBuffTimer > 0) player.hasteBuffTimer = Math.max(0, player.hasteBuffTimer - dt);
  if (ctx.sparkPerkCooldown > 0) ctx.sparkPerkCooldown = Math.max(0, ctx.sparkPerkCooldown - dt);

  if (ctx.xpComboTimer > 0) {
    ctx.xpComboTimer -= dt;
    if (ctx.xpComboTimer <= 0) {
      ctx.xpComboStep = 0;
    }
  }

  // Shield Pip regeneration (e.g. Aegis Grimoire / gear perk)
  if (player.maxShieldPips > 0 && player.shieldPips < player.maxShieldPips && shieldRegenSec > 0) {
    player.shieldRegenTimer += dt;
    if (player.shieldRegenTimer >= shieldRegenSec) {
      player.shieldRegenTimer = 0;
      player.shieldPips += 1;
    }
  }

  // Gentle HoT Dedication HP Regeneration
  if (player.regenPerSec > 0 && player.hp > 0 && player.hp < player.maxHp) {
    player.hp = Math.min(player.maxHp, player.hp + player.regenPerSec * dt);
  }

  // Toggle Auto-Aim (Tab) & Auto-Attack (T)
  if (input.autoAimLockToggle) {
    player.autoAimLocked = !player.autoAimLocked;
    ctx.events.emit({
      type: 'callout',
      x: player.x,
      y: player.y - 34,
      text: player.autoAimLocked ? 'AUTO-AIM ON' : 'MANUAL AIM',
      color: player.autoAimLocked ? '#00F0FF' : '#FFE600',
      scale: 0.95,
    });
  }

  if (input.autoAttackToggle) {
    player.autoAttackEnabled = !player.autoAttackEnabled;
    ctx.events.emit({
      type: 'callout',
      x: player.x,
      y: player.y - 46,
      text: player.autoAttackEnabled ? 'AUTO-ATTACK ON' : 'MANUAL FIRE',
      color: player.autoAttackEnabled ? '#00F5A0' : '#FFE600',
      scale: 0.95,
    });
  }

  // Locomotion (DashSystem overrides velocity while dashActiveTimer > 0)
  if (player.dashActiveTimer <= 0) {
    let mx = input.moveX;
    let my = input.moveY;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }

    let maxSpeed = player.moveSpeed;
    if (player.hasteBuffTimer > 0) maxSpeed *= 1.25;
    if (player.mountActiveTimer > 0) {
      maxSpeed *= player.mountId === 'gale_manta' ? 1.65 : 1.6;
    }

    const targetVx = mx * maxSpeed;
    const targetVy = my * maxSpeed;
    const hasInput = len > 0.05;
    const rate = hasInput ? maxSpeed / ACCEL_TIME_SEC : maxSpeed / DECEL_TIME_SEC;
    const maxStep = rate * dt;

    const dvx = targetVx - player.vx;
    const dvy = targetVy - player.vy;
    const dvLen = Math.hypot(dvx, dvy);
    if (dvLen <= maxStep || dvLen < 1e-4) {
      player.vx = targetVx;
      player.vy = targetVy;
    } else {
      player.vx += (dvx / dvLen) * maxStep;
      player.vy += (dvy / dvLen) * maxStep;
    }

    if (hasInput) {
      player.facingAngle = Math.atan2(my, mx);
    }

    player.x += player.vx * dt;
    player.y += player.vy * dt;

    const canVault = player.mountActiveTimer > 0;
    player.isVaulting = canVault;
    resolveCircleObstacles(player.x, player.y, player.visualRadius - 2, canVault, ctx.map, moveColRes);
    player.x = moveColRes.x;
    player.y = moveColRes.y;
  }

  // Update Explosive Pylons (arming fuse -> chain detonation -> respawn)
  updateExplosivePylons(ctx, dt);

  // Update Enemy knockback decay, flash/squash recovery, and bleed DoT
  updateEnemySharedTimers(ctx, dt);

  // Update XP Gems (magnet pull, collection, pentatonic combo, gem merging)
  const leveledUp = updateXpGems(ctx, dt);

  return leveledUp;
}

/** Damages an Explosive Pylon; at 0 HP starts its 0.35s flash fuse toward chain detonation. */
export function damageExplosivePylon(
  ctx: CombatContext,
  inter: InteractableState,
  damage: number,
): void {
  if (inter.kind !== 'EXPLOSIVE_PYLON' || !inter.active || inter.armedTimer > 0) return;
  inter.hp -= damage;
  if (inter.hp <= 0) {
    inter.hp = 0;
    inter.armedTimer = PYLON_ARM_FUSE_SEC;
    inter.progress = 0;

    const tele = ctx.pools.telegraphs.acquire();
    if (tele) {
      tele.shape = 'circle';
      tele.x = inter.x;
      tele.y = inter.y;
      tele.angle = 0;
      tele.radius = PYLON_BLAST_RADIUS;
      tele.elapsed = 0;
      tele.duration = PYLON_ARM_FUSE_SEC;
      tele.color = '#FFE600';
      tele.ownerId = 0;
      tele.label = 'PYLON';
    }
  }
}

export function detonateExplosivePylon(ctx: CombatContext, inter: InteractableState): void {
  inter.active = false;
  inter.available = false;
  inter.armedTimer = 0;
  inter.progress = 0;
  inter.respawnTimer = PYLON_RESPAWN_SEC;

  const blastDmg = Math.round(
    115 * ctx.player.damageMult * (1 + (ctx.player.level - 1) * 0.1),
  );
  const count = ctx.spatialHash.queryRadius(inter.x, inter.y, PYLON_BLAST_RADIUS + 28, ctx.queryBuf);
  const enemies = ctx.pools.enemies.items;
  let enemiesHit = 0;

  for (let i = 0; i < count; i++) {
    const e = enemies[ctx.queryBuf[i]!]!;
    if (!e.active || e.hp <= 0) continue;
    const dx = e.x - inter.x;
    const dy = e.y - inter.y;
    const r = PYLON_BLAST_RADIUS + e.radius;
    if (dx * dx + dy * dy <= r * r) {
      enemiesHit++;
      applyDamageToEnemy(ctx, e, blastDmg, 'explosive_pylon', {
        bypassShield: true,
        knockback: 520,
        kbFromX: inter.x,
        kbFromY: inter.y,
        applyMarkSec: 3.0,
        heavyHitstop: true,
      });
    }
  }

  // Chain-detonate nearby active pylons!
  for (let j = 0; j < ctx.interactables.length; j++) {
    const other = ctx.interactables[j]!;
    if (
      other === inter ||
      other.kind !== 'EXPLOSIVE_PYLON' ||
      !other.active ||
      other.armedTimer > 0
    ) {
      continue;
    }
    const dx = other.x - inter.x;
    const dy = other.y - inter.y;
    if (dx * dx + dy * dy <= 225 * 225) {
      damageExplosivePylon(ctx, other, 99);
    }
  }

  ctx.events.emit({
    type: 'barrel_explode',
    interactableId: inter.id,
    x: inter.x,
    y: inter.y,
    radius: PYLON_BLAST_RADIUS,
    enemiesHit,
  });

  // Smashing an Explosive Pitch Barrel has a 45% chance to drop a +25 HP health orb
  if (ctx.rng.chance(0.45)) {
    ctx.spawnLootDrop(inter.x, inter.y, 'health_orb', 25);
  }

  if (enemiesHit >= 3) {
    ctx.events.emit({
      type: 'callout',
      x: inter.x,
      y: inter.y - 26,
      text: 'KABOOM!',
      color: '#FFE600',
      scale: 1.25,
    });
  }
}

function updateExplosivePylons(ctx: CombatContext, dt: number): void {
  const inters = ctx.interactables;
  for (let i = 0; i < inters.length; i++) {
    const inter = inters[i]!;
    if (inter.kind !== 'EXPLOSIVE_PYLON') continue;

    if (inter.active && inter.armedTimer > 0) {
      inter.armedTimer -= dt;
      inter.progress = Math.max(0, Math.min(1, 1 - inter.armedTimer / PYLON_ARM_FUSE_SEC));
      if (inter.armedTimer <= 0) {
        detonateExplosivePylon(ctx, inter);
      }
    } else if (!inter.active && inter.respawnTimer > 0) {
      inter.respawnTimer -= dt;
      if (inter.respawnTimer <= 0) {
        inter.active = true;
        inter.available = true;
        inter.hp = inter.maxHp;
        inter.armedTimer = 0;
        inter.progress = 0;
        inter.respawnTimer = 0;
      }
    }
  }
}

function updateEnemySharedTimers(ctx: CombatContext, dt: number): void {
  const pool = ctx.pools.enemies;
  const items = pool.items;
  const activeIndices = pool.activeIndices;
  const decay = Math.exp(-KNOCKBACK_DECAY_RATE * dt);
  const springLerp = Math.min(1, dt / 0.08);

  for (let k = pool.activeCount - 1; k >= 0; k--) {
    const slot = activeIndices[k]!;
    const e = items[slot]!;

    // Exponential knockback velocity decay (~90% decayed in 160ms)
    e.kbVx *= decay;
    e.kbVy *= decay;
    if (Math.abs(e.kbVx) < 1) e.kbVx = 0;
    if (Math.abs(e.kbVy) < 1) e.kbVy = 0;

    // Flash & squash-stretch spring recovery
    if (e.hitFlashTimer > 0) e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);
    if (e.hitFlashCooldown > 0) e.hitFlashCooldown = Math.max(0, e.hitFlashCooldown - dt);
    if (e.hitstopTimer > 0) e.hitstopTimer = Math.max(0, e.hitstopTimer - dt);

    e.squashX += (1 - e.squashX) * springLerp;
    e.squashY += (1 - e.squashY) * springLerp;

    if (e.buffedTimer > 0) e.buffedTimer = Math.max(0, e.buffedTimer - dt);
    if (e.markedTimer > 0) e.markedTimer = Math.max(0, e.markedTimer - dt);
    if (e.fragileTimer > 0) e.fragileTimer = Math.max(0, e.fragileTimer - dt);
    if (e.slowTimer > 0) e.slowTimer = Math.max(0, e.slowTimer - dt);

    // Bleed DoT tick (skip fusing splitters and invulnerable boss phase transitions)
    if (e.bleedTimer > 0 && e.bleedDps > 0 && e.state !== 'fuse') {
      if (e.role === 'boss' && ctx.boss.active && ctx.boss.invulnTimer > 0) {
        continue;
      }
      e.bleedTimer -= dt;
      const tickDmg = e.bleedDps * dt;
      e.hp -= tickDmg;
      if (e.role === 'boss' && ctx.boss.active && ctx.boss.enemyId === e.id) {
        ctx.boss.hp = Math.max(0, e.hp);
      }
      if (e.hp <= 0) {
        if (e.role === 'splitter') {
          enterSplitterFuse(ctx, e);
        } else {
          ctx.onEnemyKilled(e, 'bleed');
        }
      }
    }
  }
}

function updateXpGems(ctx: CombatContext, dt: number): boolean {
  const pool = ctx.pools.xpGems;
  const items = pool.items;
  const activeIndices = pool.activeIndices;
  const player = ctx.player;
  const magRadiusSq = player.pickupRadius * player.pickupRadius;
  const snapDistSq = 24 * 24;
  let leveledUp = false;

  for (let k = pool.activeCount - 1; k >= 0; k--) {
    const slot = activeIndices[k]!;
    const g = items[slot]!;
    g.prevX = g.x;
    g.prevY = g.y;
    g.age += dt;

    const dx = player.x - g.x;
    const dy = player.y - g.y;
    const distSq = dx * dx + dy * dy;

    if (!g.magnetized && distSq <= magRadiusSq) {
      g.magnetized = true;
    }

    if (g.magnetized) {
      const dist = Math.sqrt(distSq);
      if (distSq <= snapDistSq || dist < 1e-4) {
        ctx.xpComboStep = Math.min(16, ctx.xpComboStep + 1);
        ctx.xpComboTimer = XP_COMBO_WINDOW_SEC;
        ctx.events.emit({
          type: 'xp_pickup',
          x: g.x,
          y: g.y,
          value: g.value,
          tier: g.tier,
          comboStep: ctx.xpComboStep,
        });
        if (grantXp(player, g.value, ctx.events)) {
          leveledUp = true;
        }
        pool.releaseSlot(slot);
        continue;
      }

      const nx = dx / dist;
      const ny = dy / dist;
      // Snappy accelerating vacuum pull
      const speed = Math.min(760, Math.hypot(g.vx, g.vy) + 1150 * dt);
      g.vx = nx * speed;
      g.vy = ny * speed;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
    }
  }

  // Coalesce ground XP gems if active count exceeds cap (retains 100% XP)
  if (pool.activeCount > MAX_ACTIVE_GROUND_GEMS) {
    coalesceXpGems(pool, player.x, player.y, MAX_ACTIVE_GROUND_GEMS);
  }

  return leveledUp;
}
