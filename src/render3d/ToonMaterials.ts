import * as THREE from 'three';

/**
 * Shared cel-shading, Spider-Verse comic ink outline, and vertex-color
 * geometry-merging primitives for HEXVAULT's Three.js 3D renderer.
 */

export const INK_OUTLINE_HEX = 0x0b0a14;
export const HIT_FLASH_HEX = 0xf8f7ff;

let cachedGradientMap: THREE.DataTexture | null = null;
let cachedOutlineMaterial: THREE.MeshBasicMaterial | null = null;
let cachedFlashMaterial: THREE.MeshBasicMaterial | null = null;

/**
 * Cached 3-step NearestFilter Spider-Verse cel ramp:
 * shadow = 0.42, midtone = 0.80, highlight = 1.00.
 * Uses 4-byte RGBA texels so WebGL2 UNPACK_ALIGNMENT=4 never misreads rows.
 */
export function getCelGradientMap(): THREE.DataTexture {
  if (cachedGradientMap) return cachedGradientMap;

  const s0 = Math.round(0.42 * 255); // 107
  const s1 = Math.round(0.80 * 255); // 204
  const s2 = 255;

  const data = new Uint8Array([
    s0, s0, s0, 255,
    s1, s1, s1, 255,
    s2, s2, s2, 255,
  ]);

  const texture = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;

  cachedGradientMap = texture;
  return cachedGradientMap;
}

/**
 * Creates a crisp 3-step cel-shaded MeshToonMaterial tuned for HEXVAULT's lighting.
 */
export function createToonMaterial(
  color: number | string,
  opts?: {
    emissive?: number | string;
    emissiveIntensity?: number;
    vertexColors?: boolean;
    side?: THREE.Side;
  },
): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color,
    gradientMap: getCelGradientMap(),
    vertexColors: opts?.vertexColors ?? false,
    side: opts?.side ?? THREE.FrontSide,
  });

  if (opts?.emissive !== undefined) {
    mat.emissive.set(opts.emissive);
    mat.emissiveIntensity = opts.emissiveIntensity ?? 1.0;
  } else if (opts?.emissiveIntensity !== undefined) {
    mat.emissiveIntensity = opts.emissiveIntensity;
  }

  return mat;
}

/**
 * Shared `#0B0A14` BackSide ink outline material.
 * Do NOT dispose directly when tearing down individual rigs.
 */
export function getOutlineMaterial(): THREE.MeshBasicMaterial {
  if (cachedOutlineMaterial) return cachedOutlineMaterial;
  cachedOutlineMaterial = new THREE.MeshBasicMaterial({
    color: INK_OUTLINE_HEX,
    side: THREE.BackSide,
  });
  return cachedOutlineMaterial;
}

/**
 * Shared `#F8F7FF` pure-white comic hit-flash material.
 * Do NOT dispose directly when tearing down individual rigs.
 */
export function getFlashMaterial(): THREE.MeshBasicMaterial {
  if (cachedFlashMaterial) return cachedFlashMaterial;
  cachedFlashMaterial = new THREE.MeshBasicMaterial({
    color: HIT_FLASH_HEX,
  });
  return cachedFlashMaterial;
}

const _outlineBox = new THREE.Box3();
const _outlineSize = new THREE.Vector3();
const _outlineCenter = new THREE.Vector3();

/**
 * Adds a slightly inflated BackSide `#0B0A14` inverted-hull outline child mesh.
 * Compensates for off-center geometry pivots and thin elongated weapons/shields
 * so ink border width stays crisp and even from every isometric angle.
 */
export function addInkOutline(mesh: THREE.Mesh, thickness = 1.08): THREE.Mesh {
  const outline = new THREE.Mesh(mesh.geometry, getOutlineMaterial());
  outline.name = '__ink_outline';
  outline.userData.isOutline = true;
  outline.castShadow = false;
  outline.receiveShadow = false;

  const geom = mesh.geometry;
  if (!geom.boundingBox) {
    geom.computeBoundingBox();
  }

  const delta = Math.max(0.01, thickness - 1);
  if (geom.boundingBox) {
    _outlineBox.copy(geom.boundingBox);
    _outlineBox.getSize(_outlineSize);
    _outlineBox.getCenter(_outlineCenter);

    const sxRaw = Math.max(_outlineSize.x, 0.25);
    const syRaw = Math.max(_outlineSize.y, 0.25);
    const szRaw = Math.max(_outlineSize.z, 0.25);
    const maxDim = Math.max(sxRaw, syRaw, szRaw);
    const minDim = Math.min(sxRaw, syRaw, szRaw);

    let sx = thickness;
    let sy = thickness;
    let sz = thickness;

    // For elongated blades, shields, limbs, or capes, compute isotropic border width
    // so thin axes don't vanish and long axes don't balloon.
    if (maxDim / minDim > 1.8) {
      const geomMean = Math.cbrt(sxRaw * syRaw * szRaw);
      const pad = geomMean * delta * 1.25;
      sx = Math.min(1.65, 1 + pad / sxRaw);
      sy = Math.min(1.65, 1 + pad / syRaw);
      sz = Math.min(1.65, 1 + pad / szRaw);
    }

    outline.scale.set(sx, sy, sz);
    outline.position.set(
      _outlineCenter.x * (1 - sx),
      _outlineCenter.y * (1 - sy),
      _outlineCenter.z * (1 - sz),
    );
  } else {
    outline.scale.setScalar(thickness);
  }

  mesh.add(outline);
  return outline;
}

export interface ColoredPart {
  geometry: THREE.BufferGeometry;
  color: number;
  matrix?: THREE.Matrix4;
}

const _vPos = new THREE.Vector3();
const _vNorm = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();
const _tmpColor = new THREE.Color();

/**
 * Bakes per-part colors into vertex `color` attributes and merges all parts
 * into a single non-indexed BufferGeometry with clean transformed normals.
 * Preserves input geometries untouched and corrects triangle winding if any
 * part matrix has a negative determinant (mirrored parts).
 */
export function mergeColoredParts(parts: readonly ColoredPart[]): THREE.BufferGeometry {
  let totalVertices = 0;
  for (let p = 0; p < parts.length; p++) {
    const geom = parts[p].geometry;
    const idx = geom.getIndex();
    if (idx) {
      totalVertices += idx.count;
    } else {
      const pos = geom.getAttribute('position');
      if (pos) totalVertices += pos.count;
    }
  }

  const positions = new Float32Array(totalVertices * 3);
  const normals = new Float32Array(totalVertices * 3);
  const colors = new Float32Array(totalVertices * 3);

  let writeOffset = 0;

  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    const geom = part.geometry;
    const posAttr = geom.getAttribute('position');
    if (!posAttr || posAttr.count === 0) continue;

    if (!geom.getAttribute('normal')) {
      geom.computeVertexNormals();
    }
    const normAttr = geom.getAttribute('normal');
    const idx = geom.getIndex();
    const count = idx ? idx.count : posAttr.count;

    const matrix = part.matrix;
    const hasMatrix = matrix !== undefined;
    let flipWinding = false;
    if (hasMatrix) {
      _normalMat.getNormalMatrix(matrix);
      flipWinding = matrix.determinant() < 0;
    }

    // THREE.Color.setHex converts sRGB hex into Three.js linear-sRGB working space,
    // which matches what vertexColors expects inside MeshToonMaterial.
    _tmpColor.setHex(part.color);
    const cr = _tmpColor.r;
    const cg = _tmpColor.g;
    const cb = _tmpColor.b;

    const writeVertex = (srcIndex: number, dstVert: number): void => {
      const out = dstVert * 3;
      _vPos.fromBufferAttribute(posAttr, srcIndex);
      if (hasMatrix) {
        _vPos.applyMatrix4(matrix);
      }
      positions[out] = _vPos.x;
      positions[out + 1] = _vPos.y;
      positions[out + 2] = _vPos.z;

      if (normAttr) {
        _vNorm.fromBufferAttribute(normAttr, srcIndex);
        if (hasMatrix) {
          _vNorm.applyMatrix3(_normalMat).normalize();
        }
      } else {
        _vNorm.set(0, 1, 0);
      }
      normals[out] = _vNorm.x;
      normals[out + 1] = _vNorm.y;
      normals[out + 2] = _vNorm.z;

      colors[out] = cr;
      colors[out + 1] = cg;
      colors[out + 2] = cb;
    };

    if (flipWinding) {
      for (let i = 0; i + 2 < count; i += 3) {
        const i0 = idx ? idx.getX(i) : i;
        const i1 = idx ? idx.getX(i + 2) : i + 2;
        const i2 = idx ? idx.getX(i + 1) : i + 1;
        writeVertex(i0, writeOffset);
        writeVertex(i1, writeOffset + 1);
        writeVertex(i2, writeOffset + 2);
        writeOffset += 3;
      }
    } else {
      for (let i = 0; i < count; i++) {
        const srcIndex = idx ? idx.getX(i) : i;
        writeVertex(srcIndex, writeOffset);
        writeOffset += 1;
      }
    }
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Convenience builder: wraps a BufferGeometry in a cel-shaded MeshToonMaterial
 * and attaches an inverted-hull `#0B0A14` comic ink outline child.
 */
export function makeOutlinedMesh(
  geometry: THREE.BufferGeometry,
  color: number | string,
  outlineScale = 1.08,
  opts?: {
    emissive?: number | string;
    emissiveIntensity?: number;
    vertexColors?: boolean;
    side?: THREE.Side;
  },
): THREE.Mesh {
  const material = createToonMaterial(color, opts);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  if (outlineScale > 1.0) {
    addInkOutline(mesh, outlineScale);
  }
  return mesh;
}

/**
 * Internal helper used by procedural 3D rigs to compose part transform matrices cleanly.
 */
export function composePartMatrix(
  px = 0,
  py = 0,
  pz = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  return new THREE.Matrix4().compose(
    new THREE.Vector3(px, py, pz),
    q,
    new THREE.Vector3(sx, sy, sz),
  );
}

/**
 * Builds a single vertex-colored outlined mesh from ColoredParts and disposes
 * the temporary source primitive geometries immediately after baking.
 */
export function buildMergedPartMesh(
  parts: readonly ColoredPart[],
  outlineScale = 1.08,
  opts?: {
    emissive?: number | string;
    emissiveIntensity?: number;
    side?: THREE.Side;
    disposeSourceGeometries?: boolean;
  },
): THREE.Mesh {
  const merged = mergeColoredParts(parts);
  if (opts?.disposeSourceGeometries !== false) {
    const seen = new Set<THREE.BufferGeometry>();
    for (let i = 0; i < parts.length; i++) {
      const g = parts[i].geometry;
      if (!seen.has(g)) {
        seen.add(g);
        g.dispose();
      }
    }
  }
  return makeOutlinedMesh(merged, 0xffffff, outlineScale, {
    vertexColors: true,
    emissive: opts?.emissive,
    emissiveIntensity: opts?.emissiveIntensity,
    side: opts?.side,
  });
}

/**
 * Zero-GC hit-flash controller for articulated 3D rigs.
 * Swaps non-outline, non-shadow body meshes to the shared pure-white flash material
 * ONLY on state transitions (zero per-frame work at steady state).
 */
export interface RigFlashController {
  setFlash(active: boolean): void;
}

export function createRigFlashController(root: THREE.Object3D): RigFlashController {
  const meshes: THREE.Mesh[] = [];
  const originalMaterials: (THREE.Material | THREE.Material[])[] = [];

  root.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh &&
      !obj.userData.isOutline &&
      !obj.userData.isShadow &&
      !obj.userData.noFlash
    ) {
      meshes.push(obj);
      originalMaterials.push(obj.material);
    }
  });

  let isFlashing = false;
  return {
    setFlash(active: boolean): void {
      if (active === isFlashing) return;
      isFlashing = active;
      const flashMat = getFlashMaterial();
      for (let i = 0; i < meshes.length; i++) {
        meshes[i].material = active ? flashMat : originalMaterials[i];
      }
    },
  };
}

/**
 * Creates a flat translucent ground contact shadow disc at y = 0.10
 * (above the y = 0 painted floor, below y = 0.25 telegraphs).
 */
export function createContactShadow(radiusX: number, radiusZ = radiusX): THREE.Mesh {
  const geom = new THREE.CircleGeometry(1, 20);
  geom.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x070b09,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.scale.set(radiusX, 1, radiusZ);
  mesh.position.y = 0.1;
  mesh.userData.isShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

/**
 * Safely disposes all owned geometries and non-shared materials inside a rig tree.
 * Never disposes cached shared singletons (`getOutlineMaterial`, `getFlashMaterial`, `getCelGradientMap`).
 */
export function disposeObject3DTree(root: THREE.Object3D): void {
  const sharedOutline = cachedOutlineMaterial;
  const sharedFlash = cachedFlashMaterial;
  const disposedGeoms = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();

  const disposeMat = (m: THREE.Material): void => {
    if (m === sharedOutline || m === sharedFlash || disposedMats.has(m)) return;
    disposedMats.add(m);
    m.dispose();
  };

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
      const geom = obj.geometry;
      if (geom && !disposedGeoms.has(geom)) {
        disposedGeoms.add(geom);
        geom.dispose();
      }
      const mat = obj.material;
      if (Array.isArray(mat)) {
        for (let i = 0; i < mat.length; i++) disposeMat(mat[i]);
      } else if (mat) {
        disposeMat(mat);
      }
    }
  });
}
