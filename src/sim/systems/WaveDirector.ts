import {
  getEnemyDef,
  getRaidBiome,
  LEVEL1_WAVES,
} from '@data/index';
import type { EnemyRole, FormationDef, RaidBiomeDef, WaveDef } from '@data/schemas';
import { isPositionBlocked } from '@sim/spatial/MapCollision';
import type { CombatContext } from '@sim/systems/ProjectileSystem';
import type { EnemyState } from '@sim/types';

export interface SpawnEnemyOptions {
  isElite?: boolean;
  eliteName?: string;
  hpMult?: number;
  dmgMult?: number;
  speedMult?: number;
  radiusScale?: number;
}

interface PendingFormation {
  active: boolean;
  formation: FormationDef | null;
  timer: number;
  anchorX: number;
  anchorY: number;
  dirAngle: number;
}

const EARLY_EXTRACTION_DURATION_SEC = 50;
const EARLY_EXTRACTION_AT_SEC =
  LEVEL1_WAVES.find((w) => w.opensEarlyExtractionAtSec !== undefined)?.opensEarlyExtractionAtSec ??
  300;
const SHRINE_AMBUSH_DURATION_SEC = 12;

/** Progressive 7-wave Halls-of-Torment HP, damage & batch scaling up to 500-mob peak swarms. */
const WAVE_HP_SCALE: readonly number[] = [1.0, 1.35, 1.9, 2.7, 3.8, 5.2, 4.0];
const WAVE_DMG_SCALE: readonly number[] = [1.0, 1.15, 1.35, 1.55, 1.8, 2.05, 1.85];
const WAVE_BATCH_SIZES: readonly number[] = [3, 5, 8, 11, 15, 18, 5];

function getWaveHpScale(waveIndex: number): number {
  return WAVE_HP_SCALE[Math.max(0, Math.min(WAVE_HP_SCALE.length - 1, waveIndex))]!;
}

function getWaveDmgScale(waveIndex: number): number {
  return WAVE_DMG_SCALE[Math.max(0, Math.min(WAVE_DMG_SCALE.length - 1, waveIndex))]!;
}

/** Spawns a single enemy cleanly from the zero-GC Enemy pool at (x, y). */
export function spawnEnemy(
  ctx: CombatContext,
  enemyId: string,
  x: number,
  y: number,
  opts: SpawnEnemyOptions = {},
): EnemyState | null {
  const e = ctx.pools.enemies.acquire();
  if (!e) return null;

  const def = getEnemyDef(enemyId);
  const inset = ctx.map.perimeterInset + def.radius + 8;
  const cx = Math.max(inset, Math.min(ctx.map.width - inset, x));
  const cy = Math.max(inset, Math.min(ctx.map.height - inset, y));

  const hpMult = opts.hpMult ?? 1;
  const dmgMult = opts.dmgMult ?? 1;
  const speedMult = opts.speedMult ?? 1;
  const isElite = opts.isElite === true;

  e.defId = def.id;
  e.role = def.role;
  e.isElite = isElite;
  e.eliteName = opts.eliteName;
  e.x = cx;
  e.y = cy;
  e.prevX = cx;
  e.prevY = cy;
  e.vx = 0;
  e.vy = 0;
  e.kbVx = 0;
  e.kbVy = 0;
  e.radius = Math.round(def.radius * (opts.radiusScale ?? (isElite ? 1.38 : 1.0)));
  e.maxHp = Math.max(1, Math.round(def.maxHp * hpMult));
  e.hp = e.maxHp;
  e.speed = def.speed * speedMult;
  e.contactDamage = Math.max(1, Math.round(def.contactDamage * dmgMult));
  e.knockbackMult = isElite ? Math.min(0.18, def.knockbackMult * 0.4) : def.knockbackMult;
  e.facingAngle = Math.atan2(ctx.player.y - cy, ctx.player.x - cx);
  e.shieldArcAngle = e.facingAngle;
  e.state = 'chase';
  e.stateTimer = 0;
  e.attackCooldown = ctx.rng.range(0.6, 1.8);
  e.bodyColor = def.bodyColor;
  e.accentColor = isElite ? '#FFE600' : def.accentColor;
  return e;
}

export class WaveDirector {
  public currentWaveIndex = 0;
  public earlyExtractionRemainingSec = 0;
  public earlyExtractionOpened = false;
  public bossSpawned = false;

  private biome: RaidBiomeDef = getRaidBiome('ashwood_citadel');
  private spawnTimer = 0.4;
  private triggeredFormationMask = 0;
  private readonly triggeredElites = new Set<string>();
  private readonly pendingFormations: PendingFormation[] = [];

  // NW Risk Shrine 12-second ambush state
  private shrineAmbushActive = false;
  private shrineAmbushTimer = 0;
  private shrineEliteId = 0;
  private shrineX = 0;
  private shrineY = 0;

  constructor() {
    for (let i = 0; i < 6; i++) {
      this.pendingFormations.push({
        active: false,
        formation: null,
        timer: 0,
        anchorX: 0,
        anchorY: 0,
        dirAngle: 0,
      });
    }
  }

  get currentWave(): WaveDef {
    const waves = this.biome.waves;
    return waves[this.currentWaveIndex] ?? waves[waves.length - 1]!;
  }

  get totalWaves(): number {
    return this.biome.waves.length;
  }

  configureForBiome(biome: RaidBiomeDef): void {
    this.biome = biome;
  }

  reset(): void {
    this.currentWaveIndex = 0;
    this.earlyExtractionRemainingSec = 0;
    this.earlyExtractionOpened = false;
    this.bossSpawned = false;
    this.spawnTimer = 0.35;
    this.triggeredFormationMask = 0;
    this.triggeredElites.clear();
    this.shrineAmbushActive = false;
    this.shrineAmbushTimer = 0;
    this.shrineEliteId = 0;
    for (let i = 0; i < this.pendingFormations.length; i++) {
      this.pendingFormations[i]!.active = false;
      this.pendingFormations[i]!.formation = null;
    }
  }

  /** Emits Wave 1 start and drops an initial opening pack so combat starts immediately. */
  startOpeningWave(ctx: CombatContext): void {
    const w0 = this.biome.waves[0]!;
    ctx.events.emit({
      type: 'wave_start',
      waveIndex: 0,
      waveNumber: 1,
      title: w0.title,
      elapsedSec: 0,
    });

    // Calm opening pack around 430-500u perimeter (~5s breathing room)
    const count = this.biome.openingPackCount;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + ctx.rng.range(-0.18, 0.18);
      const dist = ctx.rng.range(430, 500);
      const sx = ctx.player.x + Math.cos(ang) * dist;
      const sy = ctx.player.y + Math.sin(ang) * dist;
      if (!isPositionBlocked(sx, sy, 18, ctx.map, true)) {
        const enemyId =
          this.biome.id === 'brimstone_sanctum' && i === count - 1
            ? 'demon_cultist'
            : this.biome.openingEnemyId;
        spawnEnemy(ctx, enemyId, sx, sy);
      }
    }
  }

  /** Opens Early Extraction Window immediately (also used by Debug HUD). */
  openEarlyExtraction(ctx: CombatContext, durationSec = EARLY_EXTRACTION_DURATION_SEC): void {
    this.earlyExtractionOpened = true;
    this.earlyExtractionRemainingSec = Math.max(this.earlyExtractionRemainingSec, durationSec);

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
      type: 'portal_open',
      x: padX,
      y: padY,
      reason: 'early_window',
      durationSec,
    });
    ctx.events.emit({
      type: 'callout',
      x: ctx.player.x,
      y: ctx.player.y - 44,
      text: 'EXTRACTION RIFT OPEN!',
      color: '#00F5A0',
      scale: 1.35,
    });
  }

  /** Starts the opt-in NW Risk Shrine 12-second Elite Ambush. */
  triggerRiskShrineAmbush(ctx: CombatContext, sx: number, sy: number): void {
    this.shrineAmbushActive = true;
    this.shrineAmbushTimer = SHRINE_AMBUSH_DURATION_SEC;
    this.shrineX = sx;
    this.shrineY = sy;

    // Spawn 1 Shrine Elite + 12 Swarmers around the courtyard perimeter
    const elitePos = this.findSafeRingPos(ctx, sx, sy, 230, 320);
    const elite = spawnEnemy(ctx, this.biome.shrineEliteId, elitePos.x, elitePos.y, {
      isElite: true,
      eliteName: this.biome.shrineEliteName,
      hpMult: 4.5,
      dmgMult: 1.3,
    });
    this.shrineEliteId = elite ? elite.id : 0;

    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const dist = ctx.rng.range(240, 340);
      const px = sx + Math.cos(ang) * dist;
      const py = sy + Math.sin(ang) * dist;
      if (!isPositionBlocked(px, py, 16, ctx.map, true)) {
        spawnEnemy(ctx, this.biome.shrineSwarmerId, px, py);
      }
    }
  }

  /** Advances wave timeline, scripted formations, elites, extraction timer, and boss trigger. */
  update(
    ctx: CombatContext,
    dt: number,
    onRequestSpawnBoss: () => void,
  ): void {
    const elapsed = ctx.elapsedSec;

    // 1. Advance active wave index cleanly
    const waves = this.biome.waves;
    let targetWaveIdx = this.currentWaveIndex;
    for (let i = waves.length - 1; i >= 0; i--) {
      if (elapsed >= waves[i]!.startSec) {
        targetWaveIdx = i;
        break;
      }
    }

    if (targetWaveIdx !== this.currentWaveIndex) {
      this.currentWaveIndex = targetWaveIdx;
      const w = this.currentWave;
      ctx.events.emit({
        type: 'wave_start',
        waveIndex: w.index,
        waveNumber: w.index + 1,
        title: w.title,
        elapsedSec: elapsed,
      });
      ctx.events.emit({
        type: 'callout',
        x: ctx.player.x,
        y: ctx.player.y - 42,
        text: `WAVE ${w.index + 1}: ${w.title.toUpperCase()}`,
        color: '#FFE600',
        scale: 1.25,
      });
    }

    const wave = this.currentWave;

    // 2. Check Early Extraction Window opening (300s / 5:00) & countdown
    if (
      !this.earlyExtractionOpened &&
      wave.opensEarlyExtractionAtSec !== undefined &&
      elapsed >= wave.opensEarlyExtractionAtSec
    ) {
      this.openEarlyExtraction(ctx, EARLY_EXTRACTION_DURATION_SEC);
    }

    // Also open cleanly at EARLY_EXTRACTION_AT_SEC even if wave index jumped straight to Wave 4
    if (!this.earlyExtractionOpened && elapsed >= EARLY_EXTRACTION_AT_SEC) {
      this.openEarlyExtraction(ctx, EARLY_EXTRACTION_DURATION_SEC);
    }

    if (this.earlyExtractionRemainingSec > 0 && !ctx.bossDefeated) {
      this.earlyExtractionRemainingSec = Math.max(0, this.earlyExtractionRemainingSec - dt);
      if (this.earlyExtractionRemainingSec <= 0) {
        // Hex-Broker passive: skipping Early Extract boosts greed & active power!
        if (ctx.player.classId === 'hex_broker') {
          ctx.player.greedMultiplier += 0.25;
          ctx.player.areaMult += 0.15;
          ctx.events.emit({
            type: 'callout',
            x: ctx.player.x,
            y: ctx.player.y - 42,
            text: 'DOUBLE DOWN! +GREED!',
            color: '#A855F7',
            scale: 1.25,
          });
        }
      }
    }

    // 3. Check Risk Shrine ambush completion
    if (this.shrineAmbushActive) {
      this.shrineAmbushTimer -= dt;
      const eliteAlive =
        this.shrineEliteId > 0 && ctx.pools.enemies.getById(this.shrineEliteId) !== null;
      if (this.shrineAmbushTimer <= 0 || !eliteAlive) {
        this.completeRiskShrineAmbush(ctx);
      }
    }

    // 4. Trigger Boss at 600s (Wave 7 — Lord Frankenstein)
    if (!this.bossSpawned && !ctx.bossDefeated && wave.spawnsBossId) {
      this.bossSpawned = true;
      onRequestSpawnBoss();
    }

    // 5. Check scheduled Elite spawns across waves up to current
    for (let wi = 0; wi <= this.currentWaveIndex; wi++) {
      const w = waves[wi]!;
      if (!w.eliteSpawns) continue;
      for (let ei = 0; ei < w.eliteSpawns.length; ei++) {
        const es = w.eliteSpawns[ei]!;
        const key = `${wi}_${ei}`;
        if (elapsed >= es.atSec && !this.triggeredElites.has(key)) {
          this.triggeredElites.add(key);
          const pos = this.findSafeRingPos(ctx, ctx.player.x, ctx.player.y, 420, 520);
          const eliteWaveHp = getWaveHpScale(wi);
          const eliteWaveDmg = getWaveDmgScale(wi);
          spawnEnemy(ctx, es.enemyId, pos.x, pos.y, {
            isElite: true,
            eliteName: es.name,
            hpMult: es.hpMult * Math.max(1, eliteWaveHp * 0.7),
            dmgMult: es.dmgMult * Math.max(1, eliteWaveDmg * 0.85),
          });
          ctx.events.emit({
            type: 'callout',
            x: ctx.player.x,
            y: ctx.player.y - 46,
            text: `ELITE: ${es.name.toUpperCase()}!`,
            color: '#FFE600',
            scale: 1.3,
          });
        }
      }
    }

    // 6. Check scheduled Geometric Formations (0.9s telegraphed warnings)
    const formations = this.biome.formations;
    for (let fi = 0; fi < formations.length; fi++) {
      const bit = 1 << fi;
      if ((this.triggeredFormationMask & bit) !== 0) continue;
      const fmt = formations[fi]!;
      if (elapsed >= fmt.triggerSec) {
        this.triggeredFormationMask |= bit;
        this.scheduleFormation(ctx, fmt);
      }
    }
    this.updatePendingFormations(ctx, dt);

    // 7. Ambient wave spawner (stops once boss is defeated)
    if (ctx.bossDefeated) return;

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = wave.spawnIntervalSec;
      const activeCount = ctx.pools.enemies.activeCount;
      if (activeCount < wave.maxConcurrent) {
        // Gentle first 8s onboarding, then thick relentless horde packs!
        const batchSize =
          wave.index === 0 && elapsed < 8
            ? 2
            : WAVE_BATCH_SIZES[Math.max(0, Math.min(WAVE_BATCH_SIZES.length - 1, wave.index))]!;
        const toSpawn = Math.min(batchSize, wave.maxConcurrent - activeCount);
        this.spawnWaveBatch(ctx, wave, toSpawn);
      }
    }
  }

  /** Debug helper: spawns `count` enemies safely around the player using the active biome's roster. */
  spawnDebugEnemies(ctx: CombatContext, count: number, role?: EnemyRole, explicitEnemyId?: string): void {
    const enemyId = explicitEnemyId
      ? explicitEnemyId
      : role
        ? this.biome.debugRoleMap[role]
        : this.biome.openingEnemyId;
    for (let i = 0; i < count; i++) {
      const ang = ctx.rng.range(0, Math.PI * 2);
      const dist = ctx.rng.range(260, 780);
      const sx = ctx.player.x + Math.cos(ang) * dist;
      const sy = ctx.player.y + Math.sin(ang) * dist;
      if (!spawnEnemy(ctx, enemyId, sx, sy)) break;
    }
  }

  private spawnWaveBatch(ctx: CombatContext, wave: WaveDef, count: number): void {
    let totalWeight = 0;
    for (let w = 0; w < wave.weights.length; w++) {
      totalWeight += wave.weights[w]!.weight;
    }
    const waveHp = getWaveHpScale(wave.index);
    const waveDmg = getWaveDmgScale(wave.index);
    const hexBrokerBonus = ctx.player.classId === 'hex_broker';

    for (let i = 0; i < count; i++) {
      let roll = ctx.rng.next() * totalWeight;
      let enemyId = wave.weights[0]!.enemyId;
      for (let w = 0; w < wave.weights.length; w++) {
        roll -= wave.weights[w]!.weight;
        if (roll <= 0) {
          enemyId = wave.weights[w]!.enemyId;
          break;
        }
      }
      const pos = this.pickSpawnPoint(ctx);
      const promoteMiniElite =
        hexBrokerBonus && enemyId !== 'swarmer' && ctx.rng.chance(0.15);

      spawnEnemy(ctx, enemyId, pos.x, pos.y, {
        isElite: promoteMiniElite,
        eliteName: promoteMiniElite ? 'Vault Enforcer' : undefined,
        hpMult: waveHp * (promoteMiniElite ? 2.6 : 1.0),
        dmgMult: waveDmg * (promoteMiniElite ? 1.25 : 1.0),
      });
    }
  }

  private scheduleFormation(ctx: CombatContext, fmt: FormationDef): void {
    let slot: PendingFormation | null = null;
    for (let i = 0; i < this.pendingFormations.length; i++) {
      if (!this.pendingFormations[i]!.active) {
        slot = this.pendingFormations[i]!;
        break;
      }
    }
    if (!slot) return;

    const p = ctx.player;
    slot.active = true;
    slot.formation = fmt;
    slot.timer = fmt.warningSec;
    slot.anchorX = p.x;
    slot.anchorY = p.y;
    slot.dirAngle = p.facingAngle;

    if (fmt.calloutText) {
      ctx.events.emit({
        type: 'callout',
        x: p.x,
        y: p.y - 46,
        text: fmt.calloutText,
        color: '#FF1E6E',
        scale: 1.35,
      });
    }

    // Place explicit 0.9s warning telegraphs so players always read formations fairly
    if (fmt.kind === 'stampede') {
      const side = ctx.rng.chance(0.5) ? -1 : 1;
      const offset = fmt.params.spawnOffsetDist ?? 520;
      const corridor = fmt.params.corridorWidth ?? 260;
      slot.anchorX = p.x + side * offset;
      slot.anchorY = p.y;
      slot.dirAngle = side < 0 ? 0 : Math.PI;

      const tele = ctx.pools.telegraphs.acquire();
      if (tele) {
        tele.shape = 'line';
        tele.x = slot.anchorX;
        tele.y = slot.anchorY;
        tele.angle = slot.dirAngle;
        tele.radius = corridor * 0.5;
        tele.length = offset * 2;
        tele.width = corridor;
        tele.elapsed = 0;
        tele.duration = fmt.warningSec;
        tele.color = '#FF1E6E';
        tele.ownerId = 0;
        tele.label = 'STAMPEDE';
      }
    } else if (fmt.kind === 'closing_ring') {
      const r = fmt.params.ringRadius ?? 420;
      const tele = ctx.pools.telegraphs.acquire();
      if (tele) {
        tele.shape = 'ring';
        tele.x = p.x;
        tele.y = p.y;
        tele.angle = 0;
        tele.radius = r;
        tele.elapsed = 0;
        tele.duration = fmt.warningSec;
        tele.color = '#FF1E6E';
        tele.ownerId = 0;
        tele.label = 'CLOSING RING';
      }
    } else if (fmt.kind === 'ambush_pincer') {
      const lead = fmt.params.leadDistance ?? 320;
      const spread = fmt.params.flankSpread ?? 240;
      const fx = Math.cos(slot.dirAngle);
      const fy = Math.sin(slot.dirAngle);
      const perpX = -fy;
      const perpY = fx;
      const baseX = p.x + fx * lead;
      const baseY = p.y + fy * lead;

      for (let side = -1; side <= 1; side += 2) {
        const tele = ctx.pools.telegraphs.acquire();
        if (tele) {
          tele.shape = 'circle';
          tele.x = baseX + perpX * spread * side;
          tele.y = baseY + perpY * spread * side;
          tele.angle = 0;
          tele.radius = 85;
          tele.elapsed = 0;
          tele.duration = fmt.warningSec;
          tele.color = '#FF1E6E';
          tele.ownerId = 0;
          tele.label = 'AMBUSH';
        }
      }
    }
  }

  private updatePendingFormations(ctx: CombatContext, dt: number): void {
    for (let i = 0; i < this.pendingFormations.length; i++) {
      const pf = this.pendingFormations[i]!;
      if (!pf.active || !pf.formation) continue;
      pf.timer -= dt;
      if (pf.timer > 0) continue;

      this.executeFormation(ctx, pf);
      pf.active = false;
      pf.formation = null;
    }
  }

  private executeFormation(ctx: CombatContext, pf: PendingFormation): void {
    const fmt = pf.formation!;
    const hpScale = getWaveHpScale(this.currentWaveIndex);
    const dmgScale = getWaveDmgScale(this.currentWaveIndex);

    if (fmt.kind === 'stampede') {
      const corridor = fmt.params.corridorWidth ?? 260;
      const rushBonus = fmt.params.rushSpeedBonus ?? 1.25;
      for (const group of fmt.enemies) {
        for (let i = 0; i < group.count; i++) {
          const jitterX = ctx.rng.range(-70, 70);
          const jitterY = ctx.rng.range(-corridor * 0.48, corridor * 0.48);
          const e = spawnEnemy(ctx, group.enemyId, pf.anchorX + jitterX, pf.anchorY + jitterY, {
            hpMult: hpScale,
            dmgMult: dmgScale,
            speedMult: rushBonus,
          });
          if (e) {
            e.kbVx = Math.cos(pf.dirAngle) * 260;
            e.kbVy = Math.sin(pf.dirAngle) * 260;
          }
        }
      }
    } else if (fmt.kind === 'closing_ring') {
      const r = fmt.params.ringRadius ?? 430;
      let total = 0;
      for (const g of fmt.enemies) total += g.count;
      let idx = 0;
      for (const group of fmt.enemies) {
        for (let i = 0; i < group.count; i++) {
          const ang = (idx++ / Math.max(1, total)) * Math.PI * 2;
          const sx = pf.anchorX + Math.cos(ang) * r;
          const sy = pf.anchorY + Math.sin(ang) * r;
          spawnEnemy(ctx, group.enemyId, sx, sy, { hpMult: hpScale, dmgMult: dmgScale });
        }
      }
    } else if (fmt.kind === 'ambush_pincer') {
      const lead = fmt.params.leadDistance ?? 320;
      const spread = fmt.params.flankSpread ?? 250;
      const fx = Math.cos(pf.dirAngle);
      const fy = Math.sin(pf.dirAngle);
      const perpX = -fy;
      const perpY = fx;
      const baseX = pf.anchorX + fx * lead;
      const baseY = pf.anchorY + fy * lead;

      let toggle = 0;
      for (const group of fmt.enemies) {
        for (let i = 0; i < group.count; i++) {
          const side = toggle++ % 2 === 0 ? -1 : 1;
          const sx = baseX + perpX * spread * side + ctx.rng.range(-65, 65);
          const sy = baseY + perpY * spread * side + ctx.rng.range(-65, 65);
          spawnEnemy(ctx, group.enemyId, sx, sy, { hpMult: hpScale, dmgMult: dmgScale });
        }
      }
    }
  }

  private completeRiskShrineAmbush(ctx: CombatContext): void {
    this.shrineAmbushActive = false;
    this.shrineEliteId = 0;

    // Refill Mount Surge CD + drop guaranteed Vault Cache with unowned blueprint!
    ctx.player.spells.mount.cooldownRemaining = 0;
    const bpPool = [
      'bp_ricochet_repeater',
      'bp_vortex_lantern',
      'bp_afterimage_cloak',
      'bp_gale_manta',
    ];
    let bpId: string | undefined;
    for (const id of bpPool) {
      if (
        !ctx.save.unlockedBlueprints.includes(id) &&
        !ctx.player.unbankedBlueprints.includes(id)
      ) {
        bpId = id;
        break;
      }
    }

    ctx.spawnLootDrop(this.shrineX, this.shrineY, 'chest', 55, bpId);
    ctx.events.emit({
      type: 'shrine_trigger',
      shrineId: 'risk_shrine_nw',
      x: this.shrineX,
      y: this.shrineY,
      stage: 'completed',
    });
    ctx.events.emit({
      type: 'callout',
      x: this.shrineX,
      y: this.shrineY - 40,
      text: 'SHRINE CLEARED! MOUNT READY!',
      color: '#00F5A0',
      scale: 1.3,
    });
  }

  private pickSpawnPoint(ctx: CombatContext): { x: number; y: number } {
    const px = ctx.player.x;
    const py = ctx.player.y;
    // Prefer off-screen ring / nearby zone gates (400-640u) so swarms converge thickly on screen!
    const zones = ctx.map.zones;
    for (let attempt = 0; attempt < 4; attempt++) {
      const z = zones[ctx.rng.int(0, zones.length - 1)]!;
      const sp = z.spawnPoints[ctx.rng.int(0, z.spawnPoints.length - 1)]!;
      const dx = sp.x - px;
      const dy = sp.y - py;
      const d2 = dx * dx + dy * dy;
      if (d2 >= 400 * 400 && d2 <= 660 * 660) {
        return {
          x: sp.x + ctx.rng.range(-48, 48),
          y: sp.y + ctx.rng.range(-48, 48),
        };
      }
    }
    return this.findSafeRingPos(ctx, px, py, 410, 590);
  }

  private findSafeRingPos(
    ctx: CombatContext,
    cx: number,
    cy: number,
    minR: number,
    maxR: number,
  ): { x: number; y: number } {
    for (let i = 0; i < 8; i++) {
      const ang = ctx.rng.range(0, Math.PI * 2);
      const dist = ctx.rng.range(minR, maxR);
      const x = cx + Math.cos(ang) * dist;
      const y = cy + Math.sin(ang) * dist;
      if (!isPositionBlocked(x, y, 22, ctx.map, true)) {
        return { x, y };
      }
    }
    return {
      x: Math.max(120, Math.min(ctx.map.width - 120, cx + minR)),
      y: Math.max(120, Math.min(ctx.map.height - 120, cy)),
    };
  }
}
