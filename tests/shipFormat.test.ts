import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS, type ShipParams } from '../src/params/shipParams';
import { sanitizeParams } from '../src/params/sanitize';
import { BASES, FORMAT_VERSION, decodeShipLink, encodeShipLink, parseShip, readShipFromHash, serializeShip } from '../src/params/shipFormat';

const ship: ShipParams = { ...DEFAULT_PARAMS, length: 42, mastCount: 2, sailColor: '#123456', flagSymbol: 'swords', jib: false, filamentPicks: 'hullColor:2' };

describe('share links', () => {
  it('round-trip a ship through the URL hash', () => {
    const code = encodeShipLink(ship);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeShipLink(code)).toEqual(ship);
    expect(readShipFromHash(`#ship=${code}`)).toEqual(ship);
    expect(decodeShipLink(encodeShipLink(DEFAULT_PARAMS))).toEqual(DEFAULT_PARAMS);
  });

  it('still open links made before the format was versioned', () => {
    // Made by v0.3.1: a diff against the defaults of the time, without a version.
    const old = 'eyJsZW5ndGgiOjQyLCJtYXN0Q291bnQiOjIsInNhaWxDb2xvciI6IiMxMjM0NTYiLCJqaWIiOmZhbHNlLCJmbGFnU3ltYm9sIjoic3dvcmRzIiwiZmlsYW1lbnRQaWNrcyI6Imh1bGxDb2xvcjoyIn0';
    expect(decodeShipLink(old)).toEqual(ship);
    expect(decodeShipLink('e30')).toEqual(DEFAULT_PARAMS); // the default ship of the time: "{}"
  });

  it('open version-1 links that still name a figurehead, without it', () => {
    // Figureheads were removed in version 2; a version-1 link that set one opens as the same ship without it.
    const v1 = btoa(JSON.stringify({ v: 1, length: 42, figurehead: 'kraken', figureheadColor: '#123456' })).replace(/=+$/, '');
    const decoded = decodeShipLink(v1)!;
    expect(decoded.length).toBe(42);
    expect(decoded).not.toHaveProperty('figurehead');
    expect(decoded).not.toHaveProperty('figureheadColor');
  });

  it('open the same ship after a default changes', () => {
    const code = encodeShipLink(ship);
    const before = { ...DEFAULT_PARAMS };
    try {
      DEFAULT_PARAMS.mastCount = 1;
      DEFAULT_PARAMS.cannonsPerSide = 2;
      const decoded = decodeShipLink(code)!;
      expect(decoded.mastCount).toBe(2);
      expect(decoded.cannonsPerSide).toBe(6); // not in the link: the base's value, not the new default
    } finally {
      Object.assign(DEFAULT_PARAMS, before);
    }
  });

  it('reject garbage and unknown versions', () => {
    expect(decodeShipLink('!!!')).toBeNull();
    expect(decodeShipLink(btoa('[1,2]'))).toBeNull();
    expect(decodeShipLink(btoa(JSON.stringify({ v: FORMAT_VERSION + 1 })).replace(/=+$/, ''))).toBeNull();
    expect(readShipFromHash('#nothing')).toBeNull();
  });

  it('have a base for the current version with exactly the current parameters', () => {
    // Adding a parameter? Add a format version with a base and a migration (see shipFormat.ts).
    expect(Object.keys(BASES[FORMAT_VERSION]).sort()).toEqual(Object.keys(DEFAULT_PARAMS).sort());
    expect(sanitizeParams(BASES[FORMAT_VERSION])).toEqual(BASES[FORMAT_VERSION]);
  });
});

describe('saved files', () => {
  it('round-trip, with the format version', () => {
    const json = serializeShip(ship);
    expect(JSON.parse(json)).toMatchObject({ app: 'pirate-ship-maker', version: FORMAT_VERSION });
    expect(parseShip(json)).toEqual(ship);
  });

  it('still open files saved before versioning (bare parameters)', () => {
    expect(parseShip(JSON.stringify(ship))).toEqual(ship);
  });

  it('reject garbage', () => {
    expect(parseShip('not json')).toBeNull();
    expect(parseShip('42')).toBeNull();
    expect(parseShip(JSON.stringify({ app: 'pirate-ship-maker', version: 99, ship }))).toBeNull();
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
      filamentPicks: 'hullColor:2,bogus:3,sailColor:9,deckColor:1',
      __proto__: { evil: true },
      unknown: 1,
    });
    expect(p.length).toBe(50);
    expect(p.mastCount).toBe(2);
    expect(p.hullColor).toBe(DEFAULT_PARAMS.hullColor);
    expect(p.flagSymbol).toBe(DEFAULT_PARAMS.flagSymbol);
    expect(p.jib).toBe(DEFAULT_PARAMS.jib);
    expect(p.filamentPicks).toBe('hullColor:2,deckColor:1');
    expect('unknown' in p).toBe(false);
  });
});
