import { getBossDef, getRaidBiome } from '@data/index';
import type { BossDef, BossPatternDef } from '@data/schemas';
import {
  createCircleCollisionResult,
  resolveCircleObstacles,
} from '@sim/spatial/MapCollision';
import {
  applyDamageToPlayer,
  normalizeAngleDiff,
  type CombatContext,
} from '@sim/systems/ProjectileSystem';
import { spawnEnemy } from '@sim/systems/WaveDirector';
import type { EnemyState } from '@sim/types';

interface PendingMortarStrike {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  damage: number;
  timer: number;
}

const bossColRes = createCircleCollisionResult();

export class BossSystem {
  private activeBossDef: BossDef = getBossDef('bailiff_of_clocks');
  private patternCursor = 0;
  private rushAngle = 0;
  private rushStartX = 0;
  private rushStartY = 0;
  private cleaveAngle = 0;
  private containmentTickTimer = 0;
  private readonly pendingMortars: PendingMortarStrike[] = [];

  constructor() {
    for (let i = 0; i < 8; i++) {
      this.pendingMortars.push({
        active: false,
        x: 0,
        y: 0,
        radius: 90,
        damage: 20,
        timer: 0,
      });
    }
  }

  reset(): void {
    this.patternCursor = 0;
    this.rushAngle = 0;
    this.cleaveAngle = 0;
    this.containmentTickTimer = 0;
    for (let i = 0; i < this.pendingMortars.length; i++) {
      this.pendingMortars[i]!.active = false;
    }
  }

  /** Spawns the active map's Boss inside its soft containment ring. */
  spawnBoss(ctx: CombatContext): boolean {
    if (ctx.boss.active || ctx.bossDefeated) return false;

    const def = getBossDef(ctx.map.bossId);
    this.activeBossDef = def;
    const player = ctx.player;

    // Anchor containment ring to Central Nexus if close, else clamp cleanly around current plaza
    const padX = ctx.map.playerSpawn.x;
    const padY = ctx.map.playerSpawn.y;
    const distToCenter = Math.hypot(player.x - padX, player.y - padY);
    const margin = Math.min(580, ctx.map.width * 0.4);
    const centerX =
      distToCenter <= 540
        ? padX
        : Math.max(margin, Math.min(ctx.map.width - margin, player.x));
    const centerY =
      distToCenter <= 540
        ? padY
        : Math.max(margin, Math.min(ctx.map.height - margin, player.y));

    // Spawn boss ~280u away from player inside the containment ring
    const spawnAngle = Math.atan2(centerY - player.y, centerX - player.x);
    const sx = Math.max(
      140,
      Math.min(ctx.map.width - 140, centerX + Math.cos(spawnAngle) * 180),
    );
    const sy = Math.max(
      140,
      Math.min(ctx.map.height - 140, centerY + Math.sin(spawnAngle) * 180),
    );

    const e = ctx.pools.enemies.acquire();
    if (!e) return false;

    e.defId = def.id;
    e.role = 'boss';
    e.isElite = true;
    e.eliteName = def.name;
    e.x = sx;
    e.y = sy;
    e.prevX = sx;
    e.prevY = sy;
    e.radius = def.radius;
    e.hp = def.maxHp;
    e.maxHp = def.maxHp;
    e.speed = def.speed;
    e.contactDamage = def.contactDamage;
    e.knockbackMult = 0;
    e.facingAngle = Math.atan2(player.y - sy, player.x - sx);
    e.bodyColor = def.bodyColor;
    e.accentColor = def.accentColor;

    const boss = ctx.boss;
    boss.active = true;
    boss.defId = def.id;
    boss.name = def.name;
    boss.subtitle = def.subtitle;
    boss.enemyId = e.id;
    boss.x = sx;
    boss.y = sy;
    boss.prevX = sx;
    boss.prevY = sy;
    boss.radius = def.radius;
    boss.hp = def.maxHp;
    boss.maxHp = def.maxHp;
    boss.phase = 1;
    boss.patternId = '';
    boss.patternState = 'idle';
    boss.patternTimer = 1.0;
    boss.patternSubStep = 0;
    boss.facingAngle = e.facingAngle;
    boss.arenaCenterX = centerX;
    boss.arenaCenterY = centerY;
    boss.arenaRadius = def.containmentRadius;
    boss.hitFlashTimer = 0;
    boss.invulnTimer = 0.6;
    boss.outsideRingTimer = 0;

    this.reset();

    ctx.events.emit({
      type: 'boss_spawn',
      bossId: def.id,
      bossName: def.name,
      x: sx,
      y: sy,
      maxHp: def.maxHp,
      arenaCenterX: centerX,
      arenaCenterY: centerY,
      arenaRadius: def.containmentRadius,
    });
    ctx.events.emit({
      type: 'callout',
      x: sx,
      y: sy - 58,
      text: `${def.name.toUpperCase()}!`,
      color: '#FF1E6E',
      scale: 1.5,
    });
    return true;
  }

  update(ctx: CombatContext, dt: number): void {
    const boss = ctx.boss;
    if (!boss.active) return;

    const e = ctx.pools.enemies.getById(boss.enemyId);
    if (!e || !e.active || e.hp <= 0) {
      boss.active = false;
      return;
    }

    boss.prevX = boss.x;
    boss.prevY = boss.y;
    e.prevX = e.x;
    e.prevY = e.y;

    if (boss.hitFlashTimer > 0) boss.hitFlashTimer = Math.max(0, boss.hitFlashTimer - dt);
    if (boss.invulnTimer > 0) boss.invulnTimer = Math.max(0, boss.invulnTimer - dt);

    // Always resolve any active staggered mortar explosions
    this.updatePendingMortars(ctx, dt);

    // Soft 560u Containment Ring check (anti-cheese)
    this.updateContainmentRing(ctx, dt);

    // Check 50% HP Phase 2 transition!
    if (
      boss.phase === 1 &&
      boss.patternState !== 'phase_transition' &&
      e.hp <= e.maxHp * this.activeBossDef.phase2ThresholdRatio
    ) {
      this.enterPhase2(ctx, e);
      return;
    }

    const player = ctx.player;
    const dxToPlayer = player.x - e.x;
    const dyToPlayer = player.y - e.y;
    const angToPlayer = Math.atan2(dyToPlayer, dxToPlayer);

    boss.patternTimer -= dt;

    switch (boss.patternState) {
      case 'phase_transition': {
        e.vx = 0;
        e.vy = 0;
        if (boss.patternTimer <= 0) {
          boss.patternState = 'idle';
          boss.patternTimer = 0.55;
        }
        break;
      }

      case 'staggered': {
        e.state = 'stunned';
        e.vx = 0;
        e.vy = 0;
        if (boss.patternTimer <= 0) {
          e.state = 'chase';
          boss.patternState = 'idle';
          boss.patternTimer = 0.5;
        }
        break;
      }

      case 'idle': {
        e.state = 'chase';
        boss.facingAngle = angToPlayer;
        e.facingAngle = angToPlayer;
        const speed = this.activeBossDef.speed * (boss.phase === 2 ? 1.15 : 1.0);
        e.vx = Math.cos(angToPlayer) * speed;
        e.vy = Math.sin(angToPlayer) * speed;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        resolveCircleObstacles(e.x, e.y, e.radius, false, ctx.map, bossColRes);
        e.x = bossColRes.x;
        e.y = bossColRes.y;

        if (boss.patternTimer <= 0) {
          this.pickNextPattern(ctx, e);
        }
        break;
      }

      case 'windup': {
        e.vx = 0;
        e.vy = 0;
        if (boss.patternTimer <= 0) {
          this.executeCurrentPattern(ctx, e);
        }
        break;
      }

      case 'execute': {
        this.tickExecutingPattern(ctx, e, dt);
        break;
      }

      case 'recover': {
        e.vx = 0;
        e.vy = 0;
        if (boss.patternTimer <= 0) {
          boss.patternState = 'idle';
          boss.patternTimer = boss.phase === 2 ? 0.45 : 0.65;
        }
        break;
      }
    }

    // Sync BossState coordinates & HP
    boss.x = e.x;
    boss.y = e.y;
    boss.hp = Math.max(0, e.hp);

    // Boss contact damage (skipped while staggered or player dashing/phasing)
    if (
      boss.patternState !== 'staggered' &&
      boss.patternState !== 'phase_transition' &&
      player.dashActiveTimer <= 0 &&
      !(player.mountActiveTimer > 0 && player.mountId === 'gale_manta')
    ) {
      const pdx = player.x - e.x;
      const pdy = player.y - e.y;
      const hitR = player.hurtboxRadius + e.radius - 4;
      if (pdx * pdx + pdy * pdy <= hitR * hitR) {
        applyDamageToPlayer(ctx, e.contactDamage, e.x, e.y);
      }
    }
  }

  /** Called by SimWorld when the boss EnemyState reaches 0 HP. */
  onBossDefeated(ctx: CombatContext, x: number, y: number): void {
    ctx.boss.active = false;
    ctx.boss.hp = 0;
    ctx.bossDefeated = true;

    // Clear all pending mortars, hostile projectiles, hazards, telegraphs & non-boss mobs
    this.reset();
    const projPool = ctx.pools.projectiles;
    for (let k = projPool.activeCount - 1; k >= 0; k--) {
      const slot = projPool.activeIndices[k]!;
      if (!projPool.items[slot]!.friendly) projPool.releaseSlot(slot);
    }
    const hzPool = ctx.pools.hazards;
    for (let k = hzPool.activeCount - 1; k >= 0; k--) {
      const slot = hzPool.activeIndices[k]!;
      if (!hzPool.items[slot]!.friendly) hzPool.releaseSlot(slot);
    }
    ctx.pools.telegraphs.clear();

    const enemyPool = ctx.pools.enemies;
    for (let k = enemyPool.activeCount - 1; k >= 0; k--) {
      const slot = enemyPool.activeIndices[k]!;
      if (enemyPool.items[slot]!.role !== 'boss') {
        enemyPool.releaseSlot(slot);
      }
    }

    // Celebratory Boss Loot Fountain: Shards + 1 Boss Core + unowned Blueprint!
    const shardChunks = 8;
    const perChunk = Math.round(this.activeBossDef.shardReward / shardChunks);
    for (let i = 0; i < shardChunks; i++) {
      const ang = (i / shardChunks) * Math.PI * 2;
      ctx.spawnLootDrop(x + Math.cos(ang) * 48, y + Math.sin(ang) * 48, 'shard', perChunk);
    }
    ctx.spawnLootDrop(x, y, 'boss_core', this.activeBossDef.bossCoreReward);

    const bpPool = [
      'bp_ricochet_repeater',
      'bp_vortex_lantern',
      'bp_afterimage_cloak',
      'bp_gale_manta',
    ];
    for (const bp of bpPool) {
      if (
        !ctx.save.unlockedBlueprints.includes(bp) &&
        !ctx.player.unbankedBlueprints.includes(bp)
      ) {
        ctx.spawnLootDrop(x + 36, y - 24, 'blueprint', 1, bp);
        break;
      }
    }

    // Open Final Victory Extraction Pad permanently!
    let padX = ctx.map.playerSpawn.x;
    let padY = ctx.map.playerSpawn.y;
    for (let i = 0; i < ctx.interactables.length; i++) {
      const inter = ctx.interactables[i]!;
      if (inter.kind === 'EXTRACTION_PAD') {
        inter.available = true;
        padX = inter.x;
        padY = inter.y;
        break;
      }
    }

    ctx.events.emit({
      type: 'boss_defeated',
      bossId: this.activeBossDef.id,
      bossName: this.activeBossDef.name,
      x,
      y,
    });
    ctx.events.emit({
      type: 'portal_open',
      x: padX,
      y: padY,
      reason: 'boss_defeated',
    });
    ctx.events.emit({
      type: 'callout',
      x,
      y: y - 56,
      text: 'K.O.! BOSS DEFEATED!',
      color: '#FFE600',
      scale: 1.6,
    });
  }

  private enterPhase2(ctx: CombatContext, e: EnemyState): void {
    const boss = ctx.boss;
    boss.phase = 2;
    boss.patternState = 'phase_transition';
    boss.patternTimer = 0.75;
    boss.invulnTimer = 0.75;
    boss.patternSubStep = 0;
    this.patternCursor = 0;

    // Clear active telegraphs owned by boss
    const telePool = ctx.pools.telegraphs;
    for (let k = telePool.activeCount - 1; k >= 0; k--) {
      const slot = telePool.activeIndices[k]!;
      if (telePool.items[slot]!.ownerId === e.id) {
        telePool.releaseSlot(slot);
      }
    }

    // Gentle non-damaging radial pushback for melee fairness + 3 health orbs!
    const player = ctx.player;
    const dx = player.x - e.x;
    const dy = player.y - e.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 220 && dist > 0.01) {
      player.vx = (dx / dist) * 520;
      player.vy = (dy / dist) * 520;
    }

    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2 + 0.5;
      ctx.spawnLootDrop(e.x + Math.cos(ang) * 110, e.y + Math.sin(ang) * 110, 'health_orb', 25);
    }

    ctx.events.emit({
      type: 'boss_phase',
      bossId: this.activeBossDef.id,
      phase: 2,
      x: e.x,
      y: e.y,
    });
    ctx.events.emit({
      type: 'callout',
      x: e.x,
      y: e.y - 60,
      text:
        this.activeBossDef.id === 'boss_infernal_sovereign'
          ? 'PHASE 2: CATACLYSM!'
          : 'PHASE 2: OVERCLOCK!',
      color: this.activeBossDef.accentColor,
      scale: 1.5,
    });
  }

  private pickNextPattern(ctx: CombatContext, e: EnemyState): void {
    const boss = ctx.boss;
    const p1Order = ['colossus_cleave', 'triple_bull_rush', 'mortar_barrage'];
    const p2Order = [
      'shockwave_ring',
      'triple_bull_rush',
      'cross_beam_sweep',
      'colossus_cleave',
      'mortar_barrage',
    ];
    const order = boss.phase === 2 ? p2Order : p1Order;
    const patId = order[this.patternCursor % order.length]!;
    this.patternCursor++;

    const pat = this.getPattern(patId);
    boss.patternId = pat.id;
    boss.patternState = 'windup';
    boss.patternSubStep = 0;
    boss.patternTimer = pat.telegraphSec;

    this.setupPatternWindup(ctx, e, pat);
  }

  private setupPatternWindup(ctx: CombatContext, e: EnemyState, pat: BossPatternDef): void {
    const player = ctx.player;
    const ang = Math.atan2(player.y - e.y, player.x - e.x);
    ctx.boss.facingAngle = ang;
    e.facingAngle = ang;

    if (pat.id === 'colossus_cleave') {
      this.cleaveAngle = ang;
      const tele = ctx.pools.telegraphs.acquire();
      if (tele) {
        tele.shape = 'cone';
        tele.x = e.x;
        tele.y = e.y;
        tele.angle = ang;
        tele.radius = pat.params.range ?? 265;
        tele.arcRadians = ((pat.params.arcDeg ?? 130) * Math.PI) / 180;
        tele.elapsed = 0;
        tele.duration = pat.telegraphSec;
        tele.color = '#FF1E6E';
        tele.ownerId = e.id;
        tele.label = 'CLEAVE';
      }
    } else if (pat.id === 'triple_bull_rush') {
      this.rushAngle = ang;
      this.rushStartX = e.x;
      this.rushStartY = e.y;
      const tele = ctx.pools.telegraphs.acquire();
      if (tele) {
        tele.shape = 'line';
        tele.x = e.x;
        tele.y = e.y;
        tele.angle = ang;
        tele.radius = e.radius;
        tele.length = pat.params.dashDist ?? 460;
        tele.width = pat.params.laneWidth ?? 84;
        tele.elapsed = 0;
        tele.duration = pat.telegraphSec;
        tele.color = '#FF1E6E';
        tele.ownerId = e.id;
        tele.label = 'RUSH';
      }
    } else if (pat.id === 'mortar_barrage') {
      const strikes = Math.round(pat.params.strikes ?? 5);
      const strikeRadius = pat.params.strikeRadius ?? 92;
      const stagger = pat.params.staggerSec ?? 0.22;

      for (let i = 0; i < strikes && i < this.pendingMortars.length; i++) {
        const lead = i * 0.18;
        const spreadAng = ctx.rng.range(0, Math.PI * 2);
        const spreadDist = i === 0 ? 0 : ctx.rng.range(70, 210);
        const mx = Math.max(
          110,
          Math.min(ctx.map.width - 110, player.x + player.vx * lead + Math.cos(spreadAng) * spreadDist),
        );
        const my = Math.max(
          110,
          Math.min(ctx.map.height - 110, player.y + player.vy * lead + Math.sin(spreadAng) * spreadDist),
        );

        const m = this.pendingMortars[i]!;
        m.active = true;
        m.x = mx;
        m.y = my;
        m.radius = strikeRadius;
        m.damage = pat.damage;
        m.timer = pat.telegraphSec + i * stagger;

        const tele = ctx.pools.telegraphs.acquire();
        if (tele) {
          tele.shape = 'circle';
          tele.x = mx;
          tele.y = my;
          tele.angle = 0;
          tele.radius = strikeRadius;
          tele.elapsed = 0;
          tele.duration = m.timer;
          tele.color = '#FF1E6E';
          tele.ownerId = e.id;
        }
      }
    } else if (pat.id === 'shockwave_ring') {
      const tele = ctx.pools.telegraphs.acquire();
      if (tele) {
        tele.shape = 'ring';
        tele.x = e.x;
        tele.y = e.y;
        tele.angle = 0;
        tele.radius = 120;
        tele.elapsed = 0;
        tele.duration = pat.telegraphSec;
        tele.color = '#FF1E6E';
        tele.ownerId = e.id;
        tele.label = 'DASH THROUGH!';
      }
    } else if (pat.id === 'cross_beam_sweep') {
      const len = pat.params.beamLength ?? 540;
      const width = pat.params.beamWidth ?? 28;
      for (let arm = 0; arm < 4; arm++) {
        const tele = ctx.pools.telegraphs.acquire();
        if (tele) {
          tele.shape = 'line';
          tele.x = e.x;
          tele.y = e.y;
          tele.angle = ang + (arm * Math.PI) / 2;
          tele.radius = width * 0.5;
          tele.length = len;
          tele.width = width;
          tele.elapsed = 0;
          tele.duration = pat.telegraphSec;
          tele.color = '#FF1E6E';
          tele.ownerId = e.id;
        }
      }
    }
  }

  private executeCurrentPattern(ctx: CombatContext, e: EnemyState): void {
    const boss = ctx.boss;
    const pat = this.getPattern(boss.patternId);
    const recoverMult = boss.phase === 2 ? 0.85 : 1.0;

    if (pat.id === 'colossus_cleave') {
      const range = pat.params.range ?? 265;
      const halfArc = (((pat.params.arcDeg ?? 130) * Math.PI) / 180) * 0.5;
      const dx = ctx.player.x - e.x;
      const dy = ctx.player.y - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= range + ctx.player.hurtboxRadius) {
        const ang = Math.atan2(dy, dx);
        if (Math.abs(normalizeAngleDiff(ang, this.cleaveAngle)) <= halfArc) {
          applyDamageToPlayer(ctx, pat.damage, e.x, e.y);
        }
      }
      boss.patternState = 'recover';
      boss.patternTimer = pat.recoverySec * recoverMult;
    } else if (pat.id === 'triple_bull_rush') {
      boss.patternState = 'execute';
      boss.patternTimer = pat.durationSec;
      const speed = pat.params.dashSpeed ?? 640;
      e.vx = Math.cos(this.rushAngle) * speed;
      e.vy = Math.sin(this.rushAngle) * speed;
    } else if (pat.id === 'mortar_barrage') {
      // Drop biome-appropriate Swarmers so player keeps getting kill-procs & Mount CDR!
      const addCount = Math.round(pat.params.addCount ?? 6);
      const addEnemyId = getRaidBiome(ctx.map.biomeId).bossAddEnemyId;
      for (let i = 0; i < addCount; i++) {
        const ang = (i / addCount) * Math.PI * 2;
        spawnEnemy(
          ctx,
          addEnemyId,
          boss.arenaCenterX + Math.cos(ang) * (boss.arenaRadius - 60),
          boss.arenaCenterY + Math.sin(ang) * (boss.arenaRadius - 60),
        );
      }
      boss.patternState = 'recover';
      boss.patternTimer = pat.recoverySec * recoverMult;
    } else if (pat.id === 'shockwave_ring') {
      this.spawnBossShockwaveRing(ctx, e.x, e.y, pat);
      boss.patternState = 'recover';
      boss.patternTimer = pat.recoverySec * recoverMult;
    } else if (pat.id === 'cross_beam_sweep') {
      const h = ctx.pools.hazards.acquire();
      if (h) {
        h.friendly = false;
        h.kind = 'cross_beam';
        h.sourceId = this.activeBossDef.id;
        h.x = e.x;
        h.y = e.y;
        h.radius = pat.params.beamLength ?? 540;
        h.length = pat.params.beamLength ?? 540;
        h.width = pat.params.beamWidth ?? 28;
        h.angle = boss.facingAngle;
        h.angularSpeed = pat.params.angularSpeed ?? 0.68;
        h.damagePerSec = pat.damage;
        h.slowPct = 0;
        h.pullStrength = 0;
        h.life = pat.durationSec;
        h.maxLife = pat.durationSec;
        h.tickTimer = 0;
        h.color = this.activeBossDef.accentColor;
      }

      // Fire orbiting enemy sparks (counterable with Offhand Projectile Erase!)
      const sparkCount = Math.round(pat.params.sparkCount ?? 6);
      const sparkSpeed = pat.params.sparkSpeed ?? 165;
      for (let s = 0; s < sparkCount; s++) {
        const orb = ctx.pools.projectiles.acquire();
        if (!orb) break;
        const a = boss.facingAngle + (s / sparkCount) * Math.PI * 2;
        orb.friendly = false;
        orb.kind = 'enemy_orb';
        orb.sourceId = this.activeBossDef.id;
        orb.x = e.x + Math.cos(a) * (e.radius + 10);
        orb.y = e.y + Math.sin(a) * (e.radius + 10);
        orb.prevX = orb.x;
        orb.prevY = orb.y;
        orb.vx = Math.cos(a) * sparkSpeed;
        orb.vy = Math.sin(a) * sparkSpeed;
        orb.angle = a;
        orb.radius = 10;
        orb.damage = 12;
        orb.life = 2.6;
        orb.maxLife = 2.6;
        orb.color = this.activeBossDef.accentColor;
        orb.accentColor = '#F8F7FF';
      }

      boss.patternState = 'execute';
      boss.patternTimer = pat.durationSec;
    }
  }

  private tickExecutingPattern(ctx: CombatContext, e: EnemyState, dt: number): void {
    const boss = ctx.boss;
    const pat = this.getPattern(boss.patternId);
    const recoverMult = boss.phase === 2 ? 0.85 : 1.0;

    if (pat.id === 'triple_bull_rush') {
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      resolveCircleObstacles(e.x, e.y, e.radius, false, ctx.map, bossColRes);
      e.x = bossColRes.x;
      e.y = bossColRes.y;

      // Baiting Boss Rush into an arena pillar triggers a 1.4s Pillar Stagger!
      if (bossColRes.hitSolidWall && !bossColRes.hitPerimeter) {
        boss.patternState = 'staggered';
        boss.patternTimer = pat.params.pillarStaggerSec ?? 1.4;
        e.vx = 0;
        e.vy = 0;
        ctx.events.emit({
          type: 'callout',
          x: e.x,
          y: e.y - 54,
          text: 'PILLAR STAGGER!',
          color: '#FFE600',
          scale: 1.4,
        });
        return;
      }

      if (boss.patternTimer <= 0 || bossColRes.hitPerimeter) {
        // Leave brief ember strip along the rush lane
        const ember = ctx.pools.hazards.acquire();
        if (ember) {
          ember.friendly = false;
          ember.kind = 'ember_strip';
          ember.sourceId = this.activeBossDef.id;
          ember.x = this.rushStartX;
          ember.y = this.rushStartY;
          ember.endX = e.x;
          ember.endY = e.y;
          ember.radius = 32;
          ember.damagePerSec = pat.params.emberDps ?? 14;
          ember.life = pat.params.emberDurationSec ?? 2.5;
          ember.maxLife = ember.life;
          ember.tickTimer = 0.25;
          ember.color = this.activeBossDef.accentColor;
        }

        const totalDashes = Math.round(pat.params.dashes ?? 3);
        boss.patternSubStep += 1;
        if (boss.patternSubStep < totalDashes) {
          boss.patternState = 'windup';
          boss.patternTimer = pat.telegraphSec * (boss.phase === 2 ? 0.88 : 1.0);
          this.setupPatternWindup(ctx, e, pat);
        } else {
          // Phase 2 signature combo: final rush unleashes an expanding i-frame Shockwave Ring!
          if (boss.phase === 2) {
            this.spawnBossShockwaveRing(ctx, e.x, e.y, this.getPattern('shockwave_ring'));
          }
          boss.patternState = 'recover';
          boss.patternTimer = pat.recoverySec * recoverMult;
        }
      }
    } else if (pat.id === 'cross_beam_sweep') {
      e.vx = 0;
      e.vy = 0;
      if (boss.patternTimer <= 0) {
        boss.patternState = 'recover';
        boss.patternTimer = pat.recoverySec * recoverMult;
      }
    } else {
      if (boss.patternTimer <= 0) {
        boss.patternState = 'recover';
        boss.patternTimer = pat.recoverySec * recoverMult;
      }
    }
  }

  private spawnBossShockwaveRing(
    ctx: CombatContext,
    x: number,
    y: number,
    pat: BossPatternDef,
  ): void {
    const ring = ctx.pools.hazards.acquire();
    if (!ring) return;
    ring.friendly = false;
    ring.kind = 'shockwave_ring';
    ring.sourceId = this.activeBossDef.id;
    ring.x = x;
    ring.y = y;
    ring.radius = 48;
    ring.innerRadius = 22;
    ring.maxRadius = pat.params.maxRadius ?? 520;
    ring.expandSpeed = pat.params.expandSpeed ?? 150;
    ring.width = pat.params.bandThickness ?? 26;
    ring.damagePerSec = pat.damage;
    ring.slowPct = 0;
    ring.pullStrength = 0;
    ring.life = pat.durationSec;
    ring.maxLife = pat.durationSec;
    ring.tickTimer = 0;
    ring.color = this.activeBossDef.accentColor;
  }

  private updatePendingMortars(ctx: CombatContext, dt: number): void {
    for (let i = 0; i < this.pendingMortars.length; i++) {
      const m = this.pendingMortars[i]!;
      if (!m.active) continue;
      m.timer -= dt;
      if (m.timer > 0) continue;

      m.active = false;
      const dx = ctx.player.x - m.x;
      const dy = ctx.player.y - m.y;
      const r = m.radius + ctx.player.hurtboxRadius;
      if (dx * dx + dy * dy <= r * r) {
        applyDamageToPlayer(ctx, m.damage, m.x, m.y);
      }
    }
  }

  private updateContainmentRing(ctx: CombatContext, dt: number): void {
    const boss = ctx.boss;
    const player = ctx.player;
    const dist = Math.hypot(player.x - boss.arenaCenterX, player.y - boss.arenaCenterY);
    if (dist > boss.arenaRadius) {
      boss.outsideRingTimer += dt;
      if (boss.outsideRingTimer >= 1.5) {
        this.containmentTickTimer -= dt;
        if (this.containmentTickTimer <= 0) {
          this.containmentTickTimer = 0.75;
          applyDamageToPlayer(ctx, 10, boss.arenaCenterX, boss.arenaCenterY);
          ctx.events.emit({
            type: 'callout',
            x: player.x,
            y: player.y - 36,
            text: 'RETURN TO ARENA!',
            color: '#FF1E6E',
            scale: 1.0,
          });
        }
      }
    } else {
      boss.outsideRingTimer = 0;
      this.containmentTickTimer = 0;
    }
  }

  private getPattern(id: string): BossPatternDef {
    const patterns = this.activeBossDef.patterns;
    for (let i = 0; i < patterns.length; i++) {
      if (patterns[i]!.id === id) {
        return patterns[i]!;
      }
    }
    return patterns[0]!;
  }
}
