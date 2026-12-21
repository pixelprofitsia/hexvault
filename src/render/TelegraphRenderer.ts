import type { TouchAimPreview } from '@input/types';
import type { VisualSettings } from '@sim/meta/SaveSchema';
import type { EnemyState, ISimWorld } from '@sim/types';
import { Graphics } from 'pixi.js';
import { COMIC_PALETTE, hexToNumber } from './ProceduralComicAtlas';

/**
 * Renders all ground telegraphs, friendly/enemy hazard zones, Boss 560u containment ring,
 * Shielder 120-degree frontal energy arcs & buff tethers, Extraction Pad emerald beacon,
 * and Risk Shrine aura with crisp Spider-Verse ink borders & fill-to-edge danger geometry.
 *
 * Splits output across three Z-layered Graphics nodes:
 * - `groundLayer` (Layer 2): Ground telegraphs, friendly hazards, Extraction Pad, Risk Shrine, Boss ring.
 * - `entityOverlayLayer` (Layer 5): Shielder frontal arcs & buff tethers.
 * - `lethalTopLayer` (Layer 7): Enemy shockwave rings & Boss rotating cross-beams (ALWAYS above player VFX!).
 */
export class TelegraphRenderer {
  public readonly groundLayer = new Graphics();
  public readonly entityOverlayLayer = new Graphics();
  public readonly lethalTopLayer = new Graphics();

  private readonly enemyLookup = new Map<number, EnemyState>();
  private clock = 0;

  render(
    world: ISimWorld,
    dt: number,
    settings: VisualSettings,
    heroX = world.player.x,
    heroY = world.player.y,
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

    // 1. Extraction Pad & Risk Shrine (carved comic architectural floor runes)
    this.drawInteractables(world, g, halftoneOn);

    // 2. Boss 560u Soft Containment Ring
    if (world.boss.active) {
      this.drawBossContainmentRing(world, g);
    }

    // 3. Hazards: friendly zones alpha-capped on ground; enemy lethal rings/beams on TOP layer!
    this.drawHazards(world, g, lethal, vfxCap, halftoneOn);

    // 4. Fill-to-Edge Enemy Danger Telegraphs (cones, circles, lanes, rings)
    this.drawTelegraphs(world, g, halftoneOn);

    // 5. Shielder 120-degree Frontal Energy Arcs & Buff Tethers
    this.drawShielderArcsAndTethers(world, eOverlay);

    // 6. Crisp 60 FPS World-Space Touch Drag-Aim Preview (anchored to interpolated Hero)
    if (touchAimPreview && touchAimPreview.active && touchAimPreview.slot) {
      this.drawTouchAimPreview(world, eOverlay, heroX, heroY, touchAimPreview);
    }
  }

  private drawInteractables(world: ISimWorld, g: Graphics, halftoneOn: boolean): void {
    const interactables = world.interactables;
    const steppedSpin = Math.floor(this.clock * 12) * 0.14;

    for (let i = 0; i < interactables.length; i++) {
      const item = interactables[i]!;
      if (item.kind === 'EXTRACTION_PAD') {
        const r = item.radius;
        const isOpen = item.available || world.extractionOpen;
        const accent = isOpen ? COMIC_PALETTE.emeraldNum : 0x3b3a5c;

        // Outer carved hexagonal socket
        g.circle(item.x, item.y, r + 6)
          .fill({ color: COMIC_PALETTE.curbFace, alpha: 0.85 })
          .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });

        // Base pad surface
        g.circle(item.x, item.y, r)
          .fill({ color: isOpen ? 0x0d362d : 0x19182c, alpha: 0.9 })
          .stroke({ width: 3, color: accent, alpha: isOpen ? 0.95 : 0.45 });

        if (isOpen) {
          // Spinning comic emerald halftone dot ring
          const dotCount = halftoneOn ? 16 : 8;
          for (let d = 0; d < dotCount; d++) {
            const a = steppedSpin + (d * Math.PI * 2) / dotCount;
            const dx = item.x + Math.cos(a) * (r * 0.74);
            const dy = item.y + Math.sin(a) * (r * 0.74);
            g.circle(dx, dy, d % 2 === 0 ? 4.2 : 2.6).fill({
              color: COMIC_PALETTE.emeraldNum,
              alpha: 0.8,
            });
          }

          // Pulsing inner beacon halo
          const pulse = 0.48 + 0.14 * Math.sin(this.clock * 6);
          g.circle(item.x, item.y, r * pulse)
            .fill({ color: COMIC_PALETTE.emeraldNum, alpha: 0.16 })
            .stroke({ width: 2.5, color: COMIC_PALETTE.paperWhiteNum, alpha: 0.85 });

          // Vertical rising comic extraction shafts
          for (let s = -1; s <= 1; s++) {
            const sx = item.x + s * (r * 0.32);
            const h = s === 0 ? 115 : 75;
            g.moveTo(sx, item.y)
              .lineTo(sx, item.y - h)
              .stroke({
                width: s === 0 ? 3.5 : 2,
                color: s === 0 ? COMIC_PALETTE.paperWhiteNum : COMIC_PALETTE.emeraldNum,
                alpha: 0.55,
              });
          }

          // 4.0s Channel Progress Fill Ring
          if (item.progress > 0.005) {
            const clamped = Math.min(1, item.progress);
            const start = -Math.PI / 2;
            const end = start + clamped * Math.PI * 2;
            // Inner expanding fill
            g.circle(item.x, item.y, r * clamped).fill({
              color: COMIC_PALETTE.emeraldNum,
              alpha: 0.28,
            });
            // Crisp thick progress arc
            g.moveTo(item.x + Math.cos(start) * (r + 10), item.y + Math.sin(start) * (r + 10))
              .arc(item.x, item.y, r + 10, start, end)
              .stroke({ width: 7, color: COMIC_PALETTE.inkNum, cap: 'round' });
            g.moveTo(item.x + Math.cos(start) * (r + 10), item.y + Math.sin(start) * (r + 10))
              .arc(item.x, item.y, r + 10, start, end)
              .stroke({ width: 4.2, color: COMIC_PALETTE.goldNum, cap: 'round' });
          }
        }
      } else if (item.kind === 'RISK_SHRINE') {
        const r = item.radius;
        const available = item.available && item.active;
        const color = available ? COMIC_PALETTE.goldNum : 0x4b4869;

        // Glowing ground rune ring cleanly framed underneath the 2.5D Runic Wishing-Well
        g.circle(item.x, item.y + 4, r + 4)
          .fill({ color: available ? 0x112a22 : 0x151c18, alpha: 0.72 })
          .stroke({ width: 3.5, color: COMIC_PALETTE.inkNum });

        if (available) {
          const pulseR = r * (0.88 + 0.1 * Math.sin(this.clock * 5.2));
          g.circle(item.x, item.y + 4, pulseR).stroke({
            width: 3,
            color: COMIC_PALETTE.emeraldNum,
            alpha: 0.85,
          });
          g.circle(item.x, item.y + 4, r * 0.64).stroke({
            width: 2,
            color: COMIC_PALETTE.goldNum,
            alpha: 0.78,
          });

          if (item.progress > 0.01) {
            const start = -Math.PI / 2;
            const end = start + Math.min(1, item.progress) * Math.PI * 2;
            g.moveTo(item.x + Math.cos(start) * (r + 8), item.y + 4 + Math.sin(start) * (r + 8))
              .arc(item.x, item.y + 4, r + 8, start, end)
              .stroke({ width: 5, color, cap: 'round' });
          }
        }
      } else if (item.kind === 'EXPLOSIVE_PYLON' && item.active && item.armedTimer > 0) {
        // Armed explosive barrel blast radius telegraph (friendly/chain burst)
        const blastR = 190;
        const progress = Math.max(0, Math.min(1, item.progress || 0.65));
        g.circle(item.x, item.y, blastR * progress).fill({
          color: COMIC_PALETTE.chargerAmberNum,
          alpha: 0.18,
        });
        g.circle(item.x, item.y, blastR).stroke({
          width: 3,
          color: COMIC_PALETTE.goldNum,
          alpha: 0.85,
        });
      }
    }
  }

  private drawBossContainmentRing(world: ISimWorld, g: Graphics): void {
    const boss = world.boss;
    const cx = boss.arenaCenterX;
    const cy = boss.arenaCenterY;
    const r = boss.arenaRadius;
    const warning = boss.outsideRingTimer > 0;
    const ringColor = warning ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.goldNum;

    // Dark comic backing ring
    g.circle(cx, cy, r).stroke({ width: 8, color: COMIC_PALETTE.inkNum, alpha: 0.72 });
    // Main crisp containment boundary
    g.circle(cx, cy, r).stroke({
      width: warning ? 4.5 : 3,
      color: ringColor,
      alpha: warning ? 0.95 : 0.72,
    });

    // 24 Clockface notches around the Bailiff's containment arena!
    const rot = this.clock * (boss.phase === 2 ? 0.25 : 0.08);
    for (let i = 0; i < 24; i++) {
      const a = rot + (i * Math.PI * 2) / 24;
      const inner = i % 2 === 0 ? r - 18 : r - 10;
      g.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner)
        .lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
        .stroke({
          width: i % 2 === 0 ? 3 : 1.6,
          color: i % 6 === 0 ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.goldNum,
          alpha: 0.8,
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

      if (h.friendly) {
        // Player hazards ALWAYS hollow-ring + alpha-capped translucent tint (zero visual soup!)
        const fillAlpha = Math.min(0.18, 0.16 * vfxCap) * fade;
        const strokeAlpha = Math.min(0.82, 0.75 * vfxCap) * fade;
        const color = hexToNumber(h.color, COMIC_PALETTE.cyanNum);

        if (h.kind === 'gravity_well') {
          ground
            .circle(h.x, h.y, h.radius)
            .fill({ color: COMIC_PALETTE.violetNum, alpha: fillAlpha })
            .stroke({ width: 3, color: COMIC_PALETTE.violetNum, alpha: strokeAlpha });
          // Inward comic spiral arcs
          const r2 = h.radius * (0.62 - ((this.clock * 0.8) % 0.45));
          ground.circle(h.x, h.y, Math.max(8, r2)).stroke({
            width: 2.2,
            color: COMIC_PALETTE.paperWhiteNum,
            alpha: strokeAlpha * 0.8,
          });
        } else if (h.kind === 'static_trail' || h.kind === 'ember_strip') {
          const ex = h.endX ?? h.x;
          const ey = h.endY ?? h.y;
          if (Math.hypot(ex - h.x, ey - h.y) > 4) {
            ground
              .moveTo(h.x, h.y)
              .lineTo(ex, ey)
              .stroke({
                width: (h.width ?? h.radius * 1.4) + 4,
                color: COMIC_PALETTE.inkNum,
                alpha: strokeAlpha * 0.45,
                cap: 'round',
              });
            ground
              .moveTo(h.x, h.y)
              .lineTo(ex, ey)
              .stroke({
                width: h.width ?? h.radius * 1.2,
                color,
                alpha: fillAlpha * 1.6,
                cap: 'round',
              });
          } else {
            ground
              .circle(h.x, h.y, h.radius)
              .fill({ color, alpha: fillAlpha })
              .stroke({ width: 2.2, color, alpha: strokeAlpha });
          }
        } else {
          // acid_pool or generic friendly DoT zone — razor-crisp glowing emerald/violet ring over dark meadow!
          ground
            .circle(h.x, h.y, h.radius)
            .fill({ color, alpha: Math.min(0.24, fillAlpha * 1.25) })
            .stroke({ width: 4.5, color: COMIC_PALETTE.inkNum, alpha: strokeAlpha * 0.82 });
          ground.circle(h.x, h.y, h.radius - 2).stroke({
            width: 3,
            color,
            alpha: Math.min(0.95, strokeAlpha * 1.15),
          });
          ground.circle(h.x, h.y, h.radius * 0.65).stroke({
            width: 1.5,
            color: COMIC_PALETTE.paperWhiteNum,
            alpha: strokeAlpha * 0.45,
          });
          if (halftoneOn) {
            for (let b = 0; b < 6; b++) {
              const a = steppedAngle + b * 1.047;
              const br = h.radius * (0.35 + ((b * 17) % 10) * 0.045);
              ground
                .circle(h.x + Math.cos(a) * br, h.y + Math.sin(a) * br, 4.5)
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
          const thickness = Math.max(10, outerR - innerR);

          lethalTop.circle(h.x, h.y, midR).stroke({
            width: thickness + 6,
            color: COMIC_PALETTE.inkNum,
            alpha: 0.9 * fade,
          });
          lethalTop.circle(h.x, h.y, midR).stroke({
            width: thickness,
            color: COMIC_PALETTE.dangerNum,
            alpha: 0.88 * fade,
          });
          lethalTop.circle(h.x, h.y, midR).stroke({
            width: Math.max(3, thickness * 0.28),
            color: COMIC_PALETTE.dangerCoreNum,
            alpha: 0.95 * fade,
          });
        } else if (h.kind === 'cross_beam') {
          const baseAngle = h.angle ?? 0;
          const len = h.length ?? 560;
          const w = h.width ?? 28;
          // 4-arm clock-hand cross sweep!
          for (let arm = 0; arm < 4; arm++) {
            const a = baseAngle + (arm * Math.PI) / 2;
            const ex = h.x + Math.cos(a) * len;
            const ey = h.y + Math.sin(a) * len;
            lethalTop
              .moveTo(h.x, h.y)
              .lineTo(ex, ey)
              .stroke({ width: w + 8, color: COMIC_PALETTE.inkNum, alpha: 0.92 * fade, cap: 'round' });
            lethalTop
              .moveTo(h.x, h.y)
              .lineTo(ex, ey)
              .stroke({ width: w, color: COMIC_PALETTE.dangerNum, alpha: 0.92 * fade, cap: 'round' });
            lethalTop
              .moveTo(h.x, h.y)
              .lineTo(ex, ey)
              .stroke({
                width: Math.max(4, w * 0.34),
                color: COMIC_PALETTE.dangerCoreNum,
                alpha: 0.96 * fade,
                cap: 'round',
              });
          }
        } else {
          // enemy_zone (Sniper / Boss mortar pool)
          ground
            .circle(h.x, h.y, h.radius)
            .fill({ color: COMIC_PALETTE.dangerNum, alpha: 0.24 * fade })
            .stroke({ width: 4, color: COMIC_PALETTE.inkNum, alpha: 0.9 * fade });
          ground.circle(h.x, h.y, h.radius - 2).stroke({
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

      if (t.shape === 'circle') {
        // Outer ink boundary + reserved danger rim
        g.circle(t.x, t.y, t.radius)
          .fill({ color: dangerCol, alpha: 0.14 })
          .stroke({ width: 4.5, color: COMIC_PALETTE.inkNum, alpha: 0.9 });
        g.circle(t.x, t.y, t.radius).stroke({ width: 2.5, color: coreFlash, alpha: 0.95 });

        // Fill-to-edge inner expanding fill (communicates exact hitbox + exact detonation frame!)
        const fillR = Math.max(2, t.radius * progress);
        g.circle(t.x, t.y, fillR).fill({ color: dangerCol, alpha: 0.34 + progress * 0.2 });

        if (halftoneOn && t.radius >= 36) {
          const ringR = fillR * 0.65;
          for (let d = 0; d < 8; d++) {
            const a = (d * Math.PI) / 4;
            g.circle(t.x + Math.cos(a) * ringR, t.y + Math.sin(a) * ringR, 3.2).fill({
              color: COMIC_PALETTE.inkNum,
              alpha: 0.35,
            });
          }
        }
      } else if (t.shape === 'cone') {
        const halfArc = (t.arcRadians ?? Math.PI * 0.5) * 0.5;
        const a0 = t.angle - halfArc;
        const a1 = t.angle + halfArc;

        // Outer cone outline + soft base
        g.moveTo(t.x, t.y)
          .lineTo(t.x + Math.cos(a0) * t.radius, t.y + Math.sin(a0) * t.radius)
          .arc(t.x, t.y, t.radius, a0, a1)
          .closePath()
          .fill({ color: dangerCol, alpha: 0.15 })
          .stroke({ width: 4.5, color: COMIC_PALETTE.inkNum, alpha: 0.9 });

        g.moveTo(t.x, t.y)
          .lineTo(t.x + Math.cos(a0) * t.radius, t.y + Math.sin(a0) * t.radius)
          .arc(t.x, t.y, t.radius, a0, a1)
          .closePath()
          .stroke({ width: 2.4, color: coreFlash, alpha: 0.95 });

        // Fill-to-edge inner advancing wedge
        const fillR = Math.max(4, t.radius * progress);
        g.moveTo(t.x, t.y)
          .lineTo(t.x + Math.cos(a0) * fillR, t.y + Math.sin(a0) * fillR)
          .arc(t.x, t.y, fillR, a0, a1)
          .closePath()
          .fill({ color: dangerCol, alpha: 0.38 + progress * 0.22 });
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

        // Outer lane box
        g.poly([x0, y0, x1, y1, x2, y2, x3, y3], true)
          .fill({ color: dangerCol, alpha: 0.14 })
          .stroke({ width: 4, color: COMIC_PALETTE.inkNum, alpha: 0.9 });
        g.poly([x0, y0, x1, y1, x2, y2, x3, y3], true).stroke({
          width: 2.2,
          color: coreFlash,
          alpha: 0.95,
        });

        // Fill-to-edge advancing charge corridor
        const fillLen = Math.max(6, len * progress);
        const fx1 = t.x + dx * fillLen + nx * halfW;
        const fy1 = t.y + dy * fillLen + ny * halfW;
        const fx2 = t.x + dx * fillLen - nx * halfW;
        const fy2 = t.y + dy * fillLen - ny * halfW;
        g.poly([x0, y0, fx1, fy1, fx2, fy2, x3, y3], true).fill({
          color: dangerCol,
          alpha: 0.36 + progress * 0.24,
        });

        // Stepped 12 FPS scrolling directional chevrons inside lane
        const spacing = 32;
        for (let d = stepShift; d < len - 12; d += spacing) {
          const cx = t.x + dx * d;
          const cy = t.y + dy * d;
          const tipX = cx + dx * 10;
          const tipY = cy + dy * 10;
          g.moveTo(cx + nx * (halfW * 0.6), cy + ny * (halfW * 0.6))
            .lineTo(tipX, tipY)
            .lineTo(cx - nx * (halfW * 0.6), cy - ny * (halfW * 0.6))
            .stroke({ width: 2, color: COMIC_PALETTE.dangerCoreNum, alpha: 0.72 });
        }
      } else if (t.shape === 'ring') {
        const innerR = t.radius * progress;
        g.circle(t.x, t.y, t.radius).stroke({ width: 4.5, color: COMIC_PALETTE.inkNum, alpha: 0.85 });
        g.circle(t.x, t.y, t.radius).stroke({ width: 2.4, color: coreFlash, alpha: 0.95 });
        g.circle(t.x, t.y, Math.max(4, innerR)).stroke({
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

    const halfArc = (120 * Math.PI) / 180 / 2; // 120-degree frontal arc
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (!e.active || e.role !== 'shielder') continue;

      const arcR = e.radius + 9;
      const a0 = e.shieldArcAngle - halfArc;
      const a1 = e.shieldArcAngle + halfArc;

      // Crisp 120-degree frontal armor shield arc
      g.moveTo(e.x + Math.cos(a0) * arcR, e.y + Math.sin(a0) * arcR)
        .arc(e.x, e.y, arcR, a0, a1)
        .stroke({ width: 7, color: COMIC_PALETTE.inkNum, alpha: 0.9, cap: 'round' });
      g.moveTo(e.x + Math.cos(a0) * arcR, e.y + Math.sin(a0) * arcR)
        .arc(e.x, e.y, arcR, a0, a1)
        .stroke({ width: 3.6, color: 0x8fa6c9, alpha: 0.95, cap: 'round' });

      // Acid-lime comic buff tethers to shielded allies
      const tethers = e.tetherTargetIds;
      for (let t = 0; t < tethers.length; t++) {
        const ally = this.enemyLookup.get(tethers[t]!);
        if (!ally) continue;
        g.moveTo(e.x, e.y)
          .lineTo(ally.x, ally.y)
          .stroke({ width: 4, color: COMIC_PALETTE.inkNum, alpha: 0.55 });
        g.moveTo(e.x, e.y)
          .lineTo(ally.x, ally.y)
          .stroke({ width: 2, color: COMIC_PALETTE.sniperLimeNum, alpha: 0.78 });
        // Buffed node pip on ally
        g.circle(ally.x, ally.y - ally.radius - 4, 3.5)
          .fill({ color: COMIC_PALETTE.sniperLimeNum })
          .stroke({ width: 1.5, color: COMIC_PALETTE.inkNum });
      }
    }
  }

  private drawTouchAimPreview(
    world: ISimWorld,
    g: Graphics,
    hx: number,
    hy: number,
    preview: Readonly<TouchAimPreview>,
  ): void {
    const slot = preview.slot;
    if (!slot) return;

    const rawLen = Math.hypot(preview.dirX, preview.dirY);
    const dx = rawLen > 0.001 ? preview.dirX / rawLen : Math.cos(world.player.aimAngle);
    const dy = rawLen > 0.001 ? preview.dirY / rawLen : Math.sin(world.player.aimAngle);
    const angle = Math.atan2(dy, dx);
    const nx = -dy;
    const ny = dx;
    const cancelled = preview.cancelled;

    const strokeAlpha = cancelled ? 0.55 : 0.94;
    const fillAlpha = cancelled ? 0.14 : 0.2;
    const inkAlpha = cancelled ? 0.5 : 0.88;
    const stepShift = (Math.floor(this.clock * 14) % 4) * 7;

    if (slot === 'dash') {
      // Exact 185u Dash lane + landing ring
      const dashLen = 185;
      const col = cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.cyanNum;
      const lx = hx + dx * dashLen;
      const ly = hy + dy * dashLen;

      // Dashed comic trajectory segments
      for (let d = 22 + (stepShift % 22); d < dashLen - 22; d += 26) {
        const d1 = Math.min(dashLen - 22, d + 14);
        g.moveTo(hx + dx * d, hy + dy * d)
          .lineTo(hx + dx * d1, hy + dy * d1)
          .stroke({ width: 7, color: COMIC_PALETTE.inkNum, alpha: inkAlpha, cap: 'round' });
        g.moveTo(hx + dx * d, hy + dy * d)
          .lineTo(hx + dx * d1, hy + dy * d1)
          .stroke({ width: 3.6, color: col, alpha: strokeAlpha, cap: 'round' });
      }

      // Crisp landing ring at exact 185u destination
      g.circle(lx, ly, 22)
        .fill({ color: col, alpha: fillAlpha })
        .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: inkAlpha });
      g.circle(lx, ly, 22).stroke({ width: 2.6, color: col, alpha: strokeAlpha });
      g.circle(lx, ly, 4.5).fill({
        color: cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.paperWhiteNum,
        alpha: strokeAlpha,
      });
    } else if (slot === 'weapon') {
      const col = cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.goldNum;
      const weaponId = world.player.equippedGear.weapon;

      if (weaponId === 'ricochet_repeater') {
        // Piercing 5-shot fan spread lines
        const fanLen = 300;
        const spreadCount = 5;
        const totalSpread = (52 * Math.PI) / 180;
        for (let i = 0; i < spreadCount; i++) {
          const frac = i / (spreadCount - 1) - 0.5;
          const a = angle + frac * totalSpread;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          const sx = hx + cos * 24;
          const sy = hy + sin * 24;
          const ex = hx + cos * fanLen;
          const ey = hy + sin * fanLen;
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
          // Tip diamond dot
          g.circle(ex, ey, 3.5).fill({ color: col, alpha: strokeAlpha });
        }
      } else {
        // Arc Cleaver directional 110-degree cleave cone (240u)
        const coneR = 240;
        const halfArc = (110 * Math.PI) / 180 / 2;
        const a0 = angle - halfArc;
        const a1 = angle + halfArc;

        g.moveTo(hx, hy)
          .lineTo(hx + Math.cos(a0) * coneR, hy + Math.sin(a0) * coneR)
          .arc(hx, hy, coneR, a0, a1)
          .closePath()
          .fill({ color: col, alpha: fillAlpha })
          .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: inkAlpha });

        g.moveTo(hx, hy)
          .lineTo(hx + Math.cos(a0) * coneR, hy + Math.sin(a0) * coneR)
          .arc(hx, hy, coneR, a0, a1)
          .closePath()
          .stroke({ width: 2.6, color: col, alpha: strokeAlpha });

        // Crisp center aim spine
        g.moveTo(hx + dx * 26, hy + dy * 26)
          .lineTo(hx + dx * (coneR - 10), hy + dy * (coneR - 10))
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
        // Projected Gravity Well 220u along aim vector
        const col = cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.violetNum;
        const dist = 220;
        const wellR = 128;
        const wx = hx + dx * dist;
        const wy = hy + dy * dist;

        // Dashed tether from hero to projected well center
        for (let d = 26; d < dist - wellR * 0.2; d += 22) {
          const d1 = Math.min(dist, d + 11);
          g.moveTo(hx + dx * d, hy + dy * d)
            .lineTo(hx + dx * d1, hy + dy * d1)
            .stroke({ width: 4.5, color: COMIC_PALETTE.inkNum, alpha: inkAlpha, cap: 'round' });
          g.moveTo(hx + dx * d, hy + dy * d)
            .lineTo(hx + dx * d1, hy + dy * d1)
            .stroke({ width: 2.4, color: col, alpha: strokeAlpha, cap: 'round' });
        }

        g.circle(wx, wy, wellR)
          .fill({ color: col, alpha: fillAlpha })
          .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: inkAlpha });
        g.circle(wx, wy, wellR).stroke({ width: 2.8, color: col, alpha: strokeAlpha });
        // Inner swirling pull indicator
        const innerR = wellR * (0.55 - ((this.clock * 0.7) % 0.35));
        g.circle(wx, wy, Math.max(14, innerR)).stroke({
          width: 2,
          color: cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.paperWhiteNum,
          alpha: strokeAlpha * 0.75,
        });
      } else {
        // Aegis Grimoire 170u Projectile-Erase Nova ring centered on hero
        const col = cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.cyanNum;
        const novaR = 170;
        g.circle(hx, hy, novaR)
          .fill({ color: col, alpha: fillAlpha * 0.85 })
          .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: inkAlpha });
        g.circle(hx, hy, novaR).stroke({ width: 2.8, color: col, alpha: strokeAlpha });
        // 8 radial comic nova ticks
        for (let t = 0; t < 8; t++) {
          const a = angle + (t * Math.PI) / 4;
          g.moveTo(hx + Math.cos(a) * (novaR - 14), hy + Math.sin(a) * (novaR - 14))
            .lineTo(hx + Math.cos(a) * novaR, hy + Math.sin(a) * novaR)
            .stroke({ width: 2.6, color: COMIC_PALETTE.paperWhiteNum, alpha: strokeAlpha * 0.85 });
        }
      }
    } else if (slot === 'mount') {
      // Solar Gold (or Emerald for Gale Manta) thick 240u chevron charge arrow with speed-ticks
      const isManta = world.player.mountId === 'gale_manta';
      const col = cancelled
        ? COMIC_PALETTE.dangerNum
        : isManta
          ? COMIC_PALETTE.emeraldNum
          : COMIC_PALETTE.goldNum;
      const len = 240;
      const halfW = 24;
      const shaftEnd = len - 36;

      const poly = [
        hx + dx * 20 + nx * halfW,
        hy + dy * 20 + ny * halfW,
        hx + dx * shaftEnd + nx * halfW,
        hy + dy * shaftEnd + ny * halfW,
        hx + dx * shaftEnd + nx * (halfW + 14),
        hy + dy * shaftEnd + ny * (halfW + 14),
        hx + dx * len,
        hy + dy * len,
        hx + dx * shaftEnd - nx * (halfW + 14),
        hy + dy * shaftEnd - ny * (halfW + 14),
        hx + dx * shaftEnd - nx * halfW,
        hy + dy * shaftEnd - ny * halfW,
        hx + dx * 20 - nx * halfW,
        hy + dy * 20 - ny * halfW,
      ];

      g.poly(poly, true)
        .fill({ color: col, alpha: fillAlpha })
        .stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: inkAlpha, join: 'round' });
      g.poly(poly, true).stroke({ width: 2.6, color: col, alpha: strokeAlpha, join: 'round' });

      // Animated marching comic speed chevrons inside arrow shaft
      for (let d = 44 + stepShift; d < shaftEnd - 12; d += 38) {
        const cx = hx + dx * d;
        const cy = hy + dy * d;
        g.moveTo(cx + nx * 15, cy + ny * 15)
          .lineTo(cx + dx * 13, cy + dy * 13)
          .lineTo(cx - nx * 15, cy - ny * 15)
          .stroke({
            width: 2.6,
            color: cancelled ? COMIC_PALETTE.dangerNum : COMIC_PALETTE.paperWhiteNum,
            alpha: strokeAlpha * 0.85,
            cap: 'round',
            join: 'round',
          });
      }
    }

    // Immediate 1-frame cancellation visual: dashed crimson ring + crisp X centered on Hero
    if (cancelled) {
      const r = 40;
      g.circle(hx, hy, r)
        .fill({ color: COMIC_PALETTE.dangerNum, alpha: 0.14 })
        .stroke({ width: 4, color: COMIC_PALETTE.inkNum, alpha: 0.72 });
      g.circle(hx, hy, r).stroke({ width: 2.2, color: COMIC_PALETTE.dangerNum, alpha: 0.75 });
      const xSize = 15;
      g.moveTo(hx - xSize, hy - xSize)
        .lineTo(hx + xSize, hy + xSize)
        .moveTo(hx + xSize, hy - xSize)
        .lineTo(hx - xSize, hy + xSize)
        .stroke({ width: 6, color: COMIC_PALETTE.inkNum, alpha: 0.85, cap: 'round' });
      g.moveTo(hx - xSize, hy - xSize)
        .lineTo(hx + xSize, hy + xSize)
        .moveTo(hx + xSize, hy - xSize)
        .lineTo(hx - xSize, hy + xSize)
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
