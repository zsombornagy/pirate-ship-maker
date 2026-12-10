import * as THREE from 'three';
import { lerp } from '../../math';
import type { BuildContext } from '../context';
import { cylinderBetween, sampleCurve, thickSurface, tube } from '../geometry';
import { tags } from '../tags';

export function addRudder(k: BuildContext) {
  const { p, hull, minT } = k;
  const st0 = hull.station(0);
  const yBottom = p.waterlineModel ? 0 : st0.keelY - 0.2;
  const yTop = st0.sheerY - 0.6;
  const chord = Math.max(1, p.length * 0.04);
  const rudder = thickSurface(
    (u, v) => {
      const y = lerp(yBottom, yTop, v);
      const zHull = hull.zAt(0, Math.max(y, st0.keelY), st0);
      return new THREE.Vector3(0, y, zHull + 0.3 - u * chord * (1 - 0.5 * v));
    },
    new THREE.Vector3(1, 0, 0),
    Math.max(0.3, minT),
    2,
    6,
  );
  k.add(rudder, k.mat(p.hullColor), 'rudder');
}

/** Lit windows across the stern castle. */
export function addSternWindows(k: BuildContext) {
  const { p, hull } = k;
  if (!p.sternCastle || p.sternWindows === 0) return;
  const st0 = hull.station(0);
  const trim = k.mat(p.trimColor, { metalness: 0.45, roughness: 0.45 });
  const n = p.sternWindows;
  const xTop = hull.xAt(0, st0.deckY, st0);
  const span = xTop * 2 * 0.78;
  const cell = span / n;
  const w = Math.min(1.3, cell * 0.68);
  const castleH = st0.deckY - st0.sheerY;
  const h = Math.min(1.9, castleH * 0.55);
  const y = st0.sheerY + castleH * 0.5;
  const glass = k.mat('#ffcf73', { emissive: '#ff9d2e', emissiveIntensity: 0.9, roughness: 0.3 });
  const jitter = k.wobbler('windows');
  for (let i = 0; i < n; i++) {
    const x = -span / 2 + cell * (i + 0.5);
    const wy = y + jitter(0.12);
    const z = hull.zAt(0, wy, st0);
    const ww = w * (1 + jitter(0.12));
    const wh = h * (1 + jitter(0.1));
    const crooked = (g: THREE.BufferGeometry, zz: number) => g.rotateZ(jitter(0.12)).translate(x, wy, zz);
    // Outer faces stand just proud of the transom; the boxes run well into the
    // (solid) castle, since the triangulated transom can sit a little inside zAt.
    k.add(crooked(new THREE.BoxGeometry(ww + 0.28, wh + 0.28, 0.8), z + 0.2), trim, 'window-frame', { printColor: p.trimColor });
    k.add(crooked(new THREE.BoxGeometry(ww, wh, 0.8), z + 0.13), glass, 'window', { printColor: '#ffcf73' });
  }
}

/** Lanterns on the side rails near the stern (not over the open deck), and their glow. */
export function addLanterns(k: BuildContext) {
  const { p, hull, minT } = k;
  if (!p.lanterns) return;
  const wood = k.mat(p.mastColor);
  const trim = k.mat(p.trimColor, { metalness: 0.45, roughness: 0.45 });
  const lamp = k.mat('#ffd27a', { emissive: '#ffb347', emissiveIntensity: 1.2, roughness: 0.3 });
  const lt = 0.025;
  const lst = hull.station(lt);
  const railMid = (hull.innerHalfWidth(lt, lst) + hull.xAt(lt, lst.deckY, lst)) / 2;
  const railZ = hull.zAt(lt, lst.deckY, lst);
  const lean = k.wobbler('lanterns');
  for (const s of [-1, 1]) {
    const base = new THREE.Vector3(s * railMid, lst.railY - 0.25, railZ);
    const postTop = base.clone().add(new THREE.Vector3(s * lean(0.3) * 0.5, 1.35, lean(0.15)));
    k.add(cylinderBetween(base, postTop, Math.max(0.1, minT * 0.6)), wood, 'lantern-post');
    const body = cylinderBetween(postTop, postTop.clone().add(new THREE.Vector3(0, 0.75, 0)), 0.32, 0.38, 8);
    k.add(body, lamp, 'lantern', { printColor: '#ffd27a' });
    const cap = cylinderBetween(postTop.clone().add(new THREE.Vector3(0, 0.75, 0)), postTop.clone().add(new THREE.Vector3(0, 1.15, 0)), 0.42, 0.06, 8);
    k.add(cap, trim, 'lantern-cap', { printColor: p.trimColor });
  }
  const st0 = hull.station(0);
  const glow = new THREE.PointLight('#ffb347', 30, 14, 2);
  glow.position.set(0, st0.railY + 1.6, hull.sternZ() - 0.5);
  tags(glow).printable = false;
  k.group.add(glow);
}

/**
 * The bulwark across the stern. Without it the side rails just stop and
 * anything on the stern (lanterns, crest) would float over the open deck.
 */
export function addTaffrail(k: BuildContext) {
  const { p, hull, minT } = k;
  const st = hull.station(0);
  const t = Math.max(hull.bulwarkThickness, minT);
  const half = hull.innerHalfWidth(0, st) + hull.bulwarkThickness * 0.5;
  const color = st.deckY - st.sheerY > 0.3 ? p.castleColor : p.hullColor;
  const wall = thickSurface(
    (u, v) => {
      const y = lerp(st.deckY - 0.1, st.railY, v);
      return new THREE.Vector3(lerp(-half, half, u), y, hull.zAt(0, y, st) + t * 0.5);
    },
    new THREE.Vector3(0, 0, 1),
    t,
    4,
    2,
  );
  k.add(wall, k.mat(color), 'taffrail', { printColor: color });
  const cap = thickSurface(
    (u, v) => new THREE.Vector3(lerp(-half - 0.05, half + 0.05, u), st.railY, hull.zAt(0, st.railY, st) + lerp(-0.05, t + 0.05, v)),
    new THREE.Vector3(0, 1, 0),
    0.12,
    4,
    1,
  );
  k.add(cap, k.mat(p.trimColor, { metalness: 0.45, roughness: 0.45 }), 'taffrail', { printColor: p.trimColor });
}

/** Balustrades (turned posts under a rail) along the edges where the castles drop to the main deck. */

export function addOrnateStern(k: BuildContext) {
  const { p, hull, minT } = k;
  if (!p.ornateStern) return;
  const st = hull.station(0);
  const trim = k.mat(p.trimColor, { metalness: 0.45, roughness: 0.45 });
  const r = (v: number) => Math.max(v, minT / 2);
  const X = (y: number) => hull.xAt(0, y, st) * 0.97;
  const Z = (y: number) => hull.zAt(0, y, st) - 0.06;

  // Horizontal mouldings across the transom.
  const bandYs = [st.sheerY - 0.45, st.sheerY + 0.05];
  if (st.deckY - st.sheerY > 0.6) bandYs.push(st.deckY - 0.1);
  for (const y of bandYs) {
    const pts = sampleCurve((t) => new THREE.Vector3(lerp(-X(y), X(y), t), y, Z(y)), 16);
    k.add(tube(pts, r(0.11), 8), trim, 'stern-moulding', { printColor: p.trimColor });
  }

  // Corner columns that follow the transom's lean.
  const yBottom = st.sheerY - 0.7;
  const yTop = st.railY - 0.05;
  for (const sx of [-1, 1]) {
    const col = sampleCurve((t) => {
      const y = lerp(yBottom, yTop, t);
      return new THREE.Vector3(sx * X(Math.min(y, st.deckY)), y, Z(y) - 0.05);
    }, 10);
    k.add(tube(col, r(0.16), 10), trim, 'stern-column', { printColor: p.trimColor });
    const capPos = col[col.length - 1];
    k.add(new THREE.SphereGeometry(r(0.24), 12, 10).translate(capPos.x, capPos.y + 0.12, capPos.z), trim, 'stern-column', { printColor: p.trimColor });
  }

  // Crest: a pair of C-scrolls and a finial on top of the stern rail.
  const s = THREE.MathUtils.clamp(p.beam * 0.08, 0.5, 1.2);
  // Sits on the taffrail cap.
  const zc = hull.zAt(0, st.railY, st) + Math.max(hull.bulwarkThickness, minT) * 0.5;
  for (const sx of [-1, 1]) {
    const r0 = 0.55 * s;
    const c = new THREE.Vector3(sx * r0, st.railY + r0 * 0.85, zc);
    const scroll = (t: number) => {
      const phi = t * 2.1 * Math.PI;
      const rr = r0 * Math.exp(-0.17 * phi);
      return new THREE.Vector3(c.x - sx * rr * Math.cos(phi), c.y + rr * Math.sin(phi), c.z);
    };
    // On small prints the tube is thick next to the curl: space the rings by
    // its thickness, or they crowd the inside of the curl and fold over.
    const length = sampleCurve(scroll, 64).reduce((sum, q, i, all) => (i ? sum + q.distanceTo(all[i - 1]) : 0), 0);
    const n = THREE.MathUtils.clamp(Math.round(length / (0.8 * r(0.1 * s))), 8, 36);
    const pts = sampleCurve(scroll, n);
    k.add(tube(pts, pts.map((_, i) => r(0.13 * s - 0.06 * s * (i / n))), 10), trim, 'stern-crest', { printColor: p.trimColor });
  }
  const finialBase = new THREE.Vector3(0, st.railY - 0.1, zc);
  const finialTop = finialBase.clone().add(new THREE.Vector3(0, 1.5 * s, 0));
  k.add(cylinderBetween(finialBase, finialTop, r(0.12 * s), r(0.08 * s), 10), trim, 'stern-crest', { printColor: p.trimColor });
  k.add(new THREE.SphereGeometry(r(0.22 * s), 12, 10).translate(finialTop.x, finialTop.y, finialTop.z), trim, 'stern-crest', { printColor: p.trimColor });
}
