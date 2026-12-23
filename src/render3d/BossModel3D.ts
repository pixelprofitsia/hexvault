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
 * 3D LORD FRANKENSTEIN (~108u towering gothic comic colossus, facing +Z, boots y = 0).
 * Flat-topped stitched olive-grey head, glowing red eyes, twin gold-sparking neck bolts,
 * ragged dark trenchcoat, heavy chained iron shackles, glowing crimson-gold heart crystal
 * (flaring with orbiting yellow lightning arcs in Phase 2), and a colossal rusted spiked
 * iron portcullis cleaver!
 */

export interface BossRig3D {
  root: THREE.Group;
  update(opts: {
    state: 'chase' | 'windup' | 'active' | 'recover';
    phase: 1 | 2;
    speedRatio: number;
    elapsedSec: number;
    hitFlash: boolean;
  }): void;
  dispose(): void;
}

const BOSS_PAL = {
  skinOlive: 0x6c7e65,
  skinPatch: 0x556651,
  skinPale: 0x82957b,
  stitchDark: 0x171820,
  hairBlack: 0x16151e,
  coatDark: 0x22202f,
  coatMid: 0x312e45,
  coatLining: 0x472f5c,
  ironDark: 0x2d2c36,
  ironMid: 0x4e4d5a,
  ironEdge: 0x8b909e,
  rust: 0x7c452d,
  brassGold: 0xeab538,
  sparkYellow: 0xffe24a,
  crimsonCore: 0xff2255,
  crimsonPhase2: 0xffa62b,
} as const;

/**
 * Builds a jagged multi-segment 3D comic lightning arc mesh for Phase 2 aura.
 */
function buildJaggedLightningArc(radius: number, heightSpan: number, seedOffset: number): THREE.Mesh {
  const parts: ColoredPart[] = [];
  const segCount = 6;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segCount; i++) {
    const f = i / segCount;
    const ang = seedOffset + f * 1.65;
    const rJitter = radius + Math.sin(i * 3.7 + seedOffset) * 4.5;
    const y = (f - 0.5) * heightSpan + Math.cos(i * 4.3 + seedOffset) * 3.5;
    pts.push(new THREE.Vector3(Math.cos(ang) * rJitter, y, Math.sin(ang) * rJitter));
  }

  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    dir.subVectors(b, a);
    const len = Math.max(0.5, dir.length());
    mid.addVectors(a, b).multiplyScalar(0.5);
    q.setFromUnitVectors(up, dir.clone().normalize());
    const thick = i === 0 || i === segCount - 1 ? 1.15 : 1.85;
    const m = new THREE.Matrix4().compose(mid.clone(), q.clone(), scale);
    parts.push({
      geometry: new THREE.BoxGeometry(thick, len + 0.8, thick),
      color: i % 2 === 0 ? BOSS_PAL.sparkYellow : 0xfff8c4,
      matrix: m,
    });
  }

  const mesh = buildMergedPartMesh(parts, 1.0, {
    emissive: BOSS_PAL.sparkYellow,
    emissiveIntensity: 2.8,
  });
  mesh.userData.noFlash = true;
  return mesh;
}

/**
 * Builds a dangling 4-link rusted iron chain hanging downward along -Y.
 */
function buildDanglingChain(): THREE.Group {
  const chain = new THREE.Group();
  const parts: ColoredPart[] = [];
  for (let i = 0; i < 4; i++) {
    const rotY = i % 2 === 0 ? 0 : Math.PI * 0.5;
    parts.push({
      geometry: new THREE.TorusGeometry(2.4, 0.78, 6, 10),
      color: i % 2 === 0 ? BOSS_PAL.ironMid : BOSS_PAL.rust,
      matrix: composePartMatrix(0, -2.6 - i * 3.8, 0, 0, rotY, 0, 0.78, 1.15, 0.78),
    });
  }
  chain.add(buildMergedPartMesh(parts, 1.08));
  return chain;
}

/**
 * Builds Lord Frankenstein's colossal rusted spiked iron Portcullis Cleaver (~88u long,
 * grip at origin, massive grated cleaver head extending along +Y, cutting edge facing +Z).
 */
function buildPortcullisCleaver(): {
  cleaverGroup: THREE.Group;
  runeMat: THREE.MeshToonMaterial;
} {
  const cleaverGroup = new THREE.Group();

  const parts: ColoredPart[] = [
    // Heavy spiked iron butt-cap pommel
    {
      geometry: new THREE.ConeGeometry(3.4, 7.5, 6),
      color: BOSS_PAL.ironDark,
      matrix: composePartMatrix(0, -15.5, 0, Math.PI, 0, 0),
    },
    // Massive thick iron haft
    {
      geometry: new THREE.CylinderGeometry(2.5, 2.7, 36.0, 8),
      color: BOSS_PAL.ironDark,
      matrix: composePartMatrix(0, 4.5, 0),
    },
    // Rusted iron grip collars & cross-bolster
    {
      geometry: new THREE.BoxGeometry(9.0, 4.4, 13.5),
      color: BOSS_PAL.rust,
      matrix: composePartMatrix(0, 21.5, 2.0),
    },
    // Massive heavy portcullis spine bar (back edge)
    {
      geometry: new THREE.BoxGeometry(4.4, 48.0, 6.2),
      color: BOSS_PAL.ironDark,
      matrix: composePartMatrix(0, 46.5, -4.5),
    },
    // Massive broad cleaver chopping edge plate (front +Z)
    {
      geometry: new THREE.BoxGeometry(2.8, 48.5, 8.5),
      color: BOSS_PAL.ironMid,
      matrix: composePartMatrix(0, 47.0, 9.5),
    },
    // Gleaming honed serrated cutting bevel at leading +Z edge
    {
      geometry: new THREE.BoxGeometry(1.5, 47.0, 3.6),
      color: BOSS_PAL.ironEdge,
      matrix: composePartMatrix(0, 47.0, 14.5),
    },
    // Portcullis cross-grate horizontal iron ribs (4 heavy bars bridging spine to edge)
    {
      geometry: new THREE.BoxGeometry(3.8, 4.2, 19.5),
      color: BOSS_PAL.rust,
      matrix: composePartMatrix(0, 26.5, 2.5),
    },
    {
      geometry: new THREE.BoxGeometry(3.8, 3.8, 19.5),
      color: BOSS_PAL.ironMid,
      matrix: composePartMatrix(0, 39.0, 2.5),
    },
    {
      geometry: new THREE.BoxGeometry(3.8, 3.8, 19.5),
      color: BOSS_PAL.rust,
      matrix: composePartMatrix(0, 52.0, 2.5),
    },
    {
      geometry: new THREE.BoxGeometry(4.2, 5.0, 21.0),
      color: BOSS_PAL.ironDark,
      matrix: composePartMatrix(0, 68.0, 2.8),
    },
    // Central vertical portcullis grate bar
    {
      geometry: new THREE.BoxGeometry(3.2, 42.0, 3.6),
      color: BOSS_PAL.ironMid,
      matrix: composePartMatrix(0, 47.0, 2.2),
    },
    // Brutal Portcullis Top Spikes (3 long iron spikes crowning the cleaver!)
    {
      geometry: new THREE.ConeGeometry(2.4, 11.5, 5),
      color: BOSS_PAL.ironEdge,
      matrix: composePartMatrix(0, 75.5, -4.2),
    },
    {
      geometry: new THREE.ConeGeometry(2.8, 13.5, 5),
      color: BOSS_PAL.ironEdge,
      matrix: composePartMatrix(0, 76.5, 3.0),
    },
    {
      geometry: new THREE.ConeGeometry(2.5, 11.5, 5),
      color: BOSS_PAL.ironEdge,
      matrix: composePartMatrix(0, 75.5, 10.2),
    },
    // Side iron rivets & back spine hooks
    {
      geometry: new THREE.ConeGeometry(2.2, 7.2, 5),
      color: BOSS_PAL.rust,
      matrix: composePartMatrix(0, 58.0, -9.8, -Math.PI * 0.5, 0, 0),
    },
    {
      geometry: new THREE.ConeGeometry(2.2, 7.2, 5),
      color: BOSS_PAL.rust,
      matrix: composePartMatrix(0, 37.0, -9.8, -Math.PI * 0.5, 0, 0),
    },
  ];
  cleaverGroup.add(buildMergedPartMesh(parts, 1.06));

  // Glowing molten-crimson rune inserts along the cleaver cross-ribs (flare in windup / Phase 2!)
  const runeMat = createToonMaterial(BOSS_PAL.crimsonCore, {
    emissive: BOSS_PAL.crimsonCore,
    emissiveIntensity: 1.1,
  });
  const runeGeom = new THREE.BoxGeometry(4.4, 2.0, 14.0);
  const r1 = new THREE.Mesh(runeGeom, runeMat);
  r1.position.set(0, 45.5, 2.6);
  r1.userData.noFlash = true;
  const r2 = new THREE.Mesh(runeGeom, runeMat);
  r2.position.set(0, 60.0, 2.6);
  r2.userData.noFlash = true;
  cleaverGroup.add(r1, r2);

  return { cleaverGroup, runeMat };
}

/**
 * Creates the articulated 3D LORD FRANKENSTEIN colossus boss (~108u tall, facing +Z, boots y = 0).
 */
export function createFrankensteinRig(): BossRig3D {
  const root = new THREE.Group();
  root.name = 'BossFrankenstein3D';

  // Massive boss contact shadow
  root.add(createContactShadow(32, 28));

  const body = new THREE.Group();
  root.add(body);

  // Colossal stomping pillar legs (hip pivot y = 40.0 -> heavy iron boots cleanly at y = 0!)
  const buildBossLeg = (sideSign: 1 | -1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(sideSign * 12.2, 40.0, 0);
    const parts: ColoredPart[] = [
      // Massive dark tattered thigh
      {
        geometry: new THREE.CylinderGeometry(7.8, 6.8, 17.0, 8),
        color: BOSS_PAL.coatDark,
        matrix: composePartMatrix(0, -8.0, 0),
      },
      // Riveted rusted-iron knee armor guard
      {
        geometry: new THREE.BoxGeometry(10.5, 8.4, 7.6),
        color: BOSS_PAL.ironMid,
        matrix: composePartMatrix(0, -16.8, 4.4),
      },
      {
        geometry: new THREE.BoxGeometry(3.2, 3.2, 2.2),
        color: BOSS_PAL.brassGold,
        matrix: composePartMatrix(0, -16.8, 8.4),
      },
      // Thick lower calf + iron ankle shackle band
      {
        geometry: new THREE.CylinderGeometry(6.8, 6.0, 15.0, 8),
        color: BOSS_PAL.coatMid,
        matrix: composePartMatrix(0, -24.5, 0),
      },
      {
        geometry: new THREE.TorusGeometry(6.5, 1.4, 6, 10),
        color: BOSS_PAL.rust,
        matrix: composePartMatrix(0, -29.8, 0, Math.PI * 0.5, 0, 0),
      },
      // Heavy iron-shod platform monster boot resting cleanly at y = -40.0 (world y = 0!)
      {
        geometry: new THREE.BoxGeometry(13.0, 9.6, 20.5),
        color: BOSS_PAL.ironDark,
        matrix: composePartMatrix(0, -35.2, 3.6),
      },
      // Iron toe bumper + brass rivets
      {
        geometry: new THREE.BoxGeometry(13.6, 4.4, 6.0),
        color: BOSS_PAL.ironMid,
        matrix: composePartMatrix(0, -37.2, 12.6),
      },
      {
        geometry: new THREE.BoxGeometry(13.8, 2.2, 21.0),
        color: BOSS_PAL.rust,
        matrix: composePartMatrix(0, -38.9, 3.6),
      },
    ];
    leg.add(buildMergedPartMesh(parts, 1.06));
    return leg;
  };

  const leftLeg = buildBossLeg(1);
  const rightLeg = buildBossLeg(-1);
  body.add(leftLeg, rightLeg);

  // Massive hunched stitched torso + ragged dark gothic trenchcoat (pivot y = 40.0 -> shoulders ~82u)
  const torso = new THREE.Group();
  torso.position.set(0, 40.0, 0);
  body.add(torso);

  const torsoParts: ColoredPart[] = [
    // Heavy hip pelvis & chain belt
    {
      geometry: new THREE.BoxGeometry(31.0, 11.0, 19.5),
      color: BOSS_PAL.coatDark,
      matrix: composePartMatrix(0, 4.0, 0),
    },
    {
      geometry: new THREE.BoxGeometry(33.0, 4.2, 21.0),
      color: BOSS_PAL.ironDark,
      matrix: composePartMatrix(0, 9.6, 0),
    },
    {
      geometry: new THREE.BoxGeometry(8.5, 5.4, 3.2),
      color: BOSS_PAL.brassGold,
      matrix: composePartMatrix(0, 9.6, 10.6),
    },
    // Exposed stitched olive-grey monster chest torso
    {
      geometry: new THREE.BoxGeometry(28.0, 31.0, 18.5),
      color: BOSS_PAL.skinOlive,
      matrix: composePartMatrix(0, 26.5, 1.2),
    },
    // Patchwork darker skin graft slabs across chest & belly
    {
      geometry: new THREE.BoxGeometry(13.5, 13.0, 2.2),
      color: BOSS_PAL.skinPatch,
      matrix: composePartMatrix(7.2, 32.5, 10.2),
    },
    {
      geometry: new THREE.BoxGeometry(12.5, 11.5, 2.2),
      color: BOSS_PAL.skinPale,
      matrix: composePartMatrix(-7.2, 20.0, 10.2),
    },
    // Bold comic dark suture stitches across chest
    {
      geometry: new THREE.BoxGeometry(1.6, 26.0, 2.6),
      color: BOSS_PAL.stitchDark,
      matrix: composePartMatrix(0, 26.5, 10.4),
    },
    {
      geometry: new THREE.BoxGeometry(18.0, 1.5, 2.6),
      color: BOSS_PAL.stitchDark,
      matrix: composePartMatrix(0, 18.5, 10.4),
    },
    {
      geometry: new THREE.BoxGeometry(6.0, 1.4, 2.8),
      color: BOSS_PAL.ironEdge,
      matrix: composePartMatrix(0, 36.0, 10.6),
    },
    // Recessed dark iron rib-frame around the glowing Heart Crystal
    {
      geometry: new THREE.TorusGeometry(6.2, 1.35, 6, 8),
      color: BOSS_PAL.ironDark,
      matrix: composePartMatrix(0, 28.0, 10.8),
    },
    // Ragged gothic trenchcoat outer chest flaps (open front showing chest crystal!)
    {
      geometry: new THREE.BoxGeometry(12.5, 34.0, 23.0),
      color: BOSS_PAL.coatDark,
      matrix: composePartMatrix(14.5, 25.5, -1.2, 0, 0, -0.06),
    },
    {
      geometry: new THREE.BoxGeometry(12.5, 34.0, 23.0),
      color: BOSS_PAL.coatDark,
      matrix: composePartMatrix(-14.5, 25.5, -1.2, 0, 0, 0.06),
    },
    // Broad coat back & hunched monster trapezius hump
    {
      geometry: new THREE.BoxGeometry(42.0, 32.0, 12.0),
      color: BOSS_PAL.coatDark,
      matrix: composePartMatrix(0, 26.5, -8.5),
    },
    {
      geometry: new THREE.BoxGeometry(36.0, 12.0, 18.0),
      color: BOSS_PAL.coatMid,
      matrix: composePartMatrix(0, 40.0, -3.5),
    },
    // Dramatic popped gothic trenchcoat lapels & high collar behind head
    {
      geometry: new THREE.BoxGeometry(6.0, 18.0, 5.5),
      color: BOSS_PAL.coatLining,
      matrix: composePartMatrix(10.5, 33.5, 9.6, 0, -0.25, -0.22),
    },
    {
      geometry: new THREE.BoxGeometry(6.0, 18.0, 5.5),
      color: BOSS_PAL.coatLining,
      matrix: composePartMatrix(-10.5, 33.5, 9.6, 0, 0.25, 0.22),
    },
    {
      geometry: new THREE.BoxGeometry(28.0, 15.0, 4.2),
      color: BOSS_PAL.coatMid,
      matrix: composePartMatrix(0, 46.5, -10.5, -0.28, 0, 0),
    },
    // Bolted rusted-iron monster shoulder plates
    {
      geometry: new THREE.BoxGeometry(14.5, 8.0, 20.0),
      color: BOSS_PAL.ironMid,
      matrix: composePartMatrix(22.0, 41.0, 0, 0, 0, -0.22),
    },
    {
      geometry: new THREE.BoxGeometry(14.5, 8.0, 20.0),
      color: BOSS_PAL.ironMid,
      matrix: composePartMatrix(-22.0, 41.0, 0, 0, 0, 0.22),
    },
    {
      geometry: new THREE.ConeGeometry(2.6, 7.5, 5),
      color: BOSS_PAL.rust,
      matrix: composePartMatrix(24.5, 46.8, 0, 0, 0, -0.22),
    },
    {
      geometry: new THREE.ConeGeometry(2.6, 7.5, 5),
      color: BOSS_PAL.rust,
      matrix: composePartMatrix(-24.5, 46.8, 0, 0, 0, 0.22),
    },
  ];
  torso.add(buildMergedPartMesh(torsoParts, 1.05));

  // Articulated ragged gothic trenchcoat tails (sway dynamically with stomp & smash)
  const buildCoatTail = (w: number, h: number, x: number, z: number, ry: number): THREE.Group => {
    const tail = new THREE.Group();
    tail.position.set(x, 8.0, z);
    tail.rotation.y = ry;
    const parts: ColoredPart[] = [
      {
        geometry: new THREE.BoxGeometry(w, h, 2.4),
        color: BOSS_PAL.coatDark,
        matrix: composePartMatrix(0, -h * 0.5, 0),
      },
      // Torn purple-slate inner coat lining
      {
        geometry: new THREE.BoxGeometry(w * 0.88, h * 0.9, 1.4),
        color: BOSS_PAL.coatLining,
        matrix: composePartMatrix(0, -h * 0.48, 0.9),
      },
      // Ragged notched bottom hem teeth
      {
        geometry: new THREE.ConeGeometry(w * 0.26, 6.0, 4),
        color: BOSS_PAL.coatDark,
        matrix: composePartMatrix(-w * 0.26, -h - 2.2, 0, Math.PI, 0, 0),
      },
      {
        geometry: new THREE.ConeGeometry(w * 0.26, 7.5, 4),
        color: BOSS_PAL.coatDark,
        matrix: composePartMatrix(w * 0.24, -h - 2.8, 0, Math.PI, 0, 0),
      },
    ];
    tail.add(buildMergedPartMesh(parts, 1.06));
    return tail;
  };

  const coatTailBack = buildCoatTail(28.0, 26.0, 0, -11.0, 0);
  const coatTailLeft = buildCoatTail(14.5, 25.0, 15.5, -2.5, Math.PI * 0.38);
  const coatTailRight = buildCoatTail(14.5, 25.0, -15.5, -2.5, -Math.PI * 0.38);
  torso.add(coatTailBack, coatTailLeft, coatTailRight);

  // Glowing Crimson-Gold Chest Heart Crystal
  const heartMat = createToonMaterial(BOSS_PAL.crimsonCore, {
    emissive: BOSS_PAL.crimsonCore,
    emissiveIntensity: 1.9,
  });
  const heartCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(5.6, 0), heartMat);
  heartCrystal.position.set(0, 28.0, 12.8);
  heartCrystal.scale.set(0.95, 1.28, 0.72);
  heartCrystal.userData.noFlash = true;
  torso.add(heartCrystal);

  // Iconic Flat-Topped Square Stitched Head + Twin Gold-Sparking Neck Bolts
  // World height: torso (40.0) + headPivot (44.0) + flat cranium top (24.0) = EXACT 108.0u!
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 44.0, 3.0);
  torso.add(headPivot);

  const headParts: ColoredPart[] = [
    // Thick stitched olive neck
    {
      geometry: new THREE.CylinderGeometry(7.2, 8.4, 8.0, 8),
      color: BOSS_PAL.skinPatch,
      matrix: composePartMatrix(0, 3.2, -0.5),
    },
    // TWIN HUGE BRASS-GOLD NECK BOLTS jutting cleanly out ±X!
    {
      geometry: new THREE.CylinderGeometry(2.3, 2.3, 29.0, 8),
      color: BOSS_PAL.brassGold,
      matrix: composePartMatrix(0, 3.5, -0.5, 0, 0, Math.PI * 0.5),
    },
    {
      geometry: new THREE.CylinderGeometry(3.8, 3.8, 3.6, 6),
      color: BOSS_PAL.brassGold,
      matrix: composePartMatrix(14.6, 3.5, -0.5, 0, 0, Math.PI * 0.5),
    },
    {
      geometry: new THREE.CylinderGeometry(3.8, 3.8, 3.6, 6),
      color: BOSS_PAL.brassGold,
      matrix: composePartMatrix(-14.6, 3.5, -0.5, 0, 0, Math.PI * 0.5),
    },
    // Iconic Flat-Topped Square Monster Cranium (top flat slab at y = 24.0 -> world y = 108.0u!)
    {
      geometry: new THREE.BoxGeometry(17.8, 17.5, 16.5),
      color: BOSS_PAL.skinOlive,
      matrix: composePartMatrix(0, 14.8, 0.6),
    },
    // Heavy protruding square brow ridge
    {
      geometry: new THREE.BoxGeometry(19.0, 4.4, 5.2),
      color: BOSS_PAL.skinPale,
      matrix: composePartMatrix(0, 17.6, 7.6),
    },
    // Flat-topped black gothic hair slab + jagged brow fringe
    {
      geometry: new THREE.BoxGeometry(18.8, 3.4, 17.5),
      color: BOSS_PAL.hairBlack,
      matrix: composePartMatrix(0, 22.8, 0.4),
    },
    {
      geometry: new THREE.BoxGeometry(18.4, 2.4, 2.4),
      color: BOSS_PAL.hairBlack,
      matrix: composePartMatrix(0, 21.0, 8.6),
    },
    // Bold horizontal forehead surgical suture scar + iron staples
    {
      geometry: new THREE.BoxGeometry(14.5, 1.3, 1.6),
      color: BOSS_PAL.stitchDark,
      matrix: composePartMatrix(0, 20.0, 9.0),
    },
    {
      geometry: new THREE.BoxGeometry(1.1, 3.0, 1.8),
      color: BOSS_PAL.ironEdge,
      matrix: composePartMatrix(-4.2, 20.0, 9.2),
    },
    {
      geometry: new THREE.BoxGeometry(1.1, 3.0, 1.8),
      color: BOSS_PAL.ironEdge,
      matrix: composePartMatrix(0.4, 20.0, 9.2),
    },
    {
      geometry: new THREE.BoxGeometry(1.1, 3.0, 1.8),
      color: BOSS_PAL.ironEdge,
      matrix: composePartMatrix(4.8, 20.0, 9.2),
    },
    // Sunken dark eye socket recess
    {
      geometry: new THREE.BoxGeometry(14.0, 3.8, 2.0),
      color: BOSS_PAL.stitchDark,
      matrix: composePartMatrix(0, 14.6, 8.4),
    },
    // Heavy grim bolted lower jaw & mouth scar
    {
      geometry: new THREE.BoxGeometry(15.2, 5.4, 14.2),
      color: BOSS_PAL.skinPatch,
      matrix: composePartMatrix(0, 7.6, 1.8),
    },
    {
      geometry: new THREE.BoxGeometry(10.6, 1.5, 1.8),
      color: BOSS_PAL.stitchDark,
      matrix: composePartMatrix(0, 8.6, 8.8),
    },
  ];
  headPivot.add(buildMergedPartMesh(headParts, 1.06));

  // Glowing piercing red monster eyes
  const eyeMat = createToonMaterial(BOSS_PAL.crimsonCore, {
    emissive: BOSS_PAL.crimsonCore,
    emissiveIntensity: 2.6,
  });
  const eyeGeom = new THREE.BoxGeometry(3.4, 2.0, 1.6);
  const eyeLeft = new THREE.Mesh(eyeGeom, eyeMat);
  eyeLeft.position.set(3.8, 14.7, 9.2);
  eyeLeft.rotation.z = -0.16;
  eyeLeft.userData.noFlash = true;
  const eyeRight = new THREE.Mesh(eyeGeom, eyeMat);
  eyeRight.position.set(-3.8, 14.7, 9.2);
  eyeRight.rotation.z = 0.16;
  eyeRight.userData.noFlash = true;
  headPivot.add(eyeLeft, eyeRight);

  // Glowing gold-yellow electric spark orbs on both neck bolt tips
  const sparkMat = createToonMaterial(BOSS_PAL.sparkYellow, {
    emissive: BOSS_PAL.sparkYellow,
    emissiveIntensity: 2.2,
  });
  const sparkGeom = new THREE.OctahedronGeometry(3.0, 0);
  const sparkLeft = new THREE.Mesh(sparkGeom, sparkMat);
  sparkLeft.position.set(17.2, 3.5, -0.5);
  sparkLeft.userData.noFlash = true;
  const sparkRight = new THREE.Mesh(sparkGeom, sparkMat);
  sparkRight.position.set(-17.2, 3.5, -0.5);
  sparkRight.userData.noFlash = true;
  headPivot.add(sparkLeft, sparkRight);

  // Massive Arms + Heavy Chained Iron Wrist Shackles
  const buildBossArm = (sideSign: 1 | -1): { armPivot: THREE.Group; chain: THREE.Group } => {
    const armPivot = new THREE.Group();
    armPivot.position.set(sideSign * 24.5, 36.5, 1.0);
    const parts: ColoredPart[] = [
      // Ragged coat upper arm sleeve
      {
        geometry: new THREE.CylinderGeometry(6.8, 5.8, 18.0, 8),
        color: BOSS_PAL.coatDark,
        matrix: composePartMatrix(0, -8.0, 0),
      },
      // Massive stitched olive-grey monster forearm
      {
        geometry: new THREE.CylinderGeometry(6.0, 6.6, 17.5, 8),
        color: BOSS_PAL.skinOlive,
        matrix: composePartMatrix(0, -24.0, 2.2, -0.24, 0, 0),
      },
      // Forearm dark stitch scar
      {
        geometry: new THREE.BoxGeometry(1.4, 12.0, 1.4),
        color: BOSS_PAL.stitchDark,
        matrix: composePartMatrix(sideSign * 5.8, -23.5, 3.5, -0.24, 0, 0),
      },
      // Heavy rusted IRON WRIST SHACKLE CUFF
      {
        geometry: new THREE.CylinderGeometry(7.6, 7.6, 5.6, 10),
        color: BOSS_PAL.ironMid,
        matrix: composePartMatrix(0, -30.5, 3.8, -0.24, 0, 0),
      },
      {
        geometry: new THREE.TorusGeometry(7.8, 1.15, 6, 10),
        color: BOSS_PAL.rust,
        matrix: composePartMatrix(0, -30.5, 3.8, Math.PI * 0.5 - 0.24, 0, 0),
      },
      // Massive monstrous clenched fist
      {
        geometry: new THREE.BoxGeometry(10.5, 10.2, 11.2),
        color: BOSS_PAL.skinPatch,
        matrix: composePartMatrix(0, -37.2, 5.6),
      },
    ];
    armPivot.add(buildMergedPartMesh(parts, 1.06));

    const chain = buildDanglingChain();
    chain.position.set(sideSign * 3.5, -31.8, 3.0);
    armPivot.add(chain);

    return { armPivot, chain };
  };

  // Character's LEFT arm (+X): heavy chained monster claw fist
  const leftArm = buildBossArm(1);
  torso.add(leftArm.armPivot);

  // Character's RIGHT arm (-X): colossal Rusted Spiked Iron Portcullis Cleaver!
  const rightArm = buildBossArm(-1);
  torso.add(rightArm.armPivot);

  const { cleaverGroup, runeMat } = buildPortcullisCleaver();
  cleaverGroup.position.set(-1.0, -37.0, 7.0);
  // Default menacing carried angle pointing forward-outward
  cleaverGroup.rotation.set(1.12, 0.0, 0.14);
  rightArm.armPivot.add(cleaverGroup);

  // Phase 2 Orbiting Yellow-Gold Jagged Lightning Arcs (hidden in Phase 1!)
  const phase2LightningGroup = new THREE.Group();
  phase2LightningGroup.position.set(0, 32.0, 0);
  phase2LightningGroup.visible = false;
  torso.add(phase2LightningGroup);

  const arc1 = buildJaggedLightningArc(28.0, 34.0, 0.0);
  const arc2 = buildJaggedLightningArc(31.0, 30.0, (Math.PI * 2) / 3);
  const arc3 = buildJaggedLightningArc(26.0, 38.0, (Math.PI * 4) / 3);
  phase2LightningGroup.add(arc1, arc2, arc3);

  const flash = createRigFlashController(root);

  // Internal smoothly blended pose scalars (zero GC)
  let curTorsoX = 0.08;
  let curTorsoY = 0;
  let curRightArmX = -0.45;
  let curRightArmZ = -0.14;
  let curLeftArmX = -0.35;
  let curLeftArmZ = 0.16;
  let curCleaverX = 1.12;

  return {
    root,
    update(opts): void {
      flash.setFlash(opts.hitFlash);

      const t = opts.elapsedSec;
      const sp = Math.min(1, Math.max(0, opts.speedRatio));
      const isP2 = opts.phase === 2;
      const strideRate = isP2 ? 7.6 : 5.8;
      const stomp = Math.sin(t * strideRate) * sp;
      const stompCos = Math.cos(t * strideRate) * sp;
      const breath = Math.sin(t * (isP2 ? 4.8 : 2.8));

      // Target pose by Boss combat state
      let tgtTorsoX = 0.1 + breath * 0.03;
      let tgtTorsoY = stomp * 0.12;
      let tgtRightArmX = -0.42 + stomp * 0.45;
      let tgtRightArmZ = -0.14;
      let tgtLeftArmX = -0.38 - stomp * 0.45;
      let tgtLeftArmZ = 0.18;
      let tgtCleaverX = 1.12;
      let shakeX = 0;

      if (opts.state === 'windup') {
        // Towering unmistakable overhead cleave telegraph!
        tgtTorsoX = -0.24;
        tgtTorsoY = -0.36;
        tgtRightArmX = -2.68; // Cleaver hoisted STRAIGHT HIGH OVERHEAD!
        tgtRightArmZ = -0.32;
        tgtLeftArmX = -1.25;
        tgtLeftArmZ = 0.52;
        tgtCleaverX = 0.65;
        // High-tension comic tremor during windup
        shakeX = Math.sin(t * 48.0) * 1.1;
      } else if (opts.state === 'active') {
        // Brutal downward slam / forward cleave sweep!
        tgtTorsoX = 0.36;
        tgtTorsoY = 0.44;
        tgtRightArmX = -0.22;
        tgtRightArmZ = 0.24;
        tgtLeftArmX = 0.32;
        tgtLeftArmZ = 0.38;
        tgtCleaverX = 1.65;
      } else if (opts.state === 'recover') {
        // Heavy hunched breathing recovery
        tgtTorsoX = 0.22 + breath * 0.05;
        tgtTorsoY = 0.15;
        tgtRightArmX = -0.18;
        tgtRightArmZ = -0.08;
        tgtLeftArmX = -0.15;
        tgtLeftArmZ = 0.14;
        tgtCleaverX = 1.48;
      }

      // Snappy yet weighty lerp (no dt needed — deterministic smooth 0.24 blend per frame)
      const k = opts.state === 'active' ? 0.38 : 0.22;
      curTorsoX += (tgtTorsoX - curTorsoX) * k;
      curTorsoY += (tgtTorsoY - curTorsoY) * k;
      curRightArmX += (tgtRightArmX - curRightArmX) * k;
      curRightArmZ += (tgtRightArmZ - curRightArmZ) * k;
      curLeftArmX += (tgtLeftArmX - curLeftArmX) * k;
      curLeftArmZ += (tgtLeftArmZ - curLeftArmZ) * k;
      curCleaverX += (tgtCleaverX - curCleaverX) * k;

      // Apply body stomp & roll
      const isMovingState = opts.state === 'chase';
      const moveScale = isMovingState ? sp : 0.15;
      body.position.x = shakeX;
      body.position.y = Math.abs(stompCos) * 3.2 * moveScale;

      torso.rotation.x = curTorsoX;
      torso.rotation.y = curTorsoY;
      torso.rotation.z = stomp * 0.085 * moveScale;

      // Heavy leg stomp (planted solidly during windup/active slam!)
      leftLeg.rotation.x = -stomp * 0.52 * moveScale;
      rightLeg.rotation.x = stomp * 0.52 * moveScale;

      // Head tracks forward menacingly, tilts up during overhead roar
      headPivot.rotation.y = -curTorsoY * 0.65;
      headPivot.rotation.x = opts.state === 'windup' ? -0.22 : -curTorsoX * 0.45;

      // Apply arms & colossal portcullis cleaver
      rightArm.armPivot.rotation.x = curRightArmX;
      rightArm.armPivot.rotation.z = curRightArmZ;
      cleaverGroup.rotation.x = curCleaverX;

      leftArm.armPivot.rotation.x = curLeftArmX;
      leftArm.armPivot.rotation.z = curLeftArmZ;

      // Dangling wrist chains swing counter to arm angles
      rightArm.chain.rotation.x = -curRightArmX * 0.72 + Math.sin(t * 7.5) * 0.18;
      leftArm.chain.rotation.x = -curLeftArmX * 0.72 + Math.cos(t * 7.2) * 0.18;

      // Ragged trenchcoat tails billow with stomping & slams
      const coatFlare = 0.16 + moveScale * 0.25 + (opts.state === 'active' ? 0.35 : 0);
      coatTailBack.rotation.x = coatFlare + Math.sin(t * 6.0) * 0.12;
      coatTailLeft.rotation.z = -coatFlare * 0.65 + Math.cos(t * 5.8) * 0.08;
      coatTailRight.rotation.z = coatFlare * 0.65 - Math.cos(t * 5.8) * 0.08;

      // Heart crystal, eyes, neck bolts & cleaver runes glow intensity
      const windupBoost = opts.state === 'windup' || opts.state === 'active' ? 1.4 : 0;
      const heartPulse = 0.5 + 0.5 * Math.sin(t * (isP2 ? 12.0 : 5.5));
      heartCrystal.rotation.y = t * (isP2 ? 3.2 : 1.1);
      const heartScale = (isP2 ? 1.18 : 1.0) + heartPulse * 0.16;
      heartCrystal.scale.set(0.95 * heartScale, 1.28 * heartScale, 0.72 * heartScale);
      heartMat.color.setHex(isP2 ? BOSS_PAL.crimsonPhase2 : BOSS_PAL.crimsonCore);
      heartMat.emissive.setHex(isP2 ? BOSS_PAL.sparkYellow : BOSS_PAL.crimsonCore);
      heartMat.emissiveIntensity = (isP2 ? 2.8 : 1.5) + heartPulse * 1.1 + windupBoost;

      eyeMat.emissiveIntensity = (isP2 ? 3.5 : 2.3) + windupBoost * 0.7;
      runeMat.emissiveIntensity = (isP2 ? 2.4 : 0.7) + windupBoost * 1.5;

      // Twin neck bolt electric sparks crackle brightly in windup & Phase 2
      const sparkScale = (isP2 ? 1.35 : 0.75) + (opts.state === 'windup' ? 0.55 : 0) + Math.abs(Math.sin(t * 19.0)) * 0.4;
      sparkLeft.scale.setScalar(sparkScale);
      sparkRight.scale.setScalar(sparkScale);
      sparkLeft.rotation.y = t * 7.0;
      sparkRight.rotation.y = -t * 7.0;
      sparkMat.emissiveIntensity = (isP2 ? 3.2 : 1.4) + windupBoost * 1.2;

      // Phase 2 orbiting jagged yellow-gold lightning arcs!
      phase2LightningGroup.visible = isP2;
      if (isP2) {
        phase2LightningGroup.rotation.y = t * 4.2;
        arc1.visible = Math.sin(t * 37.0) > -0.45;
        arc2.visible = Math.sin(t * 43.0 + 2.1) > -0.45;
        arc3.visible = Math.sin(t * 29.0 + 4.2) > -0.45;
        arc1.rotation.z = Math.sin(t * 11.0) * 0.25;
        arc2.rotation.x = Math.cos(t * 13.0) * 0.25;
        arc3.rotation.z = -Math.sin(t * 9.5) * 0.28;
      }
    },
    dispose(): void {
      disposeObject3DTree(root);
    },
  };
}

// =============================================================================
// 3D ARCH-DEMON MALAKOR — INFERNAL SOVEREIGN (~114u Towering Wingless Mage Boss)
// Matches assets/blender-refs-lowpoly/sheets/18_infernal_sovereign_lowpoly.jpg
// and 19_demon_weapons_lowpoly.jpg (Molten Rune Scepter).
// =============================================================================

const MALAKOR_PAL = {
  obsidian: 0x201d26,
  obsidianMid: 0x35313e,
  bronze: 0x7d6146,
  bronzeBright: 0xa6835c,
  crimsonRobe: 0x6b1e29,
  ashFace: 0x4b4c57,
  hornBlack: 0x16141b,
  lavaOrange: 0xff5e00,
  lavaGold: 0xffc83d,
  hellCrimson: 0xff2244,
} as const;

function buildMoltenRuneScepter(): {
  scepterGroup: THREE.Group;
  orbMesh: THREE.Mesh;
  orbMat: THREE.MeshToonMaterial;
} {
  const scepterGroup = new THREE.Group();
  const parts: ColoredPart[] = [
    // Pointed obsidian butt spike
    {
      geometry: new THREE.ConeGeometry(2.8, 9.0, 5),
      color: MALAKOR_PAL.obsidianMid,
      matrix: composePartMatrix(0, -19.5, 0, Math.PI, 0, 0),
    },
    // Towering gothic obsidian & bronze staff shaft
    {
      geometry: new THREE.CylinderGeometry(2.1, 2.3, 66.0, 7),
      color: MALAKOR_PAL.obsidian,
      matrix: composePartMatrix(0, 17.0, 0),
    },
    // Bronze grip rings
    {
      geometry: new THREE.CylinderGeometry(2.8, 2.8, 3.2, 7),
      color: MALAKOR_PAL.bronze,
      matrix: composePartMatrix(0, 2.0, 0),
    },
    {
      geometry: new THREE.CylinderGeometry(2.8, 2.8, 3.2, 7),
      color: MALAKOR_PAL.bronze,
      matrix: composePartMatrix(0, 24.0, 0),
    },
    {
      geometry: new THREE.BoxGeometry(6.8, 7.2, 6.8),
      color: MALAKOR_PAL.bronze,
      matrix: composePartMatrix(0, 51.0, 0),
    },
    // Sweeping twin horned obsidian crescent blades cradling the sun-lava orb!
    {
      geometry: new THREE.BoxGeometry(3.8, 20.0, 4.4),
      color: MALAKOR_PAL.obsidianMid,
      matrix: composePartMatrix(-8.8, 62.0, 0, 0, 0, 0.36),
    },
    {
      geometry: new THREE.BoxGeometry(3.8, 20.0, 4.4),
      color: MALAKOR_PAL.obsidianMid,
      matrix: composePartMatrix(8.8, 62.0, 0, 0, 0, -0.36),
    },
    {
      geometry: new THREE.ConeGeometry(2.6, 13.0, 4),
      color: MALAKOR_PAL.bronzeBright,
      matrix: composePartMatrix(-10.5, 76.0, 0, 0, 0, -0.18),
    },
    {
      geometry: new THREE.ConeGeometry(2.6, 13.0, 4),
      color: MALAKOR_PAL.bronzeBright,
      matrix: composePartMatrix(10.5, 76.0, 0, 0, 0, 0.18),
    },
  ];
  scepterGroup.add(buildMergedPartMesh(parts, 1.06));

  const orbMat = createToonMaterial(MALAKOR_PAL.lavaOrange, {
    emissive: MALAKOR_PAL.lavaOrange,
    emissiveIntensity: 2.2,
  });
  const orbMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(6.6, 0), orbMat);
  orbMesh.position.set(0, 64.5, 0);
  orbMesh.userData.noFlash = true;
  scepterGroup.add(orbMesh);

  return { scepterGroup, orbMesh, orbMat };
}

/**
 * Creates the articulated 3D ARCH-DEMON MALAKOR (Infernal Sovereign, ~114u tall, facing +Z, boots y = 0).
 * Wingless Huge Demon Mage Boss: triple-branching obsidian crown horns, blazing furnace core,
 * upswept lava-veined horned pauldrons, crimson war-skirt, and colossal Molten Rune Scepter!
 */
export function createInfernalSovereignRig(): BossRig3D {
  const root = new THREE.Group();
  root.name = 'BossInfernalSovereign3D';

  root.add(createContactShadow(34, 30));

  const body = new THREE.Group();
  root.add(body);

  // Armored gothic legs & pointed bronze-trimmed sabatons at y = 0
  const buildDemonLeg = (sideSign: 1 | -1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(sideSign * 11.4, 42.0, 0);
    const parts: ColoredPart[] = [
      {
        geometry: new THREE.CylinderGeometry(7.0, 6.0, 19.0, 7),
        color: MALAKOR_PAL.obsidian,
        matrix: composePartMatrix(0, -9.0, 0),
      },
      {
        geometry: new THREE.BoxGeometry(9.6, 8.6, 8.2),
        color: MALAKOR_PAL.bronze,
        matrix: composePartMatrix(0, -18.5, 3.8),
      },
      {
        geometry: new THREE.CylinderGeometry(6.2, 5.4, 15.5, 7),
        color: MALAKOR_PAL.obsidianMid,
        matrix: composePartMatrix(0, -27.5, 0),
      },
      {
        geometry: new THREE.BoxGeometry(11.4, 8.8, 19.5),
        color: MALAKOR_PAL.obsidian,
        matrix: composePartMatrix(0, -37.6, 3.6),
      },
      {
        geometry: new THREE.ConeGeometry(5.6, 9.0, 4),
        color: MALAKOR_PAL.bronze,
        matrix: composePartMatrix(0, -38.8, 14.2, Math.PI * 0.5, 0, 0),
      },
    ];
    leg.add(buildMergedPartMesh(parts, 1.06));
    return leg;
  };

  const leftLeg = buildDemonLeg(1);
  const rightLeg = buildDemonLeg(-1);
  body.add(leftLeg, rightLeg);

  // Sculpted obsidian & bronze-ribbed torso (pivot y = 42.0)
  const torso = new THREE.Group();
  torso.position.set(0, 42.0, 0);
  body.add(torso);

  const torsoParts: ColoredPart[] = [
    // Regal bronze diamond belt & obsidian hip plate
    {
      geometry: new THREE.BoxGeometry(28.0, 10.0, 17.5),
      color: MALAKOR_PAL.obsidian,
      matrix: composePartMatrix(0, 4.5, 0),
    },
    {
      geometry: new THREE.OctahedronGeometry(5.6, 0),
      color: MALAKOR_PAL.bronzeBright,
      matrix: composePartMatrix(0, 8.2, 9.8, 0, 0, 0, 0.9, 1.25, 0.55),
    },
    // Obsidian armored torso cuirass
    {
      geometry: new THREE.BoxGeometry(30.0, 34.0, 19.0),
      color: MALAKOR_PAL.obsidian,
      matrix: composePartMatrix(0, 26.5, 0.6),
    },
    // Bronze skeletal ribcage armor bars framing chest furnace core
    {
      geometry: new THREE.BoxGeometry(24.0, 2.6, 3.0),
      color: MALAKOR_PAL.bronze,
      matrix: composePartMatrix(0, 33.5, 10.6, 0, 0, 0.08),
    },
    {
      geometry: new THREE.BoxGeometry(22.0, 2.6, 3.0),
      color: MALAKOR_PAL.bronze,
      matrix: composePartMatrix(0, 27.5, 10.8),
    },
    {
      geometry: new THREE.BoxGeometry(19.0, 2.6, 3.0),
      color: MALAKOR_PAL.bronze,
      matrix: composePartMatrix(0, 21.5, 10.6),
    },
    // High spiked gothic collar behind head with crimson inner lining
    {
      geometry: new THREE.BoxGeometry(26.0, 16.0, 4.0),
      color: MALAKOR_PAL.obsidianMid,
      matrix: composePartMatrix(0, 48.0, -9.8, -0.25, 0, 0),
    },
    {
      geometry: new THREE.BoxGeometry(22.5, 14.0, 2.2),
      color: MALAKOR_PAL.crimsonRobe,
      matrix: composePartMatrix(0, 47.6, -7.8, -0.25, 0, 0),
    },
    // Dramatic upswept horned obsidian shoulder pauldrons with lava rune cracks!
    {
      geometry: new THREE.BoxGeometry(19.0, 7.6, 20.0),
      color: MALAKOR_PAL.obsidianMid,
      matrix: composePartMatrix(22.5, 42.5, 0, 0, 0, 0.28),
    },
    {
      geometry: new THREE.BoxGeometry(19.0, 7.6, 20.0),
      color: MALAKOR_PAL.obsidianMid,
      matrix: composePartMatrix(-22.5, 42.5, 0, 0, 0, -0.28),
    },
    {
      geometry: new THREE.BoxGeometry(15.0, 2.0, 21.2),
      color: MALAKOR_PAL.lavaOrange,
      matrix: composePartMatrix(22.5, 43.2, 0, 0, 0, 0.28),
    },
    {
      geometry: new THREE.BoxGeometry(15.0, 2.0, 21.2),
      color: MALAKOR_PAL.lavaOrange,
      matrix: composePartMatrix(-22.5, 43.2, 0, 0, 0, -0.28),
    },
    // Towering upswept pauldron horn blades
    {
      geometry: new THREE.ConeGeometry(3.4, 15.5, 4),
      color: MALAKOR_PAL.bronzeBright,
      matrix: composePartMatrix(31.2, 51.5, 0, 0, 0, -0.35),
    },
    {
      geometry: new THREE.ConeGeometry(3.4, 15.5, 4),
      color: MALAKOR_PAL.bronzeBright,
      matrix: composePartMatrix(-31.2, 51.5, 0, 0, 0, 0.35),
    },
  ];
  torso.add(buildMergedPartMesh(torsoParts, 1.05));

  // Articulated layered crimson-lined ceremonial war-skirt panels
  const buildSkirtPanel = (w: number, h: number, x: number, z: number, ry: number): THREE.Group => {
    const panel = new THREE.Group();
    panel.position.set(x, 6.0, z);
    panel.rotation.y = ry;
    const parts: ColoredPart[] = [
      {
        geometry: new THREE.BoxGeometry(w, h, 2.6),
        color: MALAKOR_PAL.obsidian,
        matrix: composePartMatrix(0, -h * 0.5, 0),
      },
      {
        geometry: new THREE.BoxGeometry(w * 0.85, h * 0.92, 1.6),
        color: MALAKOR_PAL.crimsonRobe,
        matrix: composePartMatrix(0, -h * 0.48, 1.1),
      },
      {
        geometry: new THREE.ConeGeometry(w * 0.3, 8.0, 4),
        color: MALAKOR_PAL.obsidian,
        matrix: composePartMatrix(0, -h - 3.2, 0, Math.PI, 0, 0),
      },
    ];
    panel.add(buildMergedPartMesh(parts, 1.06));
    return panel;
  };
  const skirtBack = buildSkirtPanel(28.0, 32.0, 0, -10.2, 0);
  const skirtLeft = buildSkirtPanel(15.5, 30.0, 14.8, -1.5, Math.PI * 0.42);
  const skirtRight = buildSkirtPanel(15.5, 30.0, -14.8, -1.5, -Math.PI * 0.42);
  const skirtFrontTabard = buildSkirtPanel(11.0, 28.0, 0, 10.0, 0);
  torso.add(skirtBack, skirtLeft, skirtRight, skirtFrontTabard);

  // Blazing Volcanic Chest Furnace Crystal Core
  const furnaceMat = createToonMaterial(MALAKOR_PAL.lavaOrange, {
    emissive: MALAKOR_PAL.lavaOrange,
    emissiveIntensity: 2.4,
  });
  const furnaceCore = new THREE.Mesh(new THREE.OctahedronGeometry(6.0, 0), furnaceMat);
  furnaceCore.position.set(0, 29.0, 12.2);
  furnaceCore.scale.set(0.92, 1.4, 0.72);
  furnaceCore.userData.noFlash = true;
  torso.add(furnaceCore);

  // Regal Demonic Head + Iconic Triple-Branching Obsidian Horn Crown (top ~114u!)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 45.0, 2.2);
  torso.add(headPivot);

  const headParts: ColoredPart[] = [
    {
      geometry: new THREE.CylinderGeometry(6.4, 7.6, 8.0, 7),
      color: MALAKOR_PAL.ashFace,
      matrix: composePartMatrix(0, 3.0, -0.4),
    },
    {
      geometry: new THREE.BoxGeometry(14.0, 16.0, 14.5),
      color: MALAKOR_PAL.ashFace,
      matrix: composePartMatrix(0, 13.5, 0.8),
    },
    // Sharp obsidian brow & cheek armor ridge
    {
      geometry: new THREE.BoxGeometry(15.4, 4.4, 15.2),
      color: MALAKOR_PAL.obsidian,
      matrix: composePartMatrix(0, 18.2, 0.6),
    },
    // TRIPLE-BRANCHING OBSIDIAN CROWN HORNS reaching y = 27 -> world ~114u!
    // Center crown horns
    {
      geometry: new THREE.ConeGeometry(2.5, 16.0, 5),
      color: MALAKOR_PAL.hornBlack,
      matrix: composePartMatrix(-4.6, 26.2, 0.5, -0.14, 0, 0.18),
    },
    {
      geometry: new THREE.ConeGeometry(2.5, 16.0, 5),
      color: MALAKOR_PAL.hornBlack,
      matrix: composePartMatrix(4.6, 26.2, 0.5, -0.14, 0, -0.18),
    },
    // Outer sweeping regal demon horns
    {
      geometry: new THREE.ConeGeometry(2.8, 19.5, 5),
      color: MALAKOR_PAL.obsidianMid,
      matrix: composePartMatrix(-11.2, 24.5, -0.6, -0.22, 0, 0.58),
    },
    {
      geometry: new THREE.ConeGeometry(2.8, 19.5, 5),
      color: MALAKOR_PAL.obsidianMid,
      matrix: composePartMatrix(11.2, 24.5, -0.6, -0.22, 0, -0.58),
    },
    // Lower side horn prongs
    {
      geometry: new THREE.ConeGeometry(2.0, 11.5, 4),
      color: MALAKOR_PAL.bronze,
      matrix: composePartMatrix(-13.6, 17.8, 1.2, 0.1, 0, 0.95),
    },
    {
      geometry: new THREE.ConeGeometry(2.0, 11.5, 4),
      color: MALAKOR_PAL.bronze,
      matrix: composePartMatrix(13.6, 17.8, 1.2, 0.1, 0, -0.95),
    },
  ];
  headPivot.add(buildMergedPartMesh(headParts, 1.06));

  // Blazing molten-gold Arch-Demon eyes
  const eyeMat = createToonMaterial(MALAKOR_PAL.lavaGold, {
    emissive: MALAKOR_PAL.lavaOrange,
    emissiveIntensity: 3.0,
  });
  const eyeGeom = new THREE.BoxGeometry(3.2, 1.9, 1.6);
  const eyeLeft = new THREE.Mesh(eyeGeom, eyeMat);
  eyeLeft.position.set(3.4, 14.0, 8.2);
  eyeLeft.rotation.z = -0.2;
  eyeLeft.userData.noFlash = true;
  const eyeRight = new THREE.Mesh(eyeGeom, eyeMat);
  eyeRight.position.set(-3.4, 14.0, 8.2);
  eyeRight.rotation.z = 0.2;
  eyeRight.userData.noFlash = true;
  headPivot.add(eyeLeft, eyeRight);

  // Armored Arms with glowing forearm rune seams
  const buildDemonArm = (sideSign: 1 | -1): THREE.Group => {
    const armPivot = new THREE.Group();
    armPivot.position.set(sideSign * 22.5, 36.5, 1.0);
    const parts: ColoredPart[] = [
      {
        geometry: new THREE.CylinderGeometry(5.8, 5.0, 18.0, 7),
        color: MALAKOR_PAL.obsidian,
        matrix: composePartMatrix(0, -8.5, 0),
      },
      {
        geometry: new THREE.BoxGeometry(7.2, 17.0, 7.6),
        color: MALAKOR_PAL.obsidianMid,
        matrix: composePartMatrix(0, -24.0, 2.0, -0.22, 0, 0),
      },
      // Glowing forearm magma rune line
      {
        geometry: new THREE.BoxGeometry(1.6, 12.0, 1.8),
        color: MALAKOR_PAL.lavaOrange,
        matrix: composePartMatrix(sideSign * 3.8, -24.0, 3.6, -0.22, 0, 0),
      },
      // Armored clawed gauntlet
      {
        geometry: new THREE.BoxGeometry(8.8, 9.2, 9.6),
        color: MALAKOR_PAL.hornBlack,
        matrix: composePartMatrix(0, -36.2, 5.2),
      },
    ];
    armPivot.add(buildMergedPartMesh(parts, 1.06));
    return armPivot;
  };

  const leftArmPivot = buildDemonArm(1);
  const rightArmPivot = buildDemonArm(-1);
  torso.add(leftArmPivot, rightArmPivot);

  // Floating casting flame orb in left palm
  const palmOrbMat = createToonMaterial(MALAKOR_PAL.lavaGold, {
    emissive: MALAKOR_PAL.lavaOrange,
    emissiveIntensity: 2.2,
  });
  const palmOrb = new THREE.Mesh(new THREE.OctahedronGeometry(4.2, 0), palmOrbMat);
  palmOrb.position.set(0, -37.0, 11.2);
  palmOrb.userData.noFlash = true;
  leftArmPivot.add(palmOrb);

  // Colossal Horned Molten Rune Scepter in right hand
  const { scepterGroup, orbMesh, orbMat } = buildMoltenRuneScepter();
  scepterGroup.position.set(-1.0, -36.0, 6.5);
  scepterGroup.rotation.set(1.06, 0, 0.12);
  rightArmPivot.add(scepterGroup);

  // Phase 2 Orbiting Hellfire Arcs (Cataclysm Aura)
  const phase2HellfireGroup = new THREE.Group();
  phase2HellfireGroup.position.set(0, 34.0, 0);
  phase2HellfireGroup.visible = false;
  torso.add(phase2HellfireGroup);

  const ringMat = createToonMaterial(MALAKOR_PAL.lavaOrange, {
    emissive: MALAKOR_PAL.lavaOrange,
    emissiveIntensity: 2.6,
  });
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(32.0, 1.4, 5, 16), ringMat);
  ring1.rotation.x = Math.PI * 0.44;
  ring1.userData.noFlash = true;
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(27.0, 1.2, 5, 16), ringMat);
  ring2.rotation.set(Math.PI * 0.56, 0.4, 0.5);
  ring2.userData.noFlash = true;
  phase2HellfireGroup.add(ring1, ring2);

  const flash = createRigFlashController(root);

  let curTorsoX = 0.06;
  let curTorsoY = 0;
  let curRightArmX = -0.5;
  let curRightArmZ = -0.14;
  let curLeftArmX = -0.55;
  let curLeftArmZ = 0.22;
  let curScepterX = 1.06;

  return {
    root,
    update(opts): void {
      flash.setFlash(opts.hitFlash);

      const t = opts.elapsedSec;
      const sp = Math.min(1, Math.max(0, opts.speedRatio));
      const isP2 = opts.phase === 2;
      const strideRate = isP2 ? 7.2 : 5.4;
      const stride = Math.sin(t * strideRate) * sp;
      const strideCos = Math.cos(t * strideRate) * sp;
      const breath = Math.sin(t * (isP2 ? 4.6 : 2.6));

      let tgtTorsoX = 0.06 + breath * 0.03;
      let tgtTorsoY = stride * 0.1;
      let tgtRightArmX = -0.52 + stride * 0.32;
      let tgtRightArmZ = -0.14;
      let tgtLeftArmX = -0.58 - stride * 0.3;
      let tgtLeftArmZ = 0.24;
      let tgtScepterX = 1.06;
      let shakeX = 0;

      if (opts.state === 'windup') {
        tgtTorsoX = -0.22;
        tgtTorsoY = -0.32;
        tgtRightArmX = -2.55; // Molten Scepter hoisted high for spell/cleave telegraph!
        tgtRightArmZ = -0.3;
        tgtLeftArmX = -1.75; // Left casting claw raised channeling hellfire!
        tgtLeftArmZ = 0.55;
        tgtScepterX = 0.55;
        shakeX = Math.sin(t * 46.0) * 1.0;
      } else if (opts.state === 'active') {
        tgtTorsoX = 0.34;
        tgtTorsoY = 0.42;
        tgtRightArmX = -0.24;
        tgtRightArmZ = 0.22;
        tgtLeftArmX = -0.85;
        tgtLeftArmZ = 0.45;
        tgtScepterX = 1.62;
      } else if (opts.state === 'recover') {
        tgtTorsoX = 0.18 + breath * 0.04;
        tgtTorsoY = 0.12;
        tgtRightArmX = -0.22;
        tgtRightArmZ = -0.08;
        tgtLeftArmX = -0.28;
        tgtLeftArmZ = 0.16;
        tgtScepterX = 1.4;
      }

      const k = opts.state === 'active' ? 0.38 : 0.22;
      curTorsoX += (tgtTorsoX - curTorsoX) * k;
      curTorsoY += (tgtTorsoY - curTorsoY) * k;
      curRightArmX += (tgtRightArmX - curRightArmX) * k;
      curRightArmZ += (tgtRightArmZ - curRightArmZ) * k;
      curLeftArmX += (tgtLeftArmX - curLeftArmX) * k;
      curLeftArmZ += (tgtLeftArmZ - curLeftArmZ) * k;
      curScepterX += (tgtScepterX - curScepterX) * k;

      const moveScale = opts.state === 'chase' ? sp : 0.14;
      body.position.x = shakeX;
      body.position.y = Math.abs(strideCos) * 2.8 * moveScale;

      torso.rotation.x = curTorsoX;
      torso.rotation.y = curTorsoY;
      torso.rotation.z = stride * 0.07 * moveScale;

      leftLeg.rotation.x = -stride * 0.48 * moveScale;
      rightLeg.rotation.x = stride * 0.48 * moveScale;

      headPivot.rotation.y = -curTorsoY * 0.6;
      headPivot.rotation.x = opts.state === 'windup' ? -0.2 : -curTorsoX * 0.4;

      rightArmPivot.rotation.x = curRightArmX;
      rightArmPivot.rotation.z = curRightArmZ;
      scepterGroup.rotation.x = curScepterX;

      leftArmPivot.rotation.x = curLeftArmX;
      leftArmPivot.rotation.z = curLeftArmZ;

      const flare = 0.14 + moveScale * 0.22 + (opts.state === 'active' ? 0.32 : 0);
      skirtBack.rotation.x = flare + Math.sin(t * 5.6) * 0.1;
      skirtFrontTabard.rotation.x = -flare * 0.45;
      skirtLeft.rotation.z = -flare * 0.55;
      skirtRight.rotation.z = flare * 0.55;

      const windupBoost = opts.state === 'windup' || opts.state === 'active' ? 1.5 : 0;
      const pulse = 0.5 + 0.5 * Math.sin(t * (isP2 ? 13.0 : 5.8));

      furnaceCore.rotation.y = t * (isP2 ? 3.6 : 1.4);
      const coreScale = (isP2 ? 1.2 : 1.0) + pulse * 0.18;
      furnaceCore.scale.set(0.92 * coreScale, 1.4 * coreScale, 0.72 * coreScale);
      furnaceMat.emissive.setHex(isP2 ? MALAKOR_PAL.lavaGold : MALAKOR_PAL.lavaOrange);
      furnaceMat.emissiveIntensity = (isP2 ? 3.1 : 1.8) + pulse * 1.1 + windupBoost;

      orbMesh.rotation.y = t * 2.8;
      orbMesh.rotation.x = t * 1.9;
      orbMesh.scale.setScalar(1.0 + pulse * 0.14 + (opts.state === 'windup' ? 0.28 : 0));
      orbMat.emissive.setHex(isP2 ? MALAKOR_PAL.lavaGold : MALAKOR_PAL.lavaOrange);
      orbMat.emissiveIntensity = (isP2 ? 3.2 : 2.0) + windupBoost * 1.4;

      palmOrb.rotation.y = -t * 3.8;
      palmOrb.scale.setScalar(opts.state === 'windup' ? 1.55 : isP2 ? 1.2 : 0.9);
      palmOrbMat.emissiveIntensity = (isP2 ? 3.0 : 1.8) + windupBoost * 1.5;

      eyeMat.emissiveIntensity = (isP2 ? 3.8 : 2.6) + windupBoost * 0.8;

      phase2HellfireGroup.visible = isP2;
      if (isP2) {
        phase2HellfireGroup.rotation.y = t * 3.2;
        ring1.rotation.z = t * 2.2;
        ring2.rotation.x = Math.PI * 0.56 + Math.sin(t * 3.5) * 0.25;
      }
    },
    dispose(): void {
      disposeObject3DTree(root);
    },
  };
}
