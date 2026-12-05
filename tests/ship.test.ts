import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { unzipSync, strFromU8 } from 'fflate';
import { DEFAULT_PARAMS } from '../src/params';
import { buildShip } from '../src/ship/buildShip';
import { collectPrintModel } from '../src/export/collect';
import { toBinarySTL } from '../src/export/stl';
import { to3MF } from '../src/export/threemf';

describe('buildShip', () => {
  it('builds the default ship with all modules', () => {
    const ship = buildShip(DEFAULT_PARAMS);
    const names = new Set<string>();
    ship.group.traverse((o) => names.add(o.name));
    for (const n of ['hull', 'mast', 'sail', 'yard', 'cannon', 'flag', 'jib', 'bowsprit', 'crows-nest', 'rudder', 'window', 'lantern', 'rigging']) {
      expect(names, n).toContain(n);
    }
    ship.dispose();
  });

  it('respects module toggles', () => {
    const ship = buildShip({ ...DEFAULT_PARAMS, mastCount: 0, cannonsPerSide: 0, flag: false, bowsprit: false, lanterns: false });
    const names = new Set<string>();
    ship.group.traverse((o) => names.add(o.name));
    for (const n of ['mast', 'sail', 'cannon', 'flag', 'bowsprit', 'lantern', 'rigging']) expect(names, n).not.toContain(n);
    ship.dispose();
  });

  it('every printable mesh is closed', () => {
    const ship = buildShip({ ...DEFAULT_PARAMS, stand: true });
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
    });
    ship.dispose();
  });
});

describe('exports', () => {
  const ship = buildShip(DEFAULT_PARAMS);
  const model = collectPrintModel(ship.group, 200);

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
