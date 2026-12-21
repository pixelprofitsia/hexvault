import type { VisualSettings } from '@sim/meta/SaveSchema';
import { Container, Particle, ParticleContainer, Sprite } from 'pixi.js';
import { COMIC_PALETTE, hexToNumber } from './ProceduralComicAtlas';
import type { SpriteKey, TextureRegistry } from './TextureRegistry';

const MAX_AIR_PARTICLES = 540;
const MAX_GROUND_DECALS = 180;
const MAX_SMEAR_ARCS = 32;
const MAX_SHOCKWAVES = 14;
const MAX_LIGHTNING_BURSTS = 24;

interface PooledParticleData {
  active: boolean;
  particle: Particle;
  x: number;
  y: number;
  vx: number;
  vy: number;
  drag: number;
  rotSpeed: number;
  startScaleX: number;
  startScaleY: number;
  endScaleX: number;
  endScaleY: number;
  startAlpha: number;
  life: number;
  maxLife: number;
}

interface SmearArcSlot {
  active: boolean;
  sprite: Sprite;
  life: number;
  maxLife: number;
  baseScale: number;
  spinSpeed: number;
  isMedievalCleave: boolean;
}

interface ShockwaveSlot {
  active: boolean;
  sprite: Sprite;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

interface LightningBurstSlot {
  active: boolean;
  sprite: Sprite;
  life: number;
  maxLife: number;
  baseScaleX: number;
  baseScaleY: number;
}

/**
 * High-throughput PixiJS v8 VFX engine combining:
 * 1. Single-batch `ParticleContainer` pools for sparks, debris, fading ground scorch/skid decals,
 *    impact starbursts & XP streaks.
 * 2. Single-atlas Sheet 6 Medieval Skill VFX Sprite pools (`vfx_cleave`, `vfx_shockwave`,
 *    `vfx_lightning_burst`) sharing `hexvault_atlas.png` so ALL active cleaves, shield novas,
 *    and lightning chains batch in 1 draw call at razor-sharp contrast over the dark meadow!
 */
export class ParticleLayer {
  /** Layer 1b: Fading scorch craters & Warhorse/Dash skid streaks (below telegraphs & entities). */
  public readonly groundDecalContainer: ParticleContainer;
  /** Layer 6: Ultra-visible Spider-Verse Skill VFX (`vfx_cleave`, `vfx_shockwave`, `vfx_lightning_burst`) + Batched Sparks. */
  public readonly vfxContainer = new Container();

  private readonly airParticleContainer: ParticleContainer;
  /** Single-source container holding all Sheet 6 Skill VFX sprites for 1-draw-call WebGL2 batching. */
  private readonly skillVfxContainer = new Container();
  private readonly registry: TextureRegistry;

  private readonly airPool: PooledParticleData[] = [];
  private readonly decalPool: PooledParticleData[] = [];
  private readonly smears: SmearArcSlot[] = [];
  private readonly shockwaves: ShockwaveSlot[] = [];
  private readonly lightnings: LightningBurstSlot[] = [];
  private airCursor = 0;
  private decalCursor = 0;
  private smearCursor = 0;
  private shockCursor = 0;
  private lightningCursor = 0;

  constructor(registry: TextureRegistry) {
    this.registry = registry;
    const baseTex = registry.getTexture('fx_spark');

    this.groundDecalContainer = new ParticleContainer({
      texture: baseTex,
      dynamicProperties: {
        position: true,
        rotation: true,
        color: true,
        vertex: true,
        uvs: true,
      },
    });

    this.airParticleContainer = new ParticleContainer({
      texture: baseTex,
      dynamicProperties: {
        position: true,
        rotation: true,
        color: true,
        vertex: true,
        uvs: true,
      },
    });

    this.vfxContainer.addChild(this.skillVfxContainer);
    this.vfxContainer.addChild(this.airParticleContainer);

    // Pre-allocate zero-GC air particle pool
    for (let i = 0; i < MAX_AIR_PARTICLES; i++) {
      const p = new Particle({
        texture: baseTex,
        x: -99999,
        y: -99999,
        scaleX: 0,
        scaleY: 0,
        anchorX: 0.5,
        anchorY: 0.5,
        tint: 0xffffff,
        alpha: 0,
      });
      this.airParticleContainer.addParticle(p);
      this.airPool.push({
        active: false,
        particle: p,
        x: -99999,
        y: -99999,
        vx: 0,
        vy: 0,
        drag: 6,
        rotSpeed: 0,
        startScaleX: 1,
        startScaleY: 1,
        endScaleX: 0,
        endScaleY: 0,
        startAlpha: 1,
        life: 0,
        maxLife: 0.25,
      });
    }

    // Pre-allocate zero-GC fading ground decal pool
    const scorchTex = registry.getTexture('fx_scorch');
    for (let i = 0; i < MAX_GROUND_DECALS; i++) {
      const p = new Particle({
        texture: scorchTex,
        x: -99999,
        y: -99999,
        scaleX: 0,
        scaleY: 0,
        anchorX: 0.5,
        anchorY: 0.5,
        tint: 0xffffff,
        alpha: 0,
      });
      this.groundDecalContainer.addParticle(p);
      this.decalPool.push({
        active: false,
        particle: p,
        x: -99999,
        y: -99999,
        vx: 0,
        vy: 0,
        drag: 0,
        rotSpeed: 0,
        startScaleX: 1,
        startScaleY: 1,
        endScaleX: 1,
        endScaleY: 1,
        startAlpha: 0.65,
        life: 0,
        maxLife: 4.5,
      });
    }

    // Pre-allocate Sheet 6 Cleave Smear Arc pool (`vfx_cleave`)
    const cleaveTex = registry.getMedievalTexture('vfx_cleave') ?? registry.getTexture('fx_smear_slash');
    for (let i = 0; i < MAX_SMEAR_ARCS; i++) {
      const sprite = new Sprite(cleaveTex);
      sprite.anchor.set(0.45, 0.5);
      sprite.visible = false;
      this.skillVfxContainer.addChild(sprite);
      this.smears.push({
        active: false,
        sprite,
        life: 0,
        maxLife: 0.14,
        baseScale: 1,
        spinSpeed: 2.2,
        isMedievalCleave: registry.hasMedievalAtlas(),
      });
    }

    // Pre-allocate Sheet 6 Expanding Shield Nova Shockwave pool (`vfx_shockwave`)
    const shockTex = registry.getMedievalTexture('vfx_shockwave') ?? registry.getTexture('fx_ring');
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sprite = new Sprite(shockTex);
      sprite.anchor.set(0.5, 0.5);
      sprite.visible = false;
      this.skillVfxContainer.addChild(sprite);
      this.shockwaves.push({
        active: false,
        sprite,
        life: 0,
        maxLife: 0.16,
        startScale: 0.25,
        endScale: 1.4,
      });
    }

    // Pre-allocate Sheet 6 Chain Lightning Bolt + Starburst pool (`vfx_lightning_burst`)
    const boltTex =
      registry.getMedievalTexture('vfx_lightning_burst') ?? registry.getTexture('fx_starburst');
    for (let i = 0; i < MAX_LIGHTNING_BURSTS; i++) {
      const sprite = new Sprite(boltTex);
      sprite.anchor.set(0.5, 0.5);
      sprite.visible = false;
      this.skillVfxContainer.addChild(sprite);
      this.lightnings.push({
        active: false,
        sprite,
        life: 0,
        maxLife: 0.13,
        baseScaleX: 1,
        baseScaleY: 1,
      });
    }
  }

  private allocAir(): PooledParticleData {
    for (let tries = 0; tries < 8; tries++) {
      const idx = this.airCursor;
      this.airCursor = (this.airCursor + 1) % MAX_AIR_PARTICLES;
      const slot = this.airPool[idx]!;
      if (!slot.active) return slot;
    }
    const idx = this.airCursor;
    this.airCursor = (this.airCursor + 1) % MAX_AIR_PARTICLES;
    return this.airPool[idx]!;
  }

  private allocDecal(): PooledParticleData {
    const idx = this.decalCursor;
    this.decalCursor = (this.decalCursor + 1) % MAX_GROUND_DECALS;
    return this.decalPool[idx]!;
  }

  private emitAir(
    key: SpriteKey,
    x: number,
    y: number,
    vx: number,
    vy: number,
    tint: number,
    startScaleX: number,
    startScaleY: number,
    endScaleX: number,
    endScaleY: number,
    life: number,
    rotation: number,
    rotSpeed = 0,
    drag = 6,
    alpha = 1,
  ): void {
    const slot = this.allocAir();
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.drag = drag;
    slot.rotSpeed = rotSpeed;
    slot.startScaleX = startScaleX;
    slot.startScaleY = startScaleY;
    slot.endScaleX = endScaleX;
    slot.endScaleY = endScaleY;
    slot.startAlpha = alpha;
    slot.life = life;
    slot.maxLife = Math.max(0.02, life);

    const p = slot.particle;
    p.texture = this.registry.getTexture(key);
    p.x = x;
    p.y = y;
    p.rotation = rotation;
    p.scaleX = startScaleX;
    p.scaleY = startScaleY;
    p.tint = tint;
    p.alpha = alpha;
  }

  spawnHitSparks(x: number, y: number, angle: number, isCrit: boolean): void {
    const count = isCrit ? 8 : 4;
    const tint = isCrit ? COMIC_PALETTE.goldNum : COMIC_PALETTE.cyanNum;
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * (isCrit ? 1.9 : 1.15);
      const a = angle + spread;
      const spd = (isCrit ? 240 : 155) + Math.random() * 145;
      this.emitAir(
        'fx_spark',
        x,
        y,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        i === 0 ? COMIC_PALETTE.paperWhiteNum : tint,
        isCrit ? 1.35 : 0.95,
        isCrit ? 1.25 : 0.88,
        0.15,
        0.15,
        isCrit ? 0.22 : 0.16,
        a,
        0,
        9,
        0.98,
      );
    }
    if (isCrit) {
      this.spawnStarburst(x, y, 1.05, COMIC_PALETTE.goldNum);
    }
  }

  spawnKillBurst(x: number, y: number, isElite: boolean, isBoss: boolean): void {
    const count = isBoss ? 28 : isElite ? 15 : 7;
    const tint = isBoss
      ? COMIC_PALETTE.goldNum
      : isElite
        ? COMIC_PALETTE.dangerNum
        : hexToNumber(COMIC_PALETTE.fodderSlateLight, 0x6c6891);

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const spd = (isBoss ? 270 : isElite ? 195 : 125) + Math.random() * 140;
      this.emitAir(
        i % 2 === 0 ? 'fx_debris' : 'fx_spark',
        x,
        y,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        i % 3 === 0 ? COMIC_PALETTE.goldNum : tint,
        isBoss ? 1.6 : isElite ? 1.2 : 0.9,
        isBoss ? 1.6 : isElite ? 1.2 : 0.9,
        0.1,
        0.1,
        isBoss ? 0.55 : isElite ? 0.36 : 0.24,
        a,
        (Math.random() - 0.5) * 14,
        5.5,
        0.96,
      );
    }
    this.spawnStarburst(x, y, isBoss ? 2.5 : isElite ? 1.55 : 0.8, COMIC_PALETTE.goldNum);
    this.spawnScorchDecal(x, y, isBoss ? 2.5 : isElite ? 1.35 : 0.65, isBoss ? 8 : 3.5);
  }

  spawnStarburst(x: number, y: number, scale = 1, tint: number = COMIC_PALETTE.goldNum): void {
    this.emitAir(
      'fx_starburst',
      x,
      y,
      0,
      0,
      tint,
      scale * 0.5,
      scale * 0.5,
      scale * 1.3,
      scale * 1.3,
      0.09,
      Math.random() * Math.PI,
      6,
      0,
      1,
    );
  }

  /**
   * High-impact radial burst using crisp Sheet 6 `vfx_shockwave` (spiked cyan-white nova ring)
   * whenever the medieval atlas is loaded, falling back to procedural `fx_ring` if offline.
   */
  spawnRingWave(x: number, y: number, radius: number, tint: number, duration = 0.2): void {
    const shockTex = this.registry.getMedievalTexture('vfx_shockwave');
    if (shockTex) {
      const slot = this.shockwaves[this.shockCursor]!;
      this.shockCursor = (this.shockCursor + 1) % MAX_SHOCKWAVES;

      const endScale = Math.max(0.55, (radius * 2.15) / 210);
      slot.active = true;
      slot.maxLife = Math.max(0.11, Math.min(0.28, duration));
      slot.life = slot.maxLife;
      slot.startScale = endScale * 0.28;
      slot.endScale = endScale;

      slot.sprite.texture = shockTex;
      slot.sprite.visible = true;
      slot.sprite.position.set(x, y);
      slot.sprite.rotation = Math.random() * 0.5 - 0.25;
      slot.sprite.scale.set(slot.startScale, slot.startScale * 0.88);
      // Keep native blazing electric cyan/white for cyan blasts; apply clean tint for gold/emerald/danger
      slot.sprite.tint =
        tint === COMIC_PALETTE.cyanNum || tint === COMIC_PALETTE.paperWhiteNum ? 0xffffff : tint;
      slot.sprite.alpha = 0.98;
      return;
    }

    const endScale = Math.max(0.6, (radius * 2) / 64);
    this.emitAir(
      'fx_ring',
      x,
      y,
      0,
      0,
      tint,
      endScale * 0.2,
      endScale * 0.2,
      endScale,
      endScale,
      duration,
      0,
      0,
      0,
      0.9,
    );
  }

  /**
   * Spawns a razor-sharp Sheet 6 `vfx_lightning_burst` bolt stretching between (x0, y0) -> (x1, y1)
   * with a golden 7-point comic starburst impact at the destination.
   */
  spawnLightningBurst(x0: number, y0: number, x1: number, y1: number, tint = 0xffffff): void {
    const tex = this.registry.getMedievalTexture('vfx_lightning_burst');
    if (!tex) {
      this.spawnStarburst(x1, y1, 1.0, COMIC_PALETTE.goldNum);
      return;
    }
    const slot = this.lightnings[this.lightningCursor]!;
    this.lightningCursor = (this.lightningCursor + 1) % MAX_LIGHTNING_BURSTS;

    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.max(44, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx);

    slot.active = true;
    slot.maxLife = 0.125;
    slot.life = slot.maxLife;
    slot.baseScaleX = Math.max(0.45, dist / 175);
    slot.baseScaleY = Math.max(0.42, Math.min(0.85, dist / 210));

    slot.sprite.texture = tex;
    slot.sprite.visible = true;
    slot.sprite.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5);
    slot.sprite.rotation = angle;
    slot.sprite.scale.set(slot.baseScaleX, slot.baseScaleY);
    slot.sprite.tint = tint;
    slot.sprite.alpha = 0.98;
  }

  spawnXpStreak(fromX: number, fromY: number, toX: number, toY: number, tier: 1 | 2 | 3): void {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const a = Math.atan2(dy, dx);
    const tint =
      tier === 3
        ? COMIC_PALETTE.goldNum
        : tier === 2
          ? COMIC_PALETTE.cyanNum
          : hexToNumber(COMIC_PALETTE.xpMint, 0x38f9b3);
    this.emitAir(
      'fx_spark',
      fromX,
      fromY,
      dx * 3.5,
      dy * 3.5,
      tint,
      0.95 + tier * 0.22,
      0.75,
      0.1,
      0.1,
      0.14,
      a,
      0,
      4,
      0.88,
    );
  }

  spawnScorchDecal(x: number, y: number, scale = 1, life = 4.5): void {
    const slot = this.allocDecal();
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = 0;
    slot.vy = 0;
    slot.drag = 0;
    slot.rotSpeed = 0;
    slot.startScaleX = scale;
    slot.startScaleY = scale;
    slot.endScaleX = scale * 1.04;
    slot.endScaleY = scale * 1.04;
    slot.startAlpha = 0.65;
    slot.life = life;
    slot.maxLife = life;

    const p = slot.particle;
    p.texture = this.registry.getTexture('fx_scorch');
    p.x = x;
    p.y = y;
    p.rotation = Math.random() * Math.PI * 2;
    p.scaleX = scale;
    p.scaleY = scale;
    p.tint = 0xffffff;
    p.alpha = 0.65;
  }

  spawnSkidDecal(x: number, y: number, angle: number, scale = 1): void {
    const slot = this.allocDecal();
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = 0;
    slot.vy = 0;
    slot.drag = 0;
    slot.rotSpeed = 0;
    slot.startScaleX = scale;
    slot.startScaleY = scale;
    slot.endScaleX = scale;
    slot.endScaleY = scale;
    slot.startAlpha = 0.72;
    slot.life = 3.2;
    slot.maxLife = 3.2;

    const p = slot.particle;
    p.texture = this.registry.getTexture('fx_skid');
    p.x = x;
    p.y = y;
    p.rotation = angle;
    p.scaleX = scale;
    p.scaleY = scale;
    p.tint = 0xffffff;
    p.alpha = 0.72;
  }

  /**
   * Spawns a fast, ultra-visible Sheet 6 `vfx_cleave` white-gold-cyan crescent arc
   * snapping aggressively (`0.78x -> 1.3x` overshoot in 55ms) across the dark medieval field.
   */
  spawnSmearArc(
    x: number,
    y: number,
    angle: number,
    radius: number,
    colorHex: string,
    flipY = false,
  ): void {
    const slot = this.smears[this.smearCursor]!;
    this.smearCursor = (this.smearCursor + 1) % MAX_SMEAR_ARCS;

    const cleaveTex = this.registry.getMedievalTexture('vfx_cleave');
    const isMedieval = cleaveTex !== null;
    const baseScale = isMedieval
      ? Math.max(0.68, (radius * 2.1) / 210)
      : Math.max(0.6, (radius * 2) / 96);

    slot.active = true;
    slot.maxLife = isMedieval ? 0.145 : 0.135;
    slot.life = slot.maxLife;
    slot.baseScale = baseScale;
    slot.spinSpeed = flipY ? -2.8 : 2.8;
    slot.isMedievalCleave = isMedieval;

    slot.sprite.texture = cleaveTex ?? this.registry.getTexture('fx_smear_slash');
    slot.sprite.anchor.set(isMedieval ? 0.42 : 0.5, 0.5);
    slot.sprite.visible = true;
    slot.sprite.position.set(x + Math.cos(angle) * (radius * 0.14), y + Math.sin(angle) * (radius * 0.14));
    slot.sprite.rotation = angle - (flipY ? -0.24 : 0.24);
    slot.sprite.scale.set(baseScale * 0.78, (flipY ? -1 : 1) * baseScale * 0.78);
    // Preserve native blazing white-gold-cyan Sheet 6 cleave palette without dark tinting!
    slot.sprite.tint = isMedieval ? 0xffffff : hexToNumber(colorHex, COMIC_PALETTE.cyanNum);
    slot.sprite.alpha = 0.98;
  }

  update(dt: number, settings: VisualSettings): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    const vfxCap = settings.playerVfxOpacity;

    // 1. Update air particles (single batched ParticleContainer)
    for (let i = 0; i < MAX_AIR_PARTICLES; i++) {
      const s = this.airPool[i]!;
      if (!s.active) continue;
      s.life -= safeDt;
      if (s.life <= 0) {
        s.active = false;
        s.particle.scaleX = 0;
        s.particle.scaleY = 0;
        s.particle.alpha = 0;
        continue;
      }
      const u = 1 - s.life / s.maxLife;
      const damp = s.drag > 0 ? Math.exp(-s.drag * safeDt) : 1;
      s.vx *= damp;
      s.vy *= damp;
      s.x += s.vx * safeDt;
      s.y += s.vy * safeDt;

      const p = s.particle;
      p.x = s.x;
      p.y = s.y;
      p.rotation += s.rotSpeed * safeDt;
      p.scaleX = s.startScaleX + (s.endScaleX - s.startScaleX) * u;
      p.scaleY = s.startScaleY + (s.endScaleY - s.startScaleY) * u;
      p.alpha = s.startAlpha * (1 - u * u) * vfxCap;
    }

    // 2. Update fading ground decals
    for (let i = 0; i < MAX_GROUND_DECALS; i++) {
      const s = this.decalPool[i]!;
      if (!s.active) continue;
      s.life -= safeDt;
      if (s.life <= 0) {
        s.active = false;
        s.particle.scaleX = 0;
        s.particle.scaleY = 0;
        s.particle.alpha = 0;
        continue;
      }
      const ratio = s.life / s.maxLife;
      const fade = ratio < 0.3 ? ratio / 0.3 : 1;
      s.particle.alpha = s.startAlpha * fade;
    }

    // 3. Update Sheet 6 Cleave Smear Arcs (snappy 60ms 0.78x -> 1.3x Spider-Verse pop!)
    let activeSmears = 0;
    for (let i = 0; i < MAX_SMEAR_ARCS; i++) {
      if (this.smears[i]!.active) activeSmears++;
    }
    const smearOverlapFade =
      activeSmears > 3 ? Math.max(0.32, Math.min(0.95, 1.0 / Math.sqrt(activeSmears / 2))) : 0.96;

    for (let i = 0; i < MAX_SMEAR_ARCS; i++) {
      const sm = this.smears[i]!;
      if (!sm.active) continue;
      sm.life -= safeDt;
      if (sm.life <= 0) {
        sm.active = false;
        sm.sprite.visible = false;
        continue;
      }
      const u = 1 - sm.life / sm.maxLife;
      sm.sprite.rotation += sm.spinSpeed * safeDt;
      // Fast 40% snap overshoot then crisp hold-fade
      const pop = u < 0.4 ? 0.78 + (u / 0.4) * 0.52 : 1.3 - ((u - 0.4) / 0.6) * 0.14;
      const signY = sm.sprite.scale.y < 0 ? -1 : 1;
      sm.sprite.scale.set(sm.baseScale * pop, signY * sm.baseScale * pop);
      const fade = u < 0.55 ? 1 : (1 - u) / 0.45;
      sm.sprite.alpha = fade * smearOverlapFade * Math.max(0.35, vfxCap);
    }

    // 4. Update Sheet 6 Expanding Shield Nova Shockwaves (`vfx_shockwave`)
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = this.shockwaves[i]!;
      if (!sw.active) continue;
      sw.life -= safeDt;
      if (sw.life <= 0) {
        sw.active = false;
        sw.sprite.visible = false;
        continue;
      }
      const u = 1 - sw.life / sw.maxLife;
      const easeOut = 1 - (1 - u) * (1 - u);
      const sc = sw.startScale + (sw.endScale - sw.startScale) * easeOut;
      sw.sprite.scale.set(sc, sc * 0.88);
      sw.sprite.alpha = (1 - u * u) * Math.max(0.45, vfxCap);
    }

    // 5. Update Sheet 6 Chain Lightning Bursts (`vfx_lightning_burst`)
    for (let i = 0; i < MAX_LIGHTNING_BURSTS; i++) {
      const lb = this.lightnings[i]!;
      if (!lb.active) continue;
      lb.life -= safeDt;
      if (lb.life <= 0) {
        lb.active = false;
        lb.sprite.visible = false;
        continue;
      }
      const u = 1 - lb.life / lb.maxLife;
      const snap = u < 0.35 ? 1.15 : 1.0 - (u - 0.35) * 0.3;
      lb.sprite.scale.set(lb.baseScaleX, lb.baseScaleY * snap);
      lb.sprite.alpha = (u < 0.5 ? 1 : (1 - u) / 0.5) * Math.max(0.45, vfxCap);
    }
  }

  clear(): void {
    for (let i = 0; i < MAX_AIR_PARTICLES; i++) {
      const s = this.airPool[i]!;
      s.active = false;
      s.particle.scaleX = 0;
      s.particle.scaleY = 0;
      s.particle.alpha = 0;
    }
    for (let i = 0; i < MAX_GROUND_DECALS; i++) {
      const s = this.decalPool[i]!;
      s.active = false;
      s.particle.scaleX = 0;
      s.particle.scaleY = 0;
      s.particle.alpha = 0;
    }
    for (let i = 0; i < MAX_SMEAR_ARCS; i++) {
      const sm = this.smears[i]!;
      sm.active = false;
      sm.sprite.visible = false;
    }
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = this.shockwaves[i]!;
      sw.active = false;
      sw.sprite.visible = false;
    }
    for (let i = 0; i < MAX_LIGHTNING_BURSTS; i++) {
      const lb = this.lightnings[i]!;
      lb.active = false;
      lb.sprite.visible = false;
    }
  }

  destroy(): void {
    this.groundDecalContainer.destroy();
    this.vfxContainer.destroy({ children: true });
  }
}
