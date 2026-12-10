import type * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { ShipParams } from '../params/shipParams';
import { serializeShip } from '../params/shipFormat';
import { shipPrintModel } from '../print/printModel';
import { toBinarySTL } from '../print/stl';
import { to3MF } from '../print/threemf';
import type { BuiltShip } from '../ship/buildShip';
import { filamentPalette } from '../ship/filaments';
import { download } from './dom';

/** Each saves a file and returns what to tell the user. */

export function saveSTL(ship: BuiltShip, plate: THREE.Object3D | null, p: ShipParams): string {
  const model = shipPrintModel(ship, plate, p.printLength);
  download(new Blob([toBinarySTL(model)], { type: 'model/stl' }), 'pirate-ship.stl');
  return `STL saved: ${model.triangles.toLocaleString()} triangles, units in mm.`;
}

export function save3MF(ship: BuiltShip, plate: THREE.Object3D | null, p: ShipParams): string {
  // One closed part per colour, so each can be given its own filament.
  const model = shipPrintModel(ship, plate, p.printLength, { splitColors: true });
  const bytes = to3MF(model, { filaments: filamentPalette(p) });
  download(new Blob([bytes as BlobPart], { type: 'model/3mf' }), 'pirate-ship.3mf');
  return p.limitFilaments
    ? "3MF saved: one part per filament. In the slicer, expand the ship in the object list and set each part's filament."
    : "3MF saved: one part per colour. Tip: set your printer's filaments (Printer Filaments) to get one part per filament.";
}

export async function saveGLB(ship: BuiltShip): Promise<string> {
  // Export relative to the ship, not the bobbing float.
  const parent = ship.group.parent;
  parent?.remove(ship.group);
  try {
    const glb = (await new GLTFExporter().parseAsync(ship.group, { binary: true })) as ArrayBuffer;
    download(new Blob([glb], { type: 'model/gltf-binary' }), 'pirate-ship.glb');
    return 'GLB saved: full-colour model for viewers, game engines and AR.';
  } finally {
    parent?.add(ship.group);
  }
}

export function saveDesign(p: ShipParams): void {
  download(new Blob([serializeShip(p)], { type: 'application/json' }), 'pirate-ship.json');
}
