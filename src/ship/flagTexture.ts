import * as THREE from 'three';
import type { FlagSymbol } from '../params/shipParams';

/**
 * Draw the flag on a canvas. All symbols are simple vector drawings made from
 * canvas paths, so there are no image assets to license.
 * Outside a browser (tests) a 1×1 texture in the flag colour is returned.
 */
export function makeFlagTexture(symbol: FlagSymbol, bg: string, fg: string): THREE.Texture {
  if (typeof document === 'undefined') {
    const c = new THREE.Color(bg);
    const data = new Uint8Array([c.r * 255, c.g * 255, c.b * 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1);
    tex.needsUpdate = true;
    return tex;
  }

  const W = 512, H = 328;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = fg;
  ctx.strokeStyle = fg;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.translate(W / 2, H / 2);

  drawSymbol(ctx, symbol, bg);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Draw a symbol centred on the current origin, about 260 × 250 px. Uses fillStyle as the ink. */
function drawSymbol(ctx: CanvasRenderingContext2D, symbol: FlagSymbol, bg: string) {
  switch (symbol) {
    case 'skull':
      drawCrossbones(ctx);
      drawSkull(ctx, bg);
      break;
    case 'swords':
      drawSwords(ctx);
      break;
    case 'hourglass':
      drawHourglass(ctx, bg);
      break;
    case 'plain':
      break;
  }
}

/**
 * Sail cloth: vertical cloth panels with seams, a reinforced head, grime that
 * grows with wear, a few patches, and optionally a big painted emblem.
 * Outside a browser (tests) a 1×1 texture in the sail colour is returned.
 */
export function makeSailTexture(
  sail: string,
  wear: number,
  emblem: FlagSymbol | null,
  emblemColor: string,
  seed: number,
): THREE.Texture {
  if (typeof document === 'undefined') {
    const c = new THREE.Color(sail);
    const tex = new THREE.DataTexture(new Uint8Array([c.r * 255, c.g * 255, c.b * 255, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const W = 512, H = 400;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const base = new THREE.Color(sail);
  const shade = (f: number, a = 1) => {
    const c = base.clone().multiplyScalar(f);
    return `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;
  };
  ctx.fillStyle = sail;
  ctx.fillRect(0, 0, W, H);

  // Cloth panels: slightly different tones with darker seams between them.
  let rnd = seed * 9301 + 49297;
  const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  const panels = 9;
  for (let i = 0; i < panels; i++) {
    ctx.fillStyle = shade(0.96 + rand() * 0.06, 1);
    ctx.fillRect((i * W) / panels, 0, W / panels, H);
    ctx.fillStyle = shade(0.8, 0.9);
    ctx.fillRect((i * W) / panels - 1.5, 0, 3, H);
  }
  // Reinforced head and reef band.
  ctx.fillStyle = shade(0.86, 1);
  ctx.fillRect(0, 0, W, 16);
  ctx.fillStyle = shade(0.88, 0.8);
  ctx.fillRect(0, H * 0.28, W, 5);

  // Grime: darker towards the foot, more with wear.
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(60,40,20,0)');
  g.addColorStop(1, `rgba(60,40,20,${0.08 + 0.3 * wear})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Patches.
  const patches = Math.round(wear * 6);
  for (let i = 0; i < patches; i++) {
    const w = 30 + rand() * 50, h = 24 + rand() * 40;
    const x = rand() * (W - w), y = 40 + rand() * (H - h - 50);
    ctx.fillStyle = shade(0.85 + rand() * 0.2, 1);
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = shade(0.6, 0.9);
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 3, y + 3, w - 6, h - 6);
    ctx.setLineDash([]);
  }

  if (emblem && emblem !== 'plain') {
    ctx.save();
    ctx.translate(W / 2, H * 0.58);
    ctx.scale(0.95, 0.95);
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = emblemColor;
    ctx.strokeStyle = emblemColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawSymbol(ctx, emblem, sail);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function drawSkull(ctx: CanvasRenderingContext2D, bg: string) {
  ctx.save();
  ctx.translate(0, -18);
  // cranium
  ctx.beginPath();
  ctx.ellipse(0, -10, 62, 58, 0, 0, Math.PI * 2);
  ctx.fill();
  // jaw
  ctx.beginPath();
  ctx.roundRect(-38, 30, 76, 42, 12);
  ctx.fill();
  // eyes and nose
  ctx.fillStyle = bg;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(s * 24, -2, 17, 19, s * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(0, 18);
  ctx.lineTo(-9, 34);
  ctx.lineTo(9, 34);
  ctx.closePath();
  ctx.fill();
  // teeth
  ctx.strokeStyle = bg;
  ctx.lineWidth = 4;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 13, 50);
    ctx.lineTo(i * 13, 72);
    ctx.stroke();
  }
  ctx.restore();
}

function drawBone(ctx: CanvasRenderingContext2D, len: number) {
  const r = 13;
  ctx.fillRect(-len / 2, -9, len, 18);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ctx.beginPath();
      ctx.arc((sx * len) / 2, sy * 10, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawCrossbones(ctx: CanvasRenderingContext2D) {
  for (const a of [0.55, -0.55]) {
    ctx.save();
    ctx.translate(0, 34);
    ctx.rotate(a);
    drawBone(ctx, 250);
    ctx.restore();
  }
}

function drawCutlass(ctx: CanvasRenderingContext2D) {
  // Blade along -y, handle at +y.
  ctx.beginPath();
  ctx.moveTo(-8, 60);
  ctx.quadraticCurveTo(-14, -40, 18, -120);
  ctx.quadraticCurveTo(22, -50, 10, 60);
  ctx.closePath();
  ctx.fill();
  // guard
  ctx.beginPath();
  ctx.ellipse(1, 66, 30, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  // grip and pommel
  ctx.fillRect(-6, 66, 12, 40);
  ctx.beginPath();
  ctx.arc(0, 110, 10, 0, Math.PI * 2);
  ctx.fill();
}

function drawSwords(ctx: CanvasRenderingContext2D) {
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.scale(s, 1);
    ctx.rotate(-0.62);
    ctx.translate(0, -6);
    drawCutlass(ctx);
    ctx.restore();
  }
}

function drawHourglass(ctx: CanvasRenderingContext2D, bg: string) {
  ctx.fillRect(-70, -112, 140, 16);
  ctx.fillRect(-70, 96, 140, 16);
  ctx.fillRect(-62, -100, 10, 200);
  ctx.fillRect(52, -100, 10, 200);
  ctx.beginPath();
  ctx.moveTo(-44, -96);
  ctx.lineTo(44, -96);
  ctx.lineTo(6, 0);
  ctx.lineTo(44, 96);
  ctx.lineTo(-44, 96);
  ctx.lineTo(-6, 0);
  ctx.closePath();
  ctx.fill();
  // the sand that has already run out
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-30, -82);
  ctx.lineTo(30, -82);
  ctx.lineTo(14, -42);
  ctx.lineTo(-14, -42);
  ctx.closePath();
  ctx.fill();
  // wings
  ctx.fillStyle = ctx.strokeStyle;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 66, -20);
    ctx.quadraticCurveTo(s * 160, -80, s * 200, -30);
    ctx.quadraticCurveTo(s * 150, -30, s * 170, 0);
    ctx.quadraticCurveTo(s * 120, -6, s * 130, 24);
    ctx.quadraticCurveTo(s * 90, 10, s * 66, 20);
    ctx.closePath();
    ctx.fill();
  }
}
