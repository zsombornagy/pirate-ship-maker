import * as THREE from 'three';

/**
 * Tools for carving organic shapes (figureheads) as closed, printable solids.
 * Everything here returns indexed geometry whose triangles face outward.
 */

/**
 * A solid through a sequence of rings. Every ring is a closed polygon with
 * the same number of points, in the same order. Open lofts get flat caps at
 * both ends; `closed` lofts wrap around (a torus-like band, no caps).
 */
export function loft(rings: THREE.Vector3[][], closed = false): THREE.BufferGeometry {
  const m = rings.length;
  const n = rings[0].length;
  const positions: number[] = [];
  for (const ring of rings) for (const v of ring) positions.push(v.x, v.y, v.z);
  const index: number[] = [];
  const quads = closed ? m : m - 1;
  for (let i = 0; i < quads; i++) {
    const i2 = (i + 1) % m;
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      const a = i * n + k, b = i * n + k2, c = i2 * n + k2, d = i2 * n + k;
      index.push(a, b, c, a, c, d);
    }
  }
  if (!closed) {
    for (const [ring, flip] of [[0, true], [m - 1, false]] as const) {
      const centre = rings[ring].reduce((acc, v) => acc.add(v), new THREE.Vector3()).divideScalar(n);
      const ci = positions.length / 3;
      positions.push(centre.x, centre.y, centre.z);
      for (let k = 0; k < n; k++) {
        const a = ring * n + k, b = ring * n + ((k + 1) % n);
        index.push(...(flip ? [ci, b, a] : [ci, a, b]));
      }
    }
  }
  return solid(positions, index);
}

/** Indexed geometry, flipped if needed so it encloses positive volume. */
function solid(positions: number[], index: number[]): THREE.BufferGeometry {
  let vol = 0;
  const p = (i: number) => new THREE.Vector3(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]);
  for (let t = 0; t < index.length; t += 3) vol += p(index[t]).dot(p(index[t + 1]).cross(p(index[t + 2])));
  if (vol < 0) for (let t = 0; t < index.length; t += 3) [index[t + 1], index[t + 2]] = [index[t + 2], index[t + 1]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A rounded-rectangle-ish cross-section: |x/rx|^e + |y/ry|^e = 1 (e = 2 is an ellipse, higher is boxier). */
export function superellipse(n: number, rx: number, ry: number, e = 2, cx = 0, cy = 0): THREE.Vector2[] {
  return Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    return new THREE.Vector2(cx + rx * Math.sign(c) * Math.abs(c) ** (2 / e), cy + ry * Math.sign(s) * Math.abs(s) ** (2 / e));
  });
}

/**
 * Sweep cross-sections along a spine. `section(t, i)` gives the 2D outline at
 * spine point i (t from 0 to 1): x runs sideways, y along `up` (projected so
 * it is square to the spine). Sections must all have the same point count.
 */
export function sweep(
  spine: THREE.Vector3[],
  section: (t: number, i: number) => THREE.Vector2[],
  up = new THREE.Vector3(0, 1, 0),
): THREE.BufferGeometry {
  const n = spine.length;
  let prevY: THREE.Vector3 | null = null;
  const rings = spine.map((p, i) => {
    const tangent = spine[Math.min(n - 1, i + 1)].clone().sub(spine[Math.max(0, i - 1)]).normalize();
    let y = up.clone().addScaledVector(tangent, -up.dot(tangent));
    // Where the spine runs along `up`, carry the previous frame on instead.
    if (y.lengthSq() < 1e-4) y = prevY ? prevY.clone().addScaledVector(tangent, -prevY.dot(tangent)) : new THREE.Vector3(1, 0, 0).cross(tangent);
    y.normalize();
    prevY = y;
    const x = new THREE.Vector3().crossVectors(y, tangent).normalize();
    return section(n === 1 ? 0 : i / (n - 1), i).map((q) => p.clone().addScaledVector(x, q.x).addScaledVector(y, q.y));
  });
  return loft(rings);
}

/**
 * A sphere bent into shape: every point of a unit sphere (x, y, z) goes
 * through `shape`. The result is closed as long as `shape` is continuous.
 */
export function blob(shape: (v: THREE.Vector3) => THREE.Vector3, widthSegments = 24, heightSegments = 16): THREE.BufferGeometry {
  // Build the sphere's grid ourselves so the seam and poles are shared vertices.
  const positions: number[] = [];
  const index: number[] = [];
  const W = widthSegments, H = heightSegments;
  const push = (v: THREE.Vector3) => positions.push(...shape(v).toArray()) / 3 - 1;
  const top = push(new THREE.Vector3(0, 1, 0));
  const rows: number[][] = [];
  for (let j = 1; j < H; j++) {
    const phi = (j / H) * Math.PI;
    rows.push(Array.from({ length: W }, (_, i) => {
      const th = (i / W) * Math.PI * 2;
      return push(new THREE.Vector3(Math.sin(phi) * Math.sin(th), Math.cos(phi), Math.sin(phi) * Math.cos(th)));
    }));
  }
  const bottom = push(new THREE.Vector3(0, -1, 0));
  for (let i = 0; i < W; i++) {
    const i2 = (i + 1) % W;
    index.push(top, rows[0][i], rows[0][i2]);
    index.push(bottom, rows[H - 2][i2], rows[H - 2][i]);
    for (let j = 0; j + 1 < rows.length; j++) index.push(rows[j][i], rows[j + 1][i], rows[j + 1][i2], rows[j][i], rows[j + 1][i2], rows[j][i2]);
  }
  return solid(positions, index);
}

/** A tapered spike from `base` (radius r) to a point at `tip`, with `sides` faces. */
export function spike(base: THREE.Vector3, tip: THREE.Vector3, r: number, sides = 5): THREE.BufferGeometry {
  const axis = tip.clone().sub(base).normalize();
  const up = Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  return sweep([base, tip], (t) => superellipse(sides, t === 0 ? r : r * 0.02, t === 0 ? r : r * 0.02), up);
}

/** Merge solids into one geometry (each stays its own closed shell). */
export function merge(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  for (const g of geoms) {
    const base = positions.length / 3;
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    const idx = g.getIndex();
    if (idx) for (let i = 0; i < idx.count; i++) index.push(base + idx.getX(i));
    else for (let i = 0; i < pos.count; i++) index.push(base + i);
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setIndex(index);
  out.computeVertexNormals();
  return out;
}
