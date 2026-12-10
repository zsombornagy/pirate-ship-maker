import * as THREE from 'three';
import { lerp } from '../../math';
import type { BuildContext } from '../context';
import { boxAt, cylinderBetween, sampleCurve, thickSurface, tube } from '../geometry';

const darken = (hex: string, f: number) => `#${new THREE.Color(hex).multiplyScalar(f).getHexString()}`;

/** Raised planking bands framing the gun stripe. */
export function addWales(k: BuildContext) {
  const { p, hull, minT } = k;
  if (!p.wales) return;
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
      k.add(g, m, 'wale', { printColor: color });
    }
  }
}

/** Gun ports with their lids open and a cannon run out of each, both sides. */
export function addCannons(k: BuildContext) {
  const { p, hull, minT } = k;
  if (p.cannonsPerSide === 0) return;
  const dark = k.mat('#140d08');
  const n = p.cannonsPerSide;
  const cs = p.cannonSize;
  const iron = k.mat(p.cannonColor, { metalness: 0.6, roughness: 0.4 });
  const portMat = k.mat(p.gunportColor);
  const t0 = 0.22, t1 = 0.78;
  const jitter = k.wobbler('cannons');
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : lerp(t0, t1, i / (n - 1));
    const st = hull.station(t);
    const y = st.sheerY - hull.stripe.offset - hull.stripe.width / 2;
    const x = hull.xAt(t, y, st);
    const z = hull.zAt(t, y, st);
    const portSize = 0.62 * cs;
    const r = Math.max(0.17 * cs, minT * 0.6);
    for (const side of [1, -1]) {
      const ps = portSize * (1 + jitter(0.15));
      const py = y + jitter(0.06);
      // Coloured frame, dark opening, and a lid hinged open above the port.
      k.add(boxAt(new THREE.Vector3(side * (x - 0.08), py, z), 0.22, ps * 1.3, ps * 1.3), portMat, 'gunport-frame', { printColor: p.gunportColor });
      k.add(boxAt(new THREE.Vector3(side * (x - 0.05), py, z), 0.3, ps, ps), dark, 'gunport', { printColor: '#140d08' });
      const lidT = Math.max(0.1, minT);
      // The lid hangs from a hinge at the top of the port and swings outward.
      const lid = new THREE.BoxGeometry(lidT, ps * 1.25, ps * 1.25)
        .translate((side * lidT) / 2, (-ps * 1.25) / 2, 0)
        .rotateZ(side * (1.95 + jitter(0.2)))
        .translate(side * (x + 0.02), py + ps * 0.65, z);
      k.add(lid, portMat, 'gunport-lid', { printColor: p.gunportColor });
      // Each barrel aims a little differently when the wobble is up.
      const breech = new THREE.Vector3(side * (x - 0.4), y, z);
      const aim = new THREE.Vector3(side, jitter(0.12), jitter(0.18)).normalize();
      const muzzle = breech.clone().addScaledVector(aim, 1.0 * cs + 0.4);
      k.add(cylinderBetween(breech, muzzle, r * 1.15, r, 10), iron, 'cannon');
      const ringStart = muzzle.clone().addScaledVector(aim, -0.15 * cs);
      k.add(cylinderBetween(ringStart, muzzle, r * 1.3, r * 1.3, 10), iron, 'cannon');
    }
  }
}

export function addAnchor(k: BuildContext) {
  const { p, hull, minT } = k;
  if (!p.anchor) return;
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
  const add = (g: THREE.BufferGeometry, name = 'anchor') => k.add(g, iron, name, { printColor: p.cannonColor });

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
  k.add(cylinderBetween(catBase, catEnd, r(0.16), r(0.14), 8), k.mat(p.mastColor), 'cathead', { printColor: p.mastColor });
  k.add(
    cylinderBetween(new THREE.Vector3(xs, yTop + ringR * 1.6, z), catEnd.clone().add(new THREE.Vector3(0, -0.1, 0)), r(0.04), r(0.04), 6),
    k.mat('#c2a46e', { roughness: 1 }),
    'anchor-rope',
    { printColor: '#c2a46e' },
  );
}
