import * as THREE from 'three';
import type { ShipParams } from '../params/shipParams';
import { lerp } from '../math';
import { cylinderBetween, sampleCurve, thickSurface, tube } from './geometry';
import type { HullShape } from './hull';
import { rngFor, signed } from './random';

/**
 * Decorative modules: wales, figureheads, stern carvings, deck clutter, anchor.
 * Every part is a closed solid so it survives the trip to the printer.
 */

export interface PartKit {
  p: ShipParams;
  hull: HullShape;
  /** Minimum printable thickness in model units. */
  minT: number;
  mat(color: string, opts?: THREE.MeshStandardMaterialParameters): THREE.Material;
  add(geom: THREE.BufferGeometry, material: THREE.Material, name: string, parent?: THREE.Object3D, printColor?: string): THREE.Mesh;
}

const darken = (hex: string, f: number) => `#${new THREE.Color(hex).multiplyScalar(f).getHexString()}`;

/** Orient a geometry built along +Z so that +Z points along `dir`, then move it to `pos`. */
function place(g: THREE.BufferGeometry, pos: THREE.Vector3, dir: THREE.Vector3, up = new THREE.Vector3(0, 1, 0)) {
  const z = dir.clone().normalize();
  const x = new THREE.Vector3().crossVectors(up, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(pos));
  return g;
}

function ellipsoid(rx: number, ry: number, rz: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 16, 12);
  g.scale(rx, ry, rz);
  return g;
}

// ------------------------------------------------------------------ wales

/** Raised planking bands framing the gun stripe. */
export function addWales(k: PartKit) {
  const { p, hull, minT } = k;
  const out = Math.max(0.14, minT);
  const h = 0.24;
  const color = darken(p.hullColor, 0.55);
  const m = k.mat(color);
  const bands: ((t: number) => number)[] = [
    (t) => hull.station(t).sheerY - hull.stripe.offset + 0.15,
    (t) => hull.station(t).sheerY - hull.stripe.offset - hull.stripe.width - 0.17,
  ];
  for (const band of bands) {
    // Skip a band that would sit in the water.
    if (band(0.5) - h < 0.15) continue;
    for (const side of [1, -1]) {
      const g = thickSurface(
        (u, v) => {
          const t = lerp(0.03, 0.97, u);
          const st = hull.station(t);
          const y = band(t) + (v - 0.5) * h;
          return new THREE.Vector3(side * (hull.xAt(t, y, st) + out * 0.25), y, hull.zAt(t, y, st));
        },
        null,
        out,
        90,
        1,
      );
      k.add(g, m, 'wale', undefined, color);
    }
  }
}

// ------------------------------------------------------------------ figurehead

export function addFigurehead(kit: PartKit) {
  const { p, hull, minT } = kit;
  if (p.figurehead === 'none') return;
  const st = hull.station(1);
  const y0 = Math.max(0.6, st.sheerY - 0.9);
  const stemZ = (y: number) => hull.zAt(1, THREE.MathUtils.clamp(y, st.keelY, st.railY), st);
  // Build the figurehead upright in a fixed frame: forward and a little up.
  const f = new THREE.Vector3(0, 0.3, 1).normalize();
  const u = new THREE.Vector3(0, 1, -0.3).normalize();
  const s = THREE.MathUtils.clamp(p.beam * 0.17, 0.9, 2.2);
  const base = new THREE.Vector3(0, y0, stemZ(y0));
  const at = (fa: number, ua: number, x = 0) =>
    base.clone().addScaledVector(f, fa * s).addScaledVector(u, ua * s).add(new THREE.Vector3(x * s, 0, 0));
  const r = (v: number) => Math.max(v * s, minT / 2);

  // Parts are collected first, then the whole figurehead is pushed forward
  // until no vertex is behind the (raked) stem, so it never cuts into the planking.
  const parts: { g: THREE.BufferGeometry; m: THREE.Material; name: string; color: string }[] = [];
  const k: PartKit = {
    ...kit,
    add: (g, m, name, _parent, color) => {
      parts.push({ g, m, name, color: color ?? p.figureheadColor });
      return new THREE.Mesh();
    },
  };
  const gold = k.mat(p.figureheadColor, { metalness: 0.5, roughness: 0.4 });
  const dark = k.mat('#140d08');

  const finish = () => {
    let push = 0;
    for (const { g } of parts) {
      const pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y > st.railY + 0.3 || y < st.keelY) continue;
        push = Math.max(push, stemZ(y) + 0.12 - pos.getZ(i));
      }
    }
    for (const part of parts) kit.add(part.g.translate(0, 0, push), part.m, part.name, undefined, part.color);
    // The "head knee": a timber growing out of the stem that carries the figurehead.
    const reach = push + 0.3 * s;
    const knee = thickSurface(
      (a, b) => {
        const y = lerp(y0 - 1.1 * s, y0 + 0.2 * s, b);
        return new THREE.Vector3(0, y, stemZ(y) - 0.3 + a * (reach + 0.3) * (0.3 + 0.7 * b));
      },
      new THREE.Vector3(1, 0, 0),
      Math.max(minT, Math.min(0.45 * s, hull.xAt(1, y0, st) * 1.6, 0.6)),
      4,
      8,
    );
    kit.add(knee, kit.mat(p.hullColor), 'figurehead-mount', undefined, p.hullColor);
  };

  if (p.figurehead === 'serpent') {
    // An S-curve that rears up in front of the bow.
    const neck = sampleCurve((t) => at(1.7 * t, 1.25 * t + 0.25 * Math.sin(2 * Math.PI * t)), 24);
    k.add(tube(neck, neck.map((_, i) => r(0.42 - 0.17 * (i / 24))), 12), gold, 'figurehead', undefined, p.figureheadColor);
    const end = neck[neck.length - 1];
    // The head looks forward (and a little down at the waves), not along the neck.
    const dir = f.clone().addScaledVector(u, -0.15).normalize();
    const headPos = end.clone().addScaledVector(dir, 0.45 * s).addScaledVector(u, 0.1 * s);
    k.add(place(ellipsoid(0.46 * s, 0.4 * s, 0.85 * s), headPos, dir), gold, 'figurehead', undefined, p.figureheadColor);
    // Lower jaw, slightly open.
    const jawDir = dir.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0), 0.35);
    k.add(place(ellipsoid(0.34 * s, 0.16 * s, 0.68 * s), headPos.clone().addScaledVector(u, -0.26 * s).addScaledVector(dir, 0.1 * s), jawDir), gold, 'figurehead', undefined, p.figureheadColor);
    const side = new THREE.Vector3(1, 0, 0);
    const up = new THREE.Vector3().crossVectors(dir, side).normalize();
    for (const sx of [-1, 1]) {
      const eye = headPos.clone().addScaledVector(side, sx * 0.36 * s).addScaledVector(up, 0.17 * s).addScaledVector(dir, 0.22 * s);
      k.add(new THREE.SphereGeometry(r(0.1), 10, 8).translate(eye.x, eye.y, eye.z), dark, 'figurehead-eye', undefined, '#140d08');
      const hornBase = headPos.clone().addScaledVector(side, sx * 0.2 * s).addScaledVector(up, 0.22 * s).addScaledVector(dir, -0.25 * s);
      const hornTip = hornBase.clone().addScaledVector(dir, -0.6 * s).addScaledVector(up, 0.45 * s).addScaledVector(side, sx * 0.15 * s);
      k.add(cylinderBetween(hornBase, hornTip, r(0.09), Math.max(minT / 2, 0.02), 8), gold, 'figurehead', undefined, p.figureheadColor);
    }
  } else if (p.figurehead === 'scroll') {
    // A fiddlehead: rises from the stem, then curls forward and down over itself.
    const r0 = 0.9;
    const lead = 0.5;
    const curl = sampleCurve((t) => {
      if (t < 0.2) return at(0, -lead + (lead * t) / 0.2);
      const phi = ((t - 0.2) / 0.8) * 2.4 * Math.PI;
      const rr = r0 * Math.exp(-0.22 * phi);
      return at(r0 - rr * Math.cos(phi), rr * Math.sin(phi));
    }, 48);
    k.add(tube(curl, curl.map((_, i) => r(0.32 - 0.2 * (i / 48))), 12), gold, 'figurehead', undefined, p.figureheadColor);
    // Two little leaves along the stem.
    for (const sx of [-1, 1]) {
      const leaf = sampleCurve((t) => at(0.1 + 0.7 * t, -0.25 - 0.35 * t, sx * (0.18 + 0.25 * Math.sin(Math.PI * t))), 12);
      k.add(tube(leaf, leaf.map((_, i) => r(0.14 - 0.08 * (i / 12))), 8), gold, 'figurehead', undefined, p.figureheadColor);
    }
  } else if (p.figurehead === 'skull') {
    const c = at(0.7, 0.35);
    k.add(new THREE.SphereGeometry(0.55 * s, 18, 14).translate(c.x, c.y, c.z), gold, 'figurehead', undefined, p.figureheadColor);
    const jaw = c.clone().addScaledVector(u, -0.48 * s).addScaledVector(f, 0.12 * s);
    k.add(place(new THREE.BoxGeometry(0.62 * s, 0.3 * s, 0.5 * s), jaw, f, u), gold, 'figurehead', undefined, p.figureheadColor);
    for (const sx of [-1, 1]) {
      const eye = c.clone().addScaledVector(f, 0.42 * s).addScaledVector(u, 0.02 * s).add(new THREE.Vector3(sx * 0.22 * s, 0, 0));
      k.add(new THREE.SphereGeometry(0.17 * s, 12, 10).translate(eye.x, eye.y, eye.z), dark, 'figurehead-eye', undefined, '#140d08');
    }
    // Crossbones behind the skull.
    const back = c.clone().addScaledVector(f, -0.15 * s);
    const xAxis = new THREE.Vector3(1, 0, 0);
    for (const sy of [-1, 1]) {
      const a = back.clone().addScaledVector(xAxis, -1.1 * s).addScaledVector(u, -0.85 * sy * s);
      const b = back.clone().addScaledVector(xAxis, 1.1 * s).addScaledVector(u, 0.85 * sy * s);
      k.add(cylinderBetween(a, b, r(0.11), r(0.11), 10), gold, 'figurehead', undefined, p.figureheadColor);
      for (const end of [a, b]) {
        for (const o of [-1, 1]) {
          const knob = end.clone().addScaledVector(u, o * 0.12 * s);
          k.add(new THREE.SphereGeometry(r(0.15), 10, 8).translate(knob.x, knob.y, knob.z), gold, 'figurehead', undefined, p.figureheadColor);
        }
      }
    }
  }
  finish();
}

// ------------------------------------------------------------------ taffrail & railings

/**
 * The bulwark across the stern. Without it the side rails just stop and
 * anything on the stern (lanterns, crest) would float over the open deck.
 */
export function addTaffrail(k: PartKit) {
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
  k.add(wall, k.mat(color), 'taffrail', undefined, color);
  const cap = thickSurface(
    (u, v) => new THREE.Vector3(lerp(-half - 0.05, half + 0.05, u), st.railY, hull.zAt(0, st.railY, st) + lerp(-0.05, t + 0.05, v)),
    new THREE.Vector3(0, 1, 0),
    0.12,
    4,
    1,
  );
  k.add(cap, k.mat(p.trimColor, { metalness: 0.45, roughness: 0.45 }), 'taffrail', undefined, p.trimColor);
}

/** Balustrades (turned posts under a rail) along the edges where the castles drop to the main deck. */
export function addBalustrades(k: PartKit) {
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
      k.add(cylinderBetween(top(x0), top(x1), r(0.09), r(0.09), 8), trim, 'balustrade', undefined, p.trimColor);
      const n = Math.max(2, Math.round(Math.abs(x1 - x0) / 0.42));
      for (let i = 0; i <= n; i++) {
        const x = lerp(x0, x1, i / n);
        const bottom = new THREE.Vector3(x, st.deckY - 0.05, z);
        const mid = new THREE.Vector3(x, st.deckY + h * 0.45, z);
        // A simple turned baluster: slim, a bulge, slim again.
        k.add(cylinderBetween(bottom, mid, r(0.06), r(0.1), 8), wood, 'balustrade', undefined, p.mastColor);
        k.add(cylinderBetween(mid, top(x), r(0.1), r(0.05), 8), wood, 'balustrade', undefined, p.mastColor);
      }
    }
  }
}

// ------------------------------------------------------------------ stern carvings

export function addOrnateStern(k: PartKit) {
  const { p, hull, minT } = k;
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
    k.add(tube(pts, r(0.11), 8), trim, 'stern-moulding', undefined, p.trimColor);
  }

  // Corner columns that follow the transom's lean.
  const yBottom = st.sheerY - 0.7;
  const yTop = st.railY - 0.05;
  for (const sx of [-1, 1]) {
    const col = sampleCurve((t) => {
      const y = lerp(yBottom, yTop, t);
      return new THREE.Vector3(sx * X(Math.min(y, st.deckY)), y, Z(y) - 0.05);
    }, 10);
    k.add(tube(col, r(0.16), 10), trim, 'stern-column', undefined, p.trimColor);
    const capPos = col[col.length - 1];
    k.add(new THREE.SphereGeometry(r(0.24), 12, 10).translate(capPos.x, capPos.y + 0.12, capPos.z), trim, 'stern-column', undefined, p.trimColor);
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
    k.add(tube(pts, pts.map((_, i) => r(0.13 * s - 0.06 * s * (i / n))), 10), trim, 'stern-crest', undefined, p.trimColor);
  }
  const finialBase = new THREE.Vector3(0, st.railY - 0.1, zc);
  const finialTop = finialBase.clone().add(new THREE.Vector3(0, 1.5 * s, 0));
  k.add(cylinderBetween(finialBase, finialTop, r(0.12 * s), r(0.08 * s), 10), trim, 'stern-crest', undefined, p.trimColor);
  k.add(new THREE.SphereGeometry(r(0.22 * s), 12, 10).translate(finialTop.x, finialTop.y, finialTop.z), trim, 'stern-crest', undefined, p.trimColor);
}

// ------------------------------------------------------------------ deck clutter

interface Spot {
  x: number;
  z: number;
  r: number;
}

/**
 * Barrels, crates, rope coils and cannonball piles, pushed up against the
 * bulwarks and kept clear of masts, hatches and the steps between decks.
 */
export function addDeckClutter(k: PartKit, keepClear: { t: number; radius: number }[]) {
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
    if (keepClear.some((c) => Math.abs(c.t - t) * L < c.radius + size)) continue;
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
      k.add(g, wood, 'barrel', undefined, '#8a5a2b');
      for (const hv of [0.17, 0.83]) {
        const hr = size * (0.84 + 0.16 * Math.sin(Math.PI * hv));
        const hoop = new THREE.TorusGeometry(hr, Math.max(0.035, minT / 2), 6, 20);
        hoop.rotateX(Math.PI / 2).translate(0, hv * h, 0).applyMatrix4(rot).translate(x, y - 0.02, z);
        k.add(hoop, iron, 'barrel-hoop', undefined, '#3a3a3a');
      }
    } else if (kind === 'crate') {
      const s = size * 1.6;
      const rot = new THREE.Matrix4().makeRotationY(rng() * 0.6 - 0.3 + tilt(0.3));
      const g = new THREE.BoxGeometry(s, s, s).translate(0, s / 2, 0).applyMatrix4(rot).translate(x, y, z);
      k.add(g, crateMat, 'crate', undefined, '#a07a4a');
      // Battens on the edges.
      const e = Math.max(0.07, minT);
      for (const [ex, ez] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const batten = new THREE.BoxGeometry(e * 1.4, s + 0.02, e * 1.4)
          .translate((ex * s) / 2, s / 2, (ez * s) / 2)
          .applyMatrix4(rot)
          .translate(x, y, z);
        k.add(batten, crateEdge, 'crate', undefined, '#6e4f2c');
      }
    } else if (kind === 'coil') {
      const tr = Math.max(0.07, minT / 2);
      const turns = 3;
      const pts = sampleCurve((t) => {
        const a = t * turns * Math.PI * 2;
        const rr = lerp(0.14, size, t);
        return new THREE.Vector3(x + rr * Math.cos(a), y + tr * 0.9, z + rr * Math.sin(a));
      }, 60);
      k.add(tube(pts, tr, 8), rope, 'rope-coil', undefined, '#c2a46e');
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
            k.add(new THREE.SphereGeometry(br, 10, 8).translate(bx, by, bz), balls, 'cannonballs', undefined, p.cannonColor);
          }
        }
      });
    }
  }
}

// ------------------------------------------------------------------ anchor

export function addAnchor(k: PartKit) {
  const { p, hull, minT } = k;
  const t = 0.84;
  const st = hull.station(t);
  const A = THREE.MathUtils.clamp(p.beam * 0.32, 1.4, 4);
  const yTop = st.railY - 0.5;
  const yCrown = yTop - A;
  // A waterline model is cut flat at y = 0; an anchor dangling below that can't be printed.
  if (p.waterlineModel && yCrown < 0.1) return;
  const xs = Math.max(hull.xAt(t, yTop, st), hull.xAt(t, yCrown, st)) + 0.35 * (A / 2);
  const z = hull.deckZ(t, st);
  const iron = k.mat(p.cannonColor, { metalness: 0.6, roughness: 0.45 });
  const r = (v: number) => Math.max(v, minT / 2);
  const add = (g: THREE.BufferGeometry, name = 'anchor') => k.add(g, iron, name, undefined, p.cannonColor);

  const top = new THREE.Vector3(xs, yTop, z);
  const crown = new THREE.Vector3(xs, yCrown, z);
  add(cylinderBetween(crown, top, r(0.07 * A), r(0.055 * A), 10));
  // Arms: an arc through the crown.
  const R = A * 0.4;
  const center = crown.clone().add(new THREE.Vector3(0, R, 0));
  const arc = sampleCurve((s) => {
    const th = lerp(Math.PI + 0.45, 2 * Math.PI - 0.45, s);
    return center.clone().add(new THREE.Vector3(0, R * Math.sin(th), R * Math.cos(th)));
  }, 20);
  add(tube(arc, r(0.06 * A), 10));
  for (const end of [arc[0], arc[arc.length - 1]]) {
    const dir = end.clone().sub(center).normalize();
    const tip = end.clone().addScaledVector(dir, -0.05 * A).add(new THREE.Vector3(0, 0.22 * A, 0));
    add(cylinderBetween(end.clone().add(new THREE.Vector3(0, -0.06 * A, 0)), tip, r(0.13 * A), r(0.02), 4), 'anchor-fluke');
  }
  // Stock (crossbar) near the top, and the ring.
  const stockY = yTop - 0.12 * A;
  add(cylinderBetween(new THREE.Vector3(xs - 0.3 * A, stockY, z), new THREE.Vector3(xs + 0.45 * A, stockY, z), r(0.05 * A), r(0.05 * A), 8));
  const ringR = 0.12 * A;
  add(new THREE.TorusGeometry(ringR, r(0.025 * A), 8, 18).rotateY(Math.PI / 2).translate(xs, yTop + ringR, z), 'anchor-ring');

  // Cathead: a beam out over the side, and the rope the anchor hangs from.
  const catBase = new THREE.Vector3(hull.innerHalfWidth(t, st) - 0.2, st.railY - 0.15, z);
  const catEnd = new THREE.Vector3(xs + 0.1, st.railY - 0.05, z);
  k.add(cylinderBetween(catBase, catEnd, r(0.16), r(0.14), 8), k.mat(p.mastColor), 'cathead', undefined, p.mastColor);
  k.add(
    cylinderBetween(new THREE.Vector3(xs, yTop + ringR * 1.6, z), catEnd.clone().add(new THREE.Vector3(0, -0.1, 0)), r(0.04), r(0.04), 6),
    k.mat('#c2a46e', { roughness: 1 }),
    'anchor-rope',
    undefined,
    '#c2a46e',
  );
}
