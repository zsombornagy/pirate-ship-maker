import * as THREE from 'three';
import { ShapeUtils } from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ShipParams } from '../params';
import { lerp, smoothstep } from './geometry';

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

const STATIONS = 160;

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

  constructor(p: ShipParams, bulwarkThickness: number) {
    this.p = p;
    this.halfLength = p.length / 2;
    this.bulwarkThickness = bulwarkThickness;
    const width = p.cannonsPerSide > 0 ? Math.max(0.7, p.cannonSize * 1.05) : 0.5;
    this.stripe = { offset: 0.3, width };
  }

  station(t: number): Station {
    const p = this.p;
    const z = -this.halfLength + t * p.length;
    const e = Math.abs(2 * t - 1);
    const keelY = -p.draft * (1 - p.keelRocker * e ** 3);
    const sheerY = p.freeboard + p.sheer * e ** 2 * (t < 0.5 ? 0.85 : 1);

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
      railY: deckY + p.bulwarkHeight,
      halfBeam: this.halfBeam(t),
      fullness: this.fullness(t),
    };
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
    return Math.max(B * f, B * 0.05 + 0.04);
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
   * Starboard half of a station ring, keel → rail → inner deck edge,
   * plus the region of the segment that starts at each point.
   */
  private halfRing(st: Station): { pts: THREE.Vector3[]; regions: HullRegion[] } {
    const p = this.p;
    const yW = Math.min(Math.max(0, st.keelY), st.sheerY);
    const stripeHi = Math.max(yW, st.sheerY - this.stripe.offset);
    const stripeLo = Math.max(yW, Math.min(stripeHi, stripeHi - this.stripe.width));
    const bounds = [st.keelY, yW, stripeLo, stripeHi, st.sheerY, st.deckY];

    const ys: number[] = [];
    const regions: HullRegion[] = [];
    SIDE_INTERVALS.forEach((iv, k) => {
      for (let i = 0; i < iv.n; i++) {
        ys.push(lerp(bounds[k], bounds[k + 1], i / iv.n));
        regions.push(iv.region);
      }
    });
    ys.push(st.deckY);
    // Keep heights strictly increasing so no two ring points coincide
    // (degenerate rings break cap triangulation).
    for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + 1e-3);

    const pts = ys.map((y) => {
      const x = this.xAt(st.t, y, st);
      const z = this.zAt(st.t, y, st);
      const yy = p.waterlineModel ? Math.max(0, y) : y;
      return new THREE.Vector3(x, yy, z);
    });

    const top = pts[pts.length - 1];
    const deckY = top.y;
    const railY = deckY + p.bulwarkHeight;
    const inner = top.x - Math.min(this.bulwarkThickness, top.x * 0.5);
    pts.push(new THREE.Vector3(top.x * 0.985, railY, top.z));
    pts.push(new THREE.Vector3(inner, railY, top.z));
    pts.push(new THREE.Vector3(inner, deckY, top.z));
    regions.push('hull', 'trim', 'inner');
    return { pts, regions };
  }

  /**
   * Indexed, watertight hull geometry plus a region label for every triangle.
   */
  buildSolid(): { geometry: THREE.BufferGeometry; regions: HullRegion[] } {
    const rings: THREE.Vector3[][] = [];
    let half: HullRegion[] = [];
    for (let j = 0; j <= STATIONS; j++) {
      const st = this.station(j / STATIONS);
      const { pts, regions } = this.halfRing(st);
      half = regions;
      const port = pts
        .slice(1)
        .reverse()
        .map((v) => new THREE.Vector3(-v.x, v.y, v.z));
      rings.push([...pts, ...port]);
    }

    const n = rings[0].length; // ring size
    const m = half.length + 1; // points in starboard chain
    // Region of segment k → k+1 around the ring.
    const segRegion: HullRegion[] = [];
    for (let k = 0; k < n; k++) {
      if (k < m - 1) segRegion.push(half[k]);
      else if (k === m - 1) segRegion.push('deck');
      else segRegion.push(half[n - 1 - k]);
    }

    const positions = new Float32Array(rings.length * n * 3);
    rings.forEach((ring, j) => ring.forEach((v, k) => positions.set([v.x, v.y, v.z], (j * n + k) * 3)));

    const indices: number[] = [];
    const triRegions: HullRegion[] = [];
    for (let j = 0; j < STATIONS; j++) {
      for (let k = 0; k < n; k++) {
        const k2 = (k + 1) % n;
        const a = j * n + k, b = j * n + k2, c = (j + 1) * n + k2, d = (j + 1) * n + k;
        indices.push(a, b, c, a, c, d);
        triRegions.push(segRegion[k], segRegion[k]);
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
      }
    };
    addCap(0, -1);
    addCap(STATIONS, 1);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    return { geometry, regions: triRegions };
  }
}

/** Colour every triangle by region; non-indexed with creased normals for crisp edges. */
export function colorHull(
  solid: { geometry: THREE.BufferGeometry; regions: HullRegion[] },
  colors: Record<HullRegion, THREE.Color>,
): THREE.BufferGeometry {
  const g = toCreasedNormals(solid.geometry, THREE.MathUtils.degToRad(35));
  const count = g.getAttribute('position').count;
  const col = new Float32Array(count * 3);
  for (let tri = 0; tri < count / 3; tri++) {
    const c = colors[solid.regions[tri]];
    for (let v = 0; v < 3; v++) col.set([c.r, c.g, c.b], (tri * 3 + v) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
