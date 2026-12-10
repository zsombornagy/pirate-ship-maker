import * as THREE from 'three';
import type { BuiltShip } from '../ship/buildShip';
import { tags } from '../ship/tags';
import { splitByColor } from './splitByColor';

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

/** False if the object or any of its parents is preview-only. */
function isPrintable(obj: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) {
    if (tags(o).printable === false) return false;
  }
  return true;
}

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

/**
 * How big to print: fit the model's length to `lengthMm`, or use a known
 * `scale` (mm per model unit), e.g. so a kit plate prints at exactly the size
 * of the assembled ship.
 */
export type PrintSize = { lengthMm: number } | { scale: number };

export interface CollectOptions {
  /**
   * Split multi-coloured meshes (the hull) into one closed solid per colour, so
   * every part can get its own filament in a slicer. The colour bands become
   * thin shells set into the surface; the parts touch but never overlap.
   */
  splitColors?: boolean;
}

export function collectPrintModel(root: THREE.Object3D, size: PrintSize, options: CollectOptions = {}): PrintModel {
  root.updateMatrixWorld(true);
  // Express everything relative to the ship root, so bobbing on the waves doesn't tilt the print.
  const rootInv = root.matrixWorld.clone().invert();
  // Y-up → Z-up: (x, y, z) → (x, -z, y). Bow ends up pointing at -Y.
  const toZUp = new THREE.Matrix4().makeRotationX(Math.PI / 2);

  type Split = { solid: THREE.BufferGeometry; triColors: string[]; matrix: THREE.Matrix4; depth: number };
  const raw: { name: string; pos: number[]; colors: string[]; split?: Split }[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !isPrintable(mesh)) return;
    const geom = mesh.geometry as THREE.BufferGeometry;
    const posAttr = geom.getAttribute('position');
    // Prefer flat base colours (no plank shading) so the 3MF gets one part per real colour.
    const colAttr = geom.getAttribute('baseColor') ?? geom.getAttribute('color');
    const index = geom.getIndex();
    const matrix = new THREE.Matrix4().multiplyMatrices(toZUp, rootInv).multiply(mesh.matrixWorld);

    // Split later, once the print scale is known, so it can be checked in final millimetres.
    const { solid, skinDepth = 0.05, printColor } = tags(mesh);
    let split: Split | undefined;
    if (options.splitColors && solid && colAttr) {
      // Triangle t of the display mesh is triangle t of the indexed solid (colorHull keeps the order).
      const triColors: string[] = [];
      for (let t = 0; t < colAttr.count / 3; t++) triColors.push(`#${tmpColor.fromBufferAttribute(colAttr as THREE.BufferAttribute, t * 3).getHexString()}`);
      split = { solid, triColors, matrix, depth: skinDepth };
    }

    const material = mesh.material as THREE.MeshStandardMaterial;
    const fallback = printColor ?? `#${material.color.getHexString()}`;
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
    raw.push({ name: mesh.name || 'part', pos, colors, split });
  });

  // Fit the overall length (Y after the rotation) to the requested print size.
  const box = new THREE.Box3();
  for (const r of raw) {
    for (let i = 0; i < r.pos.length; i += 3) box.expandByPoint(tmpA.set(r.pos[i], r.pos[i + 1], r.pos[i + 2]));
  }
  const extent = box.getSize(new THREE.Vector3());
  const scale = 'scale' in size ? size.scale : extent.y > 0 ? size.lengthMm / extent.y : 1;
  const center = box.getCenter(new THREE.Vector3());
  const offset = new THREE.Vector3(-center.x, -center.y, -box.min.z);

  let triangles = 0;
  const parts: PrintPart[] = [];
  const toMm = new THREE.Matrix4().makeScale(scale, scale, scale).multiply(new THREE.Matrix4().makeTranslation(offset));
  for (const r of raw) {
    if (r.split) {
      const { solid, triColors, matrix, depth } = r.split;
      for (const piece of splitByColor(solid, triColors, toMm.clone().multiply(matrix), depth * scale, r.name)) {
        triangles += piece.colors.length;
        parts.push({ name: piece.name, positions: new Float32Array(piece.pos), triColors: piece.colors, multiColor: false });
      }
      continue;
    }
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

  return { parts, size: extent.multiplyScalar(scale), scale, triangles };
}

/**
 * The ship as it goes to the printer, `lengthMm` long: the kit plate when
 * there is one, at the assembled ship's scale so the pieces fit together.
 */
export function shipPrintModel(ship: BuiltShip, plate: THREE.Object3D | null, lengthMm: number, options: CollectOptions = {}): PrintModel {
  if (plate) return collectPrintModel(plate, { scale: printScale(ship.group, lengthMm) }, options);
  return collectPrintModel(ship.group, { lengthMm }, options);
}
