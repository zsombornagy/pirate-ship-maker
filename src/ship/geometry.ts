import * as THREE from 'three';

export type SurfaceFn = (u: number, v: number) => THREE.Vector3;

/**
 * Turn a parametric surface into a closed, printable solid by offsetting it
 * along `dir` by ±thickness/2 and stitching the borders together.
 *
 * The result is watertight and consistently wound (outward normals), which is
 * what slicers need. UVs on both faces are (u, v); the rim gets (0, 0).
 */
export function thickSurface(
  fn: SurfaceFn,
  dir: THREE.Vector3,
  thickness: number,
  nu: number,
  nv: number,
): THREE.BufferGeometry {
  const grid: THREE.Vector3[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) grid.push(fn(i / nu, j / nv));
  }

  // Make the "front" layer the one on the du × dv side so winding is outward.
  const c = fn(0.5, 0.5);
  const du = fn(0.5 + 1e-3, 0.5).sub(c);
  const dv = fn(0.5, 0.5 + 1e-3).sub(c);
  const n = dir.clone().normalize();
  if (new THREE.Vector3().crossVectors(du, dv).dot(n) < 0) n.negate();
  const half = n.multiplyScalar(thickness / 2);

  const count = grid.length;
  const positions = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  for (let k = 0; k < count; k++) {
    const p = grid[k];
    positions.set([p.x + half.x, p.y + half.y, p.z + half.z], k * 3);
    positions.set([p.x - half.x, p.y - half.y, p.z - half.z], (count + k) * 3);
    const u = (k % (nu + 1)) / nu;
    const v = Math.floor(k / (nu + 1)) / nv;
    uvs.set([u, v], k * 2);
    uvs.set([u, v], (count + k) * 2);
  }

  const idx = (i: number, j: number) => j * (nu + 1) + i;
  const indices: number[] = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = idx(i, j), b = idx(i + 1, j), cc = idx(i + 1, j + 1), d = idx(i, j + 1);
      indices.push(a, b, cc, a, cc, d); // front
      indices.push(count + a, count + cc, count + b, count + a, count + d, count + cc); // back
    }
  }

  // Border loop, counter-clockwise in (u, v) space.
  const loop: number[] = [];
  for (let i = 0; i < nu; i++) loop.push(idx(i, 0));
  for (let j = 0; j < nv; j++) loop.push(idx(nu, j));
  for (let i = nu; i > 0; i--) loop.push(idx(i, nv));
  for (let j = nv; j > 0; j--) loop.push(idx(0, j));
  for (let k = 0; k < loop.length; k++) {
    const p = loop[k];
    const q = loop[(k + 1) % loop.length];
    indices.push(p, count + p, count + q, p, count + q, q);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/** Cylinder between two points (closed, so it prints). */
export function cylinderBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusA: number,
  radiusB: number = radiusA,
  segments = 12,
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  // CylinderGeometry's top is +y; radiusTop belongs to b.
  const g = new THREE.CylinderGeometry(radiusB, radiusA, len, segments, 1, false);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5),
    q,
    new THREE.Vector3(1, 1, 1),
  );
  g.applyMatrix4(m);
  return g;
}

/** Axis-aligned box centred on `center`. */
export function boxAt(center: THREE.Vector3, sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate(center.x, center.y, center.z);
  return g;
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Checks that an indexed mesh is a closed 2-manifold with consistent winding:
 * every directed edge appears exactly once and its reverse exactly once.
 * Used by the tests to guarantee exports are printable.
 */
export function isWatertight(geom: THREE.BufferGeometry): { ok: boolean; badEdges: number } {
  const index = geom.getIndex();
  if (!index) throw new Error('isWatertight expects indexed geometry');
  const directed = new Map<string, number>();
  for (let t = 0; t < index.count; t += 3) {
    const tri = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    for (let e = 0; e < 3; e++) {
      const key = `${tri[e]}_${tri[(e + 1) % 3]}`;
      directed.set(key, (directed.get(key) ?? 0) + 1);
    }
  }
  let bad = 0;
  for (const [key, n] of directed) {
    const [a, b] = key.split('_');
    if (n !== 1 || directed.get(`${b}_${a}`) !== 1) bad++;
  }
  return { ok: bad === 0, badEdges: bad };
}
