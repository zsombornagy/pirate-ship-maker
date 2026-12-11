import * as THREE from 'three';
import { lerp, smoothstep } from '../../math';
import type { Figurehead } from '../../params/shipParams';
import { blob, loft, superellipse, spike, sweep } from '../sculpt';

/**
 * The carved figureheads, each sculpted in its own frame: x to starboard, y up
 * (leaning back a little with the stem), z forward, 1 unit = the figurehead's
 * scale. bow.ts moves them onto the stem.
 *
 * They're carved, not inflated: tapering limbs, sharp ridges, teeth and
 * strands, so they read as wood carving even when printed small.
 */

/** What a piece is painted: the figurehead colour, dark (eyes), or trim (shells, tiara). */
export type Role = 'body' | 'dark' | 'trim';

export interface Piece {
  g: THREE.BufferGeometry;
  role: Role;
}

export interface Carving {
  pieces: Piece[];
  /** Kraken only: where its long arms leave the body, port and starboard (local). */
  armRoots?: THREE.Vector3[];
}

export interface SculptOptions {
  /** Thinnest printable radius, in figurehead units. */
  minR: number;
  /** Seeded wobble in [-amount, amount] × the ship's wobble. */
  jitter: (amount: number) => number;
}

export function carve(kind: Exclude<Figurehead, 'none' | 'scroll'>, o: SculptOptions): Carving {
  switch (kind) {
    case 'kraken':
      return kraken(o);
    case 'serpent':
      return serpent(o);
    case 'skull':
      return skull(o);
  }
}

// ------------------------------------------------------------------ helpers

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** An ellipsoid, optionally rotated (Euler XYZ). */
function ellipsoid(c: THREE.Vector3, rx: number, ry: number, rz: number, rot?: [number, number, number], segs: [number, number] = [16, 10]) {
  const g = blob((v) => V(v.x * rx, v.y * ry, v.z * rz), ...segs);
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
  return g.translate(c.x, c.y, c.z);
}

/** Turn a geometry built facing +z to face `dir`, then move it to `pos`. */
function face(g: THREE.BufferGeometry, pos: THREE.Vector3, dir: THREE.Vector3, up = V(0, 1, 0)) {
  const z = dir.clone().normalize();
  const x = new THREE.Vector3().crossVectors(up, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(pos));
}

/** Points along a Catmull-Rom curve through `pts`. */
function curve(pts: THREE.Vector3[], n: number): THREE.Vector3[] {
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  return c.getSpacedPoints(n - 1);
}

/** A limb: a swept tube along a curve, radius r(t). */
function limb(pts: THREE.Vector3[], r: (t: number) => number, opts: { n?: number; sides?: number; e?: number; flat?: number; up?: THREE.Vector3 } = {}) {
  const { n = 16, sides = 8, e = 2, flat = 1, up } = opts;
  return sweep(curve(pts, n), (t) => superellipse(sides, r(t), r(t) * flat, e), up);
}

/** Rotate geometry about the x axis through `pivot`. */
function tiltX(g: THREE.BufferGeometry, angle: number, pivot: THREE.Vector3) {
  return g.translate(-pivot.x, -pivot.y, -pivot.z).rotateX(angle).translate(pivot.x, pivot.y, pivot.z);
}

// ------------------------------------------------------------------ kraken

/**
 * A kraken clinging to the stem: a great wrinkled mantle rising over the bow,
 * heavy-lidded eyes, and arms everywhere. Two curl out in front, studded with
 * suckers; the long ones (added in bow.ts) wrap back around the hull.
 */
function kraken({ minR, jitter }: SculptOptions): Carving {
  const body: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const r = (v: number) => Math.max(v, minR);

  // Its back is grooved so it sits astride the stem instead of in front of it.
  function groove<T extends THREE.Vector3 | THREE.BufferGeometry>(x: T): T {
    const dent = (q: THREE.Vector3) => {
      if (q.z < 0) q.z += 0.9 * -q.z * Math.max(0, 1 - Math.abs(q.x) / 0.45);
      return q;
    };
    if (x instanceof THREE.Vector3) return dent(x) as T;
    const g = x as THREE.BufferGeometry;
    const pos = g.getAttribute('position');
    const q = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, ...dent(q.fromBufferAttribute(pos, i)).toArray());
    g.computeVertexNormals();
    return x;
  }
  // Mantle: an egg leaning back over the bow, with folds running along it.
  const mantleC = V(0, 0.8, 0.0);
  body.push(
    blob(
      (v) => {
        const along = v.y; // -1 at the head end, 1 at the tip
        const swell = 1 - 0.28 * smoothstep(0.2, 1, along) + 0.12 * Math.exp(-((along + 0.35) ** 2) * 6);
        const folds = 1 + 0.045 * Math.sin(Math.atan2(v.x, v.z) * 9 + along * 2) * (1 - Math.abs(along));
        const q = V(0.78 * v.x * swell * folds, 0.82 * v.y, 0.72 * v.z * swell * folds).applyAxisAngle(V(1, 0, 0), -0.3);
        return groove(q).add(mantleC);
      },
      28,
      20,
    ),
  );
  // Head and eyes below the mantle, looking out over the waves.
  const headC = V(0, 0.25, 0.42);
  body.push(groove(ellipsoid(V(0, 0, 0), 0.62, 0.48, 0.5, undefined, [22, 14])).translate(headC.x, headC.y, headC.z));
  for (const sx of [-1, 1]) {
    const eye = V(sx * 0.42, 0.38, 0.68);
    const look = V(sx * 0.55, 0.05, 1).normalize();
    body.push(face(ellipsoid(V(0, 0, 0), 0.28, 0.28, 0.22, undefined, [14, 10]), eye, look)); // eyeball
    // A heavy brow slanting down to the middle: it is not pleased to see you.
    body.push(face(ellipsoid(V(0, 0, 0), 0.3, 0.09, 0.17, [0.35, 0, -sx * 0.4], [14, 8]), eye.clone().add(V(-sx * 0.02, 0.22, -0.04)), look));
    body.push(face(ellipsoid(V(0, 0, 0), 0.26, 0.07, 0.14, [-0.3, 0, 0], [14, 8]), eye.clone().add(V(0, -0.17, -0.02)), look)); // lower lid
    dark.push(face(ellipsoid(V(0, 0, 0), 0.18, 0.08, 0.07, undefined, [12, 6]), eye.clone().addScaledVector(look, 0.19), look)); // slit pupil
  }
  // A funnel (siphon) on the side, and wrinkles across the brow.
  body.push(limb([V(0.45, 0.0, 0.3), V(0.62, -0.05, 0.42)], (t) => r(lerp(0.12, 0.09, t)), { n: 3, sides: 10 }));
  for (let i = 0; i < 3; i++) body.push(limb([V(-0.3, 0.62 + i * 0.08, 0.5 - i * 0.07), V(0, 0.68 + i * 0.08, 0.6 - i * 0.07), V(0.3, 0.62 + i * 0.08, 0.5 - i * 0.07)], () => r(0.035), { n: 10, sides: 6 }));

  // Front arms: out and down from under the head, each ending in a curl.
  const arms: { pts: THREE.Vector3[]; r0: number }[] = [];
  for (const sx of [-1, 1]) {
    // Staggered: the inner arm reaches forward and low, the outer one out to the side and higher.
    for (const [k, spread] of [[0, 0.2], [1, 1.1]] as const) {
      const a = jitter(0.15);
      const root = V(sx * (0.14 + 0.26 * k), 0.02 + 0.1 * k, 0.55 - 0.12 * k);
      const reach = V(sx * (0.2 + spread * 0.75), -0.7 + 0.35 * k + a, 1.05 - 0.45 * k);
      const centre = reach.clone().add(V(sx * 0.12, 0.32, 0.36 - 0.2 * k));
      const curl = Array.from({ length: 9 }, (_, i) => {
        const ang = Math.PI * (1 + (i / 8) * 1.6);
        const rad = 0.38 * (1 - (i / 8) * 0.75);
        return centre.clone().add(V(sx * Math.cos(ang) * rad * 0.4, Math.sin(ang) * rad, Math.cos(ang) * rad));
      });
      arms.push({ pts: [root, root.clone().lerp(reach, 0.5).add(V(0, -0.05, 0.12)), reach, ...curl], r0: 0.3 - 0.04 * k });
    }
  }
  for (const { pts, r0 } of arms) {
    const spine = curve(pts, 40);
    const radius = (t: number) => r(r0 * (1 - 0.75 * t));
    body.push(sweep(spine, (t) => superellipse(10, radius(t), radius(t)), V(0, 1, 0)));
    // Suckers along the inside of the curl.
    for (let i = 7; i < spine.length - 4; i += 5) {
      const t = i / (spine.length - 1);
      const tangent = spine[i + 1].clone().sub(spine[i - 1]).normalize();
      const toCentre = spine[Math.min(spine.length - 1, i + 6)].clone().sub(spine[i]);
      const inward = toCentre.addScaledVector(tangent, -toCentre.dot(tangent)).normalize();
      const rs = radius(t);
      trim.push(face(ellipsoid(V(0, 0, 0), r(rs * 0.6), r(rs * 0.6), r(rs * 0.3), undefined, [10, 6]), spine[i].clone().addScaledVector(inward, rs * 0.85), inward, tangent));
    }
  }

  const pieces = [...body.map((g) => ({ g, role: 'body' as const })), ...dark.map((g) => ({ g, role: 'dark' as const })), ...trim.map((g) => ({ g, role: 'trim' as const }))];
  return { pieces, armRoots: [V(-0.55, 0.15, -0.1), V(0.55, 0.15, -0.1)] };
}

// ------------------------------------------------------------------ sea serpent

/**
 * A sea serpent rearing up from the stem: a ridged, scaled neck with a crest
 * of spines, and a long dragon head with an open, toothed jaw, brow ridges,
 * swept-back horns and fins at the cheeks.
 */
function serpent({ minR, jitter }: SculptOptions): Carving {
  const body: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const r = (v: number) => Math.max(v, minR);

  // Neck: an S-curve, banded like scales, slightly flattened.
  const neck = Array.from({ length: 40 }, (_, i) => {
    const t = i / 39;
    return V(0, 1.3 * t + 0.25 * Math.sin(2 * Math.PI * t), 1.65 * t);
  });
  const neckR = (t: number, i: number) => r((0.52 - 0.2 * t) * (i % 4 === 0 ? 1.035 : 1));
  body.push(sweep(neck, (t, i) => superellipse(14, neckR(t, i), neckR(t, i) * 1.12, 2.3), V(0, 0, -1)));
  // Spines down the back of the neck (the side away from the curve's belly).
  for (let i = 3; i < 34; i += 3) {
    const t = i / 39;
    const tangent = neck[i + 1].clone().sub(neck[i - 1]).normalize();
    const back = V(0, 0, -1).addScaledVector(tangent, -V(0, 0, -1).dot(tangent)).normalize();
    const base = neck[i].clone().addScaledVector(back, neckR(t, 1) * 0.95);
    trim.push(spike(base, base.clone().addScaledVector(back, 0.34 * (1 - 0.4 * t)).addScaledVector(tangent, -0.18), r(0.11), 4));
  }

  // ---- head, built along +z from the back of the skull, then set on the neck
  const head: THREE.BufferGeometry[] = [];
  const headDark: THREE.BufferGeometry[] = [];
  const headTrim: THREE.BufferGeometry[] = [];
  // Upper head: broad skull, brow ridge over the eyes, long tapering snout, flat underside.
  const upper = Array.from({ length: 16 }, (_, i) => {
    const z = lerp(-0.3, 0.95, i / 15);
    const brow = 0.07 * Math.exp(-(((z - 0.12) / 0.12) ** 2));
    const nose = 0.04 * Math.exp(-(((z - 0.85) / 0.07) ** 2));
    const w = lerp(0.33, 0.13, smoothstep(0, 0.95, z)) + brow;
    const h = lerp(0.27, 0.1, smoothstep(-0.1, 0.95, z)) + brow * 0.8 + nose;
    return superellipse(16, r(w), r(h), 2.8, 0, h * 0.35).map((q) => V(q.x, Math.max(q.y, -0.03), z));
  });
  head.push(loft(upper));
  // Lower jaw, dropped open from the hinge.
  const jaw = Array.from({ length: 12 }, (_, i) => {
    const z = lerp(-0.2, 0.82, i / 11);
    const w = lerp(0.27, 0.11, smoothstep(0, 0.82, z));
    return superellipse(12, r(w), r(0.07), 2.5, 0, -0.08).map((q) => V(q.x, q.y, z));
  });
  head.push(tiltX(loft(jaw), 0.42 + jitter(0.08), V(0, -0.02, -0.15)));
  // Teeth along both jaws, longer fangs at the front.
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const z = lerp(0.25, 0.8, i / 4);
      const w = lerp(0.33, 0.13, smoothstep(0, 0.95, z)) * 0.8;
      const len = i === 3 ? 0.17 : 0.09;
      head.push(spike(V(sx * w, 0.0, z), V(sx * w * 0.95, -len, z + 0.02), r(0.045), 4));
      const lower = V(sx * w * 0.85, -0.04, z - 0.05).applyAxisAngle(V(1, 0, 0), 0);
      head.push(tiltX(spike(lower, lower.clone().add(V(0, len * 0.8, 0)), r(0.04), 4), 0.42, V(0, -0.02, -0.15)));
    }
  }
  for (const sx of [-1, 1]) {
    headDark.push(ellipsoid(V(sx * 0.27, 0.1, 0.1), 0.06, 0.04, 0.07, [0, sx * 0.5, 0], [10, 8])); // eye under the brow
    headDark.push(ellipsoid(V(sx * 0.06, 0.12, 0.9), 0.025, 0.02, 0.03, undefined, [8, 6])); // nostril
    // Horns sweeping back and up.
    headTrim.push(limb([V(sx * 0.16, 0.25, -0.12), V(sx * 0.26, 0.38, -0.42), V(sx * 0.3, 0.62, -0.66)], (t) => r(0.09 * (1 - 0.92 * t)), { n: 12, sides: 6 }));
    // A webbed fin at the cheek: three rays and the web between.
    const root = V(sx * 0.3, -0.02, -0.12);
    const rays = [0.15, 0.45, 0.75].map((a) => root.clone().add(V(sx * 0.1, 0.32 * Math.cos(a) - 0.05, -0.42 * Math.sin(a + 0.5))));
    for (const tip of rays) head.push(spike(root, tip, r(0.045), 4));
    const thick = r(0.02);
    head.push(loft([[root, ...rays].map((v) => v.clone().add(V(-sx * thick, 0, 0))), [root, ...rays].map((v) => v.clone().add(V(sx * thick, 0, 0)))]));
  }

  // Set the head on the end of the neck, looking forward and a little down.
  const end = neck[neck.length - 1];
  const dir = V(0, -0.12, 1).normalize();
  const place = new THREE.Matrix4().makeBasis(V(1, 0, 0), V(0, 1, 0).addScaledVector(dir, -V(0, 1, 0).dot(dir)).normalize(), dir).scale(V(1.3, 1.3, 1.3)).setPosition(end.clone().add(V(0, 0.08, -0.12)));
  for (const g of head) body.push(g.applyMatrix4(place));
  for (const g of headDark) dark.push(g.applyMatrix4(place));
  for (const g of headTrim) trim.push(g.applyMatrix4(place));
  return { pieces: [...body.map((g) => ({ g, role: 'body' as const })), ...dark.map((g) => ({ g, role: 'dark' as const })), ...trim.map((g) => ({ g, role: 'trim' as const }))] };
}

// ------------------------------------------------------------------ skull

/**
 * A grinning skull over crossed bones: cranium, cheekbones and brow, deep
 * eye sockets and nose, a row of teeth in each jaw.
 */
function skull({ minR }: SculptOptions): Carving {
  const body: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  const r = (v: number) => Math.max(v, minR);
  const c = V(0, 0.5, 0.75);
  const at = (x: number, y: number, z: number) => c.clone().add(V(x, y, z));

  // Cranium: round on top, pinched at the temples, the face flattened below the brow.
  body.push(
    blob((v) => {
      const low = Math.max(0, -v.y);
      const temple = 1 - 0.12 * Math.exp(-(((v.y - 0.05) / 0.3) ** 2)) * Math.max(0, v.z);
      return at(0.52 * v.x * temple * (1 - 0.35 * low), 0.5 * v.y, 0.58 * v.z * (1 - 0.3 * low * Math.max(0, v.z)) - 0.05 * low);
    }, 24, 18),
  );
  body.push(limb([at(-0.36, 0.1, 0.36), at(0, 0.14, 0.52), at(0.36, 0.1, 0.36)], () => r(0.07), { n: 12, sides: 8 })); // brow ridge
  for (const sx of [-1, 1]) {
    body.push(ellipsoid(at(sx * 0.3, -0.16, 0.34), 0.15, 0.09, 0.14, [0, sx * 0.4, 0], [12, 8])); // cheekbone
    dark.push(ellipsoid(at(sx * 0.19, -0.0, 0.44), 0.14, 0.13, 0.1, [0, sx * 0.2, 0], [14, 10])); // eye socket
  }
  // Nose: an upside-down heart.
  for (const sx of [-1, 1]) dark.push(ellipsoid(at(sx * 0.04, -0.17, 0.5), 0.05, 0.09, 0.05, [0, 0, sx * -0.35], [10, 8]));
  // Upper jaw with its teeth, and the lower jaw hanging a little open.
  body.push(ellipsoid(at(0, -0.3, 0.34), 0.3, 0.09, 0.2, undefined, [16, 8]));
  dark.push(ellipsoid(at(0, -0.42, 0.33), 0.26, 0.1, 0.17, undefined, [16, 8])); // the dark of the mouth
  const teeth = (y: number, h: number, z0: number) => {
    for (let i = -3; i <= 3; i++) {
      const a = (i / 3.5) * 0.9;
      const p = at(Math.sin(a) * 0.24, y, z0 + Math.cos(a) * 0.22 - 0.22);
      body.push(face(ellipsoid(V(0, 0, 0), r(0.035), h, r(0.03), undefined, [8, 6]), p, V(Math.sin(a), 0, Math.cos(a))));
    }
  };
  teeth(-0.38, 0.06, 0.5);
  const jaw = curve([at(-0.3, -0.36, 0.1), at(-0.22, -0.52, 0.34), at(0, -0.56, 0.48), at(0.22, -0.52, 0.34), at(0.3, -0.36, 0.1)], 18);
  body.push(sweep(jaw, () => superellipse(8, r(0.09), r(0.08), 2.5), V(0, 1, 0)));
  teeth(-0.47, 0.05, 0.47);

  // Crossed bones behind: shafts that narrow in the middle, double knuckles at each end.
  const back = at(0, -0.05, -0.2);
  for (const sy of [-1, 1]) {
    const a = back.clone().add(V(-1.0, -0.8 * sy, 0));
    const b = back.clone().add(V(1.0, 0.8 * sy, 0));
    body.push(sweep([a, a.clone().lerp(b, 0.5), b], (t) => superellipse(10, r(0.13 + 0.05 * (2 * t - 1) ** 2), r(0.13 + 0.05 * (2 * t - 1) ** 2)), V(0, 0, 1)));
    const across = V(0.8 * sy, -1, 0).normalize();
    for (const end of [a, b]) {
      const out = end.clone().sub(back).normalize();
      for (const o of [-1, 1]) body.push(ellipsoid(end.clone().addScaledVector(across, o * 0.1).addScaledVector(out, 0.04), r(0.16), r(0.16), r(0.15), undefined, [10, 8]));
    }
  }
  return { pieces: [...body.map((g) => ({ g, role: 'body' as const })), ...dark.map((g) => ({ g, role: 'dark' as const }))] };
}

