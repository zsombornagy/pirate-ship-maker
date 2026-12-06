import { strToU8, zipSync } from 'fflate';
import type { PrintModel } from './collect';

/**
 * 3MF export (3D Manufacturing Format).
 *
 * Geometry is grouped into one closed part per colour (pass a model collected
 * with `splitColors` so the hull is split too). The parts are wrapped in a
 * single assembly object, so slicers such as PrusaSlicer, Bambu Studio,
 * OrcaSlicer and Elegoo Slicer load one model made of parts that stay lined up,
 * and you assign a filament to each part.
 */

interface MeshObject {
  name: string;
  /**
   * The source meshes in this object. Vertices are welded within each shell
   * only: welding across shells would stitch touching parts together into a
   * non-manifold mesh.
   */
  shells: Float32Array[];
  /** One colour per triangle, across all shells in order. */
  triColors: string[];
  multiColor: boolean;
}

export interface ThreeMFOptions {
  title?: string;
  /**
   * The printer's filament colours, in slot order. Parts are then named and
   * ordered by filament ("Filament 2 #c8a06a: deck, crate") so they are easy to
   * assign in the slicer.
   */
  filaments?: string[] | null;
}

export function to3MF(model: PrintModel, options: ThreeMFOptions = {}): Uint8Array {
  const title = options.title ?? 'Pirate ship';
  const filaments = options.filaments?.map((c) => c.toLowerCase()) ?? null;
  // Group single-colour parts by colour; keep multi-colour parts on their own.
  const objects: MeshObject[] = [];
  const byColor = new Map<string, { shells: Float32Array[]; tris: number; names: Set<string> }>();
  for (const part of model.parts) {
    if (part.triColors.length === 0) continue;
    if (part.multiColor) {
      objects.push({ name: part.name, shells: [part.positions], triColors: part.triColors, multiColor: true });
      continue;
    }
    const color = part.triColors[0];
    let g = byColor.get(color);
    if (!g) byColor.set(color, (g = { shells: [], tris: 0, names: new Set() }));
    g.shells.push(part.positions);
    g.tris += part.triColors.length;
    g.names.add(part.name.replace(/ #[0-9a-f]{6}$/, '').replace(/-\d+$/, ''));
  }
  // Biggest part first, or in filament order when we know the filaments.
  const groups = [...byColor].sort((a, b) =>
    filaments ? slot(filaments, a[0]) - slot(filaments, b[0]) : b[1].tris - a[1].tris,
  );
  groups.forEach(([color, g], i) => {
    const label = filaments && slot(filaments, color) < filaments.length ? `Filament ${slot(filaments, color) + 1}` : `Colour ${i + 1}`;
    const names = [...g.names];
    objects.push({
      name: `${label} ${color}: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ', …' : ''}`,
      shells: g.shells,
      triColors: new Array(g.tris).fill(color),
      multiColor: false,
    });
  });

  const palette: string[] = [];
  const paletteIndex = new Map<string, number>();
  const colorId = (c: string) => {
    let i = paletteIndex.get(c);
    if (i === undefined) {
      i = palette.length;
      palette.push(c);
      paletteIndex.set(c, i);
    }
    return i;
  };

  const MATERIALS_ID = 1;
  const parts: string[] = [];
  const objectIds: number[] = [];
  let nextId = 2;
  for (const obj of objects) {
    const id = nextId++;
    objectIds.push(id);
    parts.push(meshObjectXml(id, obj, MATERIALS_ID, colorId));
  }
  const assemblyId = nextId++;

  const materialsXml =
    `<basematerials id="${MATERIALS_ID}">` +
    palette
      .map((c, i) => {
        const label = filaments && slot(filaments, c) < filaments.length ? `Filament ${slot(filaments, c) + 1}` : `Colour ${i + 1}`;
        return `<base name="${label} ${c}" displaycolor="${c.toUpperCase()}FF"/>`;
      })
      .join('') +
    `</basematerials>`;

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">` +
    `<metadata name="Title">${escapeXml(title)}</metadata>` +
    `<metadata name="Application">Pirate Ship Maker</metadata>` +
    `<resources>${materialsXml}${parts.join('')}` +
    `<object id="${assemblyId}" type="model" name="${escapeXml(title)}"><components>` +
    objectIds.map((id) => `<component objectid="${id}"/>`).join('') +
    `</components></object></resources>` +
    `<build><item objectid="${assemblyId}"/></build></model>`;

  return zipSync(
    {
      '[Content_Types].xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
          `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
          `<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`,
      ),
      '_rels/.rels': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
      ),
      '3D/3dmodel.model': strToU8(xml),
    },
    { level: 6 },
  );
}

function slot(filaments: string[], color: string): number {
  const i = filaments.indexOf(color.toLowerCase());
  return i < 0 ? filaments.length : i;
}

function meshObjectXml(id: number, obj: MeshObject, pid: number, colorId: (c: string) => number): string {
  const verts: string[] = [];
  const tris: string[] = [];
  const baseColor = colorId(obj.triColors[0]);
  let t = 0; // triangle counter across shells, for triColors
  for (const p of obj.shells) {
    // Weld identical vertices within this shell (3MF wants an indexed mesh).
    const vertIndex = new Map<string, number>();
    const vid = (k: number) => {
      const x = fmt(p[k]), y = fmt(p[k + 1]), z = fmt(p[k + 2]);
      const key = `${x},${y},${z}`;
      let i = vertIndex.get(key);
      if (i === undefined) {
        i = verts.length;
        vertIndex.set(key, i);
        verts.push(`<vertex x="${x}" y="${y}" z="${z}"/>`);
      }
      return i;
    };
    for (let k = 0; k < p.length; k += 9, t++) {
      const a = vid(k), b = vid(k + 3), c = vid(k + 6);
      if (a === b || b === c || a === c) continue; // collapsed by welding
      tris.push(
        obj.multiColor
          ? `<triangle v1="${a}" v2="${b}" v3="${c}" pid="${pid}" p1="${colorId(obj.triColors[t])}"/>`
          : `<triangle v1="${a}" v2="${b}" v3="${c}"/>`,
      );
    }
  }
  return (
    `<object id="${id}" type="model" pid="${pid}" pindex="${baseColor}" name="${escapeXml(obj.name)}">` +
    `<mesh><vertices>${verts.join('')}</vertices><triangles>${tris.join('')}</triangles></mesh></object>`
  );
}

/** Fixed-precision number; avoids "-0.0000", which would stop vertices from welding. */
function fmt(n: number): string {
  const s = n.toFixed(4);
  return s === '-0.0000' ? '0.0000' : s;
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[ch]!);
}
