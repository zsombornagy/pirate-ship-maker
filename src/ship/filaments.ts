import * as THREE from 'three';
import { ALL_CONTROLS, FILAMENT_KEYS, type ShipParams } from '../params';

/**
 * "My printer's filaments": every colour on the ship is replaced by the closest
 * filament the printer actually has, so the preview shows what will come out of
 * the printer and the export holds at most one part per filament.
 */

/** The active filament colours, or null when the ship keeps its own colours. */
export function filamentPalette(p: ShipParams): string[] | null {
  if (!p.limitFilaments) return null;
  return FILAMENT_KEYS.slice(0, p.filamentCount).map((k) => p[k] as string);
}

// Perceptual distance in CIELAB (CIE76): good enough to tell "brown" from "red".
function toLab(c: THREE.Color): [number, number, number] {
  // THREE.Color stores linear RGB; Lab wants XYZ from linear sRGB.
  const { r, g, b } = c;
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const tmp = new THREE.Color();

/** Index of the palette colour closest to `color`. */
export function nearestIndex(color: THREE.Color | string, palette: string[]): number {
  const lab = toLab(tmp.set(color));
  let best = 0, bestD = Infinity;
  palette.forEach((hex, i) => {
    const q = toLab(tmp.set(hex));
    const d = (lab[0] - q[0]) ** 2 + (lab[1] - q[1]) ** 2 + (lab[2] - q[2]) ** 2;
    if (d < bestD) [best, bestD] = [i, d];
  });
  return best;
}

export function nearestFilament(color: THREE.Color | string, palette: string[]): string {
  return palette[nearestIndex(color, palette)];
}

/** Every colour parameter snapped to the closest filament (textures are drawn from these). */
export function snapParamColors(p: ShipParams, palette: string[]): ShipParams {
  const out = { ...p } as unknown as Record<string, unknown>;
  for (const c of ALL_CONTROLS) {
    if (c.type === 'color' && !(FILAMENT_KEYS as readonly string[]).includes(c.key)) out[c.key] = nearestFilament(p[c.key] as string, palette);
  }
  return out as unknown as ShipParams;
}

/**
 * Snap everything else (built-in colours like barrels, rope, lantern glass, and
 * the hull's per-triangle colours) to the palette, in place.
 */
export function snapSceneColors(root: THREE.Object3D, palette: string[]): void {
  const seen = new Set<THREE.Material>();
  const base = new THREE.Color();
  const shaded = new THREE.Color();
  // The hull has a few colours spread over many vertices: remember the answers.
  const cache = new Map<number, string>();
  const snap = (c: THREE.Color) => {
    const key = c.getHex();
    let hex = cache.get(key);
    if (hex === undefined) cache.set(key, (hex = nearestFilament(c, palette)));
    return hex;
  };
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.userData.printColor) mesh.userData.printColor = nearestFilament(mesh.userData.printColor, palette);
    for (const m of [mesh.material].flat() as THREE.MeshStandardMaterial[]) {
      if (seen.has(m)) continue;
      seen.add(m);
      // Textured materials (sails, flag) are white and tinted by a texture drawn from snapped params.
      if (m.color && !m.map) m.color.set(nearestFilament(m.color, palette));
      if (m.emissive && !m.map && m.emissive.getHex() !== 0) m.emissive.copy(m.color).multiplyScalar(0.6);
    }
    const geom = mesh.geometry;
    const baseAttr = geom.getAttribute('baseColor') as THREE.BufferAttribute | undefined;
    const colAttr = geom.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!baseAttr) return;
    for (let i = 0; i < baseAttr.count; i++) {
      base.fromBufferAttribute(baseAttr, i);
      // `color` is the base colour times a plank shade: keep the shade.
      const shade = colAttr ? (colAttr.getX(i) + colAttr.getY(i) + colAttr.getZ(i)) / Math.max(1e-6, base.r + base.g + base.b) : 1;
      base.set(snap(base));
      baseAttr.setXYZ(i, base.r, base.g, base.b);
      if (colAttr) {
        shaded.copy(base).multiplyScalar(shade);
        colAttr.setXYZ(i, shaded.r, shaded.g, shaded.b);
      }
    }
    baseAttr.needsUpdate = true;
    if (colAttr) colAttr.needsUpdate = true;
  });
}
