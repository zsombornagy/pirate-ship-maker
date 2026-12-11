import * as THREE from 'three';
import { lerp, smoothstep } from '../../math';
import type { BuildContext } from '../context';
import { sampleCurve, thickSurface, tube } from '../geometry';
import { merge, superellipse, sweep } from '../sculpt';
import { carve, type Role } from './figureheads';

/** How each role is painted and named. */
/**
 * The colour picked out on a figurehead's details (shells, crown, suckers, spines): the trim
 * colour if it stands out against the figurehead, otherwise deep sea teal (or gold, on a
 * green or blue figurehead), so a gilded carving never gets gold-on-gold details.
 */
export function accentColor(figurehead: string, trim: string): string {
  const a = new THREE.Color(figurehead);
  const b = new THREE.Color(trim);
  const apart = Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
  if (apart > 0.35) return trim;
  return a.g > a.r || a.b > a.r ? '#c9a227' : '#1f6f78';
}

const ROLES: Record<Role, { name: string; color: (k: BuildContext) => string; opts: THREE.MeshStandardMaterialParameters }> = {
  body: { name: 'figurehead', color: (k) => k.p.figureheadColor, opts: { metalness: 0.3, roughness: 0.5 } },
  dark: { name: 'figurehead-eye', color: () => '#140d08', opts: {} },
  trim: { name: 'figurehead-trim', color: (k) => accentColor(k.p.figureheadColor, k.p.trimColor), opts: { metalness: 0.35, roughness: 0.5 } },
};

/**
 * The figurehead on the stem, on a "head knee" timber that grows out of the
 * stem and carries it. The carving is pushed forward until nothing cuts into
 * the (raked) stem. Faceted shading, so it reads as carved wood.
 */
export function addFigurehead(k: BuildContext) {
  const { p, hull, minT } = k;
  if (p.figurehead === 'none') return;
  const st = hull.station(1);
  const stemZ = (y: number) => hull.zAt(1, THREE.MathUtils.clamp(y, st.keelY, st.railY), st);
  const jitter = k.wobbler('figurehead');
  const pieces: { g: THREE.BufferGeometry; role: Role }[] = [];
  const kind = p.figurehead;
  /** How each carving sits on the stem: leaned back (radians; negative tips it up) and how much of the stem it fills, from the top. */
  const fit = { kraken: [0, 1], serpent: [-0.9, 1], skull: [-0.45, 1], scroll: [0, 0.5] }[kind];
  const lean = new THREE.Matrix4().makeRotationX(fit[0]);
  const sculpt = (minR: number, wobble: typeof jitter) => {
    const c = kind === 'scroll' ? { pieces: scroll(minR) } : carve(kind, { minR, jitter: wobble });
    for (const piece of c.pieces) piece.g.applyMatrix4(lean);
    for (const root of c.armRoots ?? []) root.applyMatrix4(lean);
    return c;
  };
  // From just above the water (or part way up) to just under the bowsprit, leaning with the stem.
  const sprit = hull.station(0.94);
  const top = Math.min(p.bowsprit ? sprit.deckY + 0.4 - Math.max(0.3, minT * 0.9) - 0.15 : st.railY - 0.3, st.railY);
  const bottom = lerp(top, Math.max(p.waterlineModel ? 0.3 : 0.4, st.keelY + 0.3), fit[1]);
  const lo = new THREE.Vector3(0, bottom, stemZ(bottom));
  const hi = new THREE.Vector3(0, top, stemZ(top));
  const up = hi.clone().sub(lo).normalize();
  const out = new THREE.Vector3(0, -up.z, up.y); // square to the stem, pointing out over the water
  // Carve once to measure its height as it will lean (forward parts drop with the rake),
  // then again at the size that fills the stem (thin parts depend on it).
  let lowest = Infinity, highest = -Infinity;
  for (const piece of sculpt(0.01, () => 0).pieces) {
    const pos = piece.g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) * up.y + pos.getZ(i) * out.y;
      lowest = Math.min(lowest, y);
      highest = Math.max(highest, y);
    }
    piece.g.dispose();
  }
  const s = (top - bottom) / (highest - lowest);
  const carving = sculpt(Math.max(minT / 2 / s, 0.01), jitter);
  pieces.push(...carving.pieces);
  const armRoots = carving.armRoots ?? [];
  // The frame's origin sits on the stem line, at the height that puts the lowest point at `bottom`.
  const originY = bottom - s * lowest;
  const origin = lo.clone().addScaledVector(up, (originY - lo.y) / up.y);
  const frame = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), up, out).scale(new THREE.Vector3(s, s, s)).setPosition(origin);
  for (const piece of pieces) piece.g.applyMatrix4(frame);

  // Push it forward until it no longer cuts into the bow.
  const clearance = bowClearance(k, 0.12);
  let push = 0;
  for (const { g } of pieces) {
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) push = Math.max(push, clearance(pos.getX(i), pos.getY(i), pos.getZ(i)));
  }
  // One mesh per paint.
  for (const role of Object.keys(ROLES) as Role[]) {
    const geoms = pieces.filter((piece) => piece.role === role).map((piece) => piece.g.translate(0, 0, push));
    if (geoms.length === 0) continue;
    const { name, color, opts } = ROLES[role];
    k.add(merge(geoms), k.mat(color(k), { ...opts, flatShading: true }), name, { printColor: color(k) });
  }

  // A carved bracket up the front of the stem (the cutwater) that the figure is fixed to.
  const reach = push + 0.25 * s;
  const bracket = thickSurface(
    (a, b) => {
      const y = lerp(bottom - 0.2, top, b);
      return new THREE.Vector3(0, y, stemZ(y) - 0.3 + a * (reach + 0.3) * (0.5 + 0.5 * Math.sin(Math.PI * b)));
    },
    new THREE.Vector3(1, 0, 0),
    Math.max(minT, Math.min(0.3 * s, 0.7)),
    4,
    12,
  );
  k.add(bracket, k.mat(p.hullColor), 'figurehead-mount', { printColor: p.hullColor });

  armRoots.forEach((root, i) => {
    const start = root.clone().applyMatrix4(frame).add(new THREE.Vector3(0, 0, push));
    for (const level of [0, 1]) addKrakenArm(k, start, i === 0 ? -1 : 1, level, 0.21 * s);
  });
}

/**
 * How far (along z) a point must move forward to stand `margin` clear of the
 * bow: 0 if it is already outside the hull. The bow narrows to the stem, so
 * a point out to the side may sit well behind the stem without touching it.
 */
function bowClearance(k: BuildContext, margin: number): (x: number, y: number, z: number) => number {
  const { hull } = k;
  const ts = Array.from({ length: 41 }, (_, i) => 1 - 0.4 * (i / 40) ** 1.5); // stem → aft, denser near the stem
  const stations = ts.map((t) => hull.station(t));
  const lo = Math.min(...stations.map((s) => s.keelY));
  const hi = Math.max(...stations.map((s) => s.railY));
  const rows = 48;
  // table[row][i] = { z, half width } at that height and station (no hull there: half width -1).
  const table = Array.from({ length: rows + 1 }, (_, j) => {
    const y = lerp(lo, hi, j / rows);
    return ts.map((t, i) => {
      const st = stations[i];
      const inside = y >= st.keelY && y <= st.railY;
      return { z: hull.zAt(t, THREE.MathUtils.clamp(y, st.keelY, st.railY), st), w: inside ? hull.xAt(t, y, st) : -1 };
    });
  });
  return (x, y, z) => {
    if (y < lo || y > hi) return 0;
    const row = table[Math.round(((y - lo) / (hi - lo)) * rows)];
    const ax = Math.abs(x) - margin;
    // Walk aft from the stem to where the hull gets wider than the point is out to the side.
    for (let i = 0; i < row.length; i++) {
      if (row[i].w < 0 || row[i].w <= ax) continue;
      if (i === 0) return Math.max(0, row[0].z + margin - z);
      const a = row[i - 1], b = row[i];
      const f = a.w < 0 ? 1 : THREE.MathUtils.clamp((ax - a.w) / (b.w - a.w || 1), 0, 1);
      const zEdge = lerp(a.z, b.z, f) + margin * 0.5;
      return Math.max(0, zEdge - z);
    }
    return 0;
  };
}

/** A fiddlehead: rises from the stem, then curls forward and down over itself. */
function scroll(minR: number): { g: THREE.BufferGeometry; role: Role }[] {
  const at = (fa: number, ua: number, x = 0) => new THREE.Vector3(x, ua, fa);
  const r = (v: number) => Math.max(v, minR);
  const r0 = 0.9;
  const lead = 0.5;
  const curl = sampleCurve((t) => {
    if (t < 0.2) return at(0, -lead + (lead * t) / 0.2);
    const phi = ((t - 0.2) / 0.8) * 2.4 * Math.PI;
    const rr = r0 * Math.exp(-0.22 * phi);
    return at(r0 - rr * Math.cos(phi), rr * Math.sin(phi));
  }, 48);
  const out: { g: THREE.BufferGeometry; role: Role }[] = [{ g: tube(curl, curl.map((_, i) => r(0.42 - 0.24 * (i / 48))), 12), role: 'body' }];
  // Two little leaves along the stem.
  for (const sx of [-1, 1]) {
    const leaf = sampleCurve((t) => at(0.1 + 0.7 * t, -0.25 - 0.35 * t, sx * (0.18 + 0.25 * Math.sin(Math.PI * t))), 12);
    out.push({ g: tube(leaf, leaf.map((_, i) => r(0.2 - 0.1 * (i / 12))), 8), role: 'trim' });
  }
  return out;
}

/**
 * One of the kraken's long arms: from its body around the bow and back along
 * the planking (`side` -1 port, 1 starboard; level 0 high, 1 low), gripping
 * the hull and ending in a curl, with suckers on the inside of the curl.
 */
function addKrakenArm(k: BuildContext, start: THREE.Vector3, side: number, level: number, r0: number) {
  const { p, hull, minT } = k;
  const jitter = k.wobbler(`kraken-arm-${side}-${level}`);
  // Long, but clear of the anchor (t = 0.84) and the gun ports.
  const reach = Math.min((level === 0 ? 4.2 : 5.4) * (r0 / 0.25), 0.1 * p.length) * (1 + jitter(0.1));
  const radius = (u: number) => Math.max(r0 * (1 - 0.8 * u), minT / 2);
  /** A point on the hull side, `along` metres back from the stem at height y, standing proud by `out`. */
  const onHull = (along: number, y: number, out: number) => {
    const t = THREE.MathUtils.clamp(1 - 0.01 - along / p.length, 0.5, 1);
    const st = hull.station(t);
    const floor = (p.waterlineModel ? 0.05 : Math.max(st.keelY + 0.3, 0.3)) + out; // out of the water
    const yy = THREE.MathUtils.clamp(y, floor, st.sheerY - 0.25 - out);
    return new THREE.Vector3(side * (hull.xAt(t, yy, st) + out * 0.45), yy, hull.zAt(t, yy, st));
  };
  const bow = hull.station(0.97);
  const band = lerp(bow.keelY + 0.5, bow.sheerY - 0.4, level === 0 ? 0.75 : 0.35);
  const curlFrom = 0.72;
  const n = 48;
  const spine: THREE.Vector3[] = [];
  const curlR = 0.45 * (r0 / 0.25);
  const sgn = level === 0 ? 1 : -1;
  const wave = (uu: number) => band + 0.6 * Math.sin(uu * Math.PI * 2.6 + 1.3 * level) * (r0 / 0.25) * smoothstep(0.15, 0.45, uu);
  // The curl starts where the wave ends, heading aft, and winds inward.
  const curlCentre = { along: reach * curlFrom, y: wave(curlFrom) - sgn * curlR };
  for (let i = 0; i < n; i++) {
    const uu = i / (n - 1);
    let along: number, y: number;
    if (uu <= curlFrom) {
      along = reach * uu;
      y = wave(uu);
    } else {
      const c = (uu - curlFrom) / (1 - curlFrom);
      const turn = c * 1.75 * Math.PI;
      const rad = curlR * (1 - 0.65 * c);
      along = curlCentre.along + Math.sin(turn) * rad;
      y = curlCentre.y + sgn * Math.cos(turn) * rad;
    }
    spine.push(onHull(along, y, radius(uu)));
  }
  // Leave the body in an arc before lying along the planking.
  const land = spine.findIndex((_, i) => i / (n - 1) >= 0.2);
  const end = spine[land];
  // The upper arm arcs up and the lower one down, so the pair separate as they leave the body.
  const lift = new THREE.Vector3(side * 0.45, level === 0 ? 0.6 : -0.5, 0).multiplyScalar(r0 / 0.25);
  const ctrl = start.clone().lerp(end, 0.5).add(lift);
  for (let i = 0; i < land; i++) {
    const b = i / land;
    spine[i] = start.clone().multiplyScalar((1 - b) ** 2).addScaledVector(ctrl, 2 * b * (1 - b)).addScaledVector(end, b * b);
  }
  const arm = sweep(spine, (uu) => superellipse(10, radius(uu), radius(uu)), new THREE.Vector3(side, 0, 0));
  k.add(arm, k.mat(p.figureheadColor, { ...ROLES.body.opts, flatShading: true }), 'figurehead-arm', { printColor: p.figureheadColor });
}
