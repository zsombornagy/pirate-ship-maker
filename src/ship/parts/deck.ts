import * as THREE from 'three';
import { lerp } from '../../math';
import type { BuildContext } from '../context';
import { boxAt, cylinderBetween, sampleCurve, tube } from '../geometry';
import { rngFor, signed } from '../random';

/** Hatches on the open deck, between the masts. */
export function addHatches(k: BuildContext, mastTs: number[]) {
  const { p, hull } = k;
  const ts: number[] = [];
  for (let i = 0; i + 1 < mastTs.length; i++) ts.push((mastTs[i] + mastTs[i + 1]) / 2);
  if (mastTs.length < 2) ts.push(0.42);
  for (const t of ts) {
    const st = hull.station(t);
    if (st.deckY - st.sheerY > 0.2) continue; // skip on castles
    const w = hull.innerHalfWidth(t, st) * 0.7;
    const hatch = boxAt(new THREE.Vector3(0, st.deckY + 0.15, hull.deckZ(t, st)), w, 0.5, Math.min(2.2, p.length * 0.06));
    k.keepClear.push({ t, radius: 1.3 });
    k.add(hatch, k.mat(new THREE.Color(p.deckColor).multiplyScalar(0.7).getStyle()), 'hatch', { printColor: p.deckColor });
  }
}

/** The ship's wheel, on the stern castle. */
export function addWheel(k: BuildContext) {
  const { p, hull, minT } = k;
  if (!p.sternCastle) return;
  const wood = k.mat(p.mastColor);
  const t = p.sternCastleLength * 0.62;
  const st = hull.station(t);
  k.keepClear.push({ t, radius: 1.3 });
  const r = 0.75;
  const tube = Math.max(0.09, minT * 0.55);
  const wheelY = st.deckY + 1.15;
  const z = hull.deckZ(t, st);
  const wheel = new THREE.TorusGeometry(r, tube, 8, 24);
  wheel.translate(0, wheelY, z);
  k.add(wheel, wood, 'wheel');
  k.add(boxAt(new THREE.Vector3(0, st.deckY + 0.55, z - 0.35), 0.45, 1.3, 0.45), wood, 'wheel-stand');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI;
    const d = new THREE.Vector3(Math.cos(a) * (r + 0.15), Math.sin(a) * (r + 0.15), 0);
    k.add(cylinderBetween(new THREE.Vector3(0, wheelY, z).sub(d), new THREE.Vector3(0, wheelY, z).add(d), tube * 0.8, tube * 0.8, 6), wood, 'wheel-spoke');
  }
  k.add(cylinderBetween(new THREE.Vector3(0, wheelY, z - 0.4), new THREE.Vector3(0, wheelY, z + 0.1), tube * 1.4), wood, 'wheel-hub');
}

export function addBalustrades(k: BuildContext) {
  const { p, hull, minT } = k;
  const edges: number[] = [];
  if (p.sternCastle) edges.push(p.sternCastleLength - 0.022);
  if (p.forecastle) edges.push(1 - p.forecastleLength + 0.022);
  const wood = k.mat(p.mastColor);
  const trim = k.mat(p.trimColor, { metalness: 0.45, roughness: 0.45 });
  const r = (v: number) => Math.max(v, minT / 2);
  for (const t of edges) {
    const st = hull.station(t);
    if (st.deckY - st.sheerY < 0.4) continue;
    const inner = hull.innerHalfWidth(t, st);
    const h = Math.min(1.1, p.bulwarkHeight * 0.95 + 0.2);
    const z = hull.deckZ(t, st);
    const gap = Math.min(0.9, inner * 0.3); // opening for the ladder
    for (const side of [-1, 1]) {
      const x0 = side * (inner + 0.05), x1 = side * gap;
      const top = (x: number) => new THREE.Vector3(x, st.deckY + h, z);
      k.add(cylinderBetween(top(x0), top(x1), r(0.09), r(0.09), 8), trim, 'balustrade', { printColor: p.trimColor });
      const n = Math.max(2, Math.round(Math.abs(x1 - x0) / 0.42));
      for (let i = 0; i <= n; i++) {
        const x = lerp(x0, x1, i / n);
        const bottom = new THREE.Vector3(x, st.deckY - 0.05, z);
        const mid = new THREE.Vector3(x, st.deckY + h * 0.45, z);
        // A simple turned baluster: slim, a bulge, slim again.
        k.add(cylinderBetween(bottom, mid, r(0.06), r(0.1), 8), wood, 'balustrade', { printColor: p.mastColor });
        k.add(cylinderBetween(mid, top(x), r(0.1), r(0.05), 8), wood, 'balustrade', { printColor: p.mastColor });
      }
    }
  }
}

interface Spot {
  x: number;
  z: number;
  r: number;
}

/**
 * Barrels, crates, rope coils and cannonball piles, pushed up against the
 * bulwarks and kept clear of masts, hatches and the steps between decks.
 */
export function addDeckClutter(k: BuildContext) {
  const { p, hull, minT } = k;
  const count = Math.round(p.deckClutter * 16 * (p.length / 30));
  if (count === 0) return;
  const rng = rngFor(p.seed, 'clutter');
  const tilt = (amount: number) => p.wobble * amount * signed(rng);
  const placed: Spot[] = [];

  const wood = k.mat('#8a5a2b');
  const iron = k.mat('#3a3a3a', { metalness: 0.5, roughness: 0.5 });
  const crateMat = k.mat('#a07a4a');
  const crateEdge = k.mat('#6e4f2c');
  const rope = k.mat('#c2a46e', { roughness: 1 });
  const balls = k.mat(p.cannonColor, { metalness: 0.6, roughness: 0.4 });

  const kinds = ['barrel', 'barrel', 'barrel', 'crate', 'crate', 'coil', 'coil', 'balls'] as const;

  for (let attempt = 0, made = 0; attempt < count * 30 && made < count; attempt++) {
    const kind = kinds[Math.floor(rng() * kinds.length)];
    if (kind === 'balls' && p.cannonsPerSide === 0) continue;
    const size = kind === 'barrel' ? 0.45 : kind === 'crate' ? 0.5 + 0.15 * rng() : kind === 'coil' ? 0.55 : 0.45;
    const t = 0.07 + rng() * 0.86;
    const L = p.length;
    if (k.keepClear.some((c) => Math.abs(c.t - t) * L < c.radius + size)) continue;
    const st = hull.station(t);
    // Avoid the steps up to the castles (not the gentle sheer curve).
    const castle = (tt: number) => {
      const s2 = hull.station(tt);
      return s2.deckY - s2.sheerY;
    };
    if (Math.abs(castle(t + 0.02) - castle(t - 0.02)) > 0.05) continue;
    const inner = hull.innerHalfWidth(t, st);
    if (inner < size * 2.2) continue;
    const side = rng() < 0.5 ? -1 : 1;
    // Mostly against the bulwarks, sometimes a step further in.
    const x = side * (inner - size - 0.12 - rng() * rng() * inner * 0.6);
    const z = hull.deckZ(t, st);
    if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + size + 0.08)) continue;
    placed.push({ x, z, r: size });
    made++;
    const y = st.deckY;

    if (kind === 'barrel') {
      const h = 1.1;
      const prof = [0, 0.15, 0.35, 0.5, 0.65, 0.85, 1].map((v) => new THREE.Vector2(size * (0.84 + 0.16 * Math.sin(Math.PI * v)), v * h));
      const g = new THREE.LatheGeometry([new THREE.Vector2(0, 0), ...prof, new THREE.Vector2(0, h)], 14);
      const rot = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt(0.12), rng() * 6, tilt(0.12)));
      g.applyMatrix4(rot).translate(x, y - 0.02, z);
      k.add(g, wood, 'barrel', { printColor: '#8a5a2b' });
      for (const hv of [0.17, 0.83]) {
        const hr = size * (0.84 + 0.16 * Math.sin(Math.PI * hv));
        const hoop = new THREE.TorusGeometry(hr, Math.max(0.035, minT / 2), 6, 20);
        hoop.rotateX(Math.PI / 2).translate(0, hv * h, 0).applyMatrix4(rot).translate(x, y - 0.02, z);
        k.add(hoop, iron, 'barrel-hoop', { printColor: '#3a3a3a' });
      }
    } else if (kind === 'crate') {
      const s = size * 1.6;
      const rot = new THREE.Matrix4().makeRotationY(rng() * 0.6 - 0.3 + tilt(0.3));
      const g = new THREE.BoxGeometry(s, s, s).translate(0, s / 2, 0).applyMatrix4(rot).translate(x, y, z);
      k.add(g, crateMat, 'crate', { printColor: '#a07a4a' });
      // Battens on the edges.
      const e = Math.max(0.07, minT);
      for (const [ex, ez] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const batten = new THREE.BoxGeometry(e * 1.4, s + 0.02, e * 1.4)
          .translate((ex * s) / 2, s / 2, (ez * s) / 2)
          .applyMatrix4(rot)
          .translate(x, y, z);
        k.add(batten, crateEdge, 'crate', { printColor: '#6e4f2c' });
      }
    } else if (kind === 'coil') {
      const tr = Math.max(0.07, minT / 2);
      const turns = 3;
      const pts = sampleCurve((t) => {
        const a = t * turns * Math.PI * 2;
        const rr = lerp(0.14, size, t);
        return new THREE.Vector3(x + rr * Math.cos(a), y + tr * 0.9, z + rr * Math.sin(a));
      }, 60);
      k.add(tube(pts, tr, 8), rope, 'rope-coil', { printColor: '#c2a46e' });
    } else {
      const br = 0.17 * Math.max(0.7, p.cannonSize);
      const layers = [3, 2, 1];
      layers.forEach((n, layer) => {
        const off = ((3 - n) * br) / 1;
        for (let i = 0; i < n; i++) {
          for (let j = 0; j < n; j++) {
            const bx = x - br * 2 + off + i * br * 2;
            const bz = z - br * 2 + off + j * br * 2;
            const by = y + br + layer * br * 1.41;
            k.add(new THREE.SphereGeometry(br, 10, 8).translate(bx, by, bz), balls, 'cannonballs', { printColor: p.cannonColor });
          }
        }
      });
    }
  }
}
