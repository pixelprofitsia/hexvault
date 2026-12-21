import { CanvasSource, Rectangle, type TextureSource } from 'pixi.js';
import type { AtlasFrameEntry, SpriteKey, TextureRegistry } from './TextureRegistry';

/**
 * Canonical HEXVAULT Spider-Verse / Graphic-Novel Color Architecture.
 * Strictly separates moody architectural ground, desaturated fodder silhouettes,
 * electric cool/gold hero power, and reserved Hot-Magenta (#FF1E6E) lethal danger.
 */
export const COMIC_PALETTE = {
  // Architectural ground (Value 12-22%, Sat 15-28%)
  voidAbyss: '#0B0A14',
  voidHatch: '#18162B',
  curbFace: '#121120',
  plazaBase: '#1B1A2E',
  plazaTrim: '#24233D',
  streetMark: '#3B3A5C',

  // Moonlit Medieval Meadow & Castle Cobblestone Tokens (v0.3.0)
  meadowAbyss: '#0B120E',
  meadowAbyssNum: 0x0b120e,
  meadowHatch: '#121E17',
  meadowHatchNum: 0x121e17,
  meadowCurb: '#0E1712',
  meadowCurbNum: 0x0e1712,
  meadowBase: '#16241B',
  meadowBaseNum: 0x16241b,
  meadowZone: '#1D2F23',
  meadowZoneNum: 0x1d2f23,
  meadowTuft: '#253D2D',
  meadowTuftNum: 0x253d2d,
  cobbleBase: '#252A36',
  cobbleBaseNum: 0x252a36,
  cobbleRim: '#343B4D',
  cobbleRimNum: 0x343b4d,
  ivoryPlate: '#F4F6FF',
  ivoryPlateNum: 0xf4f6ff,

  // Master Ink & Shadows
  ink: '#0B0A14',
  inkNum: 0x0b0a14,
  shadow: '#07060F',
  shadowNum: 0x07060f,

  // Hero & Active Spells (Cool/Gold electric spectrum)
  paperWhite: '#F8F7FF',
  paperWhiteNum: 0xf8f7ff,
  cyan: '#00F0FF',
  cyanNum: 0x00f0ff,
  gold: '#FFE600',
  goldNum: 0xffe600,
  cobalt: '#3A86FF',
  cobaltNum: 0x3a86ff,
  violet: '#A855F7',
  violetNum: 0xa855f7,
  emerald: '#00F5A0',
  emeraldNum: 0x00f5a0,
  crimsonCape: '#FF4D3D',
  crimsonCapeNum: 0xff4d3d,

  // Enemy Hierarchy (Muted bodies + reserved lethal danger)
  fodderSlate: '#4B4869',
  fodderSlateLight: '#6C6891',
  fodderMauve: '#5A4F6E',
  fodderMauveLight: '#7D6E96',
  fodderTeal: '#3F5563',
  fodderTealLight: '#5C7B8E',
  chargerAmber: '#FF7A00',
  chargerAmberNum: 0xff7a00,
  sniperLime: '#B8FF00',
  sniperLimeNum: 0xb8ff00,

  // STRICTLY RESERVED LETHAL DANGER HUE
  dangerCore: '#FFF0F6',
  dangerCoreNum: 0xfff0f6,
  danger: '#FF1E6E',
  dangerNum: 0xff1e6e,

  // XP & Extraction Loot
  xpMint: '#38F9B3',
  xpCyan: '#00D4FF',
  xpGold: '#FFE600',
  lootAmber: '#FFB703',
} as const;

export function hexToNumber(hex: string, fallback = 0xffffff): number {
  if (!hex || hex[0] !== '#') return fallback;
  const parsed = Number.parseInt(hex.slice(1), 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const ATLAS_LOGICAL_SIZE = 1024;
const SUPERSAMPLE = 2; // 2048x2048 backing canvas -> crisp 2x retina vector outlines
const PAD = 4;

interface PackCursor {
  x: number;
  y: number;
  rowHeight: number;
}

type DrawCellFn = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  pts: readonly [number, number][],
  close = true,
): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i]![0], pts[i]![1]);
  }
  if (close) ctx.closePath();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  points: number,
  outerR: number,
  innerR: number,
  rotOffset = -Math.PI / 2,
): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = rotOffset + (i * Math.PI) / points;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawBenDayMask(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  spacing: number,
  radius: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  let row = 0;
  for (let py = y; py <= y + h; py += spacing) {
    const offsetX = row % 2 === 0 ? 0 : spacing * 0.5;
    for (let px = x + offsetX; px <= x + w; px += spacing) {
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    row++;
  }
  ctx.restore();
}

/**
 * Boot-time 2x-supersampled Spider-Verse graphic-novel vector atlas builder.
 * Packs ALL entities, projectiles, gems, loot, and VFX particles onto ONE single
 * `CanvasSource` so PixiJS v8 batches hundreds of enemies & particles in minimal draw calls.
 * Auto-bakes paired `#F8F7FF` pure-white silhouette hit-flash frames beside every combat sprite.
 */
export function buildProceduralComicAtlas(registry: TextureRegistry): TextureSource {
  const atlasCanvas = createCanvas(
    ATLAS_LOGICAL_SIZE * SUPERSAMPLE,
    ATLAS_LOGICAL_SIZE * SUPERSAMPLE,
  );
  const atlasCtx = atlasCanvas.getContext('2d');
  if (!atlasCtx) {
    throw new Error('Failed to acquire 2D context for ProceduralComicAtlas');
  }
  atlasCtx.clearRect(0, 0, atlasCanvas.width, atlasCanvas.height);

  // Reusable supersampled scratch buffer for individual sprite + flash silhouette baking
  const scratchCanvas = createCanvas(256 * SUPERSAMPLE, 256 * SUPERSAMPLE);
  const scratchCtx = scratchCanvas.getContext('2d')!;

  const cursor: PackCursor = { x: PAD, y: PAD, rowHeight: 0 };
  const entries: Partial<Record<SpriteKey, AtlasFrameEntry>> = {};

  const allocSlot = (w: number, h: number): { x: number; y: number } => {
    if (cursor.x + w + PAD > ATLAS_LOGICAL_SIZE) {
      cursor.x = PAD;
      cursor.y += cursor.rowHeight + PAD;
      cursor.rowHeight = 0;
    }
    const pos = { x: cursor.x, y: cursor.y };
    cursor.x += w + PAD;
    if (h > cursor.rowHeight) cursor.rowHeight = h;
    return pos;
  };

  const bakeSprite = (
    key: SpriteKey,
    w: number,
    h: number,
    withFlash: boolean,
    drawFn: DrawCellFn,
    anchor: { x: number; y: number } = { x: 0.5, y: 0.5 },
  ): void => {
    const pw = w * SUPERSAMPLE;
    const ph = h * SUPERSAMPLE;

    scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
    scratchCtx.clearRect(0, 0, pw, ph);
    scratchCtx.save();
    scratchCtx.scale(SUPERSAMPLE, SUPERSAMPLE);
    scratchCtx.lineJoin = 'round';
    scratchCtx.lineCap = 'round';
    drawFn(scratchCtx, w, h);
    scratchCtx.restore();

    const pos = allocSlot(w, h);
    atlasCtx.drawImage(
      scratchCanvas,
      0,
      0,
      pw,
      ph,
      pos.x * SUPERSAMPLE,
      pos.y * SUPERSAMPLE,
      pw,
      ph,
    );

    const entry: AtlasFrameEntry = {
      frame: new Rectangle(pos.x, pos.y, w, h),
      anchor,
    };

    if (withFlash) {
      // Auto-bake paired pure-white (#F8F7FF) comic silhouette directly beside the sprite
      scratchCtx.save();
      scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
      scratchCtx.globalCompositeOperation = 'source-in';
      scratchCtx.fillStyle = COMIC_PALETTE.paperWhite;
      scratchCtx.fillRect(0, 0, pw, ph);
      scratchCtx.restore();

      const flashPos = allocSlot(w, h);
      atlasCtx.drawImage(
        scratchCanvas,
        0,
        0,
        pw,
        ph,
        flashPos.x * SUPERSAMPLE,
        flashPos.y * SUPERSAMPLE,
        pw,
        ph,
      );
      entry.flashFrame = new Rectangle(flashPos.x, flashPos.y, w, h);
    }

    entries[key] = entry;
  };

  // =========================================================================
  // 1. PLAYABLE HERO CLASSES (Bold 3px ink, crisp cel highlights, distinct silhouettes)
  // =========================================================================
  bakeSprite('hero_vanguard', 56, 56, true, (ctx) => {
    // Sleek angled hood + tactical shoulders + glowing cyan visor
    // Shoulders / torso
    drawPolygon(ctx, [
      [12, 34],
      [18, 22],
      [38, 22],
      [44, 34],
      [39, 46],
      [17, 46],
    ]);
    ctx.fillStyle = '#252647';
    ctx.fill();
    // Cel specular cut on right shoulder
    drawPolygon(ctx, [
      [29, 22],
      [38, 22],
      [44, 34],
      [39, 45],
      [30, 45],
    ]);
    ctx.fillStyle = '#3B3D6B';
    ctx.fill();
    // Chest lightning emblem
    drawPolygon(ctx, [
      [28, 28],
      [33, 33],
      [29, 35],
      [32, 41],
      [24, 35],
      [27, 33],
    ]);
    ctx.fillStyle = COMIC_PALETTE.cyan;
    ctx.fill();
    // Torso ink outline
    drawPolygon(ctx, [
      [12, 34],
      [18, 22],
      [38, 22],
      [44, 34],
      [39, 46],
      [17, 46],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Sharp asymmetrical comic hood + head
    drawPolygon(ctx, [
      [16, 23],
      [21, 9],
      [36, 10],
      [41, 22],
      [36, 30],
      [20, 30],
    ]);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();
    // Hood shadow half
    drawPolygon(ctx, [
      [16, 23],
      [21, 9],
      [27, 10],
      [25, 30],
      [20, 30],
    ]);
    ctx.fillStyle = '#C9C8E6';
    ctx.fill();
    // Dark faceplate recess
    drawPolygon(ctx, [
      [20, 17],
      [38, 17],
      [36, 27],
      [21, 27],
    ]);
    ctx.fillStyle = COMIC_PALETTE.ink;
    ctx.fill();
    // High-voltage cyan visor slit
    drawPolygon(ctx, [
      [22, 20],
      [37, 19],
      [35, 24],
      [23, 24],
    ]);
    ctx.fillStyle = COMIC_PALETTE.cyan;
    ctx.fill();
    // Visor paper-white gleam
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fillRect(29, 20, 6, 2);

    // Master hood ink outline
    drawPolygon(ctx, [
      [16, 23],
      [21, 9],
      [36, 10],
      [41, 22],
      [36, 30],
      [20, 30],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.stroke();
  });

  bakeSprite('hero_arc_smith', 58, 58, true, (ctx) => {
    // Broad asymmetrical cobalt/gold tech-pauldron + dual yellow goggles + arc pack
    // Backpack coils
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.6;
    ctx.fillRect(10, 16, 8, 22);
    ctx.strokeRect(10, 16, 8, 22);

    // Broad armored torso
    drawPolygon(ctx, [
      [11, 35],
      [15, 20],
      [43, 20],
      [48, 34],
      [41, 48],
      [17, 48],
    ]);
    ctx.fillStyle = '#243C6E';
    ctx.fill();
    // Oversized golden right pauldron
    drawPolygon(ctx, [
      [32, 18],
      [46, 19],
      [50, 32],
      [40, 36],
      [33, 28],
    ]);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Torso outline
    drawPolygon(ctx, [
      [11, 35],
      [15, 20],
      [43, 20],
      [48, 34],
      [41, 48],
      [17, 48],
    ]);
    ctx.stroke();

    // Head with dual glowing engineer goggles
    ctx.beginPath();
    ctx.arc(29, 21, 11, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.cobalt;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Goggle strap + twin yellow lenses
    ctx.fillStyle = COMIC_PALETTE.ink;
    ctx.fillRect(18, 17, 22, 8);
    ctx.beginPath();
    ctx.arc(24, 21, 4.2, 0, Math.PI * 2);
    ctx.arc(34, 21, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fill();
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fillRect(23, 19, 2.2, 2);
    ctx.fillRect(33, 19, 2.2, 2);
  });

  bakeSprite('hero_hex_broker', 58, 58, true, (ctx) => {
    // High jagged upturned syndicate collar + violet/gold hex-mask
    drawPolygon(ctx, [
      [10, 22],
      [19, 10],
      [29, 18],
      [39, 10],
      [48, 22],
      [43, 46],
      [15, 46],
    ]);
    ctx.fillStyle = '#3A1D5C';
    ctx.fill();
    // Gold coat lapel
    drawPolygon(ctx, [
      [21, 27],
      [29, 44],
      [37, 27],
      [29, 32],
    ]);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fill();
    drawPolygon(ctx, [
      [10, 22],
      [19, 10],
      [29, 18],
      [39, 10],
      [48, 22],
      [43, 46],
      [15, 46],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Hexagonal syndicate mask
    drawPolygon(ctx, [
      [29, 10],
      [39, 16],
      [38, 28],
      [29, 33],
      [20, 28],
      [19, 16],
    ]);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();
    ctx.stroke();

    // Glowing violet eyes
    drawPolygon(ctx, [
      [22, 19],
      [27, 21],
      [23, 24],
    ]);
    drawPolygon(ctx, [
      [36, 19],
      [31, 21],
      [35, 24],
    ]);
    ctx.fillStyle = COMIC_PALETTE.violet;
    ctx.fill();
  });

  // =========================================================================
  // 2. VISIBLE EQUIPPED WEAPONS, OFFHANDS & MOUNTS
  // =========================================================================
  bakeSprite('gear_arc_cleaver', 40, 20, false, (ctx) => {
    drawPolygon(ctx, [
      [4, 12],
      [12, 8],
      [34, 3],
      [38, 10],
      [30, 16],
      [12, 14],
    ]);
    ctx.fillStyle = COMIC_PALETTE.cyan;
    ctx.fill();
    // Razor white leading edge
    drawPolygon(ctx, [
      [14, 8],
      [34, 3],
      [37, 7],
      [16, 10],
    ]);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();
    drawPolygon(ctx, [
      [4, 12],
      [12, 8],
      [34, 3],
      [38, 10],
      [30, 16],
      [12, 14],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  });

  bakeSprite('gear_ricochet_repeater', 34, 18, false, (ctx) => {
    drawPolygon(ctx, [
      [4, 13],
      [8, 5],
      [30, 5],
      [30, 11],
      [15, 11],
      [12, 16],
    ]);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fill();
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fillRect(10, 6, 18, 2.5);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  });

  bakeSprite('gear_aegis_grimoire', 24, 24, false, (ctx) => {
    drawPolygon(ctx, [
      [3, 6],
      [12, 3],
      [21, 6],
      [21, 19],
      [12, 21],
      [3, 19],
    ]);
    ctx.fillStyle = COMIC_PALETTE.cobalt;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    drawStar(ctx, 12, 12, 4, 6, 2.5);
    ctx.fillStyle = COMIC_PALETTE.cyan;
    ctx.fill();
  });

  bakeSprite('gear_vortex_lantern', 24, 24, false, (ctx) => {
    drawPolygon(ctx, [
      [12, 2],
      [20, 8],
      [18, 20],
      [6, 20],
      [4, 8],
    ]);
    ctx.fillStyle = '#2B1B4A';
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(12, 12, 4.8, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.violet;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(12, 12, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();
  });

  bakeSprite('mount_volt_strider', 76, 44, false, (ctx) => {
    // Sleek angled cyber-hoverbike facing +X with twin rear thrusters & forward ram prow
    // Exhaust flames
    drawPolygon(ctx, [
      [2, 14],
      [14, 10],
      [14, 18],
    ]);
    drawPolygon(ctx, [
      [2, 30],
      [14, 26],
      [14, 34],
    ]);
    ctx.fillStyle = COMIC_PALETTE.cyan;
    ctx.fill();

    // Main aggressive chassis
    drawPolygon(ctx, [
      [12, 12],
      [46, 8],
      [72, 22],
      [46, 36],
      [12, 32],
      [18, 22],
    ]);
    ctx.fillStyle = '#1E2342';
    ctx.fill();
    // Gold racing chevron
    drawPolygon(ctx, [
      [34, 13],
      [60, 22],
      [34, 31],
      [42, 22],
    ]);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fill();
    // Cyan front neon cowling
    drawPolygon(ctx, [
      [54, 16],
      [70, 22],
      [54, 28],
      [59, 22],
    ]);
    ctx.fillStyle = COMIC_PALETTE.cyan;
    ctx.fill();

    drawPolygon(ctx, [
      [12, 12],
      [46, 8],
      [72, 22],
      [46, 36],
      [12, 32],
      [18, 22],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.stroke();
  });

  bakeSprite('mount_gale_manta', 76, 56, false, (ctx) => {
    // Wide aerodynamic emerald-cyan sky-manta facing +X
    drawPolygon(ctx, [
      [10, 28],
      [28, 6],
      [68, 28],
      [28, 50],
      [22, 33],
      [4, 28],
      [22, 23],
    ]);
    ctx.fillStyle = '#13474F';
    ctx.fill();
    // Glowing wingtip leading stripes
    drawPolygon(ctx, [
      [29, 9],
      [64, 28],
      [50, 28],
      [28, 15],
    ]);
    drawPolygon(ctx, [
      [29, 47],
      [64, 28],
      [50, 28],
      [28, 41],
    ]);
    ctx.fillStyle = COMIC_PALETTE.emerald;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 3;
    drawPolygon(ctx, [
      [10, 28],
      [28, 6],
      [68, 28],
      [28, 50],
      [22, 33],
      [4, 28],
      [22, 23],
    ]);
    ctx.stroke();
  });

  // =========================================================================
  // 3. 5 ENEMY ROLES + MINI + BOSS (Desaturated mid-tones + 1.5px-3.5px ink)
  // =========================================================================
  bakeSprite('enemy_swarmer', 34, 34, true, (ctx) => {
    // Low spiky jagged triad-shard imp
    drawPolygon(ctx, [
      [17, 4],
      [29, 13],
      [26, 28],
      [17, 25],
      [8, 28],
      [5, 13],
    ]);
    ctx.fillStyle = COMIC_PALETTE.fodderSlate;
    ctx.fill();
    // Crisp 2-tone cel highlight
    drawPolygon(ctx, [
      [17, 4],
      [29, 13],
      [26, 24],
      [17, 19],
    ]);
    ctx.fillStyle = COMIC_PALETTE.fodderSlateLight;
    ctx.fill();
    // Angry tiny neon slits
    ctx.fillStyle = COMIC_PALETTE.danger;
    ctx.fillRect(11, 14, 4, 2.5);
    ctx.fillRect(19, 14, 4, 2.5);

    drawPolygon(ctx, [
      [17, 4],
      [29, 13],
      [26, 28],
      [17, 25],
      [8, 28],
      [5, 13],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  });

  bakeSprite('enemy_mini_swarmer', 24, 24, true, (ctx) => {
    drawPolygon(ctx, [
      [12, 3],
      [21, 12],
      [16, 21],
      [8, 21],
      [3, 12],
    ]);
    ctx.fillStyle = COMIC_PALETTE.fodderMauve;
    ctx.fill();
    ctx.fillStyle = COMIC_PALETTE.danger;
    ctx.fillRect(9, 10, 6, 3);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  });

  bakeSprite('enemy_charger', 52, 52, true, (ctx) => {
    // Broad armored bull-shouldered wedge facing +X with burnt-amber (#FF7A00) horns
    // Twin forward horns
    drawPolygon(ctx, [
      [28, 12],
      [48, 8],
      [38, 21],
    ]);
    drawPolygon(ctx, [
      [28, 40],
      [48, 44],
      [38, 31],
    ]);
    ctx.fillStyle = COMIC_PALETTE.chargerAmber;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Heavy armored trapezoid torso
    drawPolygon(ctx, [
      [8, 14],
      [34, 11],
      [44, 26],
      [34, 41],
      [8, 38],
      [13, 26],
    ]);
    ctx.fillStyle = COMIC_PALETTE.fodderSlate;
    ctx.fill();
    // Cel shoulder bevel
    drawPolygon(ctx, [
      [18, 13],
      [34, 11],
      [44, 26],
      [28, 26],
    ]);
    ctx.fillStyle = COMIC_PALETTE.fodderSlateLight;
    ctx.fill();
    // Amber rage core
    drawPolygon(ctx, [
      [25, 22],
      [38, 26],
      [25, 30],
    ]);
    ctx.fillStyle = COMIC_PALETTE.chargerAmber;
    ctx.fill();

    drawPolygon(ctx, [
      [8, 14],
      [34, 11],
      [44, 26],
      [34, 41],
      [8, 38],
      [13, 26],
    ]);
    ctx.stroke();
  });

  bakeSprite('enemy_sniper', 44, 44, true, (ctx) => {
    // Tall floating diamond/obelisk silhouette with glowing acid-lime (#B8FF00) optic
    drawPolygon(ctx, [
      [22, 3],
      [37, 22],
      [22, 41],
      [7, 22],
    ]);
    ctx.fillStyle = COMIC_PALETTE.fodderTeal;
    ctx.fill();
    drawPolygon(ctx, [
      [22, 3],
      [37, 22],
      [22, 22],
    ]);
    ctx.fillStyle = COMIC_PALETTE.fodderTealLight;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Rotating-feel inner dark ring + acid-lime eye
    ctx.beginPath();
    ctx.arc(22, 22, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.ink;
    ctx.fill();
    drawPolygon(ctx, [
      [22, 16],
      [28, 22],
      [22, 28],
      [16, 22],
    ]);
    ctx.fillStyle = COMIC_PALETTE.sniperLime;
    ctx.fill();
  });

  bakeSprite('enemy_shielder', 48, 48, true, (ctx) => {
    // Heavy hexagonal bulwark drone with thick front shield plate + lime power node
    drawPolygon(ctx, [
      [14, 7],
      [34, 7],
      [43, 24],
      [34, 41],
      [14, 41],
      [6, 24],
    ]);
    ctx.fillStyle = COMIC_PALETTE.fodderSlate;
    ctx.fill();
    // Front reinforced bevel plate
    drawPolygon(ctx, [
      [27, 8],
      [35, 8],
      [43, 24],
      [35, 40],
      [27, 40],
      [33, 24],
    ]);
    ctx.fillStyle = '#8FA6C9';
    ctx.fill();
    // Core conduit node
    ctx.beginPath();
    ctx.arc(21, 24, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.ink;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(21, 24, 4, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.sniperLime;
    ctx.fill();

    drawPolygon(ctx, [
      [14, 7],
      [34, 7],
      [43, 24],
      [34, 41],
      [14, 41],
      [6, 24],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  });

  bakeSprite('enemy_splitter', 44, 44, true, (ctx) => {
    // Bulbous volatile core with pulsing white-magenta fault cracks
    ctx.beginPath();
    ctx.arc(22, 22, 16, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.fodderMauve;
    ctx.fill();
    // Cel crescent
    ctx.beginPath();
    ctx.arc(25, 19, 12, -Math.PI * 0.7, Math.PI * 0.35);
    ctx.fillStyle = COMIC_PALETTE.fodderMauveLight;
    ctx.fill();

    // Jagged unstable magenta/white comic fault lines
    ctx.strokeStyle = COMIC_PALETTE.danger;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(11, 16);
    ctx.lineTo(19, 21);
    ctx.lineTo(25, 14);
    ctx.moveTo(19, 21);
    ctx.lineTo(24, 29);
    ctx.lineTo(33, 27);
    ctx.stroke();
    ctx.strokeStyle = COMIC_PALETTE.dangerCore;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(22, 22, 16, 0, Math.PI * 2);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  });

  bakeSprite('boss_bailiff', 112, 112, true, (ctx) => {
    // THE BAILIFF OF CLOCKS — Towering clockwork comic axe-enforcer
    const cx = 56;
    const cy = 56;

    // Twin protruding clock-pendulum axe blades (sides)
    drawPolygon(ctx, [
      [4, 34],
      [22, 28],
      [22, 84],
      [4, 78],
      [12, 56],
    ]);
    drawPolygon(ctx, [
      [108, 34],
      [90, 28],
      [90, 84],
      [108, 78],
      [100, 56],
    ]);
    ctx.fillStyle = '#8F8AB0';
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Heavy armored clock-face chassis
    ctx.beginPath();
    ctx.arc(cx, cy, 38, 0, Math.PI * 2);
    ctx.fillStyle = '#2B2846';
    ctx.fill();

    // Clipped halftone shadow crescent on lower-left half
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 36, 0, Math.PI * 2);
    ctx.clip();
    drawBenDayMask(ctx, 16, 46, 80, 50, 6, 1.8, 'rgba(11, 10, 20, 0.5)');
    ctx.restore();

    // Bronze/Gold notched clock bezel ring
    ctx.beginPath();
    ctx.arc(cx, cy, 31, 0, Math.PI * 2);
    ctx.strokeStyle = COMIC_PALETTE.gold;
    ctx.lineWidth = 4;
    ctx.stroke();

    // 12 clock ticks
    ctx.strokeStyle = COMIC_PALETTE.paperWhite;
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 23, cy + Math.sin(a) * 23);
      ctx.lineTo(cx + Math.cos(a) * 29, cy + Math.sin(a) * 29);
      ctx.stroke();
    }

    // Clock-hand jagged crown on top
    drawPolygon(ctx, [
      [36, 22],
      [44, 6],
      [56, 18],
      [68, 6],
      [76, 22],
    ]);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Menacing Hot-Magenta visor core
    drawPolygon(ctx, [
      [35, 49],
      [77, 49],
      [71, 63],
      [41, 63],
    ]);
    ctx.fillStyle = COMIC_PALETTE.ink;
    ctx.fill();
    drawPolygon(ctx, [
      [39, 52],
      [73, 52],
      [68, 60],
      [44, 60],
    ]);
    ctx.fillStyle = COMIC_PALETTE.danger;
    ctx.fill();
    ctx.fillStyle = COMIC_PALETTE.dangerCore;
    ctx.fillRect(48, 54, 16, 3.5);

    // Master thick ink circumference
    ctx.beginPath();
    ctx.arc(cx, cy, 38, 0, Math.PI * 2);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 4;
    ctx.stroke();
  });

  // =========================================================================
  // 4. PROJECTILES (Enemy orb strictly white-core + #FF1E6E + 2px #0B0A14 ink rim)
  // =========================================================================
  bakeSprite('proj_enemy_orb', 28, 28, false, (ctx) => {
    // Reserved lethal danger bullet — unmistakable over BOTH dark floor and bright player FX
    ctx.beginPath();
    ctx.arc(14, 14, 11, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.ink;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(14, 14, 8.6, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.danger;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(14, 14, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.dangerCore;
    ctx.fill();

    // Crisp comic specular glint
    ctx.beginPath();
    ctx.arc(11.5, 11.5, 1.8, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
  });

  bakeSprite('proj_bolt', 30, 14, false, (ctx) => {
    // Neutral white/silver fill so multiplicative sprite tint yields true Cyan/Gold/Violet
    drawPolygon(ctx, [
      [2, 7],
      [18, 2],
      [28, 7],
      [18, 12],
    ]);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();
    drawPolygon(ctx, [
      [9, 7],
      [19, 4.5],
      [25, 7],
      [19, 9.5],
    ]);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    drawPolygon(ctx, [
      [2, 7],
      [18, 2],
      [28, 7],
      [18, 12],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  });

  bakeSprite('proj_orbital', 32, 32, false, (ctx) => {
    // Notched comic buzzsaw disc (neutral white so tint renders true weapon/crit color)
    drawStar(ctx, 16, 16, 8, 14, 9.5);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(16, 16, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#DDDDF0';
    ctx.fill();
    ctx.stroke();
  });

  bakeSprite('proj_boomerang', 34, 34, false, (ctx) => {
    drawPolygon(ctx, [
      [5, 8],
      [27, 6],
      [29, 28],
      [21, 27],
      [20, 14],
      [7, 15],
    ]);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  });

  bakeSprite('proj_drone', 28, 28, false, (ctx) => {
    drawPolygon(ctx, [
      [14, 3],
      [25, 14],
      [14, 25],
      [3, 14],
    ]);
    ctx.fillStyle = COMIC_PALETTE.cobalt;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(14, 14, 4, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.cyan;
    ctx.fill();
  });

  bakeSprite('proj_wave_slash', 36, 56, false, (ctx) => {
    // Crescent kinetic shock-wave slash facing +X (neutral white fill for clean multiplicative tint)
    ctx.beginPath();
    ctx.moveTo(8, 5);
    ctx.quadraticCurveTo(36, 28, 8, 51);
    ctx.quadraticCurveTo(22, 28, 8, 5);
    ctx.closePath();
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(13, 11);
    ctx.quadraticCurveTo(31, 28, 13, 45);
    ctx.quadraticCurveTo(23, 28, 13, 11);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(8, 5);
    ctx.quadraticCurveTo(36, 28, 8, 51);
    ctx.quadraticCurveTo(22, 28, 8, 5);
    ctx.closePath();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  });

  bakeSprite('proj_spark', 22, 22, false, (ctx) => {
    drawStar(ctx, 11, 11, 4, 9.5, 3.2);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  });

  // =========================================================================
  // 5. XP GEMS (Tier 1/2/3 diamonds) & EXTRACTION LOOT
  // =========================================================================
  bakeSprite('xp_tier_1', 16, 18, false, (ctx) => {
    drawPolygon(ctx, [
      [8, 2],
      [14, 9],
      [8, 16],
      [2, 9],
    ]);
    ctx.fillStyle = COMIC_PALETTE.xpMint;
    ctx.fill();
    drawPolygon(ctx, [
      [8, 2],
      [14, 9],
      [8, 9],
    ]);
    ctx.fillStyle = '#B8FFE5';
    ctx.fill();
    drawPolygon(ctx, [
      [8, 2],
      [14, 9],
      [8, 16],
      [2, 9],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  });

  bakeSprite('xp_tier_2', 20, 24, false, (ctx) => {
    drawPolygon(ctx, [
      [10, 2],
      [18, 12],
      [10, 22],
      [2, 12],
    ]);
    ctx.fillStyle = COMIC_PALETTE.xpCyan;
    ctx.fill();
    drawPolygon(ctx, [
      [10, 2],
      [18, 12],
      [10, 12],
    ]);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();
    drawPolygon(ctx, [
      [10, 2],
      [18, 12],
      [10, 22],
      [2, 12],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  });

  bakeSprite('xp_tier_3', 26, 28, false, (ctx) => {
    drawStar(ctx, 13, 14, 4, 12, 5.5, 0);
    ctx.fillStyle = COMIC_PALETTE.xpGold;
    ctx.fill();
    drawPolygon(ctx, [
      [13, 5],
      [18, 14],
      [13, 23],
      [8, 14],
    ]);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();
    drawStar(ctx, 13, 14, 4, 12, 5.5, 0);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.stroke();
  });

  bakeSprite('loot_shard', 24, 28, false, (ctx) => {
    drawPolygon(ctx, [
      [12, 2],
      [21, 9],
      [18, 24],
      [6, 24],
      [3, 9],
    ]);
    ctx.fillStyle = COMIC_PALETTE.lootAmber;
    ctx.fill();
    drawPolygon(ctx, [
      [12, 2],
      [21, 9],
      [12, 14],
    ]);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fill();
    drawPolygon(ctx, [
      [12, 2],
      [21, 9],
      [18, 24],
      [6, 24],
      [3, 9],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
  });

  bakeSprite('loot_blueprint', 32, 32, false, (ctx) => {
    ctx.save();
    ctx.translate(16, 16);
    ctx.rotate(-0.35);
    ctx.fillStyle = COMIC_PALETTE.cobalt;
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.4;
    ctx.fillRect(-11, -7, 22, 14);
    ctx.strokeRect(-11, -7, 22, 14);
    // Blueprint grid lines + gold ribbon
    ctx.strokeStyle = COMIC_PALETTE.cyan;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-7, -3);
    ctx.lineTo(7, -3);
    ctx.moveTo(-7, 2);
    ctx.lineTo(4, 2);
    ctx.stroke();
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fillRect(-2, -8, 4, 16);
    ctx.restore();
  });

  bakeSprite('loot_boss_core', 36, 36, false, (ctx) => {
    drawStar(ctx, 18, 18, 6, 16, 10);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(18, 18, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.violet;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(18, 18, 3, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();
  });

  bakeSprite('loot_health', 26, 26, false, (ctx) => {
    ctx.beginPath();
    ctx.arc(13, 13, 10.5, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.emerald;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fillRect(10.5, 6.5, 5, 13);
    ctx.fillRect(6.5, 10.5, 13, 5);
  });

  bakeSprite('loot_chest', 34, 30, false, (ctx) => {
    ctx.fillStyle = COMIC_PALETTE.lootAmber;
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.5;
    ctx.fillRect(4, 6, 26, 19);
    ctx.strokeRect(4, 6, 26, 19);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fillRect(4, 6, 26, 7);
    ctx.strokeRect(4, 6, 26, 7);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fillRect(14, 11, 6, 7);
    ctx.strokeRect(14, 11, 6, 7);
  });

  // =========================================================================
  // 6. EXPLOSIVE PYLONS & DECOY
  // =========================================================================
  bakeSprite('pylon_idle', 42, 46, true, (ctx) => {
    drawPolygon(ctx, [
      [11, 6],
      [31, 6],
      [37, 22],
      [31, 40],
      [11, 40],
      [5, 22],
    ]);
    ctx.fillStyle = '#332C4D';
    ctx.fill();
    // Diagonal hazard stripe
    drawPolygon(ctx, [
      [9, 17],
      [33, 13],
      [33, 25],
      [9, 29],
    ]);
    ctx.fillStyle = COMIC_PALETTE.chargerAmber;
    ctx.fill();
    // Glowing detonator cap
    ctx.beginPath();
    ctx.arc(21, 21, 5, 0, Math.PI * 2);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fill();
    drawPolygon(ctx, [
      [11, 6],
      [31, 6],
      [37, 22],
      [31, 40],
      [11, 40],
      [5, 22],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.6;
    ctx.stroke();
  });

  bakeSprite('pylon_armed', 44, 48, false, (ctx) => {
    drawPolygon(ctx, [
      [11, 6],
      [33, 6],
      [39, 24],
      [33, 42],
      [11, 42],
      [5, 24],
    ]);
    ctx.fillStyle = COMIC_PALETTE.danger;
    ctx.fill();
    drawStar(ctx, 22, 24, 6, 12, 6);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fill();
    drawPolygon(ctx, [
      [11, 6],
      [33, 6],
      [39, 24],
      [33, 42],
      [11, 42],
      [5, 24],
    ]);
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.stroke();
  });

  bakeSprite('fx_decoy', 46, 46, false, (ctx) => {
    // Holographic comic afterimage decoy with scan stripes
    drawPolygon(ctx, [
      [13, 31],
      [18, 12],
      [29, 12],
      [34, 31],
      [29, 41],
      [18, 41],
    ]);
    ctx.fillStyle = 'rgba(0, 240, 255, 0.35)';
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.cyan;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fillRect(16, 19, 14, 2.5);
    ctx.fillRect(15, 26, 16, 2);
    ctx.fillRect(17, 33, 12, 2);
  });

  // =========================================================================
  // 7. SHARED ATLAS FX & PARTICLE SPRITES (Single ParticleContainer batch!)
  // =========================================================================
  bakeSprite('fx_starburst', 44, 44, false, (ctx) => {
    drawStar(ctx, 22, 22, 7, 20, 8);
    ctx.fillStyle = COMIC_PALETTE.gold;
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    drawStar(ctx, 22, 22, 7, 11, 4.5);
    ctx.fillStyle = COMIC_PALETTE.paperWhite;
    ctx.fill();
  });

  bakeSprite('fx_spark', 22, 8, false, (ctx) => {
    drawPolygon(ctx, [
      [1, 4],
      [14, 1],
      [21, 4],
      [14, 7],
    ]);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
  });

  bakeSprite('fx_debris', 14, 14, false, (ctx) => {
    drawPolygon(ctx, [
      [2, 5],
      [10, 1],
      [13, 9],
      [5, 13],
    ]);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  });

  bakeSprite('fx_scorch', 48, 48, false, (ctx) => {
    // Comic crater scorch + Ben-Day rim for fading battle decals
    ctx.beginPath();
    ctx.arc(24, 24, 17, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(11, 10, 20, 0.72)';
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(24, 24, 22, 0, Math.PI * 2);
    ctx.clip();
    drawBenDayMask(ctx, 2, 2, 44, 44, 5.5, 1.5, 'rgba(11, 10, 20, 0.45)');
    ctx.restore();
  });

  bakeSprite('fx_skid', 28, 12, false, (ctx) => {
    ctx.fillStyle = 'rgba(11, 10, 20, 0.75)';
    ctx.fillRect(2, 1.5, 24, 3);
    ctx.fillRect(2, 7.5, 24, 3);
  });

  bakeSprite('fx_ring', 64, 64, false, (ctx) => {
    ctx.beginPath();
    ctx.arc(32, 32, 27, 0, Math.PI * 2);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.stroke();
  });

  bakeSprite('fx_smear_slash', 96, 96, false, (ctx) => {
    // Tapered Spider-Verse smear crescent with crisp razor leading edge & Ben-Day tail
    ctx.save();
    ctx.beginPath();
    ctx.arc(48, 48, 42, -1.05, 1.05, false);
    ctx.arc(42, 48, 28, 0.95, -0.95, true);
    ctx.closePath();
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();

    // Halftone dots along inner trailing lip
    ctx.save();
    ctx.clip();
    drawBenDayMask(ctx, 44, 8, 28, 80, 6, 2.0, 'rgba(11, 10, 20, 0.32)');
    ctx.restore();

    ctx.strokeStyle = COMIC_PALETTE.ink;
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.restore();
  });

  bakeSprite('fx_halftone_dot', 12, 12, false, (ctx) => {
    ctx.beginPath();
    ctx.arc(6, 6, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
  });

  bakeSprite('fx_shadow', 44, 24, false, (ctx) => {
    ctx.beginPath();
    ctx.ellipse(22, 12, 19, 9.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(7, 6, 15, 0.52)';
    ctx.fill();
  });

  const source = new CanvasSource({
    resource: atlasCanvas,
    resolution: SUPERSAMPLE,
    scaleMode: 'linear',
    label: 'hexvault_procedural_comic_atlas',
  });

  registry.registerAtlas(source, entries);
  return source;
}
