import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS } from '../src/params/shipParams';
import { sanitizeParams } from '../src/params/sanitize';
import { decodeShip, encodeShip, History, readShipFromHash } from '../src/state';

describe('share links', () => {
  it('round-trips a ship through the URL hash', () => {
    const ship = { ...DEFAULT_PARAMS, length: 42, sailColor: '#123456' as const, flagSymbol: 'swords' as const, jib: false };
    const code = encodeShip(ship);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeShip(code)).toEqual(ship);
    expect(readShipFromHash(`#ship=${code}`)).toEqual(ship);
  });

  it('encodes the default ship as an empty diff', () => {
    expect(decodeShip(encodeShip(DEFAULT_PARAMS))).toEqual(DEFAULT_PARAMS);
  });

  it('rejects garbage', () => {
    expect(decodeShip('!!!')).toBeNull();
    expect(readShipFromHash('#nothing')).toBeNull();
  });
});

describe('sanitizeParams', () => {
  it('clamps, snaps and filters untrusted input', () => {
    const p = sanitizeParams({
      length: 9999,
      mastCount: 2.4,
      hullColor: 'red; background:url(x)',
      flagSymbol: 'banana',
      jib: 'yes',
      __proto__: { evil: true },
      unknown: 1,
    });
    expect(p.length).toBe(50);
    expect(p.mastCount).toBe(2);
    expect(p.hullColor).toBe(DEFAULT_PARAMS.hullColor);
    expect(p.flagSymbol).toBe(DEFAULT_PARAMS.flagSymbol);
    expect(p.jib).toBe(DEFAULT_PARAMS.jib);
    expect('unknown' in p).toBe(false);
  });
});

describe('History', () => {
  it('undoes and redoes', () => {
    const h = new History(DEFAULT_PARAMS);
    const a = { ...DEFAULT_PARAMS, length: 20 };
    const b = { ...DEFAULT_PARAMS, length: 25 };
    h.push(a);
    h.push(b);
    expect(h.undo()).toEqual(a);
    expect(h.undo()).toEqual(DEFAULT_PARAMS);
    expect(h.undo()).toBeNull();
    expect(h.redo()).toEqual(a);
    h.push({ ...DEFAULT_PARAMS, length: 30.5 });
    expect(h.canRedo).toBe(false);
  });
});
