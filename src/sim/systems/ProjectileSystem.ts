import { getEnemyDef } from '@data/index';
import type { LevelMapDef } from '@data/schemas';
import type { EventBus, LootDropKind } from '@engine/EventBus';
import type { SeededRng } from '@engine/Rng';
import type { SaveState } from '@sim/meta/SaveSchema';
import { EntityPools, ObjectPool } from '@sim/pool/EntityPools';
import {
  checkProjectileWallCollision,
  createProjectileCollisionResult,
} from '@sim/spatial/MapCollision';
import type { SpatialHash } from '@sim/spatial/SpatialHash';
import type {
  BossState,
  EnemyState,
  HazardState,
  InteractableState,
  PlayerState,
  ProjectileState,
} from '@sim/types';

export interface CombatContext {
  pools: EntityPools;
  spatialHash: SpatialHash;
  player: PlayerState;
  boss: BossState;
  map: LevelMapDef;
  interactables: InteractableState[];
  events: EventBus;
  rng: SeededRng;
  save: Readonly<SaveState>;
  godMode: boolean;
  elapsedSec: number;
  queryBuf: Int32Array;
  xpComboStep: number;
  xpComboTimer: number;
  sparkPerkCooldown: number;
  bossDefeated: boolean;
  onEnemyKilled: (enemy: EnemyState, killerSourceId?: string) => void;
  onPlayerDamaged: (damage: number, sourceX: number, sourceY: number) => void;
  onGrazeTriggered: (x: number, y: number, sourceType: 'enemy' | 'projectile' | 'shockwave') => void;
  onPylonDamaged: (inter: InteractableState, damage: number) => void;
  spawnXpGem: (x: number, y: number, value: number) => void;
  spawnLootDrop: (
    x: number,
    y: number,
    kind: LootDropKind,
    value: number,
    blueprintId?: string,
  ) => void;
}

export interface DamageEnemyOptions {
  isCrit?: boolean;
  forceCrit?: boolean;
  bypassShield?: boolean;
  knockback?: number;
  kbFromX?: number;
  kbFromY?: number;
  applyBleedDps?: number;
  applySlowSec?: number;
  applyMarkSec?: number;
  heavyHitstop?: boolean;
  suppressSparkProc?: boolean;
}

const projWallRes = createProjectileCollisionResult();

export function normalizeAngleDiff(a: number, b: number): number {
  let diff = a - b;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function hasTagPerk(player: PlayerState, tag: string): boolean {
  const perks = player.activeTagPerks;
  for (let i = 0; i < perks.length; i++) {
    if (perks[i]!.includes(tag)) return true;
  }
  return false;
}

/**
 * Idempotently transitions a Volatile Splitter (`Plague Abomination`) into its
 * unstoppable death fuse state. Subsequent damage/bleed/hitstop can NEVER reset
 * the fuse timer or revive the splitter back into chase state.
 */
export function enterSplitterFuse(ctx: CombatContext, enemy: EnemyState): void {
  if (!enemy.active || enemy.state === 'fuse') return;
  const def = getEnemyDef(enemy.defId);
  const fuseSec = def.params.fuseSec ?? 1.1;
  const explodeRadius = def.params.explodeRadius ?? 125;

  enemy.hp = 1;
  enemy.state = 'fuse';
  enemy.stateTimer = fuseSec;
  enemy.vx = 0;
  enemy.vy = 0;
  enemy.kbVx = 0;
  enemy.kbVy = 0;
  enemy.hitstopTimer = 0;
  enemy.bleedTimer = 0;
  enemy.bleedDps = 0;

  const tele = ctx.pools.telegraphs.acquire();
  if (tele) {
    tele.shape = 'circle';
    tele.x = enemy.x;
    tele.y = enemy.y;
    tele.angle = 0;
    tele.radius = explodeRadius;
    tele.elapsed = 0;
    tele.duration = fuseSec;
    tele.color = '#FFE600';
    tele.ownerId = enemy.id;
    tele.label = 'VOLATILE';
  }
}

/**
 * Unified enemy damage pipeline: Shielder 120° frontal armor, Marked/Buffed/Stun multipliers,
 * Crits, Tag Perks (Kinetic/Spark/Void), throttled 45ms hit-flash, squash-stretch,
 * vector-safe knockback, Splitter fuse intercept, and EventBus emission.
 */
export function applyDamageToEnemy(
  ctx: CombatContext,
  enemy: EnemyState,
  rawDamage: number,
  sourceId: string,
  opts: DamageEnemyOptions = {},
): boolean {
  if (!enemy.active) return false;
  if (enemy.state === 'fuse') return false;
  if (enemy.hp <= 0 || !Number.isFinite(enemy.hp)) {
    if (enemy.role === 'splitter') {
      enterSplitterFuse(ctx, enemy);
      return false;
    }
    ctx.onEnemyKilled(enemy, sourceId);
    return true;
  }
  if (enemy.role === 'boss' && ctx.boss.active && ctx.boss.invulnTimer > 0) return false;
  if (!Number.isFinite(rawDamage) || rawDamage <= 0) return false;

  const player = ctx.player;
  let dmg = rawDamage;
  let isArmorReduced = false;

  const srcX = opts.kbFromX ?? player.x;
  const srcY = opts.kbFromY ?? player.y;

  // 1. Shielder 120° frontal shield (60° each side of shieldArcAngle)
  if (enemy.role === 'shielder' && !opts.bypassShield) {
    const angleToSource = Math.atan2(srcY - enemy.y, srcX - enemy.x);
    if (Math.abs(normalizeAngleDiff(angleToSource, enemy.shieldArcAngle)) <= Math.PI / 3) {
      dmg *= 0.25;
      isArmorReduced = true;
    }
  }

  // 2. Status & vulnerability multipliers
  if (enemy.buffedTimer > 0) {
    dmg *= 0.8;
  }
  if (enemy.markedTimer > 0) {
    dmg *= 1.25;
  }
  if (enemy.fragileTimer > 0) {
    dmg *= 1.25;
  }
  if (enemy.state === 'stunned' || (enemy.role === 'charger' && enemy.state === 'recover')) {
    dmg *= hasTagPerk(player, 'kinetic') ? 1.5 : 1.35;
  }
  if (hasTagPerk(player, 'void') && (enemy.markedTimer > 0 || enemy.slowTimer > 0)) {
    dmg *= 1.15;
  }

  // 3. Crit resolution (Vanguard graze buff adds +30% crit chance)
  let isCrit = opts.forceCrit === true || opts.isCrit === true;
  if (!isCrit && opts.isCrit === undefined) {
    const effectiveCritChance = player.critChance + (player.grazeBuffTimer > 0 ? 0.3 : 0);
    if (effectiveCritChance > 0 && ctx.rng.chance(Math.min(0.95, effectiveCritChance))) {
      isCrit = true;
    }
  }
  if (isCrit) {
    dmg *= player.critDamageMult;
  }

  const finalDmg = Math.max(1, Math.round(dmg));
  enemy.hp -= finalDmg;
  player.damageDealt += finalDmg;

  if (enemy.role === 'boss' && ctx.boss.active && ctx.boss.enemyId === enemy.id) {
    ctx.boss.hp = Math.max(0, enemy.hp);
    ctx.boss.hitFlashTimer = 0.045;
  }

  // 4. Throttled 45ms hit-flash (120ms per-entity strobe cooldown) + squash-stretch
  if (enemy.hitFlashCooldown <= 0) {
    enemy.hitFlashTimer = 0.045;
    enemy.hitFlashCooldown = 0.12;
  }
  enemy.squashX = 1.14;
  enemy.squashY = 0.86;

  if (opts.heavyHitstop && enemy.role !== 'boss') {
    enemy.hitstopTimer = Math.max(enemy.hitstopTimer, 0.028);
  }

  // 5. Vector-safe knockback (always pushes away from player/blast center)
  let kbAngle: number | undefined;
  const baseKb = opts.knockback ?? 0;
  if (baseKb > 0 && enemy.knockbackMult > 0) {
    const kineticBonus = hasTagPerk(player, 'kinetic') ? 1.35 : 1.0;
    const dx = enemy.x - player.x;
    const dy = enemy.y - player.y;
    const dist = Math.hypot(dx, dy);
    const nx = dist > 0.01 ? dx / dist : Math.cos(player.aimAngle);
    const ny = dist > 0.01 ? dy / dist : Math.sin(player.aimAngle);
    const impulse = baseKb * enemy.knockbackMult * kineticBonus;
    enemy.kbVx += nx * impulse;
    enemy.kbVy += ny * impulse;
    kbAngle = Math.atan2(ny, nx);
  }

  // 6. Status ailments
  if (opts.applyMarkSec && opts.applyMarkSec > enemy.markedTimer) {
    enemy.markedTimer = opts.applyMarkSec;
  }
  if (opts.applySlowSec && opts.applySlowSec > enemy.slowTimer) {
    enemy.slowTimer = opts.applySlowSec;
  }
  if (opts.applyBleedDps && opts.applyBleedDps > 0) {
    enemy.bleedTimer = Math.max(enemy.bleedTimer, 3.0);
    enemy.bleedDps = Math.max(enemy.bleedDps, opts.applyBleedDps);
  }

  // 7. Events
  ctx.events.emit({
    type: 'hit',
    x: enemy.x,
    y: enemy.y,
    damage: finalDmg,
    enemyId: enemy.id,
    sourceId,
    isCrit,
    isArmorReduced,
    knockbackAngle: kbAngle,
  });

  if (isCrit) {
    ctx.events.emit({
      type: 'crit',
      x: enemy.x,
      y: enemy.y,
      damage: finalDmg,
      enemyId: enemy.id,
      sourceId,
    });

    // Halftone Edge passive: bleeding ink DoT on crit!
    for (let pi = 0; pi < player.passives.length; pi++) {
      const ps = player.passives[pi]!;
      if (ps.passiveId === 'crit_edge' && ps.level > 0) {
        const bleedDps = finalDmg * (0.2 * ps.level);
        enemy.bleedTimer = Math.max(enemy.bleedTimer, 3.0);
        enemy.bleedDps = Math.max(enemy.bleedDps, bleedDps);
        break;
      }
    }

    // Spark 2-piece tag perk: crits shave 0.08s off Active CDs & arc a spark zap (cooldown-gated)
    if (!opts.suppressSparkProc && ctx.sparkPerkCooldown <= 0 && hasTagPerk(player, 'spark')) {
      ctx.sparkPerkCooldown = 0.24;
      if (player.spells.weapon.cooldownRemaining > 0) {
        player.spells.weapon.cooldownRemaining = Math.max(0, player.spells.weapon.cooldownRemaining - 0.08);
      }
      if (player.spells.offhand.cooldownRemaining > 0) {
        player.spells.offhand.cooldownRemaining = Math.max(0, player.spells.offhand.cooldownRemaining - 0.08);
      }
      if (player.spells.mount.cooldownRemaining > 0) {
        player.spells.mount.cooldownRemaining = Math.max(0, player.spells.mount.cooldownRemaining - 0.08);
      }
      triggerSparkCritBounce(ctx, enemy, Math.max(6, Math.round(finalDmg * 0.35)));
    }
  }

  // 8. Death or Volatile Splitter fuse transition
  if (enemy.hp <= 0) {
    if (enemy.role === 'splitter') {
      enterSplitterFuse(ctx, enemy);
      return false;
    }

    ctx.onEnemyKilled(enemy, sourceId);
    return true;
  }

  return false;
}

function triggerSparkCritBounce(ctx: CombatContext, origin: EnemyState, dmg: number): void {
  const count = ctx.spatialHash.queryRadius(origin.x, origin.y, 175, ctx.queryBuf);
  const enemies = ctx.pools.enemies.items;
  let best: EnemyState | null = null;
  let bestDistSq = 175 * 175;

  for (let i = 0; i < count; i++) {
    const candidate = enemies[ctx.queryBuf[i]!]!;
    if (!candidate.active || candidate.id === origin.id || candidate.hp <= 0) continue;
    const dx = candidate.x - origin.x;
    const dy = candidate.y - origin.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = candidate;
    }
  }

  if (best) {
    const spark = ctx.pools.projectiles.acquire();
    if (spark) {
      spark.friendly = true;
      spark.kind = 'beam_spark';
      spark.sourceId = 'tag_spark';
      spark.x = origin.x;
      spark.y = origin.y;
      spark.prevX = origin.x;
      spark.prevY = origin.y;
      spark.vx = (best.x - origin.x) * 10;
      spark.vy = (best.y - origin.y) * 10;
      spark.angle = Math.atan2(best.y - origin.y, best.x - origin.x);
      spark.radius = 8;
      spark.damage = 0;
      spark.life = 0.1;
      spark.maxLife = 0.1;
      spark.color = '#FFE600';
      spark.accentColor = '#00F0FF';
    }
    applyDamageToEnemy(ctx, best, dmg, 'tag_spark', {
      isCrit: false,
      bypassShield: true,
      suppressSparkProc: true,
      knockback: 60,
    });
  }
}

/**
 * Applies incoming damage to the player, honoring god mode, dash/post-hit i-frames,
 * Mount 50% DR, Shield Pips, and 140u radial crowd pushback on hit.
 */
export function applyDamageToPlayer(
  ctx: CombatContext,
  rawDamage: number,
  sourceX: number,
  sourceY: number,
): boolean {
  const player = ctx.player;
  if (ctx.godMode) return false;
  if (player.invulnTimer > 0 || player.dashActiveTimer > 0) return false;

  // Gale Manta phase glide ignores contact hits smoothly
  let dmg = rawDamage;
  if (player.mountActiveTimer > 0) {
    dmg *= 0.5;
  }
  const finalDmg = Math.max(1, Math.round(dmg));

  // Radial pushback pulse (160u) on hurt prevents multi-mob pin/chain-deletion
  const nearby = ctx.spatialHash.queryRadius(player.x, player.y, 160, ctx.queryBuf);
  const enemies = ctx.pools.enemies.items;
  for (let i = 0; i < nearby; i++) {
    const e = enemies[ctx.queryBuf[i]!]!;
    if (!e.active || e.knockbackMult <= 0) continue;
    const dx = e.x - player.x;
    const dy = e.y - player.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 160 && dist > 0.01) {
      const push = 360 * e.knockbackMult;
      e.kbVx += (dx / dist) * push;
      e.kbVy += (dy / dist) * push;
    }
  }

  if (player.shieldPips > 0) {
    player.shieldPips -= 1;
    player.invulnTimer = 0.75;
    player.hitFlashTimer = 0.1;
    ctx.events.emit({
      type: 'player_hurt',
      x: player.x,
      y: player.y,
      damage: 0,
      hpRemaining: player.hp,
      maxHp: player.maxHp,
      shieldAbsorbed: true,
    });
    return true;
  }

  player.hp = Math.max(0, player.hp - finalDmg);
  player.invulnTimer = 1.0;
  player.hitFlashTimer = 0.14;

  ctx.events.emit({
    type: 'player_hurt',
    x: player.x,
    y: player.y,
    damage: finalDmg,
    hpRemaining: player.hp,
    maxHp: player.maxHp,
    shieldAbsorbed: false,
  });

  ctx.onPlayerDamaged(finalDmg, sourceX, sourceY);
  return true;
}

function hasAlreadyHit(proj: ProjectileState, enemyId: number): boolean {
  const arr = proj.hitEnemyIds;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] === enemyId) return true;
  }
  return false;
}

/**
 * Updates all pooled projectiles: linear movement, wall ricochets, enemy hits,
 * Explosive Pylon triggers, cleave arcs, orbitals, and Sniper enemy orb cover blocking.
 */
export function updateProjectiles(ctx: CombatContext, dt: number): void {
  const pool = ctx.pools.projectiles;
  const items = pool.items;
  const activeIndices = pool.activeIndices;
  const enemies = ctx.pools.enemies.items;
  const player = ctx.player;

  for (let k = pool.activeCount - 1; k >= 0; k--) {
    const slot = activeIndices[k]!;
    const p = items[slot]!;

    p.prevX = p.x;
    p.prevY = p.y;
    p.life -= dt;

    if (p.life <= 0) {
      pool.releaseSlot(slot);
      continue;
    }

    // Visual-only arc flashes (`beam_spark`) just decay cleanly
    if (p.kind === 'beam_spark' && p.damage <= 0) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      continue;
    }

    // Orbitals are positioned by AutoWeaponSystem; check collisions here
    if (p.kind === 'orbital') {
      const count = ctx.spatialHash.queryRadius(p.x, p.y, p.radius + 32, ctx.queryBuf);
      for (let i = 0; i < count; i++) {
        const e = enemies[ctx.queryBuf[i]!]!;
        if (!e.active || e.hp <= 0 || hasAlreadyHit(p, e.id)) continue;
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const hitDist = p.radius + e.radius;
        if (dx * dx + dy * dy <= hitDist * hitDist) {
          p.hitEnemyIds.push(e.id);
          applyDamageToEnemy(ctx, e, p.damage, p.sourceId, {
            isCrit: p.isCrit ? true : undefined,
            knockback: p.knockback,
            kbFromX: player.x,
            kbFromY: player.y,
          });
        }
      }
      continue;
    }

    // Integrate linear motion
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Friendly directional cleave / wave slash
    if (p.friendly && (p.kind === 'cleave_arc' || p.kind === 'wave_slash')) {
      const hitRadius = p.radius;
      const halfArc = (p.arcRadians ?? Math.PI * 0.65) * 0.5;
      const isWave = p.kind === 'wave_slash';
      const count = ctx.spatialHash.queryRadius(p.x, p.y, hitRadius + 36, ctx.queryBuf);

      for (let i = 0; i < count; i++) {
        const e = enemies[ctx.queryBuf[i]!]!;
        if (!e.active || e.hp <= 0 || hasAlreadyHit(p, e.id)) continue;
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const maxD = hitRadius + e.radius;
        if (dx * dx + dy * dy > maxD * maxD) continue;

        if (halfArc < Math.PI - 0.05) {
          const ang = Math.atan2(dy, dx);
          if (Math.abs(normalizeAngleDiff(ang, p.angle)) > halfArc) continue;
        }

        p.hitEnemyIds.push(e.id);
        const executeCrit = isWave && e.hp / e.maxHp < 0.3;
        applyDamageToEnemy(ctx, e, p.damage, p.sourceId, {
          forceCrit: executeCrit,
          isCrit: executeCrit ? true : p.isCrit ? true : undefined,
          bypassShield: true,
          knockback: p.knockback,
          kbFromX: p.x,
          kbFromY: p.y,
          heavyHitstop: isWave,
        });
      }

      // Cleaves also trigger Explosive Pylons!
      for (let j = 0; j < ctx.interactables.length; j++) {
        const inter = ctx.interactables[j]!;
        if (inter.kind !== 'EXPLOSIVE_PYLON' || !inter.active || inter.armedTimer > 0) continue;
        const dx = inter.x - p.x;
        const dy = inter.y - p.y;
        const r = hitRadius + inter.radius;
        if (dx * dx + dy * dy <= r * r) {
          ctx.onPylonDamaged(inter, 2);
        }
      }
      continue;
    }

    // Standard moving projectiles: wall / cover collision
    if (checkProjectileWallCollision(p.prevX, p.prevY, p.x, p.y, p.radius, ctx.map, projWallRes)) {
      if (p.friendly && p.bouncesLeft > 0) {
        p.bouncesLeft -= 1;
        p.x = projWallRes.x + projWallRes.normalX * 2;
        p.y = projWallRes.y + projWallRes.normalY * 2;
        const dot = p.vx * projWallRes.normalX + p.vy * projWallRes.normalY;
        p.vx -= 2 * dot * projWallRes.normalX;
        p.vy -= 2 * dot * projWallRes.normalY;
        p.angle = Math.atan2(p.vy, p.vx);
        p.hitEnemyIds.length = 0;

        // Pinball Barrage Lv 5 Evolution: wall/pillar bounce splits extra kinetic shards!
        if (p.sourceId === 'ricochet_repeater:wall_split') {
          const speed = Math.hypot(p.vx, p.vy) || 820;
          for (let s = 0; s < 2; s++) {
            const shard = pool.acquire();
            if (!shard) break;
            const spread = s === 0 ? -0.32 : 0.32;
            const ang = p.angle + spread;
            shard.friendly = true;
            shard.kind = 'bolt';
            shard.sourceId = 'ricochet_repeater:shard';
            shard.x = p.x;
            shard.y = p.y;
            shard.prevX = p.x;
            shard.prevY = p.y;
            shard.vx = Math.cos(ang) * speed;
            shard.vy = Math.sin(ang) * speed;
            shard.angle = ang;
            shard.radius = 5;
            shard.damage = Math.max(4, Math.round(p.damage * 0.65));
            shard.knockback = 120;
            shard.pierceLeft = 1;
            shard.bouncesLeft = 1;
            shard.life = 0.55;
            shard.maxLife = 0.55;
            shard.color = '#00F0FF';
            shard.accentColor = '#FFE600';
          }
        }
      } else {
        pool.releaseSlot(slot);
        continue;
      }
    }

    if (p.friendly) {
      // Check Explosive Pylons
      let consumed = false;
      for (let j = 0; j < ctx.interactables.length; j++) {
        const inter = ctx.interactables[j]!;
        if (inter.kind !== 'EXPLOSIVE_PYLON' || !inter.active || inter.armedTimer > 0) continue;
        const dx = inter.x - p.x;
        const dy = inter.y - p.y;
        const r = p.radius + inter.radius;
        if (dx * dx + dy * dy <= r * r) {
          ctx.onPylonDamaged(inter, 1);
          if (p.pierceLeft > 0) {
            p.pierceLeft -= 1;
          } else {
            pool.releaseSlot(slot);
            consumed = true;
          }
          break;
        }
      }
      if (consumed) continue;

      // Enemy hit check via SpatialHash
      const count = ctx.spatialHash.queryRadius(p.x, p.y, p.radius + 36, ctx.queryBuf);
      for (let i = 0; i < count; i++) {
        const e = enemies[ctx.queryBuf[i]!]!;
        if (!e.active || e.hp <= 0 || hasAlreadyHit(p, e.id)) continue;
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const hitR = p.radius + e.radius;
        if (dx * dx + dy * dy > hitR * hitR) continue;

        p.hitEnemyIds.push(e.id);
        const isTransfix = p.kind === 'transfix_bolt';
        if (isTransfix) {
          e.fragileTimer = Math.max(e.fragileTimer, 3.5);
        }
        applyDamageToEnemy(ctx, e, p.damage, p.sourceId, {
          // Phantom Needles roll crit strictly once at spawn so visuals, damage, and Soul Skewer splits stay 100% synced
          isCrit: p.kind === 'phantom_needle' ? p.isCrit : p.isCrit ? true : undefined,
          knockback: p.knockback,
          kbFromX: p.prevX,
          kbFromY: p.prevY,
          applySlowSec: p.sourceId === 'transfixion:lance' ? 1.4 : undefined,
        });

        // Soul Skewer Lv 5 Evolution: needle crits burst into 2 extra phantom shards!
        if (p.sourceId === 'phantom_needles:split' && p.isCrit) {
          const speed = Math.hypot(p.vx, p.vy) || 920;
          for (let s = 0; s < 2; s++) {
            const shard = pool.acquire();
            if (!shard) break;
            const ang = p.angle + (s === 0 ? -0.45 : 0.45);
            shard.friendly = true;
            shard.kind = 'phantom_needle';
            shard.sourceId = 'phantom_needles:shard';
            shard.x = e.x;
            shard.y = e.y;
            shard.prevX = e.x;
            shard.prevY = e.y;
            shard.vx = Math.cos(ang) * speed;
            shard.vy = Math.sin(ang) * speed;
            shard.angle = ang;
            shard.radius = 5;
            shard.damage = Math.max(4, Math.round(p.damage * 0.6));
            shard.knockback = 60;
            shard.pierceLeft = 2;
            shard.bouncesLeft = 0;
            shard.life = 0.45;
            shard.maxLife = 0.45;
            shard.color = '#A855F7';
            shard.accentColor = '#00F0FF';
            shard.hitEnemyIds.push(e.id);
          }
        }

        // Bounce toward next nearest unhit enemy if bounces remain
        if (p.bouncesLeft > 0) {
          p.bouncesLeft -= 1;
          const speed = Math.hypot(p.vx, p.vy) || 600;
          const nextTarget = findNearestUnhitEnemy(ctx, p, e.id, 300);
          if (nextTarget) {
            const ang = Math.atan2(nextTarget.y - p.y, nextTarget.x - p.x);
            p.vx = Math.cos(ang) * speed;
            p.vy = Math.sin(ang) * speed;
            p.angle = ang;
          }
          break;
        }

        if (p.pierceLeft > 0) {
          p.pierceLeft -= 1;
        } else {
          pool.releaseSlot(slot);
          consumed = true;
          break;
        }
      }
      if (consumed) continue;
    } else {
      // Hostile projectile vs player (hurtbox 12u + dash graze 35u)
      const dx = player.x - p.x;
      const dy = player.y - p.y;
      const distSq = dx * dx + dy * dy;
      const hitDist = player.hurtboxRadius + p.radius;

      if (player.dashActiveTimer > 0) {
        const grazeDist = 35 + p.radius;
        if (distSq <= grazeDist * grazeDist) {
          ctx.onGrazeTriggered(p.x, p.y, 'projectile');
        }
      } else if (distSq <= hitDist * hitDist) {
        applyDamageToPlayer(ctx, p.damage, p.x, p.y);
        pool.releaseSlot(slot);
        continue;
      }
    }
  }
}

function findNearestUnhitEnemy(
  ctx: CombatContext,
  proj: ProjectileState,
  excludeId: number,
  radius: number,
): EnemyState | null {
  const count = ctx.spatialHash.queryRadius(proj.x, proj.y, radius, ctx.queryBuf);
  const enemies = ctx.pools.enemies.items;
  let best: EnemyState | null = null;
  let bestDistSq = radius * radius;

  for (let i = 0; i < count; i++) {
    const e = enemies[ctx.queryBuf[i]!]!;
    if (!e.active || e.hp <= 0 || e.id === excludeId || hasAlreadyHit(proj, e.id)) continue;
    const dx = e.x - proj.x;
    const dy = e.y - proj.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      best = e;
    }
  }
  return best;
}

function distPointToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) return apx * apx + apy * apy;
  let t = (apx * abx + apy * aby) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

/**
 * Updates all pooled ground & boss hazards: acid_pool, gravity_well, static_trail,
 * enemy_zone, ember_strip, expanding shockwave_ring, and rotating cross_beam.
 */
export function updateHazards(ctx: CombatContext, dt: number): void {
  const pool = ctx.pools.hazards;
  const items = pool.items;
  const activeIndices = pool.activeIndices;
  const enemies = ctx.pools.enemies.items;
  const player = ctx.player;

  for (let k = pool.activeCount - 1; k >= 0; k--) {
    const slot = activeIndices[k]!;
    const h: HazardState = items[slot]!;

    h.life -= dt;
    if (h.life <= 0) {
      pool.releaseSlot(slot);
      continue;
    }

    h.tickTimer -= dt;

    if (h.friendly) {
      // Friendly hazards: acid_pool, gravity_well, static_trail
      if (h.kind === 'gravity_well') {
        const count = ctx.spatialHash.queryRadius(h.x, h.y, h.radius, ctx.queryBuf);
        const pull = h.pullStrength * dt;
        const doTick = h.tickTimer <= 0;
        for (let i = 0; i < count; i++) {
          const e = enemies[ctx.queryBuf[i]!]!;
          if (!e.active || e.hp <= 0 || e.state === 'fuse') continue;
          const dx = h.x - e.x;
          const dy = h.y - e.y;
          const dist = Math.hypot(dx, dy);
          if (dist > h.radius) continue;
          if (dist > 10 && e.knockbackMult > 0) {
            const strength = pull * Math.max(0.25, e.knockbackMult);
            e.x += (dx / dist) * strength;
            e.y += (dy / dist) * strength;
          }
          e.slowTimer = Math.max(e.slowTimer, 0.3);
          if (doTick) {
            applyDamageToEnemy(ctx, e, h.damagePerSec * 0.25, h.sourceId, {
              bypassShield: true,
              applyMarkSec: 1.5,
            });
          }
        }
        if (doTick) h.tickTimer = 0.25;
      } else if (h.kind === 'static_trail') {
        const ex = h.endX ?? h.x;
        const ey = h.endY ?? h.y;
        const midX = (h.x + ex) * 0.5;
        const midY = (h.y + ey) * 0.5;
        const halfLen = Math.hypot(ex - h.x, ey - h.y) * 0.5 + h.radius + 28;
        const doTick = h.tickTimer <= 0;
        const count = ctx.spatialHash.queryRadius(midX, midY, halfLen, ctx.queryBuf);

        for (let i = 0; i < count; i++) {
          const e = enemies[ctx.queryBuf[i]!]!;
          if (!e.active || e.hp <= 0 || e.state === 'fuse') continue;
          const d2 = distPointToSegmentSq(e.x, e.y, h.x, h.y, ex, ey);
          const hitR = h.radius + e.radius;
          if (d2 <= hitR * hitR) {
            e.slowTimer = Math.max(e.slowTimer, 0.45);
            if (doTick) {
              applyDamageToEnemy(ctx, e, h.damagePerSec * 0.25, h.sourceId, {
                bypassShield: true,
              });
            }
          }
        }
        if (doTick) h.tickTimer = 0.25;
      } else {
        // acid_pool (also supports Singularity Mire gentle pullStrength!)
        const doTick = h.tickTimer <= 0;
        const hasPull = h.pullStrength > 0;
        if (doTick || hasPull) {
          if (doTick) h.tickTimer = 0.32;
          const count = ctx.spatialHash.queryRadius(h.x, h.y, h.radius + 24, ctx.queryBuf);
          for (let i = 0; i < count; i++) {
            const e = enemies[ctx.queryBuf[i]!]!;
            if (!e.active || e.hp <= 0 || e.state === 'fuse') continue;
            const dx = h.x - e.x;
            const dy = h.y - e.y;
            const r = h.radius + e.radius;
            const distSq = dx * dx + dy * dy;
            if (distSq <= r * r) {
              e.slowTimer = Math.max(e.slowTimer, 0.65);
              if (hasPull && distSq > 100 && e.knockbackMult > 0) {
                const dist = Math.sqrt(distSq);
                const pullStep = h.pullStrength * Math.max(0.25, e.knockbackMult) * dt;
                e.x += (dx / dist) * pullStep;
                e.y += (dy / dist) * pullStep;
              }
              if (doTick) {
                applyDamageToEnemy(ctx, e, h.damagePerSec * 0.32, h.sourceId, {
                  bypassShield: true,
                  applyMarkSec: h.sourceId.includes('bloom') ? 1.5 : undefined,
                });
              }
            }
          }
        }
      }
      continue;
    }

    // Hostile hazards
    if (h.kind === 'shockwave_ring') {
      const expand = h.expandSpeed ?? 150;
      h.radius += expand * dt;
      const band = (h.width ?? 26) * 0.5;
      h.innerRadius = Math.max(0, h.radius - band * 2);

      if (h.maxRadius && h.radius > h.maxRadius) {
        pool.releaseSlot(slot);
        continue;
      }

      const dist = Math.hypot(player.x - h.x, player.y - h.y);
      if (Math.abs(dist - h.radius) <= band + player.hurtboxRadius) {
        if (
          player.dashActiveTimer > 0 ||
          (player.mountActiveTimer > 0 && player.mountId === 'gale_manta')
        ) {
          ctx.onGrazeTriggered(player.x, player.y, 'shockwave');
        } else {
          applyDamageToPlayer(ctx, h.damagePerSec, h.x, h.y);
        }
      }
    } else if (h.kind === 'cross_beam') {
      h.angle = (h.angle ?? 0) + (h.angularSpeed ?? 0.5) * dt;
      // Keep anchored to boss if boss is active
      if (ctx.boss.active) {
        h.x = ctx.boss.x;
        h.y = ctx.boss.y;
      }
      const len = h.length ?? 560;
      const halfW = (h.width ?? 22) * 0.5 + player.hurtboxRadius;
      const halfWSq = halfW * halfW;

      const c1 = Math.cos(h.angle);
      const s1 = Math.sin(h.angle);
      const c2 = -s1;
      const s2 = c1;

      const d1 = distPointToSegmentSq(
        player.x,
        player.y,
        h.x - c1 * len,
        h.y - s1 * len,
        h.x + c1 * len,
        h.y + s1 * len,
      );
      const d2 = distPointToSegmentSq(
        player.x,
        player.y,
        h.x - c2 * len,
        h.y - s2 * len,
        h.x + c2 * len,
        h.y + s2 * len,
      );

      if (d1 <= halfWSq || d2 <= halfWSq) {
        if (player.dashActiveTimer > 0) {
          ctx.onGrazeTriggered(player.x, player.y, 'shockwave');
        } else {
          applyDamageToPlayer(ctx, h.damagePerSec, h.x, h.y);
        }
      }
    } else {
      // enemy_zone or ember_strip
      if (h.tickTimer <= 0) {
        const dx = player.x - h.x;
        const dy = player.y - h.y;
        let overlapping = false;
        if (h.endX !== undefined && h.endY !== undefined) {
          const d2 = distPointToSegmentSq(player.x, player.y, h.x, h.y, h.endX, h.endY);
          const r = h.radius + player.hurtboxRadius;
          overlapping = d2 <= r * r;
        } else {
          const r = h.radius + player.hurtboxRadius;
          overlapping = dx * dx + dy * dy <= r * r;
        }

        if (overlapping) {
          h.tickTimer = 0.45;
          applyDamageToPlayer(ctx, h.damagePerSec, h.x, h.y);
        }
      }
    }
  }
}

/** Updates active Cape Decoys; explodes on expiry for AoE damage + heavy knockback. */
export function updateDecoys(ctx: CombatContext, dt: number): void {
  const pool = ctx.pools.decoys;
  const items = pool.items;
  const activeIndices = pool.activeIndices;
  const enemies = ctx.pools.enemies.items;

  for (let k = pool.activeCount - 1; k >= 0; k--) {
    const slot = activeIndices[k]!;
    const d = items[slot]!;
    d.life -= dt;
    if (d.life > 0) continue;

    // Detonate decoy!
    const count = ctx.spatialHash.queryRadius(d.x, d.y, d.detonateRadius + 24, ctx.queryBuf);
    for (let i = 0; i < count; i++) {
      const e = enemies[ctx.queryBuf[i]!]!;
      if (!e.active || e.hp <= 0) continue;
      const dx = e.x - d.x;
      const dy = e.y - d.y;
      const r = d.detonateRadius + e.radius;
      if (dx * dx + dy * dy <= r * r) {
        applyDamageToEnemy(ctx, e, d.detonateDamage, 'afterimage_cloak', {
          bypassShield: true,
          knockback: 360,
          kbFromX: d.x,
          kbFromY: d.y,
          heavyHitstop: true,
        });
      }
    }

    ctx.events.emit({
      type: 'callout',
      x: d.x,
      y: d.y - 24,
      text: 'DECOY BOOM!',
      color: '#00F0FF',
      scale: 1.05,
    });

    pool.releaseSlot(slot);
  }
}

/** Helper used by `AutoWeaponSystem` to clear hit lists on orbiting blades periodically. */
export function resetOrbitalHitHistory(pool: ObjectPool<ProjectileState>): void {
  const items = pool.items;
  const activeIndices = pool.activeIndices;
  for (let k = 0; k < pool.activeCount; k++) {
    const p = items[activeIndices[k]!]!;
    if (p.kind === 'orbital') {
      p.hitEnemyIds.length = 0;
    }
  }
}
