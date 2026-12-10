import * as THREE from 'three';
import { lerp } from '../../math';
import type { BuildContext } from '../context';
import { cylinderBetween, sampleCurve, thickSurface, tube } from '../geometry';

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

export function addFigurehead(kit: BuildContext) {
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
  const k: BuildContext = {
    ...kit,
    add: (g, m, name, opts) => {
      parts.push({ g, m, name, color: opts?.printColor ?? p.figureheadColor });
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
    for (const part of parts) kit.add(part.g.translate(0, 0, push), part.m, part.name, { printColor: part.color });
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
    kit.add(knee, kit.mat(p.hullColor), 'figurehead-mount', { printColor: p.hullColor });
  };

  if (p.figurehead === 'serpent') {
    // An S-curve that rears up in front of the bow.
    const neck = sampleCurve((t) => at(1.7 * t, 1.25 * t + 0.25 * Math.sin(2 * Math.PI * t)), 24);
    k.add(tube(neck, neck.map((_, i) => r(0.42 - 0.17 * (i / 24))), 12), gold, 'figurehead', { printColor: p.figureheadColor });
    const end = neck[neck.length - 1];
    // The head looks forward (and a little down at the waves), not along the neck.
    const dir = f.clone().addScaledVector(u, -0.15).normalize();
    const headPos = end.clone().addScaledVector(dir, 0.45 * s).addScaledVector(u, 0.1 * s);
    k.add(place(ellipsoid(0.46 * s, 0.4 * s, 0.85 * s), headPos, dir), gold, 'figurehead', { printColor: p.figureheadColor });
    // Lower jaw, slightly open.
    const jawDir = dir.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0), 0.35);
    k.add(place(ellipsoid(0.34 * s, 0.16 * s, 0.68 * s), headPos.clone().addScaledVector(u, -0.26 * s).addScaledVector(dir, 0.1 * s), jawDir), gold, 'figurehead', { printColor: p.figureheadColor });
    const side = new THREE.Vector3(1, 0, 0);
    const up = new THREE.Vector3().crossVectors(dir, side).normalize();
    for (const sx of [-1, 1]) {
      const eye = headPos.clone().addScaledVector(side, sx * 0.36 * s).addScaledVector(up, 0.17 * s).addScaledVector(dir, 0.22 * s);
      k.add(new THREE.SphereGeometry(r(0.1), 10, 8).translate(eye.x, eye.y, eye.z), dark, 'figurehead-eye', { printColor: '#140d08' });
      const hornBase = headPos.clone().addScaledVector(side, sx * 0.2 * s).addScaledVector(up, 0.22 * s).addScaledVector(dir, -0.25 * s);
      const hornTip = hornBase.clone().addScaledVector(dir, -0.6 * s).addScaledVector(up, 0.45 * s).addScaledVector(side, sx * 0.15 * s);
      k.add(cylinderBetween(hornBase, hornTip, r(0.09), Math.max(minT / 2, 0.02), 8), gold, 'figurehead', { printColor: p.figureheadColor });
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
    k.add(tube(curl, curl.map((_, i) => r(0.32 - 0.2 * (i / 48))), 12), gold, 'figurehead', { printColor: p.figureheadColor });
    // Two little leaves along the stem.
    for (const sx of [-1, 1]) {
      const leaf = sampleCurve((t) => at(0.1 + 0.7 * t, -0.25 - 0.35 * t, sx * (0.18 + 0.25 * Math.sin(Math.PI * t))), 12);
      k.add(tube(leaf, leaf.map((_, i) => r(0.14 - 0.08 * (i / 12))), 8), gold, 'figurehead', { printColor: p.figureheadColor });
    }
  } else if (p.figurehead === 'skull') {
    const c = at(0.7, 0.35);
    k.add(new THREE.SphereGeometry(0.55 * s, 18, 14).translate(c.x, c.y, c.z), gold, 'figurehead', { printColor: p.figureheadColor });
    const jaw = c.clone().addScaledVector(u, -0.48 * s).addScaledVector(f, 0.12 * s);
    k.add(place(new THREE.BoxGeometry(0.62 * s, 0.3 * s, 0.5 * s), jaw, f, u), gold, 'figurehead', { printColor: p.figureheadColor });
    for (const sx of [-1, 1]) {
      const eye = c.clone().addScaledVector(f, 0.42 * s).addScaledVector(u, 0.02 * s).add(new THREE.Vector3(sx * 0.22 * s, 0, 0));
      k.add(new THREE.SphereGeometry(0.17 * s, 12, 10).translate(eye.x, eye.y, eye.z), dark, 'figurehead-eye', { printColor: '#140d08' });
    }
    // Crossbones behind the skull.
    const back = c.clone().addScaledVector(f, -0.15 * s);
    const xAxis = new THREE.Vector3(1, 0, 0);
    for (const sy of [-1, 1]) {
      const a = back.clone().addScaledVector(xAxis, -1.1 * s).addScaledVector(u, -0.85 * sy * s);
      const b = back.clone().addScaledVector(xAxis, 1.1 * s).addScaledVector(u, 0.85 * sy * s);
      k.add(cylinderBetween(a, b, r(0.11), r(0.11), 10), gold, 'figurehead', { printColor: p.figureheadColor });
      for (const end of [a, b]) {
        for (const o of [-1, 1]) {
          const knob = end.clone().addScaledVector(u, o * 0.12 * s);
          k.add(new THREE.SphereGeometry(r(0.15), 10, 8).translate(knob.x, knob.y, knob.z), gold, 'figurehead', { printColor: p.figureheadColor });
        }
      }
    }
  }
  finish();
}
