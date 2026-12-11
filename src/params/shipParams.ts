/**
 * Ship parameters: everything the user can set, and their defaults.
 * The controls that edit them (and their ranges) are in controls.ts.
 */

/** A colour as "#rrggbb". */
export type HexColor = `#${string}`;
export type FlagSymbol = 'skull' | 'swords' | 'hourglass' | 'plain';
export type Figurehead = 'none' | 'kraken' | 'serpent' | 'skull' | 'scroll';

export interface ShipParams {
  // Hull
  length: number;
  beam: number;
  draft: number;
  freeboard: number;
  bowSharpness: number;
  sternFullness: number;
  sheer: number;
  keelRocker: number;
  bowRake: number;
  sternRake: number;
  tumblehome: number;
  bulwarkHeight: number;
  hullColor: HexColor;
  stripeColor: HexColor;
  bottomColor: HexColor;
  deckColor: HexColor;

  // Castles
  sternCastle: boolean;
  sternCastleLength: number;
  sternCastleHeight: number;
  sternWindows: number;
  forecastle: boolean;
  forecastleLength: number;
  forecastleHeight: number;
  castleColor: HexColor;
  trimColor: HexColor;

  // Masts & sails
  mastCount: number;
  mastHeight: number;
  mastRake: number;
  sailTiers: number;
  sailWidth: number;
  sailBillow: number;
  sailColor: HexColor;
  sailWear: number;
  sailEmblem: boolean;
  emblemColor: HexColor;
  mastColor: HexColor;
  crowsNest: boolean;
  jib: boolean;
  bowsprit: boolean;
  bowspritLength: number;

  // Armament
  cannonsPerSide: number;
  cannonSize: number;
  cannonColor: HexColor;
  gunportColor: HexColor;

  // Flag & details
  flag: boolean;
  flagSymbol: FlagSymbol;
  flagColor: HexColor;
  flagSymbolColor: HexColor;
  flagSize: number;
  lanterns: boolean;
  rigging: boolean;

  // Character
  wobble: number;
  seed: number;
  wales: boolean;
  figurehead: Figurehead;
  figureheadColor: HexColor;
  ornateStern: boolean;
  deckClutter: number;
  anchor: boolean;

  // Print
  printLength: number;
  waterlineModel: boolean;
  stand: boolean;
  minThickness: number;
  printKit: boolean;
  pegClearance: number;
  showKitLayout: boolean;
  limitFilaments: boolean;
  filamentCount: number;
  filament1: HexColor;
  filament2: HexColor;
  filament3: HexColor;
  filament4: HexColor;
  filament5: HexColor;
  filament6: HexColor;
  filament7: HexColor;
  filament8: HexColor;
  /**
   * Filaments picked by hand for some of the ship's colours, as
   * "hullColor:2,sailColor:3" (1-based slots; see filamentPicks.ts). Colours
   * not listed are planned automatically. Not a control of its own: the colour
   * rows edit it.
   */
  filamentPicks: string;

  // Scene (not part of the model, but nice to persist)
  showWater: boolean;
  animateSea: boolean;
}

export type ParamKey = keyof ShipParams;

/** The keys whose value has type V. */
type KeysOfType<V> = { [K in ParamKey]: ShipParams[K] extends V ? K : never }[ParamKey];
export type NumberKey = KeysOfType<number>;
export type BooleanKey = KeysOfType<boolean>;
export type ColorKey = KeysOfType<HexColor>;
/** Keys with a fixed set of values (shown as a row of buttons). */
export type ChoiceKey = Exclude<KeysOfType<string>, ColorKey | 'filamentPicks'>;

/** The printer's filament colour slots, in order. */
export const FILAMENT_KEYS = [
  'filament1', 'filament2', 'filament3', 'filament4', 'filament5', 'filament6', 'filament7', 'filament8',
] as const satisfies readonly ColorKey[];
export type FilamentKey = (typeof FILAMENT_KEYS)[number];
export const MAX_FILAMENTS = FILAMENT_KEYS.length;

export const DEFAULT_PARAMS: ShipParams = {
  length: 30,
  beam: 8,
  draft: 3,
  freeboard: 2.2,
  bowSharpness: 0.6,
  sternFullness: 0.6,
  sheer: 1.2,
  keelRocker: 0.55,
  bowRake: 3,
  sternRake: 1.5,
  tumblehome: 0.12,
  bulwarkHeight: 0.9,
  hullColor: '#a86b38',
  stripeColor: '#5e3a1f',
  bottomColor: '#2e2622',
  deckColor: '#c79a62',

  sternCastle: true,
  sternCastleLength: 0.24,
  sternCastleHeight: 2.2,
  sternWindows: 4,
  forecastle: true,
  forecastleLength: 0.16,
  forecastleHeight: 1.4,
  castleColor: '#8c5530',
  trimColor: '#d9b25c',

  mastCount: 3,
  mastHeight: 26,
  mastRake: 4,
  sailTiers: 3,
  sailWidth: 1.6,
  sailBillow: 0.5,
  sailColor: '#ece0c6',
  sailWear: 0.35,
  sailEmblem: true,
  emblemColor: '#8e2a1e',
  mastColor: '#6b4423',
  crowsNest: true,
  jib: true,
  bowsprit: true,
  bowspritLength: 9,

  cannonsPerSide: 6,
  cannonSize: 1,
  cannonColor: '#2a2a2a',
  gunportColor: '#9b2d20',

  flag: true,
  flagSymbol: 'skull',
  flagColor: '#111111',
  flagSymbolColor: '#f2f2f2',
  flagSize: 1,
  lanterns: true,
  rigging: true,

  wobble: 0.35,
  seed: 7,
  wales: true,
  figurehead: 'kraken',
  figureheadColor: '#d4af37',
  ornateStern: true,
  deckClutter: 0.5,
  anchor: true,

  printLength: 200,
  waterlineModel: false,
  stand: false,
  minThickness: 1.2,
  printKit: false,
  pegClearance: 0.15,
  showKitLayout: false,
  limitFilaments: false,
  filamentCount: 4,
  filament1: '#8b5a2b',
  filament2: '#1f1b18',
  filament3: '#f1ead8',
  filament4: '#d4a62a',
  filament5: '#a32a1f',
  filament6: '#c8a06a',
  filament7: '#2f5d9e',
  filament8: '#8c8c8c',
  filamentPicks: '',

  showWater: true,
  animateSea: true,
};
