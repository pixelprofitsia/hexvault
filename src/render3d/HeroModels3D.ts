import * as THREE from 'three';
import {
  buildMergedPartMesh,
  composePartMatrix,
  createContactShadow,
  createRigFlashController,
  createToonMaterial,
  disposeObject3DTree,
  type ColoredPart,
} from './ToonMaterials';

/**
 * Heroic cel-shaded 3D rigs for HEXVAULT:
 * - Hornless White Plate Knight (~46u tall, +Z forward, feet y = 0)
 * - Silver Archer (~45u tall, +Z forward, feet y = 0)
 * - White Armored Warhorse (~46u shoulder, ~62u mounted rider, +Z forward, hooves y = 0)
 */

export interface HeroRig3D {
  root: THREE.Group;
  setPose(opts: {
    speedRatio: number;
    elapsedSec: number;
    isDashing: boolean;
    attackSwing01: number;
    hitFlash: boolean;
    isMounted: boolean;
    mountTimer: number;
  }): void;
  dispose(): void;
}

export interface WarhorseRig3D {
  root: THREE.Group;
  setGallop(speedRatio: number, elapsedSec: number, hitFlash: boolean): void;
  dispose(): void;
}

// Shared Spider-Verse Medieval Palette
const PAL = {
  whitePlate: 0xf1f4fa,
  silverPlate: 0xd0dbea,
  steelMid: 0x9aa9be,
  darkMail: 0x262d3d,
  leatherDark: 0x2a242c,
  gold: 0xf5b82e,
  goldBright: 0xfcd34d,
  cobalt: 0x2458c9,
  cyanGlow: 0x00f0ff,
  capeIvory: 0xe8ecfa,
  capeShadow: 0x333b59,
  emeraldDark: 0x155b43,
  emeraldMid: 0x1f7a5a,
  emeraldGlow: 0x34d399,
  horseWhite: 0xf5f7fc,
  horseShade: 0xdbe3f0,
  horseHoof: 0x232734,
  saddleLeather: 0x4b2e26,
  shadowFace: 0x151824,
} as const;

/**
 * Helper to create a 3-segment articulated billowing comic cape pivoted at the shoulders.
 */
function buildCapeChain(
  outerColor: number,
  innerColor: number,
  trimColor: number,
  widthTop: number,
  widthBot: number,
  segLen: number,
): {
  upper: THREE.Group;
  mid: THREE.Group;
  lower: THREE.Group;
} {
  const makeSegment = (wTop: number, wBot: number, len: number, hasTrim: boolean): THREE.Mesh => {
    const wAvg = (wTop + wBot) * 0.5;
    const parts: ColoredPart[] = [
      // Outer cape face (+Z is forward, so outer back face sits toward -Z)
      {
        geometry: new THREE.BoxGeometry(wAvg, len, 0.75),
        color: outerColor,
        matrix: composePartMatrix(0, -len * 0.5, -0.35),
      },
      // Inner lining face
      {
        geometry: new THREE.BoxGeometry(wAvg * 0.94, len * 0.96, 0.45),
        color: innerColor,
        matrix: composePartMatrix(0, -len * 0.5, 0.2),
      },
    ];
    if (hasTrim) {
      parts.push({
        geometry: new THREE.BoxGeometry(wBot * 1.02, 2.0, 1.05),
        color: trimColor,
        matrix: composePartMatrix(0, -len + 0.9, -0.25),
      });
    }
    return buildMergedPartMesh(parts, 1.08);
  };

  const w1 = widthTop + (widthBot - widthTop) * 0.35;
  const w2 = widthTop + (widthBot - widthTop) * 0.7;

  const upper = new THREE.Group();
  upper.add(makeSegment(widthTop, w1, segLen, false));

  const mid = new THREE.Group();
  mid.position.set(0, -segLen + 0.6, 0);
  mid.add(makeSegment(w1, w2, segLen, false));
  upper.add(mid);

  const lower = new THREE.Group();
  lower.position.set(0, -segLen + 0.6, 0);
  lower.add(makeSegment(w2, widthBot, segLen * 1.05, true));
  mid.add(lower);

  return { upper, mid, lower };
}

/**
 * Builds the Knight's Hornless White Steel Armet Head (~10.5u tall, pivoted at base of neck).
 * Strictly ZERO horns — smooth rounded white steel dome + swept center comb + cyan visor slit.
 */
function buildKnightHead(): THREE.Group {
  const head = new THREE.Group();

  const helmetParts: ColoredPart[] = [
    // Smooth rounded armet cranium dome (hornless!)
    {
      geometry: new THREE.SphereGeometry(5.2, 12, 10),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, 5.0, -0.2, 0, 0, 0, 0.98, 1.04, 1.08),
    },
    // Subtle swept steel center comb / crest along top (front-to-back, ZERO horns)
    {
      geometry: new THREE.BoxGeometry(1.5, 2.4, 8.2),
      color: PAL.silverPlate,
      matrix: composePartMatrix(0, 9.5, -0.8, -0.18, 0, 0),
    },
    // Gold brow fillet band
    {
      geometry: new THREE.CylinderGeometry(5.35, 5.2, 1.1, 12),
      color: PAL.gold,
      matrix: composePartMatrix(0, 6.4, 0.0),
    },
    // Sculpted pointed armet visor / chin bevor prow
    {
      geometry: new THREE.ConeGeometry(4.6, 6.8, 6),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, 2.8, 2.6, Math.PI * 0.48, 0, 0, 0.95, 1.0, 0.88),
    },
    // Armored chin guard / neck mail
    {
      geometry: new THREE.CylinderGeometry(4.1, 4.6, 3.6, 10),
      color: PAL.darkMail,
      matrix: composePartMatrix(0, 1.2, -0.1),
    },
    // Cheek plates
    {
      geometry: new THREE.BoxGeometry(8.6, 4.4, 5.2),
      color: PAL.silverPlate,
      matrix: composePartMatrix(0, 2.8, 0.8),
    },
  ];
  head.add(buildMergedPartMesh(helmetParts, 1.08));

  // Glowing Cyan Visor Slit (separate emissive mesh so facing reads sharply from 360°)
  const visorMat = createToonMaterial(PAL.cyanGlow, {
    emissive: PAL.cyanGlow,
    emissiveIntensity: 2.1,
  });
  const visorGeom = new THREE.BoxGeometry(6.8, 1.35, 2.2);
  const visorMesh = new THREE.Mesh(visorGeom, visorMat);
  visorMesh.position.set(0, 4.8, 4.85);
  visorMesh.userData.noFlash = true;
  head.add(visorMesh);

  return head;
}

/**
 * Builds the Knight's gleaming Fluted White-Gold Greatsword (~43u long, grip at origin, blade +Y).
 */
function buildKnightGreatsword(): THREE.Group {
  const sword = new THREE.Group();
  const parts: ColoredPart[] = [
    // Pommel crystal + cap
    {
      geometry: new THREE.OctahedronGeometry(2.1, 0),
      color: PAL.goldBright,
      matrix: composePartMatrix(0, -5.8, 0),
    },
    // Leather-wrapped two-handed grip
    {
      geometry: new THREE.CylinderGeometry(1.1, 1.2, 7.6, 8),
      color: PAL.leatherDark,
      matrix: composePartMatrix(0, -1.6, 0),
    },
    // Wide winged burnished-gold crossguard
    {
      geometry: new THREE.BoxGeometry(13.8, 2.4, 3.2),
      color: PAL.gold,
      matrix: composePartMatrix(0, 2.6, 0),
    },
    // Crossguard central diamond medallion
    {
      geometry: new THREE.OctahedronGeometry(2.2, 0),
      color: PAL.cobalt,
      matrix: composePartMatrix(0, 2.6, 0, 0, 0, 0, 1.0, 1.0, 0.85),
    },
    // Broad fluted white-steel blade body
    {
      geometry: new THREE.BoxGeometry(5.2, 26.0, 1.5),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, 16.5, 0),
    },
    // Beveled silver cutting edges (slightly wider & thinner)
    {
      geometry: new THREE.BoxGeometry(6.2, 24.5, 0.85),
      color: PAL.silverPlate,
      matrix: composePartMatrix(0, 16.2, 0),
    },
    // Gold central fuller ridge
    {
      geometry: new THREE.BoxGeometry(1.4, 21.0, 1.85),
      color: PAL.gold,
      matrix: composePartMatrix(0, 14.2, 0),
    },
    // Tapered spear-point blade tip
    {
      geometry: new THREE.ConeGeometry(3.1, 9.2, 4),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, 34.0, 0, 0, Math.PI * 0.25, 0, 1.15, 1.0, 0.36),
    },
  ];
  const mesh = buildMergedPartMesh(parts, 1.07, {
    emissive: 0x1e2c44,
    emissiveIntensity: 0.28,
  });
  sword.add(mesh);
  return sword;
}

/**
 * Builds the Knight's bold White Chevron Heater Shield (~19u tall × 14u wide, facing +Z).
 */
function buildKnightShield(): THREE.Group {
  const shield = new THREE.Group();
  const parts: ColoredPart[] = [
    // Gold outer rim upper
    {
      geometry: new THREE.BoxGeometry(14.6, 11.4, 1.9),
      color: PAL.gold,
      matrix: composePartMatrix(0, 2.5, 0),
    },
    // Gold outer rim tapered kite tip
    {
      geometry: new THREE.ConeGeometry(8.2, 9.8, 4),
      color: PAL.gold,
      matrix: composePartMatrix(0, -7.8, 0, Math.PI, Math.PI * 0.25, 0, 1.24, 1.0, 0.22),
    },
    // Bright white face plate upper
    {
      geometry: new THREE.BoxGeometry(12.2, 9.6, 2.2),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, 2.5, 0.15),
    },
    // Bright white face plate lower
    {
      geometry: new THREE.ConeGeometry(6.8, 8.0, 4),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, -6.9, 0.15, Math.PI, Math.PI * 0.25, 0, 1.22, 1.0, 0.24),
    },
    // Bold Royal Cobalt Chevron arms (left & right angled bars)
    {
      geometry: new THREE.BoxGeometry(6.2, 2.4, 2.55),
      color: PAL.cobalt,
      matrix: composePartMatrix(-2.3, 1.8, 0.28, 0, 0, -0.52),
    },
    {
      geometry: new THREE.BoxGeometry(6.2, 2.4, 2.55),
      color: PAL.cobalt,
      matrix: composePartMatrix(2.3, 1.8, 0.28, 0, 0, 0.52),
    },
    // Gold central boss gem
    {
      geometry: new THREE.OctahedronGeometry(2.1, 0),
      color: PAL.goldBright,
      matrix: composePartMatrix(0, 4.2, 1.55, 0, 0, 0, 1.0, 1.0, 0.55),
    },
  ];
  shield.add(buildMergedPartMesh(parts, 1.07));
  return shield;
}

/**
 * Creates the articulated 3D Hornless White Plate Knight (~46u tall, facing +Z, feet y = 0).
 */
export function createKnightRig(): HeroRig3D {
  const root = new THREE.Group();
  root.name = 'HeroKnight3D';

  // Ground contact shadow
  root.add(createContactShadow(13, 13));

  // Main body pivot for stride bob & dash lean
  const body = new THREE.Group();
  root.add(body);

  // Articulated legs (hip pivot at y = 18.5; foot rests cleanly at y = 0)
  const buildLeg = (sideSign: 1 | -1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(sideSign * 4.4, 18.5, 0);
    const parts: ColoredPart[] = [
      // Armored thigh cuisse
      {
        geometry: new THREE.CylinderGeometry(3.2, 2.9, 7.6, 8),
        color: PAL.whitePlate,
        matrix: composePartMatrix(0, -3.5, 0),
      },
      // Dark mail knee joint
      {
        geometry: new THREE.SphereGeometry(2.7, 8, 6),
        color: PAL.darkMail,
        matrix: composePartMatrix(0, -7.4, 0),
      },
      // Sculpted knee poleyn + gold stud
      {
        geometry: new THREE.BoxGeometry(3.6, 3.2, 2.6),
        color: PAL.silverPlate,
        matrix: composePartMatrix(0, -7.3, 2.0),
      },
      {
        geometry: new THREE.BoxGeometry(1.4, 1.4, 1.0),
        color: PAL.gold,
        matrix: composePartMatrix(0, -7.3, 3.2),
      },
      // Fluted steel greave
      {
        geometry: new THREE.CylinderGeometry(2.9, 2.4, 8.2, 8),
        color: PAL.whitePlate,
        matrix: composePartMatrix(0, -11.6, 0),
      },
      // Heavy iron-white sabaton boot resting squarely at y = -18.5 (world y = 0)
      {
        geometry: new THREE.BoxGeometry(4.8, 3.6, 8.2),
        color: PAL.silverPlate,
        matrix: composePartMatrix(0, -16.7, 1.5),
      },
      // Gold toe trim
      {
        geometry: new THREE.BoxGeometry(4.6, 1.6, 2.2),
        color: PAL.gold,
        matrix: composePartMatrix(0, -17.5, 5.2),
      },
    ];
    leg.add(buildMergedPartMesh(parts, 1.08));
    return leg;
  };

  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);
  body.add(leftLeg, rightLeg);

  // Upper torso pivot at waist (y = 18.5)
  const torso = new THREE.Group();
  torso.position.set(0, 18.5, 0);
  body.add(torso);

  const torsoParts: ColoredPart[] = [
    // Pelvis dark mail core
    {
      geometry: new THREE.BoxGeometry(11.6, 4.6, 8.0),
      color: PAL.darkMail,
      matrix: composePartMatrix(0, 1.4, 0),
    },
    // Armored hip tassets (left & right)
    {
      geometry: new THREE.BoxGeometry(4.0, 5.8, 8.6),
      color: PAL.whitePlate,
      matrix: composePartMatrix(6.2, 0.4, 0, 0, 0, -0.18),
    },
    {
      geometry: new THREE.BoxGeometry(4.0, 5.8, 8.6),
      color: PAL.whitePlate,
      matrix: composePartMatrix(-6.2, 0.4, 0, 0, 0, 0.18),
    },
    // Gold-buckled war belt
    {
      geometry: new THREE.BoxGeometry(13.2, 2.4, 9.2),
      color: PAL.leatherDark,
      matrix: composePartMatrix(0, 3.8, 0),
    },
    {
      geometry: new THREE.BoxGeometry(3.4, 2.8, 1.6),
      color: PAL.gold,
      matrix: composePartMatrix(0, 3.8, 4.5),
    },
    // Front hanging ivory-cobalt tabard skirt
    {
      geometry: new THREE.BoxGeometry(6.4, 9.2, 1.2),
      color: PAL.capeIvory,
      matrix: composePartMatrix(0, -1.6, 4.6, -0.08, 0, 0),
    },
    {
      geometry: new THREE.BoxGeometry(2.6, 7.6, 1.45),
      color: PAL.cobalt,
      matrix: composePartMatrix(0, -1.4, 4.75, -0.08, 0, 0),
    },
    // Heroic V-tapered fluted white steel cuirass
    {
      geometry: new THREE.CylinderGeometry(8.4, 6.2, 12.2, 8),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, 10.6, 0, 0, Math.PI * 0.125, 0, 1.05, 1.0, 0.72),
    },
    // Sculpted breastplate center crest & gold pectoral trim
    {
      geometry: new THREE.BoxGeometry(12.2, 2.0, 8.8),
      color: PAL.gold,
      matrix: composePartMatrix(0, 14.2, 0.6),
    },
    {
      geometry: new THREE.OctahedronGeometry(2.4, 0),
      color: PAL.cobalt,
      matrix: composePartMatrix(0, 11.2, 5.7, 0, 0, 0, 0.95, 1.35, 0.55),
    },
    // High armored gorget collar
    {
      geometry: new THREE.CylinderGeometry(5.2, 6.2, 3.4, 10),
      color: PAL.silverPlate,
      matrix: composePartMatrix(0, 16.8, 0),
    },
    {
      geometry: new THREE.CylinderGeometry(5.5, 5.5, 0.9, 10),
      color: PAL.gold,
      matrix: composePartMatrix(0, 17.6, 0),
    },
  ];
  torso.add(buildMergedPartMesh(torsoParts, 1.07));

  // Head pivot at top of gorget (world y = 18.5 + 17.5 = 36.0 -> top of crest ~46.5!)
  const headPivot = buildKnightHead();
  headPivot.position.set(0, 17.4, 0.2);
  torso.add(headPivot);

  // Flowing Ivory-Gold Cape attached to upper back
  const cape = buildCapeChain(PAL.capeIvory, PAL.capeShadow, PAL.gold, 13.5, 19.0, 9.2);
  cape.upper.position.set(0, 15.8, -5.6);
  torso.add(cape.upper);

  // Character's RIGHT arm (-X): Sword arm + Fluted Pauldron + Big Greatsword
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(-10.4, 14.8, 0.4);
  torso.add(rightArmPivot);

  const buildArmMesh = (sideSign: 1 | -1): THREE.Mesh => {
    const parts: ColoredPart[] = [
      // Broad heroic fluted pauldron
      {
        geometry: new THREE.SphereGeometry(5.6, 10, 8),
        color: PAL.whitePlate,
        matrix: composePartMatrix(sideSign * 0.8, 1.2, 0, 0, 0, -sideSign * 0.25, 1.12, 0.88, 1.05),
      },
      // Pauldron gold filigree band
      {
        geometry: new THREE.TorusGeometry(4.9, 0.78, 6, 12),
        color: PAL.gold,
        matrix: composePartMatrix(sideSign * 1.1, -0.4, 0, Math.PI * 0.5, sideSign * 0.25, 0),
      },
      // Dark mail upper arm
      {
        geometry: new THREE.CylinderGeometry(2.5, 2.3, 6.8, 8),
        color: PAL.darkMail,
        matrix: composePartMatrix(0, -3.8, 0),
      },
      // Armored white vambrace + gauntlet
      {
        geometry: new THREE.CylinderGeometry(2.6, 2.3, 7.2, 8),
        color: PAL.whitePlate,
        matrix: composePartMatrix(0, -9.8, 1.2, -0.35, 0, 0),
      },
      {
        geometry: new THREE.BoxGeometry(3.4, 3.4, 3.8),
        color: PAL.silverPlate,
        matrix: composePartMatrix(0, -13.2, 2.5),
      },
    ];
    return buildMergedPartMesh(parts, 1.08);
  };

  rightArmPivot.add(buildArmMesh(-1));
  const swordPivot = buildKnightGreatsword();
  swordPivot.position.set(-0.6, -13.0, 3.2);
  // Hold Greatsword angled forward-upward in heroic guard
  swordPivot.rotation.set(0.95, 0.0, 0.28);
  rightArmPivot.add(swordPivot);

  // Character's LEFT arm (+X): Shield arm + Fluted Pauldron + White Chevron Heater Shield
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(10.4, 14.8, 0.8);
  torso.add(leftArmPivot);
  leftArmPivot.add(buildArmMesh(1));

  const shieldPivot = buildKnightShield();
  shieldPivot.position.set(3.2, -9.6, 4.4);
  shieldPivot.rotation.set(0.08, 0.38, -0.06);
  leftArmPivot.add(shieldPivot);

  const flash = createRigFlashController(root);

  return {
    root,
    setPose(opts): void {
      flash.setFlash(opts.hitFlash);

      const sp = Math.min(1, Math.max(0, opts.speedRatio));
      const t = opts.elapsedSec;
      const stride = Math.sin(t * 10.5) * sp;
      const strideCos = Math.cos(t * 10.5) * sp;
      const idleBreath = Math.sin(t * 2.6) * (1 - sp * 0.7);
      const swing = Math.max(0, Math.min(1, opts.attackSwing01));

      // Body bounce & dash lean (never dips below y = 0)
      const dashLean = opts.isDashing ? 0.34 : 0;
      body.position.y = Math.abs(strideCos) * 1.9 * sp + (idleBreath * 0.5 + 0.5) * 0.45 * (1 - sp * 0.7);
      torso.rotation.x = 0.08 * sp + dashLean + Math.sin(swing * Math.PI) * 0.24;

      // Heroic greatsword cleave torso twist
      const slashArc = swing > 0 ? Math.sin(swing * Math.PI) : 0;
      const slashSweep = swing > 0 ? (swing - 0.5) * 2.0 : 0;
      torso.rotation.y = stride * 0.14 - slashSweep * 0.55;
      torso.rotation.z = stride * 0.06;

      // Head counter-stabilizes forward toward aim
      headPivot.rotation.y = -torso.rotation.y * 0.65;
      headPivot.rotation.x = -dashLean * 0.55 + idleBreath * 0.04;

      // Leg stride (negative rotation.x swings downward leg forward toward +Z)
      if (opts.isDashing) {
        leftLeg.rotation.x = -0.62;
        rightLeg.rotation.x = 0.58;
      } else {
        leftLeg.rotation.x = -stride * 0.62;
        rightLeg.rotation.x = stride * 0.62;
      }

      // Sword arm: ready guard -> wide overhead-diagonal cleave on swing!
      if (swing > 0) {
        rightArmPivot.rotation.x = -1.65 + swing * 2.25;
        rightArmPivot.rotation.y = -0.85 + swing * 1.75;
        rightArmPivot.rotation.z = -0.35 - slashArc * 0.35;
        swordPivot.rotation.set(1.25 + slashArc * 0.35, 0, 0.25 + slashArc * 0.3);
      } else {
        rightArmPivot.rotation.x = -0.38 + stride * 0.42 + idleBreath * 0.06;
        rightArmPivot.rotation.y = 0.08;
        rightArmPivot.rotation.z = -0.14 - (opts.isDashing ? 0.22 : 0);
        swordPivot.rotation.set(0.95 + idleBreath * 0.04, 0, 0.28);
      }

      // Shield arm braces forward during dash & combat
      leftArmPivot.rotation.x = -0.58 - stride * 0.24 - (opts.isDashing ? 0.28 : 0) + slashArc * 0.25;
      leftArmPivot.rotation.y = -0.18 + slashArc * 0.25;
      leftArmPivot.rotation.z = 0.1;

      // 3-segment billowing cape physics
      const wind = 0.18 + sp * 0.52 + (opts.isDashing ? 0.55 : 0);
      const wave1 = Math.sin(t * (5.2 + sp * 7.5)) * (0.09 + sp * 0.14);
      const wave2 = Math.sin(t * (5.2 + sp * 7.5) - 1.0) * (0.11 + sp * 0.18);
      const wave3 = Math.sin(t * (5.2 + sp * 7.5) - 2.0) * (0.13 + sp * 0.2);

      // Positive rotation.x swings downward-hanging cape back toward -Z
      cape.upper.rotation.x = wind * 0.62 + wave1;
      cape.mid.rotation.x = wind * 0.42 + wave2;
      cape.lower.rotation.x = wind * 0.3 + wave3;
      cape.upper.rotation.z = -torso.rotation.y * 0.25;
    },
    dispose(): void {
      disposeObject3DTree(root);
    },
  };
}

/**
 * Builds the Silver Archer's sleek Ivory-White Hooded Cowl (~10u tall, pivoted at neck).
 */
function buildArcherHead(): THREE.Group {
  const head = new THREE.Group();
  const parts: ColoredPart[] = [
    // Deep shadowed face interior inside cowl
    {
      geometry: new THREE.SphereGeometry(4.1, 10, 8),
      color: PAL.shadowFace,
      matrix: composePartMatrix(0, 4.6, 0.9, 0, 0, 0, 0.92, 1.0, 0.92),
    },
    // Sleek ivory-white hooded cowl shell wrapping over head
    {
      geometry: new THREE.SphereGeometry(5.1, 12, 10),
      color: PAL.capeIvory,
      matrix: composePartMatrix(0, 5.2, -0.5, 0, 0, 0, 1.02, 1.05, 1.12),
    },
    // Peaked brow overhang visor of hood
    {
      geometry: new THREE.ConeGeometry(4.6, 5.2, 6),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, 7.6, 2.2, 1.15, 0, 0, 1.08, 1.0, 0.65),
    },
    // Swept pointed back hood tail
    {
      geometry: new THREE.ConeGeometry(4.0, 7.8, 6),
      color: PAL.capeIvory,
      matrix: composePartMatrix(0, 5.0, -5.6, -1.32, 0, 0),
    },
    // Gold-emerald hood edge trim collar
    {
      geometry: new THREE.CylinderGeometry(4.8, 5.4, 2.4, 10),
      color: PAL.emeraldDark,
      matrix: composePartMatrix(0, 1.4, -0.2),
    },
    {
      geometry: new THREE.TorusGeometry(4.8, 0.55, 6, 12),
      color: PAL.gold,
      matrix: composePartMatrix(0, 2.3, -0.1, Math.PI * 0.5, 0, 0),
    },
  ];
  head.add(buildMergedPartMesh(parts, 1.08));

  // Twin bright glowing emerald-cyan ranger eyes inside the dark cowl recess
  const eyeMat = createToonMaterial(PAL.emeraldGlow, {
    emissive: PAL.emeraldGlow,
    emissiveIntensity: 2.3,
  });
  const eyeGeom = new THREE.BoxGeometry(1.5, 0.9, 1.0);
  const leftEye = new THREE.Mesh(eyeGeom, eyeMat);
  leftEye.position.set(1.55, 4.9, 4.45);
  leftEye.rotation.z = -0.14;
  leftEye.userData.noFlash = true;

  const rightEye = new THREE.Mesh(eyeGeom, eyeMat);
  rightEye.position.set(-1.55, 4.9, 4.45);
  rightEye.rotation.z = 0.14;
  rightEye.userData.noFlash = true;

  head.add(leftEye, rightEye);
  return head;
}

/**
 * Builds the ornate 38u tall Silver-Gold Recurve Warbow + glowing taut bowstring
 * (grip centered at origin, bow shoots toward +Z).
 */
function buildRecurveWarbow(): { bowGroup: THREE.Group; stringMesh: THREE.Mesh } {
  const bowGroup = new THREE.Group();
  const parts: ColoredPart[] = [
    // Gold-wrapped central grip riser
    {
      geometry: new THREE.CylinderGeometry(1.05, 1.05, 6.2, 8),
      color: PAL.gold,
      matrix: composePartMatrix(0, 0, 1.2),
    },
    // Upper silver recurve belly limb (sweeps up & back toward -Z)
    {
      geometry: new THREE.BoxGeometry(1.5, 11.5, 2.1),
      color: PAL.silverPlate,
      matrix: composePartMatrix(0, 7.6, -1.2, -0.34, 0, 0),
    },
    // Upper recurve flared tip (sweeps forward toward +Z)
    {
      geometry: new THREE.BoxGeometry(1.25, 7.2, 1.6),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, 15.6, -1.8, 0.42, 0, 0),
    },
    // Upper golden horn nock finial
    {
      geometry: new THREE.ConeGeometry(1.15, 3.2, 6),
      color: PAL.goldBright,
      matrix: composePartMatrix(0, 19.6, -0.5, 0.55, 0, 0),
    },
    // Lower silver recurve belly limb
    {
      geometry: new THREE.BoxGeometry(1.5, 11.5, 2.1),
      color: PAL.silverPlate,
      matrix: composePartMatrix(0, -7.6, -1.2, 0.34, 0, 0),
    },
    // Lower recurve flared tip
    {
      geometry: new THREE.BoxGeometry(1.25, 7.2, 1.6),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, -15.6, -1.8, -0.42, 0, 0),
    },
    // Lower golden horn nock finial
    {
      geometry: new THREE.ConeGeometry(1.15, 3.2, 6),
      color: PAL.goldBright,
      matrix: composePartMatrix(0, -19.6, -0.5, Math.PI - 0.55, 0, 0),
    },
  ];
  bowGroup.add(buildMergedPartMesh(parts, 1.07, { emissive: 0x162b26, emissiveIntensity: 0.2 }));

  // Glowing taut bowstring
  const strGeom = new THREE.CylinderGeometry(0.28, 0.28, 37.0, 6);
  const strMat = createToonMaterial(0xe0fff4, {
    emissive: PAL.emeraldGlow,
    emissiveIntensity: 1.4,
  });
  const stringMesh = new THREE.Mesh(strGeom, strMat);
  stringMesh.position.set(0, 0, -2.1);
  stringMesh.userData.noFlash = true;
  bowGroup.add(stringMesh);

  return { bowGroup, stringMesh };
}

/**
 * Builds a glowing emerald-gold nocked Silver Arrow pointing along +Z.
 */
function buildNockedArrow(): THREE.Group {
  const arrow = new THREE.Group();
  const shaftParts: ColoredPart[] = [
    // Silver-gold shaft
    {
      geometry: new THREE.CylinderGeometry(0.45, 0.45, 24.0, 6),
      color: PAL.goldBright,
      matrix: composePartMatrix(0, 0, 10.0, Math.PI * 0.5, 0, 0),
    },
    // Broad glowing emerald-gold arrowhead
    {
      geometry: new THREE.ConeGeometry(1.9, 5.6, 4),
      color: PAL.emeraldGlow,
      matrix: composePartMatrix(0, 0, 23.6, Math.PI * 0.5, 0, 0, 1.15, 1.0, 0.55),
    },
    // Twin emerald fletching feathers at nock
    {
      geometry: new THREE.BoxGeometry(3.2, 0.35, 4.8),
      color: PAL.emeraldGlow,
      matrix: composePartMatrix(0, 0, 0.8),
    },
    {
      geometry: new THREE.BoxGeometry(0.35, 3.2, 4.8),
      color: PAL.goldBright,
      matrix: composePartMatrix(0, 0, 0.8),
    },
  ];
  const mesh = buildMergedPartMesh(shaftParts, 1.06, {
    emissive: PAL.emeraldGlow,
    emissiveIntensity: 1.35,
  });
  mesh.userData.noFlash = true;
  arrow.add(mesh);
  return arrow;
}

/**
 * Creates the articulated 3D Silver Archer (~45u tall, facing +Z, feet y = 0).
 */
export function createArcherRig(): HeroRig3D {
  const root = new THREE.Group();
  root.name = 'HeroArcher3D';

  root.add(createContactShadow(11.5, 11.5));

  const body = new THREE.Group();
  root.add(body);

  // Agile ranger legs (hip pivot y = 18.5 -> boots rest cleanly at y = 0)
  const buildRangerLeg = (sideSign: 1 | -1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(sideSign * 3.8, 18.5, 0);
    const parts: ColoredPart[] = [
      // Dark fitted ranger trousers
      {
        geometry: new THREE.CylinderGeometry(2.7, 2.3, 8.0, 8),
        color: PAL.darkMail,
        matrix: composePartMatrix(0, -3.8, 0),
      },
      // Emerald knee wrap
      {
        geometry: new THREE.CylinderGeometry(2.55, 2.45, 2.4, 8),
        color: PAL.emeraldDark,
        matrix: composePartMatrix(0, -7.8, 0),
      },
      // Sleek leather boot + silver shin guard
      {
        geometry: new THREE.CylinderGeometry(2.4, 2.0, 7.6, 8),
        color: PAL.leatherDark,
        matrix: composePartMatrix(0, -12.0, 0),
      },
      {
        geometry: new THREE.BoxGeometry(2.6, 6.4, 1.8),
        color: PAL.silverPlate,
        matrix: composePartMatrix(0, -11.6, 1.7),
      },
      // Ranger boot foot resting squarely at y = -18.5 (world y = 0)
      {
        geometry: new THREE.BoxGeometry(4.0, 3.2, 7.4),
        color: PAL.leatherDark,
        matrix: composePartMatrix(0, -16.9, 1.4),
      },
      {
        geometry: new THREE.BoxGeometry(3.8, 1.2, 2.2),
        color: PAL.gold,
        matrix: composePartMatrix(0, -17.6, 4.4),
      },
    ];
    leg.add(buildMergedPartMesh(parts, 1.08));
    return leg;
  };

  const leftLeg = buildRangerLeg(1);
  const rightLeg = buildRangerLeg(-1);
  body.add(leftLeg, rightLeg);

  // Athletic torso + emerald ranger tunic + silver light plate + golden arrow quiver
  const torso = new THREE.Group();
  torso.position.set(0, 18.5, 0);
  body.add(torso);

  const torsoParts: ColoredPart[] = [
    // Deep forest-emerald ranger tunic skirt panels
    {
      geometry: new THREE.CylinderGeometry(5.6, 7.6, 7.4, 8),
      color: PAL.emeraldDark,
      matrix: composePartMatrix(0, -0.4, 0, 0, 0, 0, 1.0, 1.0, 0.85),
    },
    // Gold skirt hem trim
    {
      geometry: new THREE.CylinderGeometry(7.3, 7.8, 1.2, 8),
      color: PAL.gold,
      matrix: composePartMatrix(0, -3.6, 0, 0, 0, 0, 1.0, 1.0, 0.85),
    },
    // Leather belt + gold ranger clasp
    {
      geometry: new THREE.BoxGeometry(10.8, 2.2, 7.8),
      color: PAL.leatherDark,
      matrix: composePartMatrix(0, 3.4, 0),
    },
    {
      geometry: new THREE.BoxGeometry(2.8, 2.4, 1.4),
      color: PAL.gold,
      matrix: composePartMatrix(0, 3.4, 3.8),
    },
    // Slender athletic torso (deep emerald gambeson core)
    {
      geometry: new THREE.CylinderGeometry(6.8, 5.2, 11.4, 8),
      color: PAL.emeraldMid,
      matrix: composePartMatrix(0, 10.2, 0, 0, Math.PI * 0.125, 0, 1.02, 1.0, 0.72),
    },
    // Gleaming silver-white sculpted light breastplate
    {
      geometry: new THREE.BoxGeometry(10.2, 8.6, 6.2),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, 11.4, 1.5),
    },
    // Diagonal leather quiver strap & gold chest broach
    {
      geometry: new THREE.BoxGeometry(12.2, 1.8, 1.2),
      color: PAL.leatherDark,
      matrix: composePartMatrix(0, 11.6, 4.5, 0, 0, 0.68),
    },
    {
      geometry: new THREE.OctahedronGeometry(1.7, 0),
      color: PAL.emeraldGlow,
      matrix: composePartMatrix(0, 13.6, 4.9, 0, 0, 0, 1.0, 1.2, 0.6),
    },
    // Golden Arrow Quiver slung diagonally on upper back
    {
      geometry: new THREE.CylinderGeometry(2.5, 1.8, 14.5, 8),
      color: PAL.gold,
      matrix: composePartMatrix(-2.6, 11.2, -5.6, 0.14, 0, 0.42),
    },
    {
      geometry: new THREE.CylinderGeometry(2.8, 2.6, 2.0, 8),
      color: PAL.leatherDark,
      matrix: composePartMatrix(-5.0, 16.4, -4.9, 0.14, 0, 0.42),
    },
    // 4 visible feathered arrows poking proudly out of quiver over shoulder
    {
      geometry: new THREE.CylinderGeometry(0.45, 0.45, 5.5, 6),
      color: PAL.whitePlate,
      matrix: composePartMatrix(-5.8, 19.0, -4.8, 0.14, 0, 0.42),
    },
    {
      geometry: new THREE.BoxGeometry(2.2, 2.4, 1.2),
      color: PAL.emeraldGlow,
      matrix: composePartMatrix(-6.6, 20.6, -4.6, 0.14, 0, 0.42),
    },
    {
      geometry: new THREE.CylinderGeometry(0.45, 0.45, 5.5, 6),
      color: PAL.whitePlate,
      matrix: composePartMatrix(-4.5, 18.6, -5.8, 0.18, 0, 0.34),
    },
    {
      geometry: new THREE.BoxGeometry(2.2, 2.4, 1.2),
      color: PAL.goldBright,
      matrix: composePartMatrix(-5.2, 20.4, -5.6, 0.18, 0, 0.34),
    },
  ];
  torso.add(buildMergedPartMesh(torsoParts, 1.07));

  // Ivory Hooded Cowl Head (world y = 18.5 + 16.8 = 35.3 -> crest ~45.3!)
  const headPivot = buildArcherHead();
  headPivot.position.set(0, 16.8, 0.2);
  torso.add(headPivot);

  // Flowing Ivory-Emerald Cloak
  const cape = buildCapeChain(PAL.capeIvory, PAL.emeraldDark, PAL.emeraldGlow, 11.8, 17.5, 8.8);
  cape.upper.position.set(0, 15.2, -5.0);
  torso.add(cape.upper);

  // Character's LEFT arm (+X): Bow-holding arm extending forward (+Z) + Recurve Warbow
  const bowArmPivot = new THREE.Group();
  bowArmPivot.position.set(8.4, 14.2, 1.0);
  torso.add(bowArmPivot);

  const bowArmParts: ColoredPart[] = [
    // Sleek silver-white asymmetrical light pauldron
    {
      geometry: new THREE.SphereGeometry(4.4, 10, 8),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0.6, 0.9, 0, 0, 0, -0.32, 1.12, 0.78, 1.02),
    },
    {
      geometry: new THREE.BoxGeometry(4.6, 1.1, 4.6),
      color: PAL.gold,
      matrix: composePartMatrix(0.8, -0.6, 0, 0, 0, -0.3),
    },
    // Emerald sleeve + silver archer bracer + glove reaching forward (+Z)
    {
      geometry: new THREE.CylinderGeometry(2.0, 1.8, 7.0, 8),
      color: PAL.emeraldDark,
      matrix: composePartMatrix(0, -1.6, 3.6, Math.PI * 0.44, 0, 0),
    },
    {
      geometry: new THREE.CylinderGeometry(2.1, 1.85, 6.8, 8),
      color: PAL.silverPlate,
      matrix: composePartMatrix(-0.4, -2.0, 9.6, Math.PI * 0.48, 0, 0),
    },
    {
      geometry: new THREE.BoxGeometry(2.8, 2.8, 3.2),
      color: PAL.leatherDark,
      matrix: composePartMatrix(-0.6, -2.0, 13.4),
    },
  ];
  bowArmPivot.add(buildMergedPartMesh(bowArmParts, 1.08));

  const { bowGroup, stringMesh } = buildRecurveWarbow();
  bowGroup.position.set(-0.8, -1.8, 14.8);
  bowGroup.rotation.set(0, 0, -0.26); // Iconic stylish canted archery grip!
  bowArmPivot.add(bowGroup);

  // Character's RIGHT arm (-X): Bowstring drawing arm + glowing nocked Silver Arrow
  const drawArmPivot = new THREE.Group();
  drawArmPivot.position.set(-8.4, 14.2, 0.4);
  torso.add(drawArmPivot);

  const drawArmParts: ColoredPart[] = [
    // Lighter silver shoulder plate on draw side
    {
      geometry: new THREE.SphereGeometry(3.8, 10, 8),
      color: PAL.silverPlate,
      matrix: composePartMatrix(-0.4, 0.8, 0, 0, 0, 0.25, 1.05, 0.75, 0.98),
    },
    // Upper arm + bent drawing forearm
    {
      geometry: new THREE.CylinderGeometry(1.9, 1.75, 6.4, 8),
      color: PAL.emeraldDark,
      matrix: composePartMatrix(-0.5, -2.6, 2.2, Math.PI * 0.28, 0, 0),
    },
    {
      geometry: new THREE.CylinderGeometry(1.8, 1.65, 6.4, 8),
      color: PAL.silverPlate,
      matrix: composePartMatrix(2.4, -2.4, 6.0, Math.PI * 0.46, 0, -0.58),
    },
    {
      geometry: new THREE.BoxGeometry(2.6, 2.6, 3.0),
      color: PAL.leatherDark,
      matrix: composePartMatrix(4.8, -2.2, 8.8),
    },
  ];
  drawArmPivot.add(buildMergedPartMesh(drawArmParts, 1.08));

  // Glowing emerald-gold arrow resting across bow pointing +Z
  const nockedArrow = buildNockedArrow();
  nockedArrow.position.set(2.4, 12.2, 4.2);
  torso.add(nockedArrow);

  const flash = createRigFlashController(root);

  return {
    root,
    setPose(opts): void {
      flash.setFlash(opts.hitFlash);

      const sp = Math.min(1, Math.max(0, opts.speedRatio));
      const t = opts.elapsedSec;
      const stride = Math.sin(t * 11.4) * sp;
      const strideCos = Math.cos(t * 11.4) * sp;
      const idleBreath = Math.sin(t * 2.8) * (1 - sp * 0.7);
      const swing = Math.max(0, Math.min(1, opts.attackSwing01));

      // Agile stride bounce + forward dash lean (never dips below y = 0)
      const dashLean = opts.isDashing ? 0.36 : 0;
      body.position.y = Math.abs(strideCos) * 2.1 * sp + (idleBreath * 0.5 + 0.5) * 0.45 * (1 - sp * 0.7);
      torso.rotation.x = 0.09 * sp + dashLean;

      // Archer stands slightly angled sideways (classic archery stance: left bow shoulder forward!)
      const drawPulse = swing > 0 ? Math.sin(swing * Math.PI) : 0;
      torso.rotation.y = -0.22 + stride * 0.12 - drawPulse * 0.16;
      torso.rotation.z = stride * 0.05;

      // Head tracks straight ahead (+Z) along aim line
      headPivot.rotation.y = -torso.rotation.y * 0.85;
      headPivot.rotation.x = -dashLean * 0.55 + idleBreath * 0.04;

      // Agile leg stride
      if (opts.isDashing) {
        leftLeg.rotation.x = -0.68;
        rightLeg.rotation.x = 0.62;
      } else {
        leftLeg.rotation.x = -stride * 0.68;
        rightLeg.rotation.x = stride * 0.68;
      }

      // Bow arm aims steadily forward (+Z) with crisp release kick
      bowArmPivot.rotation.y = 0.22 + drawPulse * 0.1;
      bowArmPivot.rotation.x = -0.05 + idleBreath * 0.04 - drawPulse * 0.08;
      bowGroup.rotation.z = -0.26 - drawPulse * 0.06;

      // Draw arm pulls back smoothly and releases cleanly
      const pullBack = drawPulse * 4.2 + (swing === 0 ? 1.0 : 0);
      drawArmPivot.position.z = 0.4 - pullBack * 0.65;
      drawArmPivot.rotation.y = -0.1 - drawPulse * 0.32;

      // Arrow slides back during draw and snaps forward on shot
      nockedArrow.position.set(2.8, 12.2 + idleBreath * 0.2, 4.4 - pullBack * 0.85);
      nockedArrow.scale.setScalar(1.0 + drawPulse * 0.12);
      stringMesh.position.z = -2.1 - pullBack * 0.45;

      // 3-segment flowing ivory-emerald cloak
      const wind = 0.22 + sp * 0.56 + (opts.isDashing ? 0.6 : 0);
      const wave1 = Math.sin(t * (5.8 + sp * 8.0)) * (0.1 + sp * 0.15);
      const wave2 = Math.sin(t * (5.8 + sp * 8.0) - 1.0) * (0.12 + sp * 0.19);
      const wave3 = Math.sin(t * (5.8 + sp * 8.0) - 2.0) * (0.14 + sp * 0.22);

      cape.upper.rotation.x = wind * 0.65 + wave1;
      cape.mid.rotation.x = wind * 0.45 + wave2;
      cape.lower.rotation.x = wind * 0.32 + wave3;
    },
    dispose(): void {
      disposeObject3DTree(root);
    },
  };
}

/**
 * Builds a compact armored seated rider upper body for the mounted Warhorse.
 * Positioned in the saddle so the rider's head tops out at ~63u.
 */
function buildMountedRider(riderClass: 'knight' | 'archer'): {
  riderGroup: THREE.Group;
  cape: { upper: THREE.Group; mid: THREE.Group; lower: THREE.Group };
} {
  const riderGroup = new THREE.Group();
  // Saddle seat is around y = 34.5 on the Warhorse body
  riderGroup.position.set(0, 7.6, -1.0);

  if (riderClass === 'knight') {
    const bodyParts: ColoredPart[] = [
      // Armored legs gripping saddle flanks
      {
        geometry: new THREE.BoxGeometry(4.0, 12.5, 5.2),
        color: PAL.whitePlate,
        matrix: composePartMatrix(9.4, -5.0, 2.2, -0.32, 0, -0.22),
      },
      {
        geometry: new THREE.BoxGeometry(4.0, 12.5, 5.2),
        color: PAL.whitePlate,
        matrix: composePartMatrix(-9.4, -5.0, 2.2, -0.32, 0, 0.22),
      },
      // Fluted white cuirass + gold collar + cobalt crest
      {
        geometry: new THREE.CylinderGeometry(7.8, 5.8, 12.6, 8),
        color: PAL.whitePlate,
        matrix: composePartMatrix(0, 7.2, 0, 0.14, Math.PI * 0.125, 0, 1.04, 1.0, 0.76),
      },
      {
        geometry: new THREE.BoxGeometry(11.6, 2.0, 8.2),
        color: PAL.gold,
        matrix: composePartMatrix(0, 11.2, 1.0, 0.14, 0, 0),
      },
      {
        geometry: new THREE.OctahedronGeometry(2.2, 0),
        color: PAL.cobalt,
        matrix: composePartMatrix(0, 8.4, 5.6, 0, 0, 0, 1.0, 1.25, 0.55),
      },
      // Broad pauldrons
      {
        geometry: new THREE.SphereGeometry(5.2, 10, 8),
        color: PAL.whitePlate,
        matrix: composePartMatrix(9.6, 12.2, 0.6, 0, 0, -0.22, 1.1, 0.86, 1.0),
      },
      {
        geometry: new THREE.SphereGeometry(5.2, 10, 8),
        color: PAL.whitePlate,
        matrix: composePartMatrix(-9.6, 12.2, 0.6, 0, 0, 0.22, 1.1, 0.86, 1.0),
      },
      // Left shield arm + right sword arm raised for mounted charge
      {
        geometry: new THREE.CylinderGeometry(2.4, 2.1, 10.5, 8),
        color: PAL.whitePlate,
        matrix: composePartMatrix(10.0, 7.6, 4.4, -0.95, 0, 0),
      },
      {
        geometry: new THREE.CylinderGeometry(2.4, 2.1, 10.5, 8),
        color: PAL.whitePlate,
        matrix: composePartMatrix(-10.4, 10.2, 4.6, -1.45, 0, -0.2),
      },
    ];
    riderGroup.add(buildMergedPartMesh(bodyParts, 1.07));

    // Hornless Knight Armet Head (y = 26.5 + 7.6 + 14.0 + 10.5 = ~58.6..63u!)
    const head = buildKnightHead();
    head.position.set(0, 14.0, 1.0);
    riderGroup.add(head);

    // Charged Greatsword couched / raised forward-outward
    const sword = buildKnightGreatsword();
    sword.position.set(-11.2, 11.4, 9.2);
    sword.rotation.set(1.18, -0.1, 0.22);
    riderGroup.add(sword);

    // Heater Shield braced forward-left
    const shield = buildKnightShield();
    shield.position.set(11.6, 7.2, 9.6);
    shield.rotation.set(0.08, 0.45, -0.08);
    riderGroup.add(shield);

    const cape = buildCapeChain(PAL.capeIvory, PAL.capeShadow, PAL.gold, 13.0, 19.5, 9.4);
    cape.upper.position.set(0, 12.4, -5.0);
    riderGroup.add(cape.upper);

    return { riderGroup, cape };
  } else {
    // Seated Silver Archer rider
    const bodyParts: ColoredPart[] = [
      // Agile leather-armored legs gripping saddle
      {
        geometry: new THREE.BoxGeometry(3.4, 12.0, 4.6),
        color: PAL.leatherDark,
        matrix: composePartMatrix(9.0, -4.8, 2.2, -0.32, 0, -0.2),
      },
      {
        geometry: new THREE.BoxGeometry(3.4, 12.0, 4.6),
        color: PAL.leatherDark,
        matrix: composePartMatrix(-9.0, -4.8, 2.2, -0.32, 0, 0.2),
      },
      // Emerald tunic + silver light chestplate
      {
        geometry: new THREE.CylinderGeometry(6.6, 5.0, 11.8, 8),
        color: PAL.emeraldMid,
        matrix: composePartMatrix(0, 6.8, 0, 0.14, Math.PI * 0.125, 0, 1.0, 1.0, 0.74),
      },
      {
        geometry: new THREE.BoxGeometry(9.8, 8.2, 5.8),
        color: PAL.whitePlate,
        matrix: composePartMatrix(0, 8.0, 1.8, 0.14, 0, 0),
      },
      // Golden quiver on back
      {
        geometry: new THREE.CylinderGeometry(2.3, 1.7, 13.5, 8),
        color: PAL.gold,
        matrix: composePartMatrix(-2.6, 8.4, -5.2, 0.18, 0, 0.42),
      },
      // Silver pauldrons + archery arms aimed dead ahead
      {
        geometry: new THREE.SphereGeometry(4.2, 10, 8),
        color: PAL.whitePlate,
        matrix: composePartMatrix(8.0, 11.4, 1.0, 0, 0, -0.25, 1.08, 0.76, 1.0),
      },
      {
        geometry: new THREE.SphereGeometry(3.8, 10, 8),
        color: PAL.silverPlate,
        matrix: composePartMatrix(-8.0, 11.4, 0.6, 0, 0, 0.25, 1.05, 0.74, 0.96),
      },
      {
        geometry: new THREE.CylinderGeometry(1.9, 1.7, 12.5, 8),
        color: PAL.silverPlate,
        matrix: composePartMatrix(7.6, 9.8, 7.6, Math.PI * 0.48, 0, 0),
      },
      {
        geometry: new THREE.CylinderGeometry(1.8, 1.6, 9.5, 8),
        color: PAL.emeraldDark,
        matrix: composePartMatrix(-5.4, 9.6, 5.2, Math.PI * 0.45, 0, -0.45),
      },
    ];
    riderGroup.add(buildMergedPartMesh(bodyParts, 1.07));

    const head = buildArcherHead();
    head.position.set(0, 13.5, 1.2);
    riderGroup.add(head);

    const { bowGroup } = buildRecurveWarbow();
    bowGroup.position.set(7.0, 9.8, 15.2);
    bowGroup.rotation.set(0, 0, -0.28);
    riderGroup.add(bowGroup);

    const arrow = buildNockedArrow();
    arrow.position.set(3.4, 9.8, 5.2);
    riderGroup.add(arrow);

    const cape = buildCapeChain(PAL.capeIvory, PAL.emeraldDark, PAL.emeraldGlow, 11.6, 18.0, 9.0);
    cape.upper.position.set(0, 12.0, -4.6);
    riderGroup.add(cape.upper);

    return { riderGroup, cape };
  }
}

/**
 * Creates the articulated 3D White Armored Warhorse (~46u shoulder, ~62u mounted rider,
 * facing +Z, hooves resting cleanly at y = 0).
 */
export function createWarhorseRig(withRiderClass: 'knight' | 'archer' | null = null): WarhorseRig3D {
  const root = new THREE.Group();
  root.name = withRiderClass ? `WarhorseMounted_${withRiderClass}` : 'WarhorseIdle3D';

  // Elongated equine contact shadow
  root.add(createContactShadow(18, 30));

  // Body pivot centered around barrel height (y = 26.5 -> hooves reach exact y = 0!)
  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 26.5, 0);
  root.add(bodyPivot);

  // Sculpted muscular white horse barrel + steel barding + gold caparison + war saddle
  const bodyParts: ColoredPart[] = [
    // Deep pure-white muscular chest barrel
    {
      geometry: new THREE.SphereGeometry(11.6, 12, 10),
      color: PAL.horseWhite,
      matrix: composePartMatrix(0, 1.6, 12.2, 0, 0, 0, 0.94, 1.02, 1.12),
    },
    // Mid barrel ribcage
    {
      geometry: new THREE.CylinderGeometry(10.6, 10.2, 24.0, 12),
      color: PAL.horseWhite,
      matrix: composePartMatrix(0, 1.2, 0.0, Math.PI * 0.5, 0, 0, 0.94, 1.0, 0.98),
    },
    // Powerful rounded hindquarters / rump
    {
      geometry: new THREE.SphereGeometry(11.2, 12, 10),
      color: PAL.horseWhite,
      matrix: composePartMatrix(0, 2.0, -13.5, 0, 0, 0, 0.96, 1.0, 1.12),
    },
    // Gleaming white-steel chest barding (peytral)
    {
      geometry: new THREE.SphereGeometry(11.8, 12, 8),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, 1.2, 14.8, 0, 0, 0, 0.92, 0.92, 0.88),
    },
    // Gold peytral breastplate collar & sunburst emblem
    {
      geometry: new THREE.TorusGeometry(9.6, 1.05, 6, 14),
      color: PAL.gold,
      matrix: composePartMatrix(0, 2.6, 16.4, 0.25, 0, 0),
    },
    {
      geometry: new THREE.OctahedronGeometry(2.6, 0),
      color: PAL.goldBright,
      matrix: composePartMatrix(0, 1.4, 24.8, 0, 0, 0, 1.0, 1.15, 0.55),
    },
    // Armored steel rump barding (crupper)
    {
      geometry: new THREE.SphereGeometry(11.5, 12, 8),
      color: PAL.silverPlate,
      matrix: composePartMatrix(0, 2.4, -14.8, 0, 0, 0, 0.95, 0.9, 0.92),
    },
    // Ivory-gold caparison cloth skirts draping both flanks
    {
      geometry: new THREE.BoxGeometry(1.4, 12.6, 36.0),
      color: PAL.capeIvory,
      matrix: composePartMatrix(10.6, -2.6, -0.8, 0, 0, 0.14),
    },
    {
      geometry: new THREE.BoxGeometry(1.4, 12.6, 36.0),
      color: PAL.capeIvory,
      matrix: composePartMatrix(-10.6, -2.6, -0.8, 0, 0, -0.14),
    },
    // Gold caparison lower trim stripes
    {
      geometry: new THREE.BoxGeometry(1.7, 2.2, 36.4),
      color: PAL.gold,
      matrix: composePartMatrix(11.3, -8.2, -0.8, 0, 0, 0.14),
    },
    {
      geometry: new THREE.BoxGeometry(1.7, 2.2, 36.4),
      color: PAL.gold,
      matrix: composePartMatrix(-11.3, -8.2, -0.8, 0, 0, -0.14),
    },
    // Regal cobalt flank stripes on caparison
    {
      geometry: new THREE.BoxGeometry(1.65, 3.2, 11.0),
      color: PAL.cobalt,
      matrix: composePartMatrix(11.0, -3.2, -11.0, 0, 0, 0.14),
    },
    {
      geometry: new THREE.BoxGeometry(1.65, 3.2, 11.0),
      color: PAL.cobalt,
      matrix: composePartMatrix(-11.0, -3.2, -11.0, 0, 0, -0.14),
    },
    // War Saddle + high armored pommel & cantle
    {
      geometry: new THREE.BoxGeometry(14.5, 3.2, 15.0),
      color: PAL.saddleLeather,
      matrix: composePartMatrix(0, 10.4, -0.6),
    },
    {
      geometry: new THREE.BoxGeometry(13.2, 5.2, 3.0),
      color: PAL.gold,
      matrix: composePartMatrix(0, 12.2, 6.2, -0.22, 0, 0),
    },
    {
      geometry: new THREE.BoxGeometry(14.2, 6.0, 3.2),
      color: PAL.gold,
      matrix: composePartMatrix(0, 12.8, -7.6, 0.25, 0, 0),
    },
  ];
  bodyPivot.add(buildMergedPartMesh(bodyParts, 1.06));

  // Proud Arched Neck + Head + White-Steel Chamfron (pivoted at withers (0, 8.5, 16.5))
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 8.5, 16.5);
  bodyPivot.add(neckPivot);

  const neckHeadParts: ColoredPart[] = [
    // Muscular arched pure-white neck
    {
      geometry: new THREE.CylinderGeometry(5.6, 8.4, 18.5, 10),
      color: PAL.horseWhite,
      matrix: composePartMatrix(0, 7.6, 4.4, 0.44, 0, 0, 0.88, 1.0, 1.05),
    },
    // Steel crinet neck armor scales along front throat/crest
    {
      geometry: new THREE.BoxGeometry(6.8, 14.0, 4.2),
      color: PAL.silverPlate,
      matrix: composePartMatrix(0, 8.6, 1.8, 0.44, 0, 0),
    },
    // Flowing jagged white mane tufts down neck crest
    {
      geometry: new THREE.BoxGeometry(2.6, 5.4, 5.0),
      color: PAL.horseShade,
      matrix: composePartMatrix(0, 14.4, -1.6, 0.55, 0, 0),
    },
    {
      geometry: new THREE.BoxGeometry(2.8, 5.6, 5.2),
      color: PAL.horseWhite,
      matrix: composePartMatrix(0, 9.6, -2.6, 0.45, 0, 0),
    },
    {
      geometry: new THREE.BoxGeometry(2.8, 5.8, 5.0),
      color: PAL.horseShade,
      matrix: composePartMatrix(0, 4.6, -3.8, 0.35, 0, 0),
    },
    // Sculpted noble equine cranium
    {
      geometry: new THREE.BoxGeometry(7.8, 8.2, 10.6),
      color: PAL.horseWhite,
      matrix: composePartMatrix(0, 17.6, 9.2, 0.32, 0, 0),
    },
    // Tapered equine muzzle
    {
      geometry: new THREE.BoxGeometry(5.8, 6.0, 11.4),
      color: PAL.horseWhite,
      matrix: composePartMatrix(0, 13.8, 16.2, 0.62, 0, 0),
    },
    // Gleaming white-steel Chamfron armored headplate
    {
      geometry: new THREE.BoxGeometry(6.4, 4.4, 14.2),
      color: PAL.whitePlate,
      matrix: composePartMatrix(0, 17.8, 14.2, 0.54, 0, 0),
    },
    // Gold nose-ridge crest + brow diamond on chamfron
    {
      geometry: new THREE.BoxGeometry(1.8, 2.2, 13.6),
      color: PAL.gold,
      matrix: composePartMatrix(0, 19.2, 14.8, 0.54, 0, 0),
    },
    {
      geometry: new THREE.OctahedronGeometry(2.0, 0),
      color: PAL.goldBright,
      matrix: composePartMatrix(0, 21.6, 11.2),
    },
    // Pointed alert white ears (left & right)
    {
      geometry: new THREE.ConeGeometry(1.6, 5.4, 5),
      color: PAL.horseWhite,
      matrix: composePartMatrix(2.8, 23.4, 6.2, 0.15, 0, -0.22),
    },
    {
      geometry: new THREE.ConeGeometry(1.6, 5.4, 5),
      color: PAL.horseWhite,
      matrix: composePartMatrix(-2.8, 23.4, 6.2, 0.15, 0, 0.22),
    },
    // Gilded bridle cheek straps
    {
      geometry: new THREE.BoxGeometry(7.4, 1.3, 1.5),
      color: PAL.gold,
      matrix: composePartMatrix(0, 12.0, 18.8, 0.6, 0, 0),
    },
  ];
  neckPivot.add(buildMergedPartMesh(neckHeadParts, 1.07));

  // Bright cyan-white heroic equine eyes
  const eyeMat = createToonMaterial(PAL.cyanGlow, {
    emissive: PAL.cyanGlow,
    emissiveIntensity: 1.5,
  });
  const eyeGeom = new THREE.BoxGeometry(1.2, 1.4, 1.8);
  const eyeL = new THREE.Mesh(eyeGeom, eyeMat);
  eyeL.position.set(3.8, 18.2, 12.6);
  eyeL.userData.noFlash = true;
  const eyeR = new THREE.Mesh(eyeGeom, eyeMat);
  eyeR.position.set(-3.8, 18.2, 12.6);
  eyeR.userData.noFlash = true;
  neckPivot.add(eyeL, eyeR);

  // Flowing Articulated White Tail (pivoted at rump (0, 5.0, -23.5))
  const tailUpper = new THREE.Group();
  tailUpper.position.set(0, 5.0, -23.5);
  bodyPivot.add(tailUpper);

  const tailTopMesh = buildMergedPartMesh(
    [
      {
        geometry: new THREE.ConeGeometry(3.4, 12.0, 7),
        color: PAL.horseWhite,
        matrix: composePartMatrix(0, -5.2, -1.6, 0.35, 0, 0),
      },
    ],
    1.08,
  );
  tailUpper.add(tailTopMesh);

  const tailLower = new THREE.Group();
  tailLower.position.set(0, -10.0, -3.4);
  tailUpper.add(tailLower);
  const tailBotMesh = buildMergedPartMesh(
    [
      {
        geometry: new THREE.ConeGeometry(4.0, 14.0, 7),
        color: PAL.horseShade,
        matrix: composePartMatrix(0, -6.4, -1.2, Math.PI + 0.18, 0, 0),
      },
    ],
    1.08,
  );
  tailLower.add(tailBotMesh);

  // 4 Articulated Two-Segment Galloping Legs
  // Hip/shoulder sits at bodyPivot-local y = -2.0 (world y = 24.5);
  // upper = 12.5u -> knee at -12.5; lower = 12.0u -> hoof bottom at -24.5 (EXACT world y = 0!)
  interface HorseLeg {
    upper: THREE.Group;
    lower: THREE.Group;
  }

  const buildHorseLeg = (x: number, z: number, isHind: boolean): HorseLeg => {
    const upper = new THREE.Group();
    upper.position.set(x, -2.0, z);

    const upperParts: ColoredPart[] = [
      {
        geometry: new THREE.CylinderGeometry(isHind ? 4.2 : 3.6, 2.7, 13.0, 8),
        color: PAL.horseWhite,
        matrix: composePartMatrix(0, -6.0, 0),
      },
      {
        geometry: new THREE.SphereGeometry(2.6, 8, 6),
        color: PAL.horseShade,
        matrix: composePartMatrix(0, -12.2, 0),
      },
    ];
    upper.add(buildMergedPartMesh(upperParts, 1.08));

    const lower = new THREE.Group();
    lower.position.set(0, -12.5, 0);
    upper.add(lower);

    const lowerParts: ColoredPart[] = [
      // Slender white cannon leg
      {
        geometry: new THREE.CylinderGeometry(2.3, 1.9, 9.2, 8),
        color: PAL.horseWhite,
        matrix: composePartMatrix(0, -4.4, 0),
      },
      // Armored silver-gold fetlock greave guard
      {
        geometry: new THREE.BoxGeometry(3.2, 5.2, 3.0),
        color: PAL.silverPlate,
        matrix: composePartMatrix(0, -5.0, 0.8),
      },
      // Dark iron-shod warhorse hoof bottom cleanly at y = -12.0 (world y = 0!)
      {
        geometry: new THREE.CylinderGeometry(2.3, 2.9, 3.4, 8),
        color: PAL.horseHoof,
        matrix: composePartMatrix(0, -10.3, 0.5),
      },
      {
        geometry: new THREE.CylinderGeometry(2.95, 2.95, 0.8, 8),
        color: PAL.gold,
        matrix: composePartMatrix(0, -11.5, 0.5),
      },
    ];
    lower.add(buildMergedPartMesh(lowerParts, 1.08));

    bodyPivot.add(upper);
    return { upper, lower };
  };

  const legFL = buildHorseLeg(7.0, 15.2, false);
  const legFR = buildHorseLeg(-7.0, 15.2, false);
  const legHL = buildHorseLeg(7.4, -15.5, true);
  const legHR = buildHorseLeg(-7.4, -15.5, true);

  // Optional mounted armored rider seated in the saddle
  const rider = withRiderClass ? buildMountedRider(withRiderClass) : null;
  if (rider) {
    bodyPivot.add(rider.riderGroup);
  }

  const flash = createRigFlashController(root);

  return {
    root,
    setGallop(speedRatio, elapsedSec, hitFlash): void {
      flash.setFlash(hitFlash);

      const sp = Math.min(1, Math.max(0, speedRatio));
      const t = elapsedSec;

      if (sp < 0.08) {
        // Calm living Camp Stables breathing idle (hooves planted cleanly >= y = 0)
        const breath = Math.sin(t * 2.1);
        const earNod = Math.sin(t * 1.15);
        bodyPivot.position.y = 26.5 + (breath * 0.5 + 0.5) * 0.55;
        bodyPivot.rotation.x = breath * 0.015;
        bodyPivot.rotation.z = 0;

        neckPivot.rotation.x = 0.04 + earNod * 0.06;
        neckPivot.rotation.y = Math.sin(t * 0.72) * 0.12;

        legFL.upper.rotation.x = 0;
        legFL.lower.rotation.x = 0;
        legFR.upper.rotation.x = 0;
        legFR.lower.rotation.x = 0;
        legHL.upper.rotation.x = 0;
        legHL.lower.rotation.x = 0;
        legHR.upper.rotation.x = 0;
        legHR.lower.rotation.x = 0;

        tailUpper.rotation.x = 0.16;
        tailUpper.rotation.z = Math.sin(t * 2.4) * 0.14;
        tailLower.rotation.x = 0.12;

        if (rider) {
          rider.cape.upper.rotation.x = 0.22 + Math.sin(t * 3.0) * 0.05;
          rider.cape.mid.rotation.x = 0.18 + Math.sin(t * 3.0 - 1.0) * 0.06;
          rider.cape.lower.rotation.x = 0.15 + Math.sin(t * 3.0 - 2.0) * 0.07;
        }
        return;
      }

      // Full rotary charge gallop!
      const phase = t * (10.5 + sp * 4.5);
      const lift = Math.abs(Math.sin(phase)) * 4.0 * sp;
      const pitch = Math.cos(phase) * 0.13 * sp;

      bodyPivot.position.y = 26.5 + lift;
      bodyPivot.rotation.x = pitch;
      bodyPivot.rotation.z = Math.sin(phase * 0.5) * 0.03 * sp;

      neckPivot.rotation.x = 0.14 * sp - pitch * 0.75;
      neckPivot.rotation.y = 0;

      // Front legs reach forward (-rotation.x) and fold knees neatly (+rotation.x on lower)
      const flA = Math.sin(phase);
      const frA = Math.sin(phase + 0.62);
      const hlA = Math.sin(phase + Math.PI);
      const hrA = Math.sin(phase + Math.PI + 0.62);

      legFL.upper.rotation.x = flA * 0.78 * sp;
      legFL.lower.rotation.x = Math.max(0, -flA) * 0.85 * sp;

      legFR.upper.rotation.x = frA * 0.78 * sp;
      legFR.lower.rotation.x = Math.max(0, -frA) * 0.85 * sp;

      legHL.upper.rotation.x = hlA * 0.72 * sp;
      legHL.lower.rotation.x = Math.max(0, hlA) * 0.65 * sp;

      legHR.upper.rotation.x = hrA * 0.72 * sp;
      legHR.lower.rotation.x = Math.max(0, hrA) * 0.65 * sp;

      // Tail streams horizontally behind
      tailUpper.rotation.x = 0.85 * sp + Math.sin(phase * 1.2) * 0.14;
      tailUpper.rotation.z = Math.sin(phase * 0.6) * 0.08;
      tailLower.rotation.x = 0.45 * sp + Math.sin(phase * 1.2 - 1.0) * 0.18;

      if (rider) {
        rider.riderGroup.rotation.x = 0.12 * sp - pitch * 0.45;
        rider.cape.upper.rotation.x = 0.78 * sp + Math.sin(t * 14.0) * 0.16;
        rider.cape.mid.rotation.x = 0.52 * sp + Math.sin(t * 14.0 - 1.0) * 0.2;
        rider.cape.lower.rotation.x = 0.36 * sp + Math.sin(t * 14.0 - 2.0) * 0.24;
      }
    },
    dispose(): void {
      disposeObject3DTree(root);
    },
  };
}
