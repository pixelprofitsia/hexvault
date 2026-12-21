import type { LevelMapDef, MapObstacle } from '@data/schemas';
import type { SimEvent } from '@engine/EventBus';
import type { TouchAimPreview } from '@input/types';
import { createDefaultSettings, type VisualSettings } from '@sim/meta/SaveSchema';
import type { BossState, EnemyState, ISimWorld, ProjectileState } from '@sim/types';
import { Application, Assets, Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { ATLAS_URL, type MedievalSpriteKey } from './atlasFrames';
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

function createSpritePool(initialCapacity: number, targetParent?: Container): SpritePool {
  const container = targetParent ?? new Container();
  const sprites: Sprite[] = [];
  for (let i = 0; i < initialCapacity; i++) {
    const s = new Sprite();
    s.anchor.set(0.5, 0.5);
    s.visible = false;
    s.zIndex = -99999;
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

function hash2D(x: number, y: number): number {
  const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return h - Math.floor(h);
}

/**
 * Main Spider-Verse PixiJS v8 WebGL2 Renderer for HEXVAULT (`v0.3.0-medieval`).
 *
 * Renders the single packed 2x HiDPI Medieval Undead PNG atlas (`./assets/hexvault_atlas.png`)
 * over a moody Moonlit Medieval Meadow with 2.5D Y-sorted Castle/Cottages/Darkwood Trees,
 * White Plate Knight + 2-frame galloping Armored Warhorse, 6 Creepy Undead roles,
 * 4-state Big Frankenstein Titan Boss, and blazing Sheet-6 Spider-Verse Skill VFX —
 * all enforcing the strict 7-layer Horde Readability Z-stack at <= 25 WebGL draw calls!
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
  private readonly eliteAuraLayer = new Graphics();
  /** Unified 2.5D Y-sorted container sharing `hexvault_atlas.png` for single-batch depth sorting! */
  private readonly ySortedLayer = new Container();
  private readonly eliteHpLayer = new Graphics();
  private readonly beamVfxLayer = new Graphics();

  // Pooled sprite collections
  private readonly xpPool = createSpritePool(280);
  private readonly lootPool = createSpritePool(48);
  private readonly shadowPool = createSpritePool(480);
  private fodderPool!: SpritePool;
  private elitePool!: SpritePool;
  private interactablePool!: SpritePool;
  private readonly friendlyProjPool = createSpritePool(320);
  private readonly enemyProjPool = createSpritePool(200);
  private readonly mapPropSprites: Sprite[] = [];

  // Hero & Boss dedicated sprites (inside ySortedLayer)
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

  // Camera state (smooth 60 FPS + damped directional kick + responsive mobile zoom)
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
  private lastMounted = false;
  private mountSkidAccum = 0;
  private bossSparkAccum = 0;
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
      backgroundColor: COMIC_PALETTE.meadowAbyssNum,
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

    // 1a. Boot-time procedural comic atlas (particles, XP diamonds, loot, shadows & headless fallback)
    buildProceduralComicAtlas(this.registry);

    // 1b. Load single packed 2x HiDPI Medieval Undead PNG atlas (with graceful offline fallback)
    try {
      const loaded = await Assets.load<Texture>(ATLAS_URL);
      if (loaded && loaded.source) {
        loaded.source.scaleMode = 'linear';
        this.registry.registerMedievalAtlas(loaded.source);
      }
    } catch {
      // Offline/headless fallback: seamlessly stays on procedural comic atlas
    }

    // 2. Construct sub-renderers (after medieval atlas load so they grab crisp Sheet 6 & Knight textures!)
    this.capeRenderer = new CapeRibbonRenderer(this.registry);
    this.telegraphRenderer = new TelegraphRenderer();
    this.particleLayer = new ParticleLayer(this.registry);
    this.hudRenderer = new DiegeticHudRenderer();
    this.postController = new ComicPostController();
    this.postController.resize(initWidth, initHeight);

    // 3. Configure unified 2.5D Y-sorted layer (all sprites share hexvault_atlas.png -> minimal draw calls!)
    this.ySortedLayer.sortableChildren = true;
    this.fodderPool = createSpritePool(340, this.ySortedLayer);
    this.elitePool = createSpritePool(40, this.ySortedLayer);
    this.interactablePool = createSpritePool(24, this.ySortedLayer);

    // Dedicated Hero & Boss sprites
    this.heroShadowSprite = new Sprite(this.registry.getTexture('fx_shadow'));
    this.heroShadowSprite.anchor.set(0.5, 0.5);
    this.heroSprite = new Sprite(
      this.registry.getMedievalTexture('hero_knight_idle') ??
        this.registry.getTexture('hero_vanguard'),
    );
    this.heroSprite.anchor.set(0.5, 0.72);
    this.weaponSocketSprite = new Sprite(this.registry.getTexture('gear_arc_cleaver'));
    this.weaponSocketSprite.anchor.set(0.25, 0.5);
    this.offhandSocketSprite = new Sprite(this.registry.getTexture('gear_aegis_grimoire'));
    this.offhandSocketSprite.anchor.set(0.5, 0.5);

    this.bossShadowSprite = new Sprite(this.registry.getTexture('fx_shadow'));
    this.bossShadowSprite.anchor.set(0.5, 0.5);
    this.bossShadowSprite.visible = false;
    this.bossSprite = new Sprite(
      this.registry.getMedievalTexture('boss_frank_idle') ??
        this.registry.getTexture('boss_bailiff'),
    );
    this.bossSprite.anchor.set(0.5, 0.78);
    this.bossSprite.visible = false;

    this.ySortedLayer.addChild(this.bossSprite);
    this.ySortedLayer.addChild(this.capeRenderer.underHeroContainer);
    this.ySortedLayer.addChild(this.heroSprite);
    this.ySortedLayer.addChild(this.weaponSocketSprite);
    this.ySortedLayer.addChild(this.offhandSocketSprite);
    this.ySortedLayer.addChild(this.capeRenderer.overHeroContainer);

    // 4. Assemble Strict 7-Layer Horde Readability Z-Stack inside worldContainer
    // Layer 1: Moonlit Medieval Meadow + Cobblestone Roads + Fading Ground Scorch/Skid Decals
    this.worldContainer.addChild(this.arenaLayer);
    this.worldContainer.addChild(this.particleLayer.groundDecalContainer);

    // Layer 2: Ground Telegraphs, Alpha-Capped Friendly Hazards, Extraction Pad, Risk Shrine Ring, Boss Ring
    this.worldContainer.addChild(this.telegraphRenderer.groundLayer);

    // Layer 3: XP Gems & Extraction Loot (strictly BELOW enemies and bullets)
    this.worldContainer.addChild(this.lootBeamLayer);
    this.worldContainer.addChild(this.xpPool.container);
    this.worldContainer.addChild(this.lootPool.container);

    // Layer 4a: Grounded Shadows, Elite/Boss Ground Auras, Hero Foot-Ring & Chromatic Dash Ghosts
    this.worldContainer.addChild(this.shadowPool.container);
    this.worldContainer.addChild(this.heroShadowSprite);
    this.worldContainer.addChild(this.bossShadowSprite);
    this.worldContainer.addChild(this.eliteAuraLayer);
    this.worldContainer.addChild(this.hudRenderer.footRingLayer);
    this.worldContainer.addChild(this.capeRenderer.ghostContainer);

    // Layer 4b-5: 2.5D Y-Sorted Castle, Cottages, Trees, Barricades, Well, Barrels, Undead, Boss, Horse, Cape & White Knight!
    this.worldContainer.addChild(this.ySortedLayer);

    // Layer 5b: Overhead Elite HP Bars, Shielder 120-deg Frontal Arcs, Buff Tethers & Touch Drag-Aim Previews
    this.worldContainer.addChild(this.eliteHpLayer);
    this.worldContainer.addChild(this.telegraphRenderer.entityOverlayLayer);

    // Layer 6: Ultra-Visible Alpha-Capped Player Skill VFX (`vfx_cleave`, `vfx_shockwave`, `vfx_lightning_burst`, `vfx_orbitals`)
    this.worldContainer.addChild(this.friendlyProjPool.container);
    this.worldContainer.addChild(this.beamVfxLayer);
    this.worldContainer.addChild(this.particleLayer.vfxContainer);

    // Layer 7: Enemy `vfx_danger_orb` & Lethal Boss Shockwaves/Cross-Beams (ALWAYS TOP!) + Damage Numbers & Callouts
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

  private clearMapPropSprites(): void {
    for (let i = 0; i < this.mapPropSprites.length; i++) {
      const sp = this.mapPropSprites[i]!;
      this.ySortedLayer.removeChild(sp);
      sp.destroy();
    }
    this.mapPropSprites.length = 0;
  }

  /**
   * Builds the Moonlit Medieval Meadow (`#16241B`), winding cobblestone castle roads,
   * dark comic grass tufts, and populates 2.5D Y-sorted Castle Keep, Cottages, Darkwood Trees,
   * Vault Barricades, and Runic Wishing-Well from the packed atlas.
   */
  setMap(map: LevelMapDef): void {
    this.currentMapId = map.id;
    this.clearMapPropSprites();

    const g = this.arenaLayer;
    g.clear();

    const W = map.width;
    const H = map.height;
    const inset = map.perimeterInset;
    const voidPad = 900;
    const useMedieval = this.registry.hasMedievalAtlas();

    // 1. Deep Nocturnal Forest Abyss Backdrop (#0B120E) + angled comic hatching
    g.rect(-voidPad, -voidPad, W + voidPad * 2, H + voidPad * 2).fill({
      color: COMIC_PALETTE.meadowAbyssNum,
    });

    const hatchStep = 46;
    for (let x = -voidPad; x < W + H + voidPad * 2; x += hatchStep) {
      g.moveTo(x, -voidPad)
        .lineTo(x - (H + voidPad * 2), H + voidPad)
        .stroke({ width: 2, color: COMIC_PALETTE.meadowHatchNum, alpha: 0.78 });
    }

    // 2. Extruded Embankment Perimeter Curb (#0E1712)
    const playX = inset;
    const playY = inset;
    const playW = W - inset * 2;
    const playH = H - inset * 2;
    const curbDepth = 26;

    g.roundRect(playX, playY + curbDepth, playW, playH, 28)
      .fill({ color: COMIC_PALETTE.meadowCurbNum })
      .stroke({ width: 5, color: COMIC_PALETTE.inkNum });

    // 3. Walkable Moonlit Medieval Meadow Field (#16241B — strictly low-contrast so White Knight & VFX pop!)
    g.roundRect(playX, playY, playW, playH, 28)
      .fill({ color: COMIC_PALETTE.meadowBaseNum })
      .stroke({ width: 4.5, color: COMIC_PALETTE.inkNum });

    // 4. Subtle Named District Meadows (#1D2F23 — <8% luminance contrast so panning never strobes)
    for (let i = 0; i < map.zones.length; i++) {
      const z = map.zones[i]!;
      const zoneTone = i % 2 === 0 ? COMIC_PALETTE.meadowZoneNum : 0x18281e;
      g.roundRect(z.x, z.y, z.width, z.height, 26).fill({
        color: zoneTone,
        alpha: 0.48,
      });
    }

    // 5. Winding Cobblestone Castle Roads linking Central Crossroads -> Castle Keep, Hamlet, Forest & Pasture
    const cx = map.playerSpawn.x;
    const cy = map.playerSpawn.y;
    const castleObs = map.obstacles.find((o) => o.propSprite === 'prop_castle');
    const northTargetX = castleObs ? castleObs.x : cx;
    const northTargetY = castleObs ? castleObs.y + (castleObs.height ?? 180) * 0.55 : playY + 240;

    this.drawCobblestoneRoad(g, cx, cy, northTargetX, northTargetY, 108);
    this.drawCobblestoneRoad(g, cx, cy, playX + 260, cy + 20, 84);
    this.drawCobblestoneRoad(g, cx, cy, playX + playW - 260, cy - 10, 80);
    this.drawCobblestoneRoad(g, cx, cy, cx, playY + playH - 220, 84);

    // Central Crossroads Cobblestone Plaza Medallion
    g.circle(cx, cy, 205)
      .fill({ color: COMIC_PALETTE.cobbleBaseNum, alpha: 0.92 })
      .stroke({ width: 4, color: COMIC_PALETTE.inkNum, alpha: 0.85 });
    g.circle(cx, cy, 196).stroke({ width: 2.4, color: COMIC_PALETTE.cobbleRimNum, alpha: 0.72 });
    g.circle(cx, cy, 146).stroke({ width: 2, color: COMIC_PALETTE.cobbleRimNum, alpha: 0.45 });
    for (let s = 0; s < 16; s++) {
      const a = (s * Math.PI) / 8;
      g.moveTo(cx + Math.cos(a) * 148, cy + Math.sin(a) * 148)
        .lineTo(cx + Math.cos(a) * 195, cy + Math.sin(a) * 195)
        .stroke({ width: 2, color: COMIC_PALETTE.inkNum, alpha: 0.42 });
    }

    // 6. Stylized Graphic-Novel Grass Tufts & Tiny Moonlit Wildflowers (baked once, zero runtime cost!)
    this.drawMeadowFoliageAccents(g, playX, playY, playW, playH, cx, cy);

    // Inner meadow border stone trim
    g.roundRect(playX + 8, playY + 8, playW - 16, playH - 16, 22).stroke({
      width: 2.5,
      color: COMIC_PALETTE.meadowTuftNum,
      alpha: 0.75,
    });

    // 7. 2.5D Obstacles (Castle Keep, Cottages, Darkwood Trees, Vault Barricades)
    for (let i = 0; i < map.obstacles.length; i++) {
      const obs = map.obstacles[i]!;
      if (useMedieval) {
        this.placeMedievalObstacleProp(g, obs);
      } else {
        this.drawProceduralObstacle(g, obs);
      }
    }

    // 8. Static 2.5D Wishing-Well on RISK_SHRINE
    if (useMedieval) {
      const wellTex = this.registry.getMedievalTexture('prop_well');
      if (wellTex) {
        for (let i = 0; i < map.interactables.length; i++) {
          const item = map.interactables[i]!;
          if (item.kind !== 'RISK_SHRINE') continue;
          const sp = new Sprite(wellTex);
          sp.anchor.set(0.5, 0.72);
          const sc = 104 / Math.max(1, wellTex.height);
          sp.scale.set(sc, sc);
          sp.position.set(item.x, item.y + 10);
          sp.zIndex = item.y + 10;
          this.ySortedLayer.addChild(sp);
          this.mapPropSprites.push(sp);
        }
      }
    }
  }

  private drawCobblestoneRoad(
    g: Graphics,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    width: number,
  ): void {
    // Ink border + cobblestone base + subtle bevel center highlight
    g.moveTo(x0, y0)
      .lineTo(x1, y1)
      .stroke({ width: width + 10, color: COMIC_PALETTE.inkNum, alpha: 0.65, cap: 'round' });
    g.moveTo(x0, y0)
      .lineTo(x1, y1)
      .stroke({ width, color: COMIC_PALETTE.cobbleBaseNum, alpha: 0.88, cap: 'round' });
    g.moveTo(x0, y0)
      .lineTo(x1, y1)
      .stroke({ width: width - 16, color: COMIC_PALETTE.cobbleRimNum, alpha: 0.22, cap: 'round' });

    // Hand-inked transverse cobblestone flagstone lines along the road
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 40) return;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const halfW = width * 0.42;

    for (let d = 52; d < len - 36; d += 44) {
      const px = x0 + ux * d;
      const py = y0 + uy * d;
      g.moveTo(px - nx * halfW, py - ny * halfW)
        .lineTo(px + nx * halfW, py + ny * halfW)
        .stroke({ width: 1.6, color: COMIC_PALETTE.inkNum, alpha: 0.34 });
    }
  }

  private drawMeadowFoliageAccents(
    g: Graphics,
    playX: number,
    playY: number,
    playW: number,
    playH: number,
    cx: number,
    cy: number,
  ): void {
    const step = 128;
    for (let y = playY + 70; y < playY + playH - 60; y += step) {
      for (let x = playX + 70; x < playX + playW - 60; x += step) {
        const r1 = hash2D(x, y);
        const r2 = hash2D(x + 31, y - 17);
        const gx = x + (r1 - 0.5) * 76;
        const gy = y + (r2 - 0.5) * 76;

        // Keep central cobblestone medallion and main crossroad bands uncluttered
        if (Math.hypot(gx - cx, gy - cy) < 235) continue;
        if (Math.abs(gx - cx) < 68 || Math.abs(gy - cy) < 60) continue;

        // Crisp 3-blade stylized comic grass tuft
        g.moveTo(gx - 7, gy)
          .lineTo(gx - 11, gy - 8)
          .moveTo(gx, gy)
          .lineTo(gx + 1, gy - 11)
          .moveTo(gx + 7, gy)
          .lineTo(gx + 12, gy - 7)
          .stroke({ width: 2, color: COMIC_PALETTE.meadowTuftNum, alpha: 0.85, cap: 'round' });

        // Occasional tiny moonlit wildflower speck (very low visual weight)
        if (r1 > 0.82) {
          g.circle(gx + 14, gy - 3, 2.2).fill({
            color: r2 > 0.5 ? 0x628f76 : 0x7b89a8,
            alpha: 0.65,
          });
        }
      }
    }
  }

  private resolveObstaclePropKey(obs: MapObstacle): MedievalSpriteKey {
    if (obs.propSprite && this.registry.isMedievalSpriteKey(obs.propSprite)) {
      return obs.propSprite;
    }
    if (obs.kind === 'LOW_BARRIER') return 'prop_barricade';
    if (obs.shape === 'circle') return 'prop_tree';
    if ((obs.width ?? 0) >= 200 && obs.y < 520) return 'prop_castle';
    return 'prop_cottage';
  }

  private placeMedievalObstacleProp(ground: Graphics, obs: MapObstacle): void {
    const key = this.resolveObstaclePropKey(obs);
    const tex = this.registry.getMedievalTexture(key);
    if (!tex) {
      this.drawProceduralObstacle(ground, obs);
      return;
    }

    const rSeed = hash2D(obs.x * 0.13, obs.y * 0.17);

    if (key === 'prop_castle') {
      const w = obs.width ?? 260;
      const h = obs.height ?? 180;
      const footY = obs.y + h * 0.42;

      // Imposing grounded castle cast shadow + courtyard stone apron
      ground
        .roundRect(obs.x - w * 0.64, obs.y - h * 0.48, w * 1.28, h * 1.02, 18)
        .fill({ color: COMIC_PALETTE.cobbleBaseNum, alpha: 0.65 })
        .stroke({ width: 3, color: COMIC_PALETTE.inkNum, alpha: 0.6 });
      ground.ellipse(obs.x + 12, footY + 6, w * 0.62, h * 0.36).fill({
        color: 0x070d09,
        alpha: 0.54,
      });

      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 0.74);
      const targetW = Math.max(w * 1.28, 332);
      const sc = targetW / Math.max(1, tex.width);
      sp.scale.set(sc, sc);
      sp.position.set(obs.x, footY);
      sp.zIndex = footY;
      this.ySortedLayer.addChild(sp);
      this.mapPropSprites.push(sp);
      return;
    }

    if (key === 'prop_cottage') {
      const w = obs.width ?? 120;
      const h = obs.height ?? 95;
      const footY = obs.y + h * 0.38;

      ground.ellipse(obs.x + 10, footY + 4, w * 0.62, h * 0.44).fill({
        color: 0x070d09,
        alpha: 0.5,
      });

      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 0.76);
      const targetH = Math.max(168, Math.min(198, Math.max(w, h) * 1.48));
      const sc = targetH / Math.max(1, tex.height);
      const flip = rSeed > 0.55 ? -1 : 1;
      sp.scale.set(flip * sc, sc);
      sp.position.set(obs.x, footY);
      sp.zIndex = footY;
      this.ySortedLayer.addChild(sp);
      this.mapPropSprites.push(sp);
      return;
    }

    if (key === 'prop_tree') {
      const r = obs.radius ?? Math.max(obs.width ?? 88, obs.height ?? 88) * 0.5;
      const footY = obs.y + r * 0.45;

      // Grounded dark leafy canopy shadow
      ground.ellipse(obs.x + 10, footY + 5, r * 1.38, r * 0.78).fill({
        color: 0x070d09,
        alpha: 0.5,
      });

      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 0.78);
      const targetH = (164 + rSeed * 26) * (r / 48);
      const clampedH = Math.max(155, Math.min(196, targetH));
      const sc = clampedH / Math.max(1, tex.height);
      const flip = rSeed > 0.5 ? -1 : 1;
      sp.scale.set(flip * sc, sc);
      sp.position.set(obs.x, footY);
      sp.zIndex = footY;
      this.ySortedLayer.addChild(sp);
      this.mapPropSprites.push(sp);
      return;
    }

    // prop_barricade (LOW_BARRIER dash-vaultable shortcut!)
    const w = obs.width ?? 170;
    const h = obs.height ?? 38;
    const horizontal = w >= h;
    const footY = obs.y + (horizontal ? h * 0.35 : h * 0.42);

    // Subtle glowing electric-cyan (#00F0FF) dashed vault-line chevrons at base so players know it's vaultable!
    const rx = obs.x - w * 0.5;
    const ry = obs.y - h * 0.5;
    ground.roundRect(rx + 4, ry + 6, w, h, 8).fill({ color: 0x070d09, alpha: 0.44 });
    const dashCount = Math.max(3, Math.floor((horizontal ? w : h) / 34));
    for (let d = 0; d < dashCount; d++) {
      const t0 = (d + 0.16) / dashCount;
      const t1 = (d + 0.7) / dashCount;
      if (horizontal) {
        ground
          .moveTo(rx + w * t0, obs.y + h * 0.5 + 5)
          .lineTo(rx + w * t1, obs.y + h * 0.5 + 5)
          .stroke({ width: 3, color: COMIC_PALETTE.cyanNum, alpha: 0.78, cap: 'round' });
      } else {
        ground
          .moveTo(obs.x - w * 0.5 - 5, ry + h * t0)
          .lineTo(obs.x - w * 0.5 - 5, ry + h * t1)
          .stroke({ width: 3, color: COMIC_PALETTE.cyanNum, alpha: 0.78, cap: 'round' });
      }
    }

    const sp = new Sprite(tex);
    sp.anchor.set(0.5, 0.62);
    if (horizontal) {
      const sc = Math.max(0.85, Math.min(1.4, (w * 1.06) / Math.max(1, tex.width)));
      sp.scale.set(sc, sc * 0.86);
      sp.position.set(obs.x, footY);
    } else {
      const sc = Math.max(0.85, Math.min(1.3, (h * 1.02) / Math.max(1, tex.width)));
      sp.scale.set(sc, sc * 0.85);
      sp.rotation = Math.PI * 0.5;
      sp.position.set(obs.x, obs.y);
    }
    sp.zIndex = footY;
    this.ySortedLayer.addChild(sp);
    this.mapPropSprites.push(sp);
  }

  private drawProceduralObstacle(g: Graphics, obs: MapObstacle): void {
    const isSolid = obs.kind === 'SOLID_WALL';

    if (obs.shape === 'circle') {
      const r = obs.radius ?? 40;
      const extrude = isSolid ? 18 : 8;
      g.circle(obs.x + 8, obs.y + 12, r + 2).fill({ color: COMIC_PALETTE.shadowNum, alpha: 0.54 });
      g.circle(obs.x, obs.y + extrude * 0.45, r)
        .fill({ color: COMIC_PALETTE.meadowCurbNum })
        .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });
      g.circle(obs.x, obs.y - extrude * 0.25, r)
        .fill({ color: isSolid ? 0x22382b : 0x1e2c48 })
        .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });
      return;
    }

    const w = obs.width ?? 100;
    const h = obs.height ?? 60;
    const rx = obs.x - w * 0.5;
    const ry = obs.y - h * 0.5;
    const cr = obs.cornerRadius ?? 8;

    if (isSolid) {
      const extrude = 16;
      g.roundRect(rx + 10, ry + 13, w, h, cr).fill({ color: COMIC_PALETTE.shadowNum, alpha: 0.54 });
      g.roundRect(rx, ry + 6, w, h, cr)
        .fill({ color: COMIC_PALETTE.meadowCurbNum })
        .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });
      g.roundRect(rx, ry - extrude * 0.5, w, h, cr)
        .fill({ color: COMIC_PALETTE.cobbleBaseNum })
        .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });
    } else {
      g.roundRect(rx + 5, ry + 7, w, h, cr).fill({ color: COMIC_PALETTE.shadowNum, alpha: 0.45 });
      g.roundRect(rx, ry, w, h, cr)
        .fill({ color: 0x1b2b44 })
        .stroke({ width: 3, color: COMIC_PALETTE.inkNum });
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
          particles?.spawnStarburst(ev.x, ev.y, 1.2, COMIC_PALETTE.goldNum);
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
            this.lastMounted,
          );
          particles?.spawnSkidDecal(ev.fromX, ev.fromY, angle, 1.2);
          particles?.spawnRingWave(ev.fromX, ev.fromY, 44, COMIC_PALETTE.cyanNum, 0.15);
          this.addCameraKick(ev.dirX, ev.dirY, 5.5, settings);
          post?.triggerBurst(3.8, 0.085, settings);
          break;
        }
        case 'graze': {
          particles?.spawnRingWave(ev.x, ev.y, 58, COMIC_PALETTE.cyanNum, 0.16);
          particles?.spawnHitSparks(ev.x, ev.y, Math.random() * Math.PI * 2, true);
          hud?.spawnCallout(ev.x, ev.y, 'GRAZE!', COMIC_PALETTE.cyan, 1.0, false);
          break;
        }
        case 'weapon_fire': {
          if (ev.weaponId === 'arc_cleaver' && !this.registry.hasMedievalAtlas()) {
            this.cleaveFlip = !this.cleaveFlip;
            particles?.spawnSmearArc(
              ev.x,
              ev.y,
              ev.angle,
              ev.evolved ? 142 : 108,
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
              ev.radius ?? 155,
              COMIC_PALETTE.gold,
              this.cleaveFlip,
            );
            this.addCameraKick(ev.dirX, ev.dirY, 5.5, settings);
          } else if (ev.slot === 'offhand') {
            particles?.spawnRingWave(
              ev.x,
              ev.y,
              ev.radius ?? 175,
              ev.spellId === 'gravity_well' ? COMIC_PALETTE.violetNum : COMIC_PALETTE.cyanNum,
              0.2,
            );
            this.addCameraKick(0, -1, 5.5, settings);
          } else if (ev.slot === 'mount') {
            particles?.spawnRingWave(ev.x, ev.y, 110, COMIC_PALETTE.goldNum, 0.22);
            particles?.spawnSkidDecal(ev.x, ev.y, angle, 1.55);
            post?.triggerBurst(4.0, 0.09, settings);
            this.addCameraKick(ev.dirX, ev.dirY, 7.5, settings);
          }
          break;
        }
        case 'xp_pickup': {
          particles?.spawnXpStreak(ev.x, ev.y, this.lastHeroX, this.lastHeroY, ev.tier);
          break;
        }
        case 'level_up': {
          particles?.spawnRingWave(ev.x, ev.y, 145, COMIC_PALETTE.goldNum, 0.28);
          hud?.spawnCallout(ev.x, ev.y, `LEVEL ${ev.level}!`, COMIC_PALETTE.gold, 1.15, true);
          break;
        }
        case 'evolution': {
          particles?.spawnStarburst(ev.x, ev.y, 2.3, COMIC_PALETTE.goldNum);
          particles?.spawnRingWave(ev.x, ev.y, 200, COMIC_PALETTE.cyanNum, 0.3);
          post?.triggerBurst(5.2, 0.11, settings);
          this.addCameraKick(0, -1, 9, settings);
          hud?.spawnCallout(ev.x, ev.y, 'EVOLUTION!', COMIC_PALETTE.gold, 1.3, true);
          break;
        }
        case 'barrel_explode': {
          particles?.spawnStarburst(ev.x, ev.y, 2.6, COMIC_PALETTE.chargerAmberNum);
          particles?.spawnRingWave(ev.x, ev.y, ev.radius, COMIC_PALETTE.goldNum, 0.26);
          particles?.spawnScorchDecal(ev.x, ev.y, 2.3, 6.5);
          this.addCameraKick(ev.x - this.lastHeroX, ev.y - this.lastHeroY, 11, settings);
          post?.triggerBurst(4.8, 0.1, settings);
          break;
        }
        case 'boss_spawn': {
          particles?.spawnRingWave(ev.x, ev.y, 260, COMIC_PALETTE.dangerNum, 0.38);
          this.addCameraKick(0, 1, 13, settings);
          post?.triggerBurst(6.0, 0.12, settings);
          const bossTitle = ev.bossName ? `${ev.bossName.toUpperCase()}!` : 'FRANKENSTEIN!';
          hud?.spawnCallout(ev.x, ev.y, bossTitle, COMIC_PALETTE.danger, 1.38, true);
          break;
        }
        case 'boss_phase': {
          particles?.spawnStarburst(ev.x, ev.y, 2.8, COMIC_PALETTE.dangerNum);
          particles?.spawnRingWave(ev.x, ev.y, 320, COMIC_PALETTE.dangerNum, 0.36);
          this.addCameraKick(0, -1, 14, settings);
          post?.triggerBurst(6.5, 0.12, settings);
          hud?.spawnCallout(ev.x, ev.y, `PHASE ${ev.phase}!`, COMIC_PALETTE.danger, 1.35, true);
          break;
        }
        case 'boss_defeated': {
          particles?.spawnKillBurst(ev.x, ev.y, true, true);
          particles?.spawnRingWave(ev.x, ev.y, 360, COMIC_PALETTE.goldNum, 0.42);
          this.addCameraKick(0, -1, 15, settings);
          post?.triggerBurst(6.5, 0.12, settings);
          hud?.spawnCallout(ev.x, ev.y, 'BOSS DOWN!', COMIC_PALETTE.gold, 1.4, true);
          break;
        }
        case 'portal_open': {
          particles?.spawnRingWave(ev.x, ev.y, 175, COMIC_PALETTE.emeraldNum, 0.34);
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
          this.addCameraKick(
            Math.random() - 0.5,
            Math.random() - 0.5,
            ev.shieldAbsorbed ? 6 : 11,
            settings,
          );
          post?.triggerBurst(ev.shieldAbsorbed ? 3.2 : 5.5, 0.1, settings);
          break;
        }
        case 'projectile_erased': {
          particles?.spawnStarburst(ev.x, ev.y, 1.15, COMIC_PALETTE.cyanNum);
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
   * Clears transient combat visuals and snaps camera cleanly to spawn across runs/Hub swaps.
   */
  resetRunVisuals(spawnX: number, spawnY: number): void {
    this.particleLayer?.clear();
    this.hudRenderer?.clear();
    this.beamVfxLayer.clear();
    this.lootBeamLayer.clear();
    this.eliteAuraLayer.clear();
    this.eliteHpLayer.clear();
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
    this.bossSparkAccum = 0;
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

    if (this.currentMapId !== world.map.id) {
      this.setMap(world.map);
      this.resetRunVisuals(world.player.x, world.player.y);
    }

    const player = world.player;
    const heroX = player.prevX + (player.x - player.prevX) * clampedAlpha;
    const heroY = player.prevY + (player.y - player.prevY) * clampedAlpha;
    this.lastHeroX = heroX;
    this.lastHeroY = heroY;
    this.lastClassId = player.classId;
    this.lastMounted = player.mountActiveTimer > 0;

    // Periodic ground skid marks during active Warhorse Charge
    if (player.mountActiveTimer > 0 && world.phase === 'running') {
      this.mountSkidAccum += safeDt;
      if (this.mountSkidAccum >= 0.085) {
        this.mountSkidAccum = 0;
        const angle =
          Math.hypot(player.vx, player.vy) > 15
            ? Math.atan2(player.vy, player.vx)
            : player.facingAngle;
        this.particleLayer?.spawnSkidDecal(heroX, heroY + 12, angle, 1.1);
      }
    } else {
      this.mountSkidAccum = 0.085;
    }

    // Periodic Phase-2 electric bolt crackle off Big Frankenstein!
    if (world.boss.active && world.boss.phase === 2 && world.phase === 'running') {
      this.bossSparkAccum += safeDt;
      if (this.bossSparkAccum >= 0.24) {
        this.bossSparkAccum = 0;
        const a = Math.random() * Math.PI * 2;
        const bx = world.boss.x;
        const by = world.boss.y - 42;
        this.particleLayer?.spawnHitSparks(
          bx + Math.cos(a) * 38,
          by + Math.sin(a) * 28,
          a,
          true,
        );
      }
    }

    // 1. Smooth 60 FPS camera + spring-damped directional kick
    this.updateCamera(world, heroX, heroY, safeDt);

    // 2. Ground Telegraphs, Hazards, Boss Containment Ring, Extraction Pad, Shielder Arcs & Touch Aim Preview
    this.telegraphRenderer?.render(
      world,
      safeDt,
      this.currentSettings,
      heroX,
      heroY,
      touchAimPreview,
    );

    // 3. XP Gems & Extraction Loot (Layer 3 — below enemies & bullets)
    this.renderXpAndLoot(world, clampedAlpha);

    // 4. 2.5D Y-Sorted Undead Horde, Elites, Big Frankenstein Boss, Barrels & Decoys
    this.renderEntities(world, clampedAlpha);

    // 5. White Plate Knight / Mounted White Armored Warhorse + Verlet Ivory/Gold Cape + Chromatic Dash Ghosts
    this.renderHero(world, heroX, heroY, safeDt);

    // 6. Ultra-Visible Fast Skill VFX & Top-Layer Enemy `vfx_danger_orb` (Layers 6 & 7)
    this.renderProjectiles(world, clampedAlpha);

    // 7. Update Batched Particles, Smear Arcs, Shockwaves, Lightning, Foot-Ring, Damage Numbers, Compass & Post-FX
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

    // 9. Adaptive thermal DPR step-down on sustained frame pressure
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

    const zoom = this.worldZoom || 1;
    const visW = this.viewWidth / zoom;
    const visH = this.viewHeight / zoom;
    const padX = Math.max(0, world.map.width * 0.5 - visW * 0.44);
    const padY = Math.max(0, world.map.height * 0.5 - visH * 0.44);
    const midX = world.map.width * 0.5;
    const midY = world.map.height * 0.5;
    this.camX = Math.max(midX - padX - 110, Math.min(midX + padX + 110, this.camX));
    this.camY = Math.max(midY - padY - 90, Math.min(midY + padY + 90, this.camY));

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
      s.alpha = 0.96;
      const sc = gem.magnetized ? 1.18 : gem.tier === 3 ? glint : 1;
      s.scale.set(sc, sc);
    }
    finalizePool(this.xpPool);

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
      s.scale.set(1.06, 1.06);
      s.alpha = 1;

      if (d.kind === 'blueprint' || d.kind === 'boss_core' || d.kind === 'chest') {
        const beamCol =
          d.kind === 'blueprint'
            ? COMIC_PALETTE.cyanNum
            : d.kind === 'boss_core'
              ? COMIC_PALETTE.violetNum
              : COMIC_PALETTE.goldNum;
        beams
          .moveTo(d.x, d.y)
          .lineTo(d.x, d.y - 98)
          .stroke({ width: 8, color: beamCol, alpha: 0.24 });
        beams
          .moveTo(d.x, d.y)
          .lineTo(d.x, d.y - 112)
          .stroke({ width: 2.6, color: COMIC_PALETTE.paperWhiteNum, alpha: 0.78 });
      }
    }
    finalizePool(this.lootPool);
  }

  private getMedievalEnemyTargetHeight(e: EnemyState): number {
    let baseH = 54;
    if (e.defId === 'mini_swarmer') baseH = 44;
    else if (e.role === 'charger') baseH = 74;
    else if (e.role === 'sniper') baseH = 68;
    else if (e.role === 'shielder') baseH = 74;
    else if (e.role === 'splitter') baseH = 76;
    return e.isElite ? baseH * 1.38 : baseH;
  }

  private selectBossMedievalKey(boss: Readonly<BossState>): MedievalSpriteKey {
    if (boss.patternState === 'windup') return 'boss_frank_windup';
    if (boss.patternState === 'execute') return 'boss_frank_slam';
    if (boss.phase === 2) return 'boss_frank_rage';
    return 'boss_frank_idle';
  }

  private renderEntities(world: ISimWorld, alpha: number): void {
    const invZoom = 1 / (this.worldZoom || 1);
    const viewMinX = this.camX - this.viewWidth * 0.58 * invZoom;
    const viewMaxX = this.camX + this.viewWidth * 0.58 * invZoom;
    const viewMinY = this.camY - this.viewHeight * 0.58 * invZoom;
    const viewMaxY = this.camY + this.viewHeight * 0.58 * invZoom;

    const shadowTex = this.registry.getTexture('fx_shadow');
    const useMedieval = this.registry.hasMedievalAtlas();
    const auraG = this.eliteAuraLayer;
    const hpG = this.eliteHpLayer;
    auraG.clear();
    hpG.clear();

    // Stepped 12 FPS comic stride clock ("On 5s") riding cleanly on smooth 60 FPS positions
    const comicStepFrame = Math.floor(this.animClock * 12);

    // 1. Undead Horde & Elites (2.5D Y-Sorted inside ySortedLayer!)
    const enemies = world.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (!e.active || e.role === 'boss') continue;

      const ex = e.prevX + (e.x - e.prevX) * alpha;
      const ey = e.prevY + (e.y - e.prevY) * alpha;
      if (ex < viewMinX || ex > viewMaxX || ey < viewMinY || ey > viewMaxY) continue;

      const footY = ey + e.radius * 0.52;

      // Grounded comic drop shadow
      const sh = acquireSprite(this.shadowPool);
      sh.texture = shadowTex;
      sh.position.set(ex + 3, footY + 3);
      const shScale = Math.max(0.62, (e.radius * 2.05) / 44);
      sh.scale.set(shScale, shScale);
      sh.alpha = 0.72;

      const isFlashing = e.hitFlashTimer > 0 && !this.currentSettings.reducedFlash;
      const pool = e.isElite ? this.elitePool : this.fodderPool;
      const s = acquireSprite(pool);

      const strideBeat = (comicStepFrame + (e.id & 7)) & 3;
      let hopY = strideBeat === 1 ? -3.5 : strideBeat === 3 ? -1.5 : 0;
      const wobbleSx = strideBeat === 1 ? 0.94 : strideBeat === 2 ? 1.06 : 1.0;
      const wobbleSy = strideBeat === 1 ? 1.08 : strideBeat === 2 ? 0.94 : 1.0;

      let fuseBoost = 1;
      if (e.state === 'fuse') {
        fuseBoost = 1.18 + ((comicStepFrame & 1) === 0 ? 0.16 : 0);
      }

      if (useMedieval) {
        const mKey = this.registry.getMedievalEnemyKey(e.role, e.defId);
        const tex =
          (isFlashing
            ? this.registry.getMedievalFlashTexture(mKey)
            : this.registry.getMedievalTexture(mKey)) ?? this.registry.getTexture('enemy_swarmer');

        s.texture = tex;
        s.anchor.set(0.5, 0.72);

        // Vampire subtle eerie levitation hover!
        if (e.role === 'sniper') {
          hopY = -5 + Math.sin(this.animClock * 4.5 + e.id) * 3.5;
        }

        const targetH = this.getMedievalEnemyTargetHeight(e) * fuseBoost;
        const targetScale = targetH / Math.max(24, tex.height);

        // Upright 2.5D L/R flip (Sentinel sprite naturally faces left; all others face right!)
        const naturalLeft = mKey === 'enemy_sentinel';
        const wantsLeft = Math.cos(e.facingAngle) < -0.12;
        const flipX = naturalLeft ? (wantsLeft ? 1 : -1) : wantsLeft ? -1 : 1;

        s.position.set(ex, footY + hopY);
        s.rotation =
          e.role === 'charger' && e.state === 'charge'
            ? flipX * 0.12
            : e.vx * 0.00045;
        s.scale.set(
          flipX * targetScale * e.squashX * wobbleSx,
          targetScale * e.squashY * wobbleSy,
        );
        s.zIndex = footY;
      } else {
        const key = this.registry.getEnemyKey(e.role, e.defId);
        const tex = isFlashing ? this.registry.getFlashTexture(key) : this.registry.getTexture(key);
        s.texture = tex;
        s.anchor.set(0.5, 0.5);
        const targetScale = ((e.radius * 2.15) / Math.max(20, tex.width)) * fuseBoost;
        const dirFacing = e.role === 'charger' || e.role === 'shielder';

        s.position.set(ex, ey + hopY);
        if (dirFacing) {
          s.rotation = e.facingAngle;
          s.scale.set(targetScale * e.squashX * wobbleSx, targetScale * e.squashY * wobbleSy);
        } else {
          const flipX = Math.cos(e.facingAngle) < -0.15 ? -1 : 1;
          s.rotation = e.vx * 0.0007;
          s.scale.set(
            flipX * targetScale * e.squashX * wobbleSx,
            targetScale * e.squashY * wobbleSy,
          );
        }
        s.zIndex = footY;
      }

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

      if (e.isElite) {
        this.drawEliteChrome(auraG, hpG, e, ex, ey, footY, useMedieval);
      }
    }

    finalizePool(this.shadowPool);
    finalizePool(this.fodderPool);
    finalizePool(this.elitePool);

    // 2. Big Frankenstein Boss (4-pose state machine, towering ~178px scale!)
    const boss = world.boss;
    if (boss.active && this.bossSprite && this.bossShadowSprite) {
      const bx = boss.prevX + (boss.x - boss.prevX) * alpha;
      const by = boss.prevY + (boss.y - boss.prevY) * alpha;
      const bossFootY = by + boss.radius * 0.56;
      const bFlashing = boss.hitFlashTimer > 0 && !this.currentSettings.reducedFlash;

      this.bossShadowSprite.visible = true;
      this.bossShadowSprite.position.set(bx + 8, bossFootY + 4);
      const bShScale = (boss.radius * 2.55) / 44;
      this.bossShadowSprite.scale.set(bShScale, bShScale);

      this.bossSprite.visible = true;
      const bBeat = comicStepFrame & 3;
      const stompY = boss.patternState === 'windup' ? -7 : bBeat === 1 ? -4 : 0;

      if (useMedieval) {
        const bKey = this.selectBossMedievalKey(boss);
        const bTex =
          (bFlashing
            ? this.registry.getMedievalFlashTexture(bKey)
            : this.registry.getMedievalTexture(bKey)) ?? this.registry.getTexture('boss_bailiff');
        this.bossSprite.texture = bTex;
        this.bossSprite.anchor.set(0.5, 0.78);

        // Lock consistent scale by 260px canonical boss sheet height so boots stay planted across all 4 poses!
        const baseScale = 178 / 260;
        const flipX = this.lastHeroX < bx - 12 ? -1 : 1;
        const scaleX = flipX * baseScale * (boss.patternState === 'staggered' ? 1.1 : 1);
        const scaleY = baseScale * (boss.patternState === 'staggered' ? 0.9 : 1);

        this.bossSprite.position.set(bx, bossFootY + stompY);
        this.bossSprite.rotation =
          boss.patternState === 'staggered' ? Math.sin(this.animClock * 24) * 0.12 : 0;
        this.bossSprite.scale.set(scaleX, scaleY);
        this.bossSprite.zIndex = bossFootY;
      } else {
        const bTex = bFlashing
          ? this.registry.getFlashTexture('boss_bailiff')
          : this.registry.getTexture('boss_bailiff');
        this.bossSprite.texture = bTex;
        this.bossSprite.anchor.set(0.5, 0.5);
        const baseScale = (boss.radius * 2.3) / Math.max(40, bTex.width);
        this.bossSprite.position.set(bx, by + stompY);
        this.bossSprite.scale.set(baseScale, baseScale);
        this.bossSprite.zIndex = bossFootY;
      }

      this.bossSprite.tint =
        !bFlashing && boss.phase === 2 && (comicStepFrame & 2) === 0 ? 0xffd1e3 : 0xffffff;

      // Grounded Boss Power Ring (Phase 1 Gold -> Phase 2 High-Voltage Magenta)
      const auraCol = boss.phase === 2 ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.goldNum;
      auraG
        .circle(bx, bossFootY, boss.radius + 14)
        .stroke({ width: 5.5, color: COMIC_PALETTE.inkNum, alpha: 0.85 });
      auraG
        .circle(bx, bossFootY, boss.radius + 14)
        .stroke({ width: 3, color: auraCol, alpha: 0.94 });
    } else if (this.bossSprite && this.bossShadowSprite) {
      this.bossSprite.visible = false;
      this.bossShadowSprite.visible = false;
    }

    // 3. Explosive Pitch Oil Barrels (`prop_barrel`) & Cape Decoys (2.5D Y-Sorted!)
    const barrelTex = useMedieval ? this.registry.getMedievalTexture('prop_barrel') : null;
    for (let i = 0; i < world.interactables.length; i++) {
      const item = world.interactables[i]!;
      if (item.kind !== 'EXPLOSIVE_PYLON' || !item.active) continue;
      if (item.x < viewMinX || item.x > viewMaxX || item.y < viewMinY || item.y > viewMaxY) continue;

      const s = acquireSprite(this.interactablePool);
      const isArmed = item.armedTimer > 0;
      const footY = item.y + 12;

      if (barrelTex) {
        s.texture = barrelTex;
        s.anchor.set(0.5, 0.72);
        const baseSc = 64 / Math.max(1, barrelTex.height);
        const pulse = isArmed ? 1.12 + (comicStepFrame & 1) * 0.16 : 1;
        s.scale.set(baseSc * pulse, baseSc * pulse);
        s.position.set(item.x, footY);
        s.rotation = isArmed ? ((comicStepFrame & 1) === 0 ? -0.08 : 0.08) : 0;
        s.tint = isArmed ? ((comicStepFrame & 1) === 0 ? COMIC_PALETTE.goldNum : COMIC_PALETTE.dangerNum) : 0xffffff;
        s.zIndex = footY;
      } else {
        s.texture = this.registry.getTexture(isArmed ? 'pylon_armed' : 'pylon_idle');
        s.anchor.set(0.5, 0.5);
        const pulse = isArmed ? 1.08 + (comicStepFrame & 1) * 0.12 : 1;
        s.scale.set(pulse, pulse);
        s.position.set(item.x, item.y);
        s.rotation = 0;
        s.tint = 0xffffff;
        s.zIndex = footY;
      }
      s.alpha = 1;
    }

    for (let i = 0; i < world.decoys.length; i++) {
      const dec = world.decoys[i]!;
      if (!dec.active) continue;
      const s = acquireSprite(this.interactablePool);
      const decoyTex = useMedieval
        ? this.registry.getMedievalFlashTexture('hero_knight_idle')
        : null;
      s.texture = decoyTex ?? this.registry.getTexture('fx_decoy');
      s.anchor.set(0.5, decoyTex ? 0.72 : 0.5);
      const sc = decoyTex ? 70 / Math.max(1, decoyTex.height) : 1.05;
      s.position.set(dec.x, dec.y + (decoyTex ? 10 : 0));
      s.scale.set(sc, sc);
      s.rotation = 0;
      s.tint = decoyTex ? COMIC_PALETTE.cyanNum : 0xffffff;
      s.alpha = (comicStepFrame & 1) === 0 ? 0.85 : 0.55;
      s.zIndex = dec.y + 10;

      auraG
        .circle(dec.x, dec.y, dec.tauntRadius)
        .stroke({ width: 2.2, color: COMIC_PALETTE.cyanNum, alpha: 0.28 });
    }
    finalizePool(this.interactablePool);
  }

  private drawEliteChrome(
    auraG: Graphics,
    hpG: Graphics,
    e: EnemyState,
    x: number,
    y: number,
    footY: number,
    useMedieval: boolean,
  ): void {
    const r = e.radius + 9;
    auraG.circle(x, footY, r).stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: 0.85 });
    auraG.circle(x, footY, r).stroke({ width: 2.6, color: COMIC_PALETTE.dangerNum, alpha: 0.94 });
    auraG.circle(x, footY, r - 3).stroke({ width: 1.5, color: COMIC_PALETTE.paperWhiteNum, alpha: 0.88 });

    const bw = Math.max(48, e.radius * 2.3);
    const bh = 6;
    const bx = x - bw * 0.5;
    const by = useMedieval ? footY - this.getMedievalEnemyTargetHeight(e) * 0.85 - 10 : y - e.radius - 18;
    const ratio = e.maxHp > 0 ? Math.max(0, Math.min(1, e.hp / e.maxHp)) : 0;

    hpG.rect(bx - 1.5, by - 1.5, bw + 3, bh + 3).fill({ color: COMIC_PALETTE.inkNum });
    hpG.rect(bx, by, bw, bh).fill({ color: 0x26213b });
    hpG.rect(bx, by, bw * ratio, bh).fill({ color: COMIC_PALETTE.dangerNum });
  }

  private renderHero(world: ISimWorld, heroX: number, heroY: number, dt: number): void {
    const player = world.player;
    const hero = this.heroSprite;
    const shadow = this.heroShadowSprite;
    const weaponSp = this.weaponSocketSprite;
    const offhandSp = this.offhandSocketSprite;
    if (!hero || !shadow || !weaponSp || !offhandSp) return;

    const useMedieval = this.registry.hasMedievalAtlas();
    const isMounted = player.mountActiveTimer > 0;
    const heroFootY = heroY + 12;

    // Update Verlet Ivory/Gold Cape, Mounted Ram Cone & Chromatic Knight Dash Ghosts
    this.capeRenderer?.update(player, heroX, heroY, dt, this.currentSettings.reducedFlash);
    if (this.capeRenderer) {
      this.capeRenderer.underHeroContainer.zIndex = heroFootY - 1;
      this.capeRenderer.overHeroContainer.zIndex = heroFootY + 2;
    }

    const speed = Math.hypot(player.vx, player.vy);
    const stepBeat = Math.floor(this.animClock * 14) & 3;
    const runHop =
      speed > 25 && player.dashActiveTimer <= 0 && !isMounted
        ? stepBeat === 1 || stepBeat === 3
          ? -3.5
          : 0
        : 0;

    shadow.position.set(heroX + 3, heroFootY + 3);
    shadow.scale.set(isMounted ? 1.9 : 1.2, isMounted ? 1.25 : 1.05);

    const flashing = player.hitFlashTimer > 0 && !this.currentSettings.reducedFlash;
    const moveOrAimCos =
      isMounted && speed > 15 ? player.vx : Math.cos(player.aimAngle);
    const facingLeft = moveOrAimCos < -0.1;
    const flipX = facingLeft ? -1 : 1;

    if (useMedieval) {
      if (isMounted) {
        // 2-Frame Animated Galloping Mounted White Armored Warhorse (toggles every 95ms!)
        const gallopFrame = Math.floor(this.animClock / 0.095) % 2;
        const mKey: MedievalSpriteKey = gallopFrame === 0 ? 'mount_mounted_1' : 'mount_mounted_2';
        const mTex =
          (flashing
            ? this.registry.getMedievalFlashTexture(mKey)
            : this.registry.getMedievalTexture(mKey)) ?? this.registry.getTexture('hero_vanguard');

        hero.texture = mTex;
        // Foot-anchor both frames cleanly by constant 210px horse width so hooves never pop vertically!
        hero.anchor.set(0.5, 0.78);
        const baseScale = 108 / 210;
        const gallopBob = gallopFrame === 0 ? -3 : 0;
        const stretchX = player.dashActiveTimer > 0 ? 1.18 : 1.02;
        const stretchY = player.dashActiveTimer > 0 ? 0.86 : 0.99;

        hero.position.set(heroX, heroFootY + gallopBob);
        hero.scale.set(flipX * baseScale * stretchX, baseScale * stretchY);
        hero.rotation = player.vy * 0.00025 * flipX;
        hero.tint = 0xffffff;
      } else {
        // White Plate Knight on foot: `hero_knight_dash` during Dash, `hero_knight_idle` otherwise!
        const kKey: MedievalSpriteKey =
          player.dashActiveTimer > 0 ? 'hero_knight_dash' : 'hero_knight_idle';
        const kTex =
          (flashing
            ? this.registry.getMedievalFlashTexture(kKey)
            : this.registry.getMedievalTexture(kKey)) ?? this.registry.getTexture('hero_vanguard');

        hero.texture = kTex;
        hero.anchor.set(0.5, 0.72);
        const baseScale = (player.dashActiveTimer > 0 ? 76 : 72) / Math.max(1, kTex.height);
        let sx = flipX * baseScale;
        let sy = baseScale;

        if (player.dashActiveTimer > 0) {
          sx *= 1.18;
          sy *= 0.88;
        } else if (speed > 25 && stepBeat === 2) {
          sx *= 1.06;
          sy *= 0.94;
        }

        hero.position.set(heroX, heroFootY + runHop);
        hero.scale.set(sx, sy);
        hero.rotation = player.dashActiveTimer > 0 ? flipX * 0.08 : player.vx * 0.0004;
        // Subtle class specular trim while keeping White Paladin pure gleaming ivory (#FFFFFF)!
        hero.tint = flashing
          ? 0xffffff
          : player.classId === 'arc_smith'
            ? 0xdff5ff
            : player.classId === 'hex_broker'
              ? 0xf0e0ff
              : 0xffffff;
      }

      hero.zIndex = heroFootY;
      hero.alpha =
        player.invulnTimer > 0 && player.dashActiveTimer <= 0 && (stepBeat & 1) === 0 ? 0.55 : 1;

      // White Knight & Mounted Warhorse ALREADY hold their big white sword & big white shield!
      // Only show extra floating gear sockets when alternate blueprint gear is equipped on foot.
      const showAltWeapon = !isMounted && player.equippedGear.weapon !== 'arc_cleaver';
      const showAltOffhand =
        !isMounted &&
        player.equippedGear.offhand !== 'aegis_grimoire' &&
        player.equippedGear.offhand !== 'vortex_grimoire';

      weaponSp.visible = showAltWeapon;
      offhandSp.visible = showAltOffhand;

      if (showAltWeapon) {
        const weaponKey = this.registry.getGearKey(player.equippedGear.weapon) ?? 'gear_ricochet_repeater';
        if (weaponKey !== this.lastWeaponKey) {
          weaponSp.texture = this.registry.getTexture(weaponKey);
          this.lastWeaponKey = weaponKey;
        }
        weaponSp.position.set(
          heroX + Math.cos(player.aimAngle) * 20,
          heroY - 6 + Math.sin(player.aimAngle) * 14,
        );
        weaponSp.rotation = player.aimAngle;
        weaponSp.scale.set(1, facingLeft ? -1 : 1);
        weaponSp.zIndex = heroFootY + 1;
      }
      if (showAltOffhand) {
        const offhandKey = this.registry.getGearKey(player.equippedGear.offhand) ?? 'gear_vortex_lantern';
        if (offhandKey !== this.lastOffhandKey) {
          offhandSp.texture = this.registry.getTexture(offhandKey);
          this.lastOffhandKey = offhandKey;
        }
        const orbitBob = Math.sin(this.animClock * 4.5) * 3.5;
        offhandSp.position.set(
          heroX - Math.cos(player.aimAngle) * 20 + (facingLeft ? 10 : -10),
          heroY - 18 + orbitBob,
        );
        offhandSp.rotation = Math.sin(this.animClock * 3) * 0.14;
        offhandSp.zIndex = heroFootY + 1;
      }
      return;
    }

    // Procedural fallback hero rendering (when offline/headless)
    const mountLift = isMounted ? -8 : 0;
    const heroKey = this.registry.getHeroKey(player.classId);
    hero.texture = flashing
      ? this.registry.getFlashTexture(heroKey)
      : this.registry.getTexture(heroKey);
    hero.anchor.set(0.5, 0.5);
    let sx = flipX;
    let sy = 1;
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
    hero.zIndex = heroFootY;
    hero.alpha =
      player.invulnTimer > 0 && player.dashActiveTimer <= 0 && (stepBeat & 1) === 0 ? 0.55 : 1;

    weaponSp.visible = true;
    offhandSp.visible = true;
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
    weaponSp.position.set(
      heroX + Math.cos(player.aimAngle) * 16,
      heroY + mountLift + runHop + Math.sin(player.aimAngle) * 14 + 2,
    );
    weaponSp.rotation = player.aimAngle;
    weaponSp.scale.set(1, facingLeft ? -1 : 1);
    weaponSp.zIndex = heroFootY + 1;
    offhandSp.position.set(
      heroX - Math.cos(player.aimAngle) * 18 + (facingLeft ? 10 : -10),
      heroY + mountLift - 8 + Math.sin(this.animClock * 4.5) * 3.5,
    );
    offhandSp.zIndex = heroFootY + 1;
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

    let activeFriendly = 0;
    for (let i = 0; i < projs.length; i++) {
      const p = projs[i]!;
      if (p.active && p.friendly) activeFriendly++;
    }
    // Keep skills crisp & unmistakably visible while capping whiteout under extreme overlap
    const overlapFade =
      activeFriendly > 18
        ? Math.max(0.32, Math.min(0.96, 0.96 / Math.sqrt(activeFriendly / 18)))
        : 0.98;
    const friendlyAlphaCap = overlapFade * this.currentSettings.playerVfxOpacity;

    const useMedieval = this.registry.hasMedievalAtlas();
    const dangerOrbTex =
      this.registry.getMedievalTexture('vfx_danger_orb') ??
      this.registry.getTexture('proj_enemy_orb');
    const cleaveTex = this.registry.getMedievalTexture('vfx_cleave');
    const orbitalTex = this.registry.getMedievalTexture('vfx_orbitals');
    const lightningTex = this.registry.getMedievalTexture('vfx_lightning_burst');

    for (let i = 0; i < projs.length; i++) {
      const p = projs[i]!;
      if (!p.active) continue;

      const px = p.prevX + (p.x - p.prevX) * alpha;
      const py = p.prevY + (p.y - p.prevY) * alpha;
      if (px < viewMinX || px > viewMaxX || py < viewMinY || py > viewMaxY) continue;

      if (!p.friendly) {
        // LAYER 7 (ALWAYS TOP!): Blazing Sheet-6 `vfx_danger_orb` (white core + #FF1E6E + #0B0A14 ink!)
        const s = acquireSprite(this.enemyProjPool);
        s.texture = dangerOrbTex;
        s.anchor.set(0.55, 0.5);
        s.position.set(px, py);
        const sc = useMedieval
          ? Math.max(0.24, (p.radius * 4.2) / 210)
          : Math.max(0.75, (p.radius * 2.4) / 28);
        s.scale.set(sc, sc);
        s.rotation = p.angle;
        s.tint = 0xffffff;
        s.alpha = 1;
        continue;
      }

      // LAYER 6: Ultra-Visible Crisp Fast Player Skills!
      if (p.kind === 'cleave_arc') {
        if (cleaveTex) {
          const u = p.maxLife > 0 ? 1 - Math.max(0, Math.min(1, p.life / p.maxLife)) : 0;
          const pop = u < 0.35 ? 0.78 + (u / 0.35) * 0.5 : 1.28 - ((u - 0.35) / 0.65) * 0.12;
          const sc = Math.max(0.62, (p.radius * 2.1) / 210) * pop;
          const fade = (u < 0.58 ? 1 : (1 - u) / 0.42) * friendlyAlphaCap;
          const isFullSpin = (p.arcRadians ?? 1.8) >= Math.PI * 1.6;
          const sweepPasses = isFullSpin ? 2 : 1;

          for (let pass = 0; pass < sweepPasses; pass++) {
            const ang = p.angle + pass * Math.PI + (isFullSpin ? u * 2.2 : 0);
            const s = acquireSprite(this.friendlyProjPool);
            s.texture = cleaveTex;
            s.anchor.set(0.42, 0.5);
            s.position.set(
              px + Math.cos(ang) * (p.radius * 0.16),
              py + Math.sin(ang) * (p.radius * 0.16),
            );
            s.rotation = ang;
            s.scale.set(sc, sc * (((p.id + pass) & 1) === 0 ? 1 : -1));
            s.tint = p.isCrit ? COMIC_PALETTE.goldNum : 0xffffff;
            s.alpha = fade;
          }
        } else {
          this.drawCleaveArc(beams, p, px, py, friendlyAlphaCap);
        }
        continue;
      }

      if (p.kind === 'wave_slash' && cleaveTex) {
        const s = acquireSprite(this.friendlyProjPool);
        const sc = Math.max(0.58, (p.radius * 2.35) / 210);
        s.texture = cleaveTex;
        s.anchor.set(0.45, 0.5);
        s.position.set(px, py);
        s.rotation = p.angle;
        s.scale.set(sc * 1.12, sc);
        s.tint = p.isCrit ? COMIC_PALETTE.goldNum : 0xffffff;
        s.alpha = friendlyAlphaCap;
        continue;
      }

      if (p.kind === 'beam_spark') {
        // Reconstruct exact source -> target bolt vector from sim velocity & lifetime (AutoWeaponSystem)
        const elapsed = Math.max(0, p.maxLife - p.life);
        const originX = p.x - p.vx * elapsed;
        const originY = p.y - p.vy * elapsed;
        const spanX = p.vx * p.maxLife;
        const spanY = p.vy * p.maxLife;
        const boltLen = Math.max(68, Math.hypot(spanX, spanY));
        const endX = originX + spanX;
        const endY = originY + spanY;

        if (lightningTex) {
          // Crisp stretched Sheet-6 `vfx_lightning_burst` lightning bolt + golden 7-point starburst!
          const s = acquireSprite(this.friendlyProjPool);
          const u = p.maxLife > 0 ? 1 - Math.max(0, Math.min(1, p.life / p.maxLife)) : 0;
          s.texture = lightningTex;
          s.anchor.set(0.5, 0.5);
          s.position.set((originX + endX) * 0.5, (originY + endY) * 0.5);
          s.rotation = p.angle;
          s.scale.set(
            Math.max(0.45, boltLen / 172),
            Math.max(0.48, Math.min(0.92, boltLen / 185)) * (u < 0.35 ? 1.14 : 1.0),
          );
          s.tint = p.isCrit ? COMIC_PALETTE.goldNum : 0xffffff;
          s.alpha = (u < 0.55 ? 1 : (1 - u) / 0.45) * Math.min(1, friendlyAlphaCap * 1.05);
        } else {
          const col = hexToNumber(p.color, COMIC_PALETTE.cyanNum);
          const mx = (originX + endX) * 0.5 + (Math.random() - 0.5) * 18;
          const my = (originY + endY) * 0.5 + (Math.random() - 0.5) * 18;
          beams
            .moveTo(originX, originY)
            .lineTo(mx, my)
            .lineTo(endX, endY)
            .stroke({ width: 6.5, color: COMIC_PALETTE.inkNum, alpha: friendlyAlphaCap * 0.8, cap: 'round' });
          beams
            .moveTo(originX, originY)
            .lineTo(mx, my)
            .lineTo(endX, endY)
            .stroke({ width: 3.4, color: col, alpha: friendlyAlphaCap, cap: 'round' });
          beams
            .moveTo(originX, originY)
            .lineTo(mx, my)
            .lineTo(endX, endY)
            .stroke({ width: 1.5, color: COMIC_PALETTE.paperWhiteNum, alpha: friendlyAlphaCap });
        }
        continue;
      }

      if (p.kind === 'orbital' && orbitalTex) {
        // Blazing whirling white-gold fluted steel spinning blade crest (`vfx_orbitals`)!
        const s = acquireSprite(this.friendlyProjPool);
        s.texture = orbitalTex;
        s.anchor.set(0.5, 0.5);
        s.position.set(px, py);
        s.rotation = this.animClock * 13 + p.id;
        const sc = Math.max(0.32, (p.radius * 3.1) / 210);
        s.scale.set(sc, sc);
        s.tint = p.isCrit ? COMIC_PALETTE.goldNum : 0xffffff;
        s.alpha = friendlyAlphaCap;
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
      s.anchor.set(0.5, 0.5);
      s.position.set(px, py);
      s.rotation =
        p.kind === 'orbital' || p.kind === 'boomerang'
          ? this.animClock * 12 + p.id
          : p.angle;
      const sc =
        p.kind === 'wave_slash'
          ? Math.max(0.95, (p.radius * 2.2) / 56)
          : Math.max(1.05, (p.radius * 2.65) / Math.max(16, tex.height));
      s.scale.set(sc, sc);
      s.tint = p.isCrit ? COMIC_PALETTE.goldNum : hexToNumber(p.color, COMIC_PALETTE.cyanNum);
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
    this.clearMapPropSprites();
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
