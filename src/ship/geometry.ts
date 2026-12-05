import * as THREE from 'three';

export type SurfaceFn = (u: number, v: number) => THREE.Vector3;

/**
 * Turn a parametric surface into a closed, printable solid by offsetting it
 * along `dir` by ±thickness/2 and stitching the borders together.
 * Pass `dir = null` to offset along the surface's own normal instead (for
 * strips that follow a curved hull).
 *
 * The result is watertight and consistently wound (outward normals), which is
 * what slicers need. UVs on both faces are (u, v); the rim gets (0, 0).
 */
export function thickSurface(
  fn: SurfaceFn,
  dir: THREE.Vector3 | null,
  thickness: number,
  nu: number,
  nv: number,
): THREE.BufferGeometry {
  const grid: THREE.Vector3[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) grid.push(fn(i / nu, j / nv));
  }

  // Make the "front" layer the one on the du × dv side so winding is outward.
  const normalAt = (u: number, v: number) => {
    const e = 1e-3;
    const uu = Math.min(1 - e, Math.max(e, u)), vv = Math.min(1 - e, Math.max(e, v));
    const du = fn(uu + e, vv).sub(fn(uu - e, vv));
    const dv = fn(uu, vv + e).sub(fn(uu, vv - e));
    return du.cross(dv).normalize();
  };
  let fixedHalf: THREE.Vector3 | null = null;
  if (dir) {
    const n = dir.clone().normalize();
    if (normalAt(0.5, 0.5).dot(n) < 0) n.negate();
    fixedHalf = n.multiplyScalar(thickness / 2);
  }

  const count = grid.length;
  const positions = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  for (let k = 0; k < count; k++) {
    const p = grid[k];
    const half =
      fixedHalf ?? normalAt((k % (nu + 1)) / nu, Math.floor(k / (nu + 1)) / nv).multiplyScalar(thickness / 2);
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

/**
 * Closed tube along a polyline, with per-point radius and capped ends.
 * Uses parallel-transport frames so the tube doesn't twist.
 */
export function tube(points: THREE.Vector3[], radii: number | number[], radial = 10): THREE.BufferGeometry {
  const n = points.length;
  const r = (i: number) => (typeof radii === 'number' ? radii : radii[i]);
  const tangents = points.map((_, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n - 1, i + 1)];
    return b.clone().sub(a).normalize();
  });
  // Initial normal: any vector not parallel to the first tangent.
  const t0 = tangents[0];
  const helper = Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  let normal = new THREE.Vector3().crossVectors(t0, helper).normalize();

  const positions: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      // Parallel transport: rotate the previous normal by the change in tangent.
      const q = new THREE.Quaternion().setFromUnitVectors(tangents[i - 1], tangents[i]);
      normal = normal.applyQuaternion(q).normalize();
    }
    const binormal = new THREE.Vector3().crossVectors(tangents[i], normal);
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const p = points[i]
        .clone()
        .addScaledVector(normal, Math.cos(a) * r(i))
        .addScaledVector(binormal, Math.sin(a) * r(i));
      positions.push(p.x, p.y, p.z);
    }
  }
  const startCap = n * radial;
  const endCap = startCap + 1;
  positions.push(points[0].x, points[0].y, points[0].z, points[n - 1].x, points[n - 1].y, points[n - 1].z);

  const indices: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < radial; k++) {
      const k2 = (k + 1) % radial;
      const a = i * radial + k, b = i * radial + k2, c = (i + 1) * radial + k2, d = (i + 1) * radial + k;
      indices.push(a, b, c, a, c, d);
    }
  }
  for (let k = 0; k < radial; k++) {
    const k2 = (k + 1) % radial;
    indices.push(startCap, k2, k);
    indices.push(endCap, (n - 1) * radial + k, (n - 1) * radial + k2);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** Sample a curve function into points, for `tube`. */
export function sampleCurve(fn: (s: number) => THREE.Vector3, segments: number): THREE.Vector3[] {
  return Array.from({ length: segments + 1 }, (_, i) => fn(i / segments));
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

/**
 * Closed solid between two convex polygons with the same number of corners
 * (a prism or a tapered frustum). Winding is fixed so normals point outward.
 */
export function prism(bottom: THREE.Vector3[], top: THREE.Vector3[]): THREE.BufferGeometry {
  const n = bottom.length;
  if (top.length !== n || n < 3) throw new Error('prism needs two polygons with the same corner count');
  const pts = [...bottom, ...top];
  const idx: number[] = [];
  for (let i = 1; i + 1 < n; i++) idx.push(0, i + 1, i, n, n + i, n + i + 1);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(i, j, n + j, i, n + j, n + i);
  }
  // If the polygons were given the other way round, the solid is inside-out: flip it.
  const c = new THREE.Vector3();
  pts.forEach((v) => c.add(v));
  c.divideScalar(pts.length);
  const [a, b, d] = [pts[idx[0]], pts[idx[1]], pts[idx[2]]];
  const normal = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a));
  if (normal.dot(new THREE.Vector3().subVectors(a, c)) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  }
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Grow a convex polygon outward by `d` (every edge moves out by exactly d). */
export function offsetConvex(poly: THREE.Vector2[], d: number): THREE.Vector2[] {
  const ccw = THREE.ShapeUtils.area(poly) > 0;
  const n = poly.length;
  // Outward normal of edge i (poly[i] → poly[i+1]).
  const normal = (i: number) => {
    const e = poly[(i + 1) % n].clone().sub(poly[i]).normalize();
    return ccw ? new THREE.Vector2(e.y, -e.x) : new THREE.Vector2(-e.y, e.x);
  };
  return poly.map((_, i) => {
    const n0 = normal((i - 1 + n) % n);
    const n1 = normal(i);
    // The corner moves along the bisector far enough that both edges move by d.
    const bis = n0.clone().add(n1);
    return poly[i].clone().addScaledVector(bis, d / (1 + n0.dot(n1)));
  });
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
