import type * as THREE from 'three';

/**
 * What the ship builder records on its objects' `userData` for the rest of
 * the app (the print pipeline, the kit plate, filament snapping).
 */
export interface PartTags {
  /** False for parts that are only for the preview (rigging lines, lights, the sea). */
  printable?: boolean;
  /** The colour this part prints in, when it isn't the material's colour. */
  printColor?: string;
  /** The hull's indexed, watertight solid (the drawn mesh is split per colour). */
  solid?: THREE.BufferGeometry;
  /** How thick the hull's colour bands are when split off for multi-filament prints. */
  skinDepth?: number;
  /** Marks a separately printed kit piece, and names it. */
  kitPiece?: string;
  /** The Euler angles that lay a kit piece down on the print plate. */
  kitRotation?: [number, number, number];
}

/** An object's tags, typed. */
export const tags = (o: THREE.Object3D): PartTags => o.userData as PartTags;

export const isPrintable = (o: THREE.Object3D): boolean => tags(o).printable !== false;
