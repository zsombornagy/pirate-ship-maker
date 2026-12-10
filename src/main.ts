import * as THREE from 'three';
import './style.css';
import { $, download, toast } from './app/dom';
import { save3MF, saveDesign, saveGLB, saveSTL } from './app/files';
import { History } from './app/history';
import { PRESETS, applyPreset, keepSettings, randomParams } from './params/presets';
import { encodeShipLink, parseShip, readShipFromHash, serializeShip } from './params/shipFormat';
import { DEFAULT_PARAMS, type ShipParams } from './params/shipParams';
import { layoutKit } from './print/kitPlate';
import { shipPrintModel } from './print/printModel';
import { Viewer } from './scene/viewer';
import { buildShip, type BuiltShip } from './ship/buildShip';
import { Panel } from './ui/panel';

// ------------------------------------------------------------------ state
const STORAGE_KEY = 'pirate-ship-maker:last';
let params: ShipParams = readShipFromHash(location.hash) ?? parseShip(localStorage.getItem(STORAGE_KEY) ?? '') ?? { ...DEFAULT_PARAMS };
const undoStack = new History<ShipParams>(params);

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
const panel = new Panel($('#controls'), (key, value, commit) => {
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
    localStorage.setItem(STORAGE_KEY, serializeShip(params));
    window.history.replaceState(null, '', `#ship=${encodeShipLink(params)}`);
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
  const url = `${location.origin}${location.pathname}#ship=${encodeShipLink(params)}`;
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

// ------------------------------------------------------------------ files
$('#export-stl').addEventListener('click', () => ship && toast(saveSTL(ship, kitPlate, params)));
$('#export-3mf').addEventListener('click', () => ship && toast(save3MF(ship, kitPlate, params)));
$('#export-glb').addEventListener('click', async () => ship && toast(await saveGLB(ship)));
$('#save-json').addEventListener('click', () => saveDesign(params));
const fileInput = $<HTMLInputElement>('#load-json-input');
$('#load-json').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  const loaded = parseShip(await file.text());
  if (loaded) setParams(loaded);
  toast(loaded ? `Loaded ${file.name}` : 'That file is not a valid ship design.');
  fileInput.value = '';
});

// ------------------------------------------------------------------ stats
let statsTimer = 0;
function scheduleStats() {
  clearTimeout(statsTimer);
  statsTimer = window.setTimeout(() => {
    if (!ship) return;
    const model = shipPrintModel(ship, kitPlate, params.printLength);
    const s = model.size;
    $('#stat-size').textContent = `${s.y.toFixed(0)} × ${s.x.toFixed(0)} × ${s.z.toFixed(0)} mm`;
    $('#stat-tris').textContent = model.triangles.toLocaleString();
  }, 300);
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
