import type { LevelMapDef, MapObstacle } from '@data/schemas';
import type { SimEvent } from '@engine/EventBus';
import {
  ISO_ELLIPSE_RX,
  ISO_ELLIPSE_RY,
  ISO_SCALE_X,
  ISO_SCALE_Y,
  isoDepth,
  isoToWorld,
  worldAngleToIsoAngle,
  worldDirToIsoDir,
  worldToIsoX,
  worldToIsoY,
} from '@engine/IsoProjection';
import type { TouchAimPreview } from '@input/types';
import { createDefaultSettings, type VisualSettings } from '@sim/meta/SaveSchema';
import type { BossState, EnemyState, ISimWorld, ProjectileState } from '@sim/types';
import { Application, Assets, Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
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
 * Main Spider-Verse PixiJS v8 WebGL2 Renderer for HEXVAULT (`v0.4.0-iso`).
 *
 * True **2:1 Dimetric Isometric** Medieval Undead Action Roguelike renderer (*Diablo / Hades /
 * Halls of Torment* angle) over pure orthogonal headless simulation coordinates:
 * - Dramatic 2:1 diamond meadow plateau with extruded rocky cliff faces over deep abyss
 * - Exact `isoDepth(wx, wy)` (`wx + wy`) painter's Y-sorting across Castle, Cottages, Oaks,
 *   Barricades, Well, Barrels, Undead Horde, Big Frankenstein, Mounted Warhorse & White Knight
 * - Exact `isoToWorld` inverse in `screenToWorld` for pixel-accurate aiming & targeting
 * - Honest 2:1 isometric ground telegraphs, ellipses, and cones with strict 7-layer Z-stack.
 */
export class PixiRenderer {
  private app: Application | null = null;
  private hostEl: HTMLElement | null = null;
  private readonly registry = new TextureRegistry();

  // Root containers
  private readonly worldContainer = new Container();
  private readonly screenOverlayContainer = new Container();

  // Strict 7-layer Z-stack inside worldContainer (all in 2:1 isometric coordinates)
  private readonly arenaLayer = new Graphics();
  private readonly lootBeamLayer = new Graphics();
  private readonly eliteAuraLayer = new Graphics();
  /** Unified 2.5D iso-depth sorted container sharing `hexvault_atlas.png` for single-batch sorting! */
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

  // Living Halls-of-Torment Campfire Sanctuary props & cached world labels (zero per-frame allocs!)
  private readonly campLabelContainer = new Container();
  private readonly campStationLabels: { kind: string; text: Text; baseY: number }[] = [];
  private campFireGraphics: Graphics | null = null;
  private campHorseSprite: Sprite | null = null;
  private campArmorySwordSprite: Sprite | null = null;
  private campArmoryShieldSprite: Sprite | null = null;

  // Smooth per-entity facing hysteresis (eliminates jitter on vertical movement; positive scale.x always!)
  private heroFacingLeft = false;
  private bossFacingLeft = false;
  private readonly enemyFacingLeft = new Uint8Array(2048);
  private readonly enemyFacingIds = new Int32Array(2048);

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

  // Isometric camera state (smooth 60 FPS + damped directional kick + responsive mobile zoom)
  private camX = worldToIsoX(1300, 1050);
  private camY = worldToIsoY(1300, 1050);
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
  private lastHeroWorldX = 1300;
  private lastHeroWorldY = 1050;
  private lastHeroIsoX = worldToIsoX(1300, 1050);
  private lastHeroIsoY = worldToIsoY(1300, 1050);
  private lastClassId = 'vanguard';
  private lastMounted = false;
  private mountSkidAccum = 0;
  private bossSparkAccum = 0;
  private cleaveFlip = false;
  private lastWeaponKey = '';
  private lastOffhandKey = '';
  private readonly isoScratch = { x: 0, y: 0 };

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
      backgroundColor: 0x09100c,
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

    // 1a. Boot-time procedural comic atlas (particles, XP diamonds, loot, shadows & offline fallback)
    buildProceduralComicAtlas(this.registry);

    // 1b. Load single packed 2x HiDPI Medieval Undead PNG atlas
    try {
      const loaded = await Assets.load<Texture>(ATLAS_URL);
      if (loaded && loaded.source) {
        loaded.source.scaleMode = 'linear';
        this.registry.registerMedievalAtlas(loaded.source);
      }
    } catch {
      // Offline/headless fallback stays cleanly on procedural comic atlas
    }

    // 2. Construct sub-renderers
    this.capeRenderer = new CapeRibbonRenderer(this.registry);
    this.telegraphRenderer = new TelegraphRenderer();
    this.particleLayer = new ParticleLayer(this.registry);
    this.hudRenderer = new DiegeticHudRenderer();
    this.postController = new ComicPostController();
    this.postController.resize(initWidth, initHeight);

    // 3. Unified 2.5D iso-depth sorted layer (all sprites share hexvault_atlas.png -> minimal draw calls!)
    this.ySortedLayer.sortableChildren = true;
    this.fodderPool = createSpritePool(340, this.ySortedLayer);
    this.elitePool = createSpritePool(40, this.ySortedLayer);
    this.interactablePool = createSpritePool(24, this.ySortedLayer);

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
    // Layer 1: 2:1 Diamond Meadow Plateau, Extruded Cliff Faces, Cobblestone Roads & Fading Decals
    this.worldContainer.addChild(this.arenaLayer);
    this.worldContainer.addChild(this.particleLayer.groundDecalContainer);

    // Layer 2: 2:1 Isometric Ground Telegraphs, Hazards, Extraction Pad, Risk Shrine & Boss Ring
    this.worldContainer.addChild(this.telegraphRenderer.groundLayer);

    // Layer 3: XP Gems & Extraction Loot (strictly BELOW enemies and bullets)
    this.worldContainer.addChild(this.lootBeamLayer);
    this.worldContainer.addChild(this.xpPool.container);
    this.worldContainer.addChild(this.lootPool.container);

    // Layer 4a: Grounded Shadows, Elite/Boss Auras, Hero Iso Foot-Ring & Chromatic Dash Ghosts
    this.worldContainer.addChild(this.shadowPool.container);
    this.worldContainer.addChild(this.heroShadowSprite);
    this.worldContainer.addChild(this.bossShadowSprite);
    this.worldContainer.addChild(this.eliteAuraLayer);
    this.worldContainer.addChild(this.hudRenderer.footRingLayer);
    this.worldContainer.addChild(this.capeRenderer.ghostContainer);

    // Layer 4b-5: 2.5D Iso-Depth Sorted Castle, Cottages, Oaks, Barricades, Well, Barrels, Undead, Boss & Hero!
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
    this.worldContainer.addChild(this.campLabelContainer);
    this.worldContainer.addChild(this.hudRenderer.worldOverlayContainer);

    // Screen-Space Overlays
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
    this.clearCampDecor();
  }

  private clearCampDecor(): void {
    if (this.campFireGraphics) {
      this.ySortedLayer.removeChild(this.campFireGraphics);
      this.campFireGraphics.destroy();
      this.campFireGraphics = null;
    }
    if (this.campHorseSprite) {
      this.ySortedLayer.removeChild(this.campHorseSprite);
      this.campHorseSprite.destroy();
      this.campHorseSprite = null;
    }
    if (this.campArmorySwordSprite) {
      this.ySortedLayer.removeChild(this.campArmorySwordSprite);
      this.campArmorySwordSprite.destroy();
      this.campArmorySwordSprite = null;
    }
    if (this.campArmoryShieldSprite) {
      this.ySortedLayer.removeChild(this.campArmoryShieldSprite);
      this.campArmoryShieldSprite.destroy();
      this.campArmoryShieldSprite = null;
    }
    for (let i = 0; i < this.campStationLabels.length; i++) {
      const item = this.campStationLabels[i]!;
      this.campLabelContainer.removeChild(item.text);
      item.text.destroy();
    }
    this.campStationLabels.length = 0;
  }

  /**
   * Projects the arena footprint into a dramatic **2:1 Dimetric Isometric Diamond Plateau**
   * with extruded front rocky cliff faces, crisp 2:1 meadow grid, projected cobblestone
   * crossroads, elliptical Runic Rift Plaza, and `isoDepth`-sorted 2.5D medieval props!
   */
  setMap(map: LevelMapDef): void {
    this.currentMapId = map.id;
    this.clearMapPropSprites();

    const g = this.arenaLayer;
    g.clear();

    const W = map.width;
    const H = map.height;
    const inset = map.perimeterInset;
    const useMedieval = this.registry.hasMedievalAtlas();

    const x0 = inset;
    const y0 = inset;
    const x1 = W - inset;
    const y1 = H - inset;

    // 4 Diamond Vertices of the Walkable Plateau
    const nx = worldToIsoX(x0, y0);
    const ny = worldToIsoY(x0, y0);
    const ex = worldToIsoX(x1, y0);
    const ey = worldToIsoY(x1, y0);
    const sx = worldToIsoX(x1, y1);
    const sy = worldToIsoY(x1, y1);
    const wx = worldToIsoX(x0, y1);
    const wy = worldToIsoY(x0, y1);

    // 1. Deep Forest Abyss Backdrop (#09100C) + subtle diagonal comic hatch lines
    const abyssPadX = 1100;
    const abyssPadY = 900;
    const bgMinX = wx - abyssPadX;
    const bgMaxX = ex + abyssPadX;
    const bgMinY = ny - abyssPadY;
    const bgMaxY = sy + abyssPadY;

    g.rect(bgMinX, bgMinY, bgMaxX - bgMinX, bgMaxY - bgMinY).fill({
      color: 0x09100c,
    });

    const hatchStep = 56;
    const bgH = bgMaxY - bgMinY;
    for (let hx = bgMinX; hx < bgMaxX + bgH; hx += hatchStep) {
      g.moveTo(hx, bgMinY)
        .lineTo(hx - bgH * 0.65, bgMaxY)
        .stroke({ width: 2, color: 0x111d16, alpha: 0.72 });
    }

    // 2. Bold 2.5D Extruded Rocky Cliff Walls (+38px drop along SW & SE front diamond edges!)
    const cliffDrop = 38;
    // Drop shadow pool beneath the floating cliff plateau
    g.poly(
      [wx - 14, wy + cliffDrop + 12, sx, sy + cliffDrop + 18, ex + 14, ey + cliffDrop + 12, sx, sy + 4],
      true,
    ).fill({ color: 0x040705, alpha: 0.65 });

    // South-West sunlit cliff face (W -> S)
    g.poly([wx, wy, sx, sy, sx, sy + cliffDrop, wx, wy + cliffDrop], true)
      .fill({ color: 0x0d1711 })
      .stroke({ width: 4, color: COMIC_PALETTE.inkNum, join: 'round' });

    // South-East deep-shadow cliff face (S -> E)
    g.poly([sx, sy, ex, ey, ex, ey + cliffDrop, sx, sy + cliffDrop], true)
      .fill({ color: 0x0a120d })
      .stroke({ width: 4, color: COMIC_PALETTE.inkNum, join: 'round' });

    // Hand-inked vertical rock strata fissures along both cliff walls
    const cliffTicks = 28;
    for (let i = 1; i < cliffTicks; i++) {
      const t = i / cliffTicks;
      // SW cliff hatch
      const swx = wx + (sx - wx) * t;
      const swy = wy + (sy - wy) * t;
      g.moveTo(swx, swy + 3)
        .lineTo(swx, swy + cliffDrop - 3)
        .stroke({ width: i % 3 === 0 ? 2.4 : 1.4, color: 0x182b20, alpha: 0.68 });
      // SE cliff hatch
      const sex = sx + (ex - sx) * t;
      const sey = sy + (ey - sy) * t;
      g.moveTo(sex, sey + 3)
        .lineTo(sex, sey + cliffDrop - 3)
        .stroke({ width: i % 3 === 0 ? 2.4 : 1.4, color: 0x122118, alpha: 0.65 });
    }

    // 3. Walkable 2:1 Diamond Moonlit Meadow Top Slab (#16241B)
    g.poly([nx, ny, ex, ey, sx, sy, wx, wy], true)
      .fill({ color: COMIC_PALETTE.meadowBaseNum })
      .stroke({ width: 4.5, color: COMIC_PALETTE.inkNum, join: 'round' });

    // 4. Projected Isometric Named Zone Meadow Pads (<7% luminance contrast)
    for (let i = 0; i < map.zones.length; i++) {
      const z = map.zones[i]!;
      const zoneTone = i % 2 === 0 ? COMIC_PALETTE.meadowZoneNum : 0x18281e;
      const zx0 = Math.max(x0 + 8, z.x);
      const zy0 = Math.max(y0 + 8, z.y);
      const zx1 = Math.min(x1 - 8, z.x + z.width);
      const zy1 = Math.min(y1 - 8, z.y + z.height);
      g.poly(
        [
          worldToIsoX(zx0, zy0),
          worldToIsoY(zx0, zy0),
          worldToIsoX(zx1, zy0),
          worldToIsoY(zx1, zy0),
          worldToIsoX(zx1, zy1),
          worldToIsoY(zx1, zy1),
          worldToIsoX(zx0, zy1),
          worldToIsoY(zx0, zy1),
        ],
        true,
      ).fill({ color: zoneTone, alpha: 0.5 });
    }

    // 5. Crisp Subtle 2:1 Diamond Meadow Tile Grid (160u world squares, <7% contrast)
    const gridStep = 160;
    for (let gx = x0 + gridStep; gx < x1; gx += gridStep) {
      g.moveTo(worldToIsoX(gx, y0), worldToIsoY(gx, y0))
        .lineTo(worldToIsoX(gx, y1), worldToIsoY(gx, y1))
        .stroke({ width: 1.4, color: 0x203528, alpha: 0.48 });
    }
    for (let gy = y0 + gridStep; gy < y1; gy += gridStep) {
      g.moveTo(worldToIsoX(x0, gy), worldToIsoY(x0, gy))
        .lineTo(worldToIsoX(x1, gy), worldToIsoY(x1, gy))
        .stroke({ width: 1.4, color: 0x203528, alpha: 0.48 });
    }

    // 6. Projected Isometric Cobblestone Roads (Camp Sanctuary paths vs Ashwood Citadel crossroads)
    const cx = map.playerSpawn.x;
    const cy = map.playerSpawn.y;
    const castleObs = map.obstacles.find((o) => o.propSprite === 'prop_castle');

    if (map.isCamp) {
      const fireX = 700;
      const fireY = 580;
      const northTargetX = castleObs ? castleObs.x : 700;
      const northTargetY = castleObs ? castleObs.y + (castleObs.height ?? 120) * 0.72 : 345;
      // Cozy cobblestone sanctuary paths radiating from central Campfire to all 4 stations
      this.drawIsoCobblestoneRoad(g, fireX, fireY, northTargetX, northTargetY, 96);
      this.drawIsoCobblestoneRoad(g, fireX, fireY, 430, 610, 72);
      this.drawIsoCobblestoneRoad(g, fireX, fireY, 975, 570, 72);
      this.drawIsoCobblestoneRoad(g, fireX, fireY, 460, 860, 64);

      // Cozy Campfire Hearth Stone Ring
      const ifx = worldToIsoX(fireX, fireY);
      const ify = worldToIsoY(fireX, fireY);
      const hrx = 148 * ISO_ELLIPSE_RX;
      const hry = 148 * ISO_ELLIPSE_RY;
      g.ellipse(ifx, ify, hrx, hry)
        .fill({ color: COMIC_PALETTE.cobbleBaseNum, alpha: 0.78 })
        .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum, alpha: 0.78 });
      g.ellipse(ifx, ify, hrx - 8, hry - 4).stroke({
        width: 2,
        color: COMIC_PALETTE.cobbleRimNum,
        alpha: 0.58,
      });

      this.drawIsoMeadowFoliage(g, x0, y0, x1, y1, fireX, fireY);
    } else {
      const northTargetX = castleObs ? castleObs.x : cx;
      const northTargetY = castleObs ? castleObs.y + (castleObs.height ?? 180) * 0.55 : y0 + 240;

      this.drawIsoCobblestoneRoad(g, cx, cy, northTargetX, northTargetY, 108);
      this.drawIsoCobblestoneRoad(g, cx, cy, x0 + 240, cy, 86);
      this.drawIsoCobblestoneRoad(g, cx, cy, x1 - 240, cy, 82);
      this.drawIsoCobblestoneRoad(g, cx, cy, cx, y1 - 220, 86);

      // Central 2:1 Elliptical Runic Stone Rift Plaza
      const icx = worldToIsoX(cx, cy);
      const icy = worldToIsoY(cx, cy);
      const prx = 205 * ISO_ELLIPSE_RX;
      const pry = 205 * ISO_ELLIPSE_RY;
      g.ellipse(icx, icy, prx, pry)
        .fill({ color: COMIC_PALETTE.cobbleBaseNum, alpha: 0.92 })
        .stroke({ width: 4, color: COMIC_PALETTE.inkNum, alpha: 0.85 });
      g.ellipse(icx, icy, prx - 9, pry - 5).stroke({
        width: 2.4,
        color: COMIC_PALETTE.cobbleRimNum,
        alpha: 0.72,
      });
      g.ellipse(icx, icy, 146 * ISO_ELLIPSE_RX, 146 * ISO_ELLIPSE_RY).stroke({
        width: 2,
        color: COMIC_PALETTE.cobbleRimNum,
        alpha: 0.48,
      });
      for (let s = 0; s < 16; s++) {
        const a = (s * Math.PI) / 8;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        g.moveTo(worldToIsoX(cx + cos * 148, cy + sin * 148), worldToIsoY(cx + cos * 148, cy + sin * 148))
          .lineTo(worldToIsoX(cx + cos * 200, cy + sin * 200), worldToIsoY(cx + cos * 200, cy + sin * 200))
          .stroke({ width: 2, color: COMIC_PALETTE.inkNum, alpha: 0.42 });
      }

      // 7. Isometric Stylized Grass Tufts & Tiny Wildflowers
      this.drawIsoMeadowFoliage(g, x0, y0, x1, y1, cx, cy);
    }

    // Inner diamond perimeter rim
    const padIn = 12;
    g.poly(
      [
        worldToIsoX(x0 + padIn, y0 + padIn),
        worldToIsoY(x0 + padIn, y0 + padIn),
        worldToIsoX(x1 - padIn, y0 + padIn),
        worldToIsoY(x1 - padIn, y0 + padIn),
        worldToIsoX(x1 - padIn, y1 - padIn),
        worldToIsoY(x1 - padIn, y1 - padIn),
        worldToIsoX(x0 + padIn, y1 - padIn),
        worldToIsoY(x0 + padIn, y1 - padIn),
      ],
      true,
    ).stroke({ width: 2.5, color: COMIC_PALETTE.meadowTuftNum, alpha: 0.78 });

    // 8. 2.5D Isometric Props (Castle Keep, Cottages, Darkwood Oaks, Vault Barricades)
    for (let i = 0; i < map.obstacles.length; i++) {
      const obs = map.obstacles[i]!;
      if (useMedieval) {
        this.placeIsoMedievalObstacleProp(g, obs);
      } else {
        this.drawIsoProceduralObstacle(g, obs);
      }
    }

    // 9. Static 2.5D Wishing-Well on RISK_SHRINE (Ashwood Citadel)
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
          sp.position.set(worldToIsoX(item.x, item.y), worldToIsoY(item.x, item.y) + 6);
          sp.zIndex = isoDepth(item.x, item.y);
          this.ySortedLayer.addChild(sp);
          this.mapPropSprites.push(sp);
        }
      }
    }

    // 10. Living Halls-of-Torment Campfire Sanctuary props & station labels (created ONCE per Camp load!)
    if (map.isCamp) {
      this.buildCampSanctuaryProps(g, map, useMedieval);
    }
  }

  private buildCampSanctuaryProps(ground: Graphics, map: LevelMapDef, useMedieval: boolean): void {
    // a. Central Crackling Campfire at (700, 580) — depth-sorted inside ySortedLayer!
    const fireG = new Graphics();
    fireG.zIndex = isoDepth(700, 580);
    this.ySortedLayer.addChild(fireG);
    this.campFireGraphics = fireG;

    // b. East Stables Live Breathing Armored Warhorse at (1035, 515) facing left toward Campfire
    const hIx = worldToIsoX(1035, 515);
    const hIy = worldToIsoY(1035, 515);
    ground
      .ellipse(hIx + 4, hIy + 5, 48 * ISO_ELLIPSE_RX, 48 * ISO_ELLIPSE_RY)
      .fill({ color: 0x070d09, alpha: 0.52 });
    if (useMedieval) {
      const horseTex = this.registry.getMedievalTexture('mount_horse_1', true);
      if (horseTex) {
        const sp = new Sprite(horseTex);
        sp.anchor.set(0.5, 0.76);
        const sc = 102 / 186;
        sp.scale.set(sc, sc);
        sp.position.set(hIx, hIy + 8);
        sp.zIndex = isoDepth(1035, 515);
        this.ySortedLayer.addChild(sp);
        this.campHorseSprite = sp;
      }
    }

    // c. West Armory Weapon & Shield Display Rack at (405, 575)
    const aIx = worldToIsoX(405, 575);
    const aIy = worldToIsoY(405, 575);
    ground
      .ellipse(aIx + 2, aIy + 4, 28 * ISO_ELLIPSE_RX, 28 * ISO_ELLIPSE_RY)
      .fill({ color: 0x070d09, alpha: 0.5 });
    if (useMedieval) {
      const shieldTex = this.registry.getMedievalTexture('offhand_shield');
      const swordTex = this.registry.getMedievalTexture('weapon_greatsword');
      if (shieldTex) {
        const sh = new Sprite(shieldTex);
        sh.anchor.set(0.5, 0.8);
        const sc = 46 / Math.max(1, shieldTex.height);
        sh.scale.set(sc, sc);
        sh.position.set(aIx - 14, aIy + 4);
        sh.rotation = -0.14;
        sh.zIndex = isoDepth(405, 575);
        this.ySortedLayer.addChild(sh);
        this.campArmoryShieldSprite = sh;
      }
      if (swordTex) {
        const sw = new Sprite(swordTex);
        sw.anchor.set(0.22, 0.5);
        const sc = 56 / Math.max(1, swordTex.width);
        sw.scale.set(sc, sc);
        sw.position.set(aIx + 14, aIy + 4);
        sw.rotation = -Math.PI * 0.42;
        sw.zIndex = isoDepth(405, 575) + 1;
        this.ySortedLayer.addChild(sw);
        this.campArmorySwordSprite = sw;
      }
    }

    // d. Station props (e.g., Deeds `prop_well`) + Cached Floating World Station Labels (zero runtime GC!)
    const stations = map.campStations ?? [];
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i]!;
      const stIx = worldToIsoX(st.x, st.y);
      const stIy = worldToIsoY(st.x, st.y);

      if (useMedieval && st.propSprite && this.registry.isMedievalSpriteKey(st.propSprite)) {
        const pTex = this.registry.getMedievalTexture(st.propSprite);
        if (pTex) {
          ground
            .ellipse(stIx + 4, stIy + 5, 42 * ISO_ELLIPSE_RX, 42 * ISO_ELLIPSE_RY)
            .fill({ color: 0x070d09, alpha: 0.48 });
          const sp = new Sprite(pTex);
          sp.anchor.set(0.5, 0.72);
          const sc = 102 / Math.max(1, pTex.height);
          sp.scale.set(sc, sc);
          sp.position.set(stIx, stIy + 6);
          sp.zIndex = isoDepth(st.x, st.y);
          this.ySortedLayer.addChild(sp);
          this.mapPropSprites.push(sp);
        }
      }

      const displayLabel = st.kind === 'raid_gate' ? `⚔ ${st.label}` : st.label;
      const baseY = st.kind === 'raid_gate' ? stIy - 56 : st.propSprite ? stIy - 68 : stIy - 44;
      const txt = new Text({
        text: displayLabel,
        style: {
          fontFamily: 'Impact, "Arial Black", system-ui, sans-serif',
          fontSize: st.kind === 'raid_gate' ? 16 : 13,
          fontWeight: '900',
          fill: st.accentColor,
          stroke: { color: COMIC_PALETTE.ink, width: 4.5, join: 'round' },
          dropShadow: {
            color: COMIC_PALETTE.ink,
            alpha: 0.9,
            blur: 0,
            distance: 3,
            angle: Math.PI / 4,
          },
          letterSpacing: 1.0,
        },
      });
      txt.anchor.set(0.5, 0.5);
      txt.position.set(stIx, baseY);
      this.campLabelContainer.addChild(txt);
      this.campStationLabels.push({ kind: st.kind, text: txt, baseY });
    }
  }

  private updateCampSanctuaryVisuals(world: ISimWorld): void {
    // 1. Central Crackling Campfire at (700, 580)
    const fireG = this.campFireGraphics;
    if (fireG) {
      fireG.clear();
      const ix = worldToIsoX(700, 580);
      const iy = worldToIsoY(700, 580);
      const stepFrame = Math.floor(this.animClock * 14);
      const flicker = Math.sin(this.animClock * 17) * 3.5 + ((stepFrame & 1) === 0 ? 2 : -1);

      // Ash bed
      fireG.ellipse(ix, iy + 2, 24, 13).fill({ color: 0x0b0a14, alpha: 0.85 });

      // 8 cobblestone hearth stones forming a crisp 2:1 fire-ring
      for (let s = 0; s < 8; s++) {
        const a = (s * Math.PI) / 4 + 0.2;
        const sx = ix + Math.cos(a) * 23;
        const sy = iy + Math.sin(a) * 12;
        fireG
          .ellipse(sx, sy, 6.2, 4.4)
          .fill({ color: s % 2 === 0 ? 0x3b4254 : 0x2c3140 })
          .stroke({ width: 2.2, color: COMIC_PALETTE.inkNum });
      }

      // Crossed charred firewood logs
      fireG
        .moveTo(ix - 15, iy + 5)
        .lineTo(ix + 14, iy - 4)
        .stroke({ width: 7.5, color: COMIC_PALETTE.inkNum, cap: 'round' });
      fireG
        .moveTo(ix - 15, iy + 5)
        .lineTo(ix + 14, iy - 4)
        .stroke({ width: 4.5, color: 0x4b2e1e, cap: 'round' });
      fireG
        .moveTo(ix + 14, iy + 5)
        .lineTo(ix - 14, iy - 4)
        .stroke({ width: 7.5, color: COMIC_PALETTE.inkNum, cap: 'round' });
      fireG
        .moveTo(ix + 14, iy + 5)
        .lineTo(ix - 14, iy - 4)
        .stroke({ width: 4.5, color: 0x5c3824, cap: 'round' });

      // Outer crimson-orange Spider-Verse comic flame tongue
      const hOuter = 30 + flicker;
      const sway = Math.sin(this.animClock * 11) * 4;
      fireG
        .poly(
          [
            ix - 13,
            iy + 1,
            ix - 9,
            iy - hOuter * 0.58,
            ix + sway * 0.6,
            iy - hOuter,
            ix + 10,
            iy - hOuter * 0.52,
            ix + 13,
            iy + 1,
          ],
          true,
        )
        .fill({ color: 0xff4d1a })
        .stroke({ width: 2.8, color: COMIC_PALETTE.inkNum, join: 'round' });

      // Mid Solar-Gold flame tongue
      const hMid = 21 + flicker * 0.7;
      fireG
        .poly(
          [
            ix - 8,
            iy + 1,
            ix - 5,
            iy - hMid * 0.6,
            ix - sway * 0.5,
            iy - hMid,
            ix + 6,
            iy - hMid * 0.55,
            ix + 8,
            iy + 1,
          ],
          true,
        )
        .fill({ color: COMIC_PALETTE.goldNum });

      // White-hot inner fire core
      fireG.ellipse(ix, iy - 5, 4.5, 6.5).fill({ color: 0xfffdf0 });

      // 5 rising glowing ember sparks
      for (let e = 0; e < 5; e++) {
        const phase = (this.animClock * 0.75 + e * 0.21) % 1;
        const ex = ix + Math.sin(phase * 7 + e * 2.1) * (9 + phase * 8);
        const ey = iy - 16 - phase * 42;
        const r = (1 - phase) * 2.6;
        if (r > 0.4) {
          fireG.circle(ex, ey, r).fill({
            color: e % 2 === 0 ? COMIC_PALETTE.goldNum : 0xff7a00,
            alpha: (1 - phase) * 0.9,
          });
        }
      }
    }

    // 2. East Stables Live Breathing White Armored Warhorse (positive scale.x > 0, true left sprite!)
    if (this.campHorseSprite) {
      const idleToggle = Math.floor(this.animClock / 0.65) % 2;
      const hKey: MedievalSpriteKey = idleToggle === 0 ? 'mount_horse_1' : 'mount_horse_2';
      const hTex = this.registry.getMedievalTexture(hKey, true);
      if (hTex) this.campHorseSprite.texture = hTex;
      const breath = 1 + Math.sin(this.animClock * 2.8) * 0.025;
      const baseSc = 102 / 186;
      this.campHorseSprite.scale.set(baseSc, baseSc * breath);
    }

    // 3. Subtle hover/active emphasis on cached world station labels
    for (let i = 0; i < this.campStationLabels.length; i++) {
      const item = this.campStationLabels[i]!;
      const isActive = world.activeCampStation === item.kind;
      const bob = Math.sin(this.animClock * 3.2 + i) * 2.2;
      item.text.y = item.baseY + bob - (isActive ? 5 : 0);
      const sc = isActive ? 1.14 : 1.0;
      item.text.scale.set(sc, sc);
      item.text.alpha = isActive ? 1.0 : 0.88;
    }
  }

  private drawIsoCobblestoneRoad(
    g: Graphics,
    wx0: number,
    wy0: number,
    wx1: number,
    wy1: number,
    worldWidth: number,
  ): void {
    const dx = wx1 - wx0;
    const dy = wy1 - wy0;
    const len = Math.hypot(dx, dy);
    if (len < 30) return;

    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const halfW = worldWidth * 0.5;

    const p0x = wx0 + nx * halfW;
    const p0y = wy0 + ny * halfW;
    const p1x = wx1 + nx * halfW;
    const p1y = wy1 + ny * halfW;
    const p2x = wx1 - nx * halfW;
    const p2y = wy1 - ny * halfW;
    const p3x = wx0 - nx * halfW;
    const p3y = wy0 - ny * halfW;

    g.poly(
      [
        worldToIsoX(p0x, p0y),
        worldToIsoY(p0x, p0y),
        worldToIsoX(p1x, p1y),
        worldToIsoY(p1x, p1y),
        worldToIsoX(p2x, p2y),
        worldToIsoY(p2x, p2y),
        worldToIsoX(p3x, p3y),
        worldToIsoY(p3x, p3y),
      ],
      true,
    )
      .fill({ color: COMIC_PALETTE.cobbleBaseNum, alpha: 0.88 })
      .stroke({ width: 4, color: COMIC_PALETTE.inkNum, alpha: 0.7, join: 'round' });

    // Center bevel highlight strip
    const innerW = halfW * 0.62;
    g.poly(
      [
        worldToIsoX(wx0 + nx * innerW, wy0 + ny * innerW),
        worldToIsoY(wx0 + nx * innerW, wy0 + ny * innerW),
        worldToIsoX(wx1 + nx * innerW, wy1 + ny * innerW),
        worldToIsoY(wx1 + nx * innerW, wy1 + ny * innerW),
        worldToIsoX(wx1 - nx * innerW, wy1 - ny * innerW),
        worldToIsoY(wx1 - nx * innerW, wy1 - ny * innerW),
        worldToIsoX(wx0 - nx * innerW, wy0 - ny * innerW),
        worldToIsoY(wx0 - nx * innerW, wy0 - ny * innerW),
      ],
      true,
    ).fill({ color: COMIC_PALETTE.cobbleRimNum, alpha: 0.22 });

    // Transverse diamond flagstone seams
    const seamW = halfW * 0.88;
    for (let d = 52; d < len - 32; d += 52) {
      const mx = wx0 + ux * d;
      const my = wy0 + uy * d;
      g.moveTo(worldToIsoX(mx - nx * seamW, my - ny * seamW), worldToIsoY(mx - nx * seamW, my - ny * seamW))
        .lineTo(worldToIsoX(mx + nx * seamW, my + ny * seamW), worldToIsoY(mx + nx * seamW, my + ny * seamW))
        .stroke({ width: 1.6, color: COMIC_PALETTE.inkNum, alpha: 0.36 });
    }
  }

  private drawIsoMeadowFoliage(
    g: Graphics,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    cx: number,
    cy: number,
  ): void {
    const step = 140;
    for (let y = y0 + 75; y < y1 - 65; y += step) {
      for (let x = x0 + 75; x < x1 - 65; x += step) {
        const r1 = hash2D(x, y);
        const r2 = hash2D(x + 31, y - 17);
        const gx = x + (r1 - 0.5) * 80;
        const gy = y + (r2 - 0.5) * 80;

        if (Math.hypot(gx - cx, gy - cy) < 235) continue;
        if (Math.abs(gx - cx) < 68 || Math.abs(gy - cy) < 64) continue;

        const ix = worldToIsoX(gx, gy);
        const iy = worldToIsoY(gx, gy);

        g.moveTo(ix - 7, iy)
          .lineTo(ix - 11, iy - 8)
          .moveTo(ix, iy)
          .lineTo(ix + 1, iy - 11)
          .moveTo(ix + 7, iy)
          .lineTo(ix + 12, iy - 7)
          .stroke({ width: 2, color: COMIC_PALETTE.meadowTuftNum, alpha: 0.85, cap: 'round' });

        if (r1 > 0.82) {
          g.circle(ix + 13, iy - 3, 2.2).fill({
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

  private placeIsoMedievalObstacleProp(ground: Graphics, obs: MapObstacle): void {
    const key = this.resolveObstaclePropKey(obs);
    const tex = this.registry.getMedievalTexture(key);
    if (!tex) {
      this.drawIsoProceduralObstacle(ground, obs);
      return;
    }

    const rSeed = hash2D(obs.x * 0.13, obs.y * 0.17);
    const ix = worldToIsoX(obs.x, obs.y);
    const iy = worldToIsoY(obs.x, obs.y);

    if (key === 'prop_castle') {
      const w = obs.width ?? 260;
      const h = obs.height ?? 180;
      const hw = w * 0.62;
      const hh = h * 0.62;

      // Isometric cobblestone courtyard diamond beneath Castle Keep
      ground
        .poly(
          [
            worldToIsoX(obs.x - hw, obs.y - hh),
            worldToIsoY(obs.x - hw, obs.y - hh),
            worldToIsoX(obs.x + hw, obs.y - hh),
            worldToIsoY(obs.x + hw, obs.y - hh),
            worldToIsoX(obs.x + hw, obs.y + hh),
            worldToIsoY(obs.x + hw, obs.y + hh),
            worldToIsoX(obs.x - hw, obs.y + hh),
            worldToIsoY(obs.x - hw, obs.y + hh),
          ],
          true,
        )
        .fill({ color: COMIC_PALETTE.cobbleBaseNum, alpha: 0.68 })
        .stroke({ width: 3, color: COMIC_PALETTE.inkNum, alpha: 0.62 });

      // Grounded 2:1 elliptical drop shadow
      const shR = Math.max(w, h) * 0.6;
      ground
        .ellipse(ix + 10, iy + 8, shR * ISO_ELLIPSE_RX, shR * ISO_ELLIPSE_RY)
        .fill({ color: 0x070d09, alpha: 0.56 });

      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 0.74);
      const targetW = Math.max(w * 1.32, 340);
      const sc = targetW / Math.max(1, tex.width);
      sp.scale.set(sc, sc);
      sp.position.set(ix, iy + 18);
      sp.zIndex = isoDepth(obs.x, obs.y);
      this.ySortedLayer.addChild(sp);
      this.mapPropSprites.push(sp);
      return;
    }

    if (key === 'prop_cottage') {
      const w = obs.width ?? 120;
      const h = obs.height ?? 95;
      const shR = Math.max(w, h) * 0.62;

      ground
        .ellipse(ix + 8, iy + 6, shR * ISO_ELLIPSE_RX, shR * ISO_ELLIPSE_RY)
        .fill({ color: 0x070d09, alpha: 0.52 });

      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 0.76);
      const targetH = Math.max(168, Math.min(198, Math.max(w, h) * 1.48));
      const sc = targetH / Math.max(1, tex.height);
      const flip = rSeed > 0.55 ? -1 : 1;
      sp.scale.set(flip * sc, sc);
      sp.position.set(ix, iy + 12);
      sp.zIndex = isoDepth(obs.x, obs.y);
      this.ySortedLayer.addChild(sp);
      this.mapPropSprites.push(sp);
      return;
    }

    if (key === 'prop_tree') {
      const r = obs.radius ?? Math.max(obs.width ?? 88, obs.height ?? 88) * 0.5;

      ground
        .ellipse(ix + 8, iy + 6, r * 1.25 * ISO_ELLIPSE_RX, r * 1.25 * ISO_ELLIPSE_RY)
        .fill({ color: 0x070d09, alpha: 0.5 });

      const sp = new Sprite(tex);
      sp.anchor.set(0.5, 0.78);
      const targetH = (166 + rSeed * 26) * (r / 48);
      const clampedH = Math.max(156, Math.min(198, targetH));
      const sc = clampedH / Math.max(1, tex.height);
      const flip = rSeed > 0.5 ? -1 : 1;
      sp.scale.set(flip * sc, sc);
      sp.position.set(ix, iy + 10);
      sp.zIndex = isoDepth(obs.x, obs.y);
      this.ySortedLayer.addChild(sp);
      this.mapPropSprites.push(sp);
      return;
    }

    // prop_barricade (LOW_BARRIER dash-vaultable shortcut projected cleanly along isometric axis!)
    const w = obs.width ?? 170;
    const h = obs.height ?? 38;
    const hw = w * 0.5;
    const hh = h * 0.5;
    const horizontalWorld = w >= h;

    // Grounded isometric footprint shadow
    ground
      .poly(
        [
          worldToIsoX(obs.x - hw, obs.y - hh),
          worldToIsoY(obs.x - hw, obs.y - hh) + 5,
          worldToIsoX(obs.x + hw, obs.y - hh),
          worldToIsoY(obs.x + hw, obs.y - hh) + 5,
          worldToIsoX(obs.x + hw, obs.y + hh),
          worldToIsoY(obs.x + hw, obs.y + hh) + 5,
          worldToIsoX(obs.x - hw, obs.y + hh),
          worldToIsoY(obs.x - hw, obs.y + hh) + 5,
        ],
        true,
      )
      .fill({ color: 0x070d09, alpha: 0.45 });

    // Glowing electric-cyan (#00F0FF) dashed vault ticks along the exact isometric base edge
    const majorLen = horizontalWorld ? w : h;
    const dashCount = Math.max(3, Math.floor(majorLen / 34));
    for (let d = 0; d < dashCount; d++) {
      const t0 = (d + 0.16) / dashCount - 0.5;
      const t1 = (d + 0.7) / dashCount - 0.5;
      const ax = horizontalWorld ? obs.x + w * t0 : obs.x + hw + 6;
      const ay = horizontalWorld ? obs.y + hh + 6 : obs.y + h * t0;
      const bx = horizontalWorld ? obs.x + w * t1 : obs.x + hw + 6;
      const by = horizontalWorld ? obs.y + hh + 6 : obs.y + h * t1;
      ground
        .moveTo(worldToIsoX(ax, ay), worldToIsoY(ax, ay))
        .lineTo(worldToIsoX(bx, by), worldToIsoY(bx, by))
        .stroke({ width: 3, color: COMIC_PALETTE.cyanNum, alpha: 0.82, cap: 'round' });
    }

    // `prop_barricade` art naturally angles along +X/-Y isometric diagonal (~-26.5°); mirror for +X/+Y vs -X/+Y!
    const sp = new Sprite(tex);
    sp.anchor.set(0.5, 0.62);
    const isoSpan = Math.hypot(
      horizontalWorld ? w * ISO_SCALE_X : -h * ISO_SCALE_X,
      horizontalWorld ? w * ISO_SCALE_Y : h * ISO_SCALE_Y,
    );
    const sc = Math.max(0.82, Math.min(1.38, (isoSpan * 1.05) / Math.max(1, tex.width)));
    // Horizontal world obstacle runs (+X) -> iso SE (+x, +y), so flip horizontally to match SE slope;
    // vertical world obstacle runs (+Y) -> iso SW (-x, +y), matching the sprite's native NE-SW angle!
    sp.scale.set(horizontalWorld ? -sc : sc, sc * 0.9);
    sp.position.set(ix, iy + 6);
    sp.zIndex = isoDepth(obs.x, obs.y);
    this.ySortedLayer.addChild(sp);
    this.mapPropSprites.push(sp);
  }

  private drawIsoProceduralObstacle(g: Graphics, obs: MapObstacle): void {
    const isSolid = obs.kind === 'SOLID_WALL';
    const ix = worldToIsoX(obs.x, obs.y);
    const iy = worldToIsoY(obs.x, obs.y);

    if (obs.shape === 'circle') {
      const r = obs.radius ?? 40;
      const rx = r * ISO_ELLIPSE_RX;
      const ry = r * ISO_ELLIPSE_RY;
      const extrude = isSolid ? 22 : 10;
      g.ellipse(ix + 6, iy + 8, rx + 2, ry + 2).fill({ color: COMIC_PALETTE.shadowNum, alpha: 0.54 });
      g.ellipse(ix, iy, rx, ry)
        .fill({ color: COMIC_PALETTE.meadowCurbNum })
        .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });
      g.ellipse(ix, iy - extrude, rx, ry)
        .fill({ color: isSolid ? 0x22382b : 0x1e2c48 })
        .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });
      return;
    }

    const hw = (obs.width ?? 100) * 0.5;
    const hh = (obs.height ?? 60) * 0.5;
    const extrude = isSolid ? 22 : 10;
    const p0x = worldToIsoX(obs.x - hw, obs.y - hh);
    const p0y = worldToIsoY(obs.x - hw, obs.y - hh);
    const p1x = worldToIsoX(obs.x + hw, obs.y - hh);
    const p1y = worldToIsoY(obs.x + hw, obs.y - hh);
    const p2x = worldToIsoX(obs.x + hw, obs.y + hh);
    const p2y = worldToIsoY(obs.x + hw, obs.y + hh);
    const p3x = worldToIsoX(obs.x - hw, obs.y + hh);
    const p3y = worldToIsoY(obs.x - hw, obs.y + hh);

    // Base shadow + extruded box
    g.poly([p0x, p0y + 6, p1x, p1y + 6, p2x, p2y + 6, p3x, p3y + 6], true).fill({
      color: COMIC_PALETTE.shadowNum,
      alpha: 0.5,
    });
    g.poly([p3x, p3y, p2x, p2y, p2x, p2y - extrude, p3x, p3y - extrude], true)
      .fill({ color: COMIC_PALETTE.meadowCurbNum })
      .stroke({ width: 3, color: COMIC_PALETTE.inkNum });
    g.poly([p2x, p2y, p1x, p1y, p1x, p1y - extrude, p2x, p2y - extrude], true)
      .fill({ color: 0x0b120e })
      .stroke({ width: 3, color: COMIC_PALETTE.inkNum });
    g.poly(
      [p0x, p0y - extrude, p1x, p1y - extrude, p2x, p2y - extrude, p3x, p3y - extrude],
      true,
    )
      .fill({ color: isSolid ? COMIC_PALETTE.cobbleBaseNum : 0x1b2b44 })
      .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });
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
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          const isoAngle =
            ev.knockbackAngle !== undefined ? worldAngleToIsoAngle(ev.knockbackAngle) : 0;
          particles?.spawnHitSparks(ix, iy - 12, isoAngle, ev.isCrit);
          hud?.recordDamage(
            ev.enemyId,
            ix,
            iy - 16,
            ev.damage,
            ev.isCrit,
            Boolean(ev.isArmorReduced),
            settings,
          );
          break;
        }
        case 'crit': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnStarburst(ix, iy - 12, 1.2, COMIC_PALETTE.goldNum);
          hud?.spawnCallout(ix, iy - 22, 'CRIT!', COMIC_PALETTE.gold, 0.92, false);
          post?.triggerBurst(2.4, 0.065, settings);
          break;
        }
        case 'kill': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnKillBurst(ix, iy, ev.isElite, ev.isBoss);
          if (ev.isElite) {
            this.addCameraKick(0, -1, 7, settings);
            post?.triggerBurst(3.5, 0.085, settings);
            hud?.spawnCallout(ix, iy - 26, 'ELITE DOWN!', COMIC_PALETTE.gold, 1.05, true);
          }
          break;
        }
        case 'dash': {
          const fromIx = worldToIsoX(ev.fromX, ev.fromY);
          const fromIy = worldToIsoY(ev.fromX, ev.fromY);
          const isoDir = worldDirToIsoDir(ev.dirX, ev.dirY, this.isoScratch);
          const isoAngle = Math.atan2(isoDir.y, isoDir.x);
          const dashLeft = Math.abs(isoDir.x) > 0.08 ? isoDir.x < 0 : this.heroFacingLeft;
          this.heroFacingLeft = dashLeft;
          cape?.spawnDashGhost(
            fromIx,
            fromIy,
            isoDir.x || 1,
            isoDir.y,
            this.lastClassId,
            settings.reducedFlash,
            this.lastMounted,
            dashLeft,
          );
          particles?.spawnSkidDecal(fromIx, fromIy, isoAngle, 1.2);
          particles?.spawnRingWave(fromIx, fromIy, 44, COMIC_PALETTE.cyanNum, 0.15);
          this.addCameraKick(isoDir.x, isoDir.y, 5.5, settings);
          post?.triggerBurst(3.8, 0.085, settings);
          break;
        }
        case 'graze': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnRingWave(ix, iy, 58, COMIC_PALETTE.cyanNum, 0.16);
          particles?.spawnHitSparks(ix, iy - 10, Math.random() * Math.PI * 2, true);
          hud?.spawnCallout(ix, iy - 24, 'GRAZE!', COMIC_PALETTE.cyan, 1.0, false);
          break;
        }
        case 'weapon_fire': {
          if (ev.weaponId === 'arc_cleaver' && !this.registry.hasMedievalAtlas()) {
            const ix = worldToIsoX(ev.x, ev.y);
            const iy = worldToIsoY(ev.x, ev.y);
            this.cleaveFlip = !this.cleaveFlip;
            particles?.spawnSmearArc(
              ix,
              iy,
              worldAngleToIsoAngle(ev.angle),
              ev.evolved ? 142 : 108,
              ev.evolved ? COMIC_PALETTE.gold : COMIC_PALETTE.cyan,
              this.cleaveFlip,
            );
          }
          break;
        }
        case 'spell_cast': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          const isoDir = worldDirToIsoDir(ev.dirX, ev.dirY, this.isoScratch);
          const isoAngle = Math.atan2(isoDir.y, isoDir.x);

          if (ev.spellId === 'cleave_wave' || ev.slot === 'weapon') {
            this.cleaveFlip = !this.cleaveFlip;
            particles?.spawnSmearArc(
              ix,
              iy - 8,
              isoAngle,
              ev.radius ?? 155,
              COMIC_PALETTE.gold,
              this.cleaveFlip,
            );
            this.addCameraKick(isoDir.x, isoDir.y, 5.5, settings);
          } else if (ev.slot === 'offhand') {
            particles?.spawnRingWave(
              ix,
              iy,
              ev.radius ?? 175,
              ev.spellId === 'gravity_well' ? COMIC_PALETTE.violetNum : COMIC_PALETTE.cyanNum,
              0.2,
            );
            this.addCameraKick(0, -1, 5.5, settings);
          } else if (ev.slot === 'mount') {
            particles?.spawnRingWave(ix, iy, 110, COMIC_PALETTE.goldNum, 0.22);
            particles?.spawnSkidDecal(ix, iy, isoAngle, 1.55);
            post?.triggerBurst(4.0, 0.09, settings);
            this.addCameraKick(isoDir.x, isoDir.y, 7.5, settings);
          }
          break;
        }
        case 'xp_pickup': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnXpStreak(ix, iy, this.lastHeroIsoX, this.lastHeroIsoY - 10, ev.tier);
          break;
        }
        case 'level_up': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnRingWave(ix, iy, 145, COMIC_PALETTE.goldNum, 0.28);
          hud?.spawnCallout(ix, iy - 30, `LEVEL ${ev.level}!`, COMIC_PALETTE.gold, 1.15, true);
          break;
        }
        case 'evolution': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnStarburst(ix, iy - 12, 2.3, COMIC_PALETTE.goldNum);
          particles?.spawnRingWave(ix, iy, 200, COMIC_PALETTE.cyanNum, 0.3);
          post?.triggerBurst(5.2, 0.11, settings);
          this.addCameraKick(0, -1, 9, settings);
          hud?.spawnCallout(ix, iy - 34, 'EVOLUTION!', COMIC_PALETTE.gold, 1.3, true);
          break;
        }
        case 'barrel_explode': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnStarburst(ix, iy - 10, 2.6, COMIC_PALETTE.chargerAmberNum);
          particles?.spawnRingWave(ix, iy, ev.radius, COMIC_PALETTE.goldNum, 0.26);
          particles?.spawnScorchDecal(ix, iy, 2.3, 6.5);
          this.addCameraKick(ix - this.lastHeroIsoX, iy - this.lastHeroIsoY, 11, settings);
          post?.triggerBurst(4.8, 0.1, settings);
          break;
        }
        case 'boss_spawn': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnRingWave(ix, iy, 260, COMIC_PALETTE.dangerNum, 0.38);
          this.addCameraKick(0, 1, 13, settings);
          post?.triggerBurst(6.0, 0.12, settings);
          const bossTitle = ev.bossName ? `${ev.bossName.toUpperCase()}!` : 'FRANKENSTEIN!';
          hud?.spawnCallout(ix, iy - 52, bossTitle, COMIC_PALETTE.danger, 1.38, true);
          break;
        }
        case 'boss_phase': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnStarburst(ix, iy - 28, 2.8, COMIC_PALETTE.dangerNum);
          particles?.spawnRingWave(ix, iy, 320, COMIC_PALETTE.dangerNum, 0.36);
          this.addCameraKick(0, -1, 14, settings);
          post?.triggerBurst(6.5, 0.12, settings);
          hud?.spawnCallout(ix, iy - 56, `PHASE ${ev.phase}!`, COMIC_PALETTE.danger, 1.35, true);
          break;
        }
        case 'boss_defeated': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnKillBurst(ix, iy, true, true);
          particles?.spawnRingWave(ix, iy, 360, COMIC_PALETTE.goldNum, 0.42);
          this.addCameraKick(0, -1, 15, settings);
          post?.triggerBurst(6.5, 0.12, settings);
          hud?.spawnCallout(ix, iy - 56, 'BOSS DOWN!', COMIC_PALETTE.gold, 1.4, true);
          break;
        }
        case 'portal_open': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnRingWave(ix, iy, 175, COMIC_PALETTE.emeraldNum, 0.34);
          hud?.spawnCallout(ix, iy - 32, 'RIFT OPEN!', COMIC_PALETTE.emerald, 1.25, true);
          break;
        }
        case 'player_hurt': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnStarburst(
            ix,
            iy - 16,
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
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          particles?.spawnStarburst(ix, iy - 10, 1.15, COMIC_PALETTE.cyanNum);
          if (ev.count >= 3) {
            hud?.spawnCallout(ix, iy - 22, `ERASED ×${ev.count}!`, COMIC_PALETTE.cyan, 1.0, false);
          }
          break;
        }
        case 'callout': {
          const ix = worldToIsoX(ev.x, ev.y);
          const iy = worldToIsoY(ev.x, ev.y);
          hud?.spawnCallout(ix, iy - 24, ev.text, ev.color, ev.scale ?? 1.0, false);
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
   * Clears transient combat visuals and snaps isometric camera cleanly to projected spawn.
   */
  resetRunVisuals(spawnWorldX: number, spawnWorldY: number): void {
    const spawnIsoX = worldToIsoX(spawnWorldX, spawnWorldY);
    const spawnIsoY = worldToIsoY(spawnWorldX, spawnWorldY);
    this.particleLayer?.clear();
    this.hudRenderer?.clear();
    this.beamVfxLayer.clear();
    this.lootBeamLayer.clear();
    this.eliteAuraLayer.clear();
    this.eliteHpLayer.clear();
    this.capeRenderer?.reset(spawnIsoX, spawnIsoY);
    this.postController?.reset(this.worldContainer);
    this.kickX = 0;
    this.kickY = 0;
    this.kickVx = 0;
    this.kickVy = 0;
    this.camX = spawnIsoX;
    this.camY = spawnIsoY;
    this.camInitialized = false;
    this.lastHeroWorldX = spawnWorldX;
    this.lastHeroWorldY = spawnWorldY;
    this.lastHeroIsoX = spawnIsoX;
    this.lastHeroIsoY = spawnIsoY;
    this.heroFacingLeft = false;
    this.bossFacingLeft = false;
    this.enemyFacingLeft.fill(0);
    this.enemyFacingIds.fill(0);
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
    const heroWorldX = player.prevX + (player.x - player.prevX) * clampedAlpha;
    const heroWorldY = player.prevY + (player.y - player.prevY) * clampedAlpha;
    const heroIsoX = worldToIsoX(heroWorldX, heroWorldY);
    const heroIsoY = worldToIsoY(heroWorldX, heroWorldY);

    this.lastHeroWorldX = heroWorldX;
    this.lastHeroWorldY = heroWorldY;
    this.lastHeroIsoX = heroIsoX;
    this.lastHeroIsoY = heroIsoY;
    this.lastClassId = player.classId;
    this.lastMounted = player.mountActiveTimer > 0;

    // Periodic Warhorse skid decals in isometric space
    if (player.mountActiveTimer > 0 && world.phase === 'running') {
      this.mountSkidAccum += safeDt;
      if (this.mountSkidAccum >= 0.085) {
        this.mountSkidAccum = 0;
        const isoVx = worldToIsoX(player.vx, player.vy);
        const isoVy = worldToIsoY(player.vx, player.vy);
        const isoAngle =
          Math.hypot(isoVx, isoVy) > 12
            ? Math.atan2(isoVy, isoVx)
            : worldAngleToIsoAngle(player.facingAngle);
        this.particleLayer?.spawnSkidDecal(heroIsoX, heroIsoY + 4, isoAngle, 1.1);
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
        const bix = worldToIsoX(world.boss.x, world.boss.y);
        const biy = worldToIsoY(world.boss.x, world.boss.y) - 52;
        this.particleLayer?.spawnHitSparks(
          bix + Math.cos(a) * 38,
          biy + Math.sin(a) * 28,
          a,
          true,
        );
      }
    }

    // 1. Smooth 60 FPS isometric camera + spring-damped kick
    this.updateCamera(world, heroIsoX, heroIsoY, safeDt);

    // 2. Honest 2:1 Isometric Ground Telegraphs, Hazards, Boss Ring, Extraction Pad, Shielder Arcs & Touch Aim Preview
    this.telegraphRenderer?.render(
      world,
      safeDt,
      this.currentSettings,
      heroWorldX,
      heroWorldY,
      touchAimPreview,
    );

    // 3. Isometric XP Gems & Extraction Loot (Layer 3)
    this.renderXpAndLoot(world, clampedAlpha);

    // 4. 2.5D Iso-Depth Sorted Undead Horde, Elites, Big Frankenstein Boss, Barrels & Decoys
    this.renderEntities(world, clampedAlpha);

    // 4b. Animate Campfire, Stables Warhorse & Station Labels when in Walkable Camp Sanctuary
    if (world.map.isCamp) {
      this.updateCampSanctuaryVisuals(world);
    }

    // 5. White Plate Knight / Mounted Armored Warhorse + Verlet Cape + Dash Ghosts
    this.renderHero(world, heroWorldX, heroWorldY, heroIsoX, heroIsoY, safeDt);

    // 6. Ultra-Visible Isometric Skill VFX & Top-Layer Enemy `vfx_danger_orb` (Layers 6 & 7)
    this.renderProjectiles(world, clampedAlpha);

    // 7. Update Batched Particles, Smear Arcs, Shockwaves, Lightning, Iso Foot-Ring, Damage Numbers, Compass & Post-FX
    this.particleLayer?.update(safeDt, this.currentSettings);
    this.hudRenderer?.update(
      world,
      heroIsoX,
      heroIsoY,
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

  private updateCamera(world: ISimWorld, heroIsoX: number, heroIsoY: number, dt: number): void {
    const isoAim = worldDirToIsoDir(
      Math.cos(world.player.aimAngle),
      Math.sin(world.player.aimAngle),
      this.isoScratch,
    );
    const targetX = heroIsoX + isoAim.x * 28;
    const targetY = heroIsoY + isoAim.y * 18;

    if (!this.camInitialized) {
      this.camX = targetX;
      this.camY = targetY;
      this.camInitialized = true;
    } else {
      const follow = 1 - Math.exp(-11 * dt);
      this.camX += (targetX - this.camX) * follow;
      this.camY += (targetY - this.camY) * follow;
    }

    // Soft diamond-safe clamp: covers entire projected diamond plateau without ever clipping Castle/Hamlet!
    const W = world.map.width;
    const H = world.map.height;
    const minIsoX = worldToIsoX(0, H) - 180;
    const maxIsoX = worldToIsoX(W, 0) + 180;
    const minIsoY = worldToIsoY(0, 0) - 220;
    const maxIsoY = worldToIsoY(W, H) + 200;
    this.camX = Math.max(minIsoX, Math.min(maxIsoX, this.camX));
    this.camY = Math.max(minIsoY, Math.min(maxIsoY, this.camY));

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

    const zoom = this.worldZoom || 1;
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
    const halfW = this.viewWidth * 0.56 * invZoom + 60;
    const halfH = this.viewHeight * 0.56 * invZoom + 60;

    const tex1 = this.registry.getTexture('xp_tier_1');
    const tex2 = this.registry.getTexture('xp_tier_2');
    const tex3 = this.registry.getTexture('xp_tier_3');
    const glint = 1 + (Math.floor(this.animClock * 10) % 2) * 0.07;

    for (let i = 0; i < gems.length; i++) {
      const gem = gems[i]!;
      if (!gem.active) continue;
      const wx = gem.prevX + (gem.x - gem.prevX) * alpha;
      const wy = gem.prevY + (gem.y - gem.prevY) * alpha;
      const ix = worldToIsoX(wx, wy);
      const iy = worldToIsoY(wx, wy);
      if (Math.abs(ix - this.camX) > halfW || Math.abs(iy - this.camY) > halfH) continue;

      const s = acquireSprite(this.xpPool);
      s.texture = gem.tier === 3 ? tex3 : gem.tier === 2 ? tex2 : tex1;
      s.position.set(ix, iy);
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
      const ix = worldToIsoX(d.x, d.y);
      const iy = worldToIsoY(d.x, d.y);
      if (Math.abs(ix - this.camX) > halfW || Math.abs(iy - this.camY) > halfH) continue;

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
      s.position.set(ix, iy + bob);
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
          .moveTo(ix, iy)
          .lineTo(ix, iy - 102)
          .stroke({ width: 8, color: beamCol, alpha: 0.24 });
        beams
          .moveTo(ix, iy)
          .lineTo(ix, iy - 116)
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
    const halfW = this.viewWidth * 0.58 * invZoom + 120;
    const halfH = this.viewHeight * 0.58 * invZoom + 140;

    const shadowTex = this.registry.getTexture('fx_shadow');
    const useMedieval = this.registry.hasMedievalAtlas();
    const auraG = this.eliteAuraLayer;
    const hpG = this.eliteHpLayer;
    auraG.clear();
    hpG.clear();

    const comicStepFrame = Math.floor(this.animClock * 12);

    // 1. Undead Horde & Elites (projected to 2:1 iso + sorted cleanly by `isoDepth(wx, wy)`!)
    const enemies = world.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (!e.active || e.role === 'boss') continue;

      const ewx = e.prevX + (e.x - e.prevX) * alpha;
      const ewy = e.prevY + (e.y - e.prevY) * alpha;
      const eix = worldToIsoX(ewx, ewy);
      const eiy = worldToIsoY(ewx, ewy);
      if (Math.abs(eix - this.camX) > halfW || Math.abs(eiy - this.camY) > halfH) continue;

      const depth = isoDepth(ewx, ewy);

      // Grounded 2:1 elliptical drop shadow
      const sh = acquireSprite(this.shadowPool);
      sh.texture = shadowTex;
      sh.position.set(eix + 2, eiy + 4);
      const shScaleX = Math.max(0.65, (e.radius * 2.1 * ISO_ELLIPSE_RX) / 44);
      const shScaleY = Math.max(0.55, (e.radius * 2.1 * ISO_ELLIPSE_RY) / 24);
      sh.scale.set(shScaleX, shScaleY);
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

      // Smooth per-entity isometric facing hysteresis (eliminates vertical jitter, zero negative scale.x!)
      const isoVx = (e.vx - e.vy) * ISO_SCALE_X;
      const faceSignal =
        Math.abs(isoVx) >= 4
          ? isoVx
          : (world.player.x - e.x - (world.player.y - e.y)) * ISO_SCALE_X;
      const slotIdx = i & 2047;
      if (this.enemyFacingIds[slotIdx] !== e.id) {
        this.enemyFacingIds[slotIdx] = e.id;
        this.enemyFacingLeft[slotIdx] = faceSignal < 0 ? 1 : 0;
      } else if (faceSignal < -6) {
        this.enemyFacingLeft[slotIdx] = 1;
      } else if (faceSignal > 6) {
        this.enemyFacingLeft[slotIdx] = 0;
      }
      const isLeft = this.enemyFacingLeft[slotIdx] === 1;

      if (useMedieval) {
        const mKey = this.registry.getMedievalEnemyKey(e.role, e.defId);
        const tex =
          (isFlashing
            ? this.registry.getMedievalFlashTexture(mKey, isLeft)
            : this.registry.getMedievalTexture(mKey, isLeft)) ??
          this.registry.getTexture('enemy_swarmer');

        s.texture = tex;
        s.anchor.set(0.5, 0.74);

        if (e.role === 'sniper') {
          hopY = -6 + Math.sin(this.animClock * 4.5 + e.id) * 3.5;
        }

        const targetH = this.getMedievalEnemyTargetHeight(e) * fuseBoost;
        const targetScale = targetH / Math.max(24, tex.height);

        s.position.set(eix, eiy + 6 + hopY);
        s.rotation =
          e.role === 'charger' && e.state === 'charge'
            ? (isLeft ? -0.11 : 0.11)
            : isoVx * 0.00042;
        // Always positive scale.x -> Spider-Verse top-left cel shading stays 100% authentic!
        s.scale.set(
          targetScale * e.squashX * wobbleSx,
          targetScale * e.squashY * wobbleSy,
        );
        s.zIndex = depth;
      } else {
        const key = this.registry.getEnemyKey(e.role, e.defId);
        const tex = isFlashing ? this.registry.getFlashTexture(key) : this.registry.getTexture(key);
        s.texture = tex;
        s.anchor.set(0.5, 0.5);
        const targetScale = ((e.radius * 2.15) / Math.max(20, tex.width)) * fuseBoost;
        const dirFacing = e.role === 'charger' || e.role === 'shielder';

        s.position.set(eix, eiy + hopY);
        if (dirFacing) {
          s.rotation = worldAngleToIsoAngle(e.facingAngle);
          s.scale.set(targetScale * e.squashX * wobbleSx, targetScale * e.squashY * wobbleSy);
        } else {
          const flipX = isLeft ? -1 : 1;
          s.rotation = isoVx * 0.0007;
          s.scale.set(
            flipX * targetScale * e.squashX * wobbleSx,
            targetScale * e.squashY * wobbleSy,
          );
        }
        s.zIndex = depth;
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
        this.drawEliteChrome(auraG, hpG, e, eix, eiy, useMedieval);
      }

      // Subtle crisp violet Fragile debuff indicator (Transfixion) above & beneath afflicted enemies!
      if (e.fragileTimer > 0) {
        const frx = (e.radius + 5) * ISO_ELLIPSE_RX;
        const fry = (e.radius + 5) * ISO_ELLIPSE_RY;
        auraG.ellipse(eix, eiy + 2, frx, fry).stroke({
          width: 2.2,
          color: COMIC_PALETTE.violetNum,
          alpha: 0.72,
        });
        const markY = useMedieval
          ? eiy - this.getMedievalEnemyTargetHeight(e) * 0.78 - (e.isElite ? 22 : 10)
          : eiy - e.radius - 16;
        hpG
          .poly([eix, markY - 6, eix + 5, markY, eix, markY + 6, eix - 5, markY], true)
          .fill({ color: COMIC_PALETTE.violetNum, alpha: 0.95 })
          .stroke({ width: 1.8, color: COMIC_PALETTE.inkNum });
        hpG.circle(eix, markY, 1.8).fill({ color: COMIC_PALETTE.goldNum });
      }
    }

    finalizePool(this.shadowPool);
    finalizePool(this.fodderPool);
    finalizePool(this.elitePool);

    // 2. Big Frankenstein Boss (4-pose state machine, towering ~178px scale!)
    const boss = world.boss;
    if (boss.active && this.bossSprite && this.bossShadowSprite) {
      const bwx = boss.prevX + (boss.x - boss.prevX) * alpha;
      const bwy = boss.prevY + (boss.y - boss.prevY) * alpha;
      const bix = worldToIsoX(bwx, bwy);
      const biy = worldToIsoY(bwx, bwy);
      const bDepth = isoDepth(bwx, bwy);
      const bFlashing = boss.hitFlashTimer > 0 && !this.currentSettings.reducedFlash;

      this.bossShadowSprite.visible = true;
      this.bossShadowSprite.position.set(bix + 6, biy + 6);
      this.bossShadowSprite.scale.set(
        (boss.radius * 2.4 * ISO_ELLIPSE_RX) / 44,
        (boss.radius * 2.4 * ISO_ELLIPSE_RY) / 24,
      );

      this.bossSprite.visible = true;
      const bBeat = comicStepFrame & 3;
      const stompY = boss.patternState === 'windup' ? -7 : bBeat === 1 ? -4 : 0;

      if (useMedieval) {
        // Boss facing hysteresis (velocity -> fallback toward player; positive scale.x always!)
        const bVx = (boss.x - boss.prevX) * 60;
        const bVy = (boss.y - boss.prevY) * 60;
        const bIsoVx = (bVx - bVy) * ISO_SCALE_X;
        const bDirSignal =
          Math.abs(bIsoVx) >= 6
            ? bIsoVx
            : (world.player.x - boss.x - (world.player.y - boss.y)) * ISO_SCALE_X;
        if (bDirSignal < -8) this.bossFacingLeft = true;
        else if (bDirSignal > 8) this.bossFacingLeft = false;

        const bKey = this.selectBossMedievalKey(boss);
        const bTex =
          (bFlashing
            ? this.registry.getMedievalFlashTexture(bKey, this.bossFacingLeft)
            : this.registry.getMedievalTexture(bKey, this.bossFacingLeft)) ??
          this.registry.getTexture('boss_bailiff');
        this.bossSprite.texture = bTex;
        this.bossSprite.anchor.set(0.5, 0.78);

        // Consistent scale across all 8 right/left boss frames (232px canonical height)
        const baseScale = 178 / 232;
        const scaleX = baseScale * (boss.patternState === 'staggered' ? 1.1 : 1);
        const scaleY = baseScale * (boss.patternState === 'staggered' ? 0.9 : 1);

        this.bossSprite.position.set(bix, biy + 10 + stompY);
        this.bossSprite.rotation =
          boss.patternState === 'staggered' ? Math.sin(this.animClock * 24) * 0.12 : 0;
        this.bossSprite.scale.set(scaleX, scaleY);
        this.bossSprite.zIndex = bDepth;
      } else {
        const bTex = bFlashing
          ? this.registry.getFlashTexture('boss_bailiff')
          : this.registry.getTexture('boss_bailiff');
        this.bossSprite.texture = bTex;
        this.bossSprite.anchor.set(0.5, 0.5);
        const baseScale = (boss.radius * 2.3) / Math.max(40, bTex.width);
        this.bossSprite.position.set(bix, biy + stompY);
        this.bossSprite.scale.set(baseScale, baseScale);
        this.bossSprite.zIndex = bDepth;
      }

      this.bossSprite.tint =
        !bFlashing && boss.phase === 2 && (comicStepFrame & 2) === 0 ? 0xffd1e3 : 0xffffff;

      // Grounded 2:1 Boss Power Ellipse (Phase 1 Gold -> Phase 2 High-Voltage Magenta)
      const auraCol = boss.phase === 2 ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.goldNum;
      const brx = (boss.radius + 14) * ISO_ELLIPSE_RX;
      const bry = (boss.radius + 14) * ISO_ELLIPSE_RY;
      auraG.ellipse(bix, biy + 2, brx, bry).stroke({
        width: 5.5,
        color: COMIC_PALETTE.inkNum,
        alpha: 0.85,
      });
      auraG.ellipse(bix, biy + 2, brx, bry).stroke({
        width: 3,
        color: auraCol,
        alpha: 0.94,
      });
    } else if (this.bossSprite && this.bossShadowSprite) {
      this.bossSprite.visible = false;
      this.bossShadowSprite.visible = false;
    }

    // 3. Explosive Pitch Oil Barrels (`prop_barrel`) & Cape Decoys (2.5D Iso-Depth Sorted!)
    const barrelTex = useMedieval ? this.registry.getMedievalTexture('prop_barrel') : null;
    for (let i = 0; i < world.interactables.length; i++) {
      const item = world.interactables[i]!;
      if (item.kind !== 'EXPLOSIVE_PYLON' || !item.active) continue;
      const ix = worldToIsoX(item.x, item.y);
      const iy = worldToIsoY(item.x, item.y);
      if (Math.abs(ix - this.camX) > halfW || Math.abs(iy - this.camY) > halfH) continue;

      const s = acquireSprite(this.interactablePool);
      const isArmed = item.armedTimer > 0;
      const depth = isoDepth(item.x, item.y);

      if (barrelTex) {
        s.texture = barrelTex;
        s.anchor.set(0.5, 0.72);
        const baseSc = 64 / Math.max(1, barrelTex.height);
        const pulse = isArmed ? 1.12 + (comicStepFrame & 1) * 0.16 : 1;
        s.scale.set(baseSc * pulse, baseSc * pulse);
        s.position.set(ix, iy + 6);
        s.rotation = isArmed ? ((comicStepFrame & 1) === 0 ? -0.08 : 0.08) : 0;
        s.tint = isArmed
          ? (comicStepFrame & 1) === 0
            ? COMIC_PALETTE.goldNum
            : COMIC_PALETTE.dangerNum
          : 0xffffff;
        s.zIndex = depth;
      } else {
        s.texture = this.registry.getTexture(isArmed ? 'pylon_armed' : 'pylon_idle');
        s.anchor.set(0.5, 0.5);
        const pulse = isArmed ? 1.08 + (comicStepFrame & 1) * 0.12 : 1;
        s.scale.set(pulse, pulse);
        s.position.set(ix, iy);
        s.rotation = 0;
        s.tint = 0xffffff;
        s.zIndex = depth;
      }
      s.alpha = 1;
    }

    for (let i = 0; i < world.decoys.length; i++) {
      const dec = world.decoys[i]!;
      if (!dec.active) continue;
      const ix = worldToIsoX(dec.x, dec.y);
      const iy = worldToIsoY(dec.x, dec.y);
      const s = acquireSprite(this.interactablePool);
      const decoyTex = useMedieval
        ? this.registry.getMedievalFlashTexture('hero_knight_idle')
        : null;
      s.texture = decoyTex ?? this.registry.getTexture('fx_decoy');
      s.anchor.set(0.5, decoyTex ? 0.72 : 0.5);
      const sc = decoyTex ? 70 / Math.max(1, decoyTex.height) : 1.05;
      s.position.set(ix, iy + (decoyTex ? 8 : 0));
      s.scale.set(sc, sc);
      s.rotation = 0;
      s.tint = decoyTex ? COMIC_PALETTE.cyanNum : 0xffffff;
      s.alpha = (comicStepFrame & 1) === 0 ? 0.85 : 0.55;
      s.zIndex = isoDepth(dec.x, dec.y);

      auraG
        .ellipse(ix, iy, dec.tauntRadius * ISO_ELLIPSE_RX, dec.tauntRadius * ISO_ELLIPSE_RY)
        .stroke({ width: 2.2, color: COMIC_PALETTE.cyanNum, alpha: 0.28 });
    }
    finalizePool(this.interactablePool);
  }

  private drawEliteChrome(
    auraG: Graphics,
    hpG: Graphics,
    e: EnemyState,
    eix: number,
    eiy: number,
    useMedieval: boolean,
  ): void {
    const r = e.radius + 9;
    const rx = r * ISO_ELLIPSE_RX;
    const ry = r * ISO_ELLIPSE_RY;
    auraG.ellipse(eix, eiy + 2, rx, ry).stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: 0.85 });
    auraG.ellipse(eix, eiy + 2, rx, ry).stroke({ width: 2.6, color: COMIC_PALETTE.dangerNum, alpha: 0.94 });
    auraG.ellipse(eix, eiy + 2, Math.max(2, rx - 3), Math.max(1, ry - 1.5)).stroke({
      width: 1.5,
      color: COMIC_PALETTE.paperWhiteNum,
      alpha: 0.88,
    });

    const bw = Math.max(48, e.radius * 2.3);
    const bh = 6;
    const bx = eix - bw * 0.5;
    const by = useMedieval
      ? eiy - this.getMedievalEnemyTargetHeight(e) * 0.82 - 12
      : eiy - e.radius - 18;
    const ratio = e.maxHp > 0 ? Math.max(0, Math.min(1, e.hp / e.maxHp)) : 0;

    hpG.rect(bx - 1.5, by - 1.5, bw + 3, bh + 3).fill({ color: COMIC_PALETTE.inkNum });
    hpG.rect(bx, by, bw, bh).fill({ color: 0x26213b });
    hpG.rect(bx, by, bw * ratio, bh).fill({ color: COMIC_PALETTE.dangerNum });
  }

  private renderHero(
    world: ISimWorld,
    heroWorldX: number,
    heroWorldY: number,
    heroIsoX: number,
    heroIsoY: number,
    dt: number,
  ): void {
    const player = world.player;
    const hero = this.heroSprite;
    const shadow = this.heroShadowSprite;
    const weaponSp = this.weaponSocketSprite;
    const offhandSp = this.offhandSocketSprite;
    if (!hero || !shadow || !weaponSp || !offhandSp) return;

    const useMedieval = this.registry.hasMedievalAtlas();
    const isMounted = player.mountActiveTimer > 0;
    const heroDepth = isoDepth(heroWorldX, heroWorldY);

    const isoVx = (player.vx - player.vy) * ISO_SCALE_X;
    const isoVy = worldToIsoY(player.vx, player.vy);
    const isoSpeed = Math.hypot(isoVx, isoVy);
    const isoAimX = (Math.cos(player.aimAngle) - Math.sin(player.aimAngle)) * ISO_SCALE_X;
    const isArcher = player.classId === 'huntress_archer';

    // Smooth Hero facing hysteresis:
    // - In Camp: movement-driven facing feels natural walking around the campfire.
    // - In Combat on Archer OR Manual Aim: let `isoAimX` guide facing so the drawn bow aims cleanly at targets!
    if (!world.map.isCamp && (isArcher || !player.autoAimLocked)) {
      if (Math.abs(isoAimX) > 0.12) {
        this.heroFacingLeft = isoAimX < 0;
      } else if (Math.abs(isoVx) > 8) {
        this.heroFacingLeft = isoVx < 0;
      }
    } else if (Math.abs(isoVx) > 8) {
      this.heroFacingLeft = isoVx < 0;
    } else if (!world.map.isCamp && Math.abs(isoAimX) > 0.12) {
      this.heroFacingLeft = isoAimX < 0;
    }
    const facingLeft = this.heroFacingLeft;
    const flipX = facingLeft ? -1 : 1;

    // Update Verlet Ivory/Gold Cape, Mounted Ram Cone & Chromatic Knight Dash Ghosts with exact facingLeft!
    this.capeRenderer?.update(
      player,
      heroIsoX,
      heroIsoY,
      dt,
      this.currentSettings.reducedFlash,
      facingLeft,
    );
    if (this.capeRenderer) {
      this.capeRenderer.underHeroContainer.zIndex = heroDepth - 2;
      this.capeRenderer.overHeroContainer.zIndex = heroDepth + 2;
    }

    const stepBeat = Math.floor(this.animClock * 14) & 3;
    const runHop =
      isoSpeed > 20 && player.dashActiveTimer <= 0 && !isMounted
        ? stepBeat === 1 || stepBeat === 3
          ? -3.5
          : 0
        : 0;

    shadow.position.set(heroIsoX + 2, heroIsoY + 5);
    shadow.scale.set(isMounted ? 1.95 : 1.18, isMounted ? 1.15 : 0.95);

    const flashing = player.hitFlashTimer > 0 && !this.currentSettings.reducedFlash;
    const isoAimAngle = worldAngleToIsoAngle(player.aimAngle);

    if (useMedieval) {
      if (isMounted) {
        const gallopFrame = Math.floor(this.animClock / 0.095) % 2;
        const mKey: MedievalSpriteKey = gallopFrame === 0 ? 'mount_mounted_1' : 'mount_mounted_2';
        const mTex =
          (flashing
            ? this.registry.getMedievalFlashTexture(mKey, facingLeft)
            : this.registry.getMedievalTexture(mKey, facingLeft)) ??
          this.registry.getTexture('hero_vanguard');

        hero.texture = mTex;
        hero.anchor.set(0.5, 0.78);
        // Constant 194px mounted frame width + ALWAYS positive scale.x!
        const baseScale = 108 / 194;
        const gallopBob = gallopFrame === 0 ? -3 : 0;
        const stretchX = player.dashActiveTimer > 0 ? 1.18 : 1.02;
        const stretchY = player.dashActiveTimer > 0 ? 0.86 : 0.99;

        hero.position.set(heroIsoX, heroIsoY + 8 + gallopBob);
        hero.scale.set(baseScale * stretchX, baseScale * stretchY);
        hero.rotation = isoVy * 0.0003 * flipX;
        hero.tint = 0xffffff;
      } else {
        const kKey: MedievalSpriteKey = isArcher
          ? player.dashActiveTimer > 0
            ? 'hero_archer_dash'
            : 'hero_archer_idle'
          : player.dashActiveTimer > 0
            ? 'hero_knight_dash'
            : 'hero_knight_idle';
        const kTex =
          (flashing
            ? this.registry.getMedievalFlashTexture(kKey, facingLeft)
            : this.registry.getMedievalTexture(kKey, facingLeft)) ??
          this.registry.getTexture('hero_vanguard');

        hero.texture = kTex;
        hero.anchor.set(0.5, 0.72);
        const baseScale = isArcher
          ? player.dashActiveTimer > 0
            ? 74 / 135
            : 72 / 148
          : player.dashActiveTimer > 0
            ? 76 / 146
            : 72 / 148;
        let sx = baseScale;
        let sy = baseScale;

        if (player.dashActiveTimer > 0) {
          sx *= 1.16;
          sy *= 0.88;
        } else if (isoSpeed > 20 && stepBeat === 2) {
          sx *= 1.06;
          sy *= 0.94;
        }

        hero.position.set(heroIsoX, heroIsoY + 8 + runHop);
        // Positive scale.x always — genuine left & right White Plate Knight & Silver Archer models!
        hero.scale.set(sx, sy);
        hero.rotation = player.dashActiveTimer > 0 ? flipX * 0.07 : isoVx * 0.0004;
        hero.tint = flashing
          ? 0xffffff
          : player.classId === 'arc_smith'
            ? 0xdff5ff
            : player.classId === 'hex_broker'
              ? 0xf0e0ff
              : 0xffffff;
      }

      hero.zIndex = heroDepth;
      hero.alpha =
        player.invulnTimer > 0 && player.dashActiveTimer <= 0 && (stepBeat & 1) === 0 ? 0.55 : 1;

      const showAltWeapon =
        !isMounted &&
        player.equippedGear.weapon !== 'arc_cleaver' &&
        player.equippedGear.weapon !== 'silver_warbow';
      const showAltOffhand =
        !isMounted &&
        !isArcher &&
        player.equippedGear.offhand !== 'aegis_grimoire' &&
        player.equippedGear.offhand !== 'vortex_grimoire';

      weaponSp.visible = showAltWeapon;
      offhandSp.visible = showAltOffhand;

      if (showAltWeapon) {
        const weaponKey =
          this.registry.getGearKey(player.equippedGear.weapon) ?? 'gear_ricochet_repeater';
        if (weaponKey !== this.lastWeaponKey) {
          weaponSp.texture = this.registry.getTexture(weaponKey);
          this.lastWeaponKey = weaponKey;
        }
        weaponSp.position.set(
          heroIsoX + Math.cos(isoAimAngle) * 20,
          heroIsoY - 10 + Math.sin(isoAimAngle) * 12,
        );
        weaponSp.rotation = isoAimAngle;
        weaponSp.scale.set(1, facingLeft ? -1 : 1);
        weaponSp.zIndex = heroDepth + 1;
      }
      if (showAltOffhand) {
        const offhandKey =
          this.registry.getGearKey(player.equippedGear.offhand) ?? 'gear_vortex_lantern';
        if (offhandKey !== this.lastOffhandKey) {
          offhandSp.texture = this.registry.getTexture(offhandKey);
          this.lastOffhandKey = offhandKey;
        }
        const orbitBob = Math.sin(this.animClock * 4.5) * 3.5;
        offhandSp.position.set(
          heroIsoX - Math.cos(isoAimAngle) * 20 + (facingLeft ? 10 : -10),
          heroIsoY - 22 + orbitBob,
        );
        offhandSp.rotation = Math.sin(this.animClock * 3) * 0.14;
        offhandSp.zIndex = heroDepth + 1;
      }
      return;
    }

    // Procedural fallback hero rendering (offline/headless)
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
    } else if (isoSpeed > 20 && stepBeat === 2) {
      sx *= 1.06;
      sy *= 0.94;
    }
    hero.position.set(heroIsoX, heroIsoY + mountLift + runHop);
    hero.scale.set(sx, sy);
    hero.rotation = player.dashActiveTimer > 0 ? 0 : isoVx * 0.00045;
    hero.zIndex = heroDepth;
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
      heroIsoX + Math.cos(isoAimAngle) * 16,
      heroIsoY + mountLift + runHop + Math.sin(isoAimAngle) * 12,
    );
    weaponSp.rotation = isoAimAngle;
    weaponSp.scale.set(1, facingLeft ? -1 : 1);
    weaponSp.zIndex = heroDepth + 1;
    offhandSp.position.set(
      heroIsoX - Math.cos(isoAimAngle) * 18 + (facingLeft ? 10 : -10),
      heroIsoY + mountLift - 8 + Math.sin(this.animClock * 4.5) * 3.5,
    );
    offhandSp.zIndex = heroDepth + 1;
  }

  private renderProjectiles(world: ISimWorld, alpha: number): void {
    const projs = world.projectiles;
    const beams = this.beamVfxLayer;
    beams.clear();

    const invZoom = 1 / (this.worldZoom || 1);
    const halfW = this.viewWidth * 0.6 * invZoom + 120;
    const halfH = this.viewHeight * 0.6 * invZoom + 120;

    let activeFriendly = 0;
    for (let i = 0; i < projs.length; i++) {
      const p = projs[i]!;
      if (p.active && p.friendly) activeFriendly++;
    }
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
    const silverArrowTex = this.registry.getMedievalTexture('vfx_silver_arrow');

    for (let i = 0; i < projs.length; i++) {
      const p = projs[i]!;
      if (!p.active) continue;

      const pwx = p.prevX + (p.x - p.prevX) * alpha;
      const pwy = p.prevY + (p.y - p.prevY) * alpha;
      const pix = worldToIsoX(pwx, pwy);
      const piy = worldToIsoY(pwx, pwy);
      if (Math.abs(pix - this.camX) > halfW || Math.abs(piy - this.camY) > halfH) continue;

      const isoAngle = worldAngleToIsoAngle(p.angle);

      if (!p.friendly) {
        // LAYER 7 (ALWAYS TOP!): Blazing Sheet-6 `vfx_danger_orb` oriented along isometric angle!
        const s = acquireSprite(this.enemyProjPool);
        s.texture = dangerOrbTex;
        s.anchor.set(0.55, 0.5);
        s.position.set(pix, piy - 8);
        const sc = useMedieval
          ? Math.max(0.24, (p.radius * 4.2) / 210)
          : Math.max(0.75, (p.radius * 2.4) / 28);
        s.scale.set(sc, sc);
        s.rotation = isoAngle;
        s.tint = 0xffffff;
        s.alpha = 1;
        continue;
      }

      // LAYER 6: Ultra-Visible Crisp Fast Player Skills projected into 2:1 iso space!
      if (p.kind === 'cleave_arc') {
        if (cleaveTex) {
          const u = p.maxLife > 0 ? 1 - Math.max(0, Math.min(1, p.life / p.maxLife)) : 0;
          const pop = u < 0.35 ? 0.78 + (u / 0.35) * 0.5 : 1.28 - ((u - 0.35) / 0.65) * 0.12;
          const sc = Math.max(0.62, (p.radius * 2.1) / 210) * pop;
          const fade = (u < 0.58 ? 1 : (1 - u) / 0.42) * friendlyAlphaCap;
          const isFullSpin = (p.arcRadians ?? 1.8) >= Math.PI * 1.6;
          const sweepPasses = isFullSpin ? 2 : 1;

          for (let pass = 0; pass < sweepPasses; pass++) {
            const worldAng = p.angle + pass * Math.PI + (isFullSpin ? u * 2.2 : 0);
            const iAng = worldAngleToIsoAngle(worldAng);
            const offWx = pwx + Math.cos(worldAng) * (p.radius * 0.16);
            const offWy = pwy + Math.sin(worldAng) * (p.radius * 0.16);
            const s = acquireSprite(this.friendlyProjPool);
            s.texture = cleaveTex;
            s.anchor.set(0.42, 0.5);
            s.position.set(worldToIsoX(offWx, offWy), worldToIsoY(offWx, offWy) - 10);
            s.rotation = iAng;
            s.scale.set(sc, sc * 0.8 * (((p.id + pass) & 1) === 0 ? 1 : -1));
            s.tint = p.isCrit ? COMIC_PALETTE.goldNum : 0xffffff;
            s.alpha = fade;
          }
        } else {
          this.drawIsoCleaveArc(beams, p, pwx, pwy, friendlyAlphaCap);
        }
        continue;
      }

      if (p.kind === 'wave_slash' && cleaveTex) {
        const s = acquireSprite(this.friendlyProjPool);
        const sc = Math.max(0.58, (p.radius * 2.35) / 210);
        s.texture = cleaveTex;
        s.anchor.set(0.45, 0.5);
        s.position.set(pix, piy - 10);
        s.rotation = isoAngle;
        s.scale.set(sc * 1.12, sc * 0.85);
        s.tint = p.isCrit ? COMIC_PALETTE.goldNum : 0xffffff;
        s.alpha = friendlyAlphaCap;
        continue;
      }

      if (p.kind === 'beam_spark') {
        // Reconstruct exact world source -> target vector and project BOTH endpoints cleanly into iso space!
        const elapsed = Math.max(0, p.maxLife - p.life);
        const originWx = p.x - p.vx * elapsed;
        const originWy = p.y - p.vy * elapsed;
        const endWx = originWx + p.vx * p.maxLife;
        const endWy = originWy + p.vy * p.maxLife;

        const oix = worldToIsoX(originWx, originWy);
        const oiy = worldToIsoY(originWx, originWy) - 12;
        const eix = worldToIsoX(endWx, endWy);
        const eiy = worldToIsoY(endWx, endWy) - 12;
        const isoDx = eix - oix;
        const isoDy = eiy - oiy;
        const isoDist = Math.max(64, Math.hypot(isoDx, isoDy));
        const boltIsoAngle = Math.atan2(isoDy, isoDx);

        if (lightningTex) {
          const s = acquireSprite(this.friendlyProjPool);
          const u = p.maxLife > 0 ? 1 - Math.max(0, Math.min(1, p.life / p.maxLife)) : 0;
          s.texture = lightningTex;
          s.anchor.set(0.5, 0.5);
          s.position.set((oix + eix) * 0.5, (oiy + eiy) * 0.5);
          s.rotation = boltIsoAngle;
          s.scale.set(
            Math.max(0.45, isoDist / 172),
            Math.max(0.48, Math.min(0.92, isoDist / 185)) * (u < 0.35 ? 1.14 : 1.0),
          );
          s.tint = p.isCrit ? COMIC_PALETTE.goldNum : 0xffffff;
          s.alpha = (u < 0.55 ? 1 : (1 - u) / 0.45) * Math.min(1, friendlyAlphaCap * 1.05);
        } else {
          const col = hexToNumber(p.color, COMIC_PALETTE.cyanNum);
          const mx = (oix + eix) * 0.5 + (Math.random() - 0.5) * 18;
          const my = (oiy + eiy) * 0.5 + (Math.random() - 0.5) * 18;
          beams
            .moveTo(oix, oiy)
            .lineTo(mx, my)
            .lineTo(eix, eiy)
            .stroke({ width: 6.5, color: COMIC_PALETTE.inkNum, alpha: friendlyAlphaCap * 0.8, cap: 'round' });
          beams
            .moveTo(oix, oiy)
            .lineTo(mx, my)
            .lineTo(eix, eiy)
            .stroke({ width: 3.4, color: col, alpha: friendlyAlphaCap, cap: 'round' });
          beams
            .moveTo(oix, oiy)
            .lineTo(mx, my)
            .lineTo(eix, eiy)
            .stroke({ width: 1.5, color: COMIC_PALETTE.paperWhiteNum, alpha: friendlyAlphaCap });
        }
        continue;
      }

      if (p.kind === 'silver_arrow') {
        const ivx = worldToIsoX(p.vx, p.vy);
        const ivy = worldToIsoY(p.vx, p.vy);
        const arrowAngle = Math.hypot(ivx, ivy) > 1 ? Math.atan2(ivy, ivx) : isoAngle;
        if (silverArrowTex) {
          // Real `vfx_silver_arrow` medieval emerald-gold arrow from packed atlas (positive scale.x!)
          const s = acquireSprite(this.friendlyProjPool);
          s.texture = silverArrowTex;
          s.anchor.set(0.65, 0.5);
          s.position.set(pix, piy - 10);
          const sc = p.isCrit ? 0.62 : 0.54;
          s.scale.set(sc, sc);
          s.rotation = arrowAngle;
          s.tint = p.isCrit ? COMIC_PALETTE.goldNum : 0xffffff;
          s.alpha = Math.min(1, friendlyAlphaCap * 1.06);
        } else {
          const cos = Math.cos(arrowAngle);
          const sin = Math.sin(arrowAngle);
          beams
            .moveTo(pix - cos * 22, piy - 10 - sin * 22)
            .lineTo(pix + cos * 16, piy - 10 + sin * 16)
            .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: friendlyAlphaCap, cap: 'round' });
          beams
            .moveTo(pix - cos * 22, piy - 10 - sin * 22)
            .lineTo(pix + cos * 16, piy - 10 + sin * 16)
            .stroke({ width: 2.6, color: COMIC_PALETTE.emeraldNum, alpha: friendlyAlphaCap, cap: 'round' });
        }
        continue;
      }

      if (p.kind === 'phantom_needle') {
        // Sleek ultra-crisp electric-cyan glowing Phantom Needles (batched in beamVfxLayer = 0 extra draws!)
        const ivx = worldToIsoX(p.vx, p.vy);
        const ivy = worldToIsoY(p.vx, p.vy);
        const nAngle = Math.hypot(ivx, ivy) > 1 ? Math.atan2(ivy, ivx) : isoAngle;
        const cos = Math.cos(nAngle);
        const sin = Math.sin(nAngle);
        const tailX = pix - cos * 24;
        const tailY = piy - 10 - sin * 24;
        const tipX = pix + cos * 14;
        const tipY = piy - 10 + sin * 14;
        const col = p.isCrit ? COMIC_PALETTE.goldNum : COMIC_PALETTE.cyanNum;
        beams
          .moveTo(tailX, tailY)
          .lineTo(tipX, tipY)
          .stroke({ width: 6, color: COMIC_PALETTE.inkNum, alpha: friendlyAlphaCap * 0.85, cap: 'round' });
        beams
          .moveTo(tailX, tailY)
          .lineTo(tipX, tipY)
          .stroke({ width: 3, color: col, alpha: friendlyAlphaCap, cap: 'round' });
        beams
          .moveTo(pix - cos * 6, piy - 10 - sin * 6)
          .lineTo(tipX, tipY)
          .stroke({ width: 1.6, color: COMIC_PALETTE.paperWhiteNum, alpha: Math.min(1, friendlyAlphaCap * 1.05), cap: 'round' });
        continue;
      }

      if (p.kind === 'transfix_bolt') {
        // Vivid violet-gold runic piercing Transfixion lance!
        const ivx = worldToIsoX(p.vx, p.vy);
        const ivy = worldToIsoY(p.vx, p.vy);
        const tAngle = Math.hypot(ivx, ivy) > 1 ? Math.atan2(ivy, ivx) : isoAngle;
        const cos = Math.cos(tAngle);
        const sin = Math.sin(tAngle);
        const nx = -sin;
        const ny = cos;
        const tailX = pix - cos * 28;
        const tailY = piy - 10 - sin * 28;
        const tipX = pix + cos * 18;
        const tipY = piy - 10 + sin * 18;
        beams
          .moveTo(tailX, tailY)
          .lineTo(tipX, tipY)
          .stroke({ width: 7.5, color: COMIC_PALETTE.inkNum, alpha: friendlyAlphaCap * 0.9, cap: 'round' });
        beams
          .moveTo(tailX, tailY)
          .lineTo(tipX, tipY)
          .stroke({ width: 4, color: COMIC_PALETTE.violetNum, alpha: friendlyAlphaCap, cap: 'round' });
        // Golden runic arrowhead
        beams
          .poly(
            [
              tipX + cos * 6,
              tipY + sin * 6,
              tipX - cos * 7 + nx * 6,
              tipY - sin * 7 + ny * 6,
              tipX - cos * 4,
              tipY - sin * 4,
              tipX - cos * 7 - nx * 6,
              tipY - sin * 7 - ny * 6,
            ],
            true,
          )
          .fill({ color: COMIC_PALETTE.goldNum, alpha: friendlyAlphaCap })
          .stroke({ width: 1.8, color: COMIC_PALETTE.inkNum, alpha: friendlyAlphaCap });
        continue;
      }

      if (p.kind === 'orbital' && orbitalTex) {
        // Spinning radiant white-gold fluted blades flattened onto the 2:1 isometric orbit plane!
        const s = acquireSprite(this.friendlyProjPool);
        s.texture = orbitalTex;
        s.anchor.set(0.5, 0.5);
        s.position.set(pix, piy - 8);
        s.rotation = this.animClock * 13 + p.id;
        const sc = Math.max(0.32, (p.radius * 3.1) / 210);
        s.scale.set(sc, sc * 0.65);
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
      s.position.set(pix, piy - 8);
      s.rotation =
        p.kind === 'orbital' || p.kind === 'boomerang'
          ? this.animClock * 12 + p.id
          : isoAngle;
      const sc =
        p.kind === 'wave_slash'
          ? Math.max(0.95, (p.radius * 2.2) / 56)
          : Math.max(1.05, (p.radius * 2.65) / Math.max(16, tex.height));
      s.scale.set(sc, p.kind === 'orbital' ? sc * 0.65 : sc);
      s.tint = p.isCrit ? COMIC_PALETTE.goldNum : hexToNumber(p.color, COMIC_PALETTE.cyanNum);
      s.alpha = friendlyAlphaCap;
    }

    finalizePool(this.friendlyProjPool);
    finalizePool(this.enemyProjPool);
  }

  private drawIsoCleaveArc(
    g: Graphics,
    p: ProjectileState,
    wx: number,
    wy: number,
    alphaCap: number,
  ): void {
    const lifeRatio = p.maxLife > 0 ? Math.max(0, Math.min(1, p.life / p.maxLife)) : 1;
    const halfArc = (p.arcRadians ?? 1.8) * 0.5;
    const a0 = p.angle - halfArc;
    const a1 = p.angle + halfArc;
    const r = p.radius;
    const col = hexToNumber(p.color, COMIC_PALETTE.cyanNum);

    const traceArc = (rad: number): void => {
      const steps = 16;
      for (let i = 0; i <= steps; i++) {
        const a = a0 + ((a1 - a0) * i) / steps;
        const ix = worldToIsoX(wx + Math.cos(a) * rad, wy + Math.sin(a) * rad);
        const iy = worldToIsoY(wx + Math.cos(a) * rad, wy + Math.sin(a) * rad) - 8;
        if (i === 0) g.moveTo(ix, iy);
        else g.lineTo(ix, iy);
      }
    };

    traceArc(r);
    g.stroke({ width: 16 * lifeRatio + 4, color: COMIC_PALETTE.inkNum, alpha: alphaCap * 0.72, cap: 'round' });
    traceArc(r);
    g.stroke({ width: 11 * lifeRatio + 2, color: col, alpha: alphaCap * 0.88, cap: 'round' });
    traceArc(r + 2);
    g.stroke({
      width: 3.2 * lifeRatio + 1,
      color: COMIC_PALETTE.paperWhiteNum,
      alpha: alphaCap * 0.95,
      cap: 'round',
    });
  }

  /**
   * Exact inverse projection: maps client viewport pixel coordinates -> isometric coordinates
   * -> exact orthogonal world coordinates via `isoToWorld` for pixel-accurate mouse aiming!
   */
  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const app = this.app;
    if (!app) return { x: this.lastHeroWorldX, y: this.lastHeroWorldY };
    const rect = app.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const zoom = this.worldZoom || 1;
    const ix = (sx - this.worldContainer.position.x) / zoom;
    const iy = (sy - this.worldContainer.position.y) / zoom;
    return isoToWorld(ix, iy);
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
