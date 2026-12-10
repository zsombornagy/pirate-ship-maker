import { clamp } from '../math';
import { ALL_CONTROLS, type Control } from './controls';
import { formatPicks, parsePicks } from './filamentPicks';
import { DEFAULT_PARAMS, type ChoiceKey, type HexColor, type ShipParams } from './shipParams';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Turn arbitrary input (share link, saved file) into valid params.
 * Unknown keys are dropped, invalid values fall back to `base`, numbers are
 * clamped and snapped to their control's range and step.
 */
export function sanitizeParams(raw: unknown, base: ShipParams = DEFAULT_PARAMS): ShipParams {
  const out: ShipParams = { ...base };
  if (!raw || typeof raw !== 'object') return out;
  const input = raw as Record<string, unknown>;
  for (const c of ALL_CONTROLS) {
    if (input[c.key] !== undefined) applyValue(out, c, input[c.key]);
  }
  if (typeof input.filamentPicks === 'string') out.filamentPicks = formatPicks(parsePicks(input.filamentPicks));
  return out;
}

/** Writes `v` into `out` if it's a valid value for control `c`. */
function applyValue(out: ShipParams, c: Control, v: unknown): void {
  switch (c.type) {
    case 'range': {
      const n = typeof v === 'number' ? v : Number(v);
      if (!Number.isFinite(n)) return;
      const snapped = Math.round((n - c.min) / c.step) * c.step + c.min;
      out[c.key] = clamp(Number(snapped.toFixed(6)), c.min, c.max);
      return;
    }
    case 'color':
      if (typeof v === 'string' && HEX_COLOR.test(v)) out[c.key] = v.toLowerCase() as HexColor;
      return;
    case 'toggle':
      if (typeof v === 'boolean') out[c.key] = v;
      return;
    case 'choice':
      setChoice(out, c, v);
      return;
  }
}

function setChoice<K extends ChoiceKey>(out: ShipParams, c: { key: K; options: readonly { value: ShipParams[K] }[] }, v: unknown): void {
  const option = c.options.find((o) => o.value === v);
  if (option) out[c.key] = option.value;
}
