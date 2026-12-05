import * as THREE from 'three';

/**
 * Flatten the printable meshes of the ship into triangle lists in millimetres,
 * Z-up (the convention every slicer uses), resting on z = 0 and centred on XY.
 */

export interface PrintPart {
  name: string;
  /** 9 floats per triangle, millimetres, Z-up. */
  positions: Float32Array;
  /** Per-triangle colour (hex like "#aabbcc"). */
  triColors: string[];
  /** True if the part's triangles have more than one colour (e.g. the hull). */
  multiColor: boolean;
}

export interface PrintModel {
  parts: PrintPart[];
  /** Bounding box size in mm (x = width, y = length, z = height). */
  size: THREE.Vector3;
  /** Millimetres per model unit that was used. */
  scale: number;
  triangles: number;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const tmpColor = new THREE.Color();

function isPrintable(obj: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) {
    if (o.userData.printable === false) return false;
  }
  return true;
}

/**
 * By default the model is scaled so its length is `printLengthMm`.
 * Pass `fixedScale` (mm per model unit) to use a known scale instead, e.g. so a
 * kit plate prints at exactly the same size as the assembled ship.
 */
/** The mm-per-unit scale collectPrintModel would pick for `root` (its length fitted to printLengthMm). */
export function printScale(root: THREE.Object3D, printLengthMm: number): number {
  root.updateMatrixWorld(true);
  const rootInv = root.matrixWorld.clone().invert();
  let lo = Infinity, hi = -Infinity;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !isPrintable(mesh)) return;
    const m = new THREE.Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld);
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const z = tmpA.fromBufferAttribute(pos, i).applyMatrix4(m).z;
      lo = Math.min(lo, z);
      hi = Math.max(hi, z);
    }
  });
  return hi > lo ? printLengthMm / (hi - lo) : 1;
}

export function collectPrintModel(root: THREE.Object3D, printLengthMm: number, fixedScale?: number): PrintModel {
  root.updateMatrixWorld(true);
  // Express everything relative to the ship root, so bobbing on the waves doesn't tilt the print.
  const rootInv = root.matrixWorld.clone().invert();
  // Y-up → Z-up: (x, y, z) → (x, -z, y). Bow ends up pointing at -Y.
  const toZUp = new THREE.Matrix4().makeRotationX(Math.PI / 2);

  const raw: { name: string; pos: number[]; colors: string[] }[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !isPrintable(mesh)) return;
    const geom = mesh.geometry as THREE.BufferGeometry;
    const posAttr = geom.getAttribute('position');
    // Prefer flat base colours (no plank shading) so the 3MF gets one part per real colour.
    const colAttr = geom.getAttribute('baseColor') ?? geom.getAttribute('color');
    const index = geom.getIndex();
    const matrix = new THREE.Matrix4().multiplyMatrices(toZUp, rootInv).multiply(mesh.matrixWorld);

    const material = mesh.material as THREE.MeshStandardMaterial;
    const fallback: string = mesh.userData.printColor ?? `#${material.color.getHexString()}`;
    const triCount = (index ? index.count : posAttr.count) / 3;
    const pos: number[] = [];
    const colors: string[] = [];
    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      tmpA.fromBufferAttribute(posAttr, i0).applyMatrix4(matrix);
      tmpB.fromBufferAttribute(posAttr, i1).applyMatrix4(matrix);
      tmpC.fromBufferAttribute(posAttr, i2).applyMatrix4(matrix);
      pos.push(tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z, tmpC.x, tmpC.y, tmpC.z);
      if (colAttr) {
        tmpColor.fromBufferAttribute(colAttr as THREE.BufferAttribute, i0);
        colors.push(`#${tmpColor.getHexString()}`);
      } else {
        colors.push(fallback);
      }
    }
    raw.push({ name: mesh.name || 'part', pos, colors });
  });

  // Fit the overall length (Y after the rotation) to the requested print size.
  const box = new THREE.Box3();
  for (const r of raw) {
    for (let i = 0; i < r.pos.length; i += 3) box.expandByPoint(tmpA.set(r.pos[i], r.pos[i + 1], r.pos[i + 2]));
  }
  const size = box.getSize(new THREE.Vector3());
  const scale = fixedScale ?? (size.y > 0 ? printLengthMm / size.y : 1);
  const center = box.getCenter(new THREE.Vector3());
  const offset = new THREE.Vector3(-center.x, -center.y, -box.min.z);

  let triangles = 0;
  const parts: PrintPart[] = [];
  for (const r of raw) {
    const positions: number[] = [];
    const triColors: string[] = [];
    for (let t = 0; t < r.colors.length; t++) {
      const p = r.pos.slice(t * 9, t * 9 + 9);
      for (let k = 0; k < 9; k += 3) {
        p[k] = (p[k] + offset.x) * scale;
        p[k + 1] = (p[k + 1] + offset.y) * scale;
        p[k + 2] = (p[k + 2] + offset.z) * scale;
      }
      // Drop zero-area triangles (they come from collapsed sail tips etc.).
      tmpA.set(p[3] - p[0], p[4] - p[1], p[5] - p[2]);
      tmpB.set(p[6] - p[0], p[7] - p[1], p[8] - p[2]);
      if (tmpA.cross(tmpB).lengthSq() < 1e-12) continue;
      positions.push(...p);
      triColors.push(r.colors[t]);
    }
    triangles += triColors.length;
    parts.push({
      name: r.name,
      positions: new Float32Array(positions),
      triColors,
      multiColor: new Set(triColors).size > 1,
    });
  }

  return { parts, size: size.multiplyScalar(scale), scale, triangles };
}
