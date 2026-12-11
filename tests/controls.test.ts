import { describe, expect, it } from 'vitest';
import { ALL_CONTROLS, SETTINGS_KEYS, type Control } from '../src/params/controls';
import { DEFAULT_PARAMS, type ParamKey } from '../src/params/shipParams';

describe('control schema', () => {
  it('has exactly one control per parameter', () => {
    const keys = ALL_CONTROLS.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    const params = Object.keys(DEFAULT_PARAMS).filter((k) => k !== 'filamentPicks');
    expect([...keys].sort()).toEqual(params.sort());
  });

  it('keeps print and view settings out of the ship', () => {
    expect([...SETTINGS_KEYS].sort()).toEqual(
      ['animateSea', 'filamentCount', 'limitFilaments', 'minThickness', 'pegClearance', 'printKit', 'printLength', 'rigging', 'showKitLayout', 'showWater', 'stand', 'waterlineModel', ...Array.from({ length: 8 }, (_, i) => `filament${i + 1}`)].sort(),
    );
  });

  it('defaults fit their controls', () => {
    for (const c of ALL_CONTROLS) {
      const v = DEFAULT_PARAMS[c.key as ParamKey];
      if (c.type === 'range') expect(v, c.key).toBeGreaterThanOrEqual(c.min), expect(v, c.key).toBeLessThanOrEqual(c.max);
      if (c.type === 'choice') expect((c.options as readonly { value: unknown }[]).map((o) => o.value), c.key).toContain(v);
    }
  });

  it('only lets a control point at a parameter of the right type (checked by tsc)', () => {
    const ok: Control[] = [
      { key: 'mastCount', label: '', type: 'range', min: 0, max: 3, step: 1 },
      { key: 'jib', label: '', type: 'toggle' },
      { key: 'hullColor', label: '', type: 'color' },
      { key: 'flagSymbol', label: '', type: 'choice', options: [{ value: 'skull', label: '' }] },
    ];
    const wrong: Control[] = [
      // @ts-expect-error a slider can't drive a boolean
      { key: 'jib', label: '', type: 'range', min: 0, max: 1, step: 1 },
      // @ts-expect-error a switch can't drive a number
      { key: 'mastCount', label: '', type: 'toggle' },
      // @ts-expect-error a colour picker can't drive a choice
      { key: 'flagSymbol', label: '', type: 'color' },
      // @ts-expect-error not one of the flag symbol's values
      { key: 'flagSymbol', label: '', type: 'choice', options: [{ value: 'dolphin', label: '' }] },
      // @ts-expect-error filamentPicks is not a colour
      { key: 'filamentPicks', label: '', type: 'color' },
    ];
    expect(ok.length + wrong.length).toBe(9);
  });
});
