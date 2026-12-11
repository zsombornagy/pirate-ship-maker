/**
 * The control schema: one control per parameter, grouped into the panel's
 * sections. It drives three things at once:
 *  - the UI panel (labels, ranges, grouping, visibility rules),
 *  - sanitising untrusted input (share links, imported files),
 *  - the "randomize" button.
 *
 * Each kind of control can only point at a parameter of the matching type: a
 * slider at a number, a switch at a boolean, a colour picker at a colour, and a
 * choice at one of that parameter's own values. And every parameter (except
 * filamentPicks, which the colour rows edit) must have a control: see the
 * check at the bottom.
 */

import {
  FILAMENT_KEYS,
  MAX_FILAMENTS,
  type BooleanKey,
  type ChoiceKey,
  type ColorKey,
  type NumberKey,
  type ParamKey,
  type ShipParams,
} from './shipParams';

/**
 * What a setting describes. Presets and the randomizer replace the ship but
 * keep your print and view settings.
 */
export type Scope = 'ship' | 'print' | 'view';

interface ControlBase<K extends ParamKey> {
  key: K;
  label: string;
  hint?: string;
  /** Only show the control when this returns true. */
  visibleIf?: (p: ShipParams) => boolean;
  /** Overrides the section's scope. */
  scope?: Scope;
}

export interface RangeControl extends ControlBase<NumberKey> {
  type: 'range';
  min: number;
  max: number;
  step: number;
  unit?: string;
}
export interface ToggleControl extends ControlBase<BooleanKey> {
  type: 'toggle';
}
export interface ColorControl extends ControlBase<ColorKey> {
  type: 'color';
}
/** A choice between a parameter's own values, so a typo in an option is a compile error. */
export type ChoiceControl = {
  [K in ChoiceKey]: ControlBase<K> & { type: 'choice'; options: readonly { value: ShipParams[K]; label: string }[] };
}[ChoiceKey];

export type Control = RangeControl | ToggleControl | ColorControl | ChoiceControl;

export interface ControlSection {
  id: string;
  title: string;
  scope: Scope;
  /** Open when the app starts. */
  open?: boolean;
  controls: readonly Control[];
}

const hasMasts = (p: ShipParams) => p.mastCount > 0;
/** Painted symbols (flag, sail emblems) don't print, so they're hidden while matching printer filaments. */
const painted = (p: ShipParams) => !p.limitFilaments;

const filamentControls = FILAMENT_KEYS.map(
  (key, i) => ({ key, label: `Filament ${i + 1}`, type: 'color', visibleIf: (p) => p.limitFilaments && p.filamentCount > i }) satisfies ColorControl,
);

export const CONTROL_SECTIONS = [
  {
    id: 'hull',
    title: 'Hull',
    scope: 'ship',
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
    scope: 'ship',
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
    scope: 'ship',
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
    scope: 'ship',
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
    scope: 'ship',
    controls: [
      { key: 'flag', label: 'Flag', type: 'toggle' },
      {
        key: 'flagSymbol',
        label: 'Symbol',
        type: 'choice',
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
      { key: 'rigging', label: 'Rigging lines (preview only)', type: 'toggle', scope: 'view' },
    ],
  },
  {
    id: 'character',
    title: 'Details & Character',
    scope: 'ship',
    controls: [
      { key: 'wobble', label: 'Handmade wobble', type: 'range', min: 0, max: 1, step: 0.01, hint: 'Sagging rails, leaning masts, crooked yards. 0 = perfectly straight.' },
      { key: 'seed', label: 'Wobble seed', type: 'range', min: 1, max: 999, step: 1, hint: 'A different seed gives a different set of imperfections.', visibleIf: (p) => p.wobble > 0 },
      { key: 'wales', label: 'Wales (raised hull bands)', type: 'toggle' },
      {
        key: 'figurehead',
        label: 'Figurehead',
        type: 'choice',
        options: [
          { value: 'none', label: 'None' },
          { value: 'kraken', label: 'Kraken' },
          { value: 'serpent', label: 'Serpent' },
          { value: 'skull', label: 'Skull' },
          { value: 'scroll', label: 'Scroll' },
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
    scope: 'print',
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
    scope: 'print',
    controls: [
      {
        key: 'limitFilaments',
        label: "Use only my printer's filaments",
        type: 'toggle',
        hint: 'Every colour becomes the closest filament you have. The preview shows the result, and the 3MF has one part per filament, ready to assign in the slicer.',
      },
      { key: 'filamentCount', label: 'Number of filaments', type: 'range', min: 1, max: MAX_FILAMENTS, step: 1, visibleIf: (p) => p.limitFilaments },
      ...filamentControls,
    ],
  },
  {
    id: 'scene',
    title: 'Scene',
    scope: 'view',
    controls: [
      { key: 'showWater', label: 'Show sea', type: 'toggle' },
      { key: 'animateSea', label: 'Animate waves', type: 'toggle', visibleIf: (p) => p.showWater },
    ],
  },
] as const satisfies readonly ControlSection[];

/** The sections, with each control widened to `Control`. */
export const SECTIONS: readonly ControlSection[] = CONTROL_SECTIONS;
export const ALL_CONTROLS: readonly Control[] = SECTIONS.flatMap((s) => s.controls);

/** Controls of one type, e.g. controlsOfType('color'). */
export function controlsOfType<T extends Control['type']>(type: T): Extract<Control, { type: T }>[] {
  return ALL_CONTROLS.filter((c): c is Extract<Control, { type: T }> => c.type === type);
}

/**
 * Print and view settings: they describe your printer and screen, not the
 * ship, so presets and the randomizer leave them alone.
 */
export const SETTINGS_KEYS: readonly ParamKey[] = SECTIONS.flatMap((s) =>
  s.controls.filter((c) => (c.scope ?? s.scope) !== 'ship').map((c) => c.key),
);

// Compile-time check: every parameter has a control (filamentPicks is edited by the colour rows).
type ControlledKey = (typeof CONTROL_SECTIONS)[number]['controls'][number]['key'];
type Uncontrolled = Exclude<ParamKey, ControlledKey | 'filamentPicks'>;
const everyParamHasAControl: [Uncontrolled] extends [never] ? true : Uncontrolled = true;
void everyParamHasAControl;
