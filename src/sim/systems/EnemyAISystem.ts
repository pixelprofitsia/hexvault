import { getEnemyDef } from '@data/index';
import {
  createCircleCollisionResult,
  resolveCircleObstacles,
} from '@sim/spatial/MapCollision';
import {
  applyDamageToEnemy,
  applyDamageToPlayer,
  enterSplitterFuse,
  normalizeAngleDiff,
  type CombatContext,
} from '@sim/systems/ProjectileSystem';
import type { EnemyState } from '@sim/types';

const enemyColRes = createCircleCollisionResult();
const sepBuf = new Int32Array(32);

export class EnemyAISystem {
  private tetherScanTimer = 0;

  reset(): void {
    this.tetherScanTimer = 0;
  }

  update(ctx: CombatContext, dt: number): void {
    const pool = ctx.pools.enemies;
    const items = pool.items;
    const active = pool.activeIndices;
    const player = ctx.player;
    const decoys = ctx.pools.decoys.items;
    const activeDecoys = ctx.pools.decoys.activeIndices;
    const decoyCount = ctx.pools.decoys.activeCount;

    this.tetherScanTimer -= dt;
    const doTetherScan = this.tetherScanTimer <= 0;
    if (doTetherScan) {
      this.tetherScanTimer = 0.25;
    }

    // Budgeted separation: at extreme horde counts (>700), alternate separation ticks to stay < 4ms
    const fullSeparation = pool.activeCount <= 700;
    const parity = Math.floor(ctx.elapsedSec * 60) & 1;

    for (let k = pool.activeCount - 1; k >= 0; k--) {
      if (k >= pool.activeCount) {
        k = pool.activeCount - 1;
        if (k < 0) break;
      }
      const slot = active[k]!;
      const e = items[slot]!;
      if (!e.active) continue;

      // Boss AI is driven separately by BossSystem
      if (e.role === 'boss') continue;

      e.prevX = e.x;
      e.prevY = e.y;

      // 1. Volatile Splitter death fuse countdown ALWAYS runs unconditionally every tick
      // (NEVER paused by hitstop, bleed, slow, or gravity pulls!)
      if (e.state === 'fuse') {
        e.hitstopTimer = 0;
        e.vx = 0;
        e.vy = 0;
        e.kbVx = 0;
        e.kbVy = 0;
        e.stateTimer -= dt;
        const fuseSec = getEnemyDef(e.defId).params.fuseSec ?? 1.1;
        const progress = Math.max(0, Math.min(1, 1 - e.stateTimer / Math.max(0.1, fuseSec)));
        const swell = 1 + progress * 0.42;
        e.squashX = swell;
        e.squashY = swell;
        if (e.stateTimer <= 0) {
          this.detonateSplitter(ctx, e);
        }
        continue;
      }

      // 2. Ironclad non-boss death safety net: guarantees ZERO immortal 0-HP enemies can ever chase!
      if (e.hp <= 0 || !Number.isFinite(e.hp)) {
        if (e.role === 'splitter') {
          enterSplitterFuse(ctx, e);
        } else {
          ctx.onEnemyKilled(e, 'cleanup');
        }
        continue;
      }

      // Per-entity hitstop micro-freeze (world stays locked 60 FPS)
      if (e.hitstopTimer > 0) continue;

      if (e.attackCooldown > 0) {
        e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      }

      // Wall-stunned or recovery states
      if (e.state === 'stunned' || e.state === 'recover') {
        e.stateTimer -= dt;
        e.vx *= 0.85;
        e.vy *= 0.85;
        e.x += (e.vx + e.kbVx) * dt;
        e.y += (e.vy + e.kbVy) * dt;
        resolveCircleObstacles(e.x, e.y, e.radius, false, ctx.map, enemyColRes);
        e.x = enemyColRes.x;
        e.y = enemyColRes.y;
        if (e.stateTimer <= 0) {
          e.state = 'chase';
        }
        continue;
      }

      // Determine target: nearest taunting Decoy in range, else Player
      let targetX = player.x;
      let targetY = player.y;
      if (decoyCount > 0) {
        for (let di = 0; di < decoyCount; di++) {
          const dec = decoys[activeDecoys[di]!]!;
          const ddx = dec.x - e.x;
          const ddy = dec.y - e.y;
          if (ddx * ddx + ddy * ddy <= dec.tauntRadius * dec.tauntRadius) {
            targetX = dec.x;
            targetY = dec.y;
            break;
          }
        }
      }

      const speedMult = (e.buffedTimer > 0 ? 1.25 : 1.0) * (e.slowTimer > 0 ? 0.65 : 1.0);
      const effSpeed = e.speed * speedMult;

      switch (e.role) {
        case 'charger':
          this.updateCharger(ctx, e, targetX, targetY, effSpeed, dt);
          break;
        case 'sniper':
          this.updateSniper(ctx, e, targetX, targetY, effSpeed, dt);
          break;
        case 'shielder':
          this.updateShielder(ctx, e, targetX, targetY, effSpeed, dt, doTetherScan);
          break;
        case 'swarmer':
        case 'splitter':
        default:
          this.updateSwarmerLike(
            ctx,
            e,
            slot,
            targetX,
            targetY,
            effSpeed,
            dt,
            fullSeparation || (slot & 1) === parity,
          );
          break;
      }

      // Contact damage check vs player (skipped while phasing on Gale Manta or dashing)
      if (
        e.active &&
        e.hp > 0 &&
        player.dashActiveTimer <= 0 &&
        !(player.mountActiveTimer > 0 && player.mountId === 'gale_manta')
      ) {
        const dx = player.x - e.x;
        const dy = player.y - e.y;
        const hitR = player.hurtboxRadius + e.radius - 2;
        if (dx * dx + dy * dy <= hitR * hitR) {
          applyDamageToPlayer(ctx, e.contactDamage, e.x, e.y);
        }
      }
    }
  }

  private updateSwarmerLike(
    ctx: CombatContext,
    e: EnemyState,
    selfSlot: number,
    targetX: number,
    targetY: number,
    effSpeed: number,
    dt: number,
    doSeparation: boolean,
  ): void {
    const dx = targetX - e.x;
    const dy = targetY - e.y;
    const dist = Math.hypot(dx, dy);
    let dirX = dist > 0.01 ? dx / dist : 0;
    let dirY = dist > 0.01 ? dy / dist : 0;

    // Local flocking separation via SpatialHash so hordes never collapse into 1 death-pixel
    if (doSeparation) {
      const sepRadius = e.radius * 2.05;
      const sepRadSq = sepRadius * sepRadius;
      const count = ctx.spatialHash.queryRadius(e.x, e.y, sepRadius, sepBuf);
      const enemies = ctx.pools.enemies.items;
      let sepX = 0;
      let sepY = 0;
      let pushes = 0;

      for (let i = 0; i < count && pushes < 6; i++) {
        const otherSlot = sepBuf[i]!;
        if (otherSlot === selfSlot) continue;
        const o = enemies[otherSlot]!;
        if (!o.active) continue;
        const ox = e.x - o.x;
        const oy = e.y - o.y;
        const d2 = ox * ox + oy * oy;
        if (d2 > 0.01 && d2 < sepRadSq) {
          const d = Math.sqrt(d2);
          const w = (sepRadius - d) / sepRadius;
          sepX += (ox / d) * w;
          sepY += (oy / d) * w;
          pushes++;
        }
      }

      if (pushes > 0) {
        dirX += sepX * 1.15;
        dirY += sepY * 1.15;
        const nLen = Math.hypot(dirX, dirY);
        if (nLen > 0.01) {
          dirX /= nLen;
          dirY /= nLen;
        }
      }
    }

    e.vx = dirX * effSpeed;
    e.vy = dirY * effSpeed;
    e.facingAngle = Math.atan2(dirY, dirX);

    e.x += (e.vx + e.kbVx) * dt;
    e.y += (e.vy + e.kbVy) * dt;

    resolveCircleObstacles(e.x, e.y, e.radius, false, ctx.map, enemyColRes);
    e.x = enemyColRes.x;
    e.y = enemyColRes.y;
  }

  private updateCharger(
    ctx: CombatContext,
    e: EnemyState,
    targetX: number,
    targetY: number,
    effSpeed: number,
    dt: number,
  ): void {
    const def = getEnemyDef(e.defId);
    const triggerDist = def.params.triggerDist ?? 320;
    const windupSec = def.params.windupSec ?? 1.15;
    const chargeSpeed = def.params.chargeSpeed ?? 280;
    const chargeDist = def.params.chargeDist ?? 360;
    const wallStunSec = def.params.wallStunSec ?? 1.7;
    const recoverSec = def.params.recoverSec ?? 1.0;
    const cooldownSec = def.params.cooldownSec ?? 4.0;

    if (e.state === 'windup') {
      e.vx = 0;
      e.vy = 0;
      e.stateTimer -= dt;
      e.x += e.kbVx * 0.3 * dt;
      e.y += e.kbVy * 0.3 * dt;
      if (e.stateTimer <= 0) {
        e.state = 'charge';
        e.stateTimer = chargeDist / chargeSpeed;
        e.vx = Math.cos(e.facingAngle) * chargeSpeed;
        e.vy = Math.sin(e.facingAngle) * chargeSpeed;
      }
      return;
    }

    if (e.state === 'charge') {
      e.stateTimer -= dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;

      // Bowl through allied Swarmers dramatically while charging!
      const count = ctx.spatialHash.queryRadius(e.x, e.y, e.radius + 26, ctx.queryBuf);
      const enemies = ctx.pools.enemies.items;
      for (let i = 0; i < count; i++) {
        const ally = enemies[ctx.queryBuf[i]!]!;
        if (!ally.active || ally.id === e.id || ally.role !== 'swarmer') continue;
        const dx = ally.x - e.x;
        const dy = ally.y - e.y;
        const d = Math.hypot(dx, dy);
        if (d < e.radius + ally.radius + 8 && d > 0.01) {
          ally.kbVx += (dx / d) * 340;
          ally.kbVy += (dy / d) * 340;
        }
      }

      resolveCircleObstacles(e.x, e.y, e.radius, false, ctx.map, enemyColRes);
      e.x = enemyColRes.x;
      e.y = enemyColRes.y;

      // Wall impact -> 1.5s vulnerable stun!
      if (enemyColRes.hitSolidWall) {
        e.state = 'stunned';
        e.stateTimer = wallStunSec;
        e.attackCooldown = cooldownSec;
        e.vx = 0;
        e.vy = 0;
        ctx.events.emit({
          type: 'callout',
          x: e.x,
          y: e.y - 26,
          text: 'STUNNED!',
          color: '#FFE600',
          scale: 0.95,
        });
        return;
      }

      if (e.stateTimer <= 0) {
        e.state = 'recover';
        e.stateTimer = recoverSec;
        e.attackCooldown = cooldownSec;
      }
      return;
    }

    // Chase until in trigger range
    const dx = targetX - e.x;
    const dy = targetY - e.y;
    const dist = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    e.facingAngle = ang;

    if (dist <= triggerDist && e.attackCooldown <= 0) {
      e.state = 'windup';
      e.stateTimer = windupSec;
      e.aimX = targetX;
      e.aimY = targetY;

      const tele = ctx.pools.telegraphs.acquire();
      if (tele) {
        tele.shape = 'line';
        tele.x = e.x;
        tele.y = e.y;
        tele.angle = ang;
        tele.radius = 20;
        tele.length = chargeDist;
        tele.width = def.params.laneWidth ?? 42;
        tele.elapsed = 0;
        tele.duration = windupSec;
        tele.color = '#FF1E6E';
        tele.ownerId = e.id;
      }
      return;
    }

    e.vx = Math.cos(ang) * effSpeed;
    e.vy = Math.sin(ang) * effSpeed;
    e.x += (e.vx + e.kbVx) * dt;
    e.y += (e.vy + e.kbVy) * dt;
    resolveCircleObstacles(e.x, e.y, e.radius, false, ctx.map, enemyColRes);
    e.x = enemyColRes.x;
    e.y = enemyColRes.y;
  }

  private updateSniper(
    ctx: CombatContext,
    e: EnemyState,
    targetX: number,
    targetY: number,
    effSpeed: number,
    dt: number,
  ): void {
    const def = getEnemyDef(e.defId);
    const minRange = def.params.minRange ?? 340;
    const maxRange = def.params.maxRange ?? 460;
    const windupSec = def.params.windupSec ?? 1.15;
    const orbSpeed = def.params.orbSpeed ?? 195;
    const orbDmg = def.params.orbDamage ?? 11;
    const orbRadius = def.params.orbRadius ?? 9;
    const zoneRadius = def.params.zoneRadius ?? 92;
    const zoneDur = def.params.zoneDurationSec ?? 3.2;
    const zoneDps = def.params.zoneDps ?? 10;
    const cooldownSec = def.params.cooldownSec ?? 3.8;

    const dx = targetX - e.x;
    const dy = targetY - e.y;
    const dist = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);

    if (e.state === 'windup') {
      e.vx = 0;
      e.vy = 0;
      e.stateTimer -= dt;
      e.x += e.kbVx * dt;
      e.y += e.kbVy * dt;
      resolveCircleObstacles(e.x, e.y, e.radius, false, ctx.map, enemyColRes);
      e.x = enemyColRes.x;
      e.y = enemyColRes.y;

      if (e.stateTimer <= 0) {
        e.state = 'chase';
        e.attackCooldown = cooldownSec;

        // Alternate orb shot vs area-denial hazard zone based on sniper ID parity + time
        const lobZone = ((e.id + Math.floor(ctx.elapsedSec)) & 1) === 1;
        if (lobZone) {
          const hz = ctx.pools.hazards.acquire();
          if (hz) {
            hz.friendly = false;
            hz.kind = 'enemy_zone';
            hz.sourceId = e.defId;
            hz.x = e.aimX;
            hz.y = e.aimY;
            hz.radius = zoneRadius;
            hz.damagePerSec = zoneDps;
            hz.slowPct = 0.25;
            hz.pullStrength = 0;
            hz.life = zoneDur;
            hz.maxLife = zoneDur;
            hz.tickTimer = 0.05;
            hz.color = def.faction === 'demon' ? def.accentColor : '#FF1E6E';
          }
        } else {
          const shotAng = Math.atan2(e.aimY - e.y, e.aimX - e.x);
          const orb = ctx.pools.projectiles.acquire();
          if (orb) {
            orb.friendly = false;
            orb.kind = 'enemy_orb';
            orb.sourceId = e.defId;
            orb.x = e.x + Math.cos(shotAng) * (e.radius + 6);
            orb.y = e.y + Math.sin(shotAng) * (e.radius + 6);
            orb.prevX = orb.x;
            orb.prevY = orb.y;
            orb.vx = Math.cos(shotAng) * orbSpeed;
            orb.vy = Math.sin(shotAng) * orbSpeed;
            orb.angle = shotAng;
            orb.radius = orbRadius;
            orb.damage = orbDmg;
            orb.knockback = 0;
            orb.pierceLeft = 0;
            orb.bouncesLeft = 0;
            orb.life = 2.6;
            orb.maxLife = 2.6;
            orb.color = def.faction === 'demon' ? def.accentColor : '#FF1E6E';
            orb.accentColor = def.faction === 'demon' ? '#FFE600' : '#F8F7FF';
          }
        }
      }
      return;
    }

    e.facingAngle = ang;

    if (dist <= maxRange && e.attackCooldown <= 0) {
      e.state = 'windup';
      e.stateTimer = windupSec;
      e.aimX = targetX;
      e.aimY = targetY;

      const tele = ctx.pools.telegraphs.acquire();
      if (tele) {
        const lobZone = ((e.id + Math.floor(ctx.elapsedSec)) & 1) === 1;
        tele.shape = lobZone ? 'circle' : 'line';
        tele.x = lobZone ? targetX : e.x;
        tele.y = lobZone ? targetY : e.y;
        tele.angle = ang;
        tele.radius = lobZone ? zoneRadius : orbRadius;
        tele.length = lobZone ? undefined : Math.min(500, dist + 90);
        tele.width = lobZone ? undefined : 18;
        tele.elapsed = 0;
        tele.duration = windupSec;
        tele.color = '#FF1E6E';
        tele.ownerId = e.id;
      }
      return;
    }

    // Maintain preferred sniper distance band
    let moveDir = 0;
    if (dist > maxRange - 20) moveDir = 1;
    else if (dist < minRange - 90) moveDir = -0.8;

    e.vx = Math.cos(ang) * effSpeed * moveDir;
    e.vy = Math.sin(ang) * effSpeed * moveDir;
    e.x += (e.vx + e.kbVx) * dt;
    e.y += (e.vy + e.kbVy) * dt;
    resolveCircleObstacles(e.x, e.y, e.radius, false, ctx.map, enemyColRes);
    e.x = enemyColRes.x;
    e.y = enemyColRes.y;
  }

  private updateShielder(
    ctx: CombatContext,
    e: EnemyState,
    targetX: number,
    targetY: number,
    effSpeed: number,
    dt: number,
    doTetherScan: boolean,
  ): void {
    const def = getEnemyDef(e.defId);
    const tetherRadius = def.params.tetherRadius ?? 210;
    const maxTethers = Math.round(def.params.maxTethers ?? 4);

    const dx = targetX - e.x;
    const dy = targetY - e.y;
    const ang = Math.atan2(dy, dx);
    e.facingAngle = ang;

    // Smooth limited turn rate on frontal 120° shield so flanking & Dash-behind counterplay works!
    const diff = normalizeAngleDiff(ang, e.shieldArcAngle);
    const maxTurn = 2.3 * dt;
    if (Math.abs(diff) <= maxTurn) {
      e.shieldArcAngle = ang;
    } else {
      e.shieldArcAngle += Math.sign(diff) * maxTurn;
    }

    e.vx = Math.cos(ang) * effSpeed;
    e.vy = Math.sin(ang) * effSpeed;
    e.x += (e.vx + e.kbVx) * dt;
    e.y += (e.vy + e.kbVy) * dt;
    resolveCircleObstacles(e.x, e.y, e.radius, false, ctx.map, enemyColRes);
    e.x = enemyColRes.x;
    e.y = enemyColRes.y;

    // Periodic tether scan: buff up to 4 nearby allies with +25% speed & mini-armor
    if (doTetherScan) {
      e.tetherTargetIds.length = 0;
      const count = ctx.spatialHash.queryRadius(e.x, e.y, tetherRadius, ctx.queryBuf);
      const enemies = ctx.pools.enemies.items;
      const radSq = tetherRadius * tetherRadius;
      for (let i = 0; i < count && e.tetherTargetIds.length < maxTethers; i++) {
        const ally = enemies[ctx.queryBuf[i]!]!;
        if (!ally.active || ally.id === e.id || ally.role === 'shielder' || ally.hp <= 0) continue;
        const ax = ally.x - e.x;
        const ay = ally.y - e.y;
        if (ax * ax + ay * ay <= radSq) {
          ally.buffedTimer = 0.45;
          e.tetherTargetIds.push(ally.id);
        }
      }
    }
  }

  private detonateSplitter(ctx: CombatContext, e: EnemyState): void {
    const def = getEnemyDef(e.defId);
    const blastRadius = def.params.explodeRadius ?? 130;
    const playerDmg = def.params.playerDamage ?? 18;
    const friendlyDmg = def.params.friendlyFireDamage ?? 55;
    const miniCount = Math.round(def.params.miniCount ?? 2);
    const bx = e.x;
    const by = e.y;

    // 1. Damage player if caught in blast
    const pdx = ctx.player.x - bx;
    const pdy = ctx.player.y - by;
    const pr = blastRadius + ctx.player.hurtboxRadius;
    if (pdx * pdx + pdy * pdy <= pr * pr) {
      applyDamageToPlayer(ctx, playerDmg, bx, by);
    }

    // 2. Friendly-fire chain-blast nearby enemies!
    const count = ctx.spatialHash.queryRadius(bx, by, blastRadius + 24, ctx.queryBuf);
    const enemies = ctx.pools.enemies.items;
    for (let i = 0; i < count; i++) {
      const other = enemies[ctx.queryBuf[i]!]!;
      if (!other.active || other.id === e.id || other.hp <= 0) continue;
      const dx = other.x - bx;
      const dy = other.y - by;
      const r = blastRadius + other.radius;
      if (dx * dx + dy * dy <= r * r) {
        applyDamageToEnemy(ctx, other, friendlyDmg, 'splitter_blast', {
          bypassShield: true,
          knockback: 420,
          kbFromX: bx,
          kbFromY: by,
        });
      }
    }

    // 3. Kill original splitter first (frees slot & drops XP/loot)
    ctx.onEnemyKilled(e, 'splitter_detonate');

    // 4. Eject 2 fragile Ink Mites (`mini_swarmer`)
    const miniDef = getEnemyDef('mini_swarmer');
    for (let m = 0; m < miniCount; m++) {
      const mini = ctx.pools.enemies.acquire();
      if (!mini) break;
      const ang = ctx.rng.range(0, Math.PI * 2);
      mini.defId = miniDef.id;
      mini.role = miniDef.role;
      mini.isElite = false;
      mini.x = bx + Math.cos(ang) * 24;
      mini.y = by + Math.sin(ang) * 24;
      mini.prevX = mini.x;
      mini.prevY = mini.y;
      mini.kbVx = Math.cos(ang) * 180;
      mini.kbVy = Math.sin(ang) * 180;
      mini.radius = miniDef.radius;
      mini.hp = miniDef.maxHp;
      mini.maxHp = miniDef.maxHp;
      mini.speed = miniDef.speed;
      mini.contactDamage = miniDef.contactDamage;
      mini.knockbackMult = miniDef.knockbackMult;
      mini.bodyColor = miniDef.bodyColor;
      mini.accentColor = miniDef.accentColor;
    }
  }
}
