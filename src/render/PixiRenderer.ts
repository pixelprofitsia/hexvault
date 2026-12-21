import type { LevelMapDef, MapObstacle } from '@data/schemas';
import type { SimEvent } from '@engine/EventBus';
import type { TouchAimPreview } from '@input/types';
import { createDefaultSettings, type VisualSettings } from '@sim/meta/SaveSchema';
import type { EnemyState, ISimWorld, ProjectileState } from '@sim/types';
import { Application, Container, Graphics, Sprite } from 'pixi.js';
import { CapeRibbonRenderer } from './CapeRibbonRenderer';
import { DiegeticHudRenderer } from './DiegeticHudRenderer';
import { ParticleLayer } from './ParticleLayer';
import { buildProceduralComicAtlas, COMIC_PALETTE, hexToNumber } from './ProceduralComicAtlas';
import { ComicPostController } from './shaders/ComicPostFilter';
import { TelegraphRenderer } from './TelegraphRenderer';
import { type SpriteKey, TextureRegistry } from './TextureRegistry';

interface SpritePool {
  readonly container: Container;
  readonly sprites: Sprite[];
  used: number;
}

function createSpritePool(initialCapacity: number): SpritePool {
  const container = new Container();
  const sprites: Sprite[] = [];
  for (let i = 0; i < initialCapacity; i++) {
    const s = new Sprite();
    s.anchor.set(0.5, 0.5);
    s.visible = false;
    container.addChild(s);
    sprites.push(s);
  }
  return { container, sprites, used: 0 };
}

function acquireSprite(pool: SpritePool): Sprite {
  if (pool.used < pool.sprites.length) {
    const s = pool.sprites[pool.used++]!;
    s.visible = true;
    return s;
  }
  const s = new Sprite();
  s.anchor.set(0.5, 0.5);
  pool.container.addChild(s);
  pool.sprites.push(s);
  pool.used++;
  return s;
}

function finalizePool(pool: SpritePool): void {
  for (let i = pool.used; i < pool.sprites.length; i++) {
    const s = pool.sprites[i]!;
    if (!s.visible) break;
    s.visible = false;
  }
  pool.used = 0;
}

/**
 * Main Spider-Verse PixiJS v8 WebGL2 Renderer for HEXVAULT.
 * Enforces the strict 7-layer Horde Readability Z-stack, single-atlas sprite batching,
 * stepped 12-15 FPS comic attitude on smooth 60 FPS interpolated transforms, and
 * conditional zero-idle-cost chromatic post-FX.
 */
export class PixiRenderer {
  private app: Application | null = null;
  private hostEl: HTMLElement | null = null;
  private readonly registry = new TextureRegistry();

  // Root containers
  private readonly worldContainer = new Container();
  private readonly screenOverlayContainer = new Container();

  // Strict 7-layer Z-stack inside worldContainer
  private readonly arenaLayer = new Graphics();
  private readonly lootBeamLayer = new Graphics();
  private readonly eliteFxLayer = new Graphics();
  private readonly beamVfxLayer = new Graphics();

  private readonly xpPool = createSpritePool(280);
  private readonly lootPool = createSpritePool(48);
  private readonly shadowPool = createSpritePool(650);
  private readonly fodderPool = createSpritePool(650);
  private readonly elitePool = createSpritePool(48);
  private readonly interactablePool = createSpritePool(24);
  private readonly friendlyProjPool = createSpritePool(320);
  private readonly enemyProjPool = createSpritePool(200);

  // Hero & Boss dedicated sprites (Layer 5)
  private heroShadowSprite: Sprite | null = null;
  private heroSprite: Sprite | null = null;
  private weaponSocketSprite: Sprite | null = null;
  private offhandSocketSprite: Sprite | null = null;
  private bossShadowSprite: Sprite | null = null;
  private bossSprite: Sprite | null = null;

  // Sub-renderers
  private capeRenderer: CapeRibbonRenderer | null = null;
  private telegraphRenderer: TelegraphRenderer | null = null;
  private particleLayer: ParticleLayer | null = null;
  private hudRenderer: DiegeticHudRenderer | null = null;
  private postController: ComicPostController | null = null;

  // Camera state (smooth 60 FPS + damped directional kick)
  private camX = 1300;
  private camY = 1050;
  private camInitialized = false;
  private kickX = 0;
  private kickY = 0;
  private kickVx = 0;
  private kickVy = 0;
  private viewWidth = 1280;
  private viewHeight = 720;
  private worldZoom = 1.0;

  // Adaptive mobile thermal DPR scaling (1.75 -> 1.35 -> 1.0 with 6s cooldown)
  private isCoarsePointer = false;
  private activeDpr = 1.0;
  private emaRenderMs = 8.0;
  private emaFrameDtMs = 16.0;
  private slowDurationSec = 0;
  private thermalCooldownSec = 0;

  private currentMapId = '';
  private currentSettings: VisualSettings = createDefaultSettings();
  private animClock = 0;
  private lastHeroX = 1300;
  private lastHeroY = 1050;
  private lastClassId = 'vanguard';
  private mountSkidAccum = 0;
  private cleaveFlip = false;
  private lastWeaponKey = '';
  private lastOffhandKey = '';

  // Genuine WebGL2 draw-call instrumentation
  private frameDrawCalls = 0;
  private lastDrawCalls = 0;
  private restoreGlHooks: (() => void) | null = null;

  async init(hostEl: HTMLElement): Promise<void> {
    if (this.app) return;
    this.hostEl = hostEl;

    const app = new Application();
    const initWidth = Math.max(320, hostEl.clientWidth || window.innerWidth || 1280);
    const initHeight = Math.max(240, hostEl.clientHeight || window.innerHeight || 720);
    this.isCoarsePointer = this.detectCoarsePointer();
    const maxInitialDpr = this.isCoarsePointer ? 1.75 : 2.0;
    const dpr = Math.min(window.devicePixelRatio || 1, maxInitialDpr);
    this.activeDpr = dpr;

    await app.init({
      width: initWidth,
      height: initHeight,
      preference: 'webgl',
      antialias: true,
      autoDensity: true,
      resolution: dpr,
      backgroundColor: COMIC_PALETTE.inkNum,
      powerPreference: 'high-performance',
      autoStart: false,
    });

    this.app = app;
    this.viewWidth = initWidth;
    this.viewHeight = initHeight;
    this.worldZoom = this.computeWorldZoom(initWidth, initHeight);
    this.worldContainer.scale.set(this.worldZoom, this.worldZoom);

    app.canvas.style.display = 'block';
    app.canvas.style.width = '100%';
    app.canvas.style.height = '100%';
    app.canvas.style.touchAction = 'none';
    hostEl.appendChild(app.canvas);

    this.installGlDrawCallCounter(app);

    // 1. Boot-time 2x-supersampled procedural graphic-novel atlas (ONE packed CanvasSource!)
    buildProceduralComicAtlas(this.registry);

    // 2. Construct sub-renderers
    this.capeRenderer = new CapeRibbonRenderer(this.registry);
    this.telegraphRenderer = new TelegraphRenderer();
    this.particleLayer = new ParticleLayer(this.registry);
    this.hudRenderer = new DiegeticHudRenderer();
    this.postController = new ComicPostController();
    this.postController.resize(initWidth, initHeight);

    // 3. Dedicated Hero & Boss sprites
    this.heroShadowSprite = new Sprite(this.registry.getTexture('fx_shadow'));
    this.heroShadowSprite.anchor.set(0.5, 0.5);
    this.heroSprite = new Sprite(this.registry.getTexture('hero_vanguard'));
    this.heroSprite.anchor.set(0.5, 0.5);
    this.weaponSocketSprite = new Sprite(this.registry.getTexture('gear_arc_cleaver'));
    this.weaponSocketSprite.anchor.set(0.25, 0.5);
    this.offhandSocketSprite = new Sprite(this.registry.getTexture('gear_aegis_grimoire'));
    this.offhandSocketSprite.anchor.set(0.5, 0.5);

    this.bossShadowSprite = new Sprite(this.registry.getTexture('fx_shadow'));
    this.bossShadowSprite.anchor.set(0.5, 0.5);
    this.bossShadowSprite.visible = false;
    this.bossSprite = new Sprite(this.registry.getTexture('boss_bailiff'));
    this.bossSprite.anchor.set(0.5, 0.5);
    this.bossSprite.visible = false;

    // 4. Assemble Strict 7-Layer Horde Readability Z-Stack inside worldContainer
    // Layer 1: Sculpted Arena + Fading Ground Scorch/Skid Decals
    this.worldContainer.addChild(this.arenaLayer);
    this.worldContainer.addChild(this.particleLayer.groundDecalContainer);

    // Layer 2: Ground Telegraphs, Alpha-Capped Friendly Hazards, Extraction Pad, Risk Shrine, Boss Ring
    this.worldContainer.addChild(this.telegraphRenderer.groundLayer);

    // Layer 3: XP Gems & Extraction Loot (strictly BELOW enemies and bullets)
    this.worldContainer.addChild(this.lootBeamLayer);
    this.worldContainer.addChild(this.xpPool.container);
    this.worldContainer.addChild(this.lootPool.container);

    // Layer 4: Ground Shadows + Fodder Horde (single packed atlas -> 1-2 batched draw calls!)
    this.worldContainer.addChild(this.shadowPool.container);
    this.worldContainer.addChild(this.fodderPool.container);

    // Layer 5: Interactables/Decoys + Elites + Boss + Diegetic Foot-Ring + Dash Ghosts + Mount + Cape + Hero + Gear + Shielder Arcs
    this.worldContainer.addChild(this.interactablePool.container);
    this.worldContainer.addChild(this.eliteFxLayer);
    this.worldContainer.addChild(this.elitePool.container);
    this.worldContainer.addChild(this.bossShadowSprite);
    this.worldContainer.addChild(this.bossSprite);
    this.worldContainer.addChild(this.hudRenderer.footRingLayer);
    this.worldContainer.addChild(this.capeRenderer.ghostContainer);
    this.worldContainer.addChild(this.heroShadowSprite);
    this.worldContainer.addChild(this.capeRenderer.underHeroContainer);
    this.worldContainer.addChild(this.heroSprite);
    this.worldContainer.addChild(this.weaponSocketSprite);
    this.worldContainer.addChild(this.offhandSocketSprite);
    this.worldContainer.addChild(this.telegraphRenderer.entityOverlayLayer);

    // Layer 6: Alpha-Capped Player VFX (Friendly Projectiles, Lightning Beams, Ben-Day Smear Arcs, Batched Sparks)
    this.worldContainer.addChild(this.friendlyProjPool.container);
    this.worldContainer.addChild(this.beamVfxLayer);
    this.worldContainer.addChild(this.particleLayer.vfxContainer);

    // Layer 7: Enemy Projectiles & Lethal Boss Rings/Cross-Beams (ALWAYS TOP!) + Pooled Damage Numbers & Callouts
    this.worldContainer.addChild(this.telegraphRenderer.lethalTopLayer);
    this.worldContainer.addChild(this.enemyProjPool.container);
    this.worldContainer.addChild(this.hudRenderer.worldOverlayContainer);

    // Screen-Space Overlays (above worldContainer)
    this.screenOverlayContainer.addChild(this.postController.getVignetteOverlay());
    this.screenOverlayContainer.addChild(this.hudRenderer.screenCompassContainer);

    app.stage.addChild(this.worldContainer);
    app.stage.addChild(this.screenOverlayContainer);
  }

  private installGlDrawCallCounter(app: Application): void {
    const gl = (app.renderer as unknown as { gl?: WebGL2RenderingContext }).gl;
    if (!gl) return;

    const origDrawElements = gl.drawElements.bind(gl);
    const origDrawArrays = gl.drawArrays.bind(gl);
    const origDrawElementsInstanced = gl.drawElementsInstanced
      ? gl.drawElementsInstanced.bind(gl)
      : null;
    const origDrawArraysInstanced = gl.drawArraysInstanced
      ? gl.drawArraysInstanced.bind(gl)
      : null;

    gl.drawElements = (...args: Parameters<WebGL2RenderingContext['drawElements']>) => {
      this.frameDrawCalls++;
      return origDrawElements(...args);
    };
    gl.drawArrays = (...args: Parameters<WebGL2RenderingContext['drawArrays']>) => {
      this.frameDrawCalls++;
      return origDrawArrays(...args);
    };
    if (origDrawElementsInstanced) {
      gl.drawElementsInstanced = (
        ...args: Parameters<WebGL2RenderingContext['drawElementsInstanced']>
      ) => {
        this.frameDrawCalls++;
        return origDrawElementsInstanced(...args);
      };
    }
    if (origDrawArraysInstanced) {
      gl.drawArraysInstanced = (
        ...args: Parameters<WebGL2RenderingContext['drawArraysInstanced']>
      ) => {
        this.frameDrawCalls++;
        return origDrawArraysInstanced(...args);
      };
    }

    this.restoreGlHooks = () => {
      gl.drawElements = origDrawElements;
      gl.drawArrays = origDrawArrays;
      if (origDrawElementsInstanced) gl.drawElementsInstanced = origDrawElementsInstanced;
      if (origDrawArraysInstanced) gl.drawArraysInstanced = origDrawArraysInstanced;
    };
  }

  /**
   * Builds the sculpted 2.5D graphic-novel Level 1 district geometry (plazas, extruded curbs,
   * hatched abyss void, cover pillars with hard comic shadows, and dashed vaultable ledges).
   */
  setMap(map: LevelMapDef): void {
    this.currentMapId = map.id;
    const g = this.arenaLayer;
    g.clear();

    const W = map.width;
    const H = map.height;
    const inset = map.perimeterInset;
    const voidPad = 900;

    // 1. Deep Void Abyss Backdrop (#0B0A14) + angled graphic-novel comic hatch lines
    g.rect(-voidPad, -voidPad, W + voidPad * 2, H + voidPad * 2).fill({
      color: COMIC_PALETTE.inkNum,
    });

    const hatchStep = 44;
    for (let x = -voidPad; x < W + H + voidPad * 2; x += hatchStep) {
      g.moveTo(x, -voidPad)
        .lineTo(x - (H + voidPad * 2), H + voidPad)
        .stroke({ width: 2, color: hexToNumber(COMIC_PALETTE.voidHatch, 0x18162b), alpha: 0.72 });
    }

    // 2. Extruded 22px Front Architectural Cliff / Curb Drop-Edge (#121120)
    const playX = inset;
    const playY = inset;
    const playW = W - inset * 2;
    const playH = H - inset * 2;
    const curbDepth = 26;

    g.roundRect(playX, playY + curbDepth, playW, playH, 24)
      .fill({ color: hexToNumber(COMIC_PALETTE.curbFace, 0x121120) })
      .stroke({ width: 5, color: COMIC_PALETTE.inkNum });

    // 3. Walkable Main Architectural Slab (#1B1A2E — strictly low-contrast Value 12-20%)
    g.roundRect(playX, playY, playW, playH, 24)
      .fill({ color: hexToNumber(COMIC_PALETTE.plazaBase, 0x1b1a2e) })
      .stroke({ width: 4.5, color: COMIC_PALETTE.inkNum });

    // Subtle low-contrast architectural tile pavers (#24233D, Δ luminance < 8% so panning never strobes)
    const gridSize = 160;
    const trimCol = hexToNumber(COMIC_PALETTE.plazaTrim, 0x24233d);
    for (let x = playX + gridSize; x < playX + playW; x += gridSize) {
      g.moveTo(x, playY + 12)
        .lineTo(x, playY + playH - 12)
        .stroke({ width: 1.5, color: trimCol, alpha: 0.65 });
    }
    for (let y = playY + gridSize; y < playY + playH; y += gridSize) {
      g.moveTo(playX + 12, y)
        .lineTo(playX + playW - 12, y)
        .stroke({ width: 1.5, color: trimCol, alpha: 0.65 });
    }

    // 4. Sculpted Named District Plazas (subtle zone variation + comic street trim)
    const markCol = hexToNumber(COMIC_PALETTE.streetMark, 0x3b3a5c);
    for (let i = 0; i < map.zones.length; i++) {
      const z = map.zones[i]!;
      const tint = z.floorTint ? hexToNumber(z.floorTint, 0x22213a) : 0x22213a;
      const stripe = z.accentStripeColor ? hexToNumber(z.accentStripeColor, markCol) : markCol;

      g.roundRect(z.x, z.y, z.width, z.height, 14)
        .fill({ color: tint, alpha: 0.36 })
        .stroke({ width: 2.5, color: trimCol, alpha: 0.8 });

      // Corner comic L-brackets for crisp district readability
      const bLen = 28;
      g.moveTo(z.x + 10, z.y + 10 + bLen)
        .lineTo(z.x + 10, z.y + 10)
        .lineTo(z.x + 10 + bLen, z.y + 10)
        .stroke({ width: 2.5, color: stripe, alpha: 0.45 });
      g.moveTo(z.x + z.width - 10 - bLen, z.y + z.height - 10)
        .lineTo(z.x + z.width - 10, z.y + z.height - 10)
        .lineTo(z.x + z.width - 10, z.y + z.height - 10 - bLen)
        .stroke({ width: 2.5, color: stripe, alpha: 0.45 });
    }

    // 5. Central Shattered Clocktower Medallion Motif (anchors Level 1's iconic silhouette)
    const cx = map.playerSpawn.x;
    const cy = map.playerSpawn.y;
    g.circle(cx, cy, 220)
      .fill({ color: trimCol, alpha: 0.25 })
      .stroke({ width: 3, color: markCol, alpha: 0.55 });
    g.circle(cx, cy, 150).stroke({ width: 2, color: markCol, alpha: 0.4 });
    for (let h = 0; h < 12; h++) {
      const a = (h * Math.PI) / 6;
      const inner = h % 3 === 0 ? 156 : 190;
      g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner)
        .lineTo(cx + Math.cos(a) * 218, cy + Math.sin(a) * 218)
        .stroke({ width: h % 3 === 0 ? 3.5 : 2, color: markCol, alpha: 0.55 });
    }

    // Inner perimeter hazard curb trim
    g.roundRect(playX + 6, playY + 6, playW - 12, playH - 12, 20).stroke({
      width: 2.2,
      color: markCol,
      alpha: 0.55,
    });

    // 6. Sculpted Cover Pillars (SOLID_WALL) & Dash-Vaultable Shortcuts (LOW_BARRIER)
    for (let i = 0; i < map.obstacles.length; i++) {
      this.drawObstacle(g, map.obstacles[i]!);
    }
  }

  private drawObstacle(g: Graphics, obs: MapObstacle): void {
    const isSolid = obs.kind === 'SOLID_WALL';

    if (obs.shape === 'circle') {
      const r = obs.radius ?? 40;
      const extrude = isSolid ? 18 : 8;

      // Hard-edged offset comic shadow
      g.circle(obs.x + 8, obs.y + 12, r + 2).fill({
        color: COMIC_PALETTE.shadowNum,
        alpha: 0.54,
      });

      // Extruded base wall cylinder
      g.circle(obs.x, obs.y + extrude * 0.45, r)
        .fill({ color: hexToNumber(COMIC_PALETTE.curbFace, 0x121120) })
        .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });

      // Elevated top face
      g.circle(obs.x, obs.y - extrude * 0.25, r)
        .fill({ color: isSolid ? 0x2b2a47 : 0x1e2c48 })
        .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });

      // Cel top highlight crescent
      g.circle(obs.x, obs.y - extrude * 0.25, r * 0.72).stroke({
        width: 2.2,
        color: isSolid ? hexToNumber(COMIC_PALETTE.streetMark, 0x3b3a5c) : COMIC_PALETTE.cyanNum,
        alpha: isSolid ? 0.85 : 0.65,
      });
      return;
    }

    const w = obs.width ?? 100;
    const h = obs.height ?? 60;
    const rx = obs.x - w * 0.5;
    const ry = obs.y - h * 0.5;
    const cr = obs.cornerRadius ?? 8;

    if (isSolid) {
      const extrude = 16;
      // Hard directional comic cast shadow (+10, +13)
      g.roundRect(rx + 10, ry + 13, w, h, cr).fill({
        color: COMIC_PALETTE.shadowNum,
        alpha: 0.54,
      });
      // Front vertical wall extrusion
      g.roundRect(rx, ry + 6, w, h, cr)
        .fill({ color: hexToNumber(COMIC_PALETTE.curbFace, 0x121120) })
        .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });
      // Elevated architectural roof slab
      g.roundRect(rx, ry - extrude * 0.5, w, h, cr)
        .fill({ color: 0x2b2a47 })
        .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });
      // Crisp cel specular top-left rim
      g.roundRect(rx + 6, ry - extrude * 0.5 + 5, w - 12, Math.max(8, h - 14), Math.max(2, cr - 3))
        .stroke({ width: 2, color: 0x4b4a75, alpha: 0.75 });
    } else {
      // LOW_BARRIER: Vaultable ledge with crisp dashed cyan (#00F0FF) vault markings!
      g.roundRect(rx + 5, ry + 7, w, h, cr).fill({
        color: COMIC_PALETTE.shadowNum,
        alpha: 0.45,
      });
      g.roundRect(rx, ry, w, h, cr)
        .fill({ color: 0x1b2b44 })
        .stroke({ width: 3, color: COMIC_PALETTE.inkNum });

      // Dashed cyan vault edge indicator along longer axis
      const horizontal = w >= h;
      const dashCount = Math.max(3, Math.floor((horizontal ? w : h) / 28));
      for (let d = 0; d < dashCount; d++) {
        const t0 = (d + 0.15) / dashCount;
        const t1 = (d + 0.72) / dashCount;
        if (horizontal) {
          g.moveTo(rx + w * t0, obs.y)
            .lineTo(rx + w * t1, obs.y)
            .stroke({ width: 3, color: COMIC_PALETTE.cyanNum, alpha: 0.85, cap: 'round' });
        } else {
          g.moveTo(obs.x, ry + h * t0)
            .lineTo(obs.x, ry + h * t1)
            .stroke({ width: 3, color: COMIC_PALETTE.cyanNum, alpha: 0.85, cap: 'round' });
        }
      }
    }
  }

  handleEvents(events: readonly SimEvent[], settings: VisualSettings): void {
    this.currentSettings = settings;
    const particles = this.particleLayer;
    const hud = this.hudRenderer;
    const post = this.postController;
    const cape = this.capeRenderer;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i]!;
      switch (ev.type) {
        case 'hit': {
          particles?.spawnHitSparks(ev.x, ev.y, ev.knockbackAngle ?? 0, ev.isCrit);
          hud?.recordDamage(
            ev.enemyId,
            ev.x,
            ev.y,
            ev.damage,
            ev.isCrit,
            Boolean(ev.isArmorReduced),
            settings,
          );
          break;
        }
        case 'crit': {
          particles?.spawnStarburst(ev.x, ev.y, 1.15, COMIC_PALETTE.goldNum);
          hud?.spawnCallout(ev.x, ev.y, 'CRIT!', COMIC_PALETTE.gold, 0.92, false);
          post?.triggerBurst(2.4, 0.065, settings);
          break;
        }
        case 'kill': {
          particles?.spawnKillBurst(ev.x, ev.y, ev.isElite, ev.isBoss);
          if (ev.isElite) {
            this.addCameraKick(0, -1, 7, settings);
            post?.triggerBurst(3.5, 0.085, settings);
            hud?.spawnCallout(ev.x, ev.y, 'ELITE DOWN!', COMIC_PALETTE.gold, 1.05, true);
          }
          break;
        }
        case 'dash': {
          const angle = Math.atan2(ev.dirY, ev.dirX);
          cape?.spawnDashGhost(
            ev.fromX,
            ev.fromY,
            ev.dirX,
            ev.dirY,
            this.lastClassId,
            settings.reducedFlash,
          );
          particles?.spawnSkidDecal(ev.fromX, ev.fromY, angle, 1.15);
          particles?.spawnRingWave(ev.fromX, ev.fromY, 34, COMIC_PALETTE.cyanNum, 0.16);
          this.addCameraKick(ev.dirX, ev.dirY, 5.5, settings);
          post?.triggerBurst(3.8, 0.085, settings);
          break;
        }
        case 'graze': {
          particles?.spawnRingWave(ev.x, ev.y, 46, COMIC_PALETTE.cyanNum, 0.18);
          particles?.spawnHitSparks(ev.x, ev.y, Math.random() * Math.PI * 2, true);
          hud?.spawnCallout(ev.x, ev.y, 'GRAZE!', COMIC_PALETTE.cyan, 1.0, false);
          break;
        }
        case 'weapon_fire': {
          if (ev.weaponId === 'arc_cleaver') {
            this.cleaveFlip = !this.cleaveFlip;
            particles?.spawnSmearArc(
              ev.x,
              ev.y,
              ev.angle,
              ev.evolved ? 132 : 98,
              ev.evolved ? COMIC_PALETTE.gold : COMIC_PALETTE.cyan,
              this.cleaveFlip,
            );
          }
          break;
        }
        case 'spell_cast': {
          const angle = Math.atan2(ev.dirY, ev.dirX);
          if (ev.spellId === 'cleave_wave' || ev.slot === 'weapon') {
            this.cleaveFlip = !this.cleaveFlip;
            particles?.spawnSmearArc(
              ev.x,
              ev.y,
              angle,
              ev.radius ?? 140,
              COMIC_PALETTE.gold,
              this.cleaveFlip,
            );
            this.addCameraKick(ev.dirX, ev.dirY, 5, settings);
          } else if (ev.slot === 'offhand') {
            particles?.spawnRingWave(
              ev.x,
              ev.y,
              ev.radius ?? 180,
              ev.spellId === 'gravity_well' ? COMIC_PALETTE.violetNum : COMIC_PALETTE.cyanNum,
              0.28,
            );
            this.addCameraKick(0, -1, 5, settings);
          } else if (ev.slot === 'mount') {
            particles?.spawnRingWave(ev.x, ev.y, 95, COMIC_PALETTE.emeraldNum, 0.25);
            particles?.spawnSkidDecal(ev.x, ev.y, angle, 1.5);
            post?.triggerBurst(4.0, 0.09, settings);
            this.addCameraKick(ev.dirX, ev.dirY, 7, settings);
          }
          break;
        }
        case 'xp_pickup': {
          particles?.spawnXpStreak(ev.x, ev.y, this.lastHeroX, this.lastHeroY, ev.tier);
          break;
        }
        case 'level_up': {
          particles?.spawnRingWave(ev.x, ev.y, 130, COMIC_PALETTE.goldNum, 0.34);
          hud?.spawnCallout(ev.x, ev.y, `LEVEL ${ev.level}!`, COMIC_PALETTE.gold, 1.15, true);
          break;
        }
        case 'evolution': {
          particles?.spawnStarburst(ev.x, ev.y, 2.2, COMIC_PALETTE.goldNum);
          particles?.spawnRingWave(ev.x, ev.y, 190, COMIC_PALETTE.cyanNum, 0.38);
          post?.triggerBurst(5.2, 0.11, settings);
          this.addCameraKick(0, -1, 9, settings);
          hud?.spawnCallout(ev.x, ev.y, 'EVOLUTION!', COMIC_PALETTE.gold, 1.3, true);
          break;
        }
        case 'barrel_explode': {
          particles?.spawnStarburst(ev.x, ev.y, 2.5, COMIC_PALETTE.chargerAmberNum);
          particles?.spawnRingWave(ev.x, ev.y, ev.radius, COMIC_PALETTE.goldNum, 0.3);
          particles?.spawnScorchDecal(ev.x, ev.y, 2.2, 6.5);
          this.addCameraKick(ev.x - this.lastHeroX, ev.y - this.lastHeroY, 11, settings);
          post?.triggerBurst(4.8, 0.1, settings);
          break;
        }
        case 'boss_spawn': {
          particles?.spawnRingWave(ev.x, ev.y, 260, COMIC_PALETTE.dangerNum, 0.45);
          this.addCameraKick(0, 1, 13, settings);
          post?.triggerBurst(6.0, 0.12, settings);
          hud?.spawnCallout(ev.x, ev.y, 'THE BAILIFF!', COMIC_PALETTE.danger, 1.35, true);
          break;
        }
        case 'boss_phase': {
          particles?.spawnStarburst(ev.x, ev.y, 2.8, COMIC_PALETTE.dangerNum);
          particles?.spawnRingWave(ev.x, ev.y, 320, COMIC_PALETTE.dangerNum, 0.45);
          this.addCameraKick(0, -1, 14, settings);
          post?.triggerBurst(6.5, 0.12, settings);
          hud?.spawnCallout(ev.x, ev.y, `PHASE ${ev.phase}!`, COMIC_PALETTE.danger, 1.35, true);
          break;
        }
        case 'boss_defeated': {
          particles?.spawnKillBurst(ev.x, ev.y, true, true);
          particles?.spawnRingWave(ev.x, ev.y, 360, COMIC_PALETTE.goldNum, 0.5);
          this.addCameraKick(0, -1, 15, settings);
          post?.triggerBurst(6.5, 0.12, settings);
          hud?.spawnCallout(ev.x, ev.y, 'BOSS DOWN!', COMIC_PALETTE.gold, 1.4, true);
          break;
        }
        case 'portal_open': {
          particles?.spawnRingWave(ev.x, ev.y, 170, COMIC_PALETTE.emeraldNum, 0.42);
          hud?.spawnCallout(ev.x, ev.y, 'RIFT OPEN!', COMIC_PALETTE.emerald, 1.25, true);
          break;
        }
        case 'player_hurt': {
          particles?.spawnStarburst(
            ev.x,
            ev.y,
            1.4,
            ev.shieldAbsorbed ? COMIC_PALETTE.cyanNum : COMIC_PALETTE.dangerNum,
          );
          this.addCameraKick(Math.random() - 0.5, Math.random() - 0.5, ev.shieldAbsorbed ? 6 : 11, settings);
          post?.triggerBurst(ev.shieldAbsorbed ? 3.2 : 5.5, 0.1, settings);
          break;
        }
        case 'projectile_erased': {
          particles?.spawnStarburst(ev.x, ev.y, 1.1, COMIC_PALETTE.cyanNum);
          if (ev.count >= 3) {
            hud?.spawnCallout(ev.x, ev.y, `ERASED ×${ev.count}!`, COMIC_PALETTE.cyan, 1.0, false);
          }
          break;
        }
        case 'callout': {
          hud?.spawnCallout(ev.x, ev.y, ev.text, ev.color, ev.scale ?? 1.0, false);
          break;
        }
      }
    }
  }

  private addCameraKick(dx: number, dy: number, impulse: number, settings: VisualSettings): void {
    if (!settings.screenShake) return;
    const len = Math.hypot(dx, dy) || 1;
    this.kickVx += (dx / len) * impulse * 18;
    this.kickVy += (dy / len) * impulse * 18;
  }

  /**
   * Clears transient combat visuals (particles, decals, damage numbers, callouts, dash ghosts,
   * cape physics trail, camera kick, and active chromatic bursts) and snaps the camera to spawn.
   * Called on deploy_run, redeploy, return_hub, and map swaps so nothing leaks across runs.
   */
  resetRunVisuals(spawnX: number, spawnY: number): void {
    this.particleLayer?.clear();
    this.hudRenderer?.clear();
    this.beamVfxLayer.clear();
    this.lootBeamLayer.clear();
    this.eliteFxLayer.clear();
    this.capeRenderer?.reset(spawnX, spawnY);
    this.postController?.reset(this.worldContainer);
    this.kickX = 0;
    this.kickY = 0;
    this.kickVx = 0;
    this.kickVy = 0;
    this.camX = spawnX;
    this.camY = spawnY;
    this.camInitialized = false;
    this.lastHeroX = spawnX;
    this.lastHeroY = spawnY;
    this.mountSkidAccum = 0;
  }

  render(
    world: ISimWorld,
    alpha: number,
    dt: number,
    touchAimPreview?: Readonly<TouchAimPreview>,
  ): void {
    const app = this.app;
    if (!app) return;

    const renderStartMs = typeof performance !== 'undefined' ? performance.now() : 0;
    const safeDt = Math.min(0.05, Math.max(0, dt));
    const clampedAlpha = Math.max(0, Math.min(1, alpha));
    this.currentSettings = world.save.settings;
    this.animClock += safeDt;

    // Ensure current map geometry is built
    if (this.currentMapId !== world.map.id) {
      this.setMap(world.map);
      this.resetRunVisuals(world.player.x, world.player.y);
    }

    // Smooth 60 FPS interpolated hero world position
    const player = world.player;
    const heroX = player.prevX + (player.x - player.prevX) * clampedAlpha;
    const heroY = player.prevY + (player.y - player.prevY) * clampedAlpha;
    this.lastHeroX = heroX;
    this.lastHeroY = heroY;
    this.lastClassId = player.classId;

    // Periodic ground skid marks during active Mount Surge
    if (player.mountActiveTimer > 0 && world.phase === 'running') {
      this.mountSkidAccum += safeDt;
      if (this.mountSkidAccum >= 0.085) {
        this.mountSkidAccum = 0;
        const angle =
          Math.hypot(player.vx, player.vy) > 15
            ? Math.atan2(player.vy, player.vx)
            : player.facingAngle;
        this.particleLayer?.spawnSkidDecal(heroX, heroY + 12, angle, 1.05);
      }
    } else {
      this.mountSkidAccum = 0.085;
    }

    // 1. Update smooth 60 FPS camera + spring-damped directional kick
    this.updateCamera(world, heroX, heroY, safeDt);

    // 2. Render Ground Telegraphs, Hazards, Boss Ring, Extraction Pad, Shielder Arcs & Touch Aim Preview
    this.telegraphRenderer?.render(
      world,
      safeDt,
      this.currentSettings,
      heroX,
      heroY,
      touchAimPreview,
    );

    // 3. Render XP Gems & Extraction Loot (Layer 3 — below enemies & bullets)
    this.renderXpAndLoot(world, clampedAlpha);

    // 4. Render Fodder, Elites, Boss, Decoys, Pylons (Layers 4 & 5)
    this.renderEntities(world, clampedAlpha);

    // 5. Render Hero, Verlet Cape Ribbon, Mount Silhouette, Chromatic Dash Ghosts & Gear Sockets
    this.renderHero(world, heroX, heroY, safeDt);

    // 6. Render Alpha-Capped Player Projectiles & Top-Layer Enemy Projectiles (Layers 6 & 7)
    this.renderProjectiles(world, clampedAlpha);

    // 7. Update Batched Particles, Smear Arcs, Diegetic Foot-Ring, Damage Numbers, Compass & Conditional Post-FX
    this.particleLayer?.update(safeDt, this.currentSettings);
    this.hudRenderer?.update(
      world,
      heroX,
      heroY,
      this.camX,
      this.camY,
      this.viewWidth,
      this.viewHeight,
      safeDt,
      this.worldZoom,
    );
    this.postController?.update(safeDt, this.worldContainer, this.currentSettings);

    // 8. Execute WebGL2 render & snapshot genuine draw-call count
    this.frameDrawCalls = 0;
    app.render();
    this.lastDrawCalls = this.frameDrawCalls;

    // 9. Adaptive thermal DPR step-down on sustained frame pressure (never oscillates)
    if (world.phase === 'running' && safeDt > 0) {
      const renderWorkMs =
        typeof performance !== 'undefined' ? performance.now() - renderStartMs : 0;
      this.updateAdaptiveThermalDpr(safeDt, dt * 1000, renderWorkMs);
    }
  }

  private detectCoarsePointer(): boolean {
    if (typeof window === 'undefined') return false;
    const coarseMedia =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const touchPoints = typeof navigator !== 'undefined' ? (navigator.maxTouchPoints ?? 0) : 0;
    return coarseMedia || touchPoints > 0;
  }

  /**
   * Computes crisp responsive camera zoom:
   * - Desktop / Steam Deck (>= 1000x600): exact 1.0x reference framing.
   * - Mobile landscape (e.g. 844x390, 667x375): frames ~900-1040u width / ~480-520u height
   *   so heroes, enemies, and hazards stay big, punchy, and thumb-readable.
   * - Clamped cleanly to [0.72, 1.35] so portrait fallback also remains playable.
   */
  private computeWorldZoom(w: number, h: number): number {
    if (h >= 600 && w >= 1000) {
      return 1.0;
    }
    const isLandscape = w >= h;
    const rawZoom = isLandscape
      ? Math.min(w / 920, h / 480)
      : Math.min(w / 520, h / 880);
    const maxZoom = isLandscape ? 1.0 : 1.35;
    return Math.max(0.72, Math.min(maxZoom, rawZoom));
  }

  private updateAdaptiveThermalDpr(
    safeDt: number,
    rawFrameDtMs: number,
    renderWorkMs: number,
  ): void {
    if (this.thermalCooldownSec > 0) {
      this.thermalCooldownSec = Math.max(0, this.thermalCooldownSec - safeDt);
    }
    if (this.activeDpr <= 1.15) return;

    const clampedFrameMs = Math.min(60, Math.max(0, rawFrameDtMs));
    this.emaFrameDtMs = this.emaFrameDtMs * 0.92 + clampedFrameMs * 0.08;
    this.emaRenderMs = this.emaRenderMs * 0.92 + renderWorkMs * 0.08;

    // Trigger only on genuine sustained frame drop (>18.5ms = <54 FPS) OR heavy main-thread render saturation (>15.5ms)
    const underPressure = this.emaFrameDtMs > 18.5 || this.emaRenderMs > 15.5;
    if (underPressure) {
      this.slowDurationSec += safeDt;
      if (this.slowDurationSec >= 2.0 && this.thermalCooldownSec <= 0 && this.app) {
        const nextDpr = this.activeDpr > 1.45 ? 1.35 : 1.0;
        const deviceDpr = window.devicePixelRatio || 1;
        this.activeDpr = Math.min(deviceDpr, nextDpr);
        this.app.renderer.resize(this.viewWidth, this.viewHeight, this.activeDpr);
        this.postController?.resize(this.viewWidth, this.viewHeight);
        this.slowDurationSec = 0;
        this.thermalCooldownSec = 6.0;
      }
    } else {
      this.slowDurationSec = Math.max(0, this.slowDurationSec - safeDt * 1.5);
    }
  }

  private updateCamera(world: ISimWorld, heroX: number, heroY: number, dt: number): void {
    const lookX = Math.cos(world.player.aimAngle) * 26;
    const lookY = Math.sin(world.player.aimAngle) * 18;
    const targetX = heroX + lookX;
    const targetY = heroY + lookY;

    if (!this.camInitialized) {
      this.camX = targetX;
      this.camY = targetY;
      this.camInitialized = true;
    } else {
      const follow = 1 - Math.exp(-11 * dt);
      this.camX += (targetX - this.camX) * follow;
      this.camY += (targetY - this.camY) * follow;
    }

    // Clamp camera softly within sculpted arena + modest void frame (zoom-aware)
    const zoom = this.worldZoom || 1;
    const visW = this.viewWidth / zoom;
    const visH = this.viewHeight / zoom;
    const padX = Math.max(0, world.map.width * 0.5 - visW * 0.44);
    const padY = Math.max(0, world.map.height * 0.5 - visH * 0.44);
    const midX = world.map.width * 0.5;
    const midY = world.map.height * 0.5;
    this.camX = Math.max(midX - padX - 110, Math.min(midX + padX + 110, this.camX));
    this.camY = Math.max(midY - padY - 90, Math.min(midY + padY + 90, this.camY));

    // Damped spring camera kick
    const springK = 220;
    const damping = 18;
    const ax = -springK * this.kickX - damping * this.kickVx;
    const ay = -springK * this.kickY - damping * this.kickVy;
    this.kickVx += ax * dt;
    this.kickVy += ay * dt;
    this.kickX += this.kickVx * dt;
    this.kickY += this.kickVy * dt;
    if (Math.abs(this.kickX) < 0.05 && Math.abs(this.kickVx) < 0.1) {
      this.kickX = 0;
      this.kickVx = 0;
    }
    if (Math.abs(this.kickY) < 0.05 && Math.abs(this.kickVy) < 0.1) {
      this.kickY = 0;
      this.kickVy = 0;
    }

    const shakeX = this.currentSettings.screenShake ? this.kickX : 0;
    const shakeY = this.currentSettings.screenShake ? this.kickY : 0;
    this.worldContainer.scale.set(zoom, zoom);
    this.worldContainer.position.set(
      Math.round(this.viewWidth * 0.5 - (this.camX - shakeX) * zoom),
      Math.round(this.viewHeight * 0.5 - (this.camY - shakeY) * zoom),
    );
  }

  private renderXpAndLoot(world: ISimWorld, alpha: number): void {
    const gems = world.xpGems;
    const invZoom = 1 / (this.worldZoom || 1);
    const viewMinX = this.camX - this.viewWidth * 0.56 * invZoom;
    const viewMaxX = this.camX + this.viewWidth * 0.56 * invZoom;
    const viewMinY = this.camY - this.viewHeight * 0.56 * invZoom;
    const viewMaxY = this.camY + this.viewHeight * 0.56 * invZoom;

    const tex1 = this.registry.getTexture('xp_tier_1');
    const tex2 = this.registry.getTexture('xp_tier_2');
    const tex3 = this.registry.getTexture('xp_tier_3');
    // Gentle stepped 10 FPS glint (never erratic bounce that mimics bullets)
    const glint = 1 + (Math.floor(this.animClock * 10) % 2) * 0.07;

    for (let i = 0; i < gems.length; i++) {
      const gem = gems[i]!;
      if (!gem.active) continue;
      const gx = gem.prevX + (gem.x - gem.prevX) * alpha;
      const gy = gem.prevY + (gem.y - gem.prevY) * alpha;
      if (gx < viewMinX || gx > viewMaxX || gy < viewMinY || gy > viewMaxY) continue;

      const s = acquireSprite(this.xpPool);
      s.texture = gem.tier === 3 ? tex3 : gem.tier === 2 ? tex2 : tex1;
      s.position.set(gx, gy);
      s.rotation = 0;
      s.tint = 0xffffff;
      s.alpha = 0.95;
      const sc = gem.magnetized ? 1.16 : gem.tier === 3 ? glint : 1;
      s.scale.set(sc, sc);
    }
    finalizePool(this.xpPool);

    // Extraction Loot Drops + Rising Vertical Light Pillars for rare loot
    const beams = this.lootBeamLayer;
    beams.clear();
    const drops = world.lootDrops;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i]!;
      if (!d.active) continue;
      if (d.x < viewMinX || d.x > viewMaxX || d.y < viewMinY || d.y > viewMaxY) continue;

      const key: SpriteKey =
        d.kind === 'blueprint'
          ? 'loot_blueprint'
          : d.kind === 'boss_core'
            ? 'loot_boss_core'
            : d.kind === 'health_orb'
              ? 'loot_health'
              : d.kind === 'chest'
                ? 'loot_chest'
                : 'loot_shard';

      const bob = Math.sin(this.animClock * 5 + d.id) * 2.5;
      const s = acquireSprite(this.lootPool);
      s.texture = this.registry.getTexture(key);
      s.position.set(d.x, d.y + bob);
      s.rotation = 0;
      s.scale.set(1, 1);
      s.alpha = 1;

      // High-value extraction drops get tall graphic-novel beacon beams
      if (d.kind === 'blueprint' || d.kind === 'boss_core' || d.kind === 'chest') {
        const beamCol =
          d.kind === 'blueprint'
            ? COMIC_PALETTE.cyanNum
            : d.kind === 'boss_core'
              ? COMIC_PALETTE.violetNum
              : COMIC_PALETTE.goldNum;
        beams
          .moveTo(d.x, d.y)
          .lineTo(d.x, d.y - 96)
          .stroke({ width: 8, color: beamCol, alpha: 0.22 });
        beams
          .moveTo(d.x, d.y)
          .lineTo(d.x, d.y - 108)
          .stroke({ width: 2.5, color: COMIC_PALETTE.paperWhiteNum, alpha: 0.72 });
      }
    }
    finalizePool(this.lootPool);
  }

  private renderEntities(world: ISimWorld, alpha: number): void {
    const invZoom = 1 / (this.worldZoom || 1);
    const viewMinX = this.camX - this.viewWidth * 0.58 * invZoom;
    const viewMaxX = this.camX + this.viewWidth * 0.58 * invZoom;
    const viewMinY = this.camY - this.viewHeight * 0.58 * invZoom;
    const viewMaxY = this.camY + this.viewHeight * 0.58 * invZoom;

    const shadowTex = this.registry.getTexture('fx_shadow');
    const eliteFx = this.eliteFxLayer;
    eliteFx.clear();

    // Stepped 12 FPS comic stride clock ("On 5s") riding cleanly over smooth 60 FPS positions
    const comicStepFrame = Math.floor(this.animClock * 12);

    // 1. Enemies (Fodder -> Layer 4, Elites -> Layer 5)
    const enemies = world.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (!e.active || e.role === 'boss') continue;

      const ex = e.prevX + (e.x - e.prevX) * alpha;
      const ey = e.prevY + (e.y - e.prevY) * alpha;
      if (ex < viewMinX || ex > viewMaxX || ey < viewMinY || ey > viewMaxY) continue;

      // Grounded hard comic drop shadow
      const sh = acquireSprite(this.shadowPool);
      sh.texture = shadowTex;
      sh.position.set(ex + 3, ey + e.radius * 0.65);
      const shScale = Math.max(0.55, (e.radius * 1.9) / 44);
      sh.scale.set(shScale, shScale);
      sh.alpha = 0.72;

      const key = this.registry.getEnemyKey(e.role, e.defId);
      const isFlashing = e.hitFlashTimer > 0 && !this.currentSettings.reducedFlash;
      const tex = isFlashing ? this.registry.getFlashTexture(key) : this.registry.getTexture(key);

      const pool = e.isElite ? this.elitePool : this.fodderPool;
      const s = acquireSprite(pool);
      s.texture = tex;

      // Stepped 12 FPS cosmetic comic hop-squash (zero jitter on actual collision/movement!)
      const strideBeat = (comicStepFrame + (e.id & 7)) & 3;
      const hopY = strideBeat === 1 ? -3.5 : strideBeat === 3 ? -1.5 : 0;
      const wobbleSx = strideBeat === 1 ? 0.93 : strideBeat === 2 ? 1.07 : 1.0;
      const wobbleSy = strideBeat === 1 ? 1.09 : strideBeat === 2 ? 0.93 : 1.0;

      // Volatile Splitter swell right before detonation
      let fuseBoost = 1;
      if (e.state === 'fuse') {
        fuseBoost = 1.16 + ((comicStepFrame & 1) === 0 ? 0.14 : 0);
      }

      const baseTexW = Math.max(20, tex.width);
      const targetScale = ((e.radius * 2.15) / baseTexW) * fuseBoost;
      const dirFacing = e.role === 'charger' || e.role === 'shielder';

      s.position.set(ex, ey + hopY);
      if (dirFacing) {
        s.rotation = e.facingAngle;
        s.scale.set(targetScale * e.squashX * wobbleSx, targetScale * e.squashY * wobbleSy);
      } else {
        const flipX = Math.cos(e.facingAngle) < -0.15 ? -1 : 1;
        s.rotation = e.vx * 0.0007; // Subtle velocity lean
        s.scale.set(
          flipX * targetScale * e.squashX * wobbleSx,
          targetScale * e.squashY * wobbleSy,
        );
      }

      // Status feedback tinting (preserved cleanly when not hit-flashing)
      if (isFlashing) {
        s.tint = 0xffffff;
      } else if (e.state === 'fuse' && (comicStepFrame & 1) === 0) {
        s.tint = COMIC_PALETTE.dangerNum;
      } else if (e.markedTimer > 0) {
        s.tint = 0xffc6ff;
      } else if (e.slowTimer > 0) {
        s.tint = 0x9eeeff;
      } else {
        s.tint = 0xffffff;
      }
      s.alpha = 1;

      // Elite visual elevation: double-rim (#FFFFFF + #FF1E6E) aura + crisp overhead HP bar
      if (e.isElite) {
        this.drawEliteChrome(eliteFx, e, ex, ey);
      }
    }

    finalizePool(this.shadowPool);
    finalizePool(this.fodderPool);
    finalizePool(this.elitePool);

    // 2. Boss (*The Bailiff of Clocks*) — Layer 5
    const boss = world.boss;
    if (boss.active && this.bossSprite && this.bossShadowSprite) {
      const bx = boss.prevX + (boss.x - boss.prevX) * alpha;
      const by = boss.prevY + (boss.y - boss.prevY) * alpha;
      const bFlashing = boss.hitFlashTimer > 0 && !this.currentSettings.reducedFlash;
      const bTex = bFlashing
        ? this.registry.getFlashTexture('boss_bailiff')
        : this.registry.getTexture('boss_bailiff');

      this.bossShadowSprite.visible = true;
      this.bossShadowSprite.position.set(bx + 6, by + boss.radius * 0.72);
      const bShScale = (boss.radius * 2.2) / 44;
      this.bossShadowSprite.scale.set(bShScale, bShScale);

      this.bossSprite.visible = true;
      this.bossSprite.texture = bTex;
      const bBeat = comicStepFrame & 3;
      const stompY = boss.patternState === 'windup' ? -6 : bBeat === 1 ? -4 : 0;
      const baseScale = (boss.radius * 2.3) / Math.max(40, bTex.width);
      const scaleX = baseScale * (boss.patternState === 'staggered' ? 1.12 : 1);
      const scaleY = baseScale * (boss.patternState === 'staggered' ? 0.88 : 1);

      this.bossSprite.position.set(bx, by + stompY);
      this.bossSprite.rotation =
        boss.patternState === 'staggered' ? Math.sin(this.animClock * 24) * 0.14 : 0;
      this.bossSprite.scale.set(scaleX, scaleY);
      this.bossSprite.tint =
        !bFlashing && boss.phase === 2 && (comicStepFrame & 2) === 0 ? 0xffd1e3 : 0xffffff;

      // Boss ground power ring (Phase 1 Gold -> Phase 2 High-Voltage Magenta)
      const auraCol = boss.phase === 2 ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.goldNum;
      eliteFx
        .circle(bx, by + 6, boss.radius + 10)
        .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: 0.85 });
      eliteFx
        .circle(bx, by + 6, boss.radius + 10)
        .stroke({ width: 2.5, color: auraCol, alpha: 0.92 });
    } else if (this.bossSprite && this.bossShadowSprite) {
      this.bossSprite.visible = false;
      this.bossShadowSprite.visible = false;
    }

    // 3. Explosive Pylons & Cape Decoys (Layer 5)
    for (let i = 0; i < world.interactables.length; i++) {
      const item = world.interactables[i]!;
      if (item.kind !== 'EXPLOSIVE_PYLON' || !item.active) continue;
      if (item.x < viewMinX || item.x > viewMaxX || item.y < viewMinY || item.y > viewMaxY) continue;

      const s = acquireSprite(this.interactablePool);
      const isArmed = item.armedTimer > 0;
      s.texture = this.registry.getTexture(isArmed ? 'pylon_armed' : 'pylon_idle');
      s.position.set(item.x, item.y);
      const pulse = isArmed ? 1.08 + (comicStepFrame & 1) * 0.12 : 1;
      s.scale.set(pulse, pulse);
      s.rotation = 0;
      s.tint = 0xffffff;
      s.alpha = 1;
    }

    for (let i = 0; i < world.decoys.length; i++) {
      const dec = world.decoys[i]!;
      if (!dec.active) continue;
      const s = acquireSprite(this.interactablePool);
      s.texture = this.registry.getTexture('fx_decoy');
      s.position.set(dec.x, dec.y);
      const flicker = (comicStepFrame & 1) === 0 ? 0.92 : 0.68;
      s.scale.set(1.05, 1.05);
      s.rotation = 0;
      s.tint = 0xffffff;
      s.alpha = flicker;

      // Taunt radius indicator ring
      eliteFx
        .circle(dec.x, dec.y, dec.tauntRadius)
        .stroke({ width: 2, color: COMIC_PALETTE.cyanNum, alpha: 0.25 });
    }
    finalizePool(this.interactablePool);
  }

  private drawEliteChrome(g: Graphics, e: EnemyState, x: number, y: number): void {
    const r = e.radius + 7;
    g.circle(x, y + 4, r).stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: 0.85 });
    g.circle(x, y + 4, r).stroke({ width: 2.5, color: COMIC_PALETTE.dangerNum, alpha: 0.92 });
    g.circle(x, y + 4, r - 3).stroke({ width: 1.5, color: COMIC_PALETTE.paperWhiteNum, alpha: 0.85 });

    // Compact ink-bordered overhead HP bar
    const bw = Math.max(44, e.radius * 2.2);
    const bh = 6;
    const bx = x - bw * 0.5;
    const by = y - e.radius - 18;
    const ratio = e.maxHp > 0 ? Math.max(0, Math.min(1, e.hp / e.maxHp)) : 0;

    g.rect(bx - 1.5, by - 1.5, bw + 3, bh + 3).fill({ color: COMIC_PALETTE.inkNum });
    g.rect(bx, by, bw, bh).fill({ color: 0x26213b });
    g.rect(bx, by, bw * ratio, bh).fill({ color: COMIC_PALETTE.dangerNum });
  }

  private renderHero(world: ISimWorld, heroX: number, heroY: number, dt: number): void {
    const player = world.player;
    const hero = this.heroSprite;
    const shadow = this.heroShadowSprite;
    const weaponSp = this.weaponSocketSprite;
    const offhandSp = this.offhandSocketSprite;
    if (!hero || !shadow || !weaponSp || !offhandSp) return;

    // Update Verlet Cape, Mount Silhouette & Chromatic Dash Ghosts
    this.capeRenderer?.update(player, heroX, heroY, dt, this.currentSettings.reducedFlash);

    const mountLift = player.mountActiveTimer > 0 ? -8 : 0;
    const speed = Math.hypot(player.vx, player.vy);
    const stepBeat = Math.floor(this.animClock * 14) & 3;
    const runHop = speed > 25 && player.dashActiveTimer <= 0 && player.mountActiveTimer <= 0
      ? stepBeat === 1 || stepBeat === 3
        ? -2.8
        : 0
      : 0;

    // Hero shadow pinned cleanly at feet
    shadow.position.set(heroX + 3, heroY + 14);
    shadow.scale.set(player.mountActiveTimer > 0 ? 1.55 : 1.05, 1.05);

    const heroKey = this.registry.getHeroKey(player.classId);
    const flashing = player.hitFlashTimer > 0 && !this.currentSettings.reducedFlash;
    hero.texture = flashing
      ? this.registry.getFlashTexture(heroKey)
      : this.registry.getTexture(heroKey);

    const facingLeft = Math.cos(player.aimAngle) < -0.1;
    let sx = facingLeft ? -1 : 1;
    let sy = 1;

    // Snappy comic stretch along velocity during Dash
    if (player.dashActiveTimer > 0) {
      sx *= 1.32;
      sy *= 0.76;
    } else if (speed > 25 && stepBeat === 2) {
      sx *= 1.06;
      sy *= 0.94;
    }

    hero.position.set(heroX, heroY + mountLift + runHop);
    hero.scale.set(sx, sy);
    hero.rotation = player.dashActiveTimer > 0 ? 0 : player.vx * 0.00045;
    hero.alpha =
      player.invulnTimer > 0 && player.dashActiveTimer <= 0 && (stepBeat & 1) === 0 ? 0.55 : 1;

    // Visible Equipped Weapon & Offhand anchored on Hero L/R sockets
    const weaponKey = this.registry.getGearKey(player.equippedGear.weapon) ?? 'gear_arc_cleaver';
    if (weaponKey !== this.lastWeaponKey) {
      weaponSp.texture = this.registry.getTexture(weaponKey);
      this.lastWeaponKey = weaponKey;
    }
    const offhandKey = this.registry.getGearKey(player.equippedGear.offhand) ?? 'gear_aegis_grimoire';
    if (offhandKey !== this.lastOffhandKey) {
      offhandSp.texture = this.registry.getTexture(offhandKey);
      this.lastOffhandKey = offhandKey;
    }

    const aimCos = Math.cos(player.aimAngle);
    const aimSin = Math.sin(player.aimAngle);
    weaponSp.position.set(
      heroX + aimCos * 16,
      heroY + mountLift + runHop + aimSin * 14 + 2,
    );
    weaponSp.rotation = player.aimAngle;
    weaponSp.scale.set(1, facingLeft ? -1 : 1);

    // Floating Offhand book/lantern gently orbiting rear-left shoulder
    const orbitBob = Math.sin(this.animClock * 4.5) * 3.5;
    offhandSp.position.set(
      heroX - aimCos * 18 + (facingLeft ? 10 : -10),
      heroY + mountLift - 8 + orbitBob,
    );
    offhandSp.rotation = Math.sin(this.animClock * 3) * 0.14;
  }

  private renderProjectiles(world: ISimWorld, alpha: number): void {
    const projs = world.projectiles;
    const beams = this.beamVfxLayer;
    beams.clear();

    const invZoom = 1 / (this.worldZoom || 1);
    const viewMinX = this.camX - this.viewWidth * 0.6 * invZoom;
    const viewMaxX = this.camX + this.viewWidth * 0.6 * invZoom;
    const viewMinY = this.camY - this.viewHeight * 0.6 * invZoom;
    const viewMaxY = this.camY + this.viewHeight * 0.6 * invZoom;

    // Count friendly projectile density to enforce dynamic overlap opacity scaling (NO whiteout!)
    let activeFriendly = 0;
    for (let i = 0; i < projs.length; i++) {
      const p = projs[i]!;
      if (p.active && p.friendly) activeFriendly++;
    }
    const overlapFade =
      activeFriendly > 14 ? Math.max(0.22, Math.min(0.92, 0.92 / Math.sqrt(activeFriendly / 14))) : 0.95;
    const friendlyAlphaCap = overlapFade * this.currentSettings.playerVfxOpacity;

    const enemyOrbTex = this.registry.getTexture('proj_enemy_orb');

    for (let i = 0; i < projs.length; i++) {
      const p = projs[i]!;
      if (!p.active) continue;

      const px = p.prevX + (p.x - p.prevX) * alpha;
      const py = p.prevY + (p.y - p.prevY) * alpha;
      if (px < viewMinX || px > viewMaxX || py < viewMinY || py > viewMaxY) continue;

      if (!p.friendly) {
        // LAYER 7 (ALWAYS TOP!): Reserved white-core + #FF1E6E + #0B0A14 ink enemy projectiles!
        const s = acquireSprite(this.enemyProjPool);
        s.texture = enemyOrbTex;
        s.position.set(px, py);
        const sc = Math.max(0.75, (p.radius * 2.4) / 28);
        s.scale.set(sc, sc);
        s.rotation = p.angle;
        s.tint = 0xffffff;
        s.alpha = 1;
        continue;
      }

      // Friendly VFX (Layer 6 — alpha-capped!)
      if (p.kind === 'cleave_arc') {
        this.drawCleaveArc(beams, p, px, py, friendlyAlphaCap);
        continue;
      }

      if (p.kind === 'beam_spark') {
        // Jagged Spider-Verse comic chain lightning arc between prev -> current!
        const col = hexToNumber(p.color, COMIC_PALETTE.cyanNum);
        const mx = (p.prevX + p.x) * 0.5 + (Math.random() - 0.5) * 18;
        const my = (p.prevY + p.y) * 0.5 + (Math.random() - 0.5) * 18;
        beams
          .moveTo(p.prevX, p.prevY)
          .lineTo(mx, my)
          .lineTo(p.x, p.y)
          .stroke({ width: 6, color: COMIC_PALETTE.inkNum, alpha: friendlyAlphaCap * 0.75, cap: 'round' });
        beams
          .moveTo(p.prevX, p.prevY)
          .lineTo(mx, my)
          .lineTo(p.x, p.y)
          .stroke({ width: 3, color: col, alpha: friendlyAlphaCap, cap: 'round' });
        beams
          .moveTo(p.prevX, p.prevY)
          .lineTo(mx, my)
          .lineTo(p.x, p.y)
          .stroke({ width: 1.3, color: COMIC_PALETTE.paperWhiteNum, alpha: friendlyAlphaCap });
        continue;
      }

      const key: SpriteKey =
        p.kind === 'orbital'
          ? 'proj_orbital'
          : p.kind === 'boomerang'
            ? 'proj_boomerang'
            : p.kind === 'drone'
              ? 'proj_drone'
              : p.kind === 'wave_slash'
                ? 'proj_wave_slash'
                : 'proj_bolt';

      const s = acquireSprite(this.friendlyProjPool);
      const tex = this.registry.getTexture(key);
      s.texture = tex;
      s.position.set(px, py);
      s.rotation =
        p.kind === 'orbital' || p.kind === 'boomerang'
          ? this.animClock * 11 + p.id
          : p.angle;
      const sc =
        p.kind === 'wave_slash'
          ? Math.max(0.9, (p.radius * 2.1) / 56)
          : Math.max(0.75, (p.radius * 2.2) / Math.max(18, tex.height));
      s.scale.set(sc, sc);
      s.tint = p.isCrit ? COMIC_PALETTE.goldNum : hexToNumber(p.color, 0xffffff);
      s.alpha = friendlyAlphaCap;
    }

    finalizePool(this.friendlyProjPool);
    finalizePool(this.enemyProjPool);
  }

  private drawCleaveArc(
    g: Graphics,
    p: ProjectileState,
    px: number,
    py: number,
    alphaCap: number,
  ): void {
    const lifeRatio = p.maxLife > 0 ? Math.max(0, Math.min(1, p.life / p.maxLife)) : 1;
    const halfArc = (p.arcRadians ?? 1.8) * 0.5;
    const a0 = p.angle - halfArc;
    const a1 = p.angle + halfArc;
    const r = p.radius;
    const col = hexToNumber(p.color, COMIC_PALETTE.cyanNum);

    // Tapered hollow comic crescent smear (no opaque blob!)
    g.moveTo(px + Math.cos(a0) * r, py + Math.sin(a0) * r)
      .arc(px, py, r, a0, a1)
      .stroke({ width: 16 * lifeRatio + 4, color: COMIC_PALETTE.inkNum, alpha: alphaCap * 0.72, cap: 'round' });
    g.moveTo(px + Math.cos(a0) * r, py + Math.sin(a0) * r)
      .arc(px, py, r, a0, a1)
      .stroke({ width: 11 * lifeRatio + 2, color: col, alpha: alphaCap * 0.88, cap: 'round' });
    g.moveTo(px + Math.cos(a0) * (r + 2), py + Math.sin(a0) * (r + 2))
      .arc(px, py, r + 2, a0, a1)
      .stroke({
        width: 3.2 * lifeRatio + 1,
        color: COMIC_PALETTE.paperWhiteNum,
        alpha: alphaCap * 0.95,
        cap: 'round',
      });
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const app = this.app;
    if (!app) return { x: this.camX, y: this.camY };
    const rect = app.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const zoom = this.worldZoom || 1;
    return {
      x: (sx - this.worldContainer.position.x) / zoom,
      y: (sy - this.worldContainer.position.y) / zoom,
    };
  }

  resize(): void {
    const app = this.app;
    const host = this.hostEl;
    if (!app || !host) return;
    const w = Math.max(320, host.clientWidth || window.innerWidth || 1280);
    const h = Math.max(240, host.clientHeight || window.innerHeight || 720);
    const maxCap = this.isCoarsePointer ? 1.75 : 2.0;
    const dpr = Math.min(window.devicePixelRatio || 1, Math.min(maxCap, this.activeDpr));
    this.viewWidth = w;
    this.viewHeight = h;
    this.worldZoom = this.computeWorldZoom(w, h);
    this.worldContainer.scale.set(this.worldZoom, this.worldZoom);
    app.renderer.resize(w, h, dpr);
    this.postController?.resize(w, h);
  }

  getWorldZoom(): number {
    return this.worldZoom;
  }

  getActiveDpr(): number {
    return this.activeDpr;
  }

  getDrawCalls(): number {
    return this.lastDrawCalls;
  }

  destroy(): void {
    if (this.restoreGlHooks) {
      this.restoreGlHooks();
      this.restoreGlHooks = null;
    }
    this.capeRenderer?.destroy();
    this.telegraphRenderer?.destroy();
    this.particleLayer?.destroy();
    this.hudRenderer?.destroy();
    this.postController?.destroy();
    this.registry.destroy();

    if (this.app) {
      const canvas = this.app.canvas;
      this.app.destroy(true, { children: true, texture: false });
      if (canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
      this.app = null;
    }
    this.hostEl = null;
  }
}
