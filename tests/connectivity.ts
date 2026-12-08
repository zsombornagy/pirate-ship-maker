import * as THREE from 'three';

/**
 * Printability check: which meshes are not attached, directly or through
 * other parts, to the hull? Two parts are attached when their surfaces cross
 * or come within `tol` of each other, or one sits entirely inside the other.
 */
export interface Part {
  name: string;
  tris: Float32Array;
  box: THREE.Box3;
  boxes: Float32Array; // per-triangle AABB: minx, miny, minz, maxx, maxy, maxz
  grid: Map<number, number[]>;
}

const G = 0.5; // bucket size of the per-part triangle index
const gkey = (i: number, j: number, k: number) => ((i + 1024) * 2048 + (j + 1024)) * 2048 + (k + 1024);

function makePart(name: string, tris: Float32Array): Part {
  const n = tris.length / 9;
  const boxes = new Float32Array(n * 6);
  const box = new THREE.Box3();
  const grid = new Map<number, number[]>();
  for (let f = 0; f < n; f++) {
    const i = f * 9;
    for (let a = 0; a < 3; a++) {
      boxes[f * 6 + a] = Math.min(tris[i + a], tris[i + 3 + a], tris[i + 6 + a]);
      boxes[f * 6 + 3 + a] = Math.max(tris[i + a], tris[i + 3 + a], tris[i + 6 + a]);
    }
    box.expandByPoint(new THREE.Vector3(boxes[f * 6], boxes[f * 6 + 1], boxes[f * 6 + 2]));
    box.expandByPoint(new THREE.Vector3(boxes[f * 6 + 3], boxes[f * 6 + 4], boxes[f * 6 + 5]));
    const lo = [0, 1, 2].map((a) => Math.floor(boxes[f * 6 + a] / G));
    const hi = [0, 1, 2].map((a) => Math.floor(boxes[f * 6 + 3 + a] / G));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const k = gkey(x, y, z);
      const l = grid.get(k);
      if (l) l.push(f);
      else grid.set(k, [f]);
    }
  }
  return { name, tris, box, boxes, grid };
}

export function printableParts(group: THREE.Object3D): Part[] {
  group.updateMatrixWorld(true);
  const parts: Part[] = [];
  const v = new THREE.Vector3();
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.printable === false) return;
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const pos = g.getAttribute('position');
    const tris = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      tris[i * 3] = v.x;
      tris[i * 3 + 1] = v.y;
      tris[i * 3 + 2] = v.z;
    }
    parts.push(makePart(mesh.name, tris));
  });
  return parts;
}

/** Triangles of P whose boxes meet `box` (given as min/max arrays). */
function near(P: Part, lo: number[], hi: number[], out: Set<number>) {
  out.clear();
  const a = lo.map((v) => Math.floor(v / G)), b = hi.map((v) => Math.floor(v / G));
  for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) {
    for (const f of P.grid.get(gkey(x, y, z)) ?? []) {
      const B = P.boxes;
      if (B[f * 6] > hi[0] || B[f * 6 + 1] > hi[1] || B[f * 6 + 2] > hi[2]) continue;
      if (B[f * 6 + 3] < lo[0] || B[f * 6 + 4] < lo[1] || B[f * 6 + 5] < lo[2]) continue;
      out.add(f);
    }
  }
}

const triOf = (P: Part, f: number, t: THREE.Triangle) => {
  const s = P.tris, i = f * 9;
  t.a.set(s[i], s[i + 1], s[i + 2]);
  t.b.set(s[i + 3], s[i + 4], s[i + 5]);
  t.c.set(s[i + 6], s[i + 7], s[i + 8]);
  return t;
};

const ray = new THREE.Ray(), hit = new THREE.Vector3(), cp = new THREE.Vector3();
/** Does an edge of `s` pierce `t`, or a corner of `s` lie within tol of `t`? */
function oneWay(s: THREE.Triangle, t: THREE.Triangle, tol: number): boolean {
  const pts = [s.a, s.b, s.c];
  for (let e = 0; e < 3; e++) {
    const p = pts[e], q = pts[(e + 1) % 3];
    if (t.closestPointToPoint(p, cp).distanceToSquared(p) <= tol * tol) return true;
    const len = p.distanceTo(q);
    if (len < 1e-9) continue;
    ray.origin.copy(p);
    ray.direction.subVectors(q, p).divideScalar(len);
    if (ray.intersectTriangle(t.a, t.b, t.c, false, hit) && hit.distanceTo(p) <= len) return true;
  }
  return false;
}

/** Ray-parity point-in-mesh (tilted ray to dodge edges). */
function inside(p: THREE.Vector3, P: Part): boolean {
  const r = new THREE.Ray(p, new THREE.Vector3(1, 0.0123, 0.0071).normalize());
  const t = new THREE.Triangle();
  let hits = 0;
  for (let f = 0; f < P.tris.length / 9; f++) {
    if (P.boxes[f * 6 + 3] < p.x) continue;
    triOf(P, f, t);
    if (r.intersectTriangle(t.a, t.b, t.c, false, hit)) hits++;
  }
  return hits % 2 === 1;
}

export function touching(A: Part, B: Part, tol: number): boolean {
  if (!A.box.clone().expandByScalar(tol).intersectsBox(B.box)) return false;
  // Walk the part with fewer triangles in the overlap.
  const region = A.box.clone().expandByScalar(tol).intersect(B.box.clone().expandByScalar(tol));
  const sa = new Set<number>(), sb = new Set<number>(), cand = new Set<number>();
  near(A, region.min.toArray(), region.max.toArray(), sa);
  near(B, region.min.toArray(), region.max.toArray(), sb);
  const [S, T, fs] = sa.size <= sb.size ? [A, B, sa] : [B, A, sb];
  const s = new THREE.Triangle(), t = new THREE.Triangle();
  for (const f of fs) {
    const lo = [0, 1, 2].map((a) => S.boxes[f * 6 + a] - tol), hi = [0, 1, 2].map((a) => S.boxes[f * 6 + 3 + a] + tol);
    near(T, lo, hi, cand);
    triOf(S, f, s);
    for (const g of cand) {
      triOf(T, g, t);
      if (oneWay(s, t, tol) || oneWay(t, s, tol)) return true;
    }
  }
  // No surface contact: is one entirely inside the other?
  const first = (P: Part) => new THREE.Vector3(P.tris[0], P.tris[1], P.tris[2]);
  if (A.box.containsBox(B.box) && inside(first(B), A)) return true;
  if (B.box.containsBox(A.box) && inside(first(A), B)) return true;
  return false;
}

/** Printable parts that are not attached to the hull. */
export function floatingParts(group: THREE.Object3D, tol = 0.02): Part[] {
  const parts = printableParts(group);
  const parent = parts.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      if (find(i) === find(j)) continue;
      if (touching(parts[i], parts[j], tol)) parent[find(i)] = find(j);
    }
  }
  const hull = parts.findIndex((p) => p.name === 'hull');
  return parts.filter((_, i) => find(i) !== find(hull));
}
