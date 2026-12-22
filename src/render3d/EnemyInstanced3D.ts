import type { EnemyState, ISimWorld } from '@sim/types';
import * as THREE from 'three';
import {
  type ColoredPart,
  createToonMaterial,
  getFlashMaterial,
  getOutlineMaterial,
  mergeColoredParts,
} from './ToonMaterials';

type VisualEnemyRole =
  | 'swarmer'
  | 'mini_swarmer'
  | 'charger'
  | 'sniper'
  | 'shielder'
  | 'splitter';

const ALL_VISUAL_ROLES: readonly VisualEnemyRole[] = [
  'swarmer',
  'mini_swarmer',
  'charger',
  'sniper',
  'shielder',
  'splitter',
];

const INK_OUTLINE_SCALE = 1.07;

interface RoleInstancedPool {
  readonly role: VisualEnemyRole;
  readonly maxCount: number;
  readonly flashMaxCount: number;
  readonly bodyGeom: THREE.BufferGeometry;
  readonly outlineGeom: THREE.BufferGeometry;
  readonly bodyMat: THREE.MeshToonMaterial;
  readonly bodyInstanced: THREE.InstancedMesh;
  readonly outlineInstanced: THREE.InstancedMesh;
  readonly flashInstanced: THREE.InstancedMesh;
  readonly centerY: number;
  readonly walkBobAmp: number;
  readonly walkBobFreq: number;
  readonly waddleAmp: number;
  readonly baseShadowRadius: number;
  bodyCount: number;
  outlineCount: number;
  flashCount: number;
}

/**
 * Helper to create a positioned, rotated, scaled Box/Cylinder/Sphere/Cone part for `mergeColoredParts`.
 */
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
 * Creates a smooth-inflated BackSide ink outline geometry from a merged non-indexed BufferGeometry.
 * Pushes vertices outward along position-averaged smooth normals + subtle centroid inflation so
 * limbs, pauldrons, collars, and shields gain crisp Spider-Verse comic ink borders without gaps
 * or feet sinking below `y = 0`.
 */
function createOutlineGeometry(
  source: THREE.BufferGeometry,
  pushUnits: number,
  centerY: number,
): THREE.BufferGeometry {
  const geom = source.clone();
  // Outline uses BackSide basic material — strip unused vertex colors to save GPU bandwidth
  if (geom.hasAttribute('color')) {
    geom.deleteAttribute('color');
  }
  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  const norm = geom.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!pos) return geom;

  // Average face normals at coincident vertex positions so hard-edged boxes inflate cleanly
  const accum = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const key = `${Math.round(vx * 20)},${Math.round(vy * 20)},${Math.round(vz * 20)}`;
    const nx = norm ? norm.getX(i) : 0;
    const ny = norm ? norm.getY(i) : 1;
    const nz = norm ? norm.getZ(i) : 0;
    const prev = accum.get(key);
    if (prev) {
      prev[0] += nx;
      prev[1] += ny;
      prev[2] += nz;
    } else {
      accum.set(key, [nx, ny, nz]);
    }
  }

  const scaleMix = (INK_OUTLINE_SCALE - 1) * 0.45;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const key = `${Math.round(vx * 20)},${Math.round(vy * 20)},${Math.round(vz * 20)}`;
    const avg = accum.get(key);
    let nx = 0;
    let ny = 0;
    let nz = 0;
    if (avg) {
      const len = Math.hypot(avg[0], avg[1], avg[2]);
      if (len > 1e-5) {
        nx = avg[0] / len;
        ny = avg[1] / len;
        nz = avg[2] / len;
      }
    }
    const outX = vx + nx * pushUnits + vx * scaleMix;
    const outY = Math.max(0.05, vy + ny * pushUnits + (vy - centerY) * scaleMix);
    const outZ = vz + nz * pushUnits + vz * scaleMix;
    pos.setXYZ(i, outX, outY, outZ);
  }
  pos.needsUpdate = true;
  geom.computeBoundingSphere();
  return geom;
}

function mergeAndDispose(parts: readonly ColoredPart[]): THREE.BufferGeometry {
  const merged = mergeColoredParts(parts);
  for (let i = 0; i < parts.length; i++) {
    parts[i]!.geometry.dispose();
  }
  return merged;
}

/**
 * 1. 3D Rot Zombie (`swarmer`, ~40u tall, facing +Z, feet at y = 0).
 * Hunched mossy-grey torso, tattered rags, glowing magenta eyes, outstretched zombie arms.
 */
function buildRotZombieGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const SKIN = 0x798f80;
  const SKIN_DARK = 0x5c7063;
  const RAGS = 0x3b3446;
  const RAGS_DARK = 0x292433;
  const BOOTS = 0x262129;
  const EYE = 0xff1e7a;
  const MOSS = 0x4f6b4b;

  // Staggered shambling legs (feet at y = 0)
  parts.push(makePart(new THREE.BoxGeometry(5.5, 14, 5.5), BOOTS, -4.4, 7, -1.0, 0.08, 0, 0.05));
  parts.push(makePart(new THREE.BoxGeometry(5.5, 14, 5.5), BOOTS, 4.4, 7, 1.8, -0.1, 0, -0.04));

  // Tattered waist & rag skirt
  parts.push(makePart(new THREE.BoxGeometry(14.5, 7, 9.5), RAGS_DARK, 0, 15.5, 0.5, 0.14));
  parts.push(makePart(new THREE.BoxGeometry(4.5, 6.5, 2.5), RAGS, -5.2, 12.2, 4.4, 0.2, 0, 0.12));
  parts.push(makePart(new THREE.BoxGeometry(4.2, 5.5, 2.5), RAGS, 4.2, 12.5, 4.6, 0.18, 0, -0.1));

  // Hunched mossy-grey torso leaning forward (+Z)
  parts.push(makePart(new THREE.BoxGeometry(15.5, 14, 10.5), RAGS, 0, 24.5, 2.2, 0.28));
  parts.push(makePart(new THREE.BoxGeometry(10, 6.5, 3.2), SKIN_DARK, 0, 26.5, 7.2, 0.25));
  parts.push(makePart(new THREE.BoxGeometry(6.5, 5, 5.5), MOSS, -5.5, 30.2, 0.4, 0.2, 0, 0.2));
  parts.push(makePart(new THREE.BoxGeometry(6.2, 4.8, 5.2), SKIN_DARK, 5.6, 29.8, 1.5, 0.2, 0, -0.22));

  // Head tilted slightly, resting around y = 32..40.5
  parts.push(makePart(new THREE.BoxGeometry(9.6, 9.2, 9.4), SKIN, 0.3, 35.8, 5.2, 0.14, 0, 0.1));
  // Lower jaw / dark mouth
  parts.push(makePart(new THREE.BoxGeometry(6.2, 2.4, 4.2), 0x1b1521, 0.3, 32.4, 8.2, 0.12));
  // Glowing magenta zombie eyes on +Z face
  parts.push(makePart(new THREE.BoxGeometry(2.3, 1.7, 1.5), EYE, -2.1, 36.6, 9.6, 0.12));
  parts.push(makePart(new THREE.BoxGeometry(2.3, 1.7, 1.5), EYE, 2.5, 36.4, 9.6, 0.12));

  // Outstretched grasping zombie arms reaching forward (+Z)
  parts.push(makePart(new THREE.BoxGeometry(4.6, 4.6, 15.5), SKIN, -9.2, 28.2, 10.2, -0.12, 0.08));
  parts.push(makePart(new THREE.BoxGeometry(4.6, 4.6, 16.0), SKIN, 9.2, 27.6, 11.0, -0.05, -0.1));
  // Tattered sleeve cuffs
  parts.push(makePart(new THREE.BoxGeometry(5.6, 5.6, 5.5), RAGS_DARK, -9.0, 28.8, 5.2, -0.1, 0.08));
  parts.push(makePart(new THREE.BoxGeometry(5.6, 5.6, 5.5), RAGS_DARK, 9.0, 28.2, 5.4, -0.05, -0.1));
  // Bony grasping claws
  parts.push(makePart(new THREE.BoxGeometry(3.8, 3.2, 4.2), SKIN_DARK, -9.4, 27.4, 18.6, 0.35));
  parts.push(makePart(new THREE.BoxGeometry(3.8, 3.2, 4.2), SKIN_DARK, 9.4, 26.8, 19.6, 0.35));

  return mergeAndDispose(parts);
}

/**
 * 2. 3D Crypt Ghoul (`mini_swarmer`, ~24u tall, facing +Z, feet at y = 0).
 * Low crouching pale skeletal crawler with protruding rib spines & clawed arms.
 */
function buildCryptGhoulGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const BODY = 0x736987;
  const BONE = 0xdad5e8;
  const DARK = 0x3b344a;
  const EYE = 0xffb703;
  const CLAW = 0xe8e2f5;

  // Low splayed hind legs (y = 0..10)
  parts.push(makePart(new THREE.BoxGeometry(4.0, 9.5, 4.5), DARK, -5.6, 4.75, -5.2, -0.35, 0, 0.15));
  parts.push(makePart(new THREE.BoxGeometry(4.0, 9.5, 4.5), DARK, 5.6, 4.75, -5.2, -0.35, 0, -0.15));

  // Crouched horizontal skeletal back & ribcage
  parts.push(makePart(new THREE.BoxGeometry(11.5, 7.2, 14.5), BODY, 0, 12.2, -0.5, 0.26));
  // Protruding pale dorsal rib spines along back (y = 16..22)
  parts.push(makePart(new THREE.ConeGeometry(2.1, 7.0, 4), BONE, 0, 18.8, -5.2, -0.45));
  parts.push(makePart(new THREE.ConeGeometry(2.3, 7.6, 4), BONE, 0, 19.8, -0.8, -0.32));
  parts.push(makePart(new THREE.ConeGeometry(2.0, 6.2, 4), BONE, 0, 19.2, 3.4, -0.2));
  // Lateral pale ribs
  parts.push(makePart(new THREE.BoxGeometry(13.2, 1.8, 2.2), BONE, 0, 12.5, -2.6, 0.2));
  parts.push(makePart(new THREE.BoxGeometry(13.0, 1.8, 2.2), BONE, 0, 13.0, 1.6, 0.2));

  // Low snarling skull head poking forward (+Z), top at ~24u
  parts.push(makePart(new THREE.BoxGeometry(8.6, 7.8, 8.8), BONE, 0, 18.2, 8.5, 0.12));
  parts.push(makePart(new THREE.BoxGeometry(6.0, 2.2, 4.0), DARK, 0, 14.8, 11.2));
  parts.push(makePart(new THREE.BoxGeometry(2.2, 1.6, 1.5), EYE, -2.0, 19.0, 12.8));
  parts.push(makePart(new THREE.BoxGeometry(2.2, 1.6, 1.5), EYE, 2.0, 19.0, 12.8));

  // Long crouched forelimbs with sharp pale claws touching ground forward (+Z)
  parts.push(makePart(new THREE.BoxGeometry(3.6, 11.5, 3.8), BODY, -7.2, 6.4, 7.2, 0.28, 0, 0.14));
  parts.push(makePart(new THREE.BoxGeometry(3.6, 11.5, 3.8), BODY, 7.2, 6.4, 7.2, 0.28, 0, -0.14));
  parts.push(makePart(new THREE.ConeGeometry(2.2, 6.5, 4), CLAW, -7.6, 2.0, 11.5, Math.PI * 0.45));
  parts.push(makePart(new THREE.ConeGeometry(2.2, 6.5, 4), CLAW, 7.6, 2.0, 11.5, Math.PI * 0.45));

  return mergeAndDispose(parts);
}

/**
 * 3. 3D Undead Knight (`charger`, ~50u tall, facing +Z, feet at y = 0).
 * Broad dark-steel armored juggernaut with iconic burnt-orange spiked pauldrons & iron helm.
 */
function buildUndeadKnightGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const STEEL_DARK = 0x3b384d;
  const STEEL_MID = 0x57546e;
  const STEEL_TRIM = 0x7d7a96;
  const ORANGE = 0xff7a00;
  const AMBER = 0xffb703;
  const VISOR = 0xffc83d;

  // Heavy armored greaves & sabatons (y = 0..17)
  parts.push(makePart(new THREE.BoxGeometry(7.2, 16.5, 7.6), STEEL_DARK, -6.2, 8.25, 0));
  parts.push(makePart(new THREE.BoxGeometry(7.2, 16.5, 7.6), STEEL_DARK, 6.2, 8.25, 0));
  parts.push(makePart(new THREE.BoxGeometry(8.0, 4.0, 10.5), STEEL_MID, -6.2, 2.0, 1.5));
  parts.push(makePart(new THREE.BoxGeometry(8.0, 4.0, 10.5), STEEL_MID, 6.2, 2.0, 1.5));

  // Broad armored cuirass & belt (y = 16..37)
  parts.push(makePart(new THREE.BoxGeometry(20.5, 19.5, 13.5), STEEL_MID, 0, 26.8, 0.6));
  parts.push(makePart(new THREE.BoxGeometry(16.0, 10.5, 4.0), STEEL_DARK, 0, 28.0, 7.4));
  parts.push(makePart(new THREE.BoxGeometry(21.4, 3.6, 14.2), ORANGE, 0, 18.2, 0.6));

  // ICONIC huge bright burnt-orange spiked pauldrons!
  parts.push(makePart(new THREE.SphereGeometry(7.6, 8, 6), ORANGE, -13.6, 35.0, 0.8, 0, 0, 0, 1.1, 0.88, 1.05));
  parts.push(makePart(new THREE.SphereGeometry(7.6, 8, 6), ORANGE, 13.6, 35.0, 0.8, 0, 0, 0, 1.1, 0.88, 1.05));
  // Pauldron rim trim
  parts.push(makePart(new THREE.BoxGeometry(10.5, 2.6, 11.5), STEEL_DARK, -13.4, 30.8, 0.8));
  parts.push(makePart(new THREE.BoxGeometry(10.5, 2.6, 11.5), STEEL_DARK, 13.4, 30.8, 0.8));
  // Spikes on pauldrons
  parts.push(makePart(new THREE.ConeGeometry(2.4, 8.5, 5), AMBER, -17.5, 40.5, 0.8, 0, 0, 0.55));
  parts.push(makePart(new THREE.ConeGeometry(2.4, 8.5, 5), AMBER, 17.5, 40.5, 0.8, 0, 0, -0.55));
  parts.push(makePart(new THREE.ConeGeometry(2.0, 7.0, 5), AMBER, -13.6, 42.2, 3.8, 0.45, 0, 0.25));
  parts.push(makePart(new THREE.ConeGeometry(2.0, 7.0, 5), AMBER, 13.6, 42.2, 3.8, 0.45, 0, -0.25));

  // Dark iron greathelm (y = 37..49.5) + fiery visor slit
  parts.push(makePart(new THREE.BoxGeometry(11.0, 11.5, 11.2), STEEL_DARK, 0, 42.8, 1.2));
  parts.push(makePart(new THREE.BoxGeometry(12.0, 2.8, 12.2), STEEL_MID, 0, 47.8, 1.4));
  parts.push(makePart(new THREE.BoxGeometry(3.2, 5.5, 12.5), ORANGE, 0, 49.4, 0.6));
  parts.push(makePart(new THREE.BoxGeometry(7.6, 2.0, 1.8), VISOR, 0, 43.2, 6.8));

  // Armored gauntlets & heavy charging iron war-axe / cleaver thrust forward (+Z)
  parts.push(makePart(new THREE.BoxGeometry(6.0, 11.5, 6.5), STEEL_DARK, -13.5, 23.5, 4.5, -0.45));
  parts.push(makePart(new THREE.BoxGeometry(6.2, 11.5, 6.8), STEEL_DARK, 13.5, 24.5, 6.2, -0.82));
  // Heavy iron axe shaft & double-bitted blade extending forward (+Z)
  parts.push(makePart(new THREE.CylinderGeometry(1.5, 1.5, 34, 6), 0x3a2a24, 14.0, 24.0, 14.5, Math.PI * 0.46));
  parts.push(makePart(new THREE.BoxGeometry(2.2, 11.5, 9.5), STEEL_TRIM, 14.0, 25.0, 26.5, 0.1));
  parts.push(makePart(new THREE.BoxGeometry(2.6, 12.2, 2.2), ORANGE, 14.0, 25.0, 31.2, 0.1));

  return mergeAndDispose(parts);
}

/**
 * 4. 3D Blood Vampire (`sniper`, ~46u tall, facing +Z, feet at y = 0).
 * Tall gothic cape with high crimson collar, pale head, outstretched hand with glowing crimson-lime blood orb.
 */
function buildBloodVampireGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const COAT = 0x2a1f36;
  const CAPE_DARK = 0x1d1629;
  const CRIMSON = 0xd91656;
  const CRIMSON_BRIGHT = 0xff1e6e;
  const PALE = 0xded9eb;
  const HAIR = 0x181321;
  const LIME_GLOW = 0xb8ff00;

  // Slender gothic boots & lower flowing robe skirt (y = 0..17)
  parts.push(makePart(new THREE.CylinderGeometry(6.5, 10.5, 17, 7), COAT, 0, 8.5, -0.5));
  parts.push(makePart(new THREE.BoxGeometry(4.5, 15, 2.6), CRIMSON, 0, 8.5, 6.8, -0.18));

  // Fitted gothic torso & dramatic sweeping back cape (y = 17..35)
  parts.push(makePart(new THREE.BoxGeometry(13.2, 17, 8.8), COAT, 0, 25.5, 0.5));
  parts.push(makePart(new THREE.BoxGeometry(18.5, 29, 3.2), CAPE_DARK, 0, 19.5, -5.8, 0.14));
  parts.push(makePart(new THREE.BoxGeometry(16.0, 26, 1.8), CRIMSON, 0, 19.8, -4.1, 0.14));

  // Iconic flared HIGH GOTHIC CRIMSON COLLAR framing head (y = 33..45)
  parts.push(makePart(new THREE.BoxGeometry(15.5, 11.5, 2.4), CAPE_DARK, 0, 39.2, -4.6, -0.2));
  parts.push(makePart(new THREE.BoxGeometry(13.5, 10.5, 1.8), CRIMSON_BRIGHT, 0, 39.0, -3.4, -0.2));
  parts.push(makePart(new THREE.BoxGeometry(2.6, 10.2, 7.6), CRIMSON, -7.2, 38.6, -0.8, -0.1, 0.25));
  parts.push(makePart(new THREE.BoxGeometry(2.6, 10.2, 7.6), CRIMSON, 7.2, 38.6, -0.8, -0.1, -0.25));

  // Pale aristocratic head & slicked dark hair (y = 35..45.5)
  parts.push(makePart(new THREE.BoxGeometry(8.4, 9.2, 8.6), PALE, 0, 39.8, 1.8));
  parts.push(makePart(new THREE.BoxGeometry(9.0, 3.8, 9.2), HAIR, 0, 44.2, 1.3));
  parts.push(makePart(new THREE.BoxGeometry(2.2, 1.5, 1.4), CRIMSON_BRIGHT, -2.0, 40.4, 6.0));
  parts.push(makePart(new THREE.BoxGeometry(2.2, 1.5, 1.4), CRIMSON_BRIGHT, 2.0, 40.4, 6.0));

  // Left arm swept back inside cloak
  parts.push(makePart(new THREE.BoxGeometry(4.4, 13, 4.8), COAT, -8.8, 25.5, -0.6, 0.2, 0, 0.2));

  // Right outstretched casting arm + glowing crimson-lime BLOOD ORB (+Z)
  parts.push(makePart(new THREE.BoxGeometry(4.4, 4.4, 14.5), COAT, 7.8, 30.2, 8.2, -0.05, -0.18));
  parts.push(makePart(new THREE.BoxGeometry(3.4, 3.2, 4.0), PALE, 6.2, 30.0, 15.8));
  // Floating glowing crimson-lime blood orb above outstretched palm!
  parts.push(makePart(new THREE.OctahedronGeometry(4.8, 1), CRIMSON_BRIGHT, 5.8, 32.8, 19.6));
  parts.push(makePart(new THREE.TorusGeometry(6.2, 1.15, 5, 10), LIME_GLOW, 5.8, 32.8, 19.6, Math.PI * 0.35, 0.4));

  return mergeAndDispose(parts);
}

/**
 * 5. 3D Tomb Sentinel (`shielder`, ~48u tall, facing +Z, feet at y = 0).
 * Armored skeleton holding a wide neon-green runic coffin shield forward + iron spear.
 */
function buildTombSentinelGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const STEEL = 0x455b6b;
  const STEEL_DARK = 0x2c3b47;
  const BONE = 0xcfc9ba;
  const NEON_GREEN = 0xb8ff00;
  const SHIELD_SLAB = 0x20382e;
  const SPEAR_WOOD = 0x4d3a2c;
  const SPEAR_TIP = 0x99b3c4;

  // Armored legs (y = 0..16)
  parts.push(makePart(new THREE.BoxGeometry(5.6, 15.5, 6.0), STEEL_DARK, -5.2, 7.75, -0.6));
  parts.push(makePart(new THREE.BoxGeometry(5.6, 15.5, 6.0), STEEL_DARK, 5.2, 7.75, 0.8));

  // Skeleton ribcage & tomb armor chestplate (y = 16..35)
  parts.push(makePart(new THREE.BoxGeometry(16.0, 17.5, 10.5), STEEL, 0, 25.0, -0.2));
  parts.push(makePart(new THREE.BoxGeometry(10.5, 11.5, 3.0), BONE, 0, 25.8, 5.0));
  parts.push(makePart(new THREE.BoxGeometry(17.5, 3.2, 11.2), STEEL_DARK, 0, 17.2, -0.2));
  // Shoulders
  parts.push(makePart(new THREE.BoxGeometry(7.2, 6.5, 8.2), STEEL, -10.8, 32.5, 0));
  parts.push(makePart(new THREE.BoxGeometry(7.2, 6.5, 8.2), STEEL, 10.8, 32.5, 0));

  // Helmeted skull (y = 35..47.5)
  parts.push(makePart(new THREE.BoxGeometry(9.6, 9.6, 9.6), BONE, 0, 39.5, 0.6));
  parts.push(makePart(new THREE.BoxGeometry(10.8, 5.0, 10.8), STEEL, 0, 43.4, 0.5));
  parts.push(makePart(new THREE.BoxGeometry(3.0, 5.2, 11.4), NEON_GREEN, 0, 46.2, 0.2));
  parts.push(makePart(new THREE.BoxGeometry(2.3, 1.7, 1.4), NEON_GREEN, -2.1, 39.8, 5.5));
  parts.push(makePart(new THREE.BoxGeometry(2.3, 1.7, 1.4), NEON_GREEN, 2.1, 39.8, 5.5));

  // WIDE NEON-GREEN RUNIC COFFIN SHIELD held squarely forward (+Z)!
  parts.push(makePart(new THREE.BoxGeometry(22.0, 31.0, 3.6), SHIELD_SLAB, -3.5, 22.0, 12.2));
  // Heavy iron coffin frame top/bottom/sides
  parts.push(makePart(new THREE.BoxGeometry(23.6, 3.0, 4.4), STEEL_DARK, -3.5, 36.8, 12.2));
  parts.push(makePart(new THREE.BoxGeometry(23.6, 3.0, 4.4), STEEL_DARK, -3.5, 7.2, 12.2));
  parts.push(makePart(new THREE.BoxGeometry(3.0, 31.6, 4.4), STEEL_DARK, -14.2, 22.0, 12.2));
  parts.push(makePart(new THREE.BoxGeometry(3.0, 31.6, 4.4), STEEL_DARK, 7.2, 22.0, 12.2));
  // Blazing neon-green runic emblem on front face of shield!
  parts.push(makePart(new THREE.BoxGeometry(4.2, 21.5, 1.8), NEON_GREEN, -3.5, 22.0, 14.3));
  parts.push(makePart(new THREE.BoxGeometry(13.5, 3.8, 1.8), NEON_GREEN, -3.5, 26.8, 14.3));
  parts.push(makePart(new THREE.BoxGeometry(9.5, 3.2, 1.8), NEON_GREEN, -3.5, 15.8, 14.3));

  // Right arm holding long iron Tomb Spear thrust forward (+Z)
  parts.push(makePart(new THREE.BoxGeometry(4.8, 4.8, 12.5), STEEL_DARK, 11.4, 24.8, 5.8));
  parts.push(makePart(new THREE.CylinderGeometry(1.3, 1.3, 38, 6), SPEAR_WOOD, 12.6, 24.5, 11.5, Math.PI * 0.5));
  parts.push(makePart(new THREE.ConeGeometry(3.0, 11.5, 4), SPEAR_TIP, 12.6, 24.5, 33.5, Math.PI * 0.5));

  return mergeAndDispose(parts);
}

/**
 * 6. 3D Plague Abomination (`splitter`, ~48u tall wide hulk, facing +Z, feet at y = 0).
 * Wide bloated olive-ochre hulk with glowing magenta-pink belly fissure & pustules.
 */
function buildPlagueAbominationGeometry(): THREE.BufferGeometry {
  const parts: ColoredPart[] = [];
  const FLESH = 0x647548;
  const FLESH_DARK = 0x485734;
  const OCHRE = 0x8a8f49;
  const FISSURE = 0xff1e7a;
  const FISSURE_CORE = 0xff82bc;
  const PUSTULE = 0xffb703;
  const LOIN = 0x332b38;

  // Thick stumpy hulk legs (y = 0..14)
  parts.push(makePart(new THREE.BoxGeometry(8.5, 13.5, 8.5), FLESH_DARK, -8.5, 6.75, 0));
  parts.push(makePart(new THREE.BoxGeometry(8.5, 13.5, 8.5), FLESH_DARK, 8.5, 6.75, 0));
  parts.push(makePart(new THREE.BoxGeometry(24.0, 6.5, 17.5), LOIN, 0, 12.5, 0.5));

  // Massive wide bloated belly & hunched hulk upper body (y = 14..45)
  parts.push(makePart(new THREE.SphereGeometry(15.5, 10, 8), FLESH, 0, 26.5, 2.2, 0, 0, 0, 1.15, 0.96, 1.0));
  parts.push(makePart(new THREE.BoxGeometry(26.5, 14.0, 16.5), OCHRE, 0, 35.5, -0.5, 0.18));

  // GLOWING MAGENTA-PINK BELLY FISSURE splitting the bloated gut (+Z)!
  parts.push(makePart(new THREE.BoxGeometry(15.0, 7.2, 4.5), FISSURE, 0, 23.8, 15.6, 0.08, 0, 0.08));
  parts.push(makePart(new THREE.BoxGeometry(10.5, 3.6, 5.2), FISSURE_CORE, 0, 23.8, 16.4, 0.08, 0, 0.08));

  // Clustered glowing toxic pustules across belly, shoulders & back
  parts.push(makePart(new THREE.SphereGeometry(3.8, 7, 5), PUSTULE, -10.2, 39.2, 3.8));
  parts.push(makePart(new THREE.SphereGeometry(4.2, 7, 5), FISSURE, 11.0, 38.0, 2.2));
  parts.push(makePart(new THREE.SphereGeometry(3.2, 7, 5), PUSTULE, 9.2, 31.2, 12.2));
  parts.push(makePart(new THREE.SphereGeometry(3.0, 7, 5), FISSURE, -9.8, 29.8, 11.4));
  parts.push(makePart(new THREE.SphereGeometry(4.4, 7, 5), PUSTULE, -5.5, 42.8, -5.2));
  parts.push(makePart(new THREE.SphereGeometry(3.8, 7, 5), FISSURE, 6.4, 41.2, -6.0));

  // Sunken gnarled head between bloated shoulders (top at ~47.5u)
  parts.push(makePart(new THREE.BoxGeometry(9.2, 8.4, 9.0), FLESH_DARK, 0, 42.5, 6.2, 0.14));
  parts.push(makePart(new THREE.BoxGeometry(2.3, 1.8, 1.5), FISSURE_CORE, -2.2, 43.2, 10.6));
  parts.push(makePart(new THREE.BoxGeometry(2.3, 1.8, 1.5), FISSURE_CORE, 2.2, 43.2, 10.6));

  // Heavy dangling club-like arms
  parts.push(makePart(new THREE.BoxGeometry(7.8, 21.0, 8.2), FLESH, -17.5, 25.0, 3.8, -0.25, 0, 0.14));
  parts.push(makePart(new THREE.BoxGeometry(7.8, 21.0, 8.2), FLESH, 17.5, 25.0, 3.8, -0.25, 0, -0.14));

  return mergeAndDispose(parts);
}

/**
 * High-throughput zero-GC Three.js InstancedMesh horde renderer for HEXVAULT (`v0.7.0-3d`).
 *
 * Renders 6 distinct Spider-Verse cel-shaded 3D Undead roles (`swarmer`, `mini_swarmer`,
 * `charger`, `sniper`, `shielder`, `splitter`) with crisp BackSide `#0B0A14` ink outlines,
 * pure `#F8F7FF` hit-flash instances, grounded shadows, Elite golden floor rings, Fragile
 * violet floor diamonds, and fusing Splitter detonation swells in ~12–16 total draw calls.
 */
export class EnemyInstanced3D {
  private readonly scene: THREE.Scene;
  private readonly group = new THREE.Group();
  private readonly pools = new Map<VisualEnemyRole, RoleInstancedPool>();

  // Shared floor overlay InstancedMeshes
  private readonly shadowGeom: THREE.BufferGeometry;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly shadowInstanced: THREE.InstancedMesh;
  private readonly maxShadows: number;

  private readonly eliteRingGeom: THREE.BufferGeometry;
  private readonly eliteRingMat: THREE.MeshBasicMaterial;
  private readonly eliteRingInstanced: THREE.InstancedMesh;
  private readonly maxEliteRings = 96;

  private readonly fragileDiamondGeom: THREE.BufferGeometry;
  private readonly fragileDiamondMat: THREE.MeshBasicMaterial;
  private readonly fragileDiamondInstanced: THREE.InstancedMesh;
  private readonly maxFragileDiamonds = 512;

  private readonly fuseRingGeom: THREE.BufferGeometry;
  private readonly fuseRingMat: THREE.MeshBasicMaterial;
  private readonly fuseRingInstanced: THREE.InstancedMesh;
  private readonly maxFuseRings = 128;

  // Zero-GC transform & color scratchpads
  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyScale = new THREE.Vector3();
  private readonly dummyEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyMat = new THREE.Matrix4();
  private readonly dummyColor = new THREE.Color();

  // Smooth 360° yaw tracking per active enemy ID (bounded & pruned on reset)
  private readonly yawCache = new Map<number, number>();
  private readonly aliveIds = new Set<number>();
  private pruneCounter = 0;

  constructor(scene: THREE.Scene, maxPerRole = 600) {
    this.scene = scene;
    this.group.name = 'EnemyInstanced3D';
    this.scene.add(this.group);

    const outlineMat = getOutlineMaterial();
    const flashMat = getFlashMaterial();
    const initColor = new THREE.Color(0xffffff);

    const specs: Record<
      VisualEnemyRole,
      {
        build: () => THREE.BufferGeometry;
        centerY: number;
        outlinePush: number;
        walkBobAmp: number;
        walkBobFreq: number;
        waddleAmp: number;
        shadowR: number;
      }
    > = {
      swarmer: {
        build: buildRotZombieGeometry,
        centerY: 20,
        outlinePush: 1.15,
        walkBobAmp: 2.2,
        walkBobFreq: 9.5,
        waddleAmp: 0.13,
        shadowR: 15,
      },
      mini_swarmer: {
        build: buildCryptGhoulGeometry,
        centerY: 11,
        outlinePush: 0.95,
        walkBobAmp: 2.5,
        walkBobFreq: 13.5,
        waddleAmp: 0.16,
        shadowR: 12,
      },
      charger: {
        build: buildUndeadKnightGeometry,
        centerY: 25,
        outlinePush: 1.3,
        walkBobAmp: 2.4,
        walkBobFreq: 8.5,
        waddleAmp: 0.09,
        shadowR: 21,
      },
      sniper: {
        build: buildBloodVampireGeometry,
        centerY: 23,
        outlinePush: 1.15,
        walkBobAmp: 1.8,
        walkBobFreq: 6.2,
        waddleAmp: 0.05,
        shadowR: 16,
      },
      shielder: {
        build: buildTombSentinelGeometry,
        centerY: 24,
        outlinePush: 1.25,
        walkBobAmp: 1.6,
        walkBobFreq: 7.2,
        waddleAmp: 0.07,
        shadowR: 22,
      },
      splitter: {
        build: buildPlagueAbominationGeometry,
        centerY: 24,
        outlinePush: 1.35,
        walkBobAmp: 2.6,
        walkBobFreq: 7.8,
        waddleAmp: 0.14,
        shadowR: 23,
      },
    };

    for (let i = 0; i < ALL_VISUAL_ROLES.length; i++) {
      const role = ALL_VISUAL_ROLES[i]!;
      const spec = specs[role];
      const bodyGeom = spec.build();
      bodyGeom.computeBoundingSphere();
      const outlineGeom = createOutlineGeometry(bodyGeom, spec.outlinePush, spec.centerY);

      const bodyMat = createToonMaterial(0xffffff, { vertexColors: true });

      const bodyInstanced = new THREE.InstancedMesh(bodyGeom, bodyMat, maxPerRole);
      bodyInstanced.frustumCulled = false;
      bodyInstanced.count = 0;
      bodyInstanced.name = `enemies_${role}_body`;
      for (let k = 0; k < maxPerRole; k++) {
        bodyInstanced.setColorAt(k, initColor);
      }
      if (bodyInstanced.instanceColor) {
        bodyInstanced.instanceColor.needsUpdate = true;
      }

      const outlineInstanced = new THREE.InstancedMesh(outlineGeom, outlineMat, maxPerRole);
      outlineInstanced.frustumCulled = false;
      outlineInstanced.count = 0;
      outlineInstanced.name = `enemies_${role}_outline`;

      const flashMaxCount = Math.min(maxPerRole, 256);
      const flashInstanced = new THREE.InstancedMesh(bodyGeom, flashMat, flashMaxCount);
      flashInstanced.frustumCulled = false;
      flashInstanced.count = 0;
      flashInstanced.visible = false;
      flashInstanced.name = `enemies_${role}_flash`;

      this.group.add(bodyInstanced);
      this.group.add(outlineInstanced);
      this.group.add(flashInstanced);

      this.pools.set(role, {
        role,
        maxCount: maxPerRole,
        flashMaxCount,
        bodyGeom,
        outlineGeom,
        bodyMat,
        bodyInstanced,
        outlineInstanced,
        flashInstanced,
        centerY: spec.centerY,
        walkBobAmp: spec.walkBobAmp,
        walkBobFreq: spec.walkBobFreq,
        waddleAmp: spec.waddleAmp,
        baseShadowRadius: spec.shadowR,
        bodyCount: 0,
        outlineCount: 0,
        flashCount: 0,
      });
    }

    // Shared flat ground shadow circles at y = 0.08
    this.maxShadows = Math.max(900, maxPerRole * 3);
    this.shadowGeom = new THREE.CircleGeometry(1, 14);
    this.shadowGeom.rotateX(-Math.PI / 2);
    this.shadowMat = new THREE.MeshBasicMaterial({
      color: 0x060a08,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    this.shadowInstanced = new THREE.InstancedMesh(this.shadowGeom, this.shadowMat, this.maxShadows);
    this.shadowInstanced.frustumCulled = false;
    this.shadowInstanced.count = 0;
    this.shadowInstanced.renderOrder = 2;
    this.group.add(this.shadowInstanced);

    // Golden Elite / Mid-Boss base ring at y = 0.16
    this.eliteRingGeom = new THREE.RingGeometry(0.76, 1.0, 24);
    this.eliteRingGeom.rotateX(-Math.PI / 2);
    this.eliteRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe600,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.eliteRingInstanced = new THREE.InstancedMesh(
      this.eliteRingGeom,
      this.eliteRingMat,
      this.maxEliteRings,
    );
    this.eliteRingInstanced.frustumCulled = false;
    this.eliteRingInstanced.count = 0;
    this.eliteRingInstanced.renderOrder = 3;
    this.group.add(this.eliteRingInstanced);

    // Violet Fragile floor diamond ring (`e.fragileTimer > 0`) at y = 0.22
    this.fragileDiamondGeom = new THREE.RingGeometry(0.72, 1.0, 4);
    this.fragileDiamondGeom.rotateX(-Math.PI / 2);
    this.fragileDiamondMat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.fragileDiamondInstanced = new THREE.InstancedMesh(
      this.fragileDiamondGeom,
      this.fragileDiamondMat,
      this.maxFragileDiamonds,
    );
    this.fragileDiamondInstanced.frustumCulled = false;
    this.fragileDiamondInstanced.count = 0;
    this.fragileDiamondInstanced.renderOrder = 4;
    this.group.add(this.fragileDiamondInstanced);

    // Pulsing orange-crimson Splitter Fuse warning ring at y = 0.20
    this.fuseRingGeom = new THREE.RingGeometry(0.84, 1.0, 24);
    this.fuseRingGeom.rotateX(-Math.PI / 2);
    this.fuseRingMat = new THREE.MeshBasicMaterial({
      color: 0xff5e00,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.fuseRingInstanced = new THREE.InstancedMesh(
      this.fuseRingGeom,
      this.fuseRingMat,
      this.maxFuseRings,
    );
    this.fuseRingInstanced.frustumCulled = false;
    this.fuseRingInstanced.count = 0;
    this.fuseRingInstanced.renderOrder = 4;
    this.group.add(this.fuseRingInstanced);
  }

  private resolveVisualRole(e: EnemyState): VisualEnemyRole {
    if (e.defId === 'mini_swarmer') return 'mini_swarmer';
    switch (e.role) {
      case 'charger':
        return 'charger';
      case 'sniper':
        return 'sniper';
      case 'shielder':
        return 'shielder';
      case 'splitter':
        return 'splitter';
      default:
        return 'swarmer';
    }
  }

  private computeSmoothYaw(
    e: EnemyState,
    wx: number,
    wy: number,
    playerX: number,
    playerY: number,
  ): number {
    let targetYaw: number;
    if (e.role === 'shielder') {
      // Align shielder mesh cleanly with its 120-degree frontal shield arc angle
      targetYaw = Math.PI * 0.5 - e.shieldArcAngle;
    } else {
      const speedSq = e.vx * e.vx + e.vy * e.vy;
      if (speedSq > 25) {
        targetYaw = Math.atan2(e.vx, e.vy);
      } else {
        targetYaw = Math.atan2(playerX - wx, playerY - wy);
      }
    }

    const prev = this.yawCache.get(e.id);
    if (prev === undefined) {
      this.yawCache.set(e.id, targetYaw);
      return targetYaw;
    }

    let delta = targetYaw - prev;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    const next = prev + delta * 0.28;
    this.yawCache.set(e.id, next);
    return next;
  }

  update(world: ISimWorld, alpha: number, elapsedSec: number, reducedFlash = false): void {
    // Reset per-frame instance counters
    for (let i = 0; i < ALL_VISUAL_ROLES.length; i++) {
      const pool = this.pools.get(ALL_VISUAL_ROLES[i]!)!;
      pool.bodyCount = 0;
      pool.outlineCount = 0;
      pool.flashCount = 0;
    }

    let shadowCount = 0;
    let eliteCount = 0;
    let fragileCount = 0;
    let fuseCount = 0;

    const enemies = world.enemies;
    const player = world.player;
    const pwx = player.prevX + (player.x - player.prevX) * alpha;
    const pwy = player.prevY + (player.y - player.prevY) * alpha;

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i]!;
      if (!e.active || e.role === 'boss') continue;

      const visRole = this.resolveVisualRole(e);
      const pool = this.pools.get(visRole);
      if (!pool) continue;

      const wx = e.prevX + (e.x - e.prevX) * alpha;
      const wy = e.prevY + (e.y - e.prevY) * alpha;
      const yaw = this.computeSmoothYaw(e, wx, wy, pwx, pwy);

      // Rhythmic per-enemy walk bob & lateral waddle
      const phaseOffset = (e.id * 1.6180339) % (Math.PI * 2);
      const speedMag = Math.hypot(e.vx, e.vy);
      const moveRatio = Math.min(1.25, speedMag / Math.max(20, e.speed));
      const walkPhase = elapsedSec * pool.walkBobFreq + phaseOffset;
      const bobY = Math.abs(Math.sin(walkPhase)) * pool.walkBobAmp * (0.25 + 0.75 * moveRatio);
      const waddleRoll = Math.sin(walkPhase) * pool.waddleAmp * (0.2 + 0.8 * moveRatio);

      // Role combat stance pitch
      let pitchX = 0;
      if (e.role === 'charger') {
        if (e.state === 'charge') pitchX = 0.24;
        else if (e.state === 'windup') pitchX = -0.16;
      } else if (e.role === 'sniper' && e.state === 'windup') {
        pitchX = -0.1;
      }

      // Base scale + Elite 1.38x + Squash-on-hit + Fusing Splitter swell!
      let baseScale = e.isElite ? 1.38 : 1.0;
      const isFusing = e.role === 'splitter' && e.state === 'fuse';
      let fuseThrob = 0;
      if (isFusing) {
        const fuseFrac = Math.max(0, Math.min(1, 1 - e.stateTimer / 1.1));
        fuseThrob = 0.5 + 0.5 * Math.sin(elapsedSec * 28);
        baseScale *= 1.0 + fuseFrac * 0.36 + fuseThrob * 0.12;
      }

      const sqX = Math.max(0.72, Math.min(1.36, e.squashX || 1));
      const sqY = Math.max(0.72, Math.min(1.36, e.squashY || 1));
      const scaleX = baseScale * sqX;
      const scaleY = baseScale * sqY;
      const scaleZ = baseScale * sqX;

      this.dummyPos.set(wx, bobY, wy);
      this.dummyEuler.set(pitchX, yaw, waddleRoll);
      this.dummyQuat.setFromEuler(this.dummyEuler);
      this.dummyScale.set(scaleX, scaleY, scaleZ);
      this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);

      const isFlashing = !reducedFlash && e.hitFlashTimer > 0;
      if (isFlashing && pool.flashCount < pool.flashMaxCount) {
        pool.flashInstanced.setMatrixAt(pool.flashCount++, this.dummyMat);
      } else if (pool.bodyCount < pool.maxCount) {
        const idx = pool.bodyCount++;
        pool.bodyInstanced.setMatrixAt(idx, this.dummyMat);

        // Instance color tinting (neutral white preserves exact vertex colors!)
        if (isFlashing) {
          this.dummyColor.setHex(0xf8f7ff);
        } else if (isFusing) {
          this.dummyColor.setRGB(
            1.65 + fuseThrob * 0.65,
            0.95 + fuseThrob * 0.55,
            0.55 + fuseThrob * 0.5,
          );
        } else if (e.slowTimer > 0) {
          this.dummyColor.setRGB(0.76, 0.94, 1.15);
        } else if (e.bleedTimer > 0) {
          this.dummyColor.setRGB(1.14, 0.84, 0.86);
        } else if (e.isElite) {
          this.dummyColor.setRGB(1.12, 1.06, 0.92);
        } else {
          this.dummyColor.setRGB(1, 1, 1);
        }
        pool.bodyInstanced.setColorAt(idx, this.dummyColor);
      }

      if (pool.outlineCount < pool.maxCount) {
        pool.outlineInstanced.setMatrixAt(pool.outlineCount++, this.dummyMat);
      }

      // Ground contact shadow at y = 0.08
      if (shadowCount < this.maxShadows) {
        const shR = pool.baseShadowRadius * baseScale * (1 - bobY * 0.015);
        this.dummyPos.set(wx, 0.08, wy);
        this.dummyQuat.identity();
        this.dummyScale.set(shR, 1, shR);
        this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
        this.shadowInstanced.setMatrixAt(shadowCount++, this.dummyMat);
      }

      // Golden Elite / Mid-Boss floor ring at y = 0.16
      if (e.isElite && eliteCount < this.maxEliteRings) {
        const pulse = 1 + 0.06 * Math.sin(elapsedSec * 6 + phaseOffset);
        const r = (e.radius * 1.38 + 6) * pulse;
        this.dummyPos.set(wx, 0.16, wy);
        this.dummyEuler.set(0, elapsedSec * 1.4, 0);
        this.dummyQuat.setFromEuler(this.dummyEuler);
        this.dummyScale.set(r, 1, r);
        this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
        this.eliteRingInstanced.setMatrixAt(eliteCount++, this.dummyMat);
      }

      // Violet Fragile floor diamond (`e.fragileTimer > 0`) at y = 0.22
      if (e.fragileTimer > 0 && fragileCount < this.maxFragileDiamonds) {
        const r = e.radius * (e.isElite ? 1.52 : 1.32) + 4;
        this.dummyPos.set(wx, 0.22, wy);
        this.dummyEuler.set(0, elapsedSec * 2.4 + phaseOffset, 0);
        this.dummyQuat.setFromEuler(this.dummyEuler);
        this.dummyScale.set(r, 1, r);
        this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
        this.fragileDiamondInstanced.setMatrixAt(fragileCount++, this.dummyMat);
      }

      // Fusing Splitter blast warning ring at y = 0.20
      if (isFusing && fuseCount < this.maxFuseRings) {
        const blastR = 130 * (0.94 + 0.08 * fuseThrob);
        this.dummyPos.set(wx, 0.2, wy);
        this.dummyQuat.identity();
        this.dummyScale.set(blastR, 1, blastR);
        this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
        this.fuseRingInstanced.setMatrixAt(fuseCount++, this.dummyMat);
      }
    }

    // Commit per-role instance buffers
    for (let i = 0; i < ALL_VISUAL_ROLES.length; i++) {
      const pool = this.pools.get(ALL_VISUAL_ROLES[i]!)!;

      pool.bodyInstanced.count = pool.bodyCount;
      pool.bodyInstanced.visible = pool.bodyCount > 0;
      if (pool.bodyCount > 0) {
        pool.bodyInstanced.instanceMatrix.needsUpdate = true;
        if (pool.bodyInstanced.instanceColor) {
          pool.bodyInstanced.instanceColor.needsUpdate = true;
        }
      }

      pool.outlineInstanced.count = pool.outlineCount;
      pool.outlineInstanced.visible = pool.outlineCount > 0;
      if (pool.outlineCount > 0) {
        pool.outlineInstanced.instanceMatrix.needsUpdate = true;
      }

      pool.flashInstanced.count = pool.flashCount;
      pool.flashInstanced.visible = pool.flashCount > 0;
      if (pool.flashCount > 0) {
        pool.flashInstanced.instanceMatrix.needsUpdate = true;
      }
    }

    // Commit shared floor overlay buffers
    this.shadowInstanced.count = shadowCount;
    this.shadowInstanced.visible = shadowCount > 0;
    if (shadowCount > 0) this.shadowInstanced.instanceMatrix.needsUpdate = true;

    this.eliteRingInstanced.count = eliteCount;
    this.eliteRingInstanced.visible = eliteCount > 0;
    if (eliteCount > 0) this.eliteRingInstanced.instanceMatrix.needsUpdate = true;

    this.fragileDiamondInstanced.count = fragileCount;
    this.fragileDiamondInstanced.visible = fragileCount > 0;
    if (fragileCount > 0) this.fragileDiamondInstanced.instanceMatrix.needsUpdate = true;

    this.fuseRingInstanced.count = fuseCount;
    this.fuseRingInstanced.visible = fuseCount > 0;
    if (fuseCount > 0) this.fuseRingInstanced.instanceMatrix.needsUpdate = true;

    // Periodic yaw cache prune if long run accumulated stale IDs (zero-GC reusable Set)
    this.pruneCounter++;
    if (this.pruneCounter >= 240 && this.yawCache.size > 1200) {
      this.pruneCounter = 0;
      this.aliveIds.clear();
      for (let i = 0; i < enemies.length; i++) {
        if (enemies[i]!.active) this.aliveIds.add(enemies[i]!.id);
      }
      for (const id of this.yawCache.keys()) {
        if (!this.aliveIds.has(id)) this.yawCache.delete(id);
      }
      this.aliveIds.clear();
    }
  }

  reset(): void {
    this.yawCache.clear();
    this.aliveIds.clear();
    this.pruneCounter = 0;
    for (let i = 0; i < ALL_VISUAL_ROLES.length; i++) {
      const pool = this.pools.get(ALL_VISUAL_ROLES[i]!)!;
      pool.bodyCount = 0;
      pool.outlineCount = 0;
      pool.flashCount = 0;
      pool.bodyInstanced.count = 0;
      pool.bodyInstanced.visible = false;
      pool.outlineInstanced.count = 0;
      pool.outlineInstanced.visible = false;
      pool.flashInstanced.count = 0;
      pool.flashInstanced.visible = false;
    }
    this.shadowInstanced.count = 0;
    this.shadowInstanced.visible = false;
    this.eliteRingInstanced.count = 0;
    this.eliteRingInstanced.visible = false;
    this.fragileDiamondInstanced.count = 0;
    this.fragileDiamondInstanced.visible = false;
    this.fuseRingInstanced.count = 0;
    this.fuseRingInstanced.visible = false;
  }

  dispose(): void {
    this.reset();
    for (let i = 0; i < ALL_VISUAL_ROLES.length; i++) {
      const pool = this.pools.get(ALL_VISUAL_ROLES[i]!)!;
      pool.bodyGeom.dispose();
      pool.outlineGeom.dispose();
      pool.bodyMat.dispose();
      pool.bodyInstanced.dispose();
      pool.outlineInstanced.dispose();
      pool.flashInstanced.dispose();
    }
    this.pools.clear();

    this.shadowGeom.dispose();
    this.shadowMat.dispose();
    this.shadowInstanced.dispose();

    this.eliteRingGeom.dispose();
    this.eliteRingMat.dispose();
    this.eliteRingInstanced.dispose();

    this.fragileDiamondGeom.dispose();
    this.fragileDiamondMat.dispose();
    this.fragileDiamondInstanced.dispose();

    this.fuseRingGeom.dispose();
    this.fuseRingMat.dispose();
    this.fuseRingInstanced.dispose();

    this.scene.remove(this.group);
  }
}
