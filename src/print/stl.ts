import type { PrintModel } from './printModel';

/** Binary STL: 80-byte header, uint32 count, then 50 bytes per triangle. */
export function toBinarySTL(model: PrintModel): ArrayBuffer {
  const buffer = new ArrayBuffer(84 + model.triangles * 50);
  const view = new DataView(buffer);
  const header = 'Pirate Ship Maker - binary STL, units: mm';
  for (let i = 0; i < 80; i++) view.setUint8(i, i < header.length ? header.charCodeAt(i) : 0x20);
  view.setUint32(80, model.triangles, true);

  let o = 84;
  for (const part of model.parts) {
    const p = part.positions;
    for (let t = 0; t < p.length; t += 9) {
      // Facet normal from the winding.
      const ux = p[t + 3] - p[t], uy = p[t + 4] - p[t + 1], uz = p[t + 5] - p[t + 2];
      const vx = p[t + 6] - p[t], vy = p[t + 7] - p[t + 1], vz = p[t + 8] - p[t + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      view.setFloat32(o, nx, true);
      view.setFloat32(o + 4, ny, true);
      view.setFloat32(o + 8, nz, true);
      for (let k = 0; k < 9; k++) view.setFloat32(o + 12 + k * 4, p[t + k], true);
      view.setUint16(o + 48, 0, true);
      o += 50;
    }
  }
  return buffer;
}
