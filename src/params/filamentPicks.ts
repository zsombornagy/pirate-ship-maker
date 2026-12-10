import { controlsOfType } from './controls';
import { FILAMENT_KEYS, MAX_FILAMENTS, type ColorKey } from './shipParams';

/**
 * Filaments picked by hand for some of the ship's colours. Stored in the
 * `filamentPicks` parameter as "hullColor:2,sailColor:3" (1-based slots), so
 * it survives share links and saved files as a plain string.
 */
export type FilamentPicks = Partial<Record<ColorKey, number>>;

/** The ship's colour settings, i.e. every colour except the printer's filament slots. */
export const SHIP_COLOR_KEYS: readonly ColorKey[] = controlsOfType('color')
  .map((c) => c.key)
  .filter((k) => !(FILAMENT_KEYS as readonly ColorKey[]).includes(k));

export function parsePicks(s: string): FilamentPicks {
  const out: FilamentPicks = {};
  for (const item of s.split(',')) {
    const [key, slot] = item.split(':');
    const n = Number(slot);
    if (SHIP_COLOR_KEYS.includes(key as ColorKey) && Number.isInteger(n) && n >= 1 && n <= MAX_FILAMENTS) {
      out[key as ColorKey] = n;
    }
  }
  return out;
}

export function formatPicks(picks: FilamentPicks): string {
  return SHIP_COLOR_KEYS.filter((k) => picks[k] !== undefined)
    .map((k) => `${k}:${picks[k]}`)
    .join(',');
}
