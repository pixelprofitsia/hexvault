import type { VisualSettings } from '@sim/meta/SaveSchema';
import { Container, Particle, ParticleContainer, Sprite } from 'pixi.js';
import { COMIC_PALETTE, hexToNumber } from './ProceduralComicAtlas';
import type { SpriteKey, TextureRegistry } from './TextureRegistry';

const MAX_AIR_PARTICLES = 520;
const MAX_GROUND_DECALS = 180;
const MAX_SMEAR_ARCS = 28;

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
}

/**
 * High-throughput PixiJS v8 `ParticleContainer` FX engine sharing the single packed
 * procedural comic atlas (`TextureSource`) for single-draw-call sparks, debris, impact
 * starbursts, XP vacuum streaks, fading ground scorch/skid decals, and Ben-Day weapon smear arcs.
 */
export class ParticleLayer {
  /** Layer 1b: Fading scorch craters & dash/mount skid streaks (below telegraphs & entities). */
  public readonly groundDecalContainer: ParticleContainer;
  /** Layer 6: Sparks, debris, XP vacuum streaks, comic starbursts & Ben-Day smear arcs. */
  public readonly vfxContainer = new Container();

  private readonly airParticleContainer: ParticleContainer;
  private readonly smearContainer = new Container();
  private readonly registry: TextureRegistry;

  private readonly airPool: PooledParticleData[] = [];
  private readonly decalPool: PooledParticleData[] = [];
  private readonly smears: SmearArcSlot[] = [];
  private airCursor = 0;
  private decalCursor = 0;
  private smearCursor = 0;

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

    this.vfxContainer.addChild(this.smearContainer);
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

    // Pre-allocate zero-GC fading ground decal pool (scorch marks, dash skids)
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

    // Pre-allocate Ben-Day halftone weapon smear arcs
    const smearTex = registry.getTexture('fx_smear_slash');
    for (let i = 0; i < MAX_SMEAR_ARCS; i++) {
      const sprite = new Sprite(smearTex);
      sprite.anchor.set(0.5, 0.5);
      sprite.visible = false;
      this.smearContainer.addChild(sprite);
      this.smears.push({
        active: false,
        sprite,
        life: 0,
        maxLife: 0.13,
        baseScale: 1,
        spinSpeed: 2.2,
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
    const count = isCrit ? 7 : 3;
    const tint = isCrit ? COMIC_PALETTE.goldNum : COMIC_PALETTE.cyanNum;
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * (isCrit ? 1.8 : 1.1);
      const a = angle + spread;
      const spd = (isCrit ? 220 : 140) + Math.random() * 140;
      this.emitAir(
        'fx_spark',
        x,
        y,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        i === 0 ? COMIC_PALETTE.paperWhiteNum : tint,
        isCrit ? 1.2 : 0.85,
        isCrit ? 1.15 : 0.8,
        0.15,
        0.15,
        isCrit ? 0.22 : 0.16,
        a,
        0,
        9,
        0.95,
      );
    }
    if (isCrit) {
      this.spawnStarburst(x, y, 0.95, COMIC_PALETTE.goldNum);
    }
  }

  spawnKillBurst(x: number, y: number, isElite: boolean, isBoss: boolean): void {
    const count = isBoss ? 26 : isElite ? 14 : 6;
    const tint = isBoss
      ? COMIC_PALETTE.goldNum
      : isElite
        ? COMIC_PALETTE.dangerNum
        : COMIC_PALETTE.fodderSlateLight
          ? hexToNumber(COMIC_PALETTE.fodderSlateLight, 0x6c6891)
          : 0x6c6891;

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const spd = (isBoss ? 260 : isElite ? 185 : 115) + Math.random() * 140;
      this.emitAir(
        i % 2 === 0 ? 'fx_debris' : 'fx_spark',
        x,
        y,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        i % 3 === 0 ? COMIC_PALETTE.goldNum : tint,
        isBoss ? 1.5 : isElite ? 1.15 : 0.85,
        isBoss ? 1.5 : isElite ? 1.15 : 0.85,
        0.1,
        0.1,
        isBoss ? 0.55 : isElite ? 0.36 : 0.24,
        a,
        (Math.random() - 0.5) * 14,
        5.5,
        0.95,
      );
    }
    this.spawnStarburst(x, y, isBoss ? 2.4 : isElite ? 1.45 : 0.72, COMIC_PALETTE.goldNum);
    this.spawnScorchDecal(x, y, isBoss ? 2.4 : isElite ? 1.3 : 0.62, isBoss ? 8 : 3.5);
  }

  spawnStarburst(x: number, y: number, scale = 1, tint: number = COMIC_PALETTE.goldNum): void {
    this.emitAir(
      'fx_starburst',
      x,
      y,
      0,
      0,
      tint,
      scale * 0.45,
      scale * 0.45,
      scale * 1.25,
      scale * 1.25,
      0.085,
      Math.random() * Math.PI,
      6,
      0,
      1,
    );
  }

  spawnRingWave(x: number, y: number, radius: number, tint: number, duration = 0.24): void {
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
      0.9 + tier * 0.2,
      0.7,
      0.1,
      0.1,
      0.14,
      a,
      0,
      4,
      0.85,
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
   * Spawns a crisp Ben-Day halftone Spider-Verse melee / active wave smear arc.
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

    const scale = Math.max(0.55, (radius * 2) / 96);
    slot.active = true;
    slot.maxLife = 0.135;
    slot.life = slot.maxLife;
    slot.baseScale = scale;
    slot.spinSpeed = flipY ? -3.4 : 3.4;

    slot.sprite.visible = true;
    slot.sprite.position.set(x, y);
    slot.sprite.rotation = angle - (flipY ? -0.35 : 0.35);
    slot.sprite.scale.set(scale, flipY ? -scale : scale);
    slot.sprite.tint = hexToNumber(colorHex, COMIC_PALETTE.cyanNum);
    slot.sprite.alpha = 0.92;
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

    // 3. Update Ben-Day Weapon Smear Arcs
    let activeSmears = 0;
    for (let i = 0; i < MAX_SMEAR_ARCS; i++) {
      if (this.smears[i]!.active) activeSmears++;
    }
    const smearOverlapFade =
      activeSmears > 2 ? Math.max(0.22, Math.min(0.88, 0.9 / Math.sqrt(activeSmears))) : 0.9;

    for (let i = 0; i < MAX_SMEAR_ARCS; i++) {
      const sm = this.smears[i]!;
      if (!sm.active) continue;
      sm.life -= safeDt;
      if (sm.life <= 0) {
        sm.active = false;
        sm.sprite.visible = false;
        continue;
      }
      const ratio = sm.life / sm.maxLife;
      sm.sprite.rotation += sm.spinSpeed * safeDt;
      const pop = 1 + (1 - ratio) * 0.22;
      const signY = sm.sprite.scale.y < 0 ? -1 : 1;
      sm.sprite.scale.set(sm.baseScale * pop, signY * sm.baseScale * pop);
      sm.sprite.alpha = ratio * smearOverlapFade * vfxCap;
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
  }

  destroy(): void {
    this.groundDecalContainer.destroy();
    this.vfxContainer.destroy({ children: true });
  }
}
