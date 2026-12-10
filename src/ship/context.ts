import * as THREE from 'three';
import type { ShipParams } from '../params/shipParams';
import type { HullShape } from './hull';
import { rngFor, signed } from './random';
import { tags } from './tags';

/** A place on deck that loose clutter keeps clear of (t along the hull, radius in metres). */
export interface ClearSpot {
  t: number;
  radius: number;
}

export interface AddOptions {
  /** Defaults to the ship's group. */
  parent?: THREE.Object3D;
  /** The colour this part prints in, when it isn't the material's. */
  printColor?: string;
}

/** What every part builder gets: the parameters, the hull, and helpers to add meshes. */
export interface BuildContext {
  p: ShipParams;
  hull: HullShape;
  group: THREE.Group;
  /** Model units → millimetres at the chosen print size. */
  mmPerUnit: number;
  /** Minimum printable thickness in model units. */
  minT: number;
  /** Deck spots taken by hatches, the wheel, masts and the bowsprit. */
  keepClear: ClearSpot[];
  /** A shared material per colour and options. */
  mat(color: string, opts?: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial;
  add(geom: THREE.BufferGeometry, material: THREE.Material, name: string, opts?: AddOptions): THREE.Mesh;
  /** Something to dispose of with the ship (textures, one-off materials). */
  own<T extends { dispose(): void }>(d: T): T;
  /** Handmade wobble: a seeded random offset in [-amount, amount] × wobble, one stream per label. */
  wobbler(label: string): (amount: number) => number;
}

export function createContext(p: ShipParams, hull: HullShape, group: THREE.Group, mmPerUnit: number, disposables: { dispose(): void }[]): BuildContext {
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const own = <T extends { dispose(): void }>(d: T) => {
    disposables.push(d);
    return d;
  };
  return {
    p,
    hull,
    group,
    mmPerUnit,
    minT: p.minThickness / mmPerUnit,
    keepClear: [],
    own,
    mat(color, opts = {}) {
      const key = color + JSON.stringify(opts);
      let m = materials.get(key);
      if (!m) materials.set(key, (m = own(new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...opts }))));
      return m;
    },
    add(geom, material, name, { parent = group, printColor } = {}) {
      const mesh = new THREE.Mesh(geom, material);
      mesh.name = name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (printColor) tags(mesh).printColor = printColor;
      parent.add(mesh);
      own(geom);
      return mesh;
    },
    wobbler(label) {
      const rng = rngFor(p.seed, label);
      return (amount) => p.wobble * amount * signed(rng);
    },
  };
}
