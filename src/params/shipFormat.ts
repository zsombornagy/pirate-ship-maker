import { sanitizeParams } from './sanitize';
import type { ShipParams } from './shipParams';

/**
 * How a ship is stored outside the app: share links, saved files and the
 * browser's local storage.
 *
 * Links stay short by storing only what differs from a base ship. That base
 * must never change, or old links would open as different ships, so it is not
 * DEFAULT_PARAMS: each format version has its own frozen base below, and every
 * link records its version. Saved files and local storage hold every value,
 * plus the version.
 *
 * When the parameters change:
 *  - A new default in DEFAULT_PARAMS needs nothing here: links keep their base.
 *  - A new parameter: bump FORMAT_VERSION, add its base (the previous one plus
 *    the new key) and a migration from the previous version that gives old
 *    ships the value that keeps them looking as they did.
 *  - A renamed or removed parameter: a migration.
 * The tests fail until the latest base has exactly the current parameters.
 */
export const FORMAT_VERSION = 2;

type RawShip = Record<string, unknown>;

/** Version 1 (also links from before versioning, which were diffs against these same values). Never edit. */
const BASE_V1: Readonly<RawShip> = Object.freeze({
  length: 30, beam: 8, draft: 3, freeboard: 2.2, bowSharpness: 0.6, sternFullness: 0.6, sheer: 1.2, keelRocker: 0.55,
  bowRake: 3, sternRake: 1.5, tumblehome: 0.12, bulwarkHeight: 0.9,
  hullColor: '#a86b38', stripeColor: '#5e3a1f', bottomColor: '#2e2622', deckColor: '#c79a62',
  sternCastle: true, sternCastleLength: 0.24, sternCastleHeight: 2.2, sternWindows: 4,
  forecastle: true, forecastleLength: 0.16, forecastleHeight: 1.4, castleColor: '#8c5530', trimColor: '#d9b25c',
  mastCount: 3, mastHeight: 26, mastRake: 4, sailTiers: 3, sailWidth: 1.6, sailBillow: 0.5, sailColor: '#ece0c6',
  sailWear: 0.35, sailEmblem: true, emblemColor: '#8e2a1e', mastColor: '#6b4423', crowsNest: true, jib: true,
  bowsprit: true, bowspritLength: 9,
  cannonsPerSide: 6, cannonSize: 1, cannonColor: '#2a2a2a', gunportColor: '#9b2d20',
  flag: true, flagSymbol: 'skull', flagColor: '#111111', flagSymbolColor: '#f2f2f2', flagSize: 1, lanterns: true, rigging: true,
  wobble: 0.35, seed: 7, wales: true, figurehead: 'serpent', figureheadColor: '#d4af37', ornateStern: true,
  deckClutter: 0.5, anchor: true,
  printLength: 200, waterlineModel: false, stand: false, minThickness: 1.2, printKit: false, pegClearance: 0.15,
  showKitLayout: false, limitFilaments: false, filamentCount: 4,
  filament1: '#8b5a2b', filament2: '#1f1b18', filament3: '#f1ead8', filament4: '#d4a62a',
  filament5: '#a32a1f', filament6: '#c8a06a', filament7: '#2f5d9e', filament8: '#8c8c8c', filamentPicks: '',
  showWater: true, animateSea: true,
});

/** Version 2: figureheads were removed. Never edit. */
const BASE_V2: Readonly<RawShip> = Object.freeze(withoutFigurehead(BASE_V1));

/** The base ship of every format version. */
export const BASES: Readonly<Record<number, Readonly<RawShip>>> = { 1: BASE_V1, 2: BASE_V2 };

/** MIGRATIONS[n] turns a complete version-n ship into a version n + 1 ship. */
const MIGRATIONS: Readonly<Record<number, (ship: RawShip) => RawShip>> = {
  1: withoutFigurehead,
};

function withoutFigurehead(ship: RawShip): RawShip {
  const { figurehead: _figurehead, figureheadColor: _figureheadColor, ...rest } = ship;
  return rest;
}

/** A complete ship of any known version, brought up to date and validated. */
function upgrade(ship: RawShip, version: number): ShipParams {
  let out = ship;
  for (let v = version; v < FORMAT_VERSION; v++) out = MIGRATIONS[v](out);
  return sanitizeParams(out);
}

const versionOf = (v: unknown) => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= FORMAT_VERSION ? (v as number) : null);

// ------------------------------------------------------------------ share links

/** The ship as a link code: the differences from the base, base64url JSON (#ship=eyJ2IjoxfQ). */
export function encodeShipLink(p: ShipParams): string {
  const base = BASES[FORMAT_VERSION];
  const diff: RawShip = { v: FORMAT_VERSION };
  for (const [k, v] of Object.entries(p)) if (base[k] !== v) diff[k] = v;
  return toBase64Url(JSON.stringify(diff));
}

export function decodeShipLink(code: string): ShipParams | null {
  try {
    const raw = JSON.parse(fromBase64Url(code)) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const { v, ...diff } = raw as RawShip;
    // Links from before versioning have no version: they were diffs against the version-1 base.
    const version = v === undefined ? 1 : versionOf(v);
    if (version === null) return null;
    return upgrade({ ...BASES[version], ...diff }, version);
  } catch {
    return null;
  }
}

export function readShipFromHash(hash: string): ShipParams | null {
  const m = /(?:^#|&)ship=([A-Za-z0-9_-]*)/.exec(hash);
  return m ? decodeShipLink(m[1]) : null;
}

// ------------------------------------------------------------------ files and local storage

const APP = 'pirate-ship-maker';

/** A saved design: every value, and the format version. */
export function serializeShip(p: ShipParams): string {
  return JSON.stringify({ app: APP, version: FORMAT_VERSION, ship: p }, null, 2);
}

/** Reads a saved design, including files saved before versioning (the bare parameters). */
export function parseShip(json: string): ShipParams | null {
  try {
    const raw = JSON.parse(json) as unknown;
    if (!raw || typeof raw !== 'object') return null;
    const file = raw as RawShip;
    if (file.app !== APP) return upgrade(file, 1);
    const version = versionOf(file.version);
    if (version === null || !file.ship || typeof file.ship !== 'object') return null;
    return upgrade(file.ship as RawShip, version);
  } catch {
    return null;
  }
}

function toBase64Url(text: string): string {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code: string): string {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}
