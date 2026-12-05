/**
 * Deterministic randomness for the "handmade wobble".
 *
 * Everything that looks hand-made (sagging rails, leaning masts, crooked
 * yards…) is driven by the ship's seed, so the same parameters always give
 * exactly the same ship: share links and prints reproduce perfectly.
 */

/** Small, fast, seedable PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Independent random stream per (seed, label), so adding a part never reshuffles the others. */
export function rngFor(seed: number, label: string): () => number {
  return mulberry32((seed * 2654435761) ^ hashString(label));
}

/** Random value in [-1, 1). */
export function signed(rng: () => number): number {
  return rng() * 2 - 1;
}

/**
 * Smooth 1D noise on [0, 1]: a few sine waves with random phases.
 * Returns values roughly in [-1, 1].
 */
export function smoothNoise(seed: number, label: string, frequency = 3): (t: number) => number {
  const rng = rngFor(seed, label);
  const waves = [1, 2.3, 4.1].map((f, i) => ({
    f: f * frequency * (0.8 + 0.4 * rng()),
    phase: rng() * Math.PI * 2,
    amp: 1 / (i + 1.4),
  }));
  const norm = waves.reduce((s, w) => s + w.amp, 0);
  return (t) => waves.reduce((s, w) => s + w.amp * Math.sin(2 * Math.PI * w.f * t + w.phase), 0) / norm;
}

/** Hash of integers to [0, 1), for per-plank colour variation. */
export function hash01(...n: number[]): number {
  let h = 2166136261;
  for (const v of n) h = Math.imul(h ^ (v | 0), 16777619) ^ (h >>> 13);
  return ((Math.imul(h ^ (h >>> 16), 2246822507) >>> 0) % 100000) / 100000;
}
