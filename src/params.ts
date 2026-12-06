/**
 * Ship parameters: the single source of truth for everything the user can tweak.
 *
 * The control schema below drives three things at once:
 *  - the UI panel (labels, ranges, grouping, visibility rules),
 *  - sanitising untrusted input (share links, imported JSON),
 *  - the "randomize" button.
 */

export type FlagSymbol = 'skull' | 'swords' | 'hourglass' | 'plain';
export type Figurehead = 'none' | 'serpent' | 'scroll' | 'skull';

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
  hullColor: string;
  stripeColor: string;
  bottomColor: string;
  deckColor: string;

  // Castles
  sternCastle: boolean;
  sternCastleLength: number;
  sternCastleHeight: number;
  sternWindows: number;
  forecastle: boolean;
  forecastleLength: number;
  forecastleHeight: number;
  castleColor: string;
  trimColor: string;

  // Masts & sails
  mastCount: number;
  mastHeight: number;
  mastRake: number;
  sailTiers: number;
  sailWidth: number;
  sailBillow: number;
  sailColor: string;
  sailWear: number;
  sailEmblem: boolean;
  emblemColor: string;
  mastColor: string;
  crowsNest: boolean;
  jib: boolean;
  bowsprit: boolean;
  bowspritLength: number;

  // Armament
  cannonsPerSide: number;
  cannonSize: number;
  cannonColor: string;
  gunportColor: string;

  // Flag & details
  flag: boolean;
  flagSymbol: FlagSymbol;
  flagColor: string;
  flagSymbolColor: string;
  flagSize: number;
  lanterns: boolean;
  rigging: boolean;

  // Character
  wobble: number;
  seed: number;
  wales: boolean;
  figurehead: Figurehead;
  figureheadColor: string;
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
  filament1: string;
  filament2: string;
  filament3: string;
  filament4: string;
  filament5: string;
  filament6: string;
  filament7: string;
  filament8: string;
  /**
   * Filaments picked by hand for some of the ship's colours, as
   * "hullColor:2,sailColor:3" (1-based slots). Colours not listed are planned
   * automatically. Not a control of its own: the colour rows edit it.
   */
  filamentPicks: string;

  // Scene (not part of the model, but nice to persist)
  showWater: boolean;
  animateSea: boolean;
}

export type ParamKey = keyof ShipParams;

interface BaseControl<K extends ParamKey> {
  key: K;
  label: string;
  hint?: string;
  /** Only show the control when this returns true. */
  visibleIf?: (p: ShipParams) => boolean;
}

export interface RangeControl extends BaseControl<ParamKey> {
  type: 'range';
  min: number;
  max: number;
  step: number;
  unit?: string;
}
export interface ColorControl extends BaseControl<ParamKey> {
  type: 'color';
}
export interface ToggleControl extends BaseControl<ParamKey> {
  type: 'toggle';
}
export interface SelectControl extends BaseControl<ParamKey> {
  type: 'select';
  options: { value: string; label: string }[];
}

export type Control = RangeControl | ColorControl | ToggleControl | SelectControl;

export interface ControlSection {
  id: string;
  title: string;
  /** Sections that only affect the printed model, not the look. */
  open?: boolean;
  controls: Control[];
}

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
  figurehead: 'serpent',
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

const hasMasts = (p: ShipParams) => p.mastCount > 0;
/** Painted symbols (flag, sail emblems) don't print, so they're hidden while matching printer filaments. */
const painted = (p: ShipParams) => !p.limitFilaments;

/** The printer's filament colour slots, in order. */
export const FILAMENT_KEYS = [
  'filament1', 'filament2', 'filament3', 'filament4', 'filament5', 'filament6', 'filament7', 'filament8',
] as const satisfies readonly ParamKey[];
export const MAX_FILAMENTS = FILAMENT_KEYS.length;
/** Describe the printer, not the ship: presets and randomize leave them alone. */
export const FILAMENT_SETTING_KEYS = ['limitFilaments', 'filamentCount', ...FILAMENT_KEYS] as const satisfies readonly ParamKey[];

export const CONTROL_SECTIONS: ControlSection[] = [
  {
    id: 'hull',
    title: 'Hull',
    open: true,
    controls: [
      { key: 'length', label: 'Length', type: 'range', min: 14, max: 50, step: 0.5, unit: 'm' },
      { key: 'beam', label: 'Beam (width)', type: 'range', min: 3.5, max: 18, step: 0.1, unit: 'm' },
      { key: 'draft', label: 'Draft (below water)', type: 'range', min: 1, max: 6, step: 0.1, unit: 'm' },
      { key: 'freeboard', label: 'Freeboard (above water)', type: 'range', min: 0.8, max: 5, step: 0.1, unit: 'm' },
      { key: 'bowSharpness', label: 'Bow sharpness', type: 'range', min: 0, max: 1, step: 0.01 },
      { key: 'sternFullness', label: 'Stern fullness', type: 'range', min: 0, max: 1, step: 0.01 },
      { key: 'sheer', label: 'Sheer (end rise)', type: 'range', min: 0, max: 4, step: 0.05, unit: 'm' },
      { key: 'keelRocker', label: 'Keel rocker', type: 'range', min: 0, max: 1, step: 0.01 },
      { key: 'bowRake', label: 'Bow overhang', type: 'range', min: 0, max: 8, step: 0.1, unit: 'm' },
      { key: 'sternRake', label: 'Stern overhang', type: 'range', min: 0, max: 5, step: 0.1, unit: 'm' },
      { key: 'tumblehome', label: 'Tumblehome', type: 'range', min: 0, max: 0.3, step: 0.01 },
      { key: 'bulwarkHeight', label: 'Bulwark height', type: 'range', min: 0.3, max: 1.8, step: 0.05, unit: 'm' },
      { key: 'hullColor', label: 'Hull', type: 'color' },
      { key: 'stripeColor', label: 'Gun stripe', type: 'color' },
      { key: 'bottomColor', label: 'Below waterline', type: 'color' },
      { key: 'deckColor', label: 'Deck', type: 'color' },
    ],
  },
  {
    id: 'castles',
    title: 'Castles & Cabin',
    controls: [
      { key: 'sternCastle', label: 'Stern castle', type: 'toggle' },
      { key: 'sternCastleLength', label: 'Stern castle length', type: 'range', min: 0.1, max: 0.4, step: 0.01, visibleIf: (p) => p.sternCastle },
      { key: 'sternCastleHeight', label: 'Stern castle height', type: 'range', min: 0.8, max: 5, step: 0.1, unit: 'm', visibleIf: (p) => p.sternCastle },
      { key: 'sternWindows', label: 'Stern windows', type: 'range', min: 0, max: 7, step: 1, visibleIf: (p) => p.sternCastle },
      { key: 'forecastle', label: 'Forecastle', type: 'toggle' },
      { key: 'forecastleLength', label: 'Forecastle length', type: 'range', min: 0.08, max: 0.3, step: 0.01, visibleIf: (p) => p.forecastle },
      { key: 'forecastleHeight', label: 'Forecastle height', type: 'range', min: 0.6, max: 3.5, step: 0.1, unit: 'm', visibleIf: (p) => p.forecastle },
      { key: 'castleColor', label: 'Castle walls', type: 'color', visibleIf: (p) => p.sternCastle || p.forecastle },
      { key: 'trimColor', label: 'Trim', type: 'color' },
    ],
  },
  {
    id: 'rig',
    title: 'Masts & Sails',
    controls: [
      { key: 'mastCount', label: 'Masts', type: 'range', min: 0, max: 3, step: 1 },
      { key: 'mastHeight', label: 'Main mast height', type: 'range', min: 8, max: 42, step: 0.5, unit: 'm', visibleIf: hasMasts },
      { key: 'mastRake', label: 'Mast rake', type: 'range', min: -4, max: 12, step: 0.5, unit: '°', visibleIf: hasMasts },
      { key: 'sailTiers', label: 'Sails per mast', type: 'range', min: 0, max: 3, step: 1, visibleIf: hasMasts },
      { key: 'sailWidth', label: 'Sail width', type: 'range', min: 0.7, max: 2.4, step: 0.05, unit: '× beam', visibleIf: hasMasts },
      { key: 'sailBillow', label: 'Sail billow', type: 'range', min: 0, max: 1, step: 0.01, visibleIf: hasMasts },
      { key: 'sailWear', label: 'Sail wear', type: 'range', min: 0, max: 1, step: 0.01, hint: 'Ragged, torn hems and weathered cloth.', visibleIf: hasMasts },
      { key: 'sailColor', label: 'Sails', type: 'color', visibleIf: hasMasts },
      { key: 'sailEmblem', label: 'Sail emblem (flag symbol)', type: 'toggle', visibleIf: (p) => hasMasts(p) && painted(p) },
      { key: 'emblemColor', label: 'Emblem', type: 'color', visibleIf: (p) => hasMasts(p) && p.sailEmblem && painted(p) },
      { key: 'mastColor', label: 'Masts & spars', type: 'color' },
      { key: 'crowsNest', label: "Crow's nest", type: 'toggle', visibleIf: hasMasts },
      { key: 'bowsprit', label: 'Bowsprit', type: 'toggle' },
      { key: 'bowspritLength', label: 'Bowsprit length', type: 'range', min: 3, max: 16, step: 0.1, unit: 'm', visibleIf: (p) => p.bowsprit },
      { key: 'jib', label: 'Jib sail', type: 'toggle', visibleIf: (p) => p.bowsprit && hasMasts(p) },
    ],
  },
  {
    id: 'cannons',
    title: 'Cannons',
    controls: [
      { key: 'cannonsPerSide', label: 'Cannons per side', type: 'range', min: 0, max: 14, step: 1 },
      { key: 'cannonSize', label: 'Cannon size', type: 'range', min: 0.5, max: 1.8, step: 0.05, visibleIf: (p) => p.cannonsPerSide > 0 },
      { key: 'cannonColor', label: 'Cannons', type: 'color', visibleIf: (p) => p.cannonsPerSide > 0 },
      { key: 'gunportColor', label: 'Gunport lids', type: 'color', visibleIf: (p) => p.cannonsPerSide > 0 },
    ],
  },
  {
    id: 'flag',
    title: 'Flag & Details',
    controls: [
      { key: 'flag', label: 'Flag', type: 'toggle' },
      {
        key: 'flagSymbol',
        label: 'Symbol',
        type: 'select',
        options: [
          { value: 'skull', label: 'Skull' },
          { value: 'swords', label: 'Swords' },
          { value: 'hourglass', label: 'Hourglass' },
          { value: 'plain', label: 'Plain' },
        ],
        visibleIf: (p) => p.flag && painted(p),
      },
      { key: 'flagSize', label: 'Flag size', type: 'range', min: 0.5, max: 2, step: 0.05, visibleIf: (p) => p.flag },
      { key: 'flagColor', label: 'Flag', type: 'color', visibleIf: (p) => p.flag },
      { key: 'flagSymbolColor', label: 'Symbol', type: 'color', visibleIf: (p) => p.flag && p.flagSymbol !== 'plain' && painted(p) },
      { key: 'lanterns', label: 'Stern lanterns', type: 'toggle' },
      { key: 'rigging', label: 'Rigging lines (preview only)', type: 'toggle' },
    ],
  },
  {
    id: 'character',
    title: 'Details & Character',
    controls: [
      { key: 'wobble', label: 'Handmade wobble', type: 'range', min: 0, max: 1, step: 0.01, hint: 'Sagging rails, leaning masts, crooked yards. 0 = perfectly straight.' },
      { key: 'seed', label: 'Wobble seed', type: 'range', min: 1, max: 999, step: 1, hint: 'A different seed gives a different set of imperfections.', visibleIf: (p) => p.wobble > 0 },
      { key: 'wales', label: 'Wales (raised hull bands)', type: 'toggle' },
      {
        key: 'figurehead',
        label: 'Figurehead',
        type: 'select',
        options: [
          { value: 'none', label: 'None' },
          { value: 'serpent', label: 'Serpent' },
          { value: 'scroll', label: 'Scroll' },
          { value: 'skull', label: 'Skull' },
        ],
      },
      { key: 'figureheadColor', label: 'Figurehead', type: 'color', visibleIf: (p) => p.figurehead !== 'none' },
      { key: 'ornateStern', label: 'Ornate stern carvings', type: 'toggle' },
      { key: 'deckClutter', label: 'Deck clutter', type: 'range', min: 0, max: 1, step: 0.05, hint: 'Barrels, crates, rope coils and cannonballs.' },
      { key: 'anchor', label: 'Anchor', type: 'toggle' },
    ],
  },
  {
    id: 'print',
    title: 'Print Settings',
    controls: [
      { key: 'printLength', label: 'Printed length', type: 'range', min: 60, max: 400, step: 5, unit: 'mm' },
      { key: 'minThickness', label: 'Min. wall thickness', type: 'range', min: 0.6, max: 3, step: 0.1, unit: 'mm', hint: 'Sails, flags and spars are thickened to at least this at print size.' },
      { key: 'waterlineModel', label: 'Waterline model (flat bottom)', type: 'toggle', hint: 'Cuts the hull at the waterline so it sits flat on the print bed.' },
      { key: 'stand', label: 'Display stand', type: 'toggle', visibleIf: (p) => !p.waterlineModel },
      { key: 'printKit', label: 'Print as a kit (masts separate)', type: 'toggle', hint: 'Masts (and the jib) print lying flat next to the hull, then plug into keyed sockets in the deck. Stronger masts, far fewer supports.', visibleIf: hasMasts },
      { key: 'pegClearance', label: 'Peg clearance', type: 'range', min: 0, max: 0.5, step: 0.05, unit: 'mm', hint: 'Gap on each side of a peg in its socket. Raise it if pegs are too tight, lower it if they wobble.', visibleIf: (p) => hasMasts(p) && p.printKit },
      { key: 'showKitLayout', label: 'Preview the print layout', type: 'toggle', visibleIf: (p) => hasMasts(p) && p.printKit },
    ],
  },
  {
    id: 'filaments',
    title: 'Printer Filaments',
    controls: [
      {
        key: 'limitFilaments',
        label: "Use only my printer's filaments",
        type: 'toggle',
        hint: 'Every colour becomes the closest filament you have. The preview shows the result, and the 3MF has one part per filament, ready to assign in the slicer.',
      },
      { key: 'filamentCount', label: 'Number of filaments', type: 'range', min: 1, max: MAX_FILAMENTS, step: 1, visibleIf: (p) => p.limitFilaments },
      ...FILAMENT_KEYS.map(
        (key, i): Control => ({ key, label: `Filament ${i + 1}`, type: 'color', visibleIf: (p) => p.limitFilaments && p.filamentCount > i }),
      ),
    ],
  },
  {
    id: 'scene',
    title: 'Scene',
    controls: [
      { key: 'showWater', label: 'Show sea', type: 'toggle' },
      { key: 'animateSea', label: 'Animate waves', type: 'toggle', visibleIf: (p) => p.showWater },
    ],
  },
];

export const ALL_CONTROLS: Control[] = CONTROL_SECTIONS.flatMap((s) => s.controls);

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * Turn arbitrary input (share link, JSON file) into valid params.
 * Unknown keys are dropped, invalid values fall back to the defaults,
 * numbers are clamped and snapped to the control's range.
 */
export function sanitizeParams(raw: unknown, base: ShipParams = DEFAULT_PARAMS): ShipParams {
  const out: ShipParams = { ...base };
  if (!raw || typeof raw !== 'object') return out;
  const input = raw as Record<string, unknown>;
  const target = out as unknown as Record<string, unknown>;

  for (const c of ALL_CONTROLS) {
    const v = input[c.key];
    if (v === undefined) continue;
    switch (c.type) {
      case 'range': {
        const n = typeof v === 'number' ? v : Number(v);
        if (Number.isFinite(n)) {
          const snapped = Math.round((n - c.min) / c.step) * c.step + c.min;
          target[c.key] = clamp(Number(snapped.toFixed(6)), c.min, c.max);
        }
        break;
      }
      case 'color':
        if (typeof v === 'string' && HEX_COLOR.test(v)) target[c.key] = v.toLowerCase();
        break;
      case 'toggle':
        if (typeof v === 'boolean') target[c.key] = v;
        break;
      case 'select':
        if (typeof v === 'string' && c.options.some((o) => o.value === v)) target[c.key] = v;
        break;
    }
  }
  if (typeof input.filamentPicks === 'string') {
    const colorKeys = new Set(ALL_CONTROLS.filter((c) => c.type === 'color').map((c) => c.key as string));
    out.filamentPicks = input.filamentPicks
      .split(',')
      .filter((item) => {
        const [key, slot] = item.split(':');
        return colorKeys.has(key) && /^[1-8]$/.test(slot ?? '');
      })
      .join(',');
  }
  return out;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
