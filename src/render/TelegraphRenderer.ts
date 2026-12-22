import {
  ISO_ELLIPSE_RX,
  ISO_ELLIPSE_RY,
  screenDirToWorldDir,
  worldToIsoX,
  worldToIsoY,
} from '@engine/IsoProjection';
import type { TouchAimPreview } from '@input/types';
import type { VisualSettings } from '@sim/meta/SaveSchema';
import type { EnemyState, ISimWorld } from '@sim/types';
import { Graphics } from 'pixi.js';
import { COMIC_PALETTE, hexToNumber } from './ProceduralComicAtlas';

/**
 * Renders all ground telegraphs, friendly/enemy hazard zones, Boss 560u containment ring,
 * Shielder 120-degree frontal energy arcs & buff tethers, Extraction Pad emerald beacon,
 * Risk Shrine aura, and 60 FPS Touch Drag-Aim previews honestly projected onto the
 * 2:1 Dimetric Isometric ground plane (`ISO_SCALE_X = 0.78`, `ISO_SCALE_Y = 0.39`).
 *
 * Splits output across three Z-layered Graphics nodes:
 * - `groundLayer` (Layer 2): Ground telegraphs, friendly hazards, Extraction Pad, Risk Shrine, Boss ring.
 * - `entityOverlayLayer` (Layer 5b): Shielder frontal arcs, buff tethers & Touch Drag-Aim previews.
 * - `lethalTopLayer` (Layer 7): Enemy shockwave rings & Boss rotating cross-beams (ALWAYS above player VFX!).
 */
export class TelegraphRenderer {
  public readonly groundLayer = new Graphics();
  public readonly entityOverlayLayer = new Graphics();
  public readonly lethalTopLayer = new Graphics();

  private readonly enemyLookup = new Map<number, EnemyState>();
  private readonly dirScratch = { x: 1, y: 0 };
  private clock = 0;

  render(
    world: ISimWorld,
    dt: number,
    settings: VisualSettings,
    heroWorldX = world.player.x,
    heroWorldY = world.player.y,
    touchAimPreview?: Readonly<TouchAimPreview>,
  ): void {
    this.clock += dt;
    const g = this.groundLayer;
    const eOverlay = this.entityOverlayLayer;
    const lethal = this.lethalTopLayer;

    g.clear();
    eOverlay.clear();
    lethal.clear();

    const halftoneOn = settings.halftoneIntensity !== 'off';
    const vfxCap = settings.playerVfxOpacity;

    // 1. Extraction Pad & Risk Shrine (or Walkable Camp Sanctuary stations + warm hearth firelight!)
    if (world.map.isCamp) {
      this.drawCampSanctuaryFloor(world, g, halftoneOn);
    } else {
      this.drawInteractables(world, g, halftoneOn);
    }

    // 2. Boss 560u Soft Containment Ring (2:1 isometric ellipse + 24 clock ticks)
    if (world.boss.active) {
      this.drawBossContainmentRing(world, g);
    }

    // 3. Hazards: friendly zones alpha-capped on ground; enemy lethal rings/beams on TOP layer!
    this.drawHazards(world, g, lethal, vfxCap, halftoneOn);

    // 4. Fill-to-Edge Enemy Danger Telegraphs (2:1 isometric ellipses, cones, lanes, rings)
    this.drawTelegraphs(world, g, halftoneOn);

    // 5. Shielder 120-degree Frontal Energy Arcs & Buff Tethers
    this.drawShielderArcsAndTethers(world, eOverlay);

    // 5b. Halls of Torment 2:1 Isometric Aim Cone & Directional Pointer (hidden in Camp)
    if (!world.map.isCamp && world.phase === 'running') {
      this.drawHeroAimIndicator(world, eOverlay, heroWorldX, heroWorldY);
    }

    // 6. Crisp 60 FPS Isometric Touch Drag-Aim Preview (honest world-to-iso geometry)
    if (touchAimPreview && touchAimPreview.active && touchAimPreview.slot) {
      this.drawTouchAimPreview(world, eOverlay, heroWorldX, heroWorldY, touchAimPreview);
    }
  }

  /** Draws a polyline arc in 2:1 isometric space matching exact orthogonal world circle points. */
  private traceIsoArc(
    g: Graphics,
    wx: number,
    wy: number,
    radius: number,
    a0: number,
    a1: number,
    steps = 18,
    moveToFirst = true,
  ): void {
    const n = Math.max(4, steps);
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const px = wx + Math.cos(a) * radius;
      const py = wy + Math.sin(a) * radius;
      const ix = worldToIsoX(px, py);
      const iy = worldToIsoY(px, py);
      if (i === 0 && moveToFirst) g.moveTo(ix, iy);
      else g.lineTo(ix, iy);
    }
  }

  /** Traces a closed pie wedge projected onto the 2:1 isometric floor. */
  private traceIsoWedge(
    g: Graphics,
    wx: number,
    wy: number,
    radius: number,
    a0: number,
    a1: number,
    steps = 20,
  ): void {
    g.moveTo(worldToIsoX(wx, wy), worldToIsoY(wx, wy));
    this.traceIsoArc(g, wx, wy, radius, a0, a1, steps, false);
    g.closePath();
  }

  /** Traces a closed quad defined by 4 orthogonal world points projected into 2:1 iso space. */
  private traceIsoQuad(
    g: Graphics,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
  ): void {
    g.poly(
      [
        worldToIsoX(x0, y0),
        worldToIsoY(x0, y0),
        worldToIsoX(x1, y1),
        worldToIsoY(x1, y1),
        worldToIsoX(x2, y2),
        worldToIsoY(x2, y2),
        worldToIsoX(x3, y3),
        worldToIsoY(x3, y3),
      ],
      true,
    );
  }

  /**
   * Renders the living *Halls of Torment*-style Campfire Sanctuary ground rings:
   * - Warm pulsing amber-gold hearth light around the central Campfire (700, 580)
   * - Subtle anvil ember glow beside the West Armory rack (405, 575)
   * - Interactive 2:1 isometric rings for all 4 camp stations + Raid Gate channel progress arc!
   */
  private drawCampSanctuaryFloor(world: ISimWorld, g: Graphics, halftoneOn: boolean): void {
    const steppedSpin = Math.floor(this.clock * 12) * 0.12;
    const firePulse = 0.94 + 0.08 * Math.sin(this.clock * 7.5) + 0.04 * Math.sin(this.clock * 15.2);

    // 1. Central Campfire warm hearth light pool at (700, 580)
    const fIx = worldToIsoX(700, 580);
    const fIy = worldToIsoY(700, 580);
    g.ellipse(fIx, fIy, 165 * ISO_ELLIPSE_RX * firePulse, 165 * ISO_ELLIPSE_RY * firePulse).fill({
      color: 0xff8c1a,
      alpha: 0.08,
    });
    g.ellipse(fIx, fIy, 98 * ISO_ELLIPSE_RX * firePulse, 98 * ISO_ELLIPSE_RY * firePulse).fill({
      color: 0xffb703,
      alpha: 0.13,
    });
    g.ellipse(fIx, fIy, 48 * ISO_ELLIPSE_RX, 48 * ISO_ELLIPSE_RY).fill({
      color: 0xffe600,
      alpha: 0.15,
    });

    // 2. Subtle warm forge ember glow under West Armory display rack (405, 575)
    const aIx = worldToIsoX(405, 575);
    const aIy = worldToIsoY(405, 575);
    const anvilPulse = 0.9 + 0.1 * Math.sin(this.clock * 5.4);
    g.ellipse(aIx, aIy, 52 * ISO_ELLIPSE_RX * anvilPulse, 52 * ISO_ELLIPSE_RY * anvilPulse).fill({
      color: 0xff7a00,
      alpha: 0.14,
    });

    // 3. Interactive 2:1 Isometric Station Rings (`armory`, `stables`, `deeds`, `raid_gate`)
    const stations = world.map.campStations;
    if (!stations) return;

    for (let i = 0; i < stations.length; i++) {
      const st = stations[i]!;
      const ix = worldToIsoX(st.x, st.y);
      const iy = worldToIsoY(st.x, st.y);
      const rx = st.radius * ISO_ELLIPSE_RX;
      const ry = st.radius * ISO_ELLIPSE_RY;
      const accent = hexToNumber(st.accentColor, COMIC_PALETTE.goldNum);
      const isActive = world.activeCampStation === st.kind;
      const idleBreath = 0.94 + 0.06 * Math.sin(this.clock * 3.8 + i * 1.4);

      if (st.kind === 'raid_gate') {
        // Dramatic glowing emerald-gold descent circle in front of the North Castle Keep
        g.ellipse(ix, iy, rx + 7, ry + 4)
          .fill({ color: 0x0b261d, alpha: isActive ? 0.85 : 0.65 })
          .stroke({ width: 4, color: COMIC_PALETTE.inkNum });

        g.ellipse(ix, iy, rx, ry)
          .fill({ color: COMIC_PALETTE.emeraldNum, alpha: isActive ? 0.24 : 0.1 })
          .stroke({ width: isActive ? 3.8 : 2.8, color: accent, alpha: isActive ? 0.98 : 0.78 });

        g.ellipse(ix, iy, rx * 0.72 * idleBreath, ry * 0.72 * idleBreath).stroke({
          width: 2.2,
          color: COMIC_PALETTE.goldNum,
          alpha: isActive ? 0.92 : 0.52,
        });

        // Spinning halftone runes
        const dotCount = halftoneOn ? 14 : 7;
        for (let d = 0; d < dotCount; d++) {
          const a = steppedSpin + (d * Math.PI * 2) / dotCount;
          const wx = st.x + Math.cos(a) * (st.radius * 0.84);
          const wy = st.y + Math.sin(a) * (st.radius * 0.84);
          g.circle(worldToIsoX(wx, wy), worldToIsoY(wx, wy), d % 2 === 0 ? 3.8 : 2.2).fill({
            color: d % 2 === 0 ? COMIC_PALETTE.emeraldNum : COMIC_PALETTE.goldNum,
            alpha: isActive ? 0.92 : 0.62,
          });
        }

        // Rising light shafts beckoning player north into Ashwood Citadel
        for (let s = -1; s <= 1; s++) {
          const sx = ix + s * (rx * 0.32);
          const h = s === 0 ? (isActive ? 132 : 98) : isActive ? 88 : 62;
          g.moveTo(sx, iy)
            .lineTo(sx, iy - h)
            .stroke({
              width: s === 0 ? 3.5 : 2,
              color: s === 0 ? COMIC_PALETTE.paperWhiteNum : COMIC_PALETTE.emeraldNum,
              alpha: isActive ? 0.68 : 0.36,
            });
        }

        // Live radial channel progress arc driven by `world.campGateProgress` (0 -> 1)
        if (world.campGateProgress > 0.01) {
          const clamped = Math.min(1, world.campGateProgress);
          const start = -Math.PI * 0.75;
          const end = start + clamped * Math.PI * 2;
          g.ellipse(ix, iy, rx * clamped, ry * clamped).fill({
            color: COMIC_PALETTE.emeraldNum,
            alpha: 0.3,
          });
          this.traceIsoArc(g, st.x, st.y, st.radius + 10, start, end, 32);
          g.stroke({ width: 7.5, color: COMIC_PALETTE.inkNum, cap: 'round' });
          this.traceIsoArc(g, st.x, st.y, st.radius + 10, start, end, 32);
          g.stroke({ width: 4.5, color: COMIC_PALETTE.goldNum, cap: 'round' });
        }
      } else {
        // Armory, Stables, Deeds interactive 2:1 isometric rings
        g.ellipse(ix, iy, rx + 4, ry + 2.5)
          .fill({ color: accent, alpha: isActive ? 0.2 : 0.06 })
          .stroke({ width: isActive ? 5 : 3.5, color: COMIC_PALETTE.inkNum, alpha: 0.78 });

        g.ellipse(ix, iy, rx, ry).stroke({
          width: isActive ? 3.4 : 2.2,
          color: accent,
          alpha: isActive ? 0.98 : 0.64,
        });

        if (isActive) {
          // Bright double-ring highlight when player steps into station
          g.ellipse(ix, iy, rx * 0.82, ry * 0.82).stroke({
            width: 2.2,
            color: COMIC_PALETTE.paperWhiteNum,
            alpha: 0.88,
          });
        } else {
          g.ellipse(ix, iy, rx * 0.86 * idleBreath, ry * 0.86 * idleBreath).stroke({
            width: 1.5,
            color: accent,
            alpha: 0.35,
          });
        }
      }
    }
  }

  private drawInteractables(world: ISimWorld, g: Graphics, halftoneOn: boolean): void {
    const interactables = world.interactables;
    const steppedSpin = Math.floor(this.clock * 12) * 0.14;

    for (let i = 0; i < interactables.length; i++) {
      const item = interactables[i]!;
      const ix = worldToIsoX(item.x, item.y);
      const iy = worldToIsoY(item.x, item.y);

      if (item.kind === 'EXTRACTION_PAD') {
        const r = item.radius;
        const rx = r * ISO_ELLIPSE_RX;
        const ry = r * ISO_ELLIPSE_RY;
        const isOpen = item.available || world.extractionOpen;
        const accent = isOpen ? COMIC_PALETTE.emeraldNum : 0x3b3a5c;

        // Outer carved 2:1 elliptical stone socket
        g.ellipse(ix, iy, rx + 7, ry + 4)
          .fill({ color: COMIC_PALETTE.meadowCurbNum, alpha: 0.85 })
          .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });

        // Base pad surface
        g.ellipse(ix, iy, rx, ry)
          .fill({ color: isOpen ? 0x0d362d : 0x182124, alpha: 0.9 })
          .stroke({ width: 3, color: accent, alpha: isOpen ? 0.95 : 0.45 });

        if (isOpen) {
          // Spinning comic emerald halftone dot ring projected on the 2:1 ellipse
          const dotCount = halftoneOn ? 16 : 8;
          for (let d = 0; d < dotCount; d++) {
            const a = steppedSpin + (d * Math.PI * 2) / dotCount;
            const wx = item.x + Math.cos(a) * (r * 0.74);
            const wy = item.y + Math.sin(a) * (r * 0.74);
            g.circle(worldToIsoX(wx, wy), worldToIsoY(wx, wy), d % 2 === 0 ? 4.2 : 2.6).fill({
              color: COMIC_PALETTE.emeraldNum,
              alpha: 0.84,
            });
          }

          // Pulsing inner beacon halo
          const pulse = 0.48 + 0.14 * Math.sin(this.clock * 6);
          g.ellipse(ix, iy, rx * pulse, ry * pulse)
            .fill({ color: COMIC_PALETTE.emeraldNum, alpha: 0.18 })
            .stroke({ width: 2.5, color: COMIC_PALETTE.paperWhiteNum, alpha: 0.85 });

          // Vertical rising comic extraction shafts (straight UP in screen space!)
          for (let s = -1; s <= 1; s++) {
            const sx = ix + s * (rx * 0.34);
            const h = s === 0 ? 122 : 80;
            g.moveTo(sx, iy)
              .lineTo(sx, iy - h)
              .stroke({
                width: s === 0 ? 3.5 : 2,
                color: s === 0 ? COMIC_PALETTE.paperWhiteNum : COMIC_PALETTE.emeraldNum,
                alpha: 0.58,
              });
          }

          // 4.0s Channel Progress Fill Ring around the 2:1 ellipse
          if (item.progress > 0.005) {
            const clamped = Math.min(1, item.progress);
            const start = -Math.PI * 0.75;
            const end = start + clamped * Math.PI * 2;
            g.ellipse(ix, iy, rx * clamped, ry * clamped).fill({
              color: COMIC_PALETTE.emeraldNum,
              alpha: 0.28,
            });
            this.traceIsoArc(g, item.x, item.y, r + 10, start, end, 32);
            g.stroke({ width: 7, color: COMIC_PALETTE.inkNum, cap: 'round' });
            this.traceIsoArc(g, item.x, item.y, r + 10, start, end, 32);
            g.stroke({ width: 4.2, color: COMIC_PALETTE.goldNum, cap: 'round' });
          }
        }
      } else if (item.kind === 'RISK_SHRINE') {
        const r = item.radius;
        const rx = r * ISO_ELLIPSE_RX;
        const ry = r * ISO_ELLIPSE_RY;
        const available = item.available && item.active;
        const color = available ? COMIC_PALETTE.goldNum : 0x4b4869;

        // Glowing 2:1 ground rune ellipse framed cleanly underneath `prop_well`
        g.ellipse(ix, iy + 2, rx + 5, ry + 3)
          .fill({ color: available ? 0x112a22 : 0x151c18, alpha: 0.75 })
          .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });

        if (available) {
          const pulse = 0.88 + 0.1 * Math.sin(this.clock * 5.2);
          g.ellipse(ix, iy + 2, rx * pulse, ry * pulse).stroke({
            width: 3,
            color: COMIC_PALETTE.emeraldNum,
            alpha: 0.86,
          });
          g.ellipse(ix, iy + 2, rx * 0.64, ry * 0.64).stroke({
            width: 2,
            color: COMIC_PALETTE.goldNum,
            alpha: 0.8,
          });

          if (item.progress > 0.01) {
            const start = -Math.PI * 0.75;
            const end = start + Math.min(1, item.progress) * Math.PI * 2;
            this.traceIsoArc(g, item.x, item.y, r + 8, start, end, 24);
            g.stroke({ width: 5, color, cap: 'round' });
          }
        }
      } else if (item.kind === 'EXPLOSIVE_PYLON' && item.active && item.armedTimer > 0) {
        // Armed explosive barrel 190u blast radius as 2:1 isometric ellipse
        const blastR = 190;
        const rx = blastR * ISO_ELLIPSE_RX;
        const ry = blastR * ISO_ELLIPSE_RY;
        const progress = Math.max(0, Math.min(1, item.progress || 0.65));
        g.ellipse(ix, iy, rx * progress, ry * progress).fill({
          color: COMIC_PALETTE.chargerAmberNum,
          alpha: 0.2,
        });
        g.ellipse(ix, iy, rx, ry).stroke({
          width: 3,
          color: COMIC_PALETTE.goldNum,
          alpha: 0.88,
        });
      }
    }
  }

  private drawBossContainmentRing(world: ISimWorld, g: Graphics): void {
    const boss = world.boss;
    const cx = boss.arenaCenterX;
    const cy = boss.arenaCenterY;
    const icx = worldToIsoX(cx, cy);
    const icy = worldToIsoY(cx, cy);
    const r = boss.arenaRadius;
    const rx = r * ISO_ELLIPSE_RX;
    const ry = r * ISO_ELLIPSE_RY;
    const warning = boss.outsideRingTimer > 0;
    const ringColor = warning ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.goldNum;

    g.ellipse(icx, icy, rx, ry).stroke({ width: 8, color: COMIC_PALETTE.inkNum, alpha: 0.72 });
    g.ellipse(icx, icy, rx, ry).stroke({
      width: warning ? 4.5 : 3,
      color: ringColor,
      alpha: warning ? 0.96 : 0.74,
    });

    // 24 radial notches projected accurately around the 2:1 boss containment ring
    const rot = this.clock * (boss.phase === 2 ? 0.25 : 0.08);
    for (let i = 0; i < 24; i++) {
      const a = rot + (i * Math.PI * 2) / 24;
      const inner = i % 2 === 0 ? r - 20 : r - 11;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      g.moveTo(worldToIsoX(cx + cos * inner, cy + sin * inner), worldToIsoY(cx + cos * inner, cy + sin * inner))
        .lineTo(worldToIsoX(cx + cos * r, cy + sin * r), worldToIsoY(cx + cos * r, cy + sin * r))
        .stroke({
          width: i % 2 === 0 ? 3 : 1.6,
          color: i % 6 === 0 ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.goldNum,
          alpha: 0.82,
        });
    }
  }

  private drawHazards(
    world: ISimWorld,
    ground: Graphics,
    lethalTop: Graphics,
    vfxCap: number,
    halftoneOn: boolean,
  ): void {
    const hazards = world.hazards;
    const steppedAngle = Math.floor(this.clock * 12) * 0.25;

    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i]!;
      if (!h.active) continue;

      const lifeRatio = h.maxLife > 0 ? Math.max(0, Math.min(1, h.life / h.maxLife)) : 1;
      const fade = lifeRatio < 0.2 ? lifeRatio / 0.2 : 1;
      const ihx = worldToIsoX(h.x, h.y);
      const ihy = worldToIsoY(h.x, h.y);
      const rx = h.radius * ISO_ELLIPSE_RX;
      const ry = h.radius * ISO_ELLIPSE_RY;

      if (h.friendly) {
        const fillAlpha = Math.min(0.22, 0.18 * vfxCap) * fade;
        const strokeAlpha = Math.min(0.86, 0.8 * vfxCap) * fade;
        const color = hexToNumber(h.color, COMIC_PALETTE.cyanNum);

        if (h.kind === 'gravity_well') {
          ground
            .ellipse(ihx, ihy, rx, ry)
            .fill({ color: COMIC_PALETTE.violetNum, alpha: fillAlpha })
            .stroke({ width: 3, color: COMIC_PALETTE.violetNum, alpha: strokeAlpha });
          const frac = Math.max(0.12, 0.65 - ((this.clock * 0.8) % 0.48));
          ground.ellipse(ihx, ihy, rx * frac, ry * frac).stroke({
            width: 2.2,
            color: COMIC_PALETTE.paperWhiteNum,
            alpha: strokeAlpha * 0.82,
          });
        } else if (h.kind === 'static_trail' || h.kind === 'ember_strip') {
          const ex = h.endX ?? h.x;
          const ey = h.endY ?? h.y;
          if (Math.hypot(ex - h.x, ey - h.y) > 4) {
            const iex = worldToIsoX(ex, ey);
            const iey = worldToIsoY(ex, ey);
            const baseW = (h.width ?? h.radius * 1.4) * 0.82;
            ground
              .moveTo(ihx, ihy)
              .lineTo(iex, iey)
              .stroke({
                width: baseW + 4,
                color: COMIC_PALETTE.inkNum,
                alpha: strokeAlpha * 0.5,
                cap: 'round',
              });
            ground
              .moveTo(ihx, ihy)
              .lineTo(iex, iey)
              .stroke({
                width: baseW,
                color,
                alpha: Math.min(0.55, fillAlpha * 1.8),
                cap: 'round',
              });
          } else {
            ground
              .ellipse(ihx, ihy, rx, ry)
              .fill({ color, alpha: fillAlpha })
              .stroke({ width: 2.4, color, alpha: strokeAlpha });
          }
        } else {
          // acid_pool — razor-crisp glowing emerald/violet 2:1 ellipse over dark meadow!
          ground
            .ellipse(ihx, ihy, rx, ry)
            .fill({ color, alpha: Math.min(0.24, fillAlpha * 1.25) })
            .stroke({ width: 4.5, color: COMIC_PALETTE.inkNum, alpha: strokeAlpha * 0.82 });
          ground.ellipse(ihx, ihy, Math.max(2, rx - 2), Math.max(1, ry - 1.5)).stroke({
            width: 3,
            color,
            alpha: Math.min(0.95, strokeAlpha * 1.15),
          });
          ground.ellipse(ihx, ihy, rx * 0.65, ry * 0.65).stroke({
            width: 1.5,
            color: COMIC_PALETTE.paperWhiteNum,
            alpha: strokeAlpha * 0.45,
          });
          if (halftoneOn) {
            for (let b = 0; b < 6; b++) {
              const a = steppedAngle + b * 1.047;
              const br = h.radius * (0.35 + ((b * 17) % 10) * 0.045);
              const bx = h.x + Math.cos(a) * br;
              const by = h.y + Math.sin(a) * br;
              ground
                .circle(worldToIsoX(bx, by), worldToIsoY(bx, by), 4.2)
                .fill({ color, alpha: strokeAlpha * 0.72 })
                .stroke({ width: 1.2, color: COMIC_PALETTE.inkNum, alpha: strokeAlpha * 0.65 });
            }
          }
        }
      } else {
        // ENEMY LETHAL HAZARDS — drawn on TOP Layer 7 with #FF1E6E + #FFF0F6 core + #0B0A14 ink!
        if (h.kind === 'shockwave_ring') {
          const outerR = h.radius;
          const innerR = Math.max(0, h.innerRadius ?? outerR - 26);
          const midR = (outerR + innerR) * 0.5;
          const mrx = midR * ISO_ELLIPSE_RX;
          const mry = midR * ISO_ELLIPSE_RY;
          const thickness = Math.max(9, (outerR - innerR) * 0.8);

          lethalTop.ellipse(ihx, ihy, mrx, mry).stroke({
            width: thickness + 6,
            color: COMIC_PALETTE.inkNum,
            alpha: 0.9 * fade,
          });
          lethalTop.ellipse(ihx, ihy, mrx, mry).stroke({
            width: thickness,
            color: COMIC_PALETTE.dangerNum,
            alpha: 0.88 * fade,
          });
          lethalTop.ellipse(ihx, ihy, mrx, mry).stroke({
            width: Math.max(3, thickness * 0.28),
            color: COMIC_PALETTE.dangerCoreNum,
            alpha: 0.95 * fade,
          });
        } else if (h.kind === 'cross_beam') {
          const baseAngle = h.angle ?? 0;
          const len = h.length ?? 560;
          const halfW = (h.width ?? 28) * 0.5;

          // 4-arm projected world-quad rotating cross-beam sweep!
          for (let arm = 0; arm < 4; arm++) {
            const a = baseAngle + (arm * Math.PI) / 2;
            const dx = Math.cos(a);
            const dy = Math.sin(a);
            const nx = -dy;
            const ny = dx;

            const x0 = h.x + nx * halfW;
            const y0 = h.y + ny * halfW;
            const x1 = h.x + dx * len + nx * halfW;
            const y1 = h.y + dy * len + ny * halfW;
            const x2 = h.x + dx * len - nx * halfW;
            const y2 = h.y + dy * len - ny * halfW;
            const x3 = h.x - nx * halfW;
            const y3 = h.y - ny * halfW;

            this.traceIsoQuad(lethalTop, x0, y0, x1, y1, x2, y2, x3, y3);
            lethalTop
              .fill({ color: COMIC_PALETTE.dangerNum, alpha: 0.88 * fade })
              .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: 0.92 * fade, join: 'round' });

            // White-hot core beam line along exact world spine
            lethalTop
              .moveTo(ihx, ihy)
              .lineTo(worldToIsoX(h.x + dx * len, h.y + dy * len), worldToIsoY(h.x + dx * len, h.y + dy * len))
              .stroke({
                width: Math.max(4, halfW * 0.45),
                color: COMIC_PALETTE.dangerCoreNum,
                alpha: 0.95 * fade,
                cap: 'round',
              });
          }
        } else {
          // enemy_zone (Vampire / Boss mortar pool as 2:1 ellipse)
          ground
            .ellipse(ihx, ihy, rx, ry)
            .fill({ color: COMIC_PALETTE.dangerNum, alpha: 0.24 * fade })
            .stroke({ width: 4, color: COMIC_PALETTE.inkNum, alpha: 0.9 * fade });
          ground.ellipse(ihx, ihy, Math.max(2, rx - 2), Math.max(1, ry - 1)).stroke({
            width: 2.5,
            color: COMIC_PALETTE.dangerNum,
            alpha: 0.95 * fade,
          });
        }
      }
    }
  }

  private drawTelegraphs(world: ISimWorld, g: Graphics, halftoneOn: boolean): void {
    const telegraphs = world.telegraphs;
    const stepShift = (Math.floor(this.clock * 12) % 4) * 8;

    for (let i = 0; i < telegraphs.length; i++) {
      const t = telegraphs[i]!;
      if (!t.active) continue;

      const progress = t.duration > 0 ? Math.max(0, Math.min(1, t.elapsed / t.duration)) : 1;
      const dangerCol = COMIC_PALETTE.dangerNum;
      const coreFlash = progress > 0.85 ? COMIC_PALETTE.dangerCoreNum : dangerCol;
      const itx = worldToIsoX(t.x, t.y);
      const ity = worldToIsoY(t.x, t.y);

      if (t.shape === 'circle') {
        const rx = t.radius * ISO_ELLIPSE_RX;
        const ry = t.radius * ISO_ELLIPSE_RY;

        g.ellipse(itx, ity, rx, ry)
          .fill({ color: dangerCol, alpha: 0.14 })
          .stroke({ width: 4.5, color: COMIC_PALETTE.inkNum, alpha: 0.9 });
        g.ellipse(itx, ity, rx, ry).stroke({ width: 2.5, color: coreFlash, alpha: 0.95 });

        // Fill-to-edge inner expanding 2:1 ellipse
        g.ellipse(itx, ity, Math.max(2, rx * progress), Math.max(1, ry * progress)).fill({
          color: dangerCol,
          alpha: 0.34 + progress * 0.22,
        });

        if (halftoneOn && t.radius >= 36) {
          const ringR = t.radius * progress * 0.65;
          for (let d = 0; d < 8; d++) {
            const a = (d * Math.PI) / 4;
            const wx = t.x + Math.cos(a) * ringR;
            const wy = t.y + Math.sin(a) * ringR;
            g.circle(worldToIsoX(wx, wy), worldToIsoY(wx, wy), 3.2).fill({
              color: COMIC_PALETTE.inkNum,
              alpha: 0.36,
            });
          }
        }
      } else if (t.shape === 'cone') {
        const halfArc = (t.arcRadians ?? Math.PI * 0.5) * 0.5;
        const a0 = t.angle - halfArc;
        const a1 = t.angle + halfArc;

        this.traceIsoWedge(g, t.x, t.y, t.radius, a0, a1, 22);
        g.fill({ color: dangerCol, alpha: 0.15 }).stroke({
          width: 4.5,
          color: COMIC_PALETTE.inkNum,
          alpha: 0.9,
          join: 'round',
        });

        this.traceIsoWedge(g, t.x, t.y, t.radius, a0, a1, 22);
        g.stroke({ width: 2.4, color: coreFlash, alpha: 0.95, join: 'round' });

        // Fill-to-edge inner advancing wedge on 2:1 isometric floor
        this.traceIsoWedge(g, t.x, t.y, Math.max(4, t.radius * progress), a0, a1, 20);
        g.fill({ color: dangerCol, alpha: 0.38 + progress * 0.22 });
      } else if (t.shape === 'line') {
        const len = t.length ?? t.radius;
        const halfW = (t.width ?? 36) * 0.5;
        const dx = Math.cos(t.angle);
        const dy = Math.sin(t.angle);
        const nx = -dy;
        const ny = dx;

        const x0 = t.x + nx * halfW;
        const y0 = t.y + ny * halfW;
        const x1 = t.x + dx * len + nx * halfW;
        const y1 = t.y + dy * len + ny * halfW;
        const x2 = t.x + dx * len - nx * halfW;
        const y2 = t.y + dy * len - ny * halfW;
        const x3 = t.x - nx * halfW;
        const y3 = t.y - ny * halfW;

        this.traceIsoQuad(g, x0, y0, x1, y1, x2, y2, x3, y3);
        g.fill({ color: dangerCol, alpha: 0.14 }).stroke({
          width: 4,
          color: COMIC_PALETTE.inkNum,
          alpha: 0.9,
          join: 'round',
        });
        this.traceIsoQuad(g, x0, y0, x1, y1, x2, y2, x3, y3);
        g.stroke({ width: 2.2, color: coreFlash, alpha: 0.95, join: 'round' });

        // Fill-to-edge advancing charge corridor
        const fillLen = Math.max(6, len * progress);
        this.traceIsoQuad(
          g,
          x0,
          y0,
          t.x + dx * fillLen + nx * halfW,
          t.y + dy * fillLen + ny * halfW,
          t.x + dx * fillLen - nx * halfW,
          t.y + dy * fillLen - ny * halfW,
          x3,
          y3,
        );
        g.fill({ color: dangerCol, alpha: 0.36 + progress * 0.24 });

        // Stepped 12 FPS scrolling directional chevrons projected along world corridor
        const spacing = 34;
        for (let d = stepShift; d < len - 12; d += spacing) {
          const cx = t.x + dx * d;
          const cy = t.y + dy * d;
          const tipX = cx + dx * 12;
          const tipY = cy + dy * 12;
          const lx = cx + nx * (halfW * 0.62);
          const ly = cy + ny * (halfW * 0.62);
          const rx = cx - nx * (halfW * 0.62);
          const ry = cy - ny * (halfW * 0.62);
          g.moveTo(worldToIsoX(lx, ly), worldToIsoY(lx, ly))
            .lineTo(worldToIsoX(tipX, tipY), worldToIsoY(tipX, tipY))
            .lineTo(worldToIsoX(rx, ry), worldToIsoY(rx, ry))
            .stroke({ width: 2, color: COMIC_PALETTE.dangerCoreNum, alpha: 0.74 });
        }
      } else if (t.shape === 'ring') {
        const rx = t.radius * ISO_ELLIPSE_RX;
        const ry = t.radius * ISO_ELLIPSE_RY;
        g.ellipse(itx, ity, rx, ry).stroke({ width: 4.5, color: COMIC_PALETTE.inkNum, alpha: 0.85 });
        g.ellipse(itx, ity, rx, ry).stroke({ width: 2.4, color: coreFlash, alpha: 0.95 });
        g.ellipse(itx, ity, Math.max(4, rx * progress), Math.max(2, ry * progress)).stroke({
          width: 4,
          color: dangerCol,
          alpha: 0.55 + progress * 0.35,
        });
      }
    }
  }

  private drawShielderArcsAndTethers(world: ISimWorld, g: Graphics): void {
    const enemies = world.enemies;
    let hasShielder = false;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (e.active && e.role === 'shielder') {
        hasShielder = true;
        break;
      }
    }
    if (!hasShielder) return;

    this.enemyLookup.clear();
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (e.active) this.enemyLookup.set(e.id, e);
    }

    const halfArc = (120 * Math.PI) / 180 / 2;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (!e.active || e.role !== 'shielder') continue;

      const arcR = e.radius + 11;
      const a0 = e.shieldArcAngle - halfArc;
      const a1 = e.shieldArcAngle + halfArc;

      // Crisp projected 120-degree frontal armor shield arc
      this.traceIsoArc(g, e.x, e.y, arcR, a0, a1, 16);
      g.stroke({ width: 7, color: COMIC_PALETTE.inkNum, alpha: 0.9, cap: 'round' });
      this.traceIsoArc(g, e.x, e.y, arcR, a0, a1, 16);
      g.stroke({ width: 3.6, color: 0x8fa6c9, alpha: 0.95, cap: 'round' });

      // Acid-lime comic buff tethers connecting isometric coordinates of shielder -> allies
      const sex = worldToIsoX(e.x, e.y);
      const sey = worldToIsoY(e.x, e.y) - 16;
      const tethers = e.tetherTargetIds;
      for (let t = 0; t < tethers.length; t++) {
        const ally = this.enemyLookup.get(tethers[t]!);
        if (!ally) continue;
        const aex = worldToIsoX(ally.x, ally.y);
        const aey = worldToIsoY(ally.x, ally.y) - 14;
        g.moveTo(sex, sey)
          .lineTo(aex, aey)
          .stroke({ width: 4, color: COMIC_PALETTE.inkNum, alpha: 0.55 });
        g.moveTo(sex, sey)
          .lineTo(aex, aey)
          .stroke({ width: 2, color: COMIC_PALETTE.sniperLimeNum, alpha: 0.8 });
        g.circle(aex, aey - 12, 3.5)
          .fill({ color: COMIC_PALETTE.sniperLimeNum })
          .stroke({ width: 1.5, color: COMIC_PALETTE.inkNum });
      }
    }
  }

  /**
   * Renders an authentic *Halls of Torment* 2:1 isometric directional aim cone & sharp pointer
   * around the Hero during combat. Widens dynamically with Tier V SPREAD, color-codes
   * Manual Aim (emerald-gold) vs Auto-Aim (crisp cyan), and dims slightly when Manual Attack is idle.
   */
  private drawHeroAimIndicator(
    world: ISimWorld,
    g: Graphics,
    hwx: number,
    hwy: number,
  ): void {
    const player = world.player;
    const angle = player.aimAngle;
    const isManualAim = !player.autoAimLocked;
    const primaryWeapon = player.weapons[0];
    const manualIdle =
      !player.autoAttackEnabled && (primaryWeapon ? primaryWeapon.cooldownTimer <= 0.01 : true);
    const dimMult = manualIdle ? 0.56 : 1.0;

    // Base 16-degree precision cone, widening smoothly up to ~68 degrees with Tier V SPREAD
    const spreadDeg = Math.max(16, Math.min(72, 16 + (player.spreadAngleBonusDeg ?? 0)));
    const halfSpreadRad = ((spreadDeg * Math.PI) / 180) * 0.5;
    const a0 = angle - halfSpreadRad;
    const a1 = angle + halfSpreadRad;

    const coneColor = isManualAim ? COMIC_PALETTE.emeraldNum : COMIC_PALETTE.cyanNum;
    const tipColor = isManualAim ? COMIC_PALETTE.goldNum : COMIC_PALETTE.paperWhiteNum;
    const coneR = 96;

    // Translucent 2:1 isometric cone wash + subtle flanking sightlines
    this.traceIsoWedge(g, hwx, hwy, coneR, a0, a1, 14);
    g.fill({ color: coneColor, alpha: (isManualAim ? 0.14 : 0.08) * dimMult });

    // Outer arc rim
    this.traceIsoArc(g, hwx, hwy, coneR, a0, a1, 14);
    g.stroke({
      width: isManualAim ? 2.4 : 1.8,
      color: coneColor,
      alpha: (isManualAim ? 0.65 : 0.42) * dimMult,
      cap: 'round',
    });

    // Subtle flanking boundary rails (26u -> 96u)
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    g.moveTo(worldToIsoX(hwx + c0 * 28, hwy + s0 * 28), worldToIsoY(hwx + c0 * 28, hwy + s0 * 28))
      .lineTo(worldToIsoX(hwx + c0 * coneR, hwy + s0 * coneR), worldToIsoY(hwx + c0 * coneR, hwy + s0 * coneR))
      .moveTo(worldToIsoX(hwx + c1 * 28, hwy + s1 * 28), worldToIsoY(hwx + c1 * 28, hwy + s1 * 28))
      .lineTo(worldToIsoX(hwx + c1 * coneR, hwy + s1 * coneR), worldToIsoY(hwx + c1 * coneR, hwy + s1 * coneR))
      .stroke({ width: 1.5, color: coneColor, alpha: (isManualAim ? 0.48 : 0.28) * dimMult });

    // Crisp directional arrow chevron at ~66u world radius along exact aimAngle
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const nx = -dy;
    const ny = dx;
    const tipDist = 74;
    const baseDist = 56;
    const notchDist = 61;
    const halfWing = 11;

    g.poly(
      [
        worldToIsoX(hwx + dx * tipDist, hwy + dy * tipDist),
        worldToIsoY(hwx + dx * tipDist, hwy + dy * tipDist),
        worldToIsoX(hwx + dx * baseDist + nx * halfWing, hwy + dy * baseDist + ny * halfWing),
        worldToIsoY(hwx + dx * baseDist + nx * halfWing, hwy + dy * baseDist + ny * halfWing),
        worldToIsoX(hwx + dx * notchDist, hwy + dy * notchDist),
        worldToIsoY(hwx + dx * notchDist, hwy + dy * notchDist),
        worldToIsoX(hwx + dx * baseDist - nx * halfWing, hwy + dy * baseDist - ny * halfWing),
        worldToIsoY(hwx + dx * baseDist - nx * halfWing, hwy + dy * baseDist - ny * halfWing),
      ],
      true,
    )
      .fill({ color: tipColor, alpha: 0.92 * dimMult })
      .stroke({ width: 2.2, color: COMIC_PALETTE.inkNum, alpha: 0.88 * dimMult, join: 'round' });
  }

  private drawTouchAimPreview(
    world: ISimWorld,
    g: Graphics,
    hwx: number,
    hwy: number,
    preview: Readonly<TouchAimPreview>,
  ): void {
    const slot = preview.slot;
    if (!slot) return;

    // Convert screen-space right-thumb drag vector into the exact orthogonal world direction that sim executes!
    const wDir = screenDirToWorldDir(preview.dirX, preview.dirY, this.dirScratch);
    const wLen = Math.hypot(wDir.x, wDir.y);
    const dx = wLen > 0.001 ? wDir.x / wLen : Math.cos(world.player.aimAngle);
    const dy = wLen > 0.001 ? wDir.y / wLen : Math.sin(world.player.aimAngle);
    const angle = Math.atan2(dy, dx);
    const nx = -dy;
    const ny = dx;
    const cancelled = preview.cancelled;

    const hix = worldToIsoX(hwx, hwy);
    const hiy = worldToIsoY(hwx, hwy);

    const strokeAlpha = cancelled ? 0.55 : 0.94;
    const fillAlpha = cancelled ? 0.14 : 0.2;
    const inkAlpha = cancelled ? 0.5 : 0.88;
    const stepShift = (Math.floor(this.clock * 14) % 4) * 7;

    if (slot === 'dash') {
      // Exact 185u world dash lane + 2:1 isometric landing ring
      const dashLen = 185;
      const col = cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.cyanNum;
      const lwx = hwx + dx * dashLen;
      const lwy = hwy + dy * dashLen;
      const lix = worldToIsoX(lwx, lwy);
      const liy = worldToIsoY(lwx, lwy);

      for (let d = 22 + (stepShift % 22); d < dashLen - 22; d += 26) {
        const d1 = Math.min(dashLen - 22, d + 14);
        const sx = worldToIsoX(hwx + dx * d, hwy + dy * d);
        const sy = worldToIsoY(hwx + dx * d, hwy + dy * d);
        const ex = worldToIsoX(hwx + dx * d1, hwy + dy * d1);
        const ey = worldToIsoY(hwx + dx * d1, hwy + dy * d1);
        g.moveTo(sx, sy)
          .lineTo(ex, ey)
          .stroke({ width: 7, color: COMIC_PALETTE.inkNum, alpha: inkAlpha, cap: 'round' });
        g.moveTo(sx, sy)
          .lineTo(ex, ey)
          .stroke({ width: 3.6, color: col, alpha: strokeAlpha, cap: 'round' });
      }

      const lrx = 22 * ISO_ELLIPSE_RX;
      const lry = 22 * ISO_ELLIPSE_RY;
      g.ellipse(lix, liy, lrx, lry)
        .fill({ color: col, alpha: fillAlpha })
        .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: inkAlpha });
      g.ellipse(lix, liy, lrx, lry).stroke({ width: 2.6, color: col, alpha: strokeAlpha });
      g.circle(lix, liy, 4.5).fill({
        color: cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.paperWhiteNum,
        alpha: strokeAlpha,
      });
    } else if (slot === 'weapon') {
      const col = cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.goldNum;
      const weaponId = world.player.equippedGear.weapon;

      if (weaponId === 'ricochet_repeater') {
        const fanLen = 300;
        const spreadCount = 5;
        const totalSpread = (52 * Math.PI) / 180;
        for (let i = 0; i < spreadCount; i++) {
          const frac = i / (spreadCount - 1) - 0.5;
          const a = angle + frac * totalSpread;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          const sx = worldToIsoX(hwx + cos * 24, hwy + sin * 24);
          const sy = worldToIsoY(hwx + cos * 24, hwy + sin * 24);
          const ex = worldToIsoX(hwx + cos * fanLen, hwy + sin * fanLen);
          const ey = worldToIsoY(hwx + cos * fanLen, hwy + sin * fanLen);
          g.moveTo(sx, sy)
            .lineTo(ex, ey)
            .stroke({ width: 5.2, color: COMIC_PALETTE.inkNum, alpha: inkAlpha * 0.85, cap: 'round' });
          g.moveTo(sx, sy)
            .lineTo(ex, ey)
            .stroke({
              width: i === 2 ? 3.2 : 2.2,
              color: col,
              alpha: strokeAlpha * (i === 2 ? 1 : 0.82),
              cap: 'round',
            });
          g.circle(ex, ey, 3.5).fill({ color: col, alpha: strokeAlpha });
        }
      } else {
        // Ivory Greatsword 110-degree 240u cleave cone projected honestly onto 2:1 isometric ground
        const coneR = 240;
        const halfArc = (110 * Math.PI) / 180 / 2;
        const a0 = angle - halfArc;
        const a1 = angle + halfArc;

        this.traceIsoWedge(g, hwx, hwy, coneR, a0, a1, 22);
        g.fill({ color: col, alpha: fillAlpha }).stroke({
          width: 5,
          color: COMIC_PALETTE.inkNum,
          alpha: inkAlpha,
          join: 'round',
        });

        this.traceIsoWedge(g, hwx, hwy, coneR, a0, a1, 22);
        g.stroke({ width: 2.6, color: col, alpha: strokeAlpha, join: 'round' });

        g.moveTo(worldToIsoX(hwx + dx * 26, hwy + dy * 26), worldToIsoY(hwx + dx * 26, hwy + dy * 26))
          .lineTo(
            worldToIsoX(hwx + dx * (coneR - 10), hwy + dy * (coneR - 10)),
            worldToIsoY(hwx + dx * (coneR - 10), hwy + dy * (coneR - 10)),
          )
          .stroke({
            width: 2.2,
            color: cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.paperWhiteNum,
            alpha: strokeAlpha * 0.78,
            cap: 'round',
          });
      }
    } else if (slot === 'offhand') {
      const offhandId = world.player.equippedGear.offhand;
      if (offhandId === 'vortex_lantern') {
        const col = cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.violetNum;
        const dist = 220;
        const wellR = 128;
        const wwx = hwx + dx * dist;
        const wwy = hwy + dy * dist;
        const wix = worldToIsoX(wwx, wwy);
        const wiy = worldToIsoY(wwx, wwy);
        const wrx = wellR * ISO_ELLIPSE_RX;
        const wry = wellR * ISO_ELLIPSE_RY;

        for (let d = 26; d < dist - wellR * 0.2; d += 22) {
          const d1 = Math.min(dist, d + 11);
          g.moveTo(worldToIsoX(hwx + dx * d, hwy + dy * d), worldToIsoY(hwx + dx * d, hwy + dy * d))
            .lineTo(worldToIsoX(hwx + dx * d1, hwy + dy * d1), worldToIsoY(hwx + dx * d1, hwy + dy * d1))
            .stroke({ width: 4.5, color: COMIC_PALETTE.inkNum, alpha: inkAlpha, cap: 'round' });
          g.moveTo(worldToIsoX(hwx + dx * d, hwy + dy * d), worldToIsoY(hwx + dx * d, hwy + dy * d))
            .lineTo(worldToIsoX(hwx + dx * d1, hwy + dy * d1), worldToIsoY(hwx + dx * d1, hwy + dy * d1))
            .stroke({ width: 2.4, color: col, alpha: strokeAlpha, cap: 'round' });
        }

        g.ellipse(wix, wiy, wrx, wry)
          .fill({ color: col, alpha: fillAlpha })
          .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: inkAlpha });
        g.ellipse(wix, wiy, wrx, wry).stroke({ width: 2.8, color: col, alpha: strokeAlpha });
        const innerFrac = Math.max(0.14, 0.55 - ((this.clock * 0.7) % 0.35));
        g.ellipse(wix, wiy, wrx * innerFrac, wry * innerFrac).stroke({
          width: 2,
          color: cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.paperWhiteNum,
          alpha: strokeAlpha * 0.75,
        });
      } else {
        // Shield Nova 170u 2:1 isometric ellipse centered on Hero
        const col = cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.cyanNum;
        const novaR = 170;
        const nrx = novaR * ISO_ELLIPSE_RX;
        const nry = novaR * ISO_ELLIPSE_RY;
        g.ellipse(hix, hiy, nrx, nry)
          .fill({ color: col, alpha: fillAlpha * 0.85 })
          .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: inkAlpha });
        g.ellipse(hix, hiy, nrx, nry).stroke({ width: 2.8, color: col, alpha: strokeAlpha });
        for (let t = 0; t < 8; t++) {
          const a = angle + (t * Math.PI) / 4;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          g.moveTo(
            worldToIsoX(hwx + cos * (novaR - 14), hwy + sin * (novaR - 14)),
            worldToIsoY(hwx + cos * (novaR - 14), hwy + sin * (novaR - 14)),
          )
            .lineTo(
              worldToIsoX(hwx + cos * novaR, hwy + sin * novaR),
              worldToIsoY(hwx + cos * novaR, hwy + sin * novaR),
            )
            .stroke({ width: 2.6, color: COMIC_PALETTE.paperWhiteNum, alpha: strokeAlpha * 0.85 });
        }
      }
    } else if (slot === 'mount') {
      const isManta = world.player.mountId === 'gale_manta';
      const col = cancelled
        ? COMIC_PALETTE.dangerNum
        : isManta
          ? COMIC_PALETTE.emeraldNum
          : COMIC_PALETTE.goldNum;
      const len = 240;
      const halfW = 24;
      const shaftEnd = len - 36;

      const worldPts: [number, number][] = [
        [hwx + dx * 20 + nx * halfW, hwy + dy * 20 + ny * halfW],
        [hwx + dx * shaftEnd + nx * halfW, hwy + dy * shaftEnd + ny * halfW],
        [hwx + dx * shaftEnd + nx * (halfW + 14), hwy + dy * shaftEnd + ny * (halfW + 14)],
        [hwx + dx * len, hwy + dy * len],
        [hwx + dx * shaftEnd - nx * (halfW + 14), hwy + dy * shaftEnd - ny * (halfW + 14)],
        [hwx + dx * shaftEnd - nx * halfW, hwy + dy * shaftEnd - ny * halfW],
        [hwx + dx * 20 - nx * halfW, hwy + dy * 20 - ny * halfW],
      ];
      const isoPoly: number[] = [];
      for (let i = 0; i < worldPts.length; i++) {
        const pt = worldPts[i]!;
        isoPoly.push(worldToIsoX(pt[0], pt[1]), worldToIsoY(pt[0], pt[1]));
      }

      g.poly(isoPoly, true)
        .fill({ color: col, alpha: fillAlpha })
        .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: inkAlpha, join: 'round' });
      g.poly(isoPoly, true).stroke({ width: 2.6, color: col, alpha: strokeAlpha, join: 'round' });

      for (let d = 44 + stepShift; d < shaftEnd - 12; d += 38) {
        const cx = hwx + dx * d;
        const cy = hwy + dy * d;
        g.moveTo(worldToIsoX(cx + nx * 15, cy + ny * 15), worldToIsoY(cx + nx * 15, cy + ny * 15))
          .lineTo(worldToIsoX(cx + dx * 13, cy + dy * 13), worldToIsoY(cx + dx * 13, cy + dy * 13))
          .lineTo(worldToIsoX(cx - nx * 15, cy - ny * 15), worldToIsoY(cx - nx * 15, cy - ny * 15))
          .stroke({
            width: 2.6,
            color: cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.paperWhiteNum,
            alpha: strokeAlpha * 0.85,
            cap: 'round',
            join: 'round',
          });
      }
    }

    // Immediate 1-frame cancellation visual: crimson ring + crisp X centered on Hero
    if (cancelled) {
      const rx = 40 * ISO_ELLIPSE_RX;
      const ry = 40 * ISO_ELLIPSE_RY;
      g.ellipse(hix, hiy, rx, ry)
        .fill({ color: COMIC_PALETTE.dangerNum, alpha: 0.14 })
        .stroke({ width: 4, color: COMIC_PALETTE.inkNum, alpha: 0.72 });
      g.ellipse(hix, hiy, rx, ry).stroke({ width: 2.2, color: COMIC_PALETTE.dangerNum, alpha: 0.75 });
      const xSize = 15;
      g.moveTo(hix - xSize, hiy - xSize)
        .lineTo(hix + xSize, hiy + xSize)
        .moveTo(hix + xSize, hiy - xSize)
        .lineTo(hix - xSize, hiy + xSize)
        .stroke({ width: 6, color: COMIC_PALETTE.inkNum, alpha: 0.85, cap: 'round' });
      g.moveTo(hix - xSize, hiy - xSize)
        .lineTo(hix + xSize, hiy + xSize)
        .moveTo(hix + xSize, hiy - xSize)
        .lineTo(hix - xSize, hiy + xSize)
        .stroke({ width: 3.2, color: COMIC_PALETTE.dangerNum, alpha: 0.9, cap: 'round' });
    }
  }

  destroy(): void {
    this.groundLayer.destroy();
    this.entityOverlayLayer.destroy();
    this.lethalTopLayer.destroy();
    this.enemyLookup.clear();
  }
}
