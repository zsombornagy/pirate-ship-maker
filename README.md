# ⚓ Pirate Ship Maker

**Design a pirate ship in your browser, see it in 3D, and download a model you can 3D print.**

Every part of the ship is generated from parameters, including the hull, castles, masts, sails, cannons and flag. Drag a slider or pick a color and the ship rebuilds instantly. When you like it, export a watertight STL or a colored 3MF that's already scaled to the size you want to print.

**[▶ Try it live](https://zsombornagy.github.io/pirate-ship-maker/)**

![A three-masted pirate ship with skull-and-crossbones sails on an animated sea, a gold kraken clinging to its bow](docs/screenshot-app.png)

## Features

- **Modular, parametric ship.** Choose 0–3 masts with 0–3 sails each, a jib and bowsprit, a stern castle with lit windows, a forecastle, up to 14 cannons per side, a crow's nest, a ship's wheel, lanterns and a rudder.
- **Details & character.** Choose a carved figurehead fixed along the stem under the bowsprit and sized to the bow: a kraken clinging to the bow with its arms wrapped back along the hull, a sea serpent with an open toothed jaw, a skull and crossbones, or a scroll. Add a carved stern with gilded mouldings, corner columns and a crest on the taffrail, plus raised wales, planks with dark seams and staggered butt joints, gunports with hinged lids propped open, balustrades at the castle edges, iron mast bands, pennants, rope ladders, lanterns on the stern rails, a hanging anchor on its cathead, and deck clutter (barrels, crates, rope coils, cannonball piles).
- **Painted, weathered sails.** The sailcloth has panel seams, grime and patches. You can paint the flag's symbol on every sail, and a *Sail wear* slider tears ragged notches into the hems.
- **Handmade wobble.** One slider makes the ship look hand-built rather than machined: rails sag between stanchions, the sheer line goes uneven, masts lean, yards sit crooked, sail hems turn ragged, and cannons aim a little off. The wobble is seeded, so a share link or a print reproduces exactly the same imperfections.
- **More than 60 controls.** Hull length, beam, draft, freeboard, bow sharpness, stern fullness, sheer, keel rocker, overhangs, tumblehome, sail billow, mast rake and more.
- **Color pickers** for every surface. The hull is painted by region: below the waterline, the gun stripe, castle walls, deck and gilded trim.
- **Jolly Roger.** Choose a skull and crossbones, crossed cutlasses, or a winged hourglass. Each symbol is drawn with canvas paths, so there are no image assets.
- **Presets and randomizer.** Start from a Brigantine, Classic, Sloop, Galleon or Ghost Ship, or roll a random ship. Random ships take their colors from curated palettes, and their beam is set in proportion to their length, so they come out sturdy rather than canoe-thin.
- **Printable exports**
  - **STL** (binary, millimeters, Z-up, resting on the bed).
  - **3MF** with colors: one closed part per color, so multi-material slicers (PrusaSlicer, Bambu Studio, OrcaSlicer, Elegoo Slicer) let you assign a filament to each part. The hull's color bands are split off as thin shells set into its surface, like an inlay, so each band is its own part too.
  - **GLB** for viewers, game engines and AR.
- **Your printer's filaments.** Enter how many filaments your printer holds and their colors. The app plans a filament for every part of the ship at once: each part stays close to its own color, but very different colors are kept on different filaments, so the print keeps its contrast instead of piling everything onto the one or two closest matches. A filament that suits nothing on the ship stays unused. Each color row then shows your filaments as swatches, so you can pick a different one for any part, and click it again to go back to automatic. The preview turns flat and matte, one shade per filament, like the print. The 3MF has exactly one part per filament, named and ordered by slot ("Filament 2 #1f1b18: hull, cannon, …").
- **Print as a kit.** Masts and the jib can print as separate pieces, laid flat beside the hull. Each mast has a tapered peg with a pointed end that plugs into a matching socket cut into the deck, so it only fits one way round. A clearance slider tunes the fit for your printer, and a preview shows the print plate.
- **Print-aware geometry.** Sails, flags, spars and bulwarks are thickened to a minimum wall thickness *at the printed scale*. Every part is a closed solid. *Waterline mode* cuts the hull flat so it sits on the print bed.
- **Share links.** The whole design is encoded in the URL. You can also save and load designs as JSON, use undo/redo (Ctrl/⌘+Z), and take PNG screenshots.

## A tour of the app

**Castles & Cabin.** The Galleon preset, with tall castles and six stern windows.

![The app with the Castles & Cabin section open: stern castle, forecastle and stern window controls, next to a red-and-blue galleon on the sea](docs/screenshot-galleon.png)

**Details & Character.** The Sloop preset: pick a figurehead, add wales, stern carvings, deck clutter and an anchor, and set how hand-made the ship looks.

![The app with the Details & Character section open: wobble, figurehead picker set to Skull, deck clutter and anchor, next to a black-and-red sloop with a skull figurehead](docs/screenshot-details.png)

**Masts & Sails.** The Ghost Ship preset, with full sail billow and sail wear.

![The app with the Masts & Sails section open: masts, mast height and rake, sails per mast, sail width, billow and wear, next to a pale-green ghost ship with ragged sails](docs/screenshot-ghost.png)

**Print Settings.** Set the printed length and minimum wall thickness, and choose a waterline model, a display stand, or a kit.

![The app with the Print Settings section open and Display stand switched on, next to a brigantine on its display stand](docs/screenshot-print.png)

## Figureheads

Each figurehead is fixed along the stem on a carved bracket, from just above the water to under the bowsprit, so it is sized to the bow it sits on. The shapes are chunky on purpose, so they read from a distance and print as one closed part with the hull. The details are picked out in an accent colour.

| | |
|---|---|
| ![A gold kraken climbing the stem of a brown ship, its long arms wrapped back along the hull and teal suckers on its curling front arms](docs/figurehead-kraken.png) | ![A pale green sea serpent with an open, toothed jaw and a gold horn rearing from the bow of the Ghost Ship](docs/figurehead-serpent.png) |
| **Kraken** clinging to the bow, its arms wrapped back along the planking | **Sea serpent** with an open jaw, horns and spines |
| ![A bone-white skull and crossbones on the bow of the black-and-red Sloop](docs/figurehead-skull.png) | ![A gold scroll with teal leaves curling forward from the bow of the red Galleon](docs/figurehead-scroll.png) |
| **Skull** and crossbones | **Scroll**, the classic fiddlehead |

## How it works

### The hull is a loft

The hull is built from 161 cross-sections ("stations") from stern to bow. Each station is a closed ring that runs up the starboard side from the keel to the rail, across the deck inside the bulwarks, and back down the port side:

```
     outer rail ┐┌ inner rail
                ││
  castle wall   ││ ← inner bulwark
                │└──────── deck ─────── … (mirrored to port)
  gun stripe    │
  waterline ─── │
  bottom         \
                  keel
```

A handful of curves shape every station:
- the **plan shape**: half-beam along the length, with a sharp or bluff bow and a narrow or full transom
- the **section shape**: a superellipse that turns V-shaped toward the ends
- the **sheer line** and the smooth steps for the castles
- the **keel rocker** and the **bow/stern overhangs**

The ring points are spaced so a sample always lands exactly on the waterline and on the stripe edges, which keeps the color bands crisp. Neighboring rings are joined with quads, and the two end rings are capped by triangulation. The result is a single watertight solid.

### Thin parts become solids

Sails, the jib, flags and the rudder start as parametric surfaces `(u, v) → point`. `thickSurface()` offsets each surface both ways by half the wall thickness and stitches the edges together, which produces a closed solid with outward-facing normals. The thickness comes from the print settings. A 1.2 mm minimum on a 200 mm model becomes about 18 cm of "real" sailcloth, so what you see on screen is what gets printed.

### Tested for printability

`npm test` runs Vitest checks for:
- **Watertight solids.** Every directed edge of the hull must appear exactly once, along with its reverse. This is checked for each preset, extreme settings, and 25 random ships. Every other printable mesh is checked the same way.
- **Outward normals.** Each solid must have a positive signed volume. This check caught an inside-out crow's nest and inside-out barrels.
- **Deterministic wobble.** The same seed must give the same ship, and a different seed must give a different one.
- **Export size and placement.** Exports must be exactly the requested length and rest on z = 0.
- **Valid files.** The STL must have the correct size, and the 3MF must be a valid package whose triangles all reference existing vertices.
- **Share links that last.** Links must round-trip, and untrusted input is clamped and filtered. Links store only what differs from a frozen base ship for their format version, so changing a default never changes an old link. A test fails if a parameter is added without a new format version.
- **Kit pieces fit.** The hull stays watertight with the sockets cut in, on every preset and on 30 random ships at random print sizes. Pegs are closed solids, pieces lie flat on a shared floor without overlapping, the plate prints at exactly the assembled ship's scale, and the default kit fits a 256 mm bed.
- **One part per filament.** Splitting the hull by color gives parts that are each closed, right side out, and that together fill exactly the original hull: no gaps, no overlaps. This is checked on every preset, waterline and kit hulls, thin walls, and 25 random ships, using the same vertex weld as the 3MF writer. A color band too thin to make a shell (like the sliver below the waterline on a waterline model) is detected and left to the main body. With a filament palette, every exported and previewed color must be one of the filaments.
- **Nothing clips or floats.** No figurehead may cut into the bow, for every figurehead across several hull shapes. Lantern posts must stand on the rail, not over the open deck. Every printable part must be attached to the hull, directly or through other parts: two parts count as attached when their surfaces cross or touch, or one sits inside the other. This is checked on every preset at full wobble and on 48 random ships, including waterline models and tiny prints with thick walls. It caught deck clutter and balustrades hovering over the raked ends of the deck, a bowsprit that missed a steep bow deck, and a rudder hanging behind the transom of waterline models.

I also cross-checked the downloaded files with [trimesh](https://trimesh.org/). Every edge in the exported 3MF pairs up exactly once in each direction, so each part is a closed solid.

## Printing tips

![The app in kit mode: Print Settings with Print as a kit and Preview the print layout switched on, and the hull with three keyed mast sockets in the deck, the masts and the jib lying flat beside it](docs/screenshot-kit.png)

- **Print as a kit** for the sturdiest masts. Printed upright, a mast is a stack of thin layers that snaps easily at the deck. Lying down, its layers run along its length. Upright masts also need supports under every yard, while flat pieces need only a few under the sail bellies. The pieces are packed so the default plate is 232 × 200 mm.
- **Peg fit:** the default clearance of 0.15 mm gives a snug press fit on most printers. If the pegs are too tight, raise the clearance. If they wobble, lower it or add a drop of glue. The jib spans the bowsprit and the foremast, so glue it in place.
- **Multi-color printing:** open *Printer Filaments*, switch on *Use only my printer's filaments*, and set the colors to match your printer's slots. Check the preview, and click a different filament swatch on any color row (Hull, Deck, Sails, …) that you'd like changed. Export the 3MF. In Elegoo Slicer, OrcaSlicer or Bambu Studio, it loads as one ship. Click the arrow next to it in the object list to see the parts, then set each part's filament (it's named after its slot). PrusaSlicer asks whether to load it as a single object with multiple parts: answer *Yes*.

  ![The Printer Filaments panel with four filaments, and the ship previewed in those four colors](docs/screenshot-filaments.png)
- **Waterline model** is the easiest print. It has a flat bottom, so the hull doesn't need supports.
- **Full hull + display stand** gives a model-ship look, but the hull bottom needs supports.
- Yards and the bowsprit overhang, so turn on supports (tree or organic supports work well).
- The model is several overlapping solids, like a kit of parts. Modern slicers merge them automatically. In Cura this is *Union Overlapping Volumes*, which is on by default.
- For a sturdier print, raise **Min. wall thickness**. 1.2 mm suits a 0.4 mm nozzle.

## Running locally

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # geometry + export tests
npm run build      # static site in dist/
```

Requires Node 22.12+. Pushing to `main` runs the tests and deploys to GitHub Pages through `.github/workflows/ci.yml`. To turn this on, go to *Settings → Pages → Source → GitHub Actions*.

## Project structure

```
src/
  main.ts              wires the app together: state, viewer, panel, buttons
  params/
    shipParams.ts      the ShipParams type and its defaults
    controls.ts        the control schema (typed: a slider can only drive a number)
    sanitize.ts        clamp and filter untrusted input
    shipFormat.ts      share links and saved files, versioned with frozen bases
    presets.ts         presets + palette-aware randomizer
    filamentPicks.ts   hand-picked filaments, as stored in a ship
  ship/
    buildShip.ts       the build, step by step, in a fixed order
    context.ts         what every part builder gets (params, hull, add, wobble)
    hull.ts            lofted, region-colored, watertight hull
    hullSockets.ts     mast sockets cut into the deck for kits
    parts/             deck · stern · sides · bow · rig (masts, sails, flag, rigging) · stand
    geometry.ts        thickSurface, capped tubes, cylinders, watertightness check
    textures.ts        procedurally drawn flags and sailcloth
    filaments.ts       snap every color to the printer's filaments
    tags.ts            typed userData: printable, print color, kit piece…
    random.ts          seeded noise for the handmade wobble
  print/               printModel (→ mm, Z-up) · splitByColor · kitPlate · weld · stl · threemf
  scene/viewer.ts      renderer, lights, animated sea, camera
  ui/panel.ts          control panel generated from the schema
  app/                 undo history, file saving, DOM helpers
tests/                 Vitest suites (connectivity.ts: the "nothing floats" checker)
```

**Tech:** TypeScript, [three.js](https://threejs.org/), Vite, Vitest, fflate (3MF zip). There's no UI framework: the panel is generated from a typed schema.

## Built with AI

I built this project together with an AI coding assistant ([Claude Code](https://claude.com/claude-code)). I set the direction and made the product decisions: what the app should do, how it should feel, and which trade-offs to make. Claude did most of the implementation in a pair-programming loop. Claude also checked its own work: it rendered the app in a headless browser to look at the results, and it validated the exported meshes with an independent library.

<!-- Edit this section to describe your own role and what you learned. -->

## License

[MIT](LICENSE) © 2026 Zsombor Nagy
