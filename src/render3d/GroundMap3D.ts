import type { CampStationDef, LevelMapDef, MapInteractable } from '@data/schemas';
import type { ISimWorld } from '@sim/types';
import * as THREE from 'three';
import { createWarhorseRig, type WarhorseRig3D } from './HeroModels3D';

function hexToNumber(hex: string | undefined, fallback: number): number {
  if (!hex) return fallback;
  const cleaned = hex.startsWith('#') ? hex.slice(1) : hex;
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Creates a crisp soft-radial glow CanvasTexture for campfire hearth & portal cores. */
function createRadialGlowTexture(
  innerColor: string,
  midColor: string,
  outerColor: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, innerColor);
    grad.addColorStop(0.45, midColor);
    grad.addColorStop(1, outerColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

/** Creates a sharp comic-outlined floating station label CanvasTexture for Camp stations. */
function createStationLabelTexture(
  title: string,
  subtitle: string,
  accentHex: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 128);

    // Subtle dark comic pill backdrop
    ctx.fillStyle = 'rgba(11, 10, 20, 0.78)';
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(24, 16, 464, 96, 18);
    ctx.fill();
    ctx.stroke();

    // Bold title with thick #0B0A14 comic outline
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 32px "Impact", "Arial Black", system-ui, sans-serif';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#0B0A14';
    ctx.strokeText(title, 256, 52);
    ctx.fillStyle = accentHex;
    ctx.fillText(title, 256, 52);

    // Subtitle
    ctx.font = '700 20px system-ui, -apple-system, sans-serif';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#0B0A14';
    ctx.strokeText(subtitle, 256, 88);
    ctx.fillStyle = '#F2F4F8';
    ctx.fillText(subtitle, 256, 88);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

interface CampStationVisual {
  readonly def: CampStationDef;
  readonly group: THREE.Group;
  readonly fillMat: THREE.MeshBasicMaterial;
  readonly outerMat: THREE.MeshBasicMaterial;
  readonly innerMesh: THREE.Mesh;
  readonly innerMat: THREE.MeshBasicMaterial;
  readonly labelSprite: THREE.Sprite;
  readonly labelBaseY: number;
  readonly runeDotsGroup?: THREE.Group;
  readonly progressArcMesh?: THREE.Mesh;
  readonly progressArcMat?: THREE.MeshBasicMaterial;
  readonly progressFillMesh?: THREE.Mesh;
  readonly progressFillMat?: THREE.MeshBasicMaterial;
  lastProgressBucket: number;
}

interface CombatExtractionVisual {
  readonly id: string;
  readonly radius: number;
  readonly group: THREE.Group;
  readonly outerMat: THREE.MeshBasicMaterial;
  readonly fillMat: THREE.MeshBasicMaterial;
  readonly vortexGroup: THREE.Group;
  readonly haloMesh: THREE.Mesh;
  readonly haloMat: THREE.MeshBasicMaterial;
  readonly progressArcMesh: THREE.Mesh;
  readonly progressArcMat: THREE.MeshBasicMaterial;
  lastProgressBucket: number;
}

interface CombatShrineVisual {
  readonly id: string;
  readonly radius: number;
  readonly group: THREE.Group;
  readonly outerMat: THREE.MeshBasicMaterial;
  readonly starMesh: THREE.Mesh;
  readonly starMat: THREE.MeshBasicMaterial;
  readonly fillMat: THREE.MeshBasicMaterial;
  readonly progressArcMesh: THREE.Mesh;
  readonly progressArcMat: THREE.MeshBasicMaterial;
  lastProgressBucket: number;
}

interface CombatPylonVisual {
  readonly id: string;
  readonly group: THREE.Group;
  readonly outerMat: THREE.MeshBasicMaterial;
  readonly crossMat: THREE.MeshBasicMaterial;
  readonly fillMat: THREE.MeshBasicMaterial;
  readonly blastRingMesh: THREE.Mesh;
  readonly blastRingMat: THREE.MeshBasicMaterial;
  readonly blastFillMesh: THREE.Mesh;
  readonly blastFillMat: THREE.MeshBasicMaterial;
}

interface CampEmber {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.MeshBasicMaterial;
  phase: number;
  speed: number;
  orbitR: number;
  driftAngle: number;
}

const PROGRESS_SEGMENTS = 48;

/** Builds a flat horizontal radial progress arc (0..1) on the XZ plane starting from -Z (North). */
function buildArcGeometry(innerR: number, outerR: number, frac: number): THREE.BufferGeometry {
  const clamped = Math.max(0.001, Math.min(1, frac));
  const segs = Math.max(3, Math.round(PROGRESS_SEGMENTS * clamped));
  const geom = new THREE.RingGeometry(innerR, outerR, segs, 1, 0, clamped * Math.PI * 2);
  geom.rotateX(-Math.PI / 2);
  // Start cleanly at North (-Z) and sweep clockwise in XZ top-down view
  geom.rotateY(Math.PI * 0.5);
  return geom;
}

/**
 * 100% Flat Open Painted Ground Map & Floor Landmarks Renderer (`v0.7.0-3d`).
 *
 * Renders high-resolution painted top-down ground textures (`./assets/ground_camp.jpg` or
 * `./assets/ground_citadel.jpg`) flush at `y = 0` over a deep `#0D1310` abyss, framed by a
 * flat glowing perimeter rune border — with ZERO protruding trees, buildings, walls, or barrels.
 *
 * In Camp: renders warm hearth firelight & rising embers at `(700, 600)`, 4 flat glowing station
 * floor rings + Raid Gate radial progress arc, crisp comic floating labels, and a live breathing
 * 3D White Armored Warhorse standing on the East stable yard `(1200, 560)`.
 *
 * In Combat: renders flat glowing floor Extraction Rift Circle, Runic Shrine mosaic ring, and
 * 6 flat glowing Explosive Powder Sigils flush on the ground.
 */
export class GroundMap3D {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private readonly mapContent = new THREE.Group();
  private readonly textureLoader = new THREE.TextureLoader();
  private readonly textureCache = new Map<string, THREE.Texture>();

  private readonly abyssMesh: THREE.Mesh;
  private readonly abyssGeom: THREE.BufferGeometry;
  private readonly abyssMat: THREE.MeshBasicMaterial;

  private readonly hearthGlowTex: THREE.CanvasTexture;
  private readonly portalGlowTex: THREE.CanvasTexture;

  // Disposable resources bound to current map
  private readonly mapGeometries: THREE.BufferGeometry[] = [];
  private readonly mapMaterials: THREE.Material[] = [];
  private readonly mapTextures: THREE.Texture[] = [];

  // Camp dynamic handles
  private campHearthLight: THREE.PointLight | null = null;
  private campHearthDisc: THREE.Mesh | null = null;
  private campHearthMat: THREE.MeshBasicMaterial | null = null;
  private readonly campEmbers: CampEmber[] = [];
  private readonly campStations: CampStationVisual[] = [];
  private campWarhorse: WarhorseRig3D | null = null;

  // Combat dynamic handles
  private extractionVisual: CombatExtractionVisual | null = null;
  private readonly shrineVisuals: CombatShrineVisual[] = [];
  private readonly pylonVisuals: CombatPylonVisual[] = [];

  private currentMap: LevelMapDef | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root.name = 'GroundMap3D';
    this.root.add(this.mapContent);
    this.scene.add(this.root);

    // Infinite-feeling dark abyss floor underneath the painted arena at y = -1.5
    this.abyssGeom = new THREE.PlaneGeometry(14000, 14000);
    this.abyssGeom.rotateX(-Math.PI / 2);
    this.abyssMat = new THREE.MeshBasicMaterial({ color: 0x0d1310 });
    this.abyssMesh = new THREE.Mesh(this.abyssGeom, this.abyssMat);
    this.abyssMesh.position.set(1300, -1.5, 1050);
    this.abyssMesh.renderOrder = -10;
    this.root.add(this.abyssMesh);

    this.hearthGlowTex = createRadialGlowTexture(
      'rgba(255, 232, 128, 0.92)',
      'rgba(255, 140, 26, 0.48)',
      'rgba(255, 100, 0, 0.0)',
    );
    this.portalGlowTex = createRadialGlowTexture(
      'rgba(210, 255, 235, 0.78)',
      'rgba(0, 245, 160, 0.38)',
      'rgba(0, 245, 160, 0.0)',
    );
  }

  private getOrLoadGroundTexture(url: string): THREE.Texture {
    const existing = this.textureCache.get(url);
    if (existing) return existing;

    const tex = this.textureLoader.load(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 8;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    this.textureCache.set(url, tex);
    return tex;
  }

  private trackGeom<T extends THREE.BufferGeometry>(g: T): T {
    this.mapGeometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.mapMaterials.push(m);
    return m;
  }

  private trackTex<T extends THREE.Texture>(t: T): T {
    this.mapTextures.push(t);
    return t;
  }

  private clearCurrentMap(): void {
    if (this.campWarhorse) {
      this.mapContent.remove(this.campWarhorse.root);
      this.campWarhorse.dispose();
      this.campWarhorse = null;
    }

    // Dispose dynamically swapped progress arc geometries cleanly
    for (let i = 0; i < this.campStations.length; i++) {
      this.campStations[i]!.progressArcMesh?.geometry.dispose();
    }
    this.extractionVisual?.progressArcMesh.geometry.dispose();
    for (let i = 0; i < this.shrineVisuals.length; i++) {
      this.shrineVisuals[i]!.progressArcMesh.geometry.dispose();
    }

    while (this.mapContent.children.length > 0) {
      this.mapContent.remove(this.mapContent.children[0]!);
    }

    for (let i = 0; i < this.mapGeometries.length; i++) {
      this.mapGeometries[i]!.dispose();
    }
    this.mapGeometries.length = 0;

    for (let i = 0; i < this.mapMaterials.length; i++) {
      this.mapMaterials[i]!.dispose();
    }
    this.mapMaterials.length = 0;

    for (let i = 0; i < this.mapTextures.length; i++) {
      this.mapTextures[i]!.dispose();
    }
    this.mapTextures.length = 0;

    this.campHearthLight = null;
    this.campHearthDisc = null;
    this.campHearthMat = null;
    this.campEmbers.length = 0;
    this.campStations.length = 0;
    this.extractionVisual = null;
    this.shrineVisuals.length = 0;
    this.pylonVisuals.length = 0;
  }

  setMap(map: LevelMapDef): void {
    this.clearCurrentMap();
    this.currentMap = map;

    const cx = map.width * 0.5;
    const cz = map.height * 0.5;
    this.abyssMesh.position.set(cx, -1.5, cz);
    this.abyssMat.color.setHex(hexToNumber(map.abyssColor, 0x0d1310));

    // 1. 100% FLAT painted top-down ground plane at y = 0
    const groundUrl =
      map.groundTexture ?? (map.isCamp ? './assets/ground_camp.jpg' : './assets/ground_citadel.jpg');
    const groundTex = this.getOrLoadGroundTexture(groundUrl);
    const groundGeom = this.trackGeom(new THREE.PlaneGeometry(map.width, map.height));
    groundGeom.rotateX(-Math.PI / 2);
    const groundMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: groundTex,
        color: 0xffffff,
      }),
    );
    const groundMesh = new THREE.Mesh(groundGeom, groundMat);
    groundMesh.position.set(cx, 0, cz);
    groundMesh.renderOrder = 0;
    this.mapContent.add(groundMesh);

    // 2. Crisp flat glowing perimeter rune border at `map.perimeterInset`
    this.buildPerimeterBorder(map);

    // 3. Map-specific flat floor landmarks (Camp Sanctuary vs Ashwood Citadel Combat)
    if (map.isCamp) {
      this.buildCampFloorElements(map);
    } else {
      this.buildCombatFloorInteractables(map);
    }
  }

  private buildPerimeterBorder(map: LevelMapDef): void {
    const inset = map.perimeterInset;
    const innerW = Math.max(64, map.width - inset * 2);
    const innerH = Math.max(64, map.height - inset * 2);
    const cx = map.width * 0.5;
    const cz = map.height * 0.5;
    const accent = hexToNumber(map.themeAccentColor, map.isCamp ? 0xffe600 : 0x00f5a0);

    const barThick = 4.5;
    const inkThick = 9.0;

    const inkMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x0b0a14,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    const runeMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: accent,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      }),
    );

    const hInkGeom = this.trackGeom(new THREE.PlaneGeometry(innerW + inkThick, inkThick));
    hInkGeom.rotateX(-Math.PI / 2);
    const vInkGeom = this.trackGeom(new THREE.PlaneGeometry(inkThick, innerH + inkThick));
    vInkGeom.rotateX(-Math.PI / 2);

    const hRuneGeom = this.trackGeom(new THREE.PlaneGeometry(innerW + barThick, barThick));
    hRuneGeom.rotateX(-Math.PI / 2);
    const vRuneGeom = this.trackGeom(new THREE.PlaneGeometry(barThick, innerH + barThick));
    vRuneGeom.rotateX(-Math.PI / 2);

    const northZ = inset;
    const southZ = map.height - inset;
    const westX = inset;
    const eastX = map.width - inset;

    const addBar = (geom: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geom, mat);
      m.position.set(x, y, z);
      m.renderOrder = 1;
      this.mapContent.add(m);
    };

    // Dark ink edge backing
    addBar(hInkGeom, inkMat, cx, 0.04, northZ);
    addBar(hInkGeom, inkMat, cx, 0.04, southZ);
    addBar(vInkGeom, inkMat, westX, 0.04, cz);
    addBar(vInkGeom, inkMat, eastX, 0.04, cz);

    // Glowing rune perimeter border
    addBar(hRuneGeom, runeMat, cx, 0.06, northZ);
    addBar(hRuneGeom, runeMat, cx, 0.06, southZ);
    addBar(vRuneGeom, runeMat, westX, 0.06, cz);
    addBar(vRuneGeom, runeMat, eastX, 0.06, cz);

    // Crisp flat corner rune diamonds
    const cornerGeom = this.trackGeom(new THREE.RingGeometry(10, 16, 4));
    cornerGeom.rotateX(-Math.PI / 2);
    const corners: readonly [number, number][] = [
      [westX, northZ],
      [eastX, northZ],
      [westX, southZ],
      [eastX, southZ],
    ];
    for (let i = 0; i < corners.length; i++) {
      const [kx, kz] = corners[i]!;
      const cMesh = new THREE.Mesh(cornerGeom, runeMat);
      cMesh.position.set(kx, 0.08, kz);
      cMesh.renderOrder = 1;
      this.mapContent.add(cMesh);
    }
  }

  private buildCampFloorElements(map: LevelMapDef): void {
    // 1. Subtle low warm campfire glow right on the central stone hearth (700, 600)
    const hearthX = 700;
    const hearthZ = 600;

    const hearthGeom = this.trackGeom(new THREE.PlaneGeometry(280, 280));
    hearthGeom.rotateX(-Math.PI / 2);
    this.campHearthMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.hearthGlowTex,
        transparent: true,
        opacity: 0.58,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.campHearthDisc = new THREE.Mesh(hearthGeom, this.campHearthMat);
    this.campHearthDisc.position.set(hearthX, 0.09, hearthZ);
    this.campHearthDisc.renderOrder = 2;
    this.mapContent.add(this.campHearthDisc);

    // Warm flickering dynamic PointLight bathing nearby 3D Knight, Archer & Warhorse in hearth firelight
    this.campHearthLight = new THREE.PointLight(0xff8c24, 3.0, 380, 1.3);
    this.campHearthLight.position.set(hearthX, 34, hearthZ);
    this.mapContent.add(this.campHearthLight);

    // Low rising glowing campfire embers (zero-GC pre-allocated pool)
    const emberGeom = this.trackGeom(new THREE.OctahedronGeometry(2.4, 0));
    for (let i = 0; i < 18; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: i % 3 === 0 ? 0xffe600 : i % 2 === 0 ? 0xff9b26 : 0xff5a1f,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        }),
      );
      const mesh = new THREE.Mesh(emberGeom, mat);
      mesh.renderOrder = 6;
      this.mapContent.add(mesh);
      this.campEmbers.push({
        mesh,
        mat,
        phase: (i / 18) * 1.0,
        speed: 0.42 + (i % 5) * 0.08,
        orbitR: 6 + (i % 6) * 4.2,
        driftAngle: (i * 2.39996) % (Math.PI * 2),
      });
    }

    // 2. Four flat glowing station floor rings + floating comic labels
    const stations = map.campStations ?? [];
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i]!;
      const group = new THREE.Group();
      group.position.set(st.x, 0, st.y);
      this.mapContent.add(group);

      const accentNum = hexToNumber(st.accentColor, 0xffe600);
      const isGate = st.kind === 'raid_gate';

      // Dark ink outer backing ring
      const inkRingGeom = this.trackGeom(new THREE.RingGeometry(st.radius - 2, st.radius + 5, 48));
      inkRingGeom.rotateX(-Math.PI / 2);
      const inkRingMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x0b0a14,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        }),
      );
      const inkRing = new THREE.Mesh(inkRingGeom, inkRingMat);
      inkRing.position.y = 0.06;
      inkRing.renderOrder = 1;
      group.add(inkRing);

      // Subtle translucent floor wash disc
      const fillGeom = this.trackGeom(new THREE.CircleGeometry(st.radius, 48));
      fillGeom.rotateX(-Math.PI / 2);
      const fillMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: accentNum,
          transparent: true,
          opacity: isGate ? 0.14 : 0.08,
          depthWrite: false,
        }),
      );
      const fillMesh = new THREE.Mesh(fillGeom, fillMat);
      fillMesh.position.y = 0.07;
      fillMesh.renderOrder = 1;
      group.add(fillMesh);

      // Primary glowing accent ring
      const outerGeom = this.trackGeom(new THREE.RingGeometry(st.radius - 4.5, st.radius + 1, 48));
      outerGeom.rotateX(-Math.PI / 2);
      const outerMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: accentNum,
          transparent: true,
          opacity: isGate ? 0.88 : 0.74,
          depthWrite: false,
        }),
      );
      const outerMesh = new THREE.Mesh(outerGeom, outerMat);
      outerMesh.position.y = 0.1;
      outerMesh.renderOrder = 2;
      group.add(outerMesh);

      // Breathing inner accent ring
      const innerGeom = this.trackGeom(
        new THREE.RingGeometry(st.radius * 0.72, st.radius * 0.76, 40),
      );
      innerGeom.rotateX(-Math.PI / 2);
      const innerMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: isGate ? 0xffe600 : 0xf8f7ff,
          transparent: true,
          opacity: 0.5,
          depthWrite: false,
        }),
      );
      const innerMesh = new THREE.Mesh(innerGeom, innerMat);
      innerMesh.position.y = 0.11;
      innerMesh.renderOrder = 2;
      group.add(innerMesh);

      let runeDotsGroup: THREE.Group | undefined;
      let progressArcMesh: THREE.Mesh | undefined;
      let progressArcMat: THREE.MeshBasicMaterial | undefined;
      let progressFillMesh: THREE.Mesh | undefined;
      let progressFillMat: THREE.MeshBasicMaterial | undefined;

      if (isGate) {
        // Spinning emerald-gold rune dots around the Ashwood Citadel Raid Gate pad
        runeDotsGroup = new THREE.Group();
        runeDotsGroup.position.y = 0.13;
        const dotGeom = this.trackGeom(new THREE.CircleGeometry(4.2, 8));
        dotGeom.rotateX(-Math.PI / 2);
        const dotEmMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x00f5a0,
            transparent: true,
            opacity: 0.88,
            depthWrite: false,
          }),
        );
        const dotGoldMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xffe600,
            transparent: true,
            opacity: 0.88,
            depthWrite: false,
          }),
        );
        const count = 14;
        for (let d = 0; d < count; d++) {
          const a = (d / count) * Math.PI * 2;
          const dot = new THREE.Mesh(dotGeom, d % 2 === 0 ? dotEmMat : dotGoldMat);
          dot.position.set(Math.cos(a) * st.radius * 0.85, 0, Math.sin(a) * st.radius * 0.85);
          dot.renderOrder = 3;
          runeDotsGroup.add(dot);
        }
        group.add(runeDotsGroup);

        // Live radial gate channel progress arc & expanding emerald fill
        const progFillGeom = this.trackGeom(new THREE.CircleGeometry(st.radius, 40));
        progFillGeom.rotateX(-Math.PI / 2);
        progressFillMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            color: 0x00f5a0,
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
          }),
        );
        progressFillMesh = new THREE.Mesh(progFillGeom, progressFillMat);
        progressFillMesh.position.y = 0.12;
        progressFillMesh.visible = false;
        progressFillMesh.renderOrder = 3;
        group.add(progressFillMesh);

        const initArcGeom = buildArcGeometry(st.radius + 5, st.radius + 14, 0.01);
        progressArcMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xffe600,
            transparent: true,
            opacity: 0.96,
            depthWrite: false,
          }),
        );
        progressArcMesh = new THREE.Mesh(initArcGeom, progressArcMat);
        progressArcMesh.position.y = 0.16;
        progressArcMesh.visible = false;
        progressArcMesh.renderOrder = 4;
        group.add(progressArcMesh);
      }

      // Crisp floating CanvasTexture label hovering cleanly above station pad
      const displayTitle = isGate ? `⚔ ${st.label}` : st.label;
      const labelTex = this.trackTex(
        createStationLabelTexture(displayTitle, st.subtitle, st.accentColor || '#FFE600'),
      );
      const labelMat = this.trackMat(
        new THREE.SpriteMaterial({
          map: labelTex,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      const labelSprite = new THREE.Sprite(labelMat);
      // Float compactly high above pad north edge so 3D Warhorse & Heroes stay 100% unobstructed
      const labelBaseY = isGate ? 94 : 90;
      labelSprite.position.set(0, labelBaseY, -st.radius * 0.45);
      labelSprite.scale.set(isGate ? 154 : 138, isGate ? 39 : 34.5, 1);
      labelSprite.renderOrder = 25;
      group.add(labelSprite);

      this.campStations.push({
        def: st,
        group,
        fillMat,
        outerMat,
        innerMesh,
        innerMat,
        labelSprite,
        labelBaseY,
        runeDotsGroup,
        progressArcMesh,
        progressArcMat,
        progressFillMesh,
        progressFillMat,
        lastProgressBucket: -1,
      });
    }

    // 3. Live breathing 3D White Armored Warhorse standing on the East hoofprint stable yard (1200, 560)
    // facing warmly toward the central campfire hearth (700, 600)!
    // (WarhorseRig3D includes its own calibrated contact shadow disc.)
    this.campWarhorse = createWarhorseRig(null);
    this.campWarhorse.root.position.set(1200, 0, 560);
    this.campWarhorse.root.rotation.y = Math.atan2(hearthX - 1200, hearthZ - 560);
    this.mapContent.add(this.campWarhorse.root);
  }

  private buildCombatFloorInteractables(map: LevelMapDef): void {
    const items = map.interactables;
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      if (item.kind === 'EXTRACTION_PAD') {
        this.buildExtractionRiftVisual(item);
      } else if (item.kind === 'RISK_SHRINE') {
        this.buildRunicShrineVisual(item);
      } else if (item.kind === 'EXPLOSIVE_PYLON') {
        this.buildPowderSigilVisual(item);
      }
    }
  }

  private buildExtractionRiftVisual(item: MapInteractable): void {
    const group = new THREE.Group();
    group.position.set(item.x, 0, item.y);
    this.mapContent.add(group);
    const r = item.radius;

    // Carved dark outer rune socket
    const inkGeom = this.trackGeom(new THREE.RingGeometry(r - 3, r + 6, 56));
    inkGeom.rotateX(-Math.PI / 2);
    const inkMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x0b0a14,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
    const inkMesh = new THREE.Mesh(inkGeom, inkMat);
    inkMesh.position.y = 0.06;
    inkMesh.renderOrder = 1;
    group.add(inkMesh);

    // Inner pad surface wash
    const fillGeom = this.trackGeom(new THREE.CircleGeometry(r, 56));
    fillGeom.rotateX(-Math.PI / 2);
    const fillMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x162426,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    const fillMesh = new THREE.Mesh(fillGeom, fillMat);
    fillMesh.position.y = 0.07;
    fillMesh.renderOrder = 1;
    group.add(fillMesh);

    // Outer emerald/slate rim
    const outerGeom = this.trackGeom(new THREE.RingGeometry(r - 5, r + 1, 56));
    outerGeom.rotateX(-Math.PI / 2);
    const outerMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x4b5563,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    );
    const outerMesh = new THREE.Mesh(outerGeom, outerMat);
    outerMesh.position.y = 0.1;
    outerMesh.renderOrder = 2;
    group.add(outerMesh);

    // Expanding vivid emerald-gold vortex group (visible when extraction opens!)
    const vortexGroup = new THREE.Group();
    vortexGroup.position.y = 0.12;
    vortexGroup.visible = false;
    group.add(vortexGroup);

    const glowGeom = this.trackGeom(new THREE.PlaneGeometry(r * 2.15, r * 2.15));
    glowGeom.rotateX(-Math.PI / 2);
    const glowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.portalGlowTex,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const glowMesh = new THREE.Mesh(glowGeom, glowMat);
    glowMesh.renderOrder = 2;
    vortexGroup.add(glowMesh);

    // Spinning emerald-gold halftone dots around the rift
    const dotGeom = this.trackGeom(new THREE.CircleGeometry(4.6, 8));
    dotGeom.rotateX(-Math.PI / 2);
    const emDotMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0x00f5a0, transparent: true, opacity: 0.92, depthWrite: false }),
    );
    const goldDotMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffe600, transparent: true, opacity: 0.92, depthWrite: false }),
    );
    for (let d = 0; d < 16; d++) {
      const a = (d / 16) * Math.PI * 2;
      const dot = new THREE.Mesh(dotGeom, d % 2 === 0 ? emDotMat : goldDotMat);
      dot.position.set(Math.cos(a) * r * 0.78, 0.02, Math.sin(a) * r * 0.78);
      dot.renderOrder = 3;
      vortexGroup.add(dot);
    }

    // Pulsing inner beacon halo
    const haloGeom = this.trackGeom(new THREE.RingGeometry(r * 0.44, r * 0.52, 40));
    haloGeom.rotateX(-Math.PI / 2);
    const haloMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf8f7ff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    const haloMesh = new THREE.Mesh(haloGeom, haloMat);
    haloMesh.position.y = 0.03;
    haloMesh.renderOrder = 3;
    vortexGroup.add(haloMesh);

    // Live radial channel progress arc (golden hold progress ring)
    const initArcGeom = buildArcGeometry(r + 6, r + 15, 0.01);
    const progressArcMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe600,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
      }),
    );
    const progressArcMesh = new THREE.Mesh(initArcGeom, progressArcMat);
    progressArcMesh.position.y = 0.16;
    progressArcMesh.visible = false;
    progressArcMesh.renderOrder = 4;
    group.add(progressArcMesh);

    this.extractionVisual = {
      id: item.id,
      radius: r,
      group,
      outerMat,
      fillMat,
      vortexGroup,
      haloMesh,
      haloMat,
      progressArcMesh,
      progressArcMat,
      lastProgressBucket: -1,
    };
  }

  private buildRunicShrineVisual(item: MapInteractable): void {
    const group = new THREE.Group();
    group.position.set(item.x, 0, item.y);
    this.mapContent.add(group);
    const r = item.radius;

    // Dark ink border
    const inkGeom = this.trackGeom(new THREE.RingGeometry(r - 2, r + 5, 36));
    inkGeom.rotateX(-Math.PI / 2);
    const inkMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x0b0a14,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      }),
    );
    const inkMesh = new THREE.Mesh(inkGeom, inkMat);
    inkMesh.position.y = 0.06;
    inkMesh.renderOrder = 1;
    group.add(inkMesh);

    // Mosaic wash
    const fillGeom = this.trackGeom(new THREE.CircleGeometry(r, 36));
    fillGeom.rotateX(-Math.PI / 2);
    const fillMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x00f5a0,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      }),
    );
    const fillMesh = new THREE.Mesh(fillGeom, fillMat);
    fillMesh.position.y = 0.07;
    fillMesh.renderOrder = 1;
    group.add(fillMesh);

    // Outer emerald-gold mosaic ring
    const outerGeom = this.trackGeom(new THREE.RingGeometry(r - 4.5, r + 0.5, 36));
    outerGeom.rotateX(-Math.PI / 2);
    const outerMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x00f5a0,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      }),
    );
    const outerMesh = new THREE.Mesh(outerGeom, outerMat);
    outerMesh.position.y = 0.1;
    outerMesh.renderOrder = 2;
    group.add(outerMesh);

    // Rotating golden inner runic diamond star
    const starGeom = this.trackGeom(new THREE.RingGeometry(r * 0.45, r * 0.62, 4));
    starGeom.rotateX(-Math.PI / 2);
    const starMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe600,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      }),
    );
    const starMesh = new THREE.Mesh(starGeom, starMat);
    starMesh.position.y = 0.12;
    starMesh.renderOrder = 2;
    group.add(starMesh);

    // Channel progress arc
    const initArcGeom = buildArcGeometry(r + 5, r + 12, 0.01);
    const progressArcMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe600,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
      }),
    );
    const progressArcMesh = new THREE.Mesh(initArcGeom, progressArcMat);
    progressArcMesh.position.y = 0.15;
    progressArcMesh.visible = false;
    progressArcMesh.renderOrder = 4;
    group.add(progressArcMesh);

    this.shrineVisuals.push({
      id: item.id,
      radius: r,
      group,
      outerMat,
      starMesh,
      starMat,
      fillMat,
      progressArcMesh,
      progressArcMat,
      lastProgressBucket: -1,
    });
  }

  private buildPowderSigilVisual(item: MapInteractable): void {
    const group = new THREE.Group();
    group.position.set(item.x, 0, item.y);
    this.mapContent.add(group);
    const r = Math.max(24, item.radius + 6);

    // Flat dark ink outline ring
    const inkGeom = this.trackGeom(new THREE.RingGeometry(r - 3, r + 4, 24));
    inkGeom.rotateX(-Math.PI / 2);
    const inkMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x0b0a14,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      }),
    );
    const inkMesh = new THREE.Mesh(inkGeom, inkMat);
    inkMesh.position.y = 0.06;
    inkMesh.renderOrder = 1;
    group.add(inkMesh);

    // Powder sigil disc fill
    const fillGeom = this.trackGeom(new THREE.CircleGeometry(r, 24));
    fillGeom.rotateX(-Math.PI / 2);
    const fillMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff6b00,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      }),
    );
    const fillMesh = new THREE.Mesh(fillGeom, fillMat);
    fillMesh.position.y = 0.07;
    fillMesh.renderOrder = 1;
    group.add(fillMesh);

    // Glowing outer amber-orange sigil ring
    const outerGeom = this.trackGeom(new THREE.RingGeometry(r - 4.5, r, 24));
    outerGeom.rotateX(-Math.PI / 2);
    const outerMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff8c1a,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      }),
    );
    const outerMesh = new THREE.Mesh(outerGeom, outerMat);
    outerMesh.position.y = 0.09;
    outerMesh.renderOrder = 2;
    group.add(outerMesh);

    // Inner volatile alchemy diamond rune
    const crossGeom = this.trackGeom(new THREE.RingGeometry(r * 0.28, r * 0.56, 4));
    crossGeom.rotateX(-Math.PI / 2);
    const crossMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe600,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      }),
    );
    const crossMesh = new THREE.Mesh(crossGeom, crossMat);
    crossMesh.position.y = 0.11;
    crossMesh.renderOrder = 2;
    group.add(crossMesh);

    // Armed 190u blast radius warning ring & expanding fill (visible during fuse!)
    const blastR = item.params?.explodeRadius ?? 190;
    const blastRingGeom = this.trackGeom(new THREE.RingGeometry(blastR - 5, blastR + 1, 48));
    blastRingGeom.rotateX(-Math.PI / 2);
    const blastRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffe600,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      }),
    );
    const blastRingMesh = new THREE.Mesh(blastRingGeom, blastRingMat);
    blastRingMesh.position.y = 0.14;
    blastRingMesh.visible = false;
    blastRingMesh.renderOrder = 3;
    group.add(blastRingMesh);

    const blastFillGeom = this.trackGeom(new THREE.CircleGeometry(blastR, 40));
    blastFillGeom.rotateX(-Math.PI / 2);
    const blastFillMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff7a00,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      }),
    );
    const blastFillMesh = new THREE.Mesh(blastFillGeom, blastFillMat);
    blastFillMesh.position.y = 0.13;
    blastFillMesh.visible = false;
    blastFillMesh.renderOrder = 3;
    group.add(blastFillMesh);

    this.pylonVisuals.push({
      id: item.id,
      group,
      outerMat,
      crossMat,
      fillMat,
      blastRingMesh,
      blastRingMat,
      blastFillMesh,
      blastFillMat,
    });
  }

  private updateArcMesh(
    mesh: THREE.Mesh,
    innerR: number,
    outerR: number,
    progress: number,
    lastBucket: number,
  ): number {
    if (progress <= 0.01) {
      mesh.visible = false;
      return lastBucket;
    }
    mesh.visible = true;
    const bucket = Math.max(1, Math.min(PROGRESS_SEGMENTS, Math.round(progress * PROGRESS_SEGMENTS)));
    if (bucket !== lastBucket) {
      mesh.geometry.dispose();
      mesh.geometry = buildArcGeometry(innerR, outerR, bucket / PROGRESS_SEGMENTS);
    }
    return bucket;
  }

  update(world: ISimWorld, elapsedSec: number): void {
    if (!this.currentMap) return;

    if (this.currentMap.isCamp) {
      this.updateCamp(world, elapsedSec);
    } else {
      this.updateCombat(world, elapsedSec);
    }
  }

  private updateCamp(world: ISimWorld, elapsedSec: number): void {
    // 1. Warm pulsing campfire hearth glow & dynamic light at (700, 600)
    const flicker =
      0.92 + 0.08 * Math.sin(elapsedSec * 7.8) + 0.05 * Math.sin(elapsedSec * 16.4);
    if (this.campHearthDisc && this.campHearthMat) {
      this.campHearthDisc.scale.set(flicker, 1, flicker);
      this.campHearthMat.opacity = 0.46 + 0.14 * flicker;
    }
    if (this.campHearthLight) {
      this.campHearthLight.intensity = 2.6 + 0.9 * flicker;
    }

    // Low rising hearth embers
    for (let i = 0; i < this.campEmbers.length; i++) {
      const em = this.campEmbers[i]!;
      const t = (elapsedSec * em.speed + em.phase) % 1.0;
      const sway = Math.sin(elapsedSec * 3.2 + em.driftAngle) * 5.5;
      const r = em.orbitR * (1 - t * 0.45);
      em.mesh.position.set(
        700 + Math.cos(em.driftAngle + t * 1.4) * r + sway,
        2.5 + t * 30,
        600 + Math.sin(em.driftAngle + t * 1.4) * r,
      );
      const sc = (1 - t * 0.72) * (0.75 + 0.25 * Math.sin(elapsedSec * 12 + i));
      em.mesh.scale.setScalar(Math.max(0.15, sc));
      em.mesh.rotation.y = elapsedSec * 3 + i;
      em.mat.opacity = t < 0.15 ? (t / 0.15) * 0.9 : (1 - t) * 0.9;
    }

    // 2. Camp station rings + Raid Gate channel progress
    const gateProgress = Math.max(0, Math.min(1, world.campGateProgress));
    for (let i = 0; i < this.campStations.length; i++) {
      const st = this.campStations[i]!;
      const isActive = world.activeCampStation === st.def.kind;
      const breath = 0.95 + 0.05 * Math.sin(elapsedSec * 3.6 + i * 1.4);

      st.fillMat.opacity = isActive ? 0.24 : st.def.kind === 'raid_gate' ? 0.12 : 0.06;
      st.outerMat.opacity = isActive ? 0.98 : 0.72;
      st.innerMesh.scale.setScalar(isActive ? 1.04 : breath);
      st.innerMat.opacity = isActive ? 0.92 : 0.45;
      st.labelSprite.position.y = st.labelBaseY + Math.sin(elapsedSec * 2.4 + i) * 2.8;

      if (st.runeDotsGroup) {
        st.runeDotsGroup.rotation.y = elapsedSec * (isActive ? 0.85 : 0.32);
      }
      if (st.progressFillMesh && st.progressFillMat) {
        if (gateProgress > 0.01) {
          st.progressFillMesh.visible = true;
          st.progressFillMesh.scale.setScalar(gateProgress);
          st.progressFillMat.opacity = 0.22 + gateProgress * 0.22;
        } else {
          st.progressFillMesh.visible = false;
        }
      }
      if (st.progressArcMesh) {
        st.lastProgressBucket = this.updateArcMesh(
          st.progressArcMesh,
          st.def.radius + 5,
          st.def.radius + 14,
          gateProgress,
          st.lastProgressBucket,
        );
      }
    }

    // 3. Live breathing 3D White Armored Warhorse in East stable yard
    if (this.campWarhorse) {
      this.campWarhorse.setGallop(0, elapsedSec, false);
    }
  }

  private updateCombat(world: ISimWorld, elapsedSec: number): void {
    const states = world.interactables;

    // 1. Extraction Rift Circle
    if (this.extractionVisual) {
      const vis = this.extractionVisual;
      let itemState = null;
      for (let i = 0; i < states.length; i++) {
        if (states[i]!.id === vis.id) {
          itemState = states[i]!;
          break;
        }
      }
      const isOpen = world.extractionOpen || Boolean(itemState?.available);
      const progress = itemState ? Math.max(0, Math.min(1, itemState.progress)) : 0;

      vis.vortexGroup.visible = isOpen;
      if (isOpen) {
        vis.outerMat.color.setHex(0x00f5a0);
        vis.outerMat.opacity = 0.95;
        vis.fillMat.color.setHex(0x0d362d);
        vis.fillMat.opacity = 0.56;
        vis.vortexGroup.rotation.y = elapsedSec * 0.72;
        const haloPulse = 0.86 + 0.16 * Math.sin(elapsedSec * 5.6);
        vis.haloMesh.scale.setScalar(haloPulse);
        vis.haloMat.opacity = 0.65 + 0.28 * Math.sin(elapsedSec * 5.6);
      } else {
        vis.outerMat.color.setHex(0x475569);
        vis.outerMat.opacity = 0.42;
        vis.fillMat.color.setHex(0x131d1f);
        vis.fillMat.opacity = 0.35;
      }

      vis.lastProgressBucket = this.updateArcMesh(
        vis.progressArcMesh,
        vis.radius + 6,
        vis.radius + 15,
        isOpen ? progress : 0,
        vis.lastProgressBucket,
      );
    }

    // 2. Runic Shrines
    for (let s = 0; s < this.shrineVisuals.length; s++) {
      const vis = this.shrineVisuals[s]!;
      let itemState = null;
      for (let i = 0; i < states.length; i++) {
        if (states[i]!.id === vis.id) {
          itemState = states[i]!;
          break;
        }
      }
      const available = Boolean(itemState && itemState.available && itemState.active);
      const progress = itemState ? Math.max(0, Math.min(1, itemState.progress)) : 0;

      if (available) {
        const pulse = 0.9 + 0.1 * Math.sin(elapsedSec * 5.0);
        vis.outerMat.color.setHex(0x00f5a0);
        vis.outerMat.opacity = 0.86;
        vis.fillMat.opacity = 0.16;
        vis.starMesh.rotation.y = elapsedSec * 0.9;
        vis.starMesh.scale.setScalar(pulse);
        vis.starMat.color.setHex(0xffe600);
        vis.starMat.opacity = 0.88;
      } else {
        vis.outerMat.color.setHex(0x4b4869);
        vis.outerMat.opacity = 0.35;
        vis.fillMat.opacity = 0.05;
        vis.starMat.color.setHex(0x4b4869);
        vis.starMat.opacity = 0.28;
      }

      vis.lastProgressBucket = this.updateArcMesh(
        vis.progressArcMesh,
        vis.radius + 5,
        vis.radius + 12,
        available ? progress : 0,
        vis.lastProgressBucket,
      );
    }

    // 3. 6 Flat Glowing Explosive Powder Sigils
    for (let p = 0; p < this.pylonVisuals.length; p++) {
      const vis = this.pylonVisuals[p]!;
      let itemState = null;
      for (let i = 0; i < states.length; i++) {
        if (states[i]!.id === vis.id) {
          itemState = states[i]!;
          break;
        }
      }
      if (!itemState || !itemState.active) {
        // Dimmed cleanly while respawning
        vis.outerMat.color.setHex(0x47413c);
        vis.outerMat.opacity = 0.25;
        vis.crossMat.color.setHex(0x47413c);
        vis.crossMat.opacity = 0.2;
        vis.fillMat.opacity = 0.06;
        vis.blastRingMesh.visible = false;
        vis.blastFillMesh.visible = false;
        continue;
      }

      if (itemState.armedTimer > 0) {
        // Flashing bright orange-white during fuse!
        const flash = Math.sin(elapsedSec * 42) > 0;
        const fuseFrac = Math.max(0.15, Math.min(1, itemState.progress || 0.65));
        vis.outerMat.color.setHex(flash ? 0xf8f7ff : 0xff5e00);
        vis.outerMat.opacity = 1.0;
        vis.crossMat.color.setHex(flash ? 0xf8f7ff : 0xffe600);
        vis.crossMat.opacity = 1.0;
        vis.fillMat.color.setHex(flash ? 0xffe600 : 0xff5e00);
        vis.fillMat.opacity = 0.65;

        vis.blastRingMesh.visible = true;
        vis.blastRingMat.color.setHex(flash ? 0xf8f7ff : 0xffe600);
        vis.blastFillMesh.visible = true;
        vis.blastFillMesh.scale.setScalar(fuseFrac);
        vis.blastFillMat.opacity = 0.2 + fuseFrac * 0.26;
      } else {
        // Idle armed powder sigil breathing subtly on ground
        const idlePulse = 0.72 + 0.22 * Math.sin(elapsedSec * 4.2 + p * 1.1);
        vis.outerMat.color.setHex(0xff8c1a);
        vis.outerMat.opacity = idlePulse;
        vis.crossMat.color.setHex(0xffe600);
        vis.crossMat.opacity = idlePulse;
        vis.fillMat.color.setHex(0xff6b00);
        vis.fillMat.opacity = 0.2;
        vis.blastRingMesh.visible = false;
        vis.blastFillMesh.visible = false;
      }
    }
  }

  dispose(): void {
    this.clearCurrentMap();

    for (const tex of this.textureCache.values()) {
      tex.dispose();
    }
    this.textureCache.clear();

    this.hearthGlowTex.dispose();
    this.portalGlowTex.dispose();
    this.abyssGeom.dispose();
    this.abyssMat.dispose();
    this.scene.remove(this.root);
  }
}
