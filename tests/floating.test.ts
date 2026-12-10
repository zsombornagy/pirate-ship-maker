import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS, type ShipParams } from '../src/params/shipParams';
import { PRESETS, applyPreset, randomParams } from '../src/params/presets';
import { mulberry32 } from '../src/ship/random';
import { buildShip } from '../src/ship/buildShip';
import { floatingParts } from './connectivity';

/** Names (and rough positions) of printable parts not attached to the hull. */
function floating(p: ShipParams): string[] {
  const ship = buildShip(p);
  const out = floatingParts(ship.group).map((f) => {
    const c = f.box.getCenter(f.box.min.clone());
    return `${f.name} @ ${c.toArray().map((v) => v.toFixed(1)).join(',')}`;
  });
  ship.dispose();
  return out;
}

const random = (seed: number, patch: Partial<ShipParams> = {}) => ({ ...randomParams(DEFAULT_PARAMS, mulberry32(seed)), deckClutter: 1, ...patch });

describe('nothing floats', () => {
  it('the checker notices a part lifted off the ship', () => {
    const ship = buildShip(DEFAULT_PARAMS);
    ship.group.getObjectByName('lantern')!.position.y += 1;
    expect(floatingParts(ship.group).map((f) => f.name).sort()).toEqual(['lantern', 'lantern-cap']);
    ship.dispose();
  });

  it.each(PRESETS.map((pr) => [pr.id, pr] as const))('preset %s', (_, pr) => {
    expect(floating({ ...applyPreset(pr, DEFAULT_PARAMS), wobble: 1, deckClutter: 1 })).toEqual([]);
  });

  // Ships that once had loose parts: deck clutter and balustrades over a raked
  // bow (102, 103, 106), a bowsprit hovering over a steep bow deck (112, 118),
  // and in waterline models the rudder (3000) and stern windows (3032).
  it.each([
    [102, {}], [103, {}], [106, {}], [112, {}], [118, {}],
    [3000, { waterlineModel: true }], [3008, { waterlineModel: true }], [3032, { waterlineModel: true }],
  ] as const)('regression: random ship %i %o', (seed, patch) => {
    expect(floating(random(seed, patch))).toEqual([]);
  });

  it.each([
    ['plain', {}],
    ['max wobble', { wobble: 1 }],
    ['waterline', { waterlineModel: true }],
    ['tiny print, thick walls', { printLength: 60, minThickness: 3 }],
  ] as const)('random ships: %s', (_, patch) => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const f = floating(random(seed, patch));
      if (f.length) bad.push(`seed ${seed}: ${f.join('; ')}`);
    }
    expect(bad).toEqual([]);
  }, 60000);
});
