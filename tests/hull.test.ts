import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_PARAMS, type ShipParams } from '../src/params/shipParams';
import { PRESETS, applyPreset, randomParams } from '../src/params/presets';
import { HullShape } from '../src/ship/hull';
import { isWatertight, thickSurface } from '../src/ship/geometry';

/** Signed volume of a closed mesh; positive means normals point outward. */
function signedVolume(geom: THREE.BufferGeometry): number {
  const pos = geom.getAttribute('position');
  const idx = geom.getIndex()!;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(pos, idx.getX(i));
    b.fromBufferAttribute(pos, idx.getX(i + 1));
    c.fromBufferAttribute(pos, idx.getX(i + 2));
    v += a.dot(b.clone().cross(c)) / 6;
  }
  return v;
}

const variants: [string, ShipParams][] = [
  ['default', DEFAULT_PARAMS],
  ['waterline', { ...DEFAULT_PARAMS, waterlineModel: true }],
  ['no castles', { ...DEFAULT_PARAMS, sternCastle: false, forecastle: false }],
  ['extreme', { ...DEFAULT_PARAMS, keelRocker: 1, bowSharpness: 1, sternFullness: 0, sheer: 4, tumblehome: 0.3, bowRake: 8 }],
  ...PRESETS.map((p): [string, ShipParams] => [p.name, applyPreset(p, DEFAULT_PARAMS)]),
];

describe('hull', () => {
  it.each(variants)('%s hull is a closed, outward-facing solid', (_, params) => {
    const { geometry, regions } = new HullShape(params, 0.25).buildSolid();
    expect(regions.length).toBe(geometry.getIndex()!.count / 3);
    expect(isWatertight(geometry)).toEqual({ ok: true, badEdges: 0 });
    expect(signedVolume(geometry)).toBeGreaterThan(0);
  });

  it('stays watertight for random ships', () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 25; i++) {
      const p = randomParams(DEFAULT_PARAMS, rnd);
      const { geometry } = new HullShape(p, 0.25).buildSolid();
      expect(isWatertight(geometry).ok, JSON.stringify(p)).toBe(true);
      expect(signedVolume(geometry)).toBeGreaterThan(0);
    }
  });

  it('waterline model has a flat bottom at y = 0', () => {
    const { geometry } = new HullShape({ ...DEFAULT_PARAMS, waterlineModel: true }, 0.25).buildSolid();
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.min.y).toBeCloseTo(0, 5);
  });

  it('the hull fits the requested length and beam', () => {
    const p = { ...DEFAULT_PARAMS, bowRake: 0, sternRake: 0 };
    const { geometry } = new HullShape(p, 0.25).buildSolid();
    geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new THREE.Vector3());
    expect(size.z).toBeCloseTo(p.length, 1);
    expect(size.x).toBeLessThanOrEqual(p.beam + 1e-6);
    expect(size.x).toBeGreaterThan(p.beam * 0.8);
  });
});

describe('thickSurface', () => {
  it('produces a closed, outward-facing solid from a curved sheet', () => {
    const g = thickSurface(
      (u, v) => new THREE.Vector3(u * 4 - 2, v * 3, Math.sin(Math.PI * u) * 0.5),
      new THREE.Vector3(0, 0, 1),
      0.1,
      8,
      6,
    );
    expect(isWatertight(g).ok).toBe(true);
    expect(signedVolume(g)).toBeGreaterThan(0);
    expect(signedVolume(g)).toBeCloseTo(4 * 3 * 0.1, 1);
  });

  it('works whichever way the offset direction points', () => {
    const fn = (u: number, v: number) => new THREE.Vector3(0, v, -u);
    for (const dir of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0)]) {
      const g = thickSurface(fn, dir, 0.2, 4, 4);
      expect(isWatertight(g).ok).toBe(true);
      expect(signedVolume(g)).toBeGreaterThan(0);
    }
  });
});

describe('tube', () => {
  it('is a closed, outward-facing solid even along a curling path', async () => {
    const { tube, sampleCurve } = await import('../src/ship/geometry');
    const pts = sampleCurve((s) => new THREE.Vector3(Math.cos(s * 9) * (2 - s), s * 3, Math.sin(s * 9) * (2 - s)), 40);
    const g = tube(pts, pts.map((_, i) => 0.3 - i * 0.004), 10);
    expect(isWatertight(g).ok).toBe(true);
    expect(signedVolume(g)).toBeGreaterThan(0);
  });
});
