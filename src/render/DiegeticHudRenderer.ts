import {
  ISO_ELLIPSE_RX,
  ISO_ELLIPSE_RY,
  worldAngleToIsoAngle,
  worldToIsoX,
  worldToIsoY,
} from '@engine/IsoProjection';
import type { VisualSettings } from '@sim/meta/SaveSchema';
import type { ISimWorld, PlayerState } from '@sim/types';
import { Container, Graphics, Text } from 'pixi.js';
import { COMIC_PALETTE, hexToNumber } from './ProceduralComicAtlas';

const DAMAGE_POOL_SIZE = 60;
const DAMAGE_AGGREGATION_WINDOW_SEC = 0.18;
const CALLOUT_POOL_SIZE = 2;

interface DamageNumberSlot {
  active: boolean;
  enemyId: number;
  amount: number;
  isCrit: boolean;
  isArmorReduced: boolean;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  ageSinceUpdate: number;
  text: Text;
}

interface CalloutSlot {
  active: boolean;
  x: number;
  y: number;
  life: number;
  maxLife: number;
  baseScale: number;
  text: Text;
}

function formatDamage(val: number): string {
  const rounded = Math.max(1, Math.round(val));
  if (rounded >= 1000) {
    return `${(rounded / 1000).toFixed(1)}k`;
  }
  return `${rounded}`;
}

/**
 * Renders world-anchored diegetic combat clarity and screen-edge directional guidance:
 * 1. Hero Foot-Ring HUD: 2 Cyan Dash charge arcs + 3 slot-tinted Active Spell cooldown micro-arcs
 *    + ready-flash pulses + subtle persistent hurtbox core anchor.
 * 2. Screen-Edge Comic Compass Chevrons pointing to Extraction Pad, Risk Shrine, and off-screen Boss.
 * 3. 180ms-aggregated pooled Damage Numbers (cap 60, 1.4x gold crits, `1.2k` format).
 * 4. Throttled skewed Spider-Verse Comic Callouts (`CRIT!`, `GRAZE!`, `PHASE 2!`, `EVOLUTION!`, max 2).
 */
export class DiegeticHudRenderer {
  /** World-space foot-ring (placed right under Hero in Layer 5). */
  public readonly footRingLayer = new Graphics();
  /** World-space damage numbers & comic callouts (Layer 7b, above bullets). */
  public readonly worldOverlayContainer = new Container();
  /** Screen-space compass chevrons (sibling above worldContainer). */
  public readonly screenCompassContainer = new Container();

  private readonly compassGraphics = new Graphics();
  private readonly compassLabels: Text[] = [];
  private readonly damagePool: DamageNumberSlot[] = [];
  private readonly calloutPool: CalloutSlot[] = [];

  // Track ready-flash pulses when charges/cooldowns finish
  private prevDashCharges = 2;
  private dashReadyFlash = 0;
  private prevWeaponCd = 0;
  private weaponReadyFlash = 0;
  private prevOffhandCd = 0;
  private offhandReadyFlash = 0;
  private prevMountCd = 0;
  private mountReadyFlash = 0;
  private calloutThrottleTimer = 0;

  constructor() {
    this.screenCompassContainer.addChild(this.compassGraphics);

    // Pre-allocate 3 reusable compass label badges (Extraction, Shrine, Boss)
    for (let i = 0; i < 3; i++) {
      const lbl = new Text({
        text: '',
        style: {
          fontFamily: 'Impact, "Arial Black", system-ui, sans-serif',
          fontSize: 11,
          fontWeight: '900',
          fill: COMIC_PALETTE.paperWhite,
          stroke: { color: COMIC_PALETTE.ink, width: 3.5, join: 'round' },
          letterSpacing: 0.8,
        },
      });
      lbl.anchor.set(0.5, 0.5);
      lbl.visible = false;
      this.screenCompassContainer.addChild(lbl);
      this.compassLabels.push(lbl);
    }

    // Pre-allocate 60 pooled damage number Text nodes (zero runtime GC)
    for (let i = 0; i < DAMAGE_POOL_SIZE; i++) {
      const txt = new Text({
        text: '',
        style: {
          fontFamily: 'Impact, "Arial Black", system-ui, sans-serif',
          fontSize: 16,
          fontWeight: '900',
          fill: COMIC_PALETTE.paperWhite,
          stroke: { color: COMIC_PALETTE.ink, width: 4, join: 'round' },
        },
      });
      txt.anchor.set(0.5, 0.5);
      txt.visible = false;
      this.worldOverlayContainer.addChild(txt);
      this.damagePool.push({
        active: false,
        enemyId: -1,
        amount: 0,
        isCrit: false,
        isArmorReduced: false,
        x: 0,
        y: 0,
        vy: -42,
        life: 0,
        maxLife: 0.62,
        ageSinceUpdate: 0,
        text: txt,
      });
    }

    // Pre-allocate max 2 concurrent skewed comic callout banners
    for (let i = 0; i < CALLOUT_POOL_SIZE; i++) {
      const txt = new Text({
        text: '',
        style: {
          fontFamily: 'Impact, "Arial Black", system-ui, sans-serif',
          fontSize: 22,
          fontWeight: '900',
          fill: COMIC_PALETTE.gold,
          stroke: { color: COMIC_PALETTE.ink, width: 5.5, join: 'round' },
          dropShadow: {
            color: COMIC_PALETTE.ink,
            alpha: 0.95,
            blur: 0,
            distance: 4,
            angle: Math.PI / 4,
          },
          letterSpacing: 1.2,
        },
      });
      txt.anchor.set(0.5, 0.5);
      txt.skew.set(-0.2, 0);
      txt.visible = false;
      this.worldOverlayContainer.addChild(txt);
      this.calloutPool.push({
        active: false,
        x: 0,
        y: 0,
        life: 0,
        maxLife: 0.85,
        baseScale: 1,
        text: txt,
      });
    }
  }

  /**
   * Spawns or aggregates (within 180ms per enemyId) a pooled floating damage number.
   */
  recordDamage(
    enemyId: number,
    x: number,
    y: number,
    damage: number,
    isCrit: boolean,
    isArmorReduced: boolean,
    settings: VisualSettings,
  ): void {
    if (settings.damageNumbers === 'off') return;
    if (settings.damageNumbers === 'crits' && !isCrit) return;

    // 1. Try aggregating into an existing recent slot for the same enemyId
    for (let i = 0; i < DAMAGE_POOL_SIZE; i++) {
      const s = this.damagePool[i]!;
      if (
        s.active &&
        s.enemyId === enemyId &&
        s.ageSinceUpdate <= DAMAGE_AGGREGATION_WINDOW_SEC
      ) {
        s.amount += damage;
        s.isCrit = s.isCrit || isCrit;
        s.isArmorReduced = s.isArmorReduced && isArmorReduced;
        s.x = x + (Math.random() - 0.5) * 8;
        s.y = Math.min(s.y, y - 14);
        s.life = Math.max(s.life, 0.55);
        s.ageSinceUpdate = 0;
        this.applyDamageStyle(s);
        return;
      }
    }

    // 2. Allocate free slot or evict oldest non-crit
    let target: DamageNumberSlot | null = null;
    let oldestNonCritLife = Infinity;
    let oldestAnyLife = Infinity;
    let oldestAny: DamageNumberSlot = this.damagePool[0]!;

    for (let i = 0; i < DAMAGE_POOL_SIZE; i++) {
      const s = this.damagePool[i]!;
      if (!s.active) {
        target = s;
        break;
      }
      if (s.life < oldestAnyLife) {
        oldestAnyLife = s.life;
        oldestAny = s;
      }
      if (!s.isCrit && s.life < oldestNonCritLife) {
        oldestNonCritLife = s.life;
        target = s;
      }
    }

    const slot = target ?? oldestAny;
    slot.active = true;
    slot.enemyId = enemyId;
    slot.amount = damage;
    slot.isCrit = isCrit;
    slot.isArmorReduced = isArmorReduced;
    slot.x = x + (Math.random() - 0.5) * 14;
    slot.y = y - 14;
    slot.vy = isCrit ? -68 : -48;
    slot.maxLife = isCrit ? 0.72 : 0.56;
    slot.life = slot.maxLife;
    slot.ageSinceUpdate = 0;
    slot.text.visible = true;
    this.applyDamageStyle(slot);
  }

  private applyDamageStyle(slot: DamageNumberSlot): void {
    const label = slot.isCrit ? `${formatDamage(slot.amount)}!` : formatDamage(slot.amount);
    slot.text.text = label;
    if (slot.isCrit) {
      slot.text.style.fill = COMIC_PALETTE.gold;
      slot.text.scale.set(1.42, 1.42);
    } else if (slot.isArmorReduced) {
      slot.text.style.fill = '#8F8AB0';
      slot.text.scale.set(0.84, 0.84);
    } else {
      slot.text.style.fill = COMIC_PALETTE.paperWhite;
      slot.text.scale.set(1.0, 1.0);
    }
    slot.text.position.set(slot.x, slot.y);
  }

  /**
   * Triggers a skewed Spider-Verse comic callout (`GRAZE!`, `PHASE 2!`, `EVOLUTION!`, etc.).
   * Strictly capped at 2 concurrent callouts to keep visual hierarchy punchy.
   */
  spawnCallout(
    x: number,
    y: number,
    text: string,
    colorHex: string = COMIC_PALETTE.gold,
    scale = 1,
    priority = false,
  ): void {
    if (!priority && this.calloutThrottleTimer > 0) return;
    if (!priority) this.calloutThrottleTimer = 0.28;

    let slot = this.calloutPool[0]!;
    if (slot.active) {
      const second = this.calloutPool[1]!;
      if (!second.active) {
        slot = second;
      } else if (priority) {
        slot = slot.life < second.life ? slot : second;
      } else {
        return; // Max 2 concurrent non-priority callouts
      }
    }

    slot.active = true;
    slot.x = x;
    slot.y = y - 36;
    slot.maxLife = priority ? 1.05 : 0.78;
    slot.life = slot.maxLife;
    slot.baseScale = scale;
    slot.text.text = text.toUpperCase();
    slot.text.style.fill = colorHex;
    slot.text.position.set(slot.x, slot.y);
    slot.text.visible = true;
    slot.text.alpha = 1;
    slot.text.scale.set(scale * 1.35, scale * 1.35);
  }

  update(
    world: ISimWorld,
    heroX: number,
    heroY: number,
    camX: number,
    camY: number,
    viewW: number,
    viewH: number,
    dt: number,
    worldZoom = 1,
  ): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));
    if (this.calloutThrottleTimer > 0) {
      this.calloutThrottleTimer = Math.max(0, this.calloutThrottleTimer - safeDt);
    }

    // 1. Foot-Ring Diegetic Cooldown HUD (simplified crisp Dash + Mount arcs in Camp)
    this.drawFootRing(world.player, heroX, heroY, safeDt, Boolean(world.map.isCamp));

    // 2. Pooled Damage Numbers
    for (let i = 0; i < DAMAGE_POOL_SIZE; i++) {
      const s = this.damagePool[i]!;
      if (!s.active) continue;
      s.life -= safeDt;
      s.ageSinceUpdate += safeDt;
      if (s.life <= 0) {
        s.active = false;
        s.text.visible = false;
        continue;
      }
      s.y += s.vy * safeDt;
      s.vy *= Math.exp(-4.5 * safeDt);
      const u = 1 - s.life / s.maxLife;
      const baseScale = s.isCrit ? 1.4 : s.isArmorReduced ? 0.84 : 1.0;
      const pop = u < 0.14 ? 1 + (1 - u / 0.14) * 0.35 : 1;
      s.text.position.set(s.x, s.y);
      s.text.scale.set(baseScale * pop, baseScale * pop);
      s.text.alpha = u > 0.65 ? (1 - u) / 0.35 : 1;
    }

    // 3. Skewed Comic Callouts
    for (let i = 0; i < CALLOUT_POOL_SIZE; i++) {
      const c = this.calloutPool[i]!;
      if (!c.active) continue;
      c.life -= safeDt;
      if (c.life <= 0) {
        c.active = false;
        c.text.visible = false;
        continue;
      }
      const u = 1 - c.life / c.maxLife;
      c.y -= 28 * safeDt * (1 - u * 0.6);
      const overshoot = u < 0.15 ? 1.38 - (u / 0.15) * 0.38 : 1.0;
      c.text.position.set(c.x, c.y);
      c.text.scale.set(c.baseScale * overshoot, c.baseScale * overshoot);
      c.text.alpha = u > 0.72 ? (1 - u) / 0.28 : 1;
    }

    // 4. Screen-Edge Comic Compass Chevrons (safe-area & zoom aware)
    this.drawCompassChevrons(world, camX, camY, viewW, viewH, worldZoom);
  }

  private drawFootRing(
    player: Readonly<PlayerState>,
    px: number,
    py: number,
    dt: number,
    isCamp: boolean,
  ): void {
    const g = this.footRingLayer;
    g.clear();

    // Detect newly ready charges/cooldowns for crisp ready-flash pulse
    if (player.dashCharges > this.prevDashCharges) this.dashReadyFlash = 0.22;
    this.prevDashCharges = player.dashCharges;
    this.dashReadyFlash = Math.max(0, this.dashReadyFlash - dt);

    const wCd = player.spells.weapon.cooldownRemaining;
    if (this.prevWeaponCd > 0 && wCd <= 0) this.weaponReadyFlash = 0.24;
    this.prevWeaponCd = wCd;
    this.weaponReadyFlash = Math.max(0, this.weaponReadyFlash - dt);

    const oCd = player.spells.offhand.cooldownRemaining;
    if (this.prevOffhandCd > 0 && oCd <= 0) this.offhandReadyFlash = 0.24;
    this.prevOffhandCd = oCd;
    this.offhandReadyFlash = Math.max(0, this.offhandReadyFlash - dt);

    const mCd = player.spells.mount.cooldownRemaining;
    if (this.prevMountCd > 0 && mCd <= 0) this.mountReadyFlash = 0.24;
    this.prevMountCd = mCd;
    this.mountReadyFlash = Math.max(0, this.mountReadyFlash - dt);

    if (!isCamp) {
      // Subtle persistent exact hurtbox anchor (2:1 isometric ellipse matching 12u circular hurtbox!)
      const hrx = player.hurtboxRadius * ISO_ELLIPSE_RX;
      const hry = player.hurtboxRadius * ISO_ELLIPSE_RY;
      g.ellipse(px, py, hrx, hry)
        .stroke({ width: 2.2, color: COMIC_PALETTE.inkNum, alpha: 0.48 });
      g.ellipse(px, py, Math.max(2, hrx - 1), Math.max(1, hry - 0.6))
        .stroke({ width: 1.2, color: COMIC_PALETTE.paperWhiteNum, alpha: 0.52 });

      // Compact aim-direction chevron pip along isometric aim angle outside foot ellipse
      const isoAimAngle = worldAngleToIsoAngle(player.aimAngle);
      const aimCos = Math.cos(isoAimAngle);
      const aimSin = Math.sin(isoAimAngle);
      const aimPerpX = -aimSin;
      const aimPerpY = aimCos;
      const tipX = px + aimCos * 30;
      const tipY = py + aimSin * 18;
      const baseX = px + aimCos * 22;
      const baseY = py + aimSin * 13;
      g.poly(
        [
          tipX,
          tipY,
          baseX + aimPerpX * 4.5,
          baseY + aimPerpY * 4.5,
          baseX - aimPerpX * 4.5,
          baseY - aimPerpY * 4.5,
        ],
        true,
      )
        .fill({ color: player.autoAimLocked ? COMIC_PALETTE.goldNum : COMIC_PALETTE.cyanNum, alpha: 0.92 })
        .stroke({ width: 1.8, color: COMIC_PALETTE.inkNum, alpha: 0.9 });
    }

    // Bottom Inner 2:1 Elliptical Arc: Dash Charge Segments (Cyan #00F0FF)
    const dashRx = 33;
    const dashRy = 18;
    const maxCharges = Math.max(1, player.maxDashCharges);
    const totalSpan = 1.65;
    const gap = 0.14;
    const segSpan = (totalSpan - gap * (maxCharges - 1)) / maxCharges;
    const baseStart = Math.PI / 2 - totalSpan / 2;

    for (let i = 0; i < maxCharges; i++) {
      const a0 = baseStart + i * (segSpan + gap);
      const a1 = a0 + segSpan;
      this.traceEllipseArc(g, px, py, dashRx, dashRy, a0, a1, 12);
      g.stroke({ width: 5.5, color: COMIC_PALETTE.inkNum, alpha: 0.72, cap: 'round' });

      let fillFrac = 0;
      if (i < player.dashCharges) {
        fillFrac = 1;
      } else if (i === player.dashCharges && player.dashRechargeDuration > 0) {
        fillFrac = Math.max(
          0,
          Math.min(1, 1 - player.dashRechargeTimer / player.dashRechargeDuration),
        );
      }
      if (fillFrac > 0.02) {
        const fa1 = a0 + segSpan * fillFrac;
        const color =
          this.dashReadyFlash > 0 && i === player.dashCharges - 1
            ? COMIC_PALETTE.paperWhiteNum
            : COMIC_PALETTE.cyanNum;
        this.traceEllipseArc(g, px, py, dashRx, dashRy, a0, fa1, 12);
        g.stroke({
          width: 3,
          color,
          alpha: fillFrac >= 1 ? 0.95 : 0.45,
          cap: 'round',
        });
      }
    }

    // Outer Active Spell Micro-Arcs on 2:1 Foot Ellipse (in Camp, hide suppressed Weapon/Offhand arcs!)
    const spellRx = 42;
    const spellRy = 23;
    if (!isCamp) {
      this.drawSpellMicroArc(
        g,
        px,
        py,
        spellRx,
        spellRy,
        Math.PI * 0.94,
        Math.PI * 1.24,
        player.spells.weapon,
        hexToNumber(player.spells.weapon.accentColor, COMIC_PALETTE.goldNum),
        this.weaponReadyFlash,
      );
      this.drawSpellMicroArc(
        g,
        px,
        py,
        spellRx,
        spellRy,
        Math.PI * 1.35,
        Math.PI * 1.65,
        player.spells.offhand,
        hexToNumber(player.spells.offhand.accentColor, COMIC_PALETTE.violetNum),
        this.offhandReadyFlash,
      );
    }
    this.drawSpellMicroArc(
      g,
      px,
      py,
      spellRx,
      spellRy,
      Math.PI * 1.76,
      Math.PI * 2.06,
      player.spells.mount,
      hexToNumber(player.spells.mount.accentColor, COMIC_PALETTE.emeraldNum),
      this.mountReadyFlash,
    );
  }

  private traceEllipseArc(
    g: Graphics,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    a0: number,
    a1: number,
    steps = 12,
  ): void {
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      const x = cx + Math.cos(a) * rx;
      const y = cy + Math.sin(a) * ry;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
  }

  private drawSpellMicroArc(
    g: Graphics,
    px: number,
    py: number,
    rx: number,
    ry: number,
    a0: number,
    a1: number,
    spell: PlayerState['spells']['weapon'],
    color: number,
    readyFlash: number,
  ): void {
    this.traceEllipseArc(g, px, py, rx, ry, a0, a1, 10);
    g.stroke({ width: 5, color: COMIC_PALETTE.inkNum, alpha: 0.65, cap: 'round' });

    const isActive = spell.activeRemaining > 0 && spell.activeDuration > 0;
    const isReady = spell.cooldownRemaining <= 0.01;
    const ratio = isActive
      ? Math.max(0, Math.min(1, spell.activeRemaining / spell.activeDuration))
      : spell.cooldownMax > 0
        ? Math.max(0, Math.min(1, 1 - spell.cooldownRemaining / spell.cooldownMax))
        : 1;

    if (ratio > 0.02) {
      const endA = a0 + (a1 - a0) * ratio;
      const strokeColor =
        readyFlash > 0 || isActive ? COMIC_PALETTE.paperWhiteNum : color;
      this.traceEllipseArc(g, px, py, rx, ry, a0, endA, 10);
      g.stroke({
        width: isActive ? 3.8 : 2.6,
        color: strokeColor,
        alpha: isReady || isActive ? 0.94 : 0.42,
        cap: 'round',
      });
    }
  }

  private drawCompassChevrons(
    world: ISimWorld,
    camX: number,
    camY: number,
    viewW: number,
    viewH: number,
    worldZoom: number,
  ): void {
    const g = this.compassGraphics;
    g.clear();
    for (let i = 0; i < this.compassLabels.length; i++) {
      this.compassLabels[i]!.visible = false;
    }

    if (world.phase !== 'running' && world.phase !== 'paused') return;

    const halfW = viewW * 0.5;
    const halfH = viewH * 0.5;
    const isCompact = viewH < 560 || viewW < 960;

    // Safe-area aware inset margins so iPhone Dynamic Island (59px landscape), notches, and top HUD never overlap pointers
    const isMobileLandscape = isCompact && viewW > viewH;
    const marginLeft = isMobileLandscape ? 58 : isCompact ? 38 : 46;
    const marginRight = isMobileLandscape ? 58 : isCompact ? 38 : 46;
    const marginTop = isCompact ? 62 : 52;
    const marginBottom = isCompact ? 46 : 44;

    const minX = marginLeft;
    const maxX = Math.max(minX + 20, viewW - marginRight);
    const minY = marginTop;
    const maxY = Math.max(minY + 20, viewH - marginBottom);

    let labelIdx = 0;

    const drawTarget = (wx: number, wy: number, color: number, tag: string): void => {
      const ix = worldToIsoX(wx, wy);
      const iy = worldToIsoY(wx, wy);
      const sx = (ix - camX) * worldZoom + halfW;
      const sy = (iy - camY) * worldZoom + halfH;
      // Only show edge chevron when target lies outside the safe viewport frame
      if (sx >= minX - 10 && sx <= maxX + 10 && sy >= minY - 10 && sy <= maxY + 10) return;

      const dx = sx - halfW;
      const dy = sy - halfH;
      const angle = Math.atan2(dy, dx);

      const scaleX =
        dx > 0.001
          ? (maxX - halfW) / dx
          : dx < -0.001
            ? (minX - halfW) / dx
            : Infinity;
      const scaleY =
        dy > 0.001
          ? (maxY - halfH) / dy
          : dy < -0.001
            ? (minY - halfH) / dy
            : Infinity;
      const t = Math.max(0, Math.min(scaleX, scaleY));
      const ex = halfW + dx * t;
      const ey = halfH + dy * t;

      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const px = -sin;
      const py = cos;

      // Bold comic chevron arrow
      const tipX = ex + cos * 14;
      const tipY = ey + sin * 14;
      const leftX = ex - cos * 8 + px * 11;
      const leftY = ey - sin * 8 + py * 11;
      const notchX = ex - cos * 3;
      const notchY = ey - sin * 3;
      const rightX = ex - cos * 8 - px * 11;
      const rightY = ey - sin * 8 - py * 11;

      g.poly([tipX, tipY, leftX, leftY, notchX, notchY, rightX, rightY], true)
        .fill({ color })
        .stroke({ width: 3, color: COMIC_PALETTE.inkNum, join: 'round' });

      if (labelIdx < this.compassLabels.length) {
        const lbl = this.compassLabels[labelIdx++]!;
        lbl.text = tag;
        lbl.position.set(ex - cos * 22, ey - sin * 22);
        lbl.visible = true;
      }
    };

    // Priority 1: Boss
    if (world.boss.active) {
      drawTarget(world.boss.x, world.boss.y, COMIC_PALETTE.dangerNum, 'BOSS');
    }

    // Priority 2: Active Extraction Portal & Available Risk Shrine
    for (let i = 0; i < world.interactables.length; i++) {
      const item = world.interactables[i]!;
      if (item.kind === 'EXTRACTION_PAD' && (item.available || world.extractionOpen)) {
        drawTarget(item.x, item.y, COMIC_PALETTE.emeraldNum, 'RIFT');
      } else if (item.kind === 'RISK_SHRINE' && item.available && item.active) {
        drawTarget(item.x, item.y, COMIC_PALETTE.goldNum, 'SHRINE');
      }
    }
  }

  clear(): void {
    for (let i = 0; i < DAMAGE_POOL_SIZE; i++) {
      const s = this.damagePool[i]!;
      s.active = false;
      s.text.visible = false;
    }
    for (let i = 0; i < CALLOUT_POOL_SIZE; i++) {
      const c = this.calloutPool[i]!;
      c.active = false;
      c.text.visible = false;
    }
    this.footRingLayer.clear();
    this.compassGraphics.clear();
  }

  destroy(): void {
    this.footRingLayer.destroy();
    this.worldOverlayContainer.destroy({ children: true });
    this.screenCompassContainer.destroy({ children: true });
  }
}
