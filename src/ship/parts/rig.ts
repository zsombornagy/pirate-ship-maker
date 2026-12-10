import * as THREE from 'three';
import { lerp } from '../../math';
import type { BuildContext } from '../context';
import { cylinderBetween, offsetConvex, prism, thickSurface } from '../geometry';
import type { Socket } from '../hull';
import { rngFor } from '../random';
import { tags } from '../tags';
import { makeFlagTexture, makeSailTexture } from '../textures';

/** Where a mast stands (t along the hull, stern → bow) and how tall it is relative to the main. */
export interface MastStation {
  t: number;
  scale: number;
  main: boolean;
}

/** Mast stations (stern → bow) and relative heights for 1–3 masts. */
export function mastLayout(count: number): MastStation[] {
  switch (count) {
    case 1:
      return [{ t: 0.56, scale: 1, main: true }];
    case 2:
      return [
        { t: 0.36, scale: 1, main: true },
        { t: 0.66, scale: 0.88, main: false },
      ];
    case 3:
      return [
        { t: 0.25, scale: 0.72, main: false },
        { t: 0.5, scale: 1, main: true },
        { t: 0.74, scale: 0.86, main: false },
      ];
    default:
      return [];
  }
}

/** A built mast: its group (everything on it hangs from this) and its height. */
export interface Mast extends MastStation {
  obj: THREE.Group;
  H: number;
}

export interface Bowsprit {
  tip: THREE.Vector3;
  /** Where the jib's foot starts, just out from the stem. */
  base: THREE.Vector3;
}

/** A point on a mast's axis, in ship coordinates. */
const mastPoint = (mast: Mast, y: number) => mast.obj.localToWorld(new THREE.Vector3(0, y, 0));

/** Radius of a mast's foot and head. */
function mastRadii(H: number, minT: number) {
  const rb = Math.max(H * 0.017, minT * 0.9);
  return { rb, rt: Math.max(rb * 0.55, minT * 0.6) };
}

/**
 * Cross-section of a mast peg in the mast's local (x, z) plane: a rectangle
 * with a point towards the bow, so it only fits the socket one way round.
 */
function pegOutline(w: number, l: number): THREE.Vector2[] {
  return [
    new THREE.Vector2(-w / 2, -l / 2),
    new THREE.Vector2(w / 2, -l / 2),
    new THREE.Vector2(w / 2, l / 2 - 0.35 * w),
    new THREE.Vector2(0, l / 2),
    new THREE.Vector2(-w / 2, l / 2 - 0.35 * w),
  ];
}

const sailThickness = (minT: number) => Math.max(0.05, minT);

// ------------------------------------------------------------------ bowsprit

export function addBowsprit(k: BuildContext): Bowsprit | null {
  const { p, hull, minT } = k;
  if (!p.bowsprit) return null;
  const t = 0.94;
  const st = hull.station(t);
  const stem = new THREE.Vector3(0, st.deckY + 0.4, hull.deckZ(t, st));
  const ang = THREE.MathUtils.degToRad(18);
  const bend = k.wobbler('bowsprit');
  const dir = new THREE.Vector3(bend(0.05), Math.sin(ang) + bend(0.04), Math.cos(ang)).normalize();
  const tip = stem.clone().addScaledVector(dir, p.bowspritLength);
  const r = Math.max(0.3, minT * 0.9);
  // Run the heel back until it is buried in the deck: a steep sheer or a
  // raked bow can leave the deck well below the stem.
  let back = 1.5;
  while (back < 12 && stem.y - back * dir.y > hull.deckYAtZ(stem.z - back * dir.z) - r) back += 0.25;
  const heel = stem.clone().addScaledVector(dir, -back);
  k.add(cylinderBetween(heel, tip, r, r * 0.55, 10), k.mat(p.mastColor), 'bowsprit');
  return { tip, base: stem.clone().addScaledVector(dir, 0.5) };
}

// ------------------------------------------------------------------ masts

/**
 * The masts with their bands, yards, sails, crow's nest and pennants. As kit
 * pieces they also get a peg, and the sockets for those pegs are returned so
 * the hull can be cut to fit.
 */
export function addMasts(k: BuildContext, layout: MastStation[]): { masts: Mast[]; sockets: Socket[] } {
  const { p, minT } = k;
  const wood = k.mat(p.mastColor);
  const sailTex = k.own(makeSailTexture(p.sailColor, p.sailWear, p.sailEmblem ? p.flagSymbol : null, p.emblemColor, p.seed));
  const sailMat = k.own(new THREE.MeshStandardMaterial({ map: sailTex, roughness: 0.95 }));
  const masts: Mast[] = [];
  const sockets: Socket[] = [];

  for (const [mi, m] of layout.entries()) {
    const st = k.hull.station(m.t);
    k.keepClear.push({ t: m.t, radius: 1.2 });
    const H = p.mastHeight * m.scale;
    const jitter = k.wobbler(`mast-${mi}`);
    const obj = new THREE.Group();
    obj.name = 'mast-group';
    obj.position.set(0, st.deckY, st.z);
    // A bit of extra rake and a sideways lean: nothing on this ship is quite plumb.
    obj.rotation.x = -THREE.MathUtils.degToRad(p.mastRake + jitter(3));
    obj.rotation.z = THREE.MathUtils.degToRad(jitter(2.5));
    k.group.add(obj);
    obj.updateMatrixWorld(true);
    const mast: Mast = { ...m, obj, H };
    masts.push(mast);

    const { rb, rt } = mastRadii(H, minT);
    const peg = p.printKit ? planPeg(k, mast, rb) : null;
    // Assembled, the mast runs down into the hull; as a kit piece it stops at the deck.
    const footY = peg ? peg.footY : -0.8;
    k.add(cylinderBetween(new THREE.Vector3(0, footY, 0), new THREE.Vector3(0, H, 0), rb, rt, 12), wood, 'mast', { parent: obj });
    if (peg) sockets.push(addPeg(k, mast, peg, mi));
    addMastBands(k, mast, rb, rt);
    if (p.flag && !m.main) addPennant(k, mast, rt);
    for (let tier = 0; tier < p.sailTiers; tier++) addSail(k, mast, tier, rb, jitter, sailMat, mi);
    if (p.crowsNest && m.main) addCrowsNest(k, mast, rb, jitter);
  }
  return { masts, sockets };
}

interface PegPlan {
  outline: THREE.Vector2[];
  depth: number;
  /** Where the mast stops: on the highest point of deck under it, so it can be pushed all the way in. */
  footY: number;
}

function planPeg(k: BuildContext, mast: Mast, rb: number): PegPlan {
  const { p, hull } = k;
  const st = hull.station(mast.t);
  const mm = 1 / k.mmPerUnit;
  // 3–8 mm wide, but at most about a third of the deck width there (tiny prints
  // have narrow decks, and the socket needs solid deck on both sides).
  const w = Math.min(THREE.MathUtils.clamp(1.5 * rb, 3 * mm, 8 * mm), 0.7 * hull.innerHalfWidth(mast.t, st));
  const outline = pegOutline(w, w * 1.25);
  const floorY = p.waterlineModel ? 0 : st.keelY;
  const depth = THREE.MathUtils.clamp(0.6 * (st.deckY - floorY), 2 * mm, 8 * mm);
  const footprint = [
    ...offsetConvex(outline, p.pegClearance * mm),
    ...Array.from({ length: 12 }, (_, i) => new THREE.Vector2(rb * Math.cos((i * Math.PI) / 6), rb * Math.sin((i * Math.PI) / 6))),
  ];
  // The deck can rise under the mast (a castle step).
  const axisY = new THREE.Vector3(0, 1, 0).applyQuaternion(mast.obj.quaternion).y;
  const footY = Math.max(
    0,
    ...footprint.map((v) => {
      const q = mast.obj.localToWorld(new THREE.Vector3(v.x, 0, v.y));
      const t = THREE.MathUtils.clamp((q.z + p.length / 2) / p.length, 0, 1);
      return (hull.station(t).deckY - q.y) / axisY;
    }),
  );
  return { outline, depth, footY };
}

/** The peg under a kit mast, and the socket it needs in the deck. */
function addPeg(k: BuildContext, mast: Mast, { outline, depth, footY }: PegPlan, index: number): Socket {
  const { p } = k;
  const mm = 1 / k.mmPerUnit;
  // Tapered so it finds its way in; overlaps the mast foot slightly so they print as one.
  const ring = (pts: THREE.Vector2[], y: number, f: number) => pts.map((v) => new THREE.Vector3(v.x * f, y, v.y * f));
  k.add(prism(ring(outline, -depth, 0.85), ring(outline, footY + 0.3 * mm, 1)), k.mat(p.mastColor), 'kit-peg', { parent: mast.obj, printColor: p.mastColor });
  mast.obj.updateMatrix();
  tags(mast.obj).kitPiece = `mast-${index + 1}`;
  // Lay it on its front: sails face down, flags and pennants point up.
  tags(mast.obj).kitRotation = [Math.PI / 2, 0, 0];
  return { frame: mast.obj.matrix.clone(), outline: offsetConvex(outline, p.pegClearance * mm), depth: depth + 0.5 * mm };
}

/** Iron bands around the mast. */
function addMastBands(k: BuildContext, { obj, H }: Mast, rb: number, rt: number) {
  const bandMat = k.mat('#2b2b2b', { metalness: 0.5, roughness: 0.5 });
  for (const f of [0.1, 0.18, 0.42, 0.62, 0.8]) {
    const rr = lerp(rb, rt, f) * 1.18;
    k.add(cylinderBetween(new THREE.Vector3(0, f * H - 0.13, 0), new THREE.Vector3(0, f * H + 0.13, 0), rr, rr, 12), bandMat, 'mast-band', { parent: obj, printColor: '#2b2b2b' });
  }
}

/** A long pennant at the head of a smaller mast. */
function addPennant(k: BuildContext, { obj, H }: Mast, rt: number) {
  const { p, minT } = k;
  const len = 3.2 * p.flagSize;
  const pen = thickSurface(
    (u, v) =>
      new THREE.Vector3(
        0.12 * len * u * Math.sin(Math.PI * 2 * u * 1.3 + 1),
        H - 0.25 - (0.7 * p.flagSize) * (1 - v) * (1 - 0.85 * u),
        -rt * 0.4 - u * len,
      ),
    new THREE.Vector3(1, 0, 0),
    Math.max(0.05, minT),
    16,
    2,
  );
  k.add(pen, k.mat(p.flagColor), 'pennant', { parent: obj, printColor: p.flagColor });
}

/** One square sail and its yard, `tier` counted from the bottom. */
function addSail(k: BuildContext, { obj, H, scale }: Mast, tier: number, rb: number, jitter: (a: number) => number, sailMat: THREE.Material, mastIndex: number) {
  const { p, minT } = k;
  const y0 = 0.24 * H;
  const y1 = 0.9 * H;
  const span = (y1 - y0) / p.sailTiers;
  const foot = p.sailWidth * p.beam * scale * (1 - 0.16 * tier);
  const head = foot * 0.84;
  const bottom = y0 + tier * span + span * 0.06;
  const top = y0 + (tier + 1) * span;
  const ry = Math.max(0.13 * scale, minT * 0.75);
  const yardZ = rb * 0.6;
  // Crooked yards (slope) and a ragged, uneven foot on the sail.
  const headSlope = jitter(0.06);
  const footSlope = headSlope * 0.6 + jitter(0.04);
  const hemPhase = jitter(Math.PI);
  const halfYard = head / 2 + 0.5;
  k.add(
    cylinderBetween(new THREE.Vector3(-halfYard, top - halfYard * headSlope, yardZ), new THREE.Vector3(halfYard, top + halfYard * headSlope, yardZ), ry, ry, 8),
    k.mat(p.mastColor),
    'yard',
    { parent: obj },
  );
  const belly = p.sailBillow * 0.2 * foot;
  const ripple = p.wobble * 0.035 * foot;
  // Sail wear: ragged notches torn out of the foot.
  const tearRng = rngFor(p.seed, `tears-${mastIndex}-${tier}`);
  const tears = Array.from({ length: Math.round(p.sailWear * 6) }, () => ({
    c: 0.08 + tearRng() * 0.84,
    w: 0.03 + tearRng() * 0.05,
    d: (0.15 + tearRng() * 0.35) * p.sailWear * (top - bottom),
  }));
  const torn = (u: number) => tears.reduce((acc, t) => acc + t.d * Math.max(0, 1 - Math.abs(u - t.c) / t.w), 0);
  const sail = thickSurface(
    (u, v) => {
      const width = lerp(foot, head, v);
      const x = (u - 0.5) * width;
      const hem = p.wobble * 0.25 * Math.sin(u * Math.PI * 3 + hemPhase) * (1 - v);
      const y = lerp(bottom + x * footSlope + hem + torn(u), top + x * headSlope, v);
      const z =
        yardZ +
        belly * Math.sin(Math.PI * u) ** 0.8 * (1 - v * v) * (0.55 + 0.45 * (1 - v)) +
        ripple * Math.sin(u * Math.PI * 4 + v * 2 + hemPhase) * Math.sin(Math.PI * u) * (1 - v);
      return new THREE.Vector3(x, y, z);
    },
    new THREE.Vector3(0, 0, 1),
    sailThickness(minT),
    p.sailWear > 0 ? 40 : 16,
    10,
  );
  k.add(sail, sailMat, 'sail', { parent: obj, printColor: p.sailColor });
}

function addCrowsNest(k: BuildContext, { obj, H, scale }: Mast, rb: number, jitter: (a: number) => number) {
  const rn = Math.max(0.9, rb * 3) * Math.sqrt(scale);
  const hN = 0.9;
  const wall = Math.max(0.12, k.minT);
  const profile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(rn * 0.8, 0),
    new THREE.Vector2(rn, hN),
    new THREE.Vector2(rn - wall, hN),
    new THREE.Vector2(rn * 0.8 - wall, wall),
    new THREE.Vector2(0, wall),
  ];
  const nest = new THREE.LatheGeometry(profile, 20);
  nest.rotateZ(jitter(0.08)).translate(0, 0.92 * H - 0.3, 0);
  k.add(nest, k.mat(k.p.mastColor), 'crows-nest', { parent: obj });
}

// ------------------------------------------------------------------ jib & flag

/** The jib: a triangle from the foremast head down to the bowsprit. */
export function addJib(k: BuildContext, masts: Mast[], bowsprit: Bowsprit | null) {
  const { p, minT } = k;
  if (!p.jib || !bowsprit || masts.length === 0) return;
  const fore = masts[masts.length - 1];
  const head = mastPoint(fore, fore.H * 0.86);
  // Just in front of the mast axis, so the jib's head stays inside the mast.
  head.z += 0.5 * mastRadii(fore.H, minT).rt;
  const tackEnd = bowsprit.tip.clone().lerp(bowsprit.base, 0.08);
  const clew = bowsprit.base.clone().lerp(head, 0.18);
  const belly = p.sailBillow * 0.06 * head.distanceTo(tackEnd);
  const jib = thickSurface(
    (u, v) => {
      const footPt = tackEnd.clone().lerp(clew, u);
      const pt = footPt.lerp(head, v);
      pt.x += belly * Math.sin(Math.PI * u) * (1 - v);
      return pt;
    },
    new THREE.Vector3(1, 0, 0),
    sailThickness(minT),
    10,
    10,
  );
  const mesh = k.add(jib, k.mat(p.sailColor, { roughness: 0.95 }), 'jib', { printColor: p.sailColor });
  if (p.printKit) {
    // The jib spans the bowsprit and the foremast, so it prints flat on its own and is glued on.
    tags(mesh).kitPiece = 'jib';
    tags(mesh).kitRotation = [0, 0, -Math.PI / 2];
  }
}

/** The flag atop the main mast, or on an ensign staff at the stern when there are no masts. */
export function addFlag(k: BuildContext, masts: Mast[]) {
  const { p, hull, minT } = k;
  if (!p.flag) return;
  const fw = 3.4 * p.flagSize * Math.sqrt(Math.max(p.mastHeight, 12) / 26);
  const fh = fw * 0.64;
  let parent: THREE.Object3D;
  let topY: number;
  let attachZ: number;
  const main = masts.find((m) => m.main);
  if (main) {
    parent = main.obj;
    topY = main.H - 0.15;
    attachZ = -mastRadii(main.H, minT).rb * 0.4;
  } else {
    const st0 = hull.station(0);
    const staffBase = new THREE.Vector3(0, st0.deckY - 0.2, hull.sternZ() + 0.6);
    const staffH = 2.5 + fh * 1.4;
    k.add(cylinderBetween(staffBase, staffBase.clone().add(new THREE.Vector3(0, staffH, 0)), Math.max(0.12, minT * 0.7)), k.mat(p.mastColor), 'flagstaff');
    parent = k.group;
    topY = staffBase.y + staffH - 0.1;
    attachZ = staffBase.z;
  }
  const flag = thickSurface(
    (u, v) => new THREE.Vector3(0.09 * fw * u * Math.sin(Math.PI * 2 * u * 1.15 + 0.6 * v), topY - fh * (1 - v), attachZ - u * fw),
    new THREE.Vector3(1, 0, 0),
    Math.max(0.05, minT),
    20,
    8,
  );
  const tex = k.own(makeFlagTexture(p.flagSymbol, p.flagColor, p.flagSymbolColor));
  const flagMat = k.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  k.add(flag, flagMat, 'flag', { parent, printColor: p.flagColor });
}

// ------------------------------------------------------------------ rigging (preview only)

/** Shrouds with ratlines, stays and a backstay, drawn as lines. Not printed. */
export function addRigging(k: BuildContext, masts: Mast[], bowsprit: Bowsprit | null) {
  const { p, hull } = k;
  if (!p.rigging || masts.length === 0) return;
  const pts: THREE.Vector3[] = [];
  const line = (a: THREE.Vector3, b: THREE.Vector3) => pts.push(a, b);
  masts.forEach((m, i) => {
    const anchor = mastPoint(m, m.H * 0.86);
    for (const side of [1, -1]) {
      const feet = [0.3, 1.1, 1.9, 2.7].map((dz) => {
        const t = Math.max(0.01, m.t - dz / p.length);
        const st = hull.station(t);
        return new THREE.Vector3(side * hull.xAt(t, st.deckY, st), st.railY, st.z);
      });
      for (const foot of feet) line(anchor, foot);
      // Ratlines: the rope ladder rungs between neighbouring shrouds.
      const at = (foot: THREE.Vector3, y: number) => foot.clone().lerp(anchor, (y - foot.y) / (anchor.y - foot.y));
      const yStart = Math.max(...feet.map((f) => f.y)) + 0.5;
      for (let y = yStart; y < anchor.y - 1.2; y += 0.6) {
        for (let j = 0; j + 1 < feet.length; j++) line(at(feet[j], y), at(feet[j + 1], y));
      }
    }
    // Stay to the next mast forward (or the bowsprit).
    const next = masts[i + 1];
    const head = mastPoint(m, m.H * 0.97);
    if (next) line(head, mastPoint(next, next.H * 0.3));
    else if (bowsprit) line(head, bowsprit.tip);
    else {
      const st = hull.station(0.97);
      line(head, new THREE.Vector3(0, st.railY, hull.zAt(0.97, st.deckY, st)));
    }
  });
  // Backstay from the aftmost mast to the stern.
  line(mastPoint(masts[0], masts[0].H * 0.95), new THREE.Vector3(0, hull.station(0).railY, hull.sternZ() + 0.3));

  const g = k.own(new THREE.BufferGeometry().setFromPoints(pts));
  const lm = k.own(new THREE.LineBasicMaterial({ color: '#2b1d12', transparent: true, opacity: 0.85 }));
  const lines = new THREE.LineSegments(g, lm);
  lines.name = 'rigging';
  tags(lines).printable = false;
  k.group.add(lines);
}
