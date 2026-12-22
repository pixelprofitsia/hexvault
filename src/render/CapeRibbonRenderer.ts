import {
  worldAngleToIsoAngle,
  worldDirToIsoDir,
  worldToIsoX,
  worldToIsoY,
} from '@engine/IsoProjection';
import type { PlayerState } from '@sim/types';
import { Container, Graphics, Sprite } from 'pixi.js';
import { COMIC_PALETTE } from './ProceduralComicAtlas';
import type { SpriteKey, TextureRegistry } from './TextureRegistry';

const CAPE_NODES = 7;
const SEGMENT_LEN = 6.4;
const GHOST_POOL_SIZE = 10;

interface DashGhostSlot {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  cyanSprite: Sprite;
  magentaSprite: Sprite;
}

/**
 * Renders three signature Spider-Verse kinetic Hero visuals in 2:1 Isometric screen space:
 * 1. 7-node Verlet spring-chain Comic Cape Ribbon (`#0B0A14` ink shell + Ivory-White Paladin / Class cloth + `#FFE600` lining).
 * 2. Mounted White Armored Warhorse charge speed-lines + blazing Solar-Gold `vfx_ram_cone`.
 * 3. Pooled Chromatic-Aberration Cyan (`#00F0FF`) / Magenta (`#FF1E6E`) Dash ghost trails aligned to iso foot coordinates!
 */
export class CapeRibbonRenderer {
  public readonly underHeroContainer = new Container();
  public readonly overHeroContainer = new Container();
  public readonly ghostContainer = new Container();

  private readonly registry: TextureRegistry;
  private readonly capeGraphics = new Graphics();
  private readonly mountSpeedLines = new Graphics();
  private readonly ghostLines = new Graphics();
  private readonly mountFallbackSprite: Sprite;
  private readonly ramConeSprite: Sprite;

  // Pre-allocated Verlet ribbon coordinates in isometric space (zero per-frame allocations)
  private readonly nodeX = new Float32Array(CAPE_NODES);
  private readonly nodeY = new Float32Array(CAPE_NODES);
  private readonly prevNodeX = new Float32Array(CAPE_NODES);
  private readonly prevNodeY = new Float32Array(CAPE_NODES);
  private readonly leftX = new Float32Array(CAPE_NODES);
  private readonly leftY = new Float32Array(CAPE_NODES);
  private readonly rightX = new Float32Array(CAPE_NODES);
  private readonly rightY = new Float32Array(CAPE_NODES);
  private readonly polyBuf = new Array<number>(CAPE_NODES * 4 + 2);
  private readonly isoDirScratch = { x: 1, y: 0 };

  private readonly ghosts: DashGhostSlot[] = [];
  private initialized = false;
  private dashGhostAccum = 0;
  private animClock = 0;

  constructor(registry: TextureRegistry) {
    this.registry = registry;

    this.mountFallbackSprite = new Sprite(registry.getTexture('mount_volt_strider'));
    this.mountFallbackSprite.anchor.set(0.5, 0.5);
    this.mountFallbackSprite.visible = false;

    const ramTex = registry.getMedievalTexture('vfx_ram_cone') ?? registry.getTexture('fx_smear_slash');
    this.ramConeSprite = new Sprite(ramTex);
    this.ramConeSprite.anchor.set(0.28, 0.5);
    this.ramConeSprite.visible = false;

    this.underHeroContainer.addChild(this.mountSpeedLines);
    this.underHeroContainer.addChild(this.mountFallbackSprite);
    this.underHeroContainer.addChild(this.capeGraphics);

    this.overHeroContainer.addChild(this.ramConeSprite);
    this.ghostContainer.addChild(this.ghostLines);

    for (let i = 0; i < GHOST_POOL_SIZE; i++) {
      const cyanSprite = new Sprite(registry.getTexture('hero_vanguard'));
      cyanSprite.anchor.set(0.5, 0.72);
      cyanSprite.tint = COMIC_PALETTE.cyanNum;
      cyanSprite.visible = false;

      const magentaSprite = new Sprite(registry.getTexture('hero_vanguard'));
      magentaSprite.anchor.set(0.5, 0.72);
      magentaSprite.tint = COMIC_PALETTE.dangerNum;
      magentaSprite.visible = false;

      this.ghostContainer.addChild(magentaSprite);
      this.ghostContainer.addChild(cyanSprite);

      this.ghosts.push({
        active: false,
        life: 0,
        maxLife: 0.18,
        x: 0,
        y: 0,
        dirX: 1,
        dirY: 0,
        cyanSprite,
        magentaSprite,
      });
    }
  }

  /** Resets cape trail & clears ghosts at given isometric screen coordinates `(isoX, isoY)`. */
  reset(isoX: number, isoY: number): void {
    for (let i = 0; i < CAPE_NODES; i++) {
      const nx = isoX - i * SEGMENT_LEN;
      this.nodeX[i] = nx;
      this.nodeY[i] = isoY;
      this.prevNodeX[i] = nx;
      this.prevNodeY[i] = isoY;
    }
    this.initialized = true;
    this.dashGhostAccum = 0;
    this.ramConeSprite.visible = false;
    this.mountFallbackSprite.visible = false;
    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i]!;
      g.active = false;
      g.cyanSprite.visible = false;
      g.magentaSprite.visible = false;
    }
    this.ghostLines.clear();
  }

  /**
   * Spawns a chromatic dash echo at isometric position `(isoX, isoY)` with isometric direction `(isoDirX, isoDirY)`.
   * Uses true left/right Knight/Warhorse sprites with positive `scale.x > 0` so Spider-Verse cel shading never flips!
   */
  spawnDashGhost(
    isoX: number,
    isoY: number,
    isoDirX: number,
    isoDirY: number,
    classId: string,
    reducedFlash: boolean,
    isMounted = false,
    facingLeft?: boolean,
  ): void {
    let slot = this.ghosts[0]!;
    let lowestLife = Infinity;
    for (let i = 0; i < this.ghosts.length; i++) {
      const candidate = this.ghosts[i]!;
      if (!candidate.active) {
        slot = candidate;
        break;
      }
      if (candidate.life < lowestLife) {
        lowestLife = candidate.life;
        slot = candidate;
      }
    }

    const len = Math.hypot(isoDirX, isoDirY) || 1;
    const ndx = isoDirX / len;
    const ndy = isoDirY / len;
    const resolvedLeft = facingLeft !== undefined ? facingLeft : ndx < -0.08;

    const useMedieval = this.registry.hasMedievalAtlas();
    const dashKey = isMounted
      ? 'mount_mounted_1'
      : classId === 'huntress_archer'
        ? 'hero_archer_dash'
        : 'hero_knight_dash';
    const medievalTex = useMedieval
      ? this.registry.getMedievalFlashTexture(dashKey, resolvedLeft)
      : null;
    const heroTex = medievalTex ?? this.registry.getFlashTexture(this.registry.getHeroKey(classId));

    slot.active = true;
    slot.maxLife = 0.2;
    slot.life = slot.maxLife;
    slot.x = isoX;
    slot.y = medievalTex ? isoY + 8 : isoY;
    slot.dirX = ndx;
    slot.dirY = ndy;

    slot.cyanSprite.texture = heroTex;
    slot.magentaSprite.texture = heroTex;
    slot.cyanSprite.visible = true;
    slot.magentaSprite.visible = !reducedFlash;

    if (medievalTex) {
      const targetScale = isMounted
        ? 108 / 194
        : classId === 'huntress_archer'
          ? 74 / 135
          : 76 / 146;
      const anchorY = isMounted ? 0.78 : 0.72;
      slot.cyanSprite.anchor.set(0.5, anchorY);
      slot.magentaSprite.anchor.set(0.5, anchorY);
      slot.cyanSprite.scale.set(targetScale * 1.06, targetScale * 0.96);
      slot.magentaSprite.scale.set(targetScale * 1.06, targetScale * 0.96);
    } else {
      const flipX = resolvedLeft ? -1 : 1;
      slot.cyanSprite.anchor.set(0.5, 0.5);
      slot.magentaSprite.anchor.set(0.5, 0.5);
      slot.cyanSprite.scale.set(flipX * 1.08, 0.94);
      slot.magentaSprite.scale.set(flipX * 1.08, 0.94);
    }
  }

  /**
   * Updates cape physics, Warhorse ram cone, and dash ghosts in 2:1 isometric coordinates `(heroIsoX, heroIsoY)`.
   */
  update(
    player: Readonly<PlayerState>,
    heroIsoX: number,
    heroIsoY: number,
    dt: number,
    reducedFlash: boolean,
    heroFacingLeft = false,
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.animClock += safeDt;

    if (!this.initialized) {
      this.reset(heroIsoX, heroIsoY);
    }

    if (Math.hypot(heroIsoX - this.nodeX[0]!, heroIsoY - this.nodeY[0]!) > 260) {
      this.reset(heroIsoX, heroIsoY);
    }

    const isMounted = player.mountActiveTimer > 0;

    // 1. Periodic chromatic Knight afterimages while dashing (true left/right texture, positive scale.x!)
    if (player.dashActiveTimer > 0) {
      this.dashGhostAccum += safeDt;
      if (this.dashGhostAccum >= 0.036) {
        this.dashGhostAccum = 0;
        const isoDash = worldDirToIsoDir(player.dashDirX, player.dashDirY, this.isoDirScratch);
        this.spawnDashGhost(
          heroIsoX,
          heroIsoY,
          isoDash.x || 1,
          isoDash.y,
          player.classId,
          reducedFlash,
          isMounted,
          heroFacingLeft,
        );
      }
    } else {
      this.dashGhostAccum = 0.036;
    }

    // 2. Step Verlet Cape Physics Ribbon in iso space
    this.stepCapeVerlet(player, heroIsoX, heroIsoY, safeDt, heroFacingLeft);
    this.drawCapeRibbon(player);

    // 3. Render Mounted Warhorse Speed-Lines + Blazing Solar-Gold `vfx_ram_cone` along iso angle
    this.updateMountVisual(player, heroIsoX, heroIsoY);

    // 4. Update decaying Cyan/Magenta Chromatic Dash Ghosts
    this.updateDashGhosts(safeDt, reducedFlash);
  }

  private stepCapeVerlet(
    player: Readonly<PlayerState>,
    heroIsoX: number,
    heroIsoY: number,
    dt: number,
    heroFacingLeft: boolean,
  ): void {
    const isoAim = worldDirToIsoDir(
      Math.cos(player.aimAngle),
      Math.sin(player.aimAngle),
      this.isoDirScratch,
    );
    const isoVx = worldToIsoX(player.vx, player.vy);
    const isoVy = worldToIsoY(player.vx, player.vy);
    const isoSpeed = Math.hypot(isoVx, isoVy);

    const isMounted = player.mountActiveTimer > 0;
    const isMedieval = this.registry.hasMedievalAtlas();

    const shoulderYOffset = isMedieval ? (isMounted ? -36 : -24) : isMounted ? -10 : -3;
    const backOffset = isMounted ? 14 : 7;
    const faceSign = heroFacingLeft ? -1 : 1;
    const anchorX = heroIsoX - faceSign * backOffset;
    const anchorY = heroIsoY + shoulderYOffset - isoAim.y * 2;

    this.nodeX[0] = anchorX;
    this.nodeY[0] = anchorY;
    this.prevNodeX[0] = anchorX;
    this.prevNodeY[0] = anchorY;

    const windStrength = player.dashActiveTimer > 0 ? 480 : isMounted ? 380 : 140;
    const dirX = isoSpeed > 12 ? -isoVx / isoSpeed : -faceSign;
    const dirY = isoSpeed > 12 ? -isoVy / isoSpeed : 0.15;
    const perpX = -dirY;
    const perpY = dirX;

    const damping = 0.84;
    const dtSq = dt * dt;

    for (let i = 1; i < CAPE_NODES; i++) {
      const x = this.nodeX[i]!;
      const y = this.nodeY[i]!;
      const vx = (x - this.prevNodeX[i]!) * damping;
      const vy = (y - this.prevNodeY[i]!) * damping;
      this.prevNodeX[i] = x;
      this.prevNodeY[i] = y;

      const wave = Math.sin(this.animClock * 17 - i * 1.15) * (26 + isoSpeed * 0.15);
      const ax = dirX * windStrength + perpX * wave;
      const ay = dirY * windStrength + perpY * wave + 38;

      this.nodeX[i] = x + vx + ax * dtSq;
      this.nodeY[i] = y + vy + ay * dtSq;
    }

    const segLen =
      player.dashActiveTimer > 0
        ? SEGMENT_LEN * 1.32
        : isMounted
          ? SEGMENT_LEN * 1.24
          : SEGMENT_LEN;
    for (let iter = 0; iter < 3; iter++) {
      this.nodeX[0] = anchorX;
      this.nodeY[0] = anchorY;
      for (let i = 1; i < CAPE_NODES; i++) {
        const dx = this.nodeX[i]! - this.nodeX[i - 1]!;
        const dy = this.nodeY[i]! - this.nodeY[i - 1]!;
        const dist = Math.hypot(dx, dy) || 0.0001;
        const diff = (dist - segLen) / dist;
        if (i === 1) {
          this.nodeX[i]! -= dx * diff;
          this.nodeY[i]! -= dy * diff;
        } else {
          this.nodeX[i - 1]! += dx * diff * 0.35;
          this.nodeY[i - 1]! += dy * diff * 0.35;
          this.nodeX[i]! -= dx * diff * 0.65;
          this.nodeY[i]! -= dy * diff * 0.65;
        }
      }
    }
  }

  private getCapeColors(
    player: Readonly<PlayerState>,
  ): { fill: number; highlight: number; lining: number } {
    const capeId = player.equippedGear.cape;
    if (capeId === 'afterimage_cloak' || capeId === 'afterimage_mantle') {
      return {
        fill: COMIC_PALETTE.violetNum,
        highlight: 0xc98bff,
        lining: COMIC_PALETTE.cyanNum,
      };
    }
    if (player.classId === 'huntress_archer') {
      return {
        fill: 0x165b44,
        highlight: 0x34d399,
        lining: COMIC_PALETTE.ivoryPlateNum,
      };
    }
    if (player.classId === 'arc_smith') {
      return {
        fill: COMIC_PALETTE.cobaltNum,
        highlight: 0x73b0ff,
        lining: COMIC_PALETTE.goldNum,
      };
    }
    if (player.classId === 'hex_broker') {
      return {
        fill: COMIC_PALETTE.violetNum,
        highlight: 0xc77dff,
        lining: COMIC_PALETTE.goldNum,
      };
    }
    return {
      fill: COMIC_PALETTE.ivoryPlateNum,
      highlight: 0xffffff,
      lining: COMIC_PALETTE.goldNum,
    };
  }

  private drawCapeRibbon(player: Readonly<PlayerState>): void {
    const g = this.capeGraphics;
    g.clear();

    const colors = this.getCapeColors(player);
    const isMounted = player.mountActiveTimer > 0;
    const widthMult = isMounted ? 1.15 : 0.92;

    for (let i = 0; i < CAPE_NODES; i++) {
      const t = i / (CAPE_NODES - 1);
      const halfW = (i === CAPE_NODES - 1 ? 3.5 : 7.5 + t * 7.2) * widthMult;
      const prevIdx = Math.max(0, i - 1);
      const nextIdx = Math.min(CAPE_NODES - 1, i + 1);
      let tx = this.nodeX[nextIdx]! - this.nodeX[prevIdx]!;
      let ty = this.nodeY[nextIdx]! - this.nodeY[prevIdx]!;
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;
      const nx = -ty;
      const ny = tx;
      this.leftX[i] = this.nodeX[i]! + nx * halfW;
      this.leftY[i] = this.nodeY[i]! + ny * halfW;
      this.rightX[i] = this.nodeX[i]! - nx * halfW;
      this.rightY[i] = this.nodeY[i]! - ny * halfW;
    }

    let p = 0;
    for (let i = 0; i < CAPE_NODES; i++) {
      this.polyBuf[p++] = this.leftX[i]!;
      this.polyBuf[p++] = this.leftY[i]!;
    }
    const tailDx = this.nodeX[CAPE_NODES - 1]! - this.nodeX[CAPE_NODES - 2]!;
    const tailDy = this.nodeY[CAPE_NODES - 1]! - this.nodeY[CAPE_NODES - 2]!;
    this.polyBuf[p++] = this.nodeX[CAPE_NODES - 1]! + tailDx * 0.75;
    this.polyBuf[p++] = this.nodeY[CAPE_NODES - 1]! + tailDy * 0.75;
    for (let i = CAPE_NODES - 1; i >= 0; i--) {
      this.polyBuf[p++] = this.rightX[i]!;
      this.polyBuf[p++] = this.rightY[i]!;
    }

    g.poly(this.polyBuf, true)
      .fill({ color: colors.fill, alpha: 0.98 })
      .stroke({ width: 3, color: COMIC_PALETTE.inkNum, join: 'round', cap: 'round' });

    const steppedJitter = Math.floor(this.animClock * 12) % 2 === 0 ? 0.36 : 0.46;
    g.moveTo(this.leftX[0]!, this.leftY[0]!);
    for (let i = 1; i < CAPE_NODES; i++) {
      g.lineTo(this.leftX[i]!, this.leftY[i]!);
    }
    for (let i = CAPE_NODES - 1; i >= 0; i--) {
      const mx = this.leftX[i]! + (this.rightX[i]! - this.leftX[i]!) * steppedJitter;
      const my = this.leftY[i]! + (this.rightY[i]! - this.leftY[i]!) * steppedJitter;
      g.lineTo(mx, my);
    }
    g.closePath().fill({ color: colors.highlight, alpha: 0.55 });

    g.moveTo(this.rightX[1]!, this.rightY[1]!);
    for (let i = 2; i < CAPE_NODES; i++) {
      g.lineTo(this.rightX[i]!, this.rightY[i]!);
    }
    g.stroke({ width: 2.5, color: colors.lining, alpha: 0.96, cap: 'round' });
  }

  private updateMountVisual(player: Readonly<PlayerState>, heroIsoX: number, heroIsoY: number): void {
    const g = this.mountSpeedLines;
    g.clear();

    if (player.mountActiveTimer <= 0) {
      this.mountFallbackSprite.visible = false;
      this.ramConeSprite.visible = false;
      return;
    }

    const isoVx = worldToIsoX(player.vx, player.vy);
    const isoVy = worldToIsoY(player.vx, player.vy);
    const isoSpeed = Math.hypot(isoVx, isoVy);
    const isoAngle =
      isoSpeed > 12 ? Math.atan2(isoVy, isoVx) : worldAngleToIsoAngle(player.facingAngle);
    const isMedieval = this.registry.hasMedievalAtlas();
    const isManta = player.mountId === 'gale_manta';

    if (!isMedieval) {
      const mountKey: SpriteKey = isManta ? 'mount_gale_manta' : 'mount_volt_strider';
      this.mountFallbackSprite.texture = this.registry.getTexture(mountKey);
      this.mountFallbackSprite.visible = true;
      this.mountFallbackSprite.position.set(heroIsoX, heroIsoY + 4);
      this.mountFallbackSprite.rotation = isoAngle;
      const stepPulse = Math.floor(this.animClock * 12) % 2 === 0 ? 1.03 : 0.97;
      this.mountFallbackSprite.scale.set(1.06 * stepPulse, 0.96 / stepPulse);
    } else {
      this.mountFallbackSprite.visible = false;
    }

    const ramTex = this.registry.getMedievalTexture('vfx_ram_cone');
    if (ramTex) {
      this.ramConeSprite.texture = ramTex;
      this.ramConeSprite.visible = true;
      const cos = Math.cos(isoAngle);
      const sin = Math.sin(isoAngle);
      this.ramConeSprite.position.set(heroIsoX + cos * 24, heroIsoY - 14 + sin * 16);
      this.ramConeSprite.rotation = isoAngle;
      const stepPulse = Math.floor(this.animClock * 15) % 2 === 0 ? 1.06 : 0.94;
      const sc = 0.64 * stepPulse;
      this.ramConeSprite.scale.set(sc * 1.08, sc * 0.88);
      this.ramConeSprite.tint = isManta ? COMIC_PALETTE.emeraldNum : 0xffffff;
      this.ramConeSprite.alpha = 0.92;
    } else {
      this.ramConeSprite.visible = false;
    }

    const backX = -Math.cos(isoAngle);
    const backY = -Math.sin(isoAngle);
    const perpX = -backY;
    const perpY = backX;
    const lineColor = isManta ? COMIC_PALETTE.emeraldNum : COMIC_PALETTE.goldNum;
    const stepPhase = Math.floor(this.animClock * 16);

    for (let i = 0; i < 6; i++) {
      const lateral = (i - 2.5) * 14 + (((stepPhase + i * 3) % 3) - 1) * 3;
      const startDist = 30 + ((stepPhase * 7 + i * 11) % 16);
      const length = 32 + ((i * 9) % 22);
      const sx = heroIsoX + backX * startDist + perpX * lateral;
      const sy = heroIsoY - 8 + backY * startDist + perpY * lateral;
      const ex = sx + backX * length;
      const ey = sy + backY * length;
      g.moveTo(sx, sy).lineTo(ex, ey).stroke({
        width: i % 2 === 0 ? 3 : 1.8,
        color: i === 2 || i === 3 ? COMIC_PALETTE.paperWhiteNum : lineColor,
        alpha: 0.85,
        cap: 'round',
      });
    }
  }

  private updateDashGhosts(dt: number, reducedFlash: boolean): void {
    const g = this.ghostLines;
    g.clear();

    for (let i = 0; i < this.ghosts.length; i++) {
      const slot = this.ghosts[i]!;
      if (!slot.active) continue;

      slot.life -= dt;
      if (slot.life <= 0) {
        slot.active = false;
        slot.cyanSprite.visible = false;
        slot.magentaSprite.visible = false;
        continue;
      }

      const ratio = slot.life / slot.maxLife;
      const alpha = Math.ceil(ratio * 4) * 0.17;
      const splitPx = reducedFlash ? 0 : 5 * (1.2 - ratio * 0.5);
      const perpX = -slot.dirY;
      const perpY = slot.dirX;

      slot.cyanSprite.position.set(slot.x - splitPx, slot.y - splitPx * 0.25);
      slot.cyanSprite.alpha = alpha;

      slot.magentaSprite.visible = !reducedFlash;
      slot.magentaSprite.position.set(slot.x + splitPx, slot.y + splitPx * 0.25);
      slot.magentaSprite.alpha = alpha * 0.85;

      for (let k = -1; k <= 1; k++) {
        const ox = slot.x + perpX * k * 12;
        const oy = slot.y - 14 + perpY * k * 12;
        const len = 24 * ratio;
        g.moveTo(ox, oy)
          .lineTo(ox - slot.dirX * len, oy - slot.dirY * len)
          .stroke({
            width: k === 0 ? 2.8 : 1.8,
            color: k === 0 ? COMIC_PALETTE.paperWhiteNum : COMIC_PALETTE.cyanNum,
            alpha: alpha * 0.94,
            cap: 'round',
          });
      }
    }
  }

  destroy(): void {
    this.underHeroContainer.destroy({ children: true });
    this.overHeroContainer.destroy({ children: true });
    this.ghostContainer.destroy({ children: true });
  }
}
