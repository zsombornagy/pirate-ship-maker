import * as THREE from 'three';
import './style.css';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { DEFAULT_PARAMS, type ParamKey, type ShipParams } from './params/shipParams';
import { sanitizeParams } from './params/sanitize';
import { PRESETS, applyPreset, keepSettings, randomParams } from './params/presets';
import { buildShip, type BuiltShip } from './ship/buildShip';
import { Viewer } from './scene/viewer';
import { Panel } from './ui/panel';
import { History, encodeShip, readShipFromHash } from './state';
import { collectPrintModel, printScale } from './export/collect';
import { layoutKit } from './export/kit';
import { toBinarySTL } from './export/stl';
import { to3MF } from './export/threemf';
import { filamentPalette } from './ship/filaments';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

// ------------------------------------------------------------------ state
const STORAGE_KEY = 'pirate-ship-maker:last';
let params: ShipParams =
  readShipFromHash(location.hash) ??
  (() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? sanitizeParams(JSON.parse(saved)) : null;
    } catch {
      return null;
    }
  })() ??
  { ...DEFAULT_PARAMS };
const undoStack = new History(params);

// ------------------------------------------------------------------ scene
let viewer: Viewer;
try {
  viewer = new Viewer($('#viewport'));
} catch (err) {
  $('#viewport').insertAdjacentHTML(
    'beforeend',
    `<div class="no-webgl"><h2>3D view unavailable</h2><p>Your browser could not start WebGL. Try enabling hardware acceleration or another browser.</p></div>`,
  );
  throw err;
}
let ship: BuiltShip | null = null;
/** Print plate (kit mode only): the hull plus the masts laid flat beside it. */
let kitPlate: THREE.Group | null = null;
/** What the viewer shows: the assembled ship, or the kit plate. */
let shown: THREE.Object3D | null = null;
let rebuildQueued = false;

function rebuild() {
  rebuildQueued = false;
  const next = buildShip(params);
  if (shown) viewer.float.remove(shown);
  ship?.dispose();
  ship = next;
  kitPlate = params.printKit && params.mastCount > 0 ? layoutKit(ship) : null;
  const showPlate = params.showKitLayout && kitPlate !== null;
  const wasPlate = shown !== null && shown.name === 'kit-plate';
  shown = showPlate ? kitPlate! : ship.group;
  viewer.float.add(shown);
  // Switching between the assembled ship and the plate changes the size a lot: reframe.
  if (showPlate !== wasPlate) requestAnimationFrame(() => shown && viewer.frame(shown));
  viewer.showSea = params.showWater && !showPlate;
  viewer.animateSea = params.animateSea;
  scheduleStats();
}

function queueRebuild() {
  if (rebuildQueued) return;
  rebuildQueued = true;
  requestAnimationFrame(rebuild);
}

// ------------------------------------------------------------------ UI
const panel = new Panel($('#controls'), (key: ParamKey, value, commit) => {
  params = { ...params, [key]: value };
  if (commit) {
    undoStack.push(params);
    panel.setParams(params); // visibility rules may have changed
    persist();
  }
  queueRebuild();
  updateButtons();
});

function setParams(next: ShipParams, record = true) {
  params = next;
  if (record) undoStack.push(params);
  panel.setParams(params);
  persist();
  queueRebuild();
  updateButtons();
}

let persistTimer = 0;
function persist() {
  clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(params));
    const code = encodeShip(params);
    window.history.replaceState(null, '', code ? `#ship=${code}` : location.pathname + location.search);
  }, 250);
}

const presetBar = $('#presets');
for (const preset of PRESETS) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'chip';
  btn.textContent = preset.name;
  btn.addEventListener('click', () => {
    setParams(applyPreset(preset, params));
    requestAnimationFrame(() => shown && viewer.frame(shown));
  });
  presetBar.appendChild(btn);
}

const undoBtn = $<HTMLButtonElement>('#undo');
const redoBtn = $<HTMLButtonElement>('#redo');
function updateButtons() {
  undoBtn.disabled = !undoStack.canUndo;
  redoBtn.disabled = !undoStack.canRedo;
}
undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);
function undo() {
  const p = undoStack.undo();
  if (p) setParams(p, false);
}
function redo() {
  const p = undoStack.redo();
  if (p) setParams(p, false);
}
window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  const typing = e.target instanceof HTMLInputElement && e.target.type === 'text';
  if (!mod || typing) return;
  if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
    e.preventDefault();
    undo();
  } else if ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
  }
});

$('#randomize').addEventListener('click', () => setParams(randomParams(params)));
$('#reset').addEventListener('click', () => {
  setParams(keepSettings(DEFAULT_PARAMS, params));
});
$('#frame').addEventListener('click', () => shown && viewer.resetView(shown));

$('#share').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}#ship=${encodeShip(params)}`;
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied. Anyone with it gets this exact ship.');
  } catch {
    prompt('Copy this link:', url);
  }
});

$('#screenshot').addEventListener('click', async () => {
  const blob = await viewer.snapshot();
  if (blob) download(blob, 'pirate-ship.png');
});

// ------------------------------------------------------------------ export
function printModel(splitColors = false) {
  if (!ship) throw new Error('No ship yet');
  // A kit plate prints at exactly the scale the assembled ship would have.
  if (kitPlate) return collectPrintModel(kitPlate, params.printLength, printScale(ship.group, params.printLength), { splitColors });
  return collectPrintModel(ship.group, params.printLength, undefined, { splitColors });
}

$('#export-stl').addEventListener('click', () => {
  const model = printModel();
  download(new Blob([toBinarySTL(model)], { type: 'model/stl' }), 'pirate-ship.stl');
  toast(`STL saved: ${model.triangles.toLocaleString()} triangles, units in mm.`);
});

$('#export-3mf').addEventListener('click', () => {
  // One closed part per colour, so each can be given its own filament.
  const model = printModel(true);
  const bytes = to3MF(model, { filaments: filamentPalette(params) });
  download(new Blob([bytes as BlobPart], { type: 'model/3mf' }), 'pirate-ship.3mf');
  toast(
    params.limitFilaments
      ? '3MF saved: one part per filament. In the slicer, expand the ship in the object list and set each part\'s filament.'
      : '3MF saved: one part per colour. Tip: set your printer\'s filaments (Printer Filaments) to get one part per filament.',
  );
});

$('#export-glb').addEventListener('click', async () => {
  if (!ship) return;
  const exporter = new GLTFExporter();
  // Export relative to the ship, not the bobbing float.
  const parent = ship.group.parent;
  parent?.remove(ship.group);
  try {
    const glb = (await exporter.parseAsync(ship.group, { binary: true })) as ArrayBuffer;
    download(new Blob([glb], { type: 'model/gltf-binary' }), 'pirate-ship.glb');
    toast('GLB saved: full-colour model for viewers, game engines and AR.');
  } finally {
    parent?.add(ship.group);
  }
});

$('#save-json').addEventListener('click', () => {
  download(new Blob([JSON.stringify(params, null, 2)], { type: 'application/json' }), 'pirate-ship.json');
});
const fileInput = $<HTMLInputElement>('#load-json-input');
$('#load-json').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  try {
    setParams(sanitizeParams(JSON.parse(await file.text())));
    toast(`Loaded ${file.name}`);
  } catch {
    toast('That file is not a valid ship design.');
  }
  fileInput.value = '';
});

// ------------------------------------------------------------------ stats
let statsTimer = 0;
function scheduleStats() {
  clearTimeout(statsTimer);
  statsTimer = window.setTimeout(() => {
    if (!ship) return;
    const model = printModel();
    const s = model.size;
    $('#stat-size').textContent = `${s.y.toFixed(0)} × ${s.x.toFixed(0)} × ${s.z.toFixed(0)} mm`;
    $('#stat-tris').textContent = model.triangles.toLocaleString();
  }, 300);
}

// ------------------------------------------------------------------ helpers
function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

let toastTimer = 0;
function toast(msg: string) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 3200);
}

window.addEventListener('hashchange', () => {
  const p = readShipFromHash(location.hash);
  if (p && JSON.stringify(p) !== JSON.stringify(params)) setParams(p);
});

// Handy for poking at the scene from the dev-tools console (and for automated screenshots).
Object.assign(window, { pirateShipMaker: { viewer, getParams: () => params, setParams } });

// ------------------------------------------------------------------ version
const built = new Date(__BUILD_TIME__);
const versionEl = $('#version');
versionEl.textContent = `v${__APP_VERSION__} · ${__BUILD_COMMIT__}`;
versionEl.title = `Version ${__APP_VERSION__}, commit ${__BUILD_COMMIT__}, built ${built.toLocaleString()}`;
console.info(`Pirate Ship Maker v${__APP_VERSION__} (${__BUILD_COMMIT__}, built ${__BUILD_TIME__})`);

// ------------------------------------------------------------------ go
panel.setParams(params);
rebuild();
viewer.frame(shown!);
updateButtons();
