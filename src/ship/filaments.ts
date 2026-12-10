import * as THREE from 'three';
import { controlsOfType } from '../params/controls';
import { parsePicks, SHIP_COLOR_KEYS } from '../params/filamentPicks';
import { FILAMENT_KEYS, type ColorKey, type HexColor, type ShipParams } from '../params/shipParams';
import { tags } from './tags';

/**
 * "My printer's filaments": every colour on the ship is printed with one of the
 * filaments the printer actually has. The preview shows exactly that, and the
 * export holds at most one part per filament.
 *
 * Which filament each part gets is planned for the whole ship at once, not one
 * colour at a time: a plain closest-match tends to pile everything onto one or
 * two filaments (dark wood, iron and cream sails all land on the same grey).
 * The planner keeps each colour close to its filament but also keeps colours
 * that differ apart, so the printed ship keeps its contrast. You can override
 * any part's filament; built-in colours (barrels, rope, iron fittings) follow
 * whichever ship colour they are closest to.
 */

/** The active filament colours, or null when the ship keeps its own colours. */
export function filamentPalette(p: ShipParams): HexColor[] | null {
  if (!p.limitFilaments) return null;
  return FILAMENT_KEYS.slice(0, p.filamentCount).map((k) => p[k]);
}

type Lab = [number, number, number];

// Perceptual distance in CIELAB (CIE76): good enough to tell "brown" from "red".
function toLab(c: THREE.Color): Lab {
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
const lab = (c: THREE.Color | string) => toLab(tmp.set(c));
const dist = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Index of the palette colour closest to `color`. */
export function nearestIndex(color: THREE.Color | string, palette: string[]): number {
  const c = lab(color);
  let best = 0, bestD = Infinity;
  palette.forEach((hex, i) => {
    const d = dist(c, lab(hex));
    if (d < bestD) [best, bestD] = [i, d];
  });
  return best;
}

export function nearestFilament(color: THREE.Color | string, palette: string[]): string {
  return palette[nearestIndex(color, palette)];
}

// ------------------------------------------------------------------ planning

/**
 * How much each colour matters for the look of the ship (roughly, how much
 * surface it covers). Keys not listed weigh 1.
 */
const WEIGHT: Partial<Record<ColorKey, number>> = {
  hullColor: 10,
  sailColor: 8,
  deckColor: 6,
  bottomColor: 4,
  castleColor: 4,
  mastColor: 4,
  stripeColor: 3,
  trimColor: 3,
  cannonColor: 2,
};

/**
 * Small accents: they get a filament of their own, but built-in colours never
 * follow them (the dark gunport openings shouldn't turn the flag's colour).
 */
const ACCENTS: ColorKey[] = ['flagColor', 'figureheadColor', 'gunportColor'];

/** Painted-on details that don't print, and so don't take part in filament mode. */
const NOT_PRINTED: ColorKey[] = ['emblemColor', 'flagSymbolColor'];

export interface FilamentPlan {
  palette: HexColor[];
  /** Filament index (0-based) for every ship colour setting that's in use. */
  slot: Partial<Record<ColorKey, number>>;
  /** True where the slot was picked by hand rather than planned. */
  picked: Partial<Record<ColorKey, boolean>>;
  /** Filament index for any other colour: it follows the closest ship colour. */
  follow(color: THREE.Color | string): number;
}

/**
 * Plan a filament for every ship colour. Cost of a plan:
 *   Σ weight · distance(colour, its filament)
 * + Σ over pairs sharing a filament: ½ · min(weights) · distance(the two colours)
 * The second term is what spreads colours out: putting two very different
 * colours on one filament loses contrast, so it costs. A filament that suits
 * nothing on the ship (bright green on a wooden ship) still stays unused.
 * Minimised by local search from the closest-match plan; deterministic.
 */
export function planFilaments(p: ShipParams): FilamentPlan | null {
  const palette = filamentPalette(p);
  if (!palette) return null;
  const picks = parsePicks(p.filamentPicks);
  const controls = new Map(controlsOfType('color').map((c) => [c.key, c]));
  const keys = SHIP_COLOR_KEYS.filter((k) => !NOT_PRINTED.includes(k) && (controls.get(k)!.visibleIf?.(p) ?? true));

  const fil = palette.map((c) => lab(c));
  const col = keys.map((k) => lab(p[k]));
  const w = keys.map((k) => (k === 'bottomColor' && p.waterlineModel ? 0.5 : (WEIGHT[k] ?? 1)));
  const fixed = keys.map((k) => (picks[k] !== undefined && picks[k]! <= palette.length ? picks[k]! - 1 : -1));
  const assign = keys.map((_, i) => (fixed[i] >= 0 ? fixed[i] : nearestIndex(p[keys[i]], palette)));

  const SPREAD = 0.5;
  // Cost contribution of item i sitting on filament f, given everyone else.
  const costOf = (i: number, f: number) => {
    let c = w[i] * dist(col[i], fil[f]);
    for (let j = 0; j < keys.length; j++) {
      if (j !== i && assign[j] === f) c += SPREAD * Math.min(w[i], w[j]) * dist(col[i], col[j]);
    }
    return c;
  };
  for (let round = 0; round < 50; round++) {
    let best = { gain: 1e-9, i: -1, f: -1 };
    for (let i = 0; i < keys.length; i++) {
      if (fixed[i] >= 0) continue;
      const now = costOf(i, assign[i]);
      for (let f = 0; f < palette.length; f++) {
        if (f === assign[i]) continue;
        // costOf holds everything in the total that involves i, so this is the total's change.
        const gain = now - costOf(i, f);
        if (gain > best.gain) best = { gain, i, f };
      }
    }
    if (best.i < 0) break;
    assign[best.i] = best.f;
  }

  const slot: FilamentPlan['slot'] = {};
  const picked: FilamentPlan['picked'] = {};
  keys.forEach((k, i) => {
    slot[k] = assign[i];
    picked[k] = fixed[i] >= 0;
  });
  return {
    palette,
    slot,
    picked,
    follow(color) {
      const c = lab(color);
      let best = -1, bestD = Infinity;
      keys.forEach((k, i) => {
        const d = dist(c, col[i]);
        if (!ACCENTS.includes(k) && d < bestD) [best, bestD] = [i, d];
      });
      return best >= 0 ? assign[best] : nearestIndex(color, palette);
    },
  };
}

/** Every colour setting replaced by its planned filament (textures are drawn from these). */
export function snapParamColors(p: ShipParams, plan: FilamentPlan): ShipParams {
  const out = { ...p };
  for (const k of SHIP_COLOR_KEYS) out[k] = plan.palette[plan.slot[k] ?? plan.follow(p[k])];
  return out;
}

/**
 * Snap everything else (built-in colours like barrels, rope, lantern glass) to
 * the plan, in place, and give the whole ship the flat look of a print: one
 * matte colour per filament, no plank shading, no glow.
 */
export function snapSceneColors(root: THREE.Object3D, plan: FilamentPlan): void {
  const inPalette = new Set(plan.palette.map((c) => tmp.set(c).getHex()));
  const toFilament = (c: THREE.Color | string) => {
    tmp.set(c);
    return inPalette.has(tmp.getHex()) ? `#${tmp.getHexString()}` : plan.palette[plan.follow(c)];
  };
  const seen = new Set<THREE.Material>();
  const base = new THREE.Color();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const t = tags(mesh);
    if (t.printColor) t.printColor = toFilament(t.printColor);
    for (const m of [mesh.material].flat() as THREE.MeshStandardMaterial[]) {
      if (seen.has(m) || !m.isMeshStandardMaterial) continue;
      seen.add(m);
      if (!m.vertexColors) m.color.set(t.printColor ?? toFilament(m.color));
      m.map = null;
      m.metalness = 0;
      m.roughness = 0.8;
      m.emissive.setHex(0);
      m.needsUpdate = true;
    }
    const geom = mesh.geometry;
    const baseAttr = geom.getAttribute('baseColor') as THREE.BufferAttribute | undefined;
    const colAttr = geom.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!baseAttr) return;
    for (let i = 0; i < baseAttr.count; i++) {
      base.fromBufferAttribute(baseAttr, i).set(toFilament(base.fromBufferAttribute(baseAttr, i)));
      baseAttr.setXYZ(i, base.r, base.g, base.b);
      // No plank seams or shadowed bulwarks: the print is one flat colour.
      colAttr?.setXYZ(i, base.r, base.g, base.b);
    }
    baseAttr.needsUpdate = true;
    if (colAttr) colAttr.needsUpdate = true;
  });
}
