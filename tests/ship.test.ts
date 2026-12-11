import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { unzipSync, strFromU8 } from 'fflate';
import { DEFAULT_PARAMS } from '../src/params/shipParams';
import { buildShip } from '../src/ship/buildShip';
import { collectPrintModel } from '../src/print/printModel';
import { toBinarySTL } from '../src/print/stl';
import { to3MF } from '../src/print/threemf';

describe('buildShip', () => {
  it('builds the default ship with all modules', () => {
    const ship = buildShip(DEFAULT_PARAMS);
    const names = new Set<string>();
    ship.group.traverse((o) => names.add(o.name));
    for (const n of ['hull', 'mast', 'sail', 'yard', 'cannon', 'flag', 'jib', 'bowsprit', 'crows-nest', 'rudder', 'window', 'lantern', 'rigging', 'wale', 'figurehead', 'stern-crest', 'stern-column', 'anchor', 'cathead']) {
      expect(names, n).toContain(n);
    }
    ship.dispose();
  });

  it('respects module toggles', () => {
    const ship = buildShip({
      ...DEFAULT_PARAMS,
      mastCount: 0, cannonsPerSide: 0, flag: false, bowsprit: false, lanterns: false,
      wales: false, figurehead: 'none', ornateStern: false, deckClutter: 0, anchor: false,
    });
    const names = new Set<string>();
    ship.group.traverse((o) => names.add(o.name));
    for (const n of ['mast', 'sail', 'cannon', 'flag', 'bowsprit', 'lantern', 'rigging', 'wale', 'figurehead', 'stern-crest', 'anchor', 'barrel', 'crate', 'rope-coil']) {
      expect(names, n).not.toContain(n);
    }
    ship.dispose();
  });

  it('places deck clutter when asked', () => {
    const ship = buildShip({ ...DEFAULT_PARAMS, deckClutter: 1 });
    const names: string[] = [];
    ship.group.traverse((o) => names.push(o.name));
    const clutter = names.filter((n) => ['barrel', 'crate', 'rope-coil', 'cannonballs'].includes(n));
    expect(clutter.length).toBeGreaterThan(10);
    ship.dispose();
  });

  it('is deterministic: same seed, same ship; different seed, different wobble', () => {
    const fingerprint = (seed: number) => {
      const ship = buildShip({ ...DEFAULT_PARAMS, wobble: 1, seed, deckClutter: 1 });
      const box = new THREE.Box3().setFromObject(ship.group);
      let sum = 0;
      ship.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) sum += m.geometry.getAttribute('position').count;
      });
      ship.dispose();
      return `${box.min.toArray().map((v) => v.toFixed(5))}|${box.max.toArray().map((v) => v.toFixed(5))}|${sum}`;
    };
    expect(fingerprint(3)).toBe(fingerprint(3));
    expect(fingerprint(3)).not.toBe(fingerprint(4));
  });

  it.each([
    ['default', { stand: true }],
    ['scroll figurehead and max wobble', { figurehead: 'scroll', wobble: 1, deckClutter: 1 }],
    ['skull figurehead', { figurehead: 'skull', wobble: 0.8, seed: 99 }],
    ['kraken figurehead', { figurehead: 'kraken', wobble: 1 }],
    ['serpent figurehead', { figurehead: 'serpent', wobble: 1 }],
    ['kraken on a tiny waterline print', { figurehead: 'kraken', waterlineModel: true, printLength: 60 }],
    ['waterline model', { waterlineModel: true, wobble: 0.6 }],
  ] as const)('every printable mesh is closed and outward-facing: %s', (_, patch) => {
    const ship = buildShip({ ...DEFAULT_PARAMS, ...patch });
    ship.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Weld by position, then check every edge is shared by exactly two faces.
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      const pos = g.getAttribute('position');
      const f = (n: number) => (Math.abs(n) < 5e-5 ? 0 : n).toFixed(4);
      const key = (i: number) => `${f(pos.getX(i))},${f(pos.getY(i))},${f(pos.getZ(i))}`;
      const edges = new Map<string, number>();
      for (let i = 0; i < pos.count; i += 3) {
        const k = [key(i), key(i + 1), key(i + 2)];
        if (k[0] === k[1] || k[1] === k[2] || k[0] === k[2]) continue; // degenerate
        for (let e = 0; e < 3; e++) {
          const ek = [k[e], k[(e + 1) % 3]].sort().join('|');
          edges.set(ek, (edges.get(ek) ?? 0) + 1);
        }
      }
      const open = [...edges.values()].filter((n) => n % 2 !== 0).length;
      expect(open, mesh.name).toBe(0);
      // Positive signed volume = normals point outward.
      let vol = 0;
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (let i = 0; i < pos.count; i += 3) {
        a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
        vol += a.dot(b.cross(c)) / 6;
      }
      expect(vol, `${mesh.name} volume`).toBeGreaterThan(0);
    });
    ship.dispose();
  });
});

describe('exports', () => {
  const ship = buildShip(DEFAULT_PARAMS);
  const model = collectPrintModel(ship.group, { lengthMm: 200 });

  it('scales the model to the requested print length, resting on z = 0', () => {
    expect(model.size.y).toBeCloseTo(200, 3);
    let minZ = Infinity;
    for (const part of model.parts) for (let i = 2; i < part.positions.length; i += 3) minZ = Math.min(minZ, part.positions[i]);
    expect(minZ).toBeCloseTo(0, 4);
  });

  it('leaves rigging lines out of the print', () => {
    expect(model.parts.some((p) => p.name === 'rigging')).toBe(false);
  });

  it('writes a binary STL with the right size', () => {
    const buf = toBinarySTL(model);
    const view = new DataView(buf);
    expect(view.getUint32(80, true)).toBe(model.triangles);
    expect(buf.byteLength).toBe(84 + 50 * model.triangles);
  });

  it('writes a valid 3MF package with colours', () => {
    const files = unzipSync(to3MF(model));
    expect(Object.keys(files).sort()).toEqual(['3D/3dmodel.model', '[Content_Types].xml', '_rels/.rels']);
    const xml = strFromU8(files['3D/3dmodel.model']);
    expect(xml).toContain('unit="millimeter"');
    expect(xml).toContain(`displaycolor="${DEFAULT_PARAMS.sailColor.toUpperCase()}FF"`);
    expect(xml).toContain('<components>');
    // Every triangle references existing vertices.
    for (const obj of xml.match(/<object id="\d+" type="model" pid[^]*?<\/object>/g)!) {
      const verts = (obj.match(/<vertex /g) ?? []).length;
      for (const m of obj.matchAll(/v[123]="(\d+)"/g)) expect(Number(m[1])).toBeLessThan(verts);
    }
  });
});

describe('placement', () => {
  const worldVerts = (mesh: THREE.Mesh) => {
    mesh.updateWorldMatrix(true, false);
    const pos = mesh.geometry.getAttribute('position');
    return Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
  };

  it.each([
    ['kraken', {}],
    ['serpent', {}],
    ['scroll', {}],
    ['skull', {}],
    ['kraken', { beam: 14, bowRake: 8, forecastle: true, forecastleHeight: 3.5 }],
    ['kraken', { beam: 4, bowRake: 0, sheer: 0 }],
    ['serpent', { beam: 14, bowRake: 8, forecastle: true, forecastleHeight: 3.5 }],
    ['scroll', { beam: 4, bowRake: 0, sheer: 0 }],
    ['skull', { wobble: 1, seed: 5, length: 50 }],
    ['kraken', { wobble: 1, seed: 5, length: 50, printLength: 80 }],
  ] as const)('%s figurehead stays outside the hull (%o)', (figurehead, patch) => {
    const ship = buildShip({ ...DEFAULT_PARAMS, ...patch, figurehead });
    const st = ship.hull.station(1);
    const meshes: THREE.Mesh[] = [];
    ship.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && (o.name === 'figurehead' || o.name === 'figurehead-eye')) meshes.push(o as THREE.Mesh);
    });
    expect(meshes.length).toBeGreaterThan(0);
    const hull = ship.hull;
    /** Half the hull's width where the bow passes (y, z), or -1 if the hull isn't there. */
    const halfWidth = (y: number, z: number) => {
      let lo = 0.5, hi = 1;
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        const s = hull.station(mid);
        if (hull.zAt(mid, THREE.MathUtils.clamp(y, s.keelY, s.railY), s) < z) lo = mid;
        else hi = mid;
      }
      const s = hull.station(lo);
      return y < s.keelY || y > s.railY ? -1 : hull.xAt(lo, y, s);
    };
    let inside = 0;
    for (const mesh of meshes) {
      const verts = worldVerts(mesh);
      for (let i = 0; i < verts.length; i += 3) {
        const v = verts[i];
        if (v.y > st.railY || v.y < st.keelY) continue; // no hull above the rail or below the keel
        // Behind the stem, and closer in than the planking there = cutting into the bow.
        if (v.z < hull.zAt(1, v.y, st) - 0.02 && Math.abs(v.x) < halfWidth(v.y, v.z) - 0.02) inside++;
      }
    }
    expect(inside).toBe(0);
    ship.dispose();
  });

  it.each([
    ['castle', {}],
    ['no castle', { sternCastle: false }],
    ['wobbly', { wobble: 1, seed: 42 }],
  ] as const)('lanterns stand on the rail, not in mid-air (%s)', (_, patch) => {
    const ship = buildShip({ ...DEFAULT_PARAMS, ...patch, lanterns: true });
    const posts: THREE.Mesh[] = [];
    ship.group.traverse((o) => {
      if (o.name === 'lantern-post') posts.push(o as THREE.Mesh);
    });
    expect(posts.length).toBe(2);
    for (const post of posts) {
      const box = new THREE.Box3().setFromObject(post);
      const footX = (box.min.x + box.max.x) / 2;
      const footZ = box.min.z;
      const L = ship.hull.p.length;
      const t = (footZ + L / 2) / L;
      const st = ship.hull.station(Math.min(1, Math.max(0, t)));
      const inner = ship.hull.innerHalfWidth(st.t, st);
      const outer = ship.hull.xAt(st.t, st.deckY, st);
      // Foot is inside the rail: between the inner and outer bulwark faces, below the rail top.
      expect(Math.abs(footX)).toBeGreaterThan(inner - 0.05);
      expect(Math.abs(footX)).toBeLessThan(outer + 0.05);
      expect(box.min.y).toBeLessThan(st.railY);
      expect(box.min.y).toBeGreaterThan(st.deckY);
    }
    ship.dispose();
  });
});
