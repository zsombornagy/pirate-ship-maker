import * as THREE from 'three';
import { fixed4 } from '../src/print/weld';

/** Signed volume of a closed, indexed mesh; positive means its normals point outward. */
export function signedVolume(geom: THREE.BufferGeometry): number {
  const pos = geom.getAttribute('position');
  const idx = geom.getIndex()!;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(pos, idx.getX(i));
    b.fromBufferAttribute(pos, idx.getX(i + 1));
    c.fromBufferAttribute(pos, idx.getX(i + 2));
    v += a.dot(b.cross(c)) / 6;
  }
  return v;
}

/** Signed volume of a triangle soup (9 floats per triangle). */
export function soupVolume(p: Float32Array): number {
  let v = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.length; i += 9) {
    a.fromArray(p, i);
    b.fromArray(p, i + 3);
    c.fromArray(p, i + 6);
    v += a.dot(b.cross(c)) / 6;
  }
  return v;
}

/** Weld a triangle soup the way the 3MF writer does, so watertightness can be checked. */
export function weldSoup(positions: Float32Array): THREE.BufferGeometry {
  const keys = new Map<string, number>();
  const verts: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const key = [0, 1, 2].map((k) => fixed4(positions[i + k])).join(',');
    let v = keys.get(key);
    if (v === undefined) {
      v = keys.size;
      keys.set(key, v);
      verts.push(positions[i], positions[i + 1], positions[i + 2]);
    }
    index.push(v);
  }
  // Triangles that collapse when welded are dropped by the writer too.
  for (let t = index.length - 3; t >= 0; t -= 3) {
    if (index[t] === index[t + 1] || index[t + 1] === index[t + 2] || index[t] === index[t + 2]) index.splice(t, 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(index);
  return g;
}
