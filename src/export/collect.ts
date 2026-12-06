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

export interface CollectOptions {
  /**
   * Split multi-coloured meshes (the hull) into one closed solid per colour, so
   * every part can get its own filament in a slicer. The colour bands become
   * thin shells set into the surface; the parts touch but never overlap.
   */
  splitColors?: boolean;
}

export function collectPrintModel(
  root: THREE.Object3D,
  printLengthMm: number,
  fixedScale?: number,
  options: CollectOptions = {},
): PrintModel {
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
    const solid = mesh.userData.solid as THREE.BufferGeometry | undefined;
    let split: Split | undefined;
    if (options.splitColors && solid && colAttr) {
      // Triangle t of the display mesh is triangle t of the indexed solid (colorHull keeps the order).
      const triColors: string[] = [];
      for (let t = 0; t < colAttr.count / 3; t++) triColors.push(`#${tmpColor.fromBufferAttribute(colAttr as THREE.BufferAttribute, t * 3).getHexString()}`);
      split = { solid, triColors, matrix, depth: mesh.userData.skinDepth ?? 0.05 };
    }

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
    raw.push({ name: mesh.name || 'part', pos, colors, split });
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

  return { parts, size: size.multiplyScalar(scale), scale, triangles };
}

/**
 * Cut a closed, indexed solid with per-triangle colours into one closed solid
 * per colour. The colour covering the most area stays the body; every other
 * colour becomes a shell `depth` thick, set into the surface. The body is the
 * original solid with those regions pushed in by `depth`, so the parts fit
 * together exactly, like an inlay, and each of them is watertight on its own.
 * Works in final millimetres: parts are checked with the 3MF writer's weld.
 */
export function splitByColor(
  solid: THREE.BufferGeometry,
  colors: string[],
  matrix: THREE.Matrix4,
  depth: number,
  name: string,
): { name: string; pos: number[]; colors: string[] }[] {
  const index = solid.getIndex();
  if (!index) throw new Error('splitByColor expects an indexed solid');
  let triColors = colors;
  const posAttr = solid.getAttribute('position');
  // Vertices at the same spot (the bow and stern tips) become one, and the
  // triangles that collapse doing so are dropped, as the exporters do anyway.
  // Otherwise a pushed-in copy could differ between two copies of one point.
  const P: THREE.Vector3[] = [];
  const remap: number[] = [];
  // Weld within a small tolerance: look in the neighbouring grid cells too, so
  // two copies that straddle a cell boundary still become one vertex.
  const eps = 1e-5; // mm
  const grid = new Map<string, number[]>();
  const cell = (v: THREE.Vector3, dx = 0, dy = 0, dz = 0) =>
    `${Math.floor(v.x / eps / 4) + dx},${Math.floor(v.y / eps / 4) + dy},${Math.floor(v.z / eps / 4) + dz}`;
  for (let i = 0; i < posAttr.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
    let found = -1;
    search: for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (const c of grid.get(cell(v, dx, dy, dz)) ?? []) {
            if (P[c].distanceToSquared(v) < eps * eps) {
              found = c;
              break search;
            }
          }
        }
      }
    }
    if (found < 0) {
      found = P.length;
      P.push(v);
      const key = cell(v);
      grid.set(key, [...(grid.get(key) ?? []), found]);
    }
    remap.push(found);
  }
  const idx: number[] = [];
  const colorsKept: string[] = [];
  for (let t = 0; t < index.count / 3; t++) {
    const [a, b, c] = [remap[index.getX(t * 3)], remap[index.getX(t * 3 + 1)], remap[index.getX(t * 3 + 2)]];
    if (a === b || b === c || a === c) continue;
    idx.push(a, b, c);
    colorsKept.push(triColors[t]);
  }
  triColors = colorsKept;
  const T = idx.length / 3;

  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const faceNormal = (t: number) =>
    e1.subVectors(P[idx[t * 3 + 1]], P[idx[t * 3]]).cross(e2.subVectors(P[idx[t * 3 + 2]], P[idx[t * 3]]));
  // The colour with the largest area is the body.
  const area = new Map<string, number>();
  for (let t = 0; t < T; t++) area.set(triColors[t], (area.get(triColors[t]) ?? 0) + faceNormal(t).length());
  const base = [...area].sort((a, b) => b[1] - a[1])[0][0];
  const flat = (pts: THREE.Vector3[], tris: number[]) => {
    const pos: number[] = [];
    for (const v of tris) pos.push(pts[v].x, pts[v].y, pts[v].z);
    return pos;
  };
  const whole = () => [{ name, pos: flat(P, idx), colors: new Array(T).fill(base) }];

  const V = P.length;
  const edgeTri = new Map<number, number>();
  for (let t = 0; t < T; t++) {
    for (let k = 0; k < 3; k++) edgeTri.set(idx[t * 3 + k] * V + idx[t * 3 + ((k + 1) % 3)], t);
  }

  const attempt = (triColors: string[]) => {
    const Q = P.slice(); // the solid's vertices, then the pushed-in copies
    // Around a vertex, a colour can meet the body or other colours in more than
    // one place (a "bow tie"). Each run of same-coloured triangles around a vertex
    // (a sector) gets its own pushed-in copy of the vertex, or the side walls of
    // two runs would share an edge. Sectors come from union-find over triangle
    // corners (t * 3 + k), joined across edges between triangles of one colour.
    const parent = Array.from({ length: T * 3 }, (_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    };
    const corner = (t: number, v: number) => t * 3 + (idx[t * 3] === v ? 0 : idx[t * 3 + 1] === v ? 1 : 2);
    for (let t = 0; t < T; t++) {
      if (triColors[t] === base) continue;
      for (let k = 0; k < 3; k++) {
        const [x, y] = [idx[t * 3 + k], idx[t * 3 + ((k + 1) % 3)]];
        const t2 = edgeTri.get(y * V + x)!;
        if (triColors[t2] !== triColors[t]) continue;
        parent[find(corner(t, x))] = find(corner(t2, x));
        parent[find(corner(t, y))] = find(corner(t2, y));
      }
    }
    // Area-weighted vertex normals, and which way each sector lies from its vertex.
    const vertexNormal = P.map(() => new THREE.Vector3());
    const sector = new Map<number, { toward: THREE.Vector3 }>();
    const sectorsAt = new Map<number, number>();
    const centroid = new THREE.Vector3();
    for (let t = 0; t < T; t++) {
      const n = faceNormal(t).clone();
      centroid.copy(P[idx[t * 3]]).add(P[idx[t * 3 + 1]]).add(P[idx[t * 3 + 2]]).divideScalar(3);
      for (let k = 0; k < 3; k++) {
        const v = idx[t * 3 + k];
        vertexNormal[v].add(n);
        if (triColors[t] === base) continue;
        const root = find(t * 3 + k);
        let sec = sector.get(root);
        if (!sec) {
          sector.set(root, (sec = { toward: new THREE.Vector3() }));
          sectorsAt.set(v, (sectorsAt.get(v) ?? 0) + 1);
        }
        sec.toward.add(centroid.clone().sub(P[v]).normalize());
      }
    }
    // A vertex where colours meet more than once (or where two colours meet each other) has several copies.
    const crowded = (v: number) => (sectorsAt.get(v) ?? 0) > 1;
    const inner = new Map<number, number>(); // sector → index of its pushed-in vertex in Q
    const pushed = (t: number, v: number) => {
      const root = find(corner(t, v));
      let i = inner.get(root);
      if (i === undefined) {
        const n = vertexNormal[v].clone();
        if (n.lengthSq() > 0) n.normalize();
        const q = P[v].clone().addScaledVector(n, -depth);
        if (crowded(v)) {
          // Lean each copy a little towards its own sector so copies never coincide,
          // even where two sectors lie in one plane (e.g. bands across the transom).
          const sec = sector.get(root)!;
          const along = sec.toward.clone().addScaledVector(n, -sec.toward.dot(n));
          if (along.lengthSq() > 0) q.addScaledVector(along.normalize(), depth * 0.15);
        }
        i = Q.length;
        Q.push(q);
        inner.set(root, i);
      }
      return i;
    };

    const body: number[] = [];
    const shells = new Map<string, number[]>();
    for (let t = 0; t < T; t++) {
      const col = triColors[t];
      const [a, b, c] = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
      if (col === base) {
        body.push(a, b, c);
        continue;
      }
      let shell = shells.get(col);
      if (!shell) shells.set(col, (shell = []));
      const [ia, ib, ic] = [pushed(t, a), pushed(t, b), pushed(t, c)];
      shell.push(a, b, c, ia, ic, ib); // outer face, and the inner face facing in
      body.push(ia, ib, ic); // the body's surface is the shell's inner face
      // Side walls where this colour region ends.
      for (const [x, y] of [[a, b], [b, c], [c, a]]) {
        const other = triColors[edgeTri.get(y * V + x)!];
        if (other === col) continue;
        const [ix, iy] = [pushed(t, x), pushed(t, y)];
        shell.push(y, x, ix, y, ix, iy);
        // The body fills in behind every wall. Between two shells, their two walls
        // (and the body's two copies of them) meet along the original edge.
        body.push(y, ix, x, y, iy, ix);
      }
    }

    return { Q, body, shells };
  };

  // A colour band thinner than the shell depth somewhere (e.g. the sliver of
  // "below the waterline" left on a waterline model) would fold over itself.
  // Check every part the way the exporters will see it, welded by position,
  // and let the body absorb any colour that can't make a proper shell.
  let current = triColors;
  for (let round = 0; round < 10; round++) {
    if (!current.some((c) => c !== base)) return whole();
    const { Q, body, shells } = attempt(current);
    // A shell must be closed and hold a fair share of its outside area times the
    // depth (narrow bands like the rail cap hold ~30%; a band too thin for the
    // depth folds over itself and holds nothing, or less).
    const outside = new Map<string, number>();
    for (let t = 0; t < T; t++) outside.set(current[t], (outside.get(current[t]) ?? 0) + faceNormal(t).length() / 2);
    const bad = new Set(
      [...shells]
        .filter(([col, tris]) => !closedWhenWelded(Q, tris) || signedVolume(Q, tris) < 0.1 * outside.get(col)! * depth)
        .map(([col]) => col),
    );
    if (bad.size === 0) {
      if (!closedWhenWelded(Q, body) || signedVolume(Q, body) <= 0) {
        // Some band breaks the body without breaking its own shell (rare corner
        // cases). Find the band whose removal fixes the body; the body takes it.
        const bodyOk = (colors: string[]) => {
          const r = attempt(colors);
          return closedWhenWelded(r.Q, r.body) && signedVolume(r.Q, r.body) > 0;
        };
        const byArea = [...shells.keys()].sort((a, b) => outside.get(a)! - outside.get(b)!);
        const culprit = byArea.find((col) => bodyOk(current.map((c) => (c === col ? base : c)))) ?? byArea[0];
        current = current.map((c) => (c === culprit ? base : c));
        continue;
      }
      const out = [{ name, pos: flat(Q, body), colors: new Array(body.length / 3).fill(base) }];
      for (const [col, tris] of shells) out.push({ name: `${name} ${col}`, pos: flat(Q, tris), colors: new Array(tris.length / 3).fill(col) });
      return out;
    }
    current = current.map((c) => (bad.has(c) ? base : c));
  }
  return whole();
}

function signedVolume(pts: THREE.Vector3[], tris: number[]): number {
  let v = 0;
  for (let t = 0; t < tris.length; t += 3) v += pts[tris[t]].dot(new THREE.Vector3().crossVectors(pts[tris[t + 1]], pts[tris[t + 2]])) / 6;
  return v;
}

/** Same rounding as the 3MF writer's vertex weld. */
function weldKey(n: number): string {
  const s = Math.fround(n).toFixed(4);
  return s === '-0.0000' ? '0.0000' : s;
}

/** True if the triangles form a closed, consistently wound surface once vertices at the same spot are merged. */
function closedWhenWelded(pts: THREE.Vector3[], tris: number[]): boolean {
  const ids = new Map<string, number>();
  const id = (v: number) => {
    const p = pts[v];
    const key = `${weldKey(p.x)},${weldKey(p.y)},${weldKey(p.z)}`;
    let i = ids.get(key);
    if (i === undefined) ids.set(key, (i = ids.size));
    return i;
  };
  const edges = new Map<string, number>();
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [id(tris[t]), id(tris[t + 1]), id(tris[t + 2])];
    if (a === b || b === c || a === c) continue; // collapsed: the exporters drop these too
    for (const [x, y] of [[a, b], [b, c], [c, a]]) edges.set(`${x}_${y}`, (edges.get(`${x}_${y}`) ?? 0) + 1);
  }
  for (const [key, n] of edges) {
    const [x, y] = key.split('_');
    if (n !== 1 || edges.get(`${y}_${x}`) !== 1) return false;
  }
  return true;
}
