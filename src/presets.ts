import { ALL_CONTROLS, DEFAULT_PARAMS, FILAMENT_SETTING_KEYS, sanitizeParams, type ShipParams } from './params';

export interface Preset {
  id: string;
  name: string;
  params: Partial<ShipParams>;
}

export const PRESETS: Preset[] = [
  {
    id: 'brigantine',
    name: 'Brigantine',
    params: {
      ...DEFAULT_PARAMS,
      mastCount: 2,
      mastHeight: 24,
      length: 26,
      beam: 7,
      cannonsPerSide: 5,
      sternCastleHeight: 1.8,
      forecastle: false,
    },
  },
  {
    id: 'classic',
    name: 'Classic',
    params: {
      ...DEFAULT_PARAMS,
      hullColor: '#5a3a22',
      stripeColor: '#d9a441',
      bottomColor: '#7a2e1f',
      deckColor: '#a8794a',
      castleColor: '#45291a',
      trimColor: '#d4af37',
      sailColor: '#efe6cf',
      mastColor: '#3b2616',
      sailEmblem: false,
      sailWear: 0.1,
      gunportColor: '#45291a',
    },
  },
  {
    id: 'sloop',
    name: 'Sloop',
    params: {
      length: 17,
      beam: 5.2,
      draft: 2,
      freeboard: 1.3,
      bowSharpness: 0.8,
      sternFullness: 0.35,
      sheer: 0.7,
      keelRocker: 0.45,
      bowRake: 2.5,
      sternRake: 1,
      tumblehome: 0.05,
      bulwarkHeight: 0.7,
      hullColor: '#1c1c1f',
      stripeColor: '#9e2a2b',
      bottomColor: '#d8cfb8',
      deckColor: '#b08a5a',
      sternCastle: true,
      sternCastleLength: 0.18,
      sternCastleHeight: 1,
      sternWindows: 2,
      forecastle: false,
      mastCount: 1,
      mastHeight: 19,
      mastRake: 5,
      sailTiers: 2,
      sailWidth: 1.7,
      sailBillow: 0.6,
      sailColor: '#e9dfc7',
      sailEmblem: false,
      sailWear: 0.45,
      gunportColor: '#1c1c1f',
      bowsprit: true,
      bowspritLength: 7,
      jib: true,
      cannonsPerSide: 3,
      cannonSize: 0.8,
      flagSymbol: 'swords',
      wobble: 0.55,
      seed: 21,
      figurehead: 'skull',
      figureheadColor: '#e8dcc0',
      ornateStern: false,
      deckClutter: 0.7,
    },
  },
  {
    id: 'galleon',
    name: 'Galleon',
    params: {
      length: 44,
      beam: 11.5,
      draft: 4.2,
      freeboard: 3.4,
      bowSharpness: 0.45,
      sternFullness: 0.85,
      sheer: 2,
      keelRocker: 0.6,
      bowRake: 5.5,
      sternRake: 2.5,
      tumblehome: 0.2,
      bulwarkHeight: 1.1,
      hullColor: '#6b3f22',
      stripeColor: '#2e4a7d',
      bottomColor: '#d8cfb8',
      deckColor: '#b9895a',
      sternCastle: true,
      sternCastleLength: 0.3,
      sternCastleHeight: 4,
      sternWindows: 6,
      forecastle: true,
      forecastleLength: 0.18,
      forecastleHeight: 2.4,
      castleColor: '#7a2121',
      trimColor: '#e2b83b',
      mastCount: 3,
      mastHeight: 34,
      mastRake: 3,
      sailTiers: 3,
      sailWidth: 1.45,
      sailBillow: 0.55,
      sailColor: '#f4ecd8',
      sailEmblem: true,
      emblemColor: '#7a2121',
      sailWear: 0.15,
      gunportColor: '#7a2121',
      bowspritLength: 13,
      cannonsPerSide: 11,
      cannonSize: 1.1,
      cannonColor: '#2c2c2c',
      flagSymbol: 'skull',
      flagSize: 1.4,
      wobble: 0.2,
      seed: 3,
      figurehead: 'scroll',
      figureheadColor: '#e2b83b',
      ornateStern: true,
      deckClutter: 0.55,
    },
  },
  {
    id: 'ghost',
    name: 'Ghost Ship',
    params: {
      ...DEFAULT_PARAMS,
      hullColor: '#2f3a38',
      stripeColor: '#55706a',
      bottomColor: '#1d2423',
      deckColor: '#4c5654',
      castleColor: '#27302e',
      trimColor: '#8fd6b8',
      sailColor: '#a9d8c6',
      mastColor: '#202826',
      cannonColor: '#3c4744',
      flagColor: '#0f1514',
      flagSymbolColor: '#8fd6b8',
      flagSymbol: 'hourglass',
      emblemColor: '#5f9c88',
      sailWear: 1,
      gunportColor: '#27302e',
      sailBillow: 0.85,
      mastRake: 9,
      wobble: 0.95,
      seed: 13,
      figurehead: 'serpent',
      figureheadColor: '#8fd6b8',
      deckClutter: 0.35,
    },
  },
];

export function presetParams(preset: Preset, keepScene: ShipParams): ShipParams {
  const merged = sanitizeParams({ ...DEFAULT_PARAMS, ...preset.params });
  // Presets describe ships, not how you print or view them.
  return {
    ...merged,
    printLength: keepScene.printLength,
    minThickness: keepScene.minThickness,
    waterlineModel: keepScene.waterlineModel,
    stand: keepScene.stand,
    printKit: keepScene.printKit,
    pegClearance: keepScene.pegClearance,
    showKitLayout: keepScene.showKitLayout,
    ...Object.fromEntries(FILAMENT_SETTING_KEYS.map((k) => [k, keepScene[k]])),
    showWater: keepScene.showWater,
    animateSea: keepScene.animateSea,
    rigging: keepScene.rigging,
  };
}

/** Hand-picked palettes so random ships look intentional rather than clownish. */
const PALETTES: Partial<ShipParams>[] = [
  { hullColor: '#5a3a22', stripeColor: '#d9a441', bottomColor: '#7a2e1f', deckColor: '#a8794a', castleColor: '#45291a', trimColor: '#d4af37', sailColor: '#efe6cf', mastColor: '#3b2616' },
  { hullColor: '#1c1c1f', stripeColor: '#9e2a2b', bottomColor: '#d8cfb8', deckColor: '#b08a5a', castleColor: '#2a1f1a', trimColor: '#c9a227', sailColor: '#e9dfc7', mastColor: '#2b2118' },
  { hullColor: '#20324d', stripeColor: '#e0c068', bottomColor: '#a33a2a', deckColor: '#b9895a', castleColor: '#1a2638', trimColor: '#e0c068', sailColor: '#f6f1e3', mastColor: '#3a2a1c' },
  { hullColor: '#6b3f22', stripeColor: '#2e4a7d', bottomColor: '#d8cfb8', deckColor: '#b9895a', castleColor: '#7a2121', trimColor: '#e2b83b', sailColor: '#f4ecd8', mastColor: '#3b2616' },
  { hullColor: '#2f3a38', stripeColor: '#55706a', bottomColor: '#1d2423', deckColor: '#4c5654', castleColor: '#27302e', trimColor: '#8fd6b8', sailColor: '#a9d8c6', mastColor: '#202826' },
  { hullColor: '#7b1e1e', stripeColor: '#141414', bottomColor: '#141414', deckColor: '#a8794a', castleColor: '#141414', trimColor: '#d4af37', sailColor: '#1d1d1d', mastColor: '#1a1a1a' },
];

const FLAG_COLORS = [
  { flagColor: '#111111', flagSymbolColor: '#f2f2f2' },
  { flagColor: '#8b1a1a', flagSymbolColor: '#111111' },
  { flagColor: '#111111', flagSymbolColor: '#d4af37' },
];

/** Random ship. Shape keys are uniform in range; colors come from curated palettes. */
export function randomParams(current: ShipParams, rnd: () => number = Math.random): ShipParams {
  const raw: Record<string, unknown> = { ...current };
  const skip = new Set<string>(['printLength', 'minThickness', 'waterlineModel', 'stand', 'printKit', 'pegClearance', 'showKitLayout', ...FILAMENT_SETTING_KEYS, 'showWater', 'animateSea', 'rigging']);
  for (const c of ALL_CONTROLS) {
    if (skip.has(c.key)) continue;
    if (c.type === 'range') {
      // Bias towards the middle of the range: average of two samples.
      const t = (rnd() + rnd()) / 2;
      raw[c.key] = c.min + t * (c.max - c.min);
    } else if (c.type === 'toggle') {
      raw[c.key] = rnd() < 0.7;
    } else if (c.type === 'select') {
      raw[c.key] = c.options[Math.floor(rnd() * c.options.length)].value;
    }
  }
  // Width follows length: picked on its own, long ships came out as thin as canoes.
  // Beam is 30–42% of the hull's overall length (the default ship is about 23%).
  const maxBeam = 18;
  const ratio = 0.3 + 0.12 * rnd();
  const overall = (raw.length as number) + (raw.bowRake as number) + (raw.sternRake as number);
  raw.beam = Math.min(maxBeam, ratio * overall);
  // A very long hull would need more beam than the slider allows: shorten it instead.
  if (raw.beam === maxBeam) raw.length = Math.max(14, maxBeam / ratio - (raw.bowRake as number) - (raw.sternRake as number));
  // A ship without sails is a sad ship.
  raw.mastCount = 1 + Math.floor(rnd() * 3);
  raw.sailTiers = 1 + Math.floor(rnd() * 3);
  Object.assign(raw, PALETTES[Math.floor(rnd() * PALETTES.length)]);
  Object.assign(raw, FLAG_COLORS[Math.floor(rnd() * FLAG_COLORS.length)]);
  // A new ship gets a fresh filament plan; hand-picked filaments belonged to the old one.
  raw.filamentPicks = '';
  return sanitizeParams(raw, current);
}
