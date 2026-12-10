import * as THREE from 'three';
import { ShapeUtils } from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ShipParams } from '../params/shipParams';
import { lerp, smoothstep } from '../math';
import { hash01, smoothNoise } from './random';

/**
 * Procedural hull.
 *
 * Coordinates: +z is the bow, +y is up, +x is starboard, water at y = 0.
 * The ship runs from z = -length/2 (stern) to +length/2 (bow); a station
 * parameter t in [0, 1] goes stern → bow.
 *
 * The hull is built by lofting one closed cross-section "ring" per station:
 *
 *        outer rail ┐┌ inner rail
 *                   ││
 *   castle wall ─── ││ ←── inner bulwark
 *                   │└──────── deck ────────┐
 *   gun stripe ───  │                        ...  (mirrored for port)
 *   waterline ───── │
 *   bottom ──────── \
 *                    keel
 *
 * The loft plus two triangulated end caps gives one closed, watertight solid,
 * which is what a 3D printer needs.
 */

export type HullRegion = 'bottom' | 'hull' | 'stripe' | 'castle' | 'trim' | 'inner' | 'deck';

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

const STATIONS = 160;
/** Deck is split into this many strips across, so it can show individual planks. */
const DECK_PLANKS = 10;
/** Plank length in model units (metres). */
const PLANK_LENGTH = 4.2;
/** Height of the dark seam between strakes, and how dark it is. */
const SEAM = 0.05;
const SEAM_SHADE = 0.55;
/** Butt joints are one station wide (~L/160), so they're drawn lighter than strake seams. */
const BUTT_SHADE = 0.74;

/** Segments per side-interval. Change with care: ring size must stay constant. */
const SIDE_INTERVALS: { region: HullRegion; n: number }[] = [
  { region: 'bottom', n: 7 }, // keel → waterline
  { region: 'hull', n: 4 }, // waterline → stripe bottom
  { region: 'stripe', n: 3 }, // stripe
  { region: 'hull', n: 2 }, // stripe top → base sheer line
  { region: 'castle', n: 2 }, // base sheer → raised deck (castles)
];

export interface Station {
  t: number;
  z: number;
  keelY: number;
  /** Sheer line of the main hull (without castles). */
  sheerY: number;
  /** Deck height including castles. */
  deckY: number;
  /** Top of the bulwark rail. */
  railY: number;
  /** Half-width of the hull at the sheer line. */
  halfBeam: number;
  /** Section fullness exponent: small = boxy, large = V-shaped. */
  fullness: number;
}

export class HullShape {
  readonly p: ShipParams;
  readonly halfLength: number;
  readonly bulwarkThickness: number;
  readonly stripe: { offset: number; width: number };
  private noise: { sheer: (t: number) => number; beam: (t: number) => number; rail: (t: number) => number };

  constructor(p: ShipParams, bulwarkThickness: number) {
    this.p = p;
    this.halfLength = p.length / 2;
    this.bulwarkThickness = bulwarkThickness;
    const width = p.cannonsPerSide > 0 ? Math.max(0.7, p.cannonSize * 1.05) : 0.5;
    this.stripe = { offset: 0.3, width };
    this.noise = {
      sheer: smoothNoise(p.seed, 'sheer', 1.5),
      beam: smoothNoise(p.seed, 'beam', 1.2),
      rail: smoothNoise(p.seed, 'rail', 4),
    };
  }

  station(t: number): Station {
    const p = this.p;
    const z = -this.halfLength + t * p.length;
    const e = Math.abs(2 * t - 1);
    const keelY = -p.draft * (1 - p.keelRocker * e ** 3);
    // Handmade wobble: a slightly uneven sheer line.
    const sheerY = p.freeboard + p.sheer * e ** 2 * (t < 0.5 ? 0.85 : 1) + p.wobble * 0.006 * p.length * this.noise.sheer(t);

    let castle = 0;
    const w = 0.012;
    if (p.sternCastle) castle += p.sternCastleHeight * (1 - smoothstep(p.sternCastleLength - w, p.sternCastleLength + w, t));
    if (p.forecastle) castle += p.forecastleHeight * smoothstep(1 - p.forecastleLength - w, 1 - p.forecastleLength + w, t);
    const deckY = sheerY + castle;

    return {
      t,
      z,
      keelY,
      sheerY,
      deckY,
      railY: deckY + p.bulwarkHeight + this.railWobble(t),
      halfBeam: this.halfBeam(t),
      fullness: this.fullness(t),
    };
  }

  /**
   * Rails that sag between (invisible) stanchions every ~3.5 m, plus a little
   * irregularity: the "flimsy" look. Zero when wobble is zero.
   */
  private railWobble(t: number): number {
    const w = this.p.wobble;
    if (w === 0) return 0;
    const sag = Math.abs(Math.sin((Math.PI * t * this.p.length) / 3.5));
    return w * (0.1 * this.noise.rail(t) - 0.16 * sag * Math.min(1, this.p.bulwarkHeight));
  }

  /** Plan-view half-width at the sheer line. */
  halfBeam(t: number): number {
    const p = this.p;
    const B = p.beam / 2;
    const tMax = 0.42;
    let f: number;
    if (t < tMax) {
      const u = t / tMax;
      const transom = 0.42 + 0.45 * p.sternFullness;
      f = transom + (1 - transom) * Math.sin((u * Math.PI) / 2) ** 0.7;
    } else {
      const u = (t - tMax) / (1 - tMax);
      // Exponent b >= ~0.85 keeps a finite slope at the stem, so the bow closes
      // to a point instead of ending in a flat face.
      const a = 1.8 + 1.4 * (1 - p.bowSharpness);
      const b = 0.85 + 0.6 * p.bowSharpness;
      f = Math.max(0, 1 - u ** a) ** b;
    }
    const wobble = 1 + this.p.wobble * 0.03 * this.noise.beam(t);
    return Math.max(B * f * wobble, B * 0.05 + 0.04);
  }

  fullness(t: number): number {
    const bow = Math.max(0, (t - 0.55) / 0.45) ** 1.6;
    const stern = Math.max(0, (0.3 - t) / 0.3) ** 1.5 * (1 - 0.6 * this.p.sternFullness);
    return 0.35 + 1.3 * bow + 0.6 * stern;
  }

  /** Relative height on the hull side: 0 at keel, 1 at the sheer line. */
  private sideS(st: Station, y: number): number {
    return Math.min(1, Math.max(0, (y - st.keelY) / Math.max(1e-3, st.sheerY - st.keelY)));
  }

  /** Outer half-width of the hull at height y. */
  xAt(t: number, y: number, st: Station = this.station(t)): number {
    const s = this.sideS(st, y);
    const shape = Math.sin((s * Math.PI) / 2) ** st.fullness;
    const tumble = 1 - this.p.tumblehome * smoothstep(0.55, 1, s);
    return st.halfBeam * shape * tumble;
  }

  /** Longitudinal position of the hull surface at (t, y): adds bow/stern overhang. */
  zAt(t: number, y: number, st: Station = this.station(t)): number {
    // Allow s > 1 so castle walls keep leaning outward like a real galleon's.
    const s = Math.min(1.6, Math.max(0, (y - st.keelY) / Math.max(1e-3, st.sheerY - st.keelY)));
    const bowW = Math.max(0, (t - 0.7) / 0.3) ** 3;
    const sternW = Math.max(0, (0.15 - t) / 0.15) ** 2;
    return st.z + this.p.bowRake * bowW * s ** 1.5 - this.p.sternRake * sternW * s ** 1.2;
  }

  /**
   * Where the deck at station t actually is, lengthwise. Near the ends the hull
   * rakes, so the deck ring sits fore/aft of st.z: anything standing on the
   * deck at st.z would hover over a lower part of the sheer.
   */
  deckZ(t: number, st: Station = this.station(t)): number {
    return this.zAt(t, st.deckY, st);
  }

  /** Deck height at a lengthwise position z (the deck runs stern → bow as t grows). */
  deckYAtZ(z: number): number {
    let lo = 0, hi = 1;
    if (z <= this.deckZ(0)) return this.station(0).deckY;
    if (z >= this.deckZ(1)) return this.station(1).deckY;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (this.deckZ(mid) < z) lo = mid;
      else hi = mid;
    }
    return this.station((lo + hi) / 2).deckY;
  }

  /** Inner half-width of the deck (inside the bulwark). */
  innerHalfWidth(t: number, st: Station = this.station(t)): number {
    const xTop = this.xAt(t, st.deckY, st);
    return xTop - Math.min(this.bulwarkThickness, xTop * 0.5);
  }

  /** Stern / bow extremes at deck level. */
  sternZ(): number {
    return this.zAt(0, this.station(0).deckY);
  }

  bowZ(): number {
    return this.zAt(1, this.station(1).deckY);
  }

  /**
   * Starboard half of a station ring, keel → rail → inner deck edge.
   * For each segment (point i → i+1) it also returns the region and whether
   * the segment is a thin seam between two planks.
   */
  private halfRing(st: Station): { pts: THREE.Vector3[]; regions: HullRegion[]; seams: boolean[] } {
    const p = this.p;
    const yW = Math.min(Math.max(0, st.keelY), st.sheerY);
    const stripeHi = Math.max(yW, st.sheerY - this.stripe.offset);
    const stripeLo = Math.max(yW, Math.min(stripeHi, stripeHi - this.stripe.width));
    const bounds = [st.keelY, yW, stripeLo, stripeHi, st.sheerY, st.deckY];

    // Every strake starts with a thin dark seam, so the planking reads as planks.
    const ys: number[] = [];
    const regions: HullRegion[] = [];
    const seams: boolean[] = [];
    SIDE_INTERVALS.forEach((iv, k) => {
      for (let i = 0; i < iv.n; i++) {
        const y0 = lerp(bounds[k], bounds[k + 1], i / iv.n);
        const y1 = lerp(bounds[k], bounds[k + 1], (i + 1) / iv.n);
        const gap = Math.min(SEAM, (y1 - y0) * 0.3);
        ys.push(y0, y0 + gap);
        regions.push(iv.region, iv.region);
        seams.push(true, false);
      }
    });
    ys.push(st.deckY);
    // Keep heights strictly increasing so no two ring points coincide
    // (degenerate rings break cap triangulation).
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + 1e-3);

    const pts = ys.map((y) => {
      // A waterline model flattens everything below y = 0 onto the waterline. Those
      // points keep their width (so the ring stays non-degenerate) but take the
      // waterline's z: with their own (raked) z they bend the end caps inward,
      // and the rudder ends up hanging behind a transom that isn't there.
      const yy = p.waterlineModel ? Math.max(0, y) : y;
      const x = this.xAt(st.t, y, st);
      const z = this.zAt(st.t, yy, st);
      return new THREE.Vector3(x, yy, z);
    });

    const top = pts[pts.length - 1];
    const deckY = top.y;
    const railY = deckY + Math.max(0.15, st.railY - st.deckY);
    const inner = top.x - Math.min(this.bulwarkThickness, top.x * 0.5);
    pts.push(new THREE.Vector3(top.x * 0.985, railY, top.z));
    pts.push(new THREE.Vector3(inner, railY, top.z));
    pts.push(new THREE.Vector3(inner, deckY, top.z));
    regions.push('hull', 'trim', 'inner');
    seams.push(false, false, false);
    return { pts, regions, seams };
  }

  /**
   * Plan one socket: mark the deck quads around it as cut, and return the
   * triangles that replace them. The patch is the ring of cut quads' outer
   * vertices triangulated around the hole, plus the hole's walls and floor.
   * It reuses the surrounding vertices, so the hull stays watertight.
   */
  private planSocket(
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

  /**
   * Indexed, watertight hull geometry plus, for every triangle, a region label
   * and a shade factor (plank colour variation and dark seams).
   */
  buildSolid(sockets: Socket[] = []): { geometry: THREE.BufferGeometry; regions: HullRegion[]; shades: number[] } {
    const rings: THREE.Vector3[][] = [];
    let segRegion: HullRegion[] = [];
    let segSeam: boolean[] = [];
    let segStrake: number[] = [];
    for (let j = 0; j <= STATIONS; j++) {
      const st = this.station(j / STATIONS);
      const { pts, regions, seams } = this.halfRing(st);
      // Ring: starboard chain (keel → inner deck edge), deck planks across,
      // then the mirrored port chain back down to the keel.
      const innerDeck = pts[pts.length - 1];
      const gx = Math.min(SEAM, (2 * innerDeck.x) / DECK_PLANKS / 3);
      const deck: THREE.Vector3[] = [];
      const deckSeams: boolean[] = [];
      for (let i = 0; i < DECK_PLANKS; i++) {
        const x = lerp(innerDeck.x, -innerDeck.x, i / DECK_PLANKS);
        if (i > 0) deck.push(new THREE.Vector3(x, innerDeck.y, innerDeck.z));
        deck.push(new THREE.Vector3(x - gx, innerDeck.y, innerDeck.z));
        deckSeams.push(true, false);
      }
      const port = pts
        .slice(1)
        .reverse()
        .map((v) => new THREE.Vector3(-v.x, v.y, v.z));
      rings.push([...pts, ...deck, ...port]);
      if (j === 0) {
        const m = regions.length;
        segRegion = [...regions, ...new Array<HullRegion>(deckSeams.length).fill('deck'), ...[...regions].reverse()];
        segSeam = [...seams, ...deckSeams, ...[...seams].reverse()];
        // Port strakes share ids with their starboard twins so the ship stays symmetric.
        segStrake = [
          ...regions.map((_, i) => i),
          ...deckSeams.map((_, i) => 1000 + Math.floor(i / 2)),
          ...regions.map((_, i) => m - 1 - i),
        ];
      }
    }

    const n = rings[0].length; // ring size
    if (segRegion.length !== n || segSeam.length !== n) throw new Error('hull ring/region mismatch');

    const positions = new Float32Array(rings.length * n * 3);
    rings.forEach((ring, j) => ring.forEach((v, k) => positions.set([v.x, v.y, v.z], (j * n + k) * 3)));

    // Plank shading: each strake varies a little; planks end at staggered butt joints.
    const amplitude: Record<HullRegion, number> = { hull: 0.12, castle: 0.11, deck: 0.1, inner: 0.07, bottom: 0.05, stripe: 0.05, trim: 0 };
    const plankOf = (strake: number, z: number) =>
      Math.floor((z + this.halfLength + hash01(strake, 17) * PLANK_LENGTH) / PLANK_LENGTH);
    const plankShade = (k: number, z0: number, z1: number) => {
      const region = segRegion[k];
      const a = amplitude[region];
      if (a === 0) return 1;
      if (segSeam[k]) return SEAM_SHADE;
      const strake = segStrake[k];
      const plank = plankOf(strake, z0);
      if (plank !== plankOf(strake, z1)) return BUTT_SHADE; // butt joint
      return 1 + a * (hash01(strake, plank) * 2 - 1);
    };

    const indices: number[] = [];
    const triRegions: HullRegion[] = [];
    const shades: number[] = [];
    // Deck quads replaced by socket patches (key j * n + k).
    const cut = new Set<number>();
    const extra: number[] = [];
    const socketGeometry = sockets.map((sk) => this.planSocket(sk, rings, segRegion, cut, extra));
    for (let j = 0; j < STATIONS; j++) {
      const z0 = -this.halfLength + (j / STATIONS) * this.p.length;
      const z1 = -this.halfLength + ((j + 1) / STATIONS) * this.p.length;
      for (let k = 0; k < n; k++) {
        const k2 = (k + 1) % n;
        if (cut.has(j * n + k)) continue;
        const a = j * n + k, b = j * n + k2, c = (j + 1) * n + k2, d = (j + 1) * n + k;
        indices.push(a, b, c, a, c, d);
        const shade = plankShade(k, z0, z1);
        triRegions.push(segRegion[k], segRegion[k]);
        shades.push(shade, shade);
      }
    }

    // End caps: stern faces -z, bow faces +z.
    const addCap = (ringIndex: number, outward: 1 | -1) => {
      const ring = rings[ringIndex];
      const st = this.station(ringIndex / STATIONS);
      const capRegion = (y: number): HullRegion =>
        y < 0.02 ? 'bottom' : y > st.sheerY + 0.05 && st.deckY - st.sheerY > 0.1 ? 'castle' : 'hull';
      const contour = ring.map((v) => new THREE.Vector2(v.x, v.y));
      const tris = ShapeUtils.triangulateShape(contour, []);
      for (const [a, b, c] of tris) {
        const area = ShapeUtils.area([contour[a], contour[b], contour[c]]);
        const ccw = area > 0;
        const [i0, i1, i2] = (ccw ? 1 : -1) === outward ? [a, b, c] : [a, c, b];
        indices.push(ringIndex * n + i0, ringIndex * n + i1, ringIndex * n + i2);
        const cy = (ring[a].y + ring[b].y + ring[c].y) / 3;
        triRegions.push(capRegion(cy));
        shades.push(1);
      }
    };
    addCap(0, -1);
    addCap(STATIONS, 1);

    for (const tris of socketGeometry) {
      for (const t of tris) {
        indices.push(...t.v);
        triRegions.push(t.region);
        shades.push(t.shade);
      }
    }

    const all = new Float32Array(positions.length + extra.length);
    all.set(positions);
    all.set(extra, positions.length);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(all, 3));
    geometry.setIndex(indices);
    return { geometry, regions: triRegions, shades };
  }
}

/**
 * Colour every triangle by region; non-indexed with creased normals for crisp edges.
 * `color` carries the per-plank shading for display; `baseColor` holds the flat
 * region colour, which is what the 3MF exporter uses (one part per real colour).
 */
export function colorHull(
  solid: { geometry: THREE.BufferGeometry; regions: HullRegion[]; shades: number[] },
  colors: Record<HullRegion, THREE.Color>,
): THREE.BufferGeometry {
  const g = toCreasedNormals(solid.geometry, THREE.MathUtils.degToRad(35));
  const count = g.getAttribute('position').count;
  const col = new Float32Array(count * 3);
  const base = new Float32Array(count * 3);
  const shaded = new THREE.Color();
  for (let tri = 0; tri < count / 3; tri++) {
    const region = solid.regions[tri];
    const c = colors[region];
    // The inside of the bulwarks is in shadow: darker on screen, same filament in print.
    shaded.copy(c).multiplyScalar(solid.shades[tri] * (region === 'inner' ? 0.8 : 1));
    for (let v = 0; v < 3; v++) {
      col.set([shaded.r, shaded.g, shaded.b], (tri * 3 + v) * 3);
      base.set([c.r, c.g, c.b], (tri * 3 + v) * 3);
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('baseColor', new THREE.BufferAttribute(base, 3));
  return g;
}
