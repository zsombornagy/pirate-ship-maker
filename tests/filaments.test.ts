import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { DEFAULT_PARAMS, type ColorKey, type ShipParams } from '../src/params/shipParams';
import { PRESETS, applyPreset, randomParams } from '../src/params/presets';
import { mulberry32 } from '../src/ship/random';
import { buildShip } from '../src/ship/buildShip';
import { isWatertight } from '../src/ship/geometry';
import { layoutKit } from '../src/export/kit';
import { collectPrintModel, printScale, type PrintPart } from '../src/export/collect';
import { to3MF } from '../src/export/threemf';
import { filamentPalette, nearestFilament, planFilaments } from '../src/ship/filaments';
import { decodeShipLink, encodeShipLink } from '../src/params/shipFormat';

/** Weld a triangle soup the way the 3MF writer does (0.0001 mm), so watertightness can be checked. */
function weld(positions: Float32Array): THREE.BufferGeometry {
  const keys = new Map<string, number>();
  const verts: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const key = [0, 1, 2].map((k) => positions[i + k].toFixed(4).replace(/^-0\.0000$/, '0.0000')).join(',');
    let v = keys.get(key);
    if (v === undefined) {
      v = keys.size;
      keys.set(key, v);
      verts.push(positions[i], positions[i + 1], positions[i + 2]);
    }
    index.push(v);
  }
  // Triangles that collapse when welded are dropped by the writer too.
  for (let t = index.length - 3; t >= 0; t -= 3) {
    if (index[t] === index[t + 1] || index[t + 1] === index[t + 2] || index[t] === index[t + 2]) index.splice(t, 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(index);
  return g;
}

function volume(p: Float32Array): number {
  let v = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.length; i += 9) {
    a.fromArray(p, i);
    b.fromArray(p, i + 3);
    c.fromArray(p, i + 6);
    v += a.dot(b.cross(c)) / 6;
  }
  return v;
}

const hullParts = (parts: PrintPart[]) => parts.filter((p) => p.name.startsWith('hull'));

const FOUR = ['#8b5a2b', '#1f1b18', '#f1ead8', '#d4a62a'];
const withFilaments = (patch: Partial<ShipParams> = {}, colors = FOUR): ShipParams => ({
  ...DEFAULT_PARAMS,
  ...patch,
  limitFilaments: true,
  filamentCount: colors.length,
  ...Object.fromEntries(colors.map((c, i) => [`filament${i + 1}`, c])),
});

describe('printer filaments', () => {
  it('picks the perceptually closest filament', () => {
    expect(nearestFilament('#a86b38', FOUR)).toBe('#8b5a2b'); // light wood → brown
    expect(nearestFilament('#2a2a2a', FOUR)).toBe('#1f1b18'); // cannon iron → black
    expect(nearestFilament('#ece0c6', FOUR)).toBe('#f1ead8'); // sails → white
    expect(nearestFilament('#d9b25c', FOUR)).toBe('#d4a62a'); // trim → gold
  });

  it('is off by default, and only uses the first N slots', () => {
    expect(filamentPalette(DEFAULT_PARAMS)).toBeNull();
    expect(filamentPalette({ ...DEFAULT_PARAMS, limitFilaments: true, filamentCount: 2 })).toEqual([
      DEFAULT_PARAMS.filament1,
      DEFAULT_PARAMS.filament2,
    ]);
  });

  it('builds and exports the ship only in filament colours', () => {
    for (const colors of [FOUR, FOUR.slice(0, 2), ['#ffffff']]) {
      const ship = buildShip(withFilaments({}, colors));
      const model = collectPrintModel(ship.group, 200, undefined, { splitColors: true });
      const used = new Set(model.parts.flatMap((p) => p.triColors));
      for (const c of used) expect(colors).toContain(c);
      // The preview shows the same colours: every printable material is a filament.
      ship.group.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if ((o as THREE.Mesh).isMesh && o.userData.printable !== false && m && !m.vertexColors) {
          expect(colors).toContain(`#${m.color.getHexString()}`);
        }
      });
      ship.dispose();
    }
  });

  it('keeps the filament settings when a preset is picked or the ship is randomized', () => {
    const mine = withFilaments({}, ['#123456', '#abcdef']);
    for (const next of [applyPreset(PRESETS[1], mine), randomParams(mine, mulberry32(3))]) {
      expect(next.limitFilaments).toBe(true);
      expect(next.filamentCount).toBe(2);
      expect(next.filament1).toBe('#123456');
    }
  });
});

describe('filament planning', () => {
  // A palette where closest-match alone used only grey and brown.
  const MIXED = ['#ff9300', '#919191', '#00f900', '#aa7942'];

  it('spreads the ship over the filaments instead of piling it onto two', () => {
    const plan = planFilaments(withFilaments({}, MIXED))!;
    const at = (k: ColorKey) => MIXED[plan.slot[k]!];
    expect(at('hullColor')).toBe('#aa7942'); // wood stays brown
    expect(at('sailColor')).toBe('#919191'); // cream sails go to the lightest neutral
    expect(at('trimColor')).toBe('#ff9300'); // gold trim gets its own filament
    expect(new Set(Object.values(plan.slot)).size).toBeGreaterThanOrEqual(3);
    // Bright green suits nothing on a wooden ship, so it isn't forced onto anything.
    expect(Object.values(plan.slot)).not.toContain(2);
  });

  it('keeps contrast: very different colours avoid sharing a filament when another fits', () => {
    const plan = planFilaments(withFilaments({}, FOUR))!;
    const at = (k: ColorKey) => FOUR[plan.slot[k]!];
    expect(at('hullColor')).toBe('#8b5a2b');
    expect(at('sailColor')).toBe('#f1ead8');
    expect(at('cannonColor')).toBe('#1f1b18');
    expect(at('trimColor')).toBe('#d4a62a');
  });

  it('obeys filaments picked by hand, and plans the rest around them', () => {
    const plan = planFilaments(withFilaments({ filamentPicks: 'hullColor:3,flagColor:3' }, MIXED))!;
    expect(plan.slot.hullColor).toBe(2);
    expect(plan.picked.hullColor).toBe(true);
    expect(plan.picked.sailColor).toBe(false);
    // A pick beyond the number of filaments falls back to automatic.
    const fewer = planFilaments(withFilaments({ filamentPicks: 'hullColor:4' }, MIXED.slice(0, 2)))!;
    expect(fewer.slot.hullColor).toBeLessThan(2);
    expect(fewer.picked.hullColor).toBe(false);
  });

  it('builds the picked filament into the preview and the export', () => {
    const ship = buildShip(withFilaments({ filamentPicks: 'sailColor:3' }, MIXED));
    const sail = ship.group.getObjectByName('sail') as THREE.Mesh;
    expect(`#${(sail.material as THREE.MeshStandardMaterial).color.getHexString()}`).toBe('#00f900');
    const model = collectPrintModel(ship.group, 200, undefined, { splitColors: true });
    expect(model.parts.find((part) => part.name === 'sail')!.triColors[0]).toBe('#00f900');
    ship.dispose();
  });

  it('previews flat: no textures, no shine, one shade per filament on the hull', () => {
    const ship = buildShip(withFilaments());
    ship.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!(o as THREE.Mesh).isMesh || !m?.isMeshStandardMaterial) return;
      expect(m.map).toBeNull();
      expect(m.metalness).toBe(0);
      expect(m.emissive.getHex()).toBe(0);
    });
    const hull = (ship.group.getObjectByName('hull') as THREE.Mesh).geometry;
    expect(Array.from(hull.getAttribute('color').array)).toEqual(Array.from(hull.getAttribute('baseColor').array));
    ship.dispose();
  });

  it('keeps hand-picked filaments in share links and drops junk', () => {
    const p = withFilaments({ filamentPicks: 'hullColor:2,sailColor:3' });
    expect(decodeShipLink(encodeShipLink(p))!.filamentPicks).toBe('hullColor:2,sailColor:3');
    const junk = decodeShipLink(encodeShipLink({ ...p, filamentPicks: 'hullColor:9,length:2,sailColor:1,<b>:2' }))!;
    expect(junk.filamentPicks).toBe('sailColor:1');
  });

  it('starts fresh on a new ship', () => {
    const p = withFilaments({ filamentPicks: 'hullColor:2' });
    expect(randomParams(p, mulberry32(1)).filamentPicks).toBe('');
    expect(applyPreset(PRESETS[2], p).filamentPicks).toBe('');
  });
});

describe('splitting the hull by colour', () => {
  const cases: [string, ShipParams][] = [
    ['default', DEFAULT_PARAMS],
    ['waterline', { ...DEFAULT_PARAMS, waterlineModel: true }],
    ['kit sockets', { ...DEFAULT_PARAMS, printKit: true }],
    ['thin walls', { ...DEFAULT_PARAMS, minThickness: 0.6 }],
    ['two filaments', withFilaments({}, FOUR.slice(0, 2))],
    ...PRESETS.map((pr): [string, ShipParams] => [pr.name, applyPreset(pr, DEFAULT_PARAMS)]),
  ];

  for (const [name, p] of cases) {
    it(`gives one closed, single-colour solid per colour (${name})`, () => {
      const ship = buildShip(p);
      const whole = hullParts(collectPrintModel(ship.group, 200).parts);
      const split = hullParts(collectPrintModel(ship.group, 200, undefined, { splitColors: true }).parts);
      const colors = new Set(whole.flatMap((part) => part.triColors));
      expect(split.length).toBe(colors.size);
      let total = 0;
      for (const part of split) {
        expect(part.multiColor).toBe(false);
        expect(isWatertight(weld(part.positions)).badEdges, part.name).toBe(0);
        const v = volume(part.positions);
        expect(v, part.name).toBeGreaterThan(0); // not inside-out
        total += v;
      }
      // The parts fill the hull exactly: no gaps, no overlaps.
      const wholeVolume = whole.reduce((s, part) => s + volume(part.positions), 0);
      expect(total).toBeCloseTo(wholeVolume, 0);
      ship.dispose();
    });
  }

  it('works on 25 random ships (kit, waterline, tiny and huge prints)', () => {
    const rnd = mulberry32(77);
    let unsplittable = 0;
    for (let i = 0; i < 25; i++) {
      const p = { ...randomParams(DEFAULT_PARAMS, rnd), printKit: rnd() < 0.5, waterlineModel: rnd() < 0.5, printLength: 60 + rnd() * 340 };
      const ship = buildShip(p);
      const whole = hullParts(collectPrintModel(ship.group, p.printLength).parts)[0];
      const split = hullParts(collectPrintModel(ship.group, p.printLength, undefined, { splitColors: true }).parts);
      // A rare hull is already not quite closed at export precision; the split then leaves it whole.
      if (isWatertight(weld(whole.positions)).badEdges > 0) {
        unsplittable++;
        expect(split.length).toBe(1);
      }
      for (const part of split) expect(volume(part.positions), `${part.name} ${split.length} ${JSON.stringify(p)}`).toBeGreaterThan(0);
      if (split.length > 1) {
        for (const part of split) expect(isWatertight(weld(part.positions)).badEdges, `${part.name} ${JSON.stringify(p)}`).toBe(0);
      }
      ship.dispose();
    }
    expect(unsplittable).toBeLessThanOrEqual(1);
  }, 60000);

  it('makes the colour bands a thin shell, not a sliver or a slab', () => {
    const ship = buildShip(DEFAULT_PARAMS);
    const model = collectPrintModel(ship.group, 200, undefined, { splitColors: true });
    const shells = hullParts(model.parts).slice(1);
    expect(shells.length).toBeGreaterThan(2);
    const depthMm = (ship.group.getObjectByName('hull') as THREE.Mesh).userData.skinDepth * model.scale;
    expect(depthMm).toBeGreaterThan(0.4);
    expect(depthMm).toBeLessThan(0.8);
    for (const part of shells) {
      // Roughly half of a shell's surface is its outside, so volume ≈ outside area × depth
      // (less for narrow bands like the rail cap, whose side walls add area).
      let area = 0;
      const p = part.positions;
      const a = new THREE.Vector3(), b = new THREE.Vector3();
      for (let i = 0; i < p.length; i += 9) {
        a.set(p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]);
        b.set(p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]);
        area += a.cross(b).length() / 2;
      }
      const ratio = volume(p) / ((area / 2) * depthMm);
      expect(ratio, part.name).toBeGreaterThan(0.2);
      expect(ratio, part.name).toBeLessThan(1.3);
    }
    ship.dispose();
  });

  it('splits the kit plate hull too', () => {
    const ship = buildShip({ ...DEFAULT_PARAMS, printKit: true });
    const model = collectPrintModel(layoutKit(ship), 200, printScale(ship.group, 200), { splitColors: true });
    expect(model.parts.every((part) => !part.multiColor)).toBe(true);
    ship.dispose();
  });
});

describe('3MF for multi-filament printing', () => {
  it('has one closed part per filament, named and in filament order', () => {
    const p = withFilaments();
    const ship = buildShip(p);
    const model = collectPrintModel(ship.group, 200, undefined, { splitColors: true });
    const xml = strFromU8(unzipSync(to3MF(model, { filaments: filamentPalette(p) }))['3D/3dmodel.model']);
    const names = [...xml.matchAll(/<object id="\d+" type="model" pid="\d+" pindex="\d+" name="([^"]+)"/g)].map((m) => m[1]);
    expect(names.length).toBeLessThanOrEqual(4);
    expect(names.length).toBeGreaterThan(1);
    const slots = names.map((n) => Number(n.match(/^Filament (\d) /)![1]));
    expect(slots).toEqual([...slots].sort());
    expect(xml).not.toContain('p1='); // no per-triangle colours left: every part is one colour
    ship.dispose();
  });
});

describe('small prints', () => {
  it('every exported part stays closed at the 3MF weld, down to 60 mm', () => {
    for (const printLength of [60, 100]) {
      const ship = buildShip({ ...DEFAULT_PARAMS, printLength, printKit: true, waterlineModel: true });
      for (const part of collectPrintModel(layoutKit(ship), printLength, printScale(ship.group, printLength), { splitColors: true }).parts) {
        expect(isWatertight(weld(part.positions)).badEdges, `${part.name} at ${printLength} mm`).toBe(0);
      }
      ship.dispose();
    }
  });
});

describe('randomize', () => {
  it('makes ships with a sturdy beam', () => {
    const rnd = mulberry32(99);
    for (let i = 0; i < 200; i++) {
      const p = randomParams(DEFAULT_PARAMS, rnd);
      const ratio = p.beam / (p.length + p.bowRake + p.sternRake);
      expect(ratio).toBeGreaterThan(0.29);
      expect(ratio).toBeLessThan(0.43);
    }
  });
});
