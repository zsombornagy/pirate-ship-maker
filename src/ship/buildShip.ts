import * as THREE from 'three';
import type { ShipParams } from '../params/shipParams';
import { lerp } from '../math';
import { boxAt, cylinderBetween, thickSurface, prism, offsetConvex } from './geometry';
import { planFilaments, snapParamColors, snapSceneColors } from './filaments';
import { colorHull, HullShape, type HullRegion, type Socket } from './hull';
import { makeFlagTexture, makeSailTexture } from './flagTexture';
import { addAnchor, addBalustrades, addDeckClutter, addFigurehead, addOrnateStern, addTaffrail, addWales, type PartKit } from './details';
import { rngFor, signed } from './random';

/**
 * Assemble the whole ship from the parameter set.
 *
 * Every mesh is a closed solid (cylinders, boxes, lathes, thick surfaces and the
 * lofted hull), so the union of all of them is printable. Parts that cannot be
 * printed (rigging lines, lights) are tagged with `userData.printable = false`.
 */

export interface BuiltShip {
  group: THREE.Group;
  hull: HullShape;
  /** Model units → millimetres at the chosen print size (approximate, see estimateOverallLength). */
  mmPerUnit: number;
  dispose(): void;
}

/** Bow-sprit tip to stern, used to pick the print scale before building. */
export function estimateOverallLength(p: ShipParams): number {
  const bowsprit = p.bowsprit ? p.bowspritLength * Math.cos(THREE.MathUtils.degToRad(18)) : 0;
  return p.length + p.bowRake + p.sternRake + bowsprit;
}

/** Mast stations (stern → bow) and relative heights for 1–3 masts. */
function mastLayout(count: number): { t: number; scale: number; main: boolean }[] {
  switch (count) {
    case 1:
      return [{ t: 0.56, scale: 1, main: true }];
    case 2:
      return [
        { t: 0.36, scale: 1, main: true },
        { t: 0.66, scale: 0.88, main: false },
      ];
    case 3:
      return [
        { t: 0.25, scale: 0.72, main: false },
        { t: 0.5, scale: 1, main: true },
        { t: 0.74, scale: 0.86, main: false },
      ];
    default:
      return [];
  }
}

/**
 * Cross-section of a mast peg in the mast's local (x, z) plane: a rectangle
 * with a point towards the bow, so it only fits the socket one way round.
 */
function pegOutline(w: number, l: number): THREE.Vector2[] {
  return [
    new THREE.Vector2(-w / 2, -l / 2),
    new THREE.Vector2(w / 2, -l / 2),
    new THREE.Vector2(w / 2, l / 2 - 0.35 * w),
    new THREE.Vector2(0, l / 2),
    new THREE.Vector2(-w / 2, l / 2 - 0.35 * w),
  ];
}

export function buildShip(params: ShipParams): BuiltShip {
  // With a filament palette, the ship is built in the printer's colours, and
  // shows only what prints: the sail emblems and flag symbol are just paint.
  const plan = planFilaments(params);
  const p: ShipParams = plan ? { ...snapParamColors(params, plan), sailEmblem: false, flagSymbol: 'plain' } : params;
  const group = new THREE.Group();
  group.name = 'ship';
  const disposables: { dispose(): void }[] = [];

  const mmPerUnit = p.printLength / estimateOverallLength(p);
  /** Minimum printable thickness in model units. */
  const minT = p.minThickness / mmPerUnit;

  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const mat = (color: string, opts: THREE.MeshStandardMaterialParameters = {}) => {
    const key = color + JSON.stringify(opts);
    let m = materials.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...opts });
      materials.set(key, m);
      disposables.push(m);
    }
    return m;
  };

  const add = (
    geom: THREE.BufferGeometry,
    material: THREE.Material,
    name: string,
    parent: THREE.Object3D = group,
    printColor?: string,
  ) => {
    const mesh = new THREE.Mesh(geom, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (printColor) mesh.userData.printColor = printColor;
    parent.add(mesh);
    disposables.push(geom);
    return mesh;
  };

  // ---------------------------------------------------------------- hull
  const hullWall = Math.max(0.22, minT * 1.4);
  const hull = new HullShape(p, hullWall);
  const solid = hull.buildSolid();
  const c = (hex: string) => new THREE.Color(hex);
  const regionColors: Record<HullRegion, THREE.Color> = {
    bottom: c(p.bottomColor),
    hull: c(p.hullColor),
    stripe: c(p.stripeColor),
    castle: c(p.castleColor),
    trim: c(p.trimColor),
    inner: c(p.hullColor), // drawn a little darker (see colorHull), printed in the hull colour
    deck: c(p.deckColor),
  };
  const hullGeom = colorHull(solid, regionColors);
  disposables.push(solid.geometry);
  const hullMesh = add(hullGeom, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), 'hull');
  disposables.push(hullMesh.material as THREE.Material);
  // Keep the indexed solid around for exporters/tests that want topology.
  hullMesh.userData.solid = solid.geometry;
  // Colour bands are split off as shells this thick for multi-filament prints (a bit over 2 layers by default).
  hullMesh.userData.skinDepth = hullWall * 0.3;

  const wood = mat(p.mastColor);
  const trim = mat(p.trimColor, { metalness: 0.45, roughness: 0.45 });
  const dark = mat('#140d08');

  const kit: PartKit = { p, hull, minT, mat, add };
  /** Handmade wobble: a seeded random offset in [-amount, amount] * wobble. */
  const wobbler = (label: string) => {
    const rng = rngFor(p.seed, label);
    return (amount: number) => p.wobble * amount * signed(rng);
  };
  if (p.wales) addWales(kit);
  /** Places on deck that clutter must keep clear of (t along the hull, radius in metres). */
  const keepClear: { t: number; radius: number }[] = [];

  // ---------------------------------------------------------------- deck details
  const layout = p.mastCount > 0 ? mastLayout(p.mastCount) : [];
  const deckDetailTs: number[] = [];
  for (let i = 0; i + 1 < layout.length; i++) deckDetailTs.push((layout[i].t + layout[i + 1].t) / 2);
  if (layout.length < 2) deckDetailTs.push(0.42);
  for (const t of deckDetailTs) {
    const st = hull.station(t);
    if (st.deckY - st.sheerY > 0.2) continue; // skip on castles
    const w = hull.innerHalfWidth(t, st) * 0.7;
    const hatch = boxAt(new THREE.Vector3(0, st.deckY + 0.15, hull.deckZ(t, st)), w, 0.5, Math.min(2.2, p.length * 0.06));
    keepClear.push({ t, radius: 1.3 });
    add(hatch, mat(new THREE.Color(p.deckColor).multiplyScalar(0.7).getStyle()), 'hatch', group, p.deckColor);
  }

  if (p.sternCastle) {
    // Ship's wheel on the stern castle.
    const t = p.sternCastleLength * 0.62;
    const st = hull.station(t);
    keepClear.push({ t, radius: 1.3 });
    const r = 0.75;
    const tube = Math.max(0.09, minT * 0.55);
    const wheelY = st.deckY + 1.15;
    const z = hull.deckZ(t, st);
    const wheel = new THREE.TorusGeometry(r, tube, 8, 24);
    wheel.translate(0, wheelY, z);
    add(wheel, wood, 'wheel');
    add(boxAt(new THREE.Vector3(0, st.deckY + 0.55, z - 0.35), 0.45, 1.3, 0.45), wood, 'wheel-stand');
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI;
      const d = new THREE.Vector3(Math.cos(a) * (r + 0.15), Math.sin(a) * (r + 0.15), 0);
      add(cylinderBetween(new THREE.Vector3(0, wheelY, z).sub(d), new THREE.Vector3(0, wheelY, z).add(d), tube * 0.8, tube * 0.8, 6), wood, 'wheel-spoke');
    }
    add(cylinderBetween(new THREE.Vector3(0, wheelY, z - 0.4), new THREE.Vector3(0, wheelY, z + 0.1), tube * 1.4), wood, 'wheel-hub');
  }

  // ---------------------------------------------------------------- rudder
  {
    const st0 = hull.station(0);
    const yBottom = p.waterlineModel ? 0 : st0.keelY - 0.2;
    const yTop = st0.sheerY - 0.6;
    const chord = Math.max(1, p.length * 0.04);
    const rudder = thickSurface(
      (u, v) => {
        const y = lerp(yBottom, yTop, v);
        const zHull = hull.zAt(0, Math.max(y, st0.keelY), st0);
        return new THREE.Vector3(0, y, zHull + 0.3 - u * chord * (1 - 0.5 * v));
      },
      new THREE.Vector3(1, 0, 0),
      Math.max(0.3, minT),
      2,
      6,
    );
    add(rudder, mat(p.hullColor), 'rudder');
  }

  // ---------------------------------------------------------------- cannons
  if (p.cannonsPerSide > 0) {
    const n = p.cannonsPerSide;
    const cs = p.cannonSize;
    const iron = mat(p.cannonColor, { metalness: 0.6, roughness: 0.4 });
    const portMat = mat(p.gunportColor);
    const t0 = 0.22, t1 = 0.78;
    const jitter = wobbler('cannons');
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.5 : lerp(t0, t1, i / (n - 1));
      const st = hull.station(t);
      const y = st.sheerY - hull.stripe.offset - hull.stripe.width / 2;
      const x = hull.xAt(t, y, st);
      const z = hull.zAt(t, y, st);
      const portSize = 0.62 * cs;
      const r = Math.max(0.17 * cs, minT * 0.6);
      for (const side of [1, -1]) {
        const ps = portSize * (1 + jitter(0.15));
        const py = y + jitter(0.06);
        // Coloured frame, dark opening, and a lid hinged open above the port.
        add(boxAt(new THREE.Vector3(side * (x - 0.08), py, z), 0.22, ps * 1.3, ps * 1.3), portMat, 'gunport-frame', group, p.gunportColor);
        add(boxAt(new THREE.Vector3(side * (x - 0.05), py, z), 0.3, ps, ps), dark, 'gunport', group, '#140d08');
        const lidT = Math.max(0.1, minT);
        // The lid hangs from a hinge at the top of the port and swings outward.
        const lid = new THREE.BoxGeometry(lidT, ps * 1.25, ps * 1.25)
          .translate((side * lidT) / 2, (-ps * 1.25) / 2, 0)
          .rotateZ(side * (1.95 + jitter(0.2)))
          .translate(side * (x + 0.02), py + ps * 0.65, z);
        add(lid, portMat, 'gunport-lid', group, p.gunportColor);
        // Each barrel aims a little differently when the wobble is up.
        const breech = new THREE.Vector3(side * (x - 0.4), y, z);
        const aim = new THREE.Vector3(side, jitter(0.12), jitter(0.18)).normalize();
        const muzzle = breech.clone().addScaledVector(aim, 1.0 * cs + 0.4);
        add(cylinderBetween(breech, muzzle, r * 1.15, r, 10), iron, 'cannon');
        const ringStart = muzzle.clone().addScaledVector(aim, -0.15 * cs);
        add(cylinderBetween(ringStart, muzzle, r * 1.3, r * 1.3, 10), iron, 'cannon');
      }
    }
  }

  // ---------------------------------------------------------------- stern windows & lanterns
  const st0 = hull.station(0);
  const sternZ = hull.sternZ();
  if (p.sternCastle && p.sternWindows > 0) {
    const n = p.sternWindows;
    const xTop = hull.xAt(0, st0.deckY, st0);
    const span = xTop * 2 * 0.78;
    const cell = span / n;
    const w = Math.min(1.3, cell * 0.68);
    const castleH = st0.deckY - st0.sheerY;
    const h = Math.min(1.9, castleH * 0.55);
    const y = st0.sheerY + castleH * 0.5;
    const glass = mat('#ffcf73', { emissive: '#ff9d2e', emissiveIntensity: 0.9, roughness: 0.3 });
    const jitter = wobbler('windows');
    for (let i = 0; i < n; i++) {
      const x = -span / 2 + cell * (i + 0.5);
      const wy = y + jitter(0.12);
      const z = hull.zAt(0, wy, st0);
      const ww = w * (1 + jitter(0.12));
      const wh = h * (1 + jitter(0.1));
      const crooked = (g: THREE.BufferGeometry, zz: number) =>
        g.rotateZ(jitter(0.12)).translate(x, wy, zz);
      // Outer faces stand just proud of the transom; the boxes run well into the
      // (solid) castle, since the triangulated transom can sit a little inside zAt.
      add(crooked(new THREE.BoxGeometry(ww + 0.28, wh + 0.28, 0.8), z + 0.2), trim, 'window-frame', group, p.trimColor);
      add(crooked(new THREE.BoxGeometry(ww, wh, 0.8), z + 0.13), glass, 'window', group, '#ffcf73');
    }
  }

  if (p.lanterns) {
    const lamp = mat('#ffd27a', { emissive: '#ffb347', emissiveIntensity: 1.2, roughness: 0.3 });
    // Lanterns stand on the side rails near the stern (not over the open deck).
    const lt = 0.025;
    const lst = hull.station(lt);
    const railMid = (hull.innerHalfWidth(lt, lst) + hull.xAt(lt, lst.deckY, lst)) / 2;
    const railZ = hull.zAt(lt, lst.deckY, lst);
    const lean = wobbler('lanterns');
    for (const s of [-1, 1]) {
      const base = new THREE.Vector3(s * railMid, lst.railY - 0.25, railZ);
      const postTop = base.clone().add(new THREE.Vector3(s * lean(0.3) * 0.5, 1.35, lean(0.15)));
      add(cylinderBetween(base, postTop, Math.max(0.1, minT * 0.6)), wood, 'lantern-post');
      const body = cylinderBetween(postTop, postTop.clone().add(new THREE.Vector3(0, 0.75, 0)), 0.32, 0.38, 8);
      add(body, lamp, 'lantern', group, '#ffd27a');
      const cap = cylinderBetween(postTop.clone().add(new THREE.Vector3(0, 0.75, 0)), postTop.clone().add(new THREE.Vector3(0, 1.15, 0)), 0.42, 0.06, 8);
      add(cap, trim, 'lantern-cap', group, p.trimColor);
    }
    const glow = new THREE.PointLight('#ffb347', 30, 14, 2);
    glow.position.set(0, st0.railY + 1.6, sternZ - 0.5);
    glow.userData.printable = false;
    group.add(glow);
  }

  // ---------------------------------------------------------------- bowsprit
  let bowspritTip: THREE.Vector3 | null = null;
  let bowspritBase: THREE.Vector3 | null = null;
  if (p.bowsprit) {
    const t = 0.94;
    const st = hull.station(t);
    const stem = new THREE.Vector3(0, st.deckY + 0.4, hull.deckZ(t, st));
    const ang = THREE.MathUtils.degToRad(18);
    const bend = wobbler('bowsprit');
    const dir = new THREE.Vector3(bend(0.05), Math.sin(ang) + bend(0.04), Math.cos(ang)).normalize();
    const tip = stem.clone().addScaledVector(dir, p.bowspritLength);
    const r = Math.max(0.3, minT * 0.9);
    // Run the heel back until it is buried in the deck: a steep sheer or a
    // raked bow can leave the deck well below the stem.
    let back = 1.5;
    while (back < 12 && stem.y - back * dir.y > hull.deckYAtZ(stem.z - back * dir.z) - r) back += 0.25;
    const base = stem.clone().addScaledVector(dir, -back);
    add(cylinderBetween(base, tip, r, r * 0.55, 10), wood, 'bowsprit');
    bowspritTip = tip;
    bowspritBase = stem.clone().addScaledVector(dir, 0.5);
  }

  // ---------------------------------------------------------------- masts, yards, sails
  const sailTex = makeSailTexture(p.sailColor, p.sailWear, p.sailEmblem ? p.flagSymbol : null, p.emblemColor, p.seed);
  disposables.push(sailTex);
  const sailMat = new THREE.MeshStandardMaterial({ map: sailTex, roughness: 0.95 });
  disposables.push(sailMat);
  const plainSail = mat(p.sailColor, { roughness: 0.95 });
  const sailT = Math.max(0.05, minT);
  const mastTops: THREE.Vector3[] = [];
  const mastPoint = (mast: THREE.Object3D, y: number) => mast.localToWorld(new THREE.Vector3(0, y, 0));
  const sockets: Socket[] = [];
  const masts: { obj: THREE.Group; H: number; t: number }[] = [];

  for (const [mi, m] of layout.entries()) {
    const st = hull.station(m.t);
    keepClear.push({ t: m.t, radius: 1.2 });
    const H = p.mastHeight * m.scale;
    const jitter = wobbler(`mast-${mi}`);
    const mast = new THREE.Group();
    mast.name = 'mast-group';
    mast.position.set(0, st.deckY, st.z);
    // A bit of extra rake and a sideways lean: nothing on this ship is quite plumb.
    mast.rotation.x = -THREE.MathUtils.degToRad(p.mastRake + jitter(3));
    mast.rotation.z = THREE.MathUtils.degToRad(jitter(2.5));
    group.add(mast);
    mast.updateMatrixWorld(true);
    masts.push({ obj: mast, H, t: m.t });

    const rb = Math.max(H * 0.017, minT * 0.9);
    const rt = Math.max(rb * 0.55, minT * 0.6);
    // Assembled, the mast runs down into the hull. As a kit piece it stops at the
    // deck and grows a peg; if the deck rises under it (a castle step), the foot
    // sits on the highest point so the mast can be pushed all the way in.
    let footY = -0.8;
    let kitPeg: { outline: THREE.Vector2[]; depth: number } | null = null;
    if (p.printKit) {
      const mm = 1 / mmPerUnit;
      // 3–8 mm wide, but at most about a third of the deck width there (tiny prints
      // have narrow decks, and the socket needs solid deck on both sides).
      const w = Math.min(THREE.MathUtils.clamp(1.5 * rb, 3 * mm, 8 * mm), 0.7 * hull.innerHalfWidth(m.t, st));
      const outline = pegOutline(w, w * 1.25);
      const floorY = p.waterlineModel ? 0 : st.keelY;
      const depth = THREE.MathUtils.clamp(0.6 * (st.deckY - floorY), 2 * mm, 8 * mm);
      const footprint = [
        ...offsetConvex(outline, p.pegClearance * mm),
        ...Array.from({ length: 12 }, (_, i) => new THREE.Vector2(rb * Math.cos((i * Math.PI) / 6), rb * Math.sin((i * Math.PI) / 6))),
      ];
      const axisY = new THREE.Vector3(0, 1, 0).applyQuaternion(mast.quaternion).y;
      footY = Math.max(
        0,
        ...footprint.map((v) => {
          const q = mast.localToWorld(new THREE.Vector3(v.x, 0, v.y));
          const t = THREE.MathUtils.clamp((q.z + p.length / 2) / p.length, 0, 1);
          return (hull.station(t).deckY - q.y) / axisY;
        }),
      );
      kitPeg = { outline, depth };
    }
    add(cylinderBetween(new THREE.Vector3(0, footY, 0), new THREE.Vector3(0, H, 0), rb, rt, 12), wood, 'mast', mast);
    if (kitPeg) {
      const mm = 1 / mmPerUnit;
      const { outline, depth } = kitPeg;
      // Tapered so it finds its way in; overlaps the mast foot slightly so they print as one.
      const ring = (pts: THREE.Vector2[], y: number, f: number) => pts.map((v) => new THREE.Vector3(v.x * f, y, v.y * f));
      add(prism(ring(outline, -depth, 0.85), ring(outline, footY + 0.3 * mm, 1)), wood, 'kit-peg', mast, p.mastColor);
      mast.updateMatrix();
      sockets.push({ frame: mast.matrix.clone(), outline: offsetConvex(outline, p.pegClearance * mm), depth: depth + 0.5 * mm });
      mast.userData.kitPiece = `mast-${mi + 1}`;
      // Lay it on its front: sails face down, flags and pennants point up.
      mast.userData.kitRotation = [Math.PI / 2, 0, 0];
    }
    mastTops.push(mastPoint(mast, H));
    // Iron bands around the mast.
    const bandMat = mat('#2b2b2b', { metalness: 0.5, roughness: 0.5 });
    for (const f of [0.1, 0.18, 0.42, 0.62, 0.8]) {
      const rr = lerp(rb, rt, f) * 1.18;
      add(cylinderBetween(new THREE.Vector3(0, f * H - 0.13, 0), new THREE.Vector3(0, f * H + 0.13, 0), rr, rr, 12), bandMat, 'mast-band', mast, '#2b2b2b');
    }
    // Long pennants on the smaller masts.
    if (p.flag && !m.main) {
      const len = 3.2 * p.flagSize;
      const pen = thickSurface(
        (u, v) =>
          new THREE.Vector3(
            0.12 * len * u * Math.sin(Math.PI * 2 * u * 1.3 + 1),
            H - 0.25 - (0.7 * p.flagSize) * (1 - v) * (1 - 0.85 * u),
            -rt * 0.4 - u * len,
          ),
        new THREE.Vector3(1, 0, 0),
        Math.max(0.05, minT),
        16,
        2,
      );
      add(pen, mat(p.flagColor), 'pennant', mast, p.flagColor);
    }

    if (p.sailTiers > 0) {
      const y0 = 0.24 * H;
      const y1 = 0.9 * H;
      const span = (y1 - y0) / p.sailTiers;
      for (let k = 0; k < p.sailTiers; k++) {
        const foot = p.sailWidth * p.beam * m.scale * (1 - 0.16 * k);
        const head = foot * 0.84;
        const bottom = y0 + k * span + span * 0.06;
        const top = y0 + (k + 1) * span;
        const ry = Math.max(0.13 * m.scale, minT * 0.75);
        const yardZ = rb * 0.6;
        // Crooked yards (slope) and a ragged, uneven foot on the sail.
        const headSlope = jitter(0.06);
        const footSlope = headSlope * 0.6 + jitter(0.04);
        const hemPhase = jitter(Math.PI);
        const halfYard = head / 2 + 0.5;
        add(
          cylinderBetween(
            new THREE.Vector3(-halfYard, top - halfYard * headSlope, yardZ),
            new THREE.Vector3(halfYard, top + halfYard * headSlope, yardZ),
            ry,
            ry,
            8,
          ),
          wood,
          'yard',
          mast,
        );
        const belly = p.sailBillow * 0.2 * foot;
        const ripple = p.wobble * 0.035 * foot;
        // Sail wear: ragged notches torn out of the foot.
        const tearRng = rngFor(p.seed, `tears-${mi}-${k}`);
        const tears = Array.from({ length: Math.round(p.sailWear * 6) }, () => ({
          c: 0.08 + tearRng() * 0.84,
          w: 0.03 + tearRng() * 0.05,
          d: (0.15 + tearRng() * 0.35) * p.sailWear * (top - bottom),
        }));
        const torn = (u: number) => tears.reduce((acc, t) => acc + t.d * Math.max(0, 1 - Math.abs(u - t.c) / t.w), 0);
        const sail = thickSurface(
          (u, v) => {
            const width = lerp(foot, head, v);
            const x = (u - 0.5) * width;
            const hem = p.wobble * 0.25 * Math.sin(u * Math.PI * 3 + hemPhase) * (1 - v);
            const y = lerp(bottom + x * footSlope + hem + torn(u), top + x * headSlope, v);
            const z =
              yardZ +
              belly * Math.sin(Math.PI * u) ** 0.8 * (1 - v * v) * (0.55 + 0.45 * (1 - v)) +
              ripple * Math.sin(u * Math.PI * 4 + v * 2 + hemPhase) * Math.sin(Math.PI * u) * (1 - v);
            return new THREE.Vector3(x, y, z);
          },
          new THREE.Vector3(0, 0, 1),
          sailT,
          p.sailWear > 0 ? 40 : 16,
          10,
        );
        add(sail, sailMat, 'sail', mast, p.sailColor);
      }
    }

    if (p.crowsNest && m.main) {
      const rn = Math.max(0.9, rb * 3) * Math.sqrt(m.scale);
      const hN = 0.9;
      const wall = Math.max(0.12, minT);
      const profile = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(rn * 0.8, 0),
        new THREE.Vector2(rn, hN),
        new THREE.Vector2(rn - wall, hN),
        new THREE.Vector2(rn * 0.8 - wall, wall),
        new THREE.Vector2(0, wall),
      ];
      const nest = new THREE.LatheGeometry(profile, 20);
      nest.rotateZ(jitter(0.08)).translate(0, 0.92 * H - 0.3, 0);
      add(nest, wood, 'crows-nest', mast);
    }
  }

  // Jib: triangle from the foremast head down to the bowsprit.
  if (p.jib && bowspritTip && bowspritBase && masts.length > 0) {
    const fore = masts[masts.length - 1];
    const head = mastPoint(fore.obj, fore.H * 0.86);
    // Just in front of the mast axis, so the jib's head stays inside the mast.
    head.z += 0.5 * Math.max(Math.max(fore.H * 0.017, minT * 0.9) * 0.55, minT * 0.6);
    const tackEnd = bowspritTip.clone().lerp(bowspritBase, 0.08);
    const clew = bowspritBase.clone().lerp(head, 0.18);
    const jibBelly = p.sailBillow * 0.06 * head.distanceTo(tackEnd);
    const jib = thickSurface(
      (u, v) => {
        const footPt = tackEnd.clone().lerp(clew, u);
        const pt = footPt.lerp(head, v);
        pt.x += jibBelly * Math.sin(Math.PI * u) * (1 - v);
        return pt;
      },
      new THREE.Vector3(1, 0, 0),
      sailT,
      10,
      10,
    );
    const jibMesh = add(jib, plainSail, 'jib', group, p.sailColor);
    if (p.printKit) {
      // The jib spans the bowsprit and the foremast, so it prints flat on its own and is glued on.
      jibMesh.userData.kitPiece = 'jib';
      jibMesh.userData.kitRotation = [0, 0, -Math.PI / 2];
    }
  }

  // ---------------------------------------------------------------- flag
  if (p.flag) {
    const fw = 3.4 * p.flagSize * Math.sqrt(Math.max(p.mastHeight, 12) / 26);
    const fh = fw * 0.64;
    let parent: THREE.Object3D;
    let topY: number;
    let attachZ: number;
    const main = masts.find((_, i) => layout[i].main);
    if (main) {
      parent = main.obj;
      topY = main.H - 0.15;
      attachZ = -Math.max(main.H * 0.017, minT * 0.9) * 0.4;
    } else {
      // No masts: fly the flag from an ensign staff at the stern.
      const staffBase = new THREE.Vector3(0, st0.deckY - 0.2, sternZ + 0.6);
      const staffH = 2.5 + fh * 1.4;
      add(cylinderBetween(staffBase, staffBase.clone().add(new THREE.Vector3(0, staffH, 0)), Math.max(0.12, minT * 0.7)), wood, 'flagstaff');
      parent = group;
      topY = staffBase.y + staffH - 0.1;
      attachZ = staffBase.z;
    }
    const flagGeom = thickSurface(
      (u, v) =>
        new THREE.Vector3(
          0.09 * fw * u * Math.sin(Math.PI * 2 * u * 1.15 + 0.6 * v),
          topY - fh * (1 - v),
          attachZ - u * fw,
        ),
      new THREE.Vector3(1, 0, 0),
      Math.max(0.05, minT),
      20,
      8,
    );
    const tex = makeFlagTexture(p.flagSymbol, p.flagColor, p.flagSymbolColor);
    disposables.push(tex);
    const flagMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
    disposables.push(flagMat);
    add(flagGeom, flagMat, 'flag', parent, p.flagColor);
  }

  // ---------------------------------------------------------------- details & character
  addTaffrail(kit);
  addBalustrades(kit);
  addFigurehead(kit);
  if (p.ornateStern) addOrnateStern(kit);
  if (p.bowsprit) keepClear.push({ t: 0.95, radius: 2 });
  addDeckClutter(kit, keepClear);
  if (p.anchor) addAnchor(kit);

  // ---------------------------------------------------------------- kit sockets
  if (sockets.length > 0) {
    const cutSolid = hull.buildSolid(sockets);
    const cutGeom = colorHull(cutSolid, regionColors);
    disposables.push(cutSolid.geometry, cutGeom);
    hullMesh.geometry = cutGeom;
    hullMesh.userData.solid = cutSolid.geometry;
  }

  // ---------------------------------------------------------------- stand
  if (p.stand && !p.waterlineModel) {
    const standMat = mat(p.mastColor);
    const plateTop = -p.draft - 2.2;
    const plateT = Math.max(0.5, minT * 2);
    add(boxAt(new THREE.Vector3(0, plateTop - plateT / 2, 0), p.beam * 0.55, plateT, p.length * 0.6), standMat, 'stand-plate', group, p.mastColor);
    for (const t of [0.3, 0.7]) {
      const st = hull.station(t);
      const top = new THREE.Vector3(0, st.keelY + 0.5, st.z);
      add(cylinderBetween(new THREE.Vector3(0, plateTop - 0.1, st.z), top, 0.35, 0.3, 12), standMat, 'stand-post');
      add(boxAt(new THREE.Vector3(0, st.keelY + 0.15, st.z), Math.min(2, p.beam * 0.25), 0.5, 0.8), standMat, 'stand-cradle', group, p.mastColor);
    }
  }

  // ---------------------------------------------------------------- rigging (preview only)
  if (p.rigging && masts.length > 0) {
    const pts: THREE.Vector3[] = [];
    const line = (a: THREE.Vector3, b: THREE.Vector3) => pts.push(a, b);
    masts.forEach((m, i) => {
      const anchor = mastPoint(m.obj, m.H * 0.86);
      for (const side of [1, -1]) {
        const feet = [0.3, 1.1, 1.9, 2.7].map((dz) => {
          const t = Math.max(0.01, m.t - dz / p.length);
          const st = hull.station(t);
          return new THREE.Vector3(side * hull.xAt(t, st.deckY, st), st.railY, st.z);
        });
        for (const foot of feet) line(anchor, foot);
        // Ratlines: the rope ladder rungs between neighbouring shrouds.
        const at = (foot: THREE.Vector3, y: number) => foot.clone().lerp(anchor, (y - foot.y) / (anchor.y - foot.y));
        const yStart = Math.max(...feet.map((f) => f.y)) + 0.5;
        for (let y = yStart; y < anchor.y - 1.2; y += 0.6) {
          for (let i = 0; i + 1 < feet.length; i++) line(at(feet[i], y), at(feet[i + 1], y));
        }
      }
      // Stay to the next mast forward (or the bowsprit).
      const next = masts[i + 1];
      if (next) line(mastPoint(m.obj, m.H * 0.97), mastPoint(next.obj, next.H * 0.3));
      else if (bowspritTip) line(mastPoint(m.obj, m.H * 0.97), bowspritTip);
      else {
        const st = hull.station(0.97);
        line(mastPoint(m.obj, m.H * 0.97), new THREE.Vector3(0, st.railY, hull.zAt(0.97, st.deckY, st)));
      }
    });
    // Backstay from the aftmost mast to the stern.
    line(mastPoint(masts[0].obj, masts[0].H * 0.95), new THREE.Vector3(0, st0.railY, sternZ + 0.3));

    const g = new THREE.BufferGeometry().setFromPoints(pts);
    const lm = new THREE.LineBasicMaterial({ color: '#2b1d12', transparent: true, opacity: 0.85 });
    const lines = new THREE.LineSegments(g, lm);
    lines.name = 'rigging';
    lines.userData.printable = false;
    group.add(lines);
    disposables.push(g, lm);
  }

  if (plan) snapSceneColors(group, plan);
  group.updateMatrixWorld(true);

  return {
    group,
    hull,
    mmPerUnit,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
