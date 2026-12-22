import type { SimEvent } from '@engine/EventBus';
import { screenDirToWorldDir } from '@engine/IsoProjection';
import type { TouchAimPreview } from '@input/types';
import { createDefaultSettings, type VisualSettings } from '@sim/meta/SaveSchema';
import type { EnemyState, ISimWorld, ProjectileState } from '@sim/types';
import * as THREE from 'three';
import {
  type ColoredPart,
  createToonMaterial,
  getOutlineMaterial,
  mergeColoredParts,
} from './ToonMaterials';

const INK_HEX = 0x0b0a14;
const PAPER_WHITE_HEX = 0xf8f7ff;
const GOLD_HEX = 0xffe600;
const CYAN_HEX = 0x00f0ff;
const EMERALD_HEX = 0x00f5a0;
const VIOLET_HEX = 0xa855f7;
const DANGER_HEX = 0xff1e6e;
const DANGER_CORE_HEX = 0xfff0f6;
const AMBER_HEX = 0xff7a00;
const LIME_HEX = 0xb8ff00;

function hexToNumber(hex: string | undefined, fallback: number): number {
  if (!hex) return fallback;
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const n = Number.parseInt(clean, 16);
  return Number.isFinite(n) ? n : fallback;
}

function makePart(
  geometry: THREE.BufferGeometry,
  color: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): ColoredPart {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  return { geometry, color, matrix: m };
}

/**
 * Zero-GC dynamic triangle mesh batch for 3D ground telegraphs, aim cones, touch previews,
 * hazards, lightning ribbons, shielder tethers, shockwaves, and Warhorse ram cones.
 * Writes directly into pre-allocated Float32Arrays for 1 draw call and 0 bytes GC per frame.
 */
class DynamicTriangleBatch {
  public readonly mesh: THREE.Mesh;
  private readonly geom: THREE.BufferGeometry;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly maxVerts: number;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly colorScratch = new THREE.Color();
  private vertCount = 0;

  constructor(maxTriangles: number, baseOpacity: number, renderOrder: number, additive = false) {
    this.maxVerts = maxTriangles * 3;
    this.positions = new Float32Array(this.maxVerts * 3);
    this.colors = new Float32Array(this.maxVerts * 4);

    this.geom = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.colors, 4);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.geom.setAttribute('position', this.posAttr);
    this.geom.setAttribute('color', this.colAttr);
    this.geom.setDrawRange(0, 0);

    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });

    this.mesh = new THREE.Mesh(this.geom, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
  }

  begin(): void {
    this.vertCount = 0;
  }

  setOpacity(opacity: number): void {
    this.mat.opacity = opacity;
  }

  end(): void {
    this.geom.setDrawRange(0, this.vertCount);
    this.mesh.visible = this.vertCount > 0;
    if (this.vertCount > 0) {
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
    }
  }

  pushTri(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    hex: number,
    alpha = 1,
  ): void {
    if (this.vertCount + 3 > this.maxVerts) return;
    this.colorScratch.setHex(hex);
    const r = this.colorScratch.r;
    const g = this.colorScratch.g;
    const b = this.colorScratch.b;
    const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;

    let po = this.vertCount * 3;
    let co = this.vertCount * 4;
    this.positions[po] = x0;
    this.positions[po + 1] = y0;
    this.positions[po + 2] = z0;
    this.colors[co] = r;
    this.colors[co + 1] = g;
    this.colors[co + 2] = b;
    this.colors[co + 3] = a;

    po += 3;
    co += 4;
    this.positions[po] = x1;
    this.positions[po + 1] = y1;
    this.positions[po + 2] = z1;
    this.colors[co] = r;
    this.colors[co + 1] = g;
    this.colors[co + 2] = b;
    this.colors[co + 3] = a;

    po += 3;
    co += 4;
    this.positions[po] = x2;
    this.positions[po + 1] = y2;
    this.positions[po + 2] = z2;
    this.colors[co] = r;
    this.colors[co + 1] = g;
    this.colors[co + 2] = b;
    this.colors[co + 3] = a;

    this.vertCount += 3;
  }

  pushQuad(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    x3: number,
    y3: number,
    z3: number,
    hex: number,
    bright = 1,
  ): void {
    this.pushTri(x0, y0, z0, x1, y1, z1, x2, y2, z2, hex, bright);
    this.pushTri(x0, y0, z0, x2, y2, z2, x3, y3, z3, hex, bright);
  }

  /** Draws a horizontal flat ribbon segment from (ax, ay, az) to (bx, by, bz) with given width. */
  pushFlatSegment(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    width: number,
    hex: number,
    bright = 1,
  ): void {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return;
    const nx = (-dz / len) * (width * 0.5);
    const nz = (dx / len) * (width * 0.5);
    this.pushQuad(
      ax + nx,
      ay,
      az + nz,
      bx + nx,
      by,
      bz + nz,
      bx - nx,
      by,
      bz - nz,
      ax - nx,
      ay,
      az - nz,
      hex,
      bright,
    );
  }

  pushDisc(cx: number, y: number, cz: number, radius: number, segs: number, hex: number, bright = 1): void {
    if (radius <= 0.1) return;
    const step = (Math.PI * 2) / segs;
    let px = cx + radius;
    let pz = cz;
    for (let i = 1; i <= segs; i++) {
      const a = i * step;
      const nx = cx + Math.cos(a) * radius;
      const nz = cz + Math.sin(a) * radius;
      this.pushTri(cx, y, cz, px, y, pz, nx, y, nz, hex, bright);
      px = nx;
      pz = nz;
    }
  }

  pushRing(
    cx: number,
    y: number,
    cz: number,
    innerR: number,
    outerR: number,
    segs: number,
    hex: number,
    bright = 1,
  ): void {
    if (outerR <= 0.1 || outerR <= innerR) return;
    const ir = Math.max(0, innerR);
    const step = (Math.PI * 2) / segs;
    let c0 = 1;
    let s0 = 0;
    for (let i = 1; i <= segs; i++) {
      const a = i * step;
      const c1 = Math.cos(a);
      const s1 = Math.sin(a);
      this.pushQuad(
        cx + c0 * ir,
        y,
        cz + s0 * ir,
        cx + c0 * outerR,
        y,
        cz + s0 * outerR,
        cx + c1 * outerR,
        y,
        cz + s1 * outerR,
        cx + c1 * ir,
        y,
        cz + s1 * ir,
        hex,
        bright,
      );
      c0 = c1;
      s0 = s1;
    }
  }

  /** Pushes a flat XZ pie wedge centered at (cx, y, cz) spanning sim angles a0..a1. */
  pushWedge(
    cx: number,
    y: number,
    cz: number,
    radius: number,
    a0: number,
    a1: number,
    segs: number,
    hex: number,
    bright = 1,
  ): void {
    if (radius <= 0.1) return;
    const n = Math.max(2, segs);
    let px = cx + Math.cos(a0) * radius;
    let pz = cz + Math.sin(a0) * radius;
    for (let i = 1; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const nx = cx + Math.cos(a) * radius;
      const nz = cz + Math.sin(a) * radius;
      this.pushTri(cx, y, cz, px, y, pz, nx, y, nz, hex, bright);
      px = nx;
      pz = nz;
    }
  }

  /** Pushes a flat XZ annular arc band spanning sim angles a0..a1. */
  pushArcBand(
    cx: number,
    y: number,
    cz: number,
    innerR: number,
    outerR: number,
    a0: number,
    a1: number,
    segs: number,
    hex: number,
    bright = 1,
  ): void {
    const n = Math.max(2, segs);
    const ir = Math.max(0, innerR);
    let c0 = Math.cos(a0);
    let s0 = Math.sin(a0);
    for (let i = 1; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const c1 = Math.cos(a);
      const s1 = Math.sin(a);
      this.pushQuad(
        cx + c0 * ir,
        y,
        cz + s0 * ir,
        cx + c0 * outerR,
        y,
        cz + s0 * outerR,
        cx + c1 * outerR,
        y,
        cz + s1 * outerR,
        cx + c1 * ir,
        y,
        cz + s1 * ir,
        hex,
        bright,
      );
      c0 = c1;
      s0 = s1;
    }
  }

  dispose(): void {
    this.geom.dispose();
    this.mat.dispose();
  }
}

// ---------------------------------------------------------------------------
// 3D Projectile & Pickup Geometry Builders (all built facing +Z!)
// ---------------------------------------------------------------------------

function mergeAndDispose(parts: readonly ColoredPart[]): THREE.BufferGeometry {
  const merged = mergeColoredParts(parts);
  for (let i = 0; i < parts.length; i++) {
    parts[i]!.geometry.dispose();
  }
  return merged;
}

function buildSilverArrowGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  // Glowing emerald-silver arrow shaft along Z (-15..+12)
  parts.push(makePart(new THREE.CylinderGeometry(1.15, 1.0, 28, 6), EMERALD_HEX, 0, 0, -1, Math.PI * 0.5));
  // Gleaming golden broadhead spearpoint (+Z tip at +18)
  parts.push(makePart(new THREE.ConeGeometry(3.4, 11, 4), GOLD_HEX, 0, 0, 14.5, Math.PI * 0.5, Math.PI * 0.25));
  // Crisp white-emerald horizontal & vertical fletching fins at rear (-Z)
  parts.push(makePart(new THREE.BoxGeometry(8.5, 0.9, 6.8), PAPER_WHITE_HEX, 0, 0, -12.5, 0, 0, 0));
  parts.push(makePart(new THREE.BoxGeometry(0.9, 6.2, 6.8), EMERALD_HEX, 0, 0, -12.5, 0, 0, 0));
  return mergeAndDispose(parts);
}

function buildPhantomNeedleGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  parts.push(makePart(new THREE.CylinderGeometry(0.65, 1.35, 22, 5), CYAN_HEX, 0, 0, -2, Math.PI * 0.5));
  parts.push(makePart(new THREE.ConeGeometry(1.85, 11, 4), PAPER_WHITE_HEX, 0, 0, 12, Math.PI * 0.5));
  return mergeAndDispose(parts);
}

function buildTransfixSpearGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  parts.push(makePart(new THREE.CylinderGeometry(1.6, 1.3, 34, 6), VIOLET_HEX, 0, 0, -3, Math.PI * 0.5));
  parts.push(makePart(new THREE.BoxGeometry(9.6, 1.6, 3.0), GOLD_HEX, 0, 0, 10));
  parts.push(makePart(new THREE.ConeGeometry(4.2, 13.5, 4), GOLD_HEX, 0, 0, 18.5, Math.PI * 0.5, Math.PI * 0.25));
  parts.push(makePart(new THREE.BoxGeometry(5.2, 1.4, 6.0), PAPER_WHITE_HEX, 0, 0, -17));
  return mergeAndDispose(parts);
}

function buildOrbitalBladeGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  // Fluted steel-gold double crescent glaive spinning in XZ
  parts.push(makePart(new THREE.CylinderGeometry(4.5, 4.5, 2.2, 8), GOLD_HEX, 0, 0, 0));
  parts.push(makePart(new THREE.BoxGeometry(24, 1.4, 4.8), PAPER_WHITE_HEX, 0, 0, 0));
  parts.push(makePart(new THREE.BoxGeometry(4.8, 1.4, 24), CYAN_HEX, 0, 0, 0));
  parts.push(makePart(new THREE.ConeGeometry(3.0, 8, 4), GOLD_HEX, 15, 0, 0, 0, 0, -Math.PI * 0.5));
  parts.push(makePart(new THREE.ConeGeometry(3.0, 8, 4), GOLD_HEX, -15, 0, 0, 0, 0, Math.PI * 0.5));
  return mergeAndDispose(parts);
}

function buildRicochetBoltGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  parts.push(makePart(new THREE.BoxGeometry(3.6, 3.0, 16), CYAN_HEX, 0, 0, 0));
  parts.push(makePart(new THREE.ConeGeometry(3.2, 8.5, 4), GOLD_HEX, 0, 0, 10.5, Math.PI * 0.5));
  return mergeAndDispose(parts);
}

function buildBoomerangGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  parts.push(makePart(new THREE.BoxGeometry(16, 1.8, 4.4), GOLD_HEX, -5.5, 0, 3.2, 0, 0.52, 0));
  parts.push(makePart(new THREE.BoxGeometry(16, 1.8, 4.4), CYAN_HEX, 5.5, 0, 3.2, 0, -0.52, 0));
  parts.push(makePart(new THREE.BoxGeometry(5.5, 2.2, 5.5), PAPER_WHITE_HEX, 0, 0, 7.2));
  return mergeAndDispose(parts);
}

function buildDroneGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  parts.push(makePart(new THREE.OctahedronGeometry(7.2, 0), VIOLET_HEX, 0, 0, 0));
  parts.push(makePart(new THREE.TorusGeometry(9.5, 1.35, 5, 12), CYAN_HEX, 0, 0, 0, Math.PI * 0.5, 0, 0));
  parts.push(makePart(new THREE.OctahedronGeometry(3.4, 0), PAPER_WHITE_HEX, 0, 0, 0));
  return mergeAndDispose(parts);
}

function buildDashGhostGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  // Stylized heroic armored silhouette wedge for dash afterimages (facing +Z, y = 0..42)
  parts.push(makePart(new THREE.BoxGeometry(15, 19, 10), CYAN_HEX, 0, 22, 0));
  parts.push(makePart(new THREE.BoxGeometry(10, 10, 10), PAPER_WHITE_HEX, 0, 36.5, 0.5));
  parts.push(makePart(new THREE.BoxGeometry(20, 6, 8), CYAN_HEX, 0, 31, -0.5));
  parts.push(makePart(new THREE.BoxGeometry(17, 24, 3), 0x38bdf8, 0, 17, -6.2, 0.24));
  parts.push(makePart(new THREE.BoxGeometry(5.5, 13, 6), 0x0ea5e9, -4.5, 6.5, 0));
  parts.push(makePart(new THREE.BoxGeometry(5.5, 13, 6), 0x0ea5e9, 4.5, 6.5, 0));
  return mergeAndDispose(parts);
}

// ---------------------------------------------------------------------------
// Transient Pooled VFX Slots (Zero Runtime Allocations)
// ---------------------------------------------------------------------------

interface SparkParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  color: number;
  life: number;
  maxLife: number;
}

interface ShockwaveBurst {
  active: boolean;
  x: number;
  z: number;
  startR: number;
  endR: number;
  thickness: number;
  color: number;
  life: number;
  maxLife: number;
}

interface SlashBurst {
  active: boolean;
  x: number;
  z: number;
  angle: number;
  radius: number;
  arcRadians: number;
  color: number;
  flip: boolean;
  life: number;
  maxLife: number;
}

interface DashGhostSlot {
  active: boolean;
  x: number;
  z: number;
  yaw: number;
  life: number;
  maxLife: number;
  color: number;
}

interface FloatingTextSlot {
  active: boolean;
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  tex: THREE.CanvasTexture;
  x: number;
  y: number;
  z: number;
  vy: number;
  baseScaleW: number;
  baseScaleH: number;
  life: number;
  maxLife: number;
  enemyId: number;
  accumDamage: number;
  isCrit: boolean;
  isCallout: boolean;
}

const MAX_SILVER_ARROWS = 260;
const MAX_PHANTOM_NEEDLES = 220;
const MAX_TRANSFIX_BOLTS = 120;
const MAX_ORBITALS = 48;
const MAX_BOLTS = 220;
const MAX_BOOMERANGS = 48;
const MAX_DRONES = 32;
const MAX_ENEMY_ORBS = 220;
const MAX_XP_GEMS = 400;
const MAX_LOOT_DROPS = 96;
const MAX_SPARKS = 420;
const MAX_SHOCKWAVES = 28;
const MAX_SLASH_BURSTS = 24;
const MAX_DASH_GHOSTS = 18;
const MAX_FLOATING_TEXTS = 48;

/**
 * Full 3D Combat VFX, Projectiles, Pickups, Telegraphs, Aim Cone & Comic Callouts Engine (`v0.7.0-3d`).
 *
 * Strictly zero per-frame object allocations:
 * - InstancedMesh pools for all 3D projectile archetypes, 3D spinning XP gems & loot crystals,
 *   3D impact hit-sparks, and 3D dash ghost afterimages
 * - 2-draw-call DynamicTriangleBatch pools for all ground telegraphs, HoT aim cone, touch drag-aim
 *   previews, chain lightning 3D ribbons, Boss containment ring, Shielder arcs/tethers, hazards,
 *   expanding shockwaves, cleave arcs, and Warhorse Charge golden ram cone
 * - Pre-allocated 48-slot comic floating damage & callout Sprite pool with 0.12s per-enemy aggregation.
 */
export class Vfx3D {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();

  // Dynamic zero-GC flat/3D ribbon batches
  private readonly groundFillBatch: DynamicTriangleBatch;
  private readonly groundSolidBatch: DynamicTriangleBatch;
  private readonly airVfxBatch: DynamicTriangleBatch;

  // InstancedMesh pools for 3D projectiles
  private readonly arrowMesh: THREE.InstancedMesh;
  private readonly arrowOutlineMesh: THREE.InstancedMesh;
  private readonly needleMesh: THREE.InstancedMesh;
  private readonly transfixMesh: THREE.InstancedMesh;
  private readonly orbitalMesh: THREE.InstancedMesh;
  private readonly boltMesh: THREE.InstancedMesh;
  private readonly boomerangMesh: THREE.InstancedMesh;
  private readonly droneMesh: THREE.InstancedMesh;
  private readonly enemyOrbMesh: THREE.InstancedMesh;
  private readonly enemyOrbCoreMesh: THREE.InstancedMesh;
  private readonly enemyOrbOutlineMesh: THREE.InstancedMesh;

  // InstancedMesh pools for 3D pickups
  private readonly xpGemMesh: THREE.InstancedMesh;
  private readonly xpGemOutlineMesh: THREE.InstancedMesh;
  private readonly lootShardMesh: THREE.InstancedMesh;
  private readonly lootOrbMesh: THREE.InstancedMesh;
  private readonly lootRelicMesh: THREE.InstancedMesh;

  // InstancedMesh pools for 3D sparks & dash ghosts
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly dashGhostMesh: THREE.InstancedMesh;

  // Transient fixed-size state pools
  private readonly sparks: SparkParticle[] = [];
  private readonly shockwaves: ShockwaveBurst[] = [];
  private readonly slashBursts: SlashBurst[] = [];
  private readonly dashGhosts: DashGhostSlot[] = [];
  private readonly floatingTexts: FloatingTextSlot[] = [];

  private sparkCursor = 0;
  private shockCursor = 0;
  private slashCursor = 0;
  private ghostCursor = 0;
  private textCursor = 0;
  private cleaveFlip = false;
  private dashGhostAccum = 0;

  // Owned geometries & materials for clean disposal
  private readonly ownedGeoms: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];

  // Cached visual settings & zero-GC scratchpads
  private settings: VisualSettings = createDefaultSettings();
  private readonly enemyLookup = new Map<number, EnemyState>();
  private readonly dirScratch = { x: 1, y: 0 };
  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyScale = new THREE.Vector3();
  private readonly dummyEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyMat = new THREE.Matrix4();
  private readonly dummyColor = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root.name = 'Vfx3D';
    this.scene.add(this.root);

    // 1. Dynamic triangle batches (Ground translucent fill, Ground crisp ink/rim, Air 3D ribbons/lightning/slashes)
    this.groundFillBatch = new DynamicTriangleBatch(6000, 0.34, 4, false);
    this.groundSolidBatch = new DynamicTriangleBatch(10000, 0.94, 5, false);
    this.airVfxBatch = new DynamicTriangleBatch(8000, 0.92, 12, false);
    this.root.add(this.groundFillBatch.mesh);
    this.root.add(this.groundSolidBatch.mesh);
    this.root.add(this.airVfxBatch.mesh);

    const outlineMat = getOutlineMaterial();
    const white = new THREE.Color(0xffffff);

    const makeInstanced = (
      geom: THREE.BufferGeometry,
      mat: THREE.Material,
      count: number,
      withColor = true,
      renderOrder = 8,
    ): THREE.InstancedMesh => {
      const m = new THREE.InstancedMesh(geom, mat, count);
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      m.renderOrder = renderOrder;
      if (withColor) {
        for (let i = 0; i < count; i++) m.setColorAt(i, white);
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
      this.root.add(m);
      return m;
    };

    const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
      this.ownedGeoms.push(g);
      return g;
    };
    const trackM = <T extends THREE.Material>(m: T): T => {
      this.ownedMats.push(m);
      return m;
    };

    // 2. 3D Projectile InstancedMeshes
    const arrowGeom = trackG(buildSilverArrowGeometry());
    const arrowMat = trackM(
      new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    );
    this.arrowMesh = makeInstanced(arrowGeom, arrowMat, MAX_SILVER_ARROWS, true, 10);
    this.arrowOutlineMesh = makeInstanced(arrowGeom, outlineMat, MAX_SILVER_ARROWS, false, 9);

    const needleGeom = trackG(buildPhantomNeedleGeometry());
    const needleMat = trackM(new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.needleMesh = makeInstanced(needleGeom, needleMat, MAX_PHANTOM_NEEDLES, true, 10);

    const transfixGeom = trackG(buildTransfixSpearGeometry());
    const transfixMat = trackM(new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.transfixMesh = makeInstanced(transfixGeom, transfixMat, MAX_TRANSFIX_BOLTS, true, 10);

    const orbitalGeom = trackG(buildOrbitalBladeGeometry());
    const orbitalMat = trackM(
      createToonMaterial(0xffffff, {
        vertexColors: true,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.25,
      }),
    );
    this.orbitalMesh = makeInstanced(orbitalGeom, orbitalMat, MAX_ORBITALS, true, 10);

    const boltGeom = trackG(buildRicochetBoltGeometry());
    const boltMat = trackM(new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.boltMesh = makeInstanced(boltGeom, boltMat, MAX_BOLTS, true, 10);

    const boomGeom = trackG(buildBoomerangGeometry());
    const boomMat = trackM(createToonMaterial(0xffffff, { vertexColors: true }));
    this.boomerangMesh = makeInstanced(boomGeom, boomMat, MAX_BOOMERANGS, true, 10);

    const droneGeom = trackG(buildDroneGeometry());
    const droneMat = trackM(createToonMaterial(0xffffff, { vertexColors: true }));
    this.droneMesh = makeInstanced(droneGeom, droneMat, MAX_DRONES, true, 10);

    // Enemy Danger Orbs — blazing magenta sphere + white-hot core + dark ink halo at y = 18!
    const orbGeom = trackG(new THREE.IcosahedronGeometry(1, 1));
    const orbMat = trackM(
      new THREE.MeshBasicMaterial({
        color: DANGER_HEX,
      }),
    );
    const orbCoreMat = trackM(
      new THREE.MeshBasicMaterial({
        color: DANGER_CORE_HEX,
      }),
    );
    this.enemyOrbMesh = makeInstanced(orbGeom, orbMat, MAX_ENEMY_ORBS, false, 14);
    this.enemyOrbCoreMesh = makeInstanced(orbGeom, orbCoreMat, MAX_ENEMY_ORBS, false, 15);
    this.enemyOrbOutlineMesh = makeInstanced(orbGeom, outlineMat, MAX_ENEMY_ORBS, false, 13);

    // 3. 3D Spinning XP Gems & Loot Drops
    const gemGeom = trackG(new THREE.OctahedronGeometry(1, 0));
    const gemMat = trackM(
      createToonMaterial(0xffffff, {
        emissive: 0x224444,
        emissiveIntensity: 0.35,
      }),
    );
    this.xpGemMesh = makeInstanced(gemGeom, gemMat, MAX_XP_GEMS, true, 7);
    this.xpGemOutlineMesh = makeInstanced(gemGeom, outlineMat, MAX_XP_GEMS, false, 6);

    const shardGeom = trackG(new THREE.OctahedronGeometry(1, 0));
    const shardMat = trackM(
      createToonMaterial(0xffffff, {
        emissive: 0xffe600,
        emissiveIntensity: 0.32,
      }),
    );
    this.lootShardMesh = makeInstanced(shardGeom, shardMat, MAX_LOOT_DROPS, true, 8);

    const healGeom = trackG(new THREE.IcosahedronGeometry(1, 1));
    const healMat = trackM(
      createToonMaterial(0xffffff, {
        emissive: 0x00f5a0,
        emissiveIntensity: 0.45,
      }),
    );
    this.lootOrbMesh = makeInstanced(healGeom, healMat, 48, true, 8);

    const relicGeom = trackG(new THREE.BoxGeometry(1.4, 1.4, 1.4));
    const relicMat = trackM(
      createToonMaterial(0xffffff, {
        emissive: 0x00f0ff,
        emissiveIntensity: 0.4,
      }),
    );
    this.lootRelicMesh = makeInstanced(relicGeom, relicMat, 32, true, 9);

    // 4. 3D Impact Hit-Sparks & Dash Ghost Afterimages
    const sparkGeom = trackG(new THREE.OctahedronGeometry(1, 0));
    const sparkMat = trackM(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    this.sparkMesh = makeInstanced(sparkGeom, sparkMat, MAX_SPARKS, true, 14);

    const ghostGeom = trackG(buildDashGhostGeometry());
    const ghostMat = trackM(
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    this.dashGhostMesh = makeInstanced(ghostGeom, ghostMat, MAX_DASH_GHOSTS, true, 9);

    // Pre-allocate transient arrays
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 1,
        color: GOLD_HEX,
        life: 0,
        maxLife: 0.2,
      });
    }
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      this.shockwaves.push({
        active: false,
        x: 0,
        z: 0,
        startR: 12,
        endR: 120,
        thickness: 10,
        color: CYAN_HEX,
        life: 0,
        maxLife: 0.25,
      });
    }
    for (let i = 0; i < MAX_SLASH_BURSTS; i++) {
      this.slashBursts.push({
        active: false,
        x: 0,
        z: 0,
        angle: 0,
        radius: 120,
        arcRadians: 1.9,
        color: CYAN_HEX,
        flip: false,
        life: 0,
        maxLife: 0.16,
      });
    }
    for (let i = 0; i < MAX_DASH_GHOSTS; i++) {
      this.dashGhosts.push({
        active: false,
        x: 0,
        z: 0,
        yaw: 0,
        life: 0,
        maxLife: 0.26,
        color: CYAN_HEX,
      });
    }

    // 5. Pre-allocate 48 Comic Damage Number & Callout CanvasTexture Sprites (Zero runtime DOM allocs!)
    for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 80;
      const ctx = canvas.getContext('2d');
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;

      const mat = trackM(
        new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 30;
      this.root.add(sprite);

      this.floatingTexts.push({
        active: false,
        sprite,
        canvas,
        ctx,
        tex,
        x: 0,
        y: 0,
        z: 0,
        vy: 60,
        baseScaleW: 82,
        baseScaleH: 26,
        life: 0,
        maxLife: 0.65,
        enemyId: -1,
        accumDamage: 0,
        isCrit: false,
        isCallout: false,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Event Spawners
  // ---------------------------------------------------------------------------

  private spawnSparks(
    x: number,
    y: number,
    z: number,
    count: number,
    color: number,
    speedMin: number,
    speedMax: number,
    scale: number,
    dirAngle?: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const s = this.sparks[this.sparkCursor]!;
      this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
      const a =
        dirAngle !== undefined
          ? dirAngle + (Math.random() - 0.5) * 1.4
          : Math.random() * Math.PI * 2;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      s.active = true;
      s.x = x;
      s.y = y;
      s.z = z;
      s.vx = Math.cos(a) * spd;
      s.vy = 55 + Math.random() * 115;
      s.vz = Math.sin(a) * spd;
      s.scale = scale * (0.7 + Math.random() * 0.65);
      s.color = i === 0 && Math.random() > 0.45 ? PAPER_WHITE_HEX : color;
      s.maxLife = 0.18 + Math.random() * 0.18;
      s.life = s.maxLife;
    }
  }

  private spawnShockwave(
    x: number,
    z: number,
    endR: number,
    color: number,
    maxLife = 0.24,
    thickness = 12,
  ): void {
    const sw = this.shockwaves[this.shockCursor]!;
    this.shockCursor = (this.shockCursor + 1) % MAX_SHOCKWAVES;
    sw.active = true;
    sw.x = x;
    sw.z = z;
    sw.startR = Math.max(10, endR * 0.16);
    sw.endR = endR;
    sw.thickness = thickness;
    sw.color = color;
    sw.maxLife = maxLife;
    sw.life = maxLife;
  }

  private spawnSlash(
    x: number,
    z: number,
    angle: number,
    radius: number,
    color: number,
    arcRadians = 1.9,
    maxLife = 0.16,
  ): void {
    const sl = this.slashBursts[this.slashCursor]!;
    this.slashCursor = (this.slashCursor + 1) % MAX_SLASH_BURSTS;
    this.cleaveFlip = !this.cleaveFlip;
    sl.active = true;
    sl.x = x;
    sl.z = z;
    sl.angle = angle;
    sl.radius = radius;
    sl.arcRadians = arcRadians;
    sl.color = color;
    sl.flip = this.cleaveFlip;
    sl.maxLife = maxLife;
    sl.life = maxLife;
  }

  private spawnDashGhost(x: number, z: number, yaw: number, color = CYAN_HEX): void {
    const g = this.dashGhosts[this.ghostCursor]!;
    this.ghostCursor = (this.ghostCursor + 1) % MAX_DASH_GHOSTS;
    g.active = true;
    g.x = x;
    g.z = z;
    g.yaw = yaw;
    g.maxLife = 0.24;
    g.life = g.maxLife;
    g.color = color;
  }

  private paintFloatingText(slot: FloatingTextSlot, text: string, fillColor: string, big: boolean): void {
    const ctx = slot.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, slot.canvas.width, slot.canvas.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = big
      ? '900 44px "Impact", "Arial Black", system-ui, sans-serif'
      : '900 34px "Impact", "Arial Black", system-ui, sans-serif';
    ctx.lineWidth = big ? 9 : 7;
    ctx.strokeStyle = '#0B0A14';
    ctx.strokeText(text, 128, 42);
    ctx.fillStyle = fillColor;
    ctx.fillText(text, 128, 42);
    slot.tex.needsUpdate = true;
  }

  private spawnDamageNumber(
    enemyId: number,
    x: number,
    z: number,
    damage: number,
    isCrit: boolean,
    isArmorReduced: boolean,
  ): void {
    if (this.settings.damageNumbers === 'off') return;
    if (this.settings.damageNumbers === 'crits' && !isCrit) return;

    const dmgInt = Math.max(1, Math.round(damage));

    // Aggregate rapid hits on the same enemy within the first 0.14s of a floating number
    for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
      const slot = this.floatingTexts[i]!;
      if (
        slot.active &&
        !slot.isCallout &&
        slot.enemyId === enemyId &&
        slot.maxLife - slot.life < 0.14
      ) {
        slot.accumDamage += dmgInt;
        slot.isCrit = slot.isCrit || isCrit;
        slot.x = x;
        slot.z = z;
        slot.life = slot.maxLife;
        const fill = slot.isCrit ? '#FFE600' : isArmorReduced ? '#94A3B8' : '#F8F7FF';
        const txt = slot.isCrit ? `${slot.accumDamage}!` : `${slot.accumDamage}`;
        this.paintFloatingText(slot, txt, fill, slot.isCrit);
        if (slot.isCrit) {
          slot.baseScaleW = 104;
          slot.baseScaleH = 33;
        }
        return;
      }
    }

    const slot = this.floatingTexts[this.textCursor]!;
    this.textCursor = (this.textCursor + 1) % MAX_FLOATING_TEXTS;
    slot.active = true;
    slot.isCallout = false;
    slot.enemyId = enemyId;
    slot.accumDamage = dmgInt;
    slot.isCrit = isCrit;
    slot.x = x + (Math.random() - 0.5) * 16;
    slot.y = 32 + Math.random() * 8;
    slot.z = z + (Math.random() - 0.5) * 16;
    slot.vy = isCrit ? 78 : 58;
    slot.maxLife = isCrit ? 0.72 : 0.56;
    slot.life = slot.maxLife;
    slot.baseScaleW = isCrit ? 104 : 80;
    slot.baseScaleH = isCrit ? 33 : 25;

    const fill = isCrit ? '#FFE600' : isArmorReduced ? '#94A3B8' : '#F8F7FF';
    const txt = isCrit ? `${dmgInt}!` : `${dmgInt}`;
    this.paintFloatingText(slot, txt, fill, isCrit);
    slot.sprite.visible = true;
  }

  private spawnCallout(
    x: number,
    z: number,
    text: string,
    colorHex: string,
    scale = 1.0,
    yStart = 44,
  ): void {
    const slot = this.floatingTexts[this.textCursor]!;
    this.textCursor = (this.textCursor + 1) % MAX_FLOATING_TEXTS;
    slot.active = true;
    slot.isCallout = true;
    slot.enemyId = -1;
    slot.accumDamage = 0;
    slot.isCrit = false;
    slot.x = x;
    slot.y = yStart;
    slot.z = z;
    slot.vy = 52;
    slot.maxLife = 0.95;
    slot.life = slot.maxLife;
    slot.baseScaleW = 148 * scale;
    slot.baseScaleH = 46 * scale;
    this.paintFloatingText(slot, text, colorHex, true);
    slot.sprite.visible = true;
  }

  handleEvents(events: readonly SimEvent[], settings: VisualSettings): void {
    this.settings = settings;
    const reduced = settings.reducedFlash;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i]!;
      switch (ev.type) {
        case 'hit': {
          this.spawnSparks(
            ev.x,
            20,
            ev.y,
            ev.isCrit ? 6 : 3,
            ev.isCrit ? GOLD_HEX : CYAN_HEX,
            85,
            ev.isCrit ? 220 : 155,
            ev.isCrit ? 3.2 : 2.3,
            ev.knockbackAngle,
          );
          this.spawnDamageNumber(
            ev.enemyId,
            ev.x,
            ev.y,
            ev.damage,
            ev.isCrit,
            Boolean(ev.isArmorReduced),
          );
          break;
        }
        case 'crit': {
          if (!reduced) {
            this.spawnSparks(ev.x, 24, ev.y, 7, GOLD_HEX, 110, 240, 3.6);
          }
          if (settings.damageNumbers !== 'off') {
            this.spawnCallout(ev.x, ev.y, 'CRIT!', '#FFE600', 0.82, 46);
          }
          break;
        }
        case 'kill': {
          const sparkCount = ev.isBoss ? 28 : ev.isElite ? 16 : 6;
          const col = ev.isBoss ? GOLD_HEX : ev.isElite ? GOLD_HEX : DANGER_HEX;
          this.spawnSparks(ev.x, 18, ev.y, sparkCount, col, 90, ev.isElite ? 280 : 195, ev.isElite ? 4.2 : 2.8);
          if (ev.isElite) {
            this.spawnShockwave(ev.x, ev.y, 125, GOLD_HEX, 0.28, 12);
            this.spawnCallout(ev.x, ev.y, 'ELITE DOWN!', '#FFE600', 1.05, 52);
          }
          break;
        }
        case 'dash': {
          const yaw = Math.atan2(ev.dirX, ev.dirY);
          this.spawnDashGhost(ev.fromX, ev.fromY, yaw, CYAN_HEX);
          this.spawnShockwave(ev.fromX, ev.fromY, 54, CYAN_HEX, 0.18, 8);
          this.spawnSparks(ev.fromX, 14, ev.fromY, 7, CYAN_HEX, 65, 160, 2.5);
          break;
        }
        case 'graze': {
          this.spawnShockwave(ev.x, ev.y, 68, CYAN_HEX, 0.2, 8);
          this.spawnSparks(ev.x, 22, ev.y, 8, CYAN_HEX, 90, 210, 3.0);
          this.spawnCallout(ev.x, ev.y, 'GRAZE!', '#00F0FF', 0.9, 48);
          break;
        }
        case 'weapon_fire': {
          if (ev.weaponId === 'arc_cleaver') {
            this.spawnSlash(
              ev.x,
              ev.y,
              ev.angle,
              ev.evolved ? 148 : 114,
              ev.evolved ? GOLD_HEX : CYAN_HEX,
              2.0,
              0.15,
            );
          }
          break;
        }
        case 'spell_cast': {
          const ang = Math.atan2(ev.dirY, ev.dirX);
          if (ev.spellId === 'cleave_wave' || ev.slot === 'weapon') {
            this.spawnSlash(ev.x, ev.y, ang, ev.radius ?? 165, GOLD_HEX, 2.15, 0.2);
          } else if (ev.slot === 'offhand') {
            this.spawnShockwave(
              ev.x,
              ev.y,
              ev.radius ?? 175,
              ev.spellId === 'gravity_well' ? VIOLET_HEX : CYAN_HEX,
              0.26,
              14,
            );
          } else if (ev.slot === 'mount') {
            this.spawnShockwave(ev.x, ev.y, 125, GOLD_HEX, 0.26, 14);
            this.spawnSparks(ev.x, 16, ev.y, 14, GOLD_HEX, 110, 260, 3.6);
          }
          break;
        }
        case 'level_up': {
          this.spawnShockwave(ev.x, ev.y, 160, GOLD_HEX, 0.34, 14);
          this.spawnSparks(ev.x, 24, ev.y, 16, GOLD_HEX, 100, 240, 3.5);
          this.spawnCallout(ev.x, ev.y, `LEVEL ${ev.level}!`, '#FFE600', 1.15, 58);
          break;
        }
        case 'evolution': {
          this.spawnShockwave(ev.x, ev.y, 215, CYAN_HEX, 0.38, 16);
          this.spawnShockwave(ev.x, ev.y, 155, GOLD_HEX, 0.3, 12);
          this.spawnSparks(ev.x, 26, ev.y, 22, GOLD_HEX, 120, 300, 4.2);
          this.spawnCallout(ev.x, ev.y, 'EVOLUTION!', '#FFE600', 1.3, 62);
          break;
        }
        case 'barrel_explode': {
          this.spawnShockwave(ev.x, ev.y, ev.radius, GOLD_HEX, 0.32, 18);
          this.spawnShockwave(ev.x, ev.y, ev.radius * 0.78, AMBER_HEX, 0.24, 14);
          this.spawnSparks(ev.x, 18, ev.y, 22, AMBER_HEX, 130, 340, 4.5);
          break;
        }
        case 'boss_spawn': {
          this.spawnShockwave(ev.x, ev.y, 280, DANGER_HEX, 0.45, 20);
          this.spawnSparks(ev.x, 36, ev.y, 24, DANGER_HEX, 120, 320, 4.5);
          const title = ev.bossName ? `${ev.bossName.toUpperCase()}!` : 'FRANKENSTEIN!';
          this.spawnCallout(ev.x, ev.y, title, '#FF1E6E', 1.35, 90);
          break;
        }
        case 'boss_phase': {
          this.spawnShockwave(ev.x, ev.y, 330, DANGER_HEX, 0.44, 22);
          this.spawnSparks(ev.x, 42, ev.y, 26, GOLD_HEX, 140, 340, 4.6);
          this.spawnCallout(ev.x, ev.y, `PHASE ${ev.phase}!`, '#FF1E6E', 1.32, 92);
          break;
        }
        case 'boss_defeated': {
          this.spawnShockwave(ev.x, ev.y, 380, GOLD_HEX, 0.5, 24);
          this.spawnShockwave(ev.x, ev.y, 250, EMERALD_HEX, 0.38, 16);
          this.spawnSparks(ev.x, 44, ev.y, 34, GOLD_HEX, 140, 380, 5.0);
          this.spawnCallout(ev.x, ev.y, 'BOSS DOWN!', '#FFE600', 1.4, 92);
          break;
        }
        case 'portal_open': {
          this.spawnShockwave(ev.x, ev.y, 195, EMERALD_HEX, 0.4, 16);
          this.spawnCallout(ev.x, ev.y, 'RIFT OPEN!', '#00F5A0', 1.2, 60);
          break;
        }
        case 'player_hurt': {
          this.spawnSparks(
            ev.x,
            24,
            ev.y,
            10,
            ev.shieldAbsorbed ? CYAN_HEX : DANGER_HEX,
            90,
            220,
            3.4,
          );
          if (ev.shieldAbsorbed) {
            this.spawnShockwave(ev.x, ev.y, 64, CYAN_HEX, 0.2, 8);
          }
          break;
        }
        case 'projectile_erased': {
          this.spawnSparks(ev.x, 20, ev.y, 6, CYAN_HEX, 80, 180, 2.8);
          if (ev.count >= 3) {
            this.spawnCallout(ev.x, ev.y, `ERASED ×${ev.count}!`, '#00F0FF', 0.98, 48);
          }
          break;
        }
        case 'callout': {
          this.spawnCallout(ev.x, ev.y, ev.text, ev.color || '#FFE600', ev.scale ?? 1.0, 52);
          break;
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Main Per-Frame 3D Render Update (Zero-GC)
  // ---------------------------------------------------------------------------

  update(
    world: ISimWorld,
    alpha: number,
    dt: number,
    elapsedSec: number,
    touchAimPreview?: Readonly<TouchAimPreview>,
  ): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    const vfxCap = Math.max(0.15, Math.min(1.0, this.settings.playerVfxOpacity));

    this.groundFillBatch.begin();
    this.groundSolidBatch.begin();
    this.airVfxBatch.begin();

    const player = world.player;
    const hwx = player.prevX + (player.x - player.prevX) * alpha;
    const hwy = player.prevY + (player.y - player.prevY) * alpha;

    // 1. Emit continuous Hero Dash Ghost afterimages while dashing
    if (player.dashActiveTimer > 0 && world.phase === 'running') {
      this.dashGhostAccum -= safeDt;
      if (this.dashGhostAccum <= 0) {
        this.dashGhostAccum = 0.045;
        const hasDashDir = Math.hypot(player.dashDirX, player.dashDirY) > 0.01;
        const yaw = hasDashDir
          ? Math.atan2(player.dashDirX, player.dashDirY)
          : Math.atan2(Math.cos(player.facingAngle), Math.sin(player.facingAngle));
        this.spawnDashGhost(hwx, hwy, yaw, CYAN_HEX);
      }
    } else {
      this.dashGhostAccum = 0;
    }

    // 2. Boss 560u Soft Containment Ring
    if (world.boss.active) {
      this.drawBossContainmentRing(world, elapsedSec);
    }

    // 3. Active Ground & Lethal Hazards (`world.hazards`) + Decoys (`world.decoys`)
    this.drawHazardsAndDecoys(world, elapsedSec, vfxCap);

    // 4. ALL Ground Telegraphs (`world.telegraphs`) at y = 0.25
    this.drawTelegraphs(world, elapsedSec);

    // 5. Shielder 120° Frontal Armor Arcs & Acid-Lime Buff Tethers
    this.drawShielderArcsAndTethers(world, alpha);

    // 6. Halls of Torment 3D Aim Cone & Directional Pointer (Combat only)
    if (!world.map.isCamp && world.phase === 'running') {
      this.drawHeroAimCone(world, hwx, hwy);
    }

    // 7. Touch Drag-Aim Preview (60 FPS honest world-plane projection)
    if (touchAimPreview && touchAimPreview.active && touchAimPreview.slot) {
      this.drawTouchAimPreview(world, hwx, hwy, touchAimPreview, elapsedSec);
    }

    // 8. Warhorse Charge Golden Ram Cone (`mountActiveTimer > 0`)
    if (player.mountActiveTimer > 0 && world.phase === 'running') {
      this.drawWarhorseRamCone(world, hwx, hwy, elapsedSec);
    }

    // 9. ALL Active 3D Projectiles (InstancedMeshes + 3D Lightning Ribbons + 3D Cleave Blades)
    this.updateProjectiles(world, alpha, elapsedSec);

    // 10. Spinning 3D XP Gems & Loot Drops
    this.updatePickups(world, alpha, elapsedSec);

    // 11. Transient 3D VFX Pools (Sparks, Shockwaves, Slash Bursts, Dash Ghosts, Floating Texts)
    this.updateTransientPools(safeDt);

    this.groundFillBatch.end();
    this.groundSolidBatch.end();
    this.airVfxBatch.end();
  }

  // ---------------------------------------------------------------------------
  // 3D Projectiles
  // ---------------------------------------------------------------------------

  private updateProjectiles(world: ISimWorld, alpha: number, elapsedSec: number): void {
    const projs = world.projectiles;
    let arrowCount = 0;
    let needleCount = 0;
    let transfixCount = 0;
    let orbitalCount = 0;
    let boltCount = 0;
    let boomCount = 0;
    let droneCount = 0;
    let enemyOrbCount = 0;

    for (let i = 0; i < projs.length; i++) {
      const p = projs[i]!;
      if (!p.active) continue;

      const wx = p.prevX + (p.x - p.prevX) * alpha;
      const wy = p.prevY + (p.y - p.prevY) * alpha;

      // Enemy Danger Orbs — bright magenta + white-hot core hovering at y = 18!
      if (!p.friendly) {
        if (enemyOrbCount < MAX_ENEMY_ORBS) {
          const pulse = 1 + 0.12 * Math.sin(elapsedSec * 16 + p.id);
          const r = Math.max(7.5, p.radius * 0.95) * pulse;
          this.dummyPos.set(wx, 18, wy);
          this.dummyEuler.set(elapsedSec * 3, elapsedSec * 4 + p.id, 0);
          this.dummyQuat.setFromEuler(this.dummyEuler);
          this.dummyScale.set(r, r, r);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.enemyOrbMesh.setMatrixAt(enemyOrbCount, this.dummyMat);

          this.dummyScale.set(r * 0.52, r * 0.52, r * 0.52);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.enemyOrbCoreMesh.setMatrixAt(enemyOrbCount, this.dummyMat);

          this.dummyScale.set(r * 1.24, r * 1.24, r * 1.24);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.enemyOrbOutlineMesh.setMatrixAt(enemyOrbCount, this.dummyMat);

          enemyOrbCount++;
        }
        continue;
      }

      if (p.kind === 'cleave_arc' || p.kind === 'wave_slash') {
        this.drawCleaveBlade3D(p, wx, wy);
        continue;
      }

      if (p.kind === 'beam_spark') {
        this.drawChainLightning3D(p, elapsedSec);
        continue;
      }

      const speedSq = p.vx * p.vx + p.vy * p.vy;
      const yaw = speedSq > 1 ? Math.atan2(p.vx, p.vy) : Math.PI * 0.5 - p.angle;

      if (p.kind === 'silver_arrow') {
        if (arrowCount < MAX_SILVER_ARROWS) {
          const sc = p.isCrit ? 1.28 : 1.05;
          this.dummyPos.set(wx, 22, wy);
          this.dummyEuler.set(0, yaw, 0);
          this.dummyQuat.setFromEuler(this.dummyEuler);
          this.dummyScale.set(sc, sc, sc);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.arrowMesh.setMatrixAt(arrowCount, this.dummyMat);
          this.dummyColor.setHex(p.isCrit ? GOLD_HEX : 0xffffff);
          this.arrowMesh.setColorAt(arrowCount, this.dummyColor);

          this.dummyScale.set(sc * 1.18, sc * 1.18, sc * 1.08);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.arrowOutlineMesh.setMatrixAt(arrowCount, this.dummyMat);
          arrowCount++;
        }
        continue;
      }

      if (p.kind === 'phantom_needle') {
        if (needleCount < MAX_PHANTOM_NEEDLES) {
          const sc = p.isCrit ? 1.25 : 1.0;
          this.dummyPos.set(wx, 22, wy);
          this.dummyEuler.set(0, yaw, 0);
          this.dummyQuat.setFromEuler(this.dummyEuler);
          this.dummyScale.set(sc, sc, sc);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.needleMesh.setMatrixAt(needleCount, this.dummyMat);
          this.dummyColor.setHex(p.isCrit ? GOLD_HEX : 0xffffff);
          this.needleMesh.setColorAt(needleCount, this.dummyColor);
          needleCount++;
        }
        continue;
      }

      if (p.kind === 'transfix_bolt') {
        if (transfixCount < MAX_TRANSFIX_BOLTS) {
          const sc = p.isCrit ? 1.24 : 1.08;
          this.dummyPos.set(wx, 23, wy);
          this.dummyEuler.set(0, yaw, 0);
          this.dummyQuat.setFromEuler(this.dummyEuler);
          this.dummyScale.set(sc, sc, sc);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.transfixMesh.setMatrixAt(transfixCount, this.dummyMat);
          this.dummyColor.setHex(p.isCrit ? GOLD_HEX : 0xffffff);
          this.transfixMesh.setColorAt(transfixCount, this.dummyColor);
          transfixCount++;
        }
        continue;
      }

      if (p.kind === 'orbital') {
        if (orbitalCount < MAX_ORBITALS) {
          const sc = Math.max(0.85, p.radius / 16);
          this.dummyPos.set(wx, 21, wy);
          this.dummyEuler.set(0, elapsedSec * 14 + p.id, 0);
          this.dummyQuat.setFromEuler(this.dummyEuler);
          this.dummyScale.set(sc, sc, sc);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.orbitalMesh.setMatrixAt(orbitalCount, this.dummyMat);
          this.dummyColor.setHex(p.isCrit ? GOLD_HEX : 0xffffff);
          this.orbitalMesh.setColorAt(orbitalCount, this.dummyColor);
          orbitalCount++;
        }
        continue;
      }

      if (p.kind === 'boomerang') {
        if (boomCount < MAX_BOOMERANGS) {
          const sc = Math.max(0.9, p.radius / 15);
          this.dummyPos.set(wx, 21, wy);
          this.dummyEuler.set(0, elapsedSec * 16 + p.id, 0);
          this.dummyQuat.setFromEuler(this.dummyEuler);
          this.dummyScale.set(sc, sc, sc);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.boomerangMesh.setMatrixAt(boomCount, this.dummyMat);
          this.dummyColor.setHex(p.isCrit ? GOLD_HEX : 0xffffff);
          this.boomerangMesh.setColorAt(boomCount, this.dummyColor);
          boomCount++;
        }
        continue;
      }

      if (p.kind === 'drone') {
        if (droneCount < MAX_DRONES) {
          const sc = Math.max(0.95, p.radius / 14);
          this.dummyPos.set(wx, 26 + Math.sin(elapsedSec * 6 + p.id) * 3, wy);
          this.dummyEuler.set(0, elapsedSec * 4 + p.id, 0);
          this.dummyQuat.setFromEuler(this.dummyEuler);
          this.dummyScale.set(sc, sc, sc);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.droneMesh.setMatrixAt(droneCount, this.dummyMat);
          this.dummyColor.setHex(0xffffff);
          this.droneMesh.setColorAt(droneCount, this.dummyColor);
          droneCount++;
        }
        continue;
      }

      // Default: Ricochet Bolts (`bolt`)
      if (boltCount < MAX_BOLTS) {
        const sc = Math.max(0.85, p.radius / 9);
        this.dummyPos.set(wx, 21, wy);
        this.dummyEuler.set(0, yaw, 0);
        this.dummyQuat.setFromEuler(this.dummyEuler);
        this.dummyScale.set(sc, sc, sc);
        this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
        this.boltMesh.setMatrixAt(boltCount, this.dummyMat);
        this.dummyColor.setHex(p.isCrit ? GOLD_HEX : hexToNumber(p.color, 0xffffff));
        this.boltMesh.setColorAt(boltCount, this.dummyColor);
        boltCount++;
      }
    }

    const commit = (mesh: THREE.InstancedMesh, count: number, hasCol: boolean): void => {
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        if (hasCol && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    };

    commit(this.arrowMesh, arrowCount, true);
    commit(this.arrowOutlineMesh, arrowCount, false);
    commit(this.needleMesh, needleCount, true);
    commit(this.transfixMesh, transfixCount, true);
    commit(this.orbitalMesh, orbitalCount, true);
    commit(this.boltMesh, boltCount, true);
    commit(this.boomerangMesh, boomCount, true);
    commit(this.droneMesh, droneCount, true);
    commit(this.enemyOrbMesh, enemyOrbCount, false);
    commit(this.enemyOrbCoreMesh, enemyOrbCount, false);
    commit(this.enemyOrbOutlineMesh, enemyOrbCount, false);
  }

  /** Blazing 3D crescent blade ribbon for `cleave_arc` & `wave_slash`. */
  private drawCleaveBlade3D(p: ProjectileState, wx: number, wy: number): void {
    const u = p.maxLife > 0 ? 1 - Math.max(0, Math.min(1, p.life / p.maxLife)) : 0;
    const lifeRatio = 1 - u;
    const arcRad = p.arcRadians ?? (p.kind === 'wave_slash' ? 1.5 : 1.85);
    const halfArc = arcRad * 0.5;
    const isFullSpin = arcRad >= Math.PI * 1.6;
    const angle = p.angle + (isFullSpin ? u * 2.8 : 0);
    const a0 = angle - halfArc;
    const a1 = angle + halfArc;
    const r = p.radius * (p.kind === 'wave_slash' ? 1.0 : 0.92 + u * 0.16);
    const bandW = Math.max(10, Math.min(34, r * 0.25)) * (0.55 + 0.45 * lifeRatio);
    const col = p.isCrit ? GOLD_HEX : hexToNumber(p.color, CYAN_HEX);
    const segs = isFullSpin ? 24 : 14;

    // Ink under-edge + glowing crescent body + white-hot razor leading edge at y = 20
    this.airVfxBatch.pushArcBand(wx, 19.2, wy, Math.max(4, r - bandW - 3.5), r + 3.5, a0, a1, segs, INK_HEX);
    this.airVfxBatch.pushArcBand(wx, 20.0, wy, Math.max(6, r - bandW), r, a0, a1, segs, col);
    this.airVfxBatch.pushArcBand(wx, 20.8, wy, Math.max(6, r - bandW * 0.28), r + 0.8, a0, a1, segs, PAPER_WHITE_HEX);
  }

  /** Chain Lightning jagged 3D ribbons reconstructed cleanly between exact world endpoints! */
  private drawChainLightning3D(p: ProjectileState, elapsedSec: number): void {
    const elapsed = Math.max(0, p.maxLife - p.life);
    const originX = p.x - p.vx * elapsed;
    const originZ = p.y - p.vy * elapsed;
    const endX = originX + p.vx * p.maxLife;
    const endZ = originZ + p.vy * p.maxLife;

    const dx = endX - originX;
    const dz = endZ - originZ;
    const dist = Math.hypot(dx, dz);
    if (dist < 4) return;
    const nx = -dz / dist;
    const nz = dx / dist;

    const col = p.isCrit ? GOLD_HEX : hexToNumber(p.color, CYAN_HEX);
    const segs = Math.max(3, Math.min(7, Math.floor(dist / 36)));
    const jitterTick = Math.floor(elapsedSec * 24) + p.id * 17;

    let prevX = originX;
    let prevY = 22;
    let prevZ = originZ;

    for (let s = 1; s <= segs; s++) {
      const t = s / segs;
      const isEnd = s === segs;
      const hash = Math.sin((jitterTick + s * 13.7) * 12.9898) * 43758.5453;
      const jitter = isEnd ? 0 : ((hash - Math.floor(hash)) * 2 - 1) * 18;
      const yJit = isEnd ? 0 : Math.cos(jitterTick + s * 4.1) * 5;

      const curX = originX + dx * t + nx * jitter;
      const curY = 22 + yJit;
      const curZ = originZ + dz * t + nz * jitter;

      // Dark ink backing + electric cyan/gold core + white-hot filament
      this.airVfxBatch.pushFlatSegment(prevX, prevY - 0.8, prevZ, curX, curY - 0.8, curZ, 9.5, INK_HEX);
      this.airVfxBatch.pushFlatSegment(prevX, prevY, prevZ, curX, curY, curZ, 5.4, col);
      this.airVfxBatch.pushFlatSegment(prevX, prevY + 0.6, prevZ, curX, curY + 0.6, curZ, 2.2, PAPER_WHITE_HEX);

      prevX = curX;
      prevY = curY;
      prevZ = curZ;
    }
  }

  // ---------------------------------------------------------------------------
  // 3D Spinning XP Gems & Loot Drops
  // ---------------------------------------------------------------------------

  private updatePickups(world: ISimWorld, alpha: number, elapsedSec: number): void {
    // 1. Spinning 3D Diamond XP Gems
    const gems = world.xpGems;
    let gemCount = 0;
    for (let i = 0; i < gems.length; i++) {
      const g = gems[i]!;
      if (!g.active || gemCount >= MAX_XP_GEMS) continue;

      const wx = g.prevX + (g.x - g.prevX) * alpha;
      const wy = g.prevY + (g.y - g.prevY) * alpha;
      const spin = elapsedSec * 3.8 + g.id * 0.9;
      const bob = 10.5 + Math.sin(elapsedSec * 5.2 + g.id) * 2.6;
      const r = g.tier === 3 ? 8.2 : g.tier === 2 ? 6.6 : 5.2;

      this.dummyPos.set(wx, bob, wy);
      this.dummyEuler.set(0, spin, 0);
      this.dummyQuat.setFromEuler(this.dummyEuler);
      this.dummyScale.set(r * 0.82, r * 1.25, r * 0.82);
      this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
      this.xpGemMesh.setMatrixAt(gemCount, this.dummyMat);
      this.dummyColor.setHex(g.tier === 3 ? GOLD_HEX : g.tier === 2 ? EMERALD_HEX : CYAN_HEX);
      this.xpGemMesh.setColorAt(gemCount, this.dummyColor);

      this.dummyScale.set(r * 0.98, r * 1.4, r * 0.98);
      this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
      this.xpGemOutlineMesh.setMatrixAt(gemCount, this.dummyMat);
      gemCount++;
    }

    this.xpGemMesh.count = gemCount;
    this.xpGemMesh.visible = gemCount > 0;
    this.xpGemOutlineMesh.count = gemCount;
    this.xpGemOutlineMesh.visible = gemCount > 0;
    if (gemCount > 0) {
      this.xpGemMesh.instanceMatrix.needsUpdate = true;
      if (this.xpGemMesh.instanceColor) this.xpGemMesh.instanceColor.needsUpdate = true;
      this.xpGemOutlineMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Spinning Golden Shards, Boss Cores, Heal Orbs, Blueprints/Chests
    const drops = world.lootDrops;
    let shardCount = 0;
    let orbCount = 0;
    let relicCount = 0;

    for (let i = 0; i < drops.length; i++) {
      const d = drops[i]!;
      if (!d.active) continue;

      const bob = 13 + Math.sin(elapsedSec * 4.8 + d.id) * 3.2;
      const spin = elapsedSec * 3.2 + d.id * 1.3;
      this.dummyPos.set(d.x, bob, d.y);
      this.dummyEuler.set(0.25, spin, 0);
      this.dummyQuat.setFromEuler(this.dummyEuler);

      if (d.kind === 'health_orb') {
        if (orbCount < 48) {
          const r = 8.4 + Math.sin(elapsedSec * 7 + d.id) * 1.0;
          this.dummyScale.set(r, r, r);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.lootOrbMesh.setMatrixAt(orbCount, this.dummyMat);
          this.dummyColor.setHex(EMERALD_HEX);
          this.lootOrbMesh.setColorAt(orbCount, this.dummyColor);
          orbCount++;
        }
        // Soft emerald floor glow under heal orb
        this.groundFillBatch.pushDisc(d.x, 0.16, d.y, 16, 12, EMERALD_HEX);
      } else if (d.kind === 'blueprint' || d.kind === 'chest') {
        if (relicCount < 32) {
          this.dummyScale.set(9.5, 9.5, 9.5);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.lootRelicMesh.setMatrixAt(relicCount, this.dummyMat);
          this.dummyColor.setHex(d.kind === 'blueprint' ? CYAN_HEX : GOLD_HEX);
          this.lootRelicMesh.setColorAt(relicCount, this.dummyColor);
          relicCount++;
        }
        // Crisp floor beacon ring for high-value Blueprint/Chest!
        const col = d.kind === 'blueprint' ? CYAN_HEX : GOLD_HEX;
        this.groundSolidBatch.pushRing(d.x, 0.2, d.y, 16, 21, 16, col);
      } else {
        // 'shard' or 'boss_core'
        if (shardCount < MAX_LOOT_DROPS) {
          const isCore = d.kind === 'boss_core';
          const rx = isCore ? 11 : 7.0;
          const ry = isCore ? 16 : 10.5;
          this.dummyScale.set(rx, ry, rx);
          this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
          this.lootShardMesh.setMatrixAt(shardCount, this.dummyMat);
          this.dummyColor.setHex(isCore ? DANGER_HEX : GOLD_HEX);
          this.lootShardMesh.setColorAt(shardCount, this.dummyColor);
          shardCount++;
          if (isCore) {
            this.groundSolidBatch.pushRing(d.x, 0.22, d.y, 20, 26, 20, GOLD_HEX);
          }
        }
      }
    }

    const commitLoot = (mesh: THREE.InstancedMesh, count: number): void => {
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    };
    commitLoot(this.lootShardMesh, shardCount);
    commitLoot(this.lootOrbMesh, orbCount);
    commitLoot(this.lootRelicMesh, relicCount);
  }

  // ---------------------------------------------------------------------------
  // Ground Telegraphs, Aim Cone, Touch Preview, Hazards, Boss Ring & Shielders
  // ---------------------------------------------------------------------------

  private drawBossContainmentRing(world: ISimWorld, elapsedSec: number): void {
    const boss = world.boss;
    const cx = boss.arenaCenterX;
    const cz = boss.arenaCenterY;
    const r = boss.arenaRadius;
    const warning = boss.outsideRingTimer > 0;
    const col = warning ? DANGER_HEX : GOLD_HEX;

    this.groundSolidBatch.pushRing(cx, 0.18, cz, r - 6, r + 6, 64, INK_HEX);
    this.groundSolidBatch.pushRing(cx, 0.22, cz, r - 3.2, r + 3.2, 64, col);

    // 24 rotating clock notches around Frankenstein's containment ring
    const rot = elapsedSec * (boss.phase === 2 ? 0.26 : 0.08);
    for (let i = 0; i < 24; i++) {
      const a = rot + (i * Math.PI * 2) / 24;
      const inner = i % 2 === 0 ? r - 22 : r - 12;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      this.groundSolidBatch.pushFlatSegment(
        cx + cos * inner,
        0.24,
        cz + sin * inner,
        cx + cos * r,
        0.24,
        cz + sin * r,
        i % 2 === 0 ? 4.2 : 2.2,
        i % 6 === 0 ? DANGER_HEX : GOLD_HEX,
      );
    }
  }

  private drawHazardsAndDecoys(world: ISimWorld, elapsedSec: number, vfxCap: number): void {
    const hazards = world.hazards;
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i]!;
      if (!h.active) continue;

      const lifeRatio = h.maxLife > 0 ? Math.max(0, Math.min(1, h.life / h.maxLife)) : 1;
      const fade = lifeRatio < 0.2 ? lifeRatio / 0.2 : 1;

      if (h.friendly) {
        const col = hexToNumber(h.color, EMERALD_HEX);
        const bright = fade * vfxCap;

        if (h.kind === 'gravity_well') {
          this.groundFillBatch.pushDisc(h.x, 0.16, h.y, h.radius, 28, VIOLET_HEX, bright);
          this.groundSolidBatch.pushRing(h.x, 0.2, h.y, h.radius - 4, h.radius + 1, 28, VIOLET_HEX, bright);
          const frac = Math.max(0.14, 0.72 - ((elapsedSec * 0.85) % 0.56));
          this.groundSolidBatch.pushRing(
            h.x,
            0.22,
            h.y,
            h.radius * frac - 3,
            h.radius * frac,
            24,
            PAPER_WHITE_HEX,
            bright,
          );
        } else if (h.kind === 'static_trail' || h.kind === 'ember_strip') {
          const ex = h.endX ?? h.x;
          const ez = h.endY ?? h.y;
          if (Math.hypot(ex - h.x, ez - h.y) > 4) {
            const w = h.width ?? h.radius * 1.4;
            this.groundFillBatch.pushFlatSegment(h.x, 0.17, h.y, ex, 0.17, ez, w, col, bright);
            this.groundSolidBatch.pushFlatSegment(h.x, 0.2, h.y, ex, 0.2, ez, w * 0.35, PAPER_WHITE_HEX, bright);
          } else {
            this.groundFillBatch.pushDisc(h.x, 0.17, h.y, h.radius, 20, col, bright);
            this.groundSolidBatch.pushRing(h.x, 0.2, h.y, h.radius - 3.5, h.radius, 20, col, bright);
          }
        } else {
          // acid_pool — glowing emerald/violet floor ring
          this.groundFillBatch.pushDisc(h.x, 0.17, h.y, h.radius, 26, col, bright);
          this.groundSolidBatch.pushRing(h.x, 0.19, h.y, h.radius - 5.5, h.radius + 1.5, 26, INK_HEX, bright);
          this.groundSolidBatch.pushRing(h.x, 0.21, h.y, h.radius - 3.8, h.radius, 26, col, bright);
          this.groundSolidBatch.pushRing(
            h.x,
            0.22,
            h.y,
            h.radius * 0.62,
            h.radius * 0.66,
            20,
            PAPER_WHITE_HEX,
            bright * 0.7,
          );
        }
      } else {
        // ENEMY LETHAL HAZARDS — razor-crisp magenta + white-hot core + dark ink!
        if (h.kind === 'shockwave_ring') {
          const outerR = h.radius;
          const innerR = Math.max(0, h.innerRadius ?? outerR - 26);
          const midR = (outerR + innerR) * 0.5;
          const halfBand = Math.max(5, (outerR - innerR) * 0.5);

          this.groundSolidBatch.pushRing(h.x, 0.4, h.y, Math.max(0, innerR - 4), outerR + 4, 48, INK_HEX, fade);
          this.groundSolidBatch.pushRing(h.x, 0.44, h.y, innerR, outerR, 48, DANGER_HEX, fade);
          this.groundSolidBatch.pushRing(
            h.x,
            0.48,
            h.y,
            Math.max(0, midR - halfBand * 0.28),
            midR + halfBand * 0.28,
            48,
            DANGER_CORE_HEX,
            fade,
          );
        } else if (h.kind === 'cross_beam') {
          const baseAngle = h.angle ?? 0;
          const len = h.length ?? 540;
          const w = h.width ?? 28;
          for (let arm = 0; arm < 4; arm++) {
            const a = baseAngle + (arm * Math.PI) / 2;
            const ex = h.x + Math.cos(a) * len;
            const ez = h.y + Math.sin(a) * len;

            // Ground scorch track
            this.groundSolidBatch.pushFlatSegment(h.x, 0.4, h.y, ex, 0.4, ez, w + 8, INK_HEX, fade);
            this.groundSolidBatch.pushFlatSegment(h.x, 0.44, h.y, ex, 0.44, ez, w, DANGER_HEX, fade);
            // Elevated blazing 3D laser beam at y = 16
            this.airVfxBatch.pushFlatSegment(h.x, 15.2, h.y, ex, 15.2, ez, w + 5, INK_HEX, fade);
            this.airVfxBatch.pushFlatSegment(h.x, 16.0, h.y, ex, 16.0, ez, w * 0.85, DANGER_HEX, fade);
            this.airVfxBatch.pushFlatSegment(h.x, 16.8, h.y, ex, 16.8, ez, w * 0.34, DANGER_CORE_HEX, fade);
          }
        } else {
          // enemy_zone (Blood Vampire / Mortar danger zone)
          this.groundFillBatch.pushDisc(h.x, 0.23, h.y, h.radius, 28, DANGER_HEX, fade);
          this.groundSolidBatch.pushRing(h.x, 0.26, h.y, h.radius - 5, h.radius + 1.5, 28, INK_HEX, fade);
          this.groundSolidBatch.pushRing(h.x, 0.29, h.y, h.radius - 3.5, h.radius, 28, DANGER_HEX, fade);
        }
      }
    }

    // Active Decoys (taunt ring + glowing cyan diamond totem)
    const decoys = world.decoys;
    for (let i = 0; i < decoys.length; i++) {
      const d = decoys[i]!;
      if (!d.active) continue;
      const pulse = 0.85 + 0.15 * Math.sin(elapsedSec * 8 + d.id);
      const col = hexToNumber(d.color, CYAN_HEX);
      this.groundFillBatch.pushDisc(d.x, 0.2, d.y, d.tauntRadius * 0.25, 16, col);
      this.groundSolidBatch.pushRing(d.x, 0.24, d.y, d.tauntRadius - 3, d.tauntRadius, 32, col, 0.7);
      this.groundSolidBatch.pushRing(d.x, 0.26, d.y, d.radius * pulse - 3, d.radius * pulse, 16, PAPER_WHITE_HEX);
    }
  }

  private drawTelegraphs(world: ISimWorld, elapsedSec: number): void {
    const telegraphs = world.telegraphs;
    const stepShift = (Math.floor(elapsedSec * 12) % 4) * 9;

    for (let i = 0; i < telegraphs.length; i++) {
      const t = telegraphs[i]!;
      if (!t.active) continue;

      const progress = t.duration > 0 ? Math.max(0, Math.min(1, t.elapsed / t.duration)) : 1;
      const rimCol = progress > 0.85 ? DANGER_CORE_HEX : DANGER_HEX;

      if (t.shape === 'circle') {
        this.groundFillBatch.pushDisc(t.x, 0.23, t.y, t.radius, 32, DANGER_HEX, 0.55);
        this.groundFillBatch.pushDisc(t.x, 0.26, t.y, Math.max(4, t.radius * progress), 32, DANGER_HEX, 1.0);
        this.groundSolidBatch.pushRing(t.x, 0.28, t.y, t.radius - 5.5, t.radius + 1.8, 32, INK_HEX);
        this.groundSolidBatch.pushRing(t.x, 0.31, t.y, t.radius - 3.5, t.radius, 32, rimCol);
      } else if (t.shape === 'cone') {
        const halfArc = (t.arcRadians ?? Math.PI * 0.5) * 0.5;
        const a0 = t.angle - halfArc;
        const a1 = t.angle + halfArc;

        this.groundFillBatch.pushWedge(t.x, 0.23, t.y, t.radius, a0, a1, 22, DANGER_HEX, 0.55);
        this.groundFillBatch.pushWedge(
          t.x,
          0.26,
          t.y,
          Math.max(6, t.radius * progress),
          a0,
          a1,
          22,
          DANGER_HEX,
          1.0,
        );
        this.groundSolidBatch.pushArcBand(t.x, 0.29, t.y, t.radius - 5.5, t.radius + 1.5, a0, a1, 22, INK_HEX);
        this.groundSolidBatch.pushArcBand(t.x, 0.31, t.y, t.radius - 3.5, t.radius, a0, a1, 22, rimCol);

        // Flanking cone rails
        const x0 = t.x + Math.cos(a0) * t.radius;
        const z0 = t.y + Math.sin(a0) * t.radius;
        const x1 = t.x + Math.cos(a1) * t.radius;
        const z1 = t.y + Math.sin(a1) * t.radius;
        this.groundSolidBatch.pushFlatSegment(t.x, 0.3, t.y, x0, 0.3, z0, 4.2, rimCol);
        this.groundSolidBatch.pushFlatSegment(t.x, 0.3, t.y, x1, 0.3, z1, 4.2, rimCol);
      } else if (t.shape === 'line') {
        const len = t.length ?? t.radius;
        const width = t.width ?? 42;
        const halfW = width * 0.5;
        const dx = Math.cos(t.angle);
        const dz = Math.sin(t.angle);
        const nx = -dz;
        const nz = dx;

        const ex = t.x + dx * len;
        const ez = t.y + dz * len;
        const fillLen = Math.max(8, len * progress);
        const fx = t.x + dx * fillLen;
        const fz = t.y + dz * fillLen;

        // Corridor base wash + fill-to-edge advancing surge
        this.groundFillBatch.pushFlatSegment(t.x, 0.23, t.y, ex, 0.23, ez, width, DANGER_HEX, 0.52);
        this.groundFillBatch.pushFlatSegment(t.x, 0.26, t.y, fx, 0.26, fz, width, DANGER_HEX, 1.0);

        // Crisp ink + danger border rails
        this.groundSolidBatch.pushFlatSegment(
          t.x + nx * halfW,
          0.3,
          t.y + nz * halfW,
          ex + nx * halfW,
          0.3,
          ez + nz * halfW,
          4.2,
          rimCol,
        );
        this.groundSolidBatch.pushFlatSegment(
          t.x - nx * halfW,
          0.3,
          t.y - nz * halfW,
          ex - nx * halfW,
          0.3,
          ez - nz * halfW,
          4.2,
          rimCol,
        );
        this.groundSolidBatch.pushFlatSegment(
          ex + nx * halfW,
          0.3,
          ez + nz * halfW,
          ex - nx * halfW,
          0.3,
          ez - nz * halfW,
          4.2,
          rimCol,
        );

        // Stepped directional warning chevrons scrolling down the charge lane
        const spacing = 38;
        for (let d = stepShift; d < len - 14; d += spacing) {
          const cx = t.x + dx * d;
          const cz = t.y + dz * d;
          const tipX = cx + dx * 13;
          const tipZ = cz + dz * 13;
          const lx = cx + nx * (halfW * 0.6);
          const lz = cz + nz * (halfW * 0.6);
          const rx = cx - nx * (halfW * 0.6);
          const rz = cz - nz * (halfW * 0.6);
          this.groundSolidBatch.pushFlatSegment(lx, 0.32, lz, tipX, 0.32, tipZ, 3.0, DANGER_CORE_HEX);
          this.groundSolidBatch.pushFlatSegment(rx, 0.32, rz, tipX, 0.32, tipZ, 3.0, DANGER_CORE_HEX);
        }
      } else if (t.shape === 'ring') {
        this.groundSolidBatch.pushRing(t.x, 0.28, t.y, t.radius - 5.5, t.radius + 1.5, 40, INK_HEX);
        this.groundSolidBatch.pushRing(t.x, 0.31, t.y, t.radius - 3.5, t.radius, 40, rimCol);
        const curR = Math.max(6, t.radius * progress);
        this.groundSolidBatch.pushRing(t.x, 0.33, t.y, Math.max(0, curR - 5), curR, 36, DANGER_HEX);
      }
    }
  }

  private drawShielderArcsAndTethers(world: ISimWorld, alpha: number): void {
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

      const ex = e.prevX + (e.x - e.prevX) * alpha;
      const ez = e.prevY + (e.y - e.prevY) * alpha;
      const arcR = e.radius + 13;
      const a0 = e.shieldArcAngle - halfArc;
      const a1 = e.shieldArcAngle + halfArc;

      // 120-degree glowing frontal armor shield arc at y = 0.32
      this.groundSolidBatch.pushArcBand(ex, 0.3, ez, arcR - 4.5, arcR + 4.5, a0, a1, 14, INK_HEX);
      this.groundSolidBatch.pushArcBand(ex, 0.34, ez, arcR - 2.5, arcR + 2.5, a0, a1, 14, LIME_HEX);

      // Acid-lime 3D buff tethers linking sentinel to buffed allies
      const tethers = e.tetherTargetIds;
      for (let t = 0; t < tethers.length; t++) {
        const ally = this.enemyLookup.get(tethers[t]!);
        if (!ally) continue;
        const ax = ally.prevX + (ally.x - ally.prevX) * alpha;
        const az = ally.prevY + (ally.y - ally.prevY) * alpha;
        this.airVfxBatch.pushFlatSegment(ex, 22, ez, ax, 18, az, 5.2, INK_HEX);
        this.airVfxBatch.pushFlatSegment(ex, 22.4, ez, ax, 18.4, az, 2.8, LIME_HEX);
      }
    }
  }

  /**
   * Authentic Halls of Torment 3D Aim Cone & Directional Arrow Pointer on the ground plane (`y = 0.25`).
   * Emerald-gold in Manual Aim, cyan in Auto-Aim, dynamically widening with `spreadAngleBonusDeg`!
   */
  private drawHeroAimCone(world: ISimWorld, hwx: number, hwy: number): void {
    const player = world.player;
    const angle = player.aimAngle;
    const isManualAim = !player.autoAimLocked;
    const primaryWeapon = player.weapons[0];
    const manualIdle =
      !player.autoAttackEnabled && (primaryWeapon ? primaryWeapon.cooldownTimer <= 0.01 : true);
    const bright = manualIdle ? 0.58 : 1.0;

    const spreadDeg = Math.max(16, Math.min(72, 16 + (player.spreadAngleBonusDeg ?? 0)));
    const halfSpreadRad = ((spreadDeg * Math.PI) / 180) * 0.5;
    const a0 = angle - halfSpreadRad;
    const a1 = angle + halfSpreadRad;

    const coneCol = isManualAim ? EMERALD_HEX : CYAN_HEX;
    const tipCol = isManualAim ? GOLD_HEX : PAPER_WHITE_HEX;
    const coneR = 100;

    // Translucent ground cone wash
    this.groundFillBatch.pushWedge(hwx, 0.24, hwy, coneR, a0, a1, 16, coneCol, (isManualAim ? 0.8 : 0.45) * bright);

    // Outer arc rim & flanking sightlines
    this.groundSolidBatch.pushArcBand(
      hwx,
      0.28,
      hwy,
      coneR - (isManualAim ? 3.4 : 2.4),
      coneR,
      a0,
      a1,
      16,
      coneCol,
      (isManualAim ? 0.9 : 0.62) * bright,
    );

    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    this.groundSolidBatch.pushFlatSegment(
      hwx + c0 * 28,
      0.27,
      hwy + s0 * 28,
      hwx + c0 * coneR,
      0.27,
      hwy + s0 * coneR,
      2.2,
      coneCol,
      0.65 * bright,
    );
    this.groundSolidBatch.pushFlatSegment(
      hwx + c1 * 28,
      0.27,
      hwy + s1 * 28,
      hwx + c1 * coneR,
      0.27,
      hwy + s1 * coneR,
      2.2,
      coneCol,
      0.65 * bright,
    );

    // Sharp comic directional chevron pointer along exact `aimAngle`
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const nx = -dz;
    const nz = dx;

    const tipX = hwx + dx * 78;
    const tipZ = hwy + dz * 78;
    const notchX = hwx + dx * 63;
    const notchZ = hwy + dz * 63;
    const leftX = hwx + dx * 56 + nx * 13;
    const leftZ = hwy + dz * 56 + nz * 13;
    const rightX = hwx + dx * 56 - nx * 13;
    const rightZ = hwy + dz * 56 - nz * 13;

    // Ink outline chevron backing
    this.groundSolidBatch.pushTri(
      hwx + dx * 82,
      0.29,
      hwy + dz * 82,
      hwx + dx * 53 + nx * 16.5,
      0.29,
      hwy + dz * 53 + nz * 16.5,
      hwx + dx * 60,
      0.29,
      hwy + dz * 60,
      INK_HEX,
      bright,
    );
    this.groundSolidBatch.pushTri(
      hwx + dx * 82,
      0.29,
      hwy + dz * 82,
      hwx + dx * 60,
      0.29,
      hwy + dz * 60,
      hwx + dx * 53 - nx * 16.5,
      0.29,
      hwy + dz * 53 - nz * 16.5,
      INK_HEX,
      bright,
    );
    // Vivid inner arrow chevron
    this.groundSolidBatch.pushTri(tipX, 0.33, tipZ, leftX, 0.33, leftZ, notchX, 0.33, notchZ, tipCol, bright);
    this.groundSolidBatch.pushTri(tipX, 0.33, tipZ, notchX, 0.33, notchZ, rightX, 0.33, rightZ, tipCol, bright);
  }

  private drawTouchAimPreview(
    world: ISimWorld,
    hwx: number,
    hwy: number,
    preview: Readonly<TouchAimPreview>,
    elapsedSec: number,
  ): void {
    const slot = preview.slot;
    if (!slot) return;

    const wDir = screenDirToWorldDir(preview.dirX, preview.dirY, this.dirScratch);
    const wLen = Math.hypot(wDir.x, wDir.y);
    const dx = wLen > 0.001 ? wDir.x / wLen : Math.cos(world.player.aimAngle);
    const dz = wLen > 0.001 ? wDir.y / wLen : Math.sin(world.player.aimAngle);
    const angle = Math.atan2(dz, dx);
    const nx = -dz;
    const nz = dx;
    const cancelled = preview.cancelled;
    const bright = cancelled ? 0.65 : 1.0;
    const stepShift = (Math.floor(elapsedSec * 14) % 4) * 7;

    if (slot === 'dash') {
      const dashLen = 185;
      const col = cancelled ? DANGER_HEX : CYAN_HEX;
      const lx = hwx + dx * dashLen;
      const lz = hwy + dz * dashLen;

      for (let d = 22 + (stepShift % 22); d < dashLen - 22; d += 26) {
        const d1 = Math.min(dashLen - 22, d + 14);
        this.groundSolidBatch.pushFlatSegment(
          hwx + dx * d,
          0.32,
          hwy + dz * d,
          hwx + dx * d1,
          0.32,
          hwy + dz * d1,
          7.5,
          INK_HEX,
          bright,
        );
        this.groundSolidBatch.pushFlatSegment(
          hwx + dx * d,
          0.35,
          hwy + dz * d,
          hwx + dx * d1,
          0.35,
          hwy + dz * d1,
          4.2,
          col,
          bright,
        );
      }

      this.groundFillBatch.pushDisc(lx, 0.28, lz, 24, 20, col, bright);
      this.groundSolidBatch.pushRing(lx, 0.34, lz, 21, 25.5, 20, col, bright);
    } else if (slot === 'weapon') {
      const col = cancelled ? DANGER_HEX : GOLD_HEX;
      if (world.player.equippedGear.weapon === 'ricochet_repeater') {
        const fanLen = 300;
        const spreadCount = 5;
        const totalSpread = (52 * Math.PI) / 180;
        for (let i = 0; i < spreadCount; i++) {
          const frac = i / (spreadCount - 1) - 0.5;
          const a = angle + frac * totalSpread;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          this.groundSolidBatch.pushFlatSegment(
            hwx + cos * 24,
            0.34,
            hwy + sin * 24,
            hwx + cos * fanLen,
            0.34,
            hwy + sin * fanLen,
            i === 2 ? 4.4 : 3.0,
            col,
            bright,
          );
        }
      } else {
        const coneR = 240;
        const halfArc = (110 * Math.PI) / 180 / 2;
        const a0 = angle - halfArc;
        const a1 = angle + halfArc;
        this.groundFillBatch.pushWedge(hwx, 0.28, hwy, coneR, a0, a1, 22, col, bright);
        this.groundSolidBatch.pushArcBand(hwx, 0.34, hwy, coneR - 4, coneR + 1, a0, a1, 22, col, bright);
        this.groundSolidBatch.pushFlatSegment(
          hwx,
          0.34,
          hwy,
          hwx + Math.cos(a0) * coneR,
          0.34,
          hwy + Math.sin(a0) * coneR,
          3.6,
          col,
          bright,
        );
        this.groundSolidBatch.pushFlatSegment(
          hwx,
          0.34,
          hwy,
          hwx + Math.cos(a1) * coneR,
          0.34,
          hwy + Math.sin(a1) * coneR,
          3.6,
          col,
          bright,
        );
      }
    } else if (slot === 'offhand') {
      if (world.player.equippedGear.offhand === 'vortex_lantern') {
        const col = cancelled ? DANGER_HEX : VIOLET_HEX;
        const dist = 220;
        const wellR = 128;
        const wx = hwx + dx * dist;
        const wz = hwy + dz * dist;
        this.groundSolidBatch.pushFlatSegment(hwx + dx * 26, 0.34, hwy + dz * 26, wx, 0.34, wz, 3.8, col, bright);
        this.groundFillBatch.pushDisc(wx, 0.28, wz, wellR, 28, col, bright);
        this.groundSolidBatch.pushRing(wx, 0.34, wz, wellR - 4.5, wellR + 1, 28, col, bright);
      } else {
        const col = cancelled ? DANGER_HEX : CYAN_HEX;
        const novaR = 170;
        this.groundFillBatch.pushDisc(hwx, 0.28, hwy, novaR, 32, col, bright);
        this.groundSolidBatch.pushRing(hwx, 0.34, hwy, novaR - 4.5, novaR + 1, 32, col, bright);
      }
    } else if (slot === 'mount') {
      const col = cancelled
        ? DANGER_HEX
        : world.player.mountId === 'gale_manta'
          ? EMERALD_HEX
          : GOLD_HEX;
      const len = 240;
      const halfW = 24;
      const ex = hwx + dx * len;
      const ez = hwy + dz * len;
      this.groundFillBatch.pushFlatSegment(hwx + dx * 20, 0.28, hwy + dz * 20, ex, 0.28, ez, halfW * 2, col, bright);
      this.groundSolidBatch.pushFlatSegment(
        hwx + dx * 20 + nx * halfW,
        0.34,
        hwy + dz * 20 + nz * halfW,
        ex + nx * halfW,
        0.34,
        ez + nz * halfW,
        3.6,
        col,
        bright,
      );
      this.groundSolidBatch.pushFlatSegment(
        hwx + dx * 20 - nx * halfW,
        0.34,
        hwy + dz * 20 - nz * halfW,
        ex - nx * halfW,
        0.34,
        ez - nz * halfW,
        3.6,
        col,
        bright,
      );
    }

    if (cancelled) {
      this.groundSolidBatch.pushRing(hwx, 0.38, hwy, 36, 42, 24, DANGER_HEX);
      this.groundSolidBatch.pushFlatSegment(hwx - 18, 0.4, hwy - 18, hwx + 18, 0.4, hwy + 18, 5, DANGER_HEX);
      this.groundSolidBatch.pushFlatSegment(hwx + 18, 0.4, hwy - 18, hwx - 18, 0.4, hwy + 18, 5, DANGER_HEX);
    }
  }

  /** Blazing Warhorse Charge golden ram cone projecting cleanly in front of mounted hero! */
  private drawWarhorseRamCone(world: ISimWorld, hwx: number, hwy: number, elapsedSec: number): void {
    const player = world.player;
    const spdSq = player.vx * player.vx + player.vy * player.vy;
    const ang = spdSq > 16 ? Math.atan2(player.vy, player.vx) : player.facingAngle;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const nx = -dz;
    const nz = dx;

    const pulse = 0.92 + 0.1 * Math.sin(elapsedSec * 22);
    const coneLen = 108 * pulse;
    const halfArc = 0.62;
    const a0 = ang - halfArc;
    const a1 = ang + halfArc;

    // Ground golden charge wash + blazing forward prow wedge at y = 8..16
    this.groundFillBatch.pushWedge(hwx, 0.3, hwy, coneLen, a0, a1, 14, GOLD_HEX, 1.0);
    this.groundSolidBatch.pushArcBand(hwx, 0.34, hwy, coneLen - 5.5, coneLen + 1, a0, a1, 14, GOLD_HEX);

    // 3D blazing ram prow chevrons flying ahead of the Warhorse chest!
    const tipX = hwx + dx * (coneLen + 10);
    const tipZ = hwy + dz * (coneLen + 10);
    const wingL_X = hwx + dx * 32 + nx * 42;
    const wingL_Z = hwy + dz * 32 + nz * 42;
    const wingR_X = hwx + dx * 32 - nx * 42;
    const wingR_Z = hwy + dz * 32 - nz * 42;

    this.airVfxBatch.pushFlatSegment(wingL_X, 14, wingL_Z, tipX, 14, tipZ, 7.5, GOLD_HEX);
    this.airVfxBatch.pushFlatSegment(wingR_X, 14, wingR_Z, tipX, 14, tipZ, 7.5, GOLD_HEX);
    this.airVfxBatch.pushFlatSegment(wingL_X, 15, wingL_Z, tipX, 15, tipZ, 3.0, PAPER_WHITE_HEX);
    this.airVfxBatch.pushFlatSegment(wingR_X, 15, wingR_Z, tipX, 15, tipZ, 3.0, PAPER_WHITE_HEX);
  }

  // ---------------------------------------------------------------------------
  // Transient 3D VFX Pools Update
  // ---------------------------------------------------------------------------

  private updateTransientPools(dt: number): void {
    // 1. 3D Impact Hit-Sparks (true 3D gravity & bounce!)
    let sparkCount = 0;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = this.sparks[i]!;
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        continue;
      }
      const drag = Math.exp(-5.5 * dt);
      s.vx *= drag;
      s.vz *= drag;
      s.vy -= 420 * dt;
      s.x += s.vx * dt;
      s.y = Math.max(1.5, s.y + s.vy * dt);
      s.z += s.vz * dt;

      const frac = s.life / s.maxLife;
      const sc = s.scale * (0.25 + 0.75 * frac);
      this.dummyPos.set(s.x, s.y, s.z);
      this.dummyEuler.set(s.life * 14, s.life * 18, 0);
      this.dummyQuat.setFromEuler(this.dummyEuler);
      this.dummyScale.set(sc, sc * 1.4, sc);
      this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
      this.sparkMesh.setMatrixAt(sparkCount, this.dummyMat);
      this.dummyColor.setHex(s.color);
      this.sparkMesh.setColorAt(sparkCount, this.dummyColor);
      sparkCount++;
    }
    this.sparkMesh.count = sparkCount;
    this.sparkMesh.visible = sparkCount > 0;
    if (sparkCount > 0) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    }

    // 2. Expanding 3D Shockwave Rings
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = this.shockwaves[i]!;
      if (!sw.active) continue;
      sw.life -= dt;
      if (sw.life <= 0) {
        sw.active = false;
        continue;
      }
      const u = 1 - sw.life / sw.maxLife;
      const eased = 1 - (1 - u) * (1 - u);
      const r = sw.startR + (sw.endR - sw.startR) * eased;
      const thick = Math.max(3, sw.thickness * (1 - u * 0.65));
      const fade = 1 - u * 0.85;
      this.groundSolidBatch.pushRing(sw.x, 0.36, sw.z, Math.max(0, r - thick - 2.5), r + 2.5, 32, INK_HEX, fade);
      this.groundSolidBatch.pushRing(sw.x, 0.39, sw.z, Math.max(0, r - thick), r, 32, sw.color, fade);
      this.groundSolidBatch.pushRing(sw.x, 0.42, sw.z, Math.max(0, r - thick * 0.35), r, 32, PAPER_WHITE_HEX, fade);
    }

    // 3. 3D Slash / Cleave Bursts
    for (let i = 0; i < MAX_SLASH_BURSTS; i++) {
      const sl = this.slashBursts[i]!;
      if (!sl.active) continue;
      sl.life -= dt;
      if (sl.life <= 0) {
        sl.active = false;
        continue;
      }
      const u = 1 - sl.life / sl.maxLife;
      const swingShift = (sl.flip ? 1 : -1) * (u - 0.5) * 0.55;
      const halfArc = sl.arcRadians * 0.5;
      const a0 = sl.angle + swingShift - halfArc;
      const a1 = sl.angle + swingShift + halfArc;
      const r = sl.radius * (0.86 + u * 0.22);
      const band = Math.max(8, sl.radius * 0.22) * (1 - u * 0.45);
      const fade = 1 - u * 0.75;
      this.airVfxBatch.pushArcBand(sl.x, 20.5, sl.z, Math.max(4, r - band - 3), r + 3, a0, a1, 14, INK_HEX, fade);
      this.airVfxBatch.pushArcBand(sl.x, 21.2, sl.z, Math.max(6, r - band), r, a0, a1, 14, sl.color, fade);
      this.airVfxBatch.pushArcBand(sl.x, 21.8, sl.z, Math.max(6, r - band * 0.28), r, a0, a1, 14, PAPER_WHITE_HEX, fade);
    }

    // 4. Hero Dash Ghost Afterimages
    let ghostCount = 0;
    for (let i = 0; i < MAX_DASH_GHOSTS; i++) {
      const g = this.dashGhosts[i]!;
      if (!g.active) continue;
      g.life -= dt;
      if (g.life <= 0) {
        g.active = false;
        continue;
      }
      const frac = g.life / g.maxLife;
      const sc = 0.85 + frac * 0.2;
      this.dummyPos.set(g.x, 0, g.z);
      this.dummyEuler.set(0, g.yaw, 0);
      this.dummyQuat.setFromEuler(this.dummyEuler);
      this.dummyScale.set(sc, sc, sc);
      this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
      this.dashGhostMesh.setMatrixAt(ghostCount, this.dummyMat);
      this.dummyColor.setHex(g.color).multiplyScalar(0.45 + 0.55 * frac);
      this.dashGhostMesh.setColorAt(ghostCount, this.dummyColor);
      ghostCount++;
    }
    this.dashGhostMesh.count = ghostCount;
    this.dashGhostMesh.visible = ghostCount > 0;
    if (ghostCount > 0) {
      this.dashGhostMesh.instanceMatrix.needsUpdate = true;
      if (this.dashGhostMesh.instanceColor) this.dashGhostMesh.instanceColor.needsUpdate = true;
    }

    // 5. Floating Comic Damage Numbers & Callouts
    for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
      const slot = this.floatingTexts[i]!;
      if (!slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 0) {
        slot.active = false;
        slot.sprite.visible = false;
        continue;
      }
      const u = 1 - slot.life / slot.maxLife;
      slot.y += slot.vy * dt * (1 - u * 0.55);

      // Crisp Spider-Verse pop-bounce scale curve
      const pop =
        u < 0.14
          ? 0.65 + (u / 0.14) * 0.62
          : u < 0.3
            ? 1.27 - ((u - 0.14) / 0.16) * 0.27
            : 1.0;
      const fade = u > 0.68 ? Math.max(0, (1 - u) / 0.32) : 1.0;

      slot.sprite.position.set(slot.x, slot.y, slot.z);
      slot.sprite.scale.set(slot.baseScaleW * pop, slot.baseScaleH * pop, 1);
      (slot.sprite.material as THREE.SpriteMaterial).opacity = fade;
    }
  }

  reset(): void {
    for (let i = 0; i < MAX_SPARKS; i++) this.sparks[i]!.active = false;
    for (let i = 0; i < MAX_SHOCKWAVES; i++) this.shockwaves[i]!.active = false;
    for (let i = 0; i < MAX_SLASH_BURSTS; i++) this.slashBursts[i]!.active = false;
    for (let i = 0; i < MAX_DASH_GHOSTS; i++) this.dashGhosts[i]!.active = false;
    for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
      const s = this.floatingTexts[i]!;
      s.active = false;
      s.sprite.visible = false;
    }
    this.dashGhostAccum = 0;
    this.enemyLookup.clear();

    this.groundFillBatch.begin();
    this.groundFillBatch.end();
    this.groundSolidBatch.begin();
    this.groundSolidBatch.end();
    this.airVfxBatch.begin();
    this.airVfxBatch.end();

    const hideInst = (m: THREE.InstancedMesh) => {
      m.count = 0;
      m.visible = false;
    };
    hideInst(this.arrowMesh);
    hideInst(this.arrowOutlineMesh);
    hideInst(this.needleMesh);
    hideInst(this.transfixMesh);
    hideInst(this.orbitalMesh);
    hideInst(this.boltMesh);
    hideInst(this.boomerangMesh);
    hideInst(this.droneMesh);
    hideInst(this.enemyOrbMesh);
    hideInst(this.enemyOrbCoreMesh);
    hideInst(this.enemyOrbOutlineMesh);
    hideInst(this.xpGemMesh);
    hideInst(this.xpGemOutlineMesh);
    hideInst(this.lootShardMesh);
    hideInst(this.lootOrbMesh);
    hideInst(this.lootRelicMesh);
    hideInst(this.sparkMesh);
    hideInst(this.dashGhostMesh);
  }

  dispose(): void {
    this.reset();
    this.groundFillBatch.dispose();
    this.groundSolidBatch.dispose();
    this.airVfxBatch.dispose();

    for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
      this.floatingTexts[i]!.tex.dispose();
    }
    for (let i = 0; i < this.ownedGeoms.length; i++) {
      this.ownedGeoms[i]!.dispose();
    }
    this.ownedGeoms.length = 0;

    for (let i = 0; i < this.ownedMats.length; i++) {
      this.ownedMats[i]!.dispose();
    }
    this.ownedMats.length = 0;

    this.arrowMesh.dispose();
    this.arrowOutlineMesh.dispose();
    this.needleMesh.dispose();
    this.transfixMesh.dispose();
    this.orbitalMesh.dispose();
    this.boltMesh.dispose();
    this.boomerangMesh.dispose();
    this.droneMesh.dispose();
    this.enemyOrbMesh.dispose();
    this.enemyOrbCoreMesh.dispose();
    this.enemyOrbOutlineMesh.dispose();
    this.xpGemMesh.dispose();
    this.xpGemOutlineMesh.dispose();
    this.lootShardMesh.dispose();
    this.lootOrbMesh.dispose();
    this.lootRelicMesh.dispose();
    this.sparkMesh.dispose();
    this.dashGhostMesh.dispose();

    this.scene.remove(this.root);
  }
}
