import type { PlayerState } from '@sim/types';
import { Container, Graphics, Sprite } from 'pixi.js';
import { COMIC_PALETTE } from './ProceduralComicAtlas';
import type { SpriteKey, TextureRegistry } from './TextureRegistry';

const CAPE_NODES = 7;
const SEGMENT_LEN = 6.2;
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
 * Renders three signature Spider-Verse kinetic Hero visuals:
 * 1. 7-node Verlet spring-chain Comic Cape Ribbon (`#0B0A14` ink shell + vibrant cloth + `#FFE600` lining).
 * 2. Dynamic Mount Silhouette beneath Hero during Mount Surge + stepped 12 FPS comic speed-lines.
 * 3. Pooled Chromatic-Aberration Cyan (`#00F0FF`) / Magenta (`#FF1E6E`) Dash ghost trails.
 */
export class CapeRibbonRenderer {
  public readonly underHeroContainer = new Container();
  public readonly ghostContainer = new Container();

  private readonly registry: TextureRegistry;
  private readonly capeGraphics = new Graphics();
  private readonly mountSpeedLines = new Graphics();
  private readonly ghostLines = new Graphics();
  private readonly mountSprite: Sprite;

  // Pre-allocated Verlet ribbon coordinates (zero per-frame allocations)
  private readonly nodeX = new Float32Array(CAPE_NODES);
  private readonly nodeY = new Float32Array(CAPE_NODES);
  private readonly prevNodeX = new Float32Array(CAPE_NODES);
  private readonly prevNodeY = new Float32Array(CAPE_NODES);
  private readonly leftX = new Float32Array(CAPE_NODES);
  private readonly leftY = new Float32Array(CAPE_NODES);
  private readonly rightX = new Float32Array(CAPE_NODES);
  private readonly rightY = new Float32Array(CAPE_NODES);
  private readonly polyBuf = new Array<number>(CAPE_NODES * 4 + 2);

  private readonly ghosts: DashGhostSlot[] = [];
  private initialized = false;
  private dashGhostAccum = 0;
  private animClock = 0;

  constructor(registry: TextureRegistry) {
    this.registry = registry;

    this.mountSprite = new Sprite(registry.getTexture('mount_volt_strider'));
    this.mountSprite.anchor.set(0.5, 0.5);
    this.mountSprite.visible = false;

    this.underHeroContainer.addChild(this.mountSpeedLines);
    this.underHeroContainer.addChild(this.mountSprite);
    this.underHeroContainer.addChild(this.capeGraphics);

    this.ghostContainer.addChild(this.ghostLines);

    for (let i = 0; i < GHOST_POOL_SIZE; i++) {
      const cyanSprite = new Sprite(registry.getTexture('hero_vanguard'));
      cyanSprite.anchor.set(0.5, 0.5);
      cyanSprite.tint = COMIC_PALETTE.cyanNum;
      cyanSprite.visible = false;

      const magentaSprite = new Sprite(registry.getTexture('hero_vanguard'));
      magentaSprite.anchor.set(0.5, 0.5);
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

  reset(x: number, y: number): void {
    for (let i = 0; i < CAPE_NODES; i++) {
      const nx = x - i * SEGMENT_LEN;
      this.nodeX[i] = nx;
      this.nodeY[i] = y;
      this.prevNodeX[i] = nx;
      this.prevNodeY[i] = y;
    }
    this.initialized = true;
    this.dashGhostAccum = 0;
    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i]!;
      g.active = false;
      g.cyanSprite.visible = false;
      g.magentaSprite.visible = false;
    }
    this.ghostLines.clear();
  }

  spawnDashGhost(
    x: number,
    y: number,
    dirX: number,
    dirY: number,
    classId: string,
    reducedFlash: boolean,
  ): void {
    // Pick free or oldest ghost slot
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

    const heroTex = this.registry.getFlashTexture(this.registry.getHeroKey(classId));
    const len = Math.hypot(dirX, dirY) || 1;
    slot.active = true;
    slot.maxLife = 0.19;
    slot.life = slot.maxLife;
    slot.x = x;
    slot.y = y;
    slot.dirX = dirX / len;
    slot.dirY = dirY / len;

    slot.cyanSprite.texture = heroTex;
    slot.magentaSprite.texture = heroTex;
    slot.cyanSprite.visible = true;
    slot.magentaSprite.visible = !reducedFlash;

    const flipX = dirX < -0.15 ? -1 : 1;
    slot.cyanSprite.scale.set(flipX * 1.08, 0.94);
    slot.magentaSprite.scale.set(flipX * 1.08, 0.94);
  }

  update(
    player: Readonly<PlayerState>,
    heroX: number,
    heroY: number,
    dt: number,
    reducedFlash: boolean,
  ): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.animClock += safeDt;

    if (!this.initialized) {
      this.reset(heroX, heroY);
    }

    // Teleport safety check (new run / hub swap)
    if (Math.hypot(heroX - this.nodeX[0]!, heroY - this.nodeY[0]!) > 260) {
      this.reset(heroX, heroY);
    }

    // 1. Spawn periodic chromatic ghost snapshots while dash is active
    if (player.dashActiveTimer > 0) {
      this.dashGhostAccum += safeDt;
      if (this.dashGhostAccum >= 0.036) {
        this.dashGhostAccum = 0;
        this.spawnDashGhost(
          heroX,
          heroY,
          player.dashDirX,
          player.dashDirY,
          player.classId,
          reducedFlash,
        );
      }
    } else {
      this.dashGhostAccum = 0.036;
    }

    // 2. Step Verlet Cape Physics Ribbon (smooth 60 FPS position, snappy comic flutter)
    this.stepCapeVerlet(player, heroX, heroY, safeDt);
    this.drawCapeRibbon(player);

    // 3. Render Mount Silhouette + Comic Speed-Lines when Mount Surge is active
    this.updateMountVisual(player, heroX, heroY);

    // 4. Update decaying Cyan/Magenta Chromatic Dash Ghosts + speed lines
    this.updateDashGhosts(safeDt, reducedFlash);
  }

  private stepCapeVerlet(
    player: Readonly<PlayerState>,
    heroX: number,
    heroY: number,
    dt: number,
  ): void {
    const facingX = Math.cos(player.facingAngle);
    const facingY = Math.sin(player.facingAngle);
    const mountLift = player.mountActiveTimer > 0 ? -7 : 0;

    // Anchor node 0 at hero shoulders
    const anchorX = heroX - facingX * 6;
    const anchorY = heroY + mountLift - 3 - facingY * 3;

    this.nodeX[0] = anchorX;
    this.nodeY[0] = anchorY;
    this.prevNodeX[0] = anchorX;
    this.prevNodeY[0] = anchorY;

    const speed = Math.hypot(player.vx, player.vy);
    const windStrength = player.dashActiveTimer > 0 ? 420 : player.mountActiveTimer > 0 ? 290 : 120;
    const dirX = speed > 15 ? -player.vx / speed : -facingX;
    const dirY = speed > 15 ? -player.vy / speed : -facingY;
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

      const wave = Math.sin(this.animClock * 16 - i * 1.15) * (24 + speed * 0.14);
      const ax = dirX * windStrength + perpX * wave;
      const ay = dirY * windStrength + perpY * wave + 32; // slight comic gravity drape

      this.nodeX[i] = x + vx + ax * dtSq;
      this.nodeY[i] = y + vy + ay * dtSq;
    }

    // Distance constraints (3 crisp iterations)
    const segLen = player.dashActiveTimer > 0 ? SEGMENT_LEN * 1.28 : SEGMENT_LEN;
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

  private getCapeColors(player: Readonly<PlayerState>): { fill: number; highlight: number; lining: number } {
    const capeId = player.equippedGear.cape;
    if (capeId === 'afterimage_cloak' || capeId === 'afterimage_mantle') {
      return {
        fill: COMIC_PALETTE.violetNum,
        highlight: 0xc98bff,
        lining: COMIC_PALETTE.cyanNum,
      };
    }
    if (capeId === 'slipstream_mantle') {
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
        fill: COMIC_PALETTE.crimsonCapeNum,
        highlight: 0xff7b66,
        lining: COMIC_PALETTE.goldNum,
      };
    }
    return {
      fill: COMIC_PALETTE.crimsonCapeNum,
      highlight: 0xff7b66,
      lining: COMIC_PALETTE.goldNum,
    };
  }

  private drawCapeRibbon(player: Readonly<PlayerState>): void {
    const g = this.capeGraphics;
    g.clear();

    const colors = this.getCapeColors(player);
    // Compute left/right tapered ribbon edges
    for (let i = 0; i < CAPE_NODES; i++) {
      const t = i / (CAPE_NODES - 1);
      const halfW = i === CAPE_NODES - 1 ? 3.5 : 8.5 + t * 7.5;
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

    // Build closed polygon into pre-allocated polyBuf (left edge forward, jagged comic tail tip, right edge backward)
    let p = 0;
    for (let i = 0; i < CAPE_NODES; i++) {
      this.polyBuf[p++] = this.leftX[i]!;
      this.polyBuf[p++] = this.leftY[i]!;
    }
    // Pointed Spider-Verse tail notch
    const tailDx = this.nodeX[CAPE_NODES - 1]! - this.nodeX[CAPE_NODES - 2]!;
    const tailDy = this.nodeY[CAPE_NODES - 1]! - this.nodeY[CAPE_NODES - 2]!;
    this.polyBuf[p++] = this.nodeX[CAPE_NODES - 1]! + tailDx * 0.75;
    this.polyBuf[p++] = this.nodeY[CAPE_NODES - 1]! + tailDy * 0.75;
    for (let i = CAPE_NODES - 1; i >= 0; i--) {
      this.polyBuf[p++] = this.rightX[i]!;
      this.polyBuf[p++] = this.rightY[i]!;
    }

    // Pass 1 & 2: Bold comic fill + crisp #0B0A14 ink shell
    g.poly(this.polyBuf, true)
      .fill({ color: colors.fill, alpha: 0.98 })
      .stroke({ width: 3, color: COMIC_PALETTE.inkNum, join: 'round', cap: 'round' });

    // Pass 3: Stepped 12 FPS cel-highlight strip along upper ribbon side
    const steppedJitter = Math.floor(this.animClock * 12) % 2 === 0 ? 0.35 : 0.45;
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

    // Pass 4: Crisp inner gold/cyan lining trim edge
    g.moveTo(this.rightX[1]!, this.rightY[1]!);
    for (let i = 2; i < CAPE_NODES; i++) {
      g.lineTo(this.rightX[i]!, this.rightY[i]!);
    }
    g.stroke({ width: 2.2, color: colors.lining, alpha: 0.95, cap: 'round' });
  }

  private updateMountVisual(player: Readonly<PlayerState>, heroX: number, heroY: number): void {
    const g = this.mountSpeedLines;
    g.clear();

    if (player.mountActiveTimer <= 0) {
      this.mountSprite.visible = false;
      return;
    }

    const mountKey: SpriteKey =
      player.mountId === 'gale_manta' ? 'mount_gale_manta' : 'mount_volt_strider';
    this.mountSprite.texture = this.registry.getTexture(mountKey);
    this.mountSprite.visible = true;
    this.mountSprite.position.set(heroX, heroY + 6);

    const speed = Math.hypot(player.vx, player.vy);
    const angle = speed > 15 ? Math.atan2(player.vy, player.vx) : player.facingAngle;
    this.mountSprite.rotation = angle;

    // Stepped 12 FPS comic rumble scale
    const stepPulse = Math.floor(this.animClock * 12) % 2 === 0 ? 1.03 : 0.97;
    this.mountSprite.scale.set(1.06 * stepPulse, 0.96 / stepPulse);

    // Angled comic speed-lines streaming behind mount
    const backX = -Math.cos(angle);
    const backY = -Math.sin(angle);
    const perpX = -backY;
    const perpY = backX;
    const lineColor = mountKey === 'mount_gale_manta' ? COMIC_PALETTE.emeraldNum : COMIC_PALETTE.cyanNum;
    const stepPhase = Math.floor(this.animClock * 15);

    for (let i = 0; i < 5; i++) {
      const lateral = ((i - 2) * 13) + (((stepPhase + i * 3) % 3) - 1) * 3;
      const startDist = 26 + ((stepPhase * 7 + i * 11) % 14);
      const length = 26 + ((i * 9) % 18);
      const sx = heroX + backX * startDist + perpX * lateral;
      const sy = heroY + 6 + backY * startDist + perpY * lateral;
      const ex = sx + backX * length;
      const ey = sy + backY * length;
      g.moveTo(sx, sy).lineTo(ex, ey).stroke({
        width: i % 2 === 0 ? 2.5 : 1.6,
        color: i === 2 ? COMIC_PALETTE.goldNum : lineColor,
        alpha: 0.78,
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
      // Stepped comic alpha snap
      const alpha = Math.ceil(ratio * 4) * 0.16;
      const splitPx = reducedFlash ? 0 : 4.5 * (1.2 - ratio * 0.5);
      const perpX = -slot.dirY;
      const perpY = slot.dirX;

      slot.cyanSprite.position.set(slot.x - splitPx, slot.y - splitPx * 0.25);
      slot.cyanSprite.alpha = alpha;

      slot.magentaSprite.visible = !reducedFlash;
      slot.magentaSprite.position.set(slot.x + splitPx, slot.y + splitPx * 0.25);
      slot.magentaSprite.alpha = alpha * 0.85;

      // Crisp hand-inked dash speed lines behind each ghost
      for (let k = -1; k <= 1; k++) {
        const ox = slot.x + perpX * k * 10;
        const oy = slot.y + perpY * k * 10;
        const len = 18 * ratio;
        g.moveTo(ox, oy)
          .lineTo(ox - slot.dirX * len, oy - slot.dirY * len)
          .stroke({
            width: k === 0 ? 2.4 : 1.5,
            color: k === 0 ? COMIC_PALETTE.paperWhiteNum : COMIC_PALETTE.cyanNum,
            alpha: alpha * 0.9,
            cap: 'round',
          });
      }
    }
  }

  destroy(): void {
    this.underHeroContainer.destroy({ children: true });
    this.ghostContainer.destroy({ children: true });
  }
}
