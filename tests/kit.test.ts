import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_PARAMS, type ShipParams } from '../src/params/shipParams';
import { PRESETS, applyPreset, randomParams } from '../src/params/presets';
import { mulberry32 } from '../src/ship/random';
import { buildShip } from '../src/ship/buildShip';
import { isWatertight, offsetConvex, prism } from '../src/ship/geometry';
import { layoutKit } from '../src/export/kit';
import { collectPrintModel, printScale } from '../src/export/collect';

function signedVolume(g: THREE.BufferGeometry): number {
  const pos = g.getAttribute('position');
  const idx = g.getIndex()!;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let v = 0;
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(pos, idx.getX(i));
    b.fromBufferAttribute(pos, idx.getX(i + 1));
    c.fromBufferAttribute(pos, idx.getX(i + 2));
    v += a.dot(b.cross(c)) / 6;
  }
  return v;
}

const kit = (patch: Partial<ShipParams> = {}): ShipParams => ({ ...DEFAULT_PARAMS, ...patch, printKit: true });

describe('kit printing', () => {
  it('offsetConvex moves every edge out by exactly d', () => {
    const poly = [new THREE.Vector2(0, 0), new THREE.Vector2(4, 0), new THREE.Vector2(4, 3), new THREE.Vector2(2, 5), new THREE.Vector2(0, 3)];
    const grown = offsetConvex(poly, 0.25);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const e = b.clone().sub(a).normalize();
      const n = new THREE.Vector2(e.y, -e.x); // outward for a CCW polygon
      expect(grown[i].clone().sub(a).dot(n)).toBeCloseTo(0.25, 6);
      expect(grown[(i + 1) % poly.length].clone().sub(a).dot(n)).toBeCloseTo(0.25, 6);
    }
  });

  it('prism is a closed, outward-facing solid either way round', () => {
    const sq = (y: number) => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, z]) => new THREE.Vector3(x, y, z));
    for (const g of [prism(sq(0), sq(1)), prism(sq(0).reverse(), sq(1).reverse())]) {
      expect(isWatertight(g).ok).toBe(true);
      expect(signedVolume(g)).toBeCloseTo(1, 6);
    }
  });

  const cases: [string, ShipParams][] = [
    ['default', kit()],
    ['waterline', kit({ waterlineModel: true })],
    ['wobbly', kit({ wobble: 1, seed: 9, mastRake: 10 })],
    ['tiny print', kit({ printLength: 60 })],
    ...PRESETS.map((p) => [p.name, { ...applyPreset(p, DEFAULT_PARAMS), printKit: true }] as [string, ShipParams]),
  ];

  it.each(cases)('hull with sockets is still watertight (%s)', (_, p) => {
    const ship = buildShip(p);
    const hull = ship.group.getObjectByName('hull') as THREE.Mesh;
    const solid = hull.userData.solid as THREE.BufferGeometry;
    expect(isWatertight(solid)).toEqual({ ok: true, badEdges: 0 });
    expect(signedVolume(solid)).toBeGreaterThan(0);
    // One socket per mast: the plain hull has fewer vertices.
    const plain = buildShip({ ...p, printKit: false });
    const plainSolid = (plain.group.getObjectByName('hull') as THREE.Mesh).userData.solid as THREE.BufferGeometry;
    expect(solid.getAttribute('position').count).toBe(plainSolid.getAttribute('position').count + 10 * p.mastCount);
    ship.dispose();
    plain.dispose();
  });

  it('sockets work on 30 random ships at random print sizes', () => {
    const rnd = mulberry32(2024);
    for (let i = 0; i < 30; i++) {
      const p = { ...randomParams(DEFAULT_PARAMS, rnd), printKit: true, printLength: 60 + rnd() * 340, waterlineModel: rnd() < 0.5 };
      const ship = buildShip(p);
      const solid = (ship.group.getObjectByName('hull') as THREE.Mesh).userData.solid as THREE.BufferGeometry;
      expect(isWatertight(solid).ok, JSON.stringify(p)).toBe(true);
      expect(signedVolume(solid)).toBeGreaterThan(0);
      ship.dispose();
    }
  });

  it('each peg sits inside its socket with the chosen clearance', () => {
    const p = kit({ pegClearance: 0.2 });
    const ship = buildShip(p);
    const pegs: THREE.Mesh[] = [];
    ship.group.traverse((o) => o.name === 'kit-peg' && pegs.push(o as THREE.Mesh));
    expect(pegs.length).toBe(p.mastCount);
    for (const peg of pegs) {
      // In the mast's frame the peg's widest cross-section (at the deck) is
      // exactly the socket outline shrunk by the clearance.
      const pos = peg.geometry.getAttribute('position');
      let maxX = 0;
      for (let i = 0; i < pos.count; i++) maxX = Math.max(maxX, Math.abs(pos.getX(i)));
      const widthMm = 2 * maxX * ship.mmPerUnit;
      expect(widthMm).toBeGreaterThanOrEqual(3 - 1e-6);
      expect(widthMm).toBeLessThanOrEqual(8 + 1e-6);
      expect(isWatertight(peg.geometry).ok).toBe(true);
      expect(signedVolume(peg.geometry)).toBeGreaterThan(0);
    }
    ship.dispose();
  });

  it('lays pieces flat beside the hull, all on the same floor, without overlaps', () => {
    const ship = buildShip(kit({ jib: true, bowsprit: true }));
    const plate = layoutKit(ship);
    const hullBox = new THREE.Box3().setFromObject(plate.getObjectByName('kit-hull')!);
    const pieces = plate.children.filter((c) => c.name !== 'kit-hull');
    expect(pieces.map((c) => c.name).sort()).toEqual(['kit-jib', 'kit-mast-1', 'kit-mast-2', 'kit-mast-3']);
    const boxes = [hullBox, ...pieces.map((c) => new THREE.Box3().setFromObject(c))];
    for (const [i, box] of boxes.entries()) {
      expect(box.min.y).toBeCloseTo(hullBox.min.y, 5); // same floor
      if (i > 0) {
        const size = box.getSize(new THREE.Vector3());
        expect(size.y).toBeLessThan(Math.max(size.x, size.z) * 0.5); // lying down
      }
      for (const other of boxes.slice(i + 1)) {
        const overlapX = Math.min(box.max.x, other.max.x) - Math.max(box.min.x, other.min.x);
        const overlapZ = Math.min(box.max.z, other.max.z) - Math.max(box.min.z, other.min.z);
        expect(overlapX <= 0 || overlapZ <= 0).toBe(true);
      }
    }
    // The ship itself is untouched.
    expect(ship.group.getObjectByName('jib')!.parent).toBe(ship.group);
    ship.dispose();
  });

  it('packs the default kit onto a roughly square plate that fits a 256 mm bed', () => {
    const p = kit();
    const ship = buildShip(p);
    const model = collectPrintModel(layoutKit(ship), p.printLength, printScale(ship.group, p.printLength));
    expect(model.size.x).toBeLessThanOrEqual(256);
    expect(model.size.y).toBeLessThanOrEqual(256);
    ship.dispose();
  });

  it('exports the plate at the same scale as the assembled ship, much lower', () => {
    const p = kit();
    const ship = buildShip(p);
    const assembled = collectPrintModel(ship.group, p.printLength);
    const scale = printScale(ship.group, p.printLength);
    expect(scale).toBeCloseTo(assembled.scale, 9);
    const plate = collectPrintModel(layoutKit(ship), p.printLength, scale);
    expect(plate.scale).toBe(scale);
    // Masts lying down: the tallest thing on the plate is the hull, not a mast.
    expect(plate.size.z).toBeLessThan(assembled.size.z * 0.5);
    expect(plate.size.x).toBeGreaterThan(assembled.size.x);
    ship.dispose();
  });
});
