/**
 * Vertex welding shared by the 3MF writer and the colour splitter: vertices
 * that print to the same 0.1 µm spot are one vertex. The splitter checks its
 * parts with exactly the weld the 3MF writer will apply.
 */

/** Fixed-precision coordinate; never "-0.0000", which would stop vertices from welding. */
export function fixed4(n: number): string {
  const s = n.toFixed(4);
  return s === '-0.0000' ? '0.0000' : s;
}

/** The key a coordinate welds under once stored as a 32-bit float (as the 3MF writer stores it). */
export const weldKey = (n: number): string => fixed4(Math.fround(n));
