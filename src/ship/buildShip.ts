import * as THREE from 'three';
import type { ShipParams } from '../params/shipParams';
import { createContext, type BuildContext } from './context';
import { planFilaments, snapParamColors, snapSceneColors } from './filaments';
import { colorHull, HullShape, type HullRegion, type Socket } from './hull';
import { addFigurehead } from './parts/bow';
import { addBalustrades, addDeckClutter, addHatches, addWheel } from './parts/deck';
import { addBowsprit, addFlag, addJib, addMasts, addRigging, mastLayout } from './parts/rig';
import { addAnchor, addCannons, addWales } from './parts/sides';
import { addStand } from './parts/stand';
import { addLanterns, addOrnateStern, addRudder, addSternWindows, addTaffrail } from './parts/stern';
import { tags } from './tags';

/**
 * Assemble the whole ship from the parameter set.
 *
 * Every mesh is a closed solid (cylinders, boxes, lathes, thick surfaces and the
 * lofted hull), so the union of all of them is printable. Parts that cannot be
 * printed (rigging lines, lights) are tagged with `userData.printable = false`.
 */

export interface BuiltShip {
  group: THREE.Group;
  hull: HullShape;
  /** Model units → millimetres at the chosen print size (approximate, see estimateOverallLength). */
  mmPerUnit: number;
  dispose(): void;
}

/** Bow-sprit tip to stern, used to pick the print scale before building. */
export function estimateOverallLength(p: ShipParams): number {
  const bowsprit = p.bowsprit ? p.bowspritLength * Math.cos(THREE.MathUtils.degToRad(18)) : 0;
  return p.length + p.bowRake + p.sternRake + bowsprit;
}

export function buildShip(params: ShipParams): BuiltShip {
  // With a filament palette, the ship is built in the printer's colours, and
  // shows only what prints: the sail emblems and flag symbol are just paint.
  const plan = planFilaments(params);
  const p: ShipParams = plan ? { ...snapParamColors(params, plan), sailEmblem: false, flagSymbol: 'plain' } : params;
  const group = new THREE.Group();
  group.name = 'ship';
  const disposables: { dispose(): void }[] = [];
  const mmPerUnit = p.printLength / estimateOverallLength(p);
  const hullWall = Math.max(0.22, (p.minThickness / mmPerUnit) * 1.4);
  const hull = new HullShape(p, hullWall);
  const k = createContext(p, hull, group, mmPerUnit, disposables);
  const hullMesh = addHull(k, hullWall);

  // The order matters: it is the order of the meshes in exported files.
  addWales(k);
  const layout = mastLayout(p.mastCount);
  addHatches(k, layout.map((m) => m.t));
  addWheel(k);
  addRudder(k);
  addCannons(k);
  addSternWindows(k);
  addLanterns(k);
  const bowsprit = addBowsprit(k);
  const { masts, sockets } = addMasts(k, layout);
  addJib(k, masts, bowsprit);
  addFlag(k, masts);
  addTaffrail(k);
  addBalustrades(k);
  addFigurehead(k);
  addOrnateStern(k);
  if (bowsprit) k.keepClear.push({ t: 0.95, radius: 2 });
  addDeckClutter(k);
  addAnchor(k);
  if (sockets.length > 0) cutSockets(k, hullMesh, sockets);
  addStand(k);
  addRigging(k, masts, bowsprit);

  if (plan) snapSceneColors(group, plan);
  group.updateMatrixWorld(true);
  return {
    group,
    hull,
    mmPerUnit,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

function hullColors(p: ShipParams): Record<HullRegion, THREE.Color> {
  const c = (hex: string) => new THREE.Color(hex);
  return {
    bottom: c(p.bottomColor),
    hull: c(p.hullColor),
    stripe: c(p.stripeColor),
    castle: c(p.castleColor),
    trim: c(p.trimColor),
    inner: c(p.hullColor), // drawn a little darker (see colorHull), printed in the hull colour
    deck: c(p.deckColor),
  };
}

/** The hull: one watertight solid, drawn with its colour regions. */
function addHull(k: BuildContext, wall: number): THREE.Mesh {
  const solid = k.hull.buildSolid();
  k.own(solid.geometry);
  const material = k.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));
  const mesh = k.add(colorHull(solid, hullColors(k.p)), material, 'hull');
  // Keep the indexed solid around for exporters/tests that want topology.
  tags(mesh).solid = solid.geometry;
  // Colour bands are split off as shells this thick for multi-filament prints (a bit over 2 layers by default).
  tags(mesh).skinDepth = wall * 0.3;
  return mesh;
}

/** Rebuild the hull with sockets for the kit's mast pegs. */
function cutSockets(k: BuildContext, hullMesh: THREE.Mesh, sockets: Socket[]) {
  const solid = k.hull.buildSolid(sockets);
  k.own(solid.geometry);
  hullMesh.geometry = k.own(colorHull(solid, hullColors(k.p)));
  tags(hullMesh).solid = solid.geometry;
}
