import * as THREE from 'three';
import { ShapeUtils } from 'three';
import { lerp } from '../math';
import type { HullRegion } from './hull';

/**
 * Sockets for the kit's mast pegs, cut into the hull's deck while it is built
 * (see HullShape.buildSolid).
 */

/**
 * A keyed hole in the deck that a mast's peg plugs into (kit printing).
 * `frame` maps the mast's local space into the hull's: the hole runs along
 * local -y from the deck, with `outline` (local x, z) as its cross-section.
 */
export interface Socket {
  frame: THREE.Matrix4;
  outline: THREE.Vector2[];
  /** How far below the deck surface the hole goes, along the mast axis. */
  depth: number;
}

/**
 * Plan one socket: mark the deck quads around it as cut, and return the
 * triangles that replace them. The patch is the ring of cut quads' outer
 * vertices triangulated around the hole, plus the hole's walls and floor.
 * It reuses the surrounding vertices, so the hull stays watertight.
 */
export function planSocket(
  sk: Socket,
  rings: THREE.Vector3[][],
  segRegion: HullRegion[],
  cut: Set<number>,
  extra: number[],
): { v: [number, number, number]; region: HullRegion; shade: number }[] {
  const n = rings[0].length;
  const base = rings.length * n;
  const deckSegs = segRegion.flatMap((r, k) => (r === 'deck' ? [k] : []));
  const kd0 = deckSegs[0], kd1 = deckSegs[deckSegs.length - 1];
  const ringZ = rings.map((r) => r[kd0].z);
  const deckYAt = (z: number) => {
    let j = 0;
    while (j < rings.length - 2 && ringZ[j + 1] < z) j++;
    const f = THREE.MathUtils.clamp((z - ringZ[j]) / (ringZ[j + 1] - ringZ[j] || 1), 0, 1);
    return lerp(rings[j][kd0].y, rings[j + 1][kd0].y, f);
  };

  const axis = new THREE.Vector3().setFromMatrixColumn(sk.frame, 1).normalize();
  // Slide each outline corner along the axis until it sits on the deck surface.
  const lifts: number[] = [];
  const top = sk.outline.map((o) => {
    const p0 = new THREE.Vector3(o.x, 0, o.y).applyMatrix4(sk.frame);
    // Bisection: robust even where the deck steps up to a castle.
    const above = (s: number) => {
      const q = p0.clone().addScaledVector(axis, s);
      return q.y - deckYAt(q.z) > 0;
    };
    let lo = -20, hi = 20;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (above(mid)) hi = mid;
      else lo = mid;
    }
    const s = (lo + hi) / 2;
    lifts.push(s);
    return p0.addScaledVector(axis, s);
  });
  const bottom = top.map((v, i) => v.clone().addScaledVector(axis, -(lifts[i] + sk.depth)));

  // Block of deck quads that contains the hole with some margin.
  const xs = top.map((v) => v.x), zs = top.map((v) => v.z);
  const margin = 0.15 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) + 0.05;
  const zLo = Math.min(...zs) - margin, zHi = Math.max(...zs) + margin;
  const xLo = Math.min(...xs) - margin, xHi = Math.max(...xs) + margin;
  let j0 = -1, j1 = -1;
  for (let j = 0; j < rings.length; j++) if (ringZ[j] <= zLo) j0 = j;
  for (let j = rings.length - 1; j >= 0; j--) if (ringZ[j] >= zHi) j1 = j;
  if (j0 < 0 || j1 < 0 || j1 <= j0) throw new Error('mast socket does not fit on the deck (lengthwise)');
  // Deck vertices run from starboard (+x) at kd0 to port (-x) at kd1 + 1.
  const xMin = (k: number) => Math.min(...rings.slice(j0, j1 + 1).map((r) => r[k].x));
  const xMax = (k: number) => Math.max(...rings.slice(j0, j1 + 1).map((r) => r[k].x));
  let kA = -1, kB = -1;
  for (let k = kd0; k <= kd1 + 1; k++) if (xMin(k) >= xHi) kA = k;
  for (let k = kd1 + 1; k >= kd0; k--) if (xMax(k) <= xLo) kB = k;
  if (kA < 0 || kB < 0 || kB <= kA) throw new Error('mast socket does not fit on the deck (crosswise)');
  for (let j = j0; j < j1; j++) for (let k = kA; k < kB; k++) cut.add(j * n + k);

  // Outer contour of the block, as vertex ids.
  const contour: number[] = [];
  for (let k = kA; k <= kB; k++) contour.push(j0 * n + k);
  for (let j = j0 + 1; j <= j1; j++) contour.push(j * n + kB);
  for (let k = kB - 1; k >= kA; k--) contour.push(j1 * n + k);
  for (let j = j1 - 1; j > j0; j--) contour.push(j * n + kA);

  const addVertex = (v: THREE.Vector3) => {
    extra.push(v.x, v.y, v.z);
    return base + extra.length / 3 - 1;
  };
  const topIds = top.map(addVertex);
  const botIds = bottom.map(addVertex);
  const pos = (id: number) =>
    id < base
      ? rings[Math.floor(id / n)][id % n]
      : new THREE.Vector3(extra[(id - base) * 3], extra[(id - base) * 3 + 1], extra[(id - base) * 3 + 2]);
  const normal = (a: number, b: number, c: number) =>
    new THREE.Vector3().subVectors(pos(b), pos(a)).cross(new THREE.Vector3().subVectors(pos(c), pos(a)));

  const out: { v: [number, number, number]; region: HullRegion; shade: number }[] = [];
  const push = (a: number, b: number, c: number, want: THREE.Vector3, region: HullRegion, shade: number) =>
    out.push({ v: normal(a, b, c).dot(want) >= 0 ? [a, b, c] : [a, c, b], region, shade });

  // Deck patch with the hole in it, facing up.
  const ids = [...contour, ...topIds];
  const up = new THREE.Vector3(0, 1, 0);
  const tris = ShapeUtils.triangulateShape(
    contour.map((id) => new THREE.Vector2(pos(id).x, pos(id).z)),
    [top.map((v) => new THREE.Vector2(v.x, v.z))],
  );
  for (const [a, b, c] of tris) push(ids[a], ids[b], ids[c], up, 'deck', 1);

  // Walls and floor. Their winding follows from the deck patch (each hole-rim
  // edge must be used once in each direction), so it's right by construction.
  const m = top.length;
  const rimForward = out.some(({ v }) => [0, 1, 2].some((e) => v[e] === topIds[0] && v[(e + 1) % 3] === topIds[1]));
  const tri = (a: number, b: number, c: number, region: HullRegion, shade: number) =>
    out.push({ v: rimForward ? [a, b, c] : [a, c, b], region, shade });
  for (let i = 0; i < m; i++) {
    const i2 = (i + 1) % m;
    tri(topIds[i2], topIds[i], botIds[i], 'inner', 0.55);
    tri(topIds[i2], botIds[i], botIds[i2], 'inner', 0.55);
  }
  for (let i = 1; i + 1 < m; i++) tri(botIds[0], botIds[i + 1], botIds[i], 'inner', 0.45);
  return out;
}
