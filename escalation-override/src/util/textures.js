import * as THREE from 'three';

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function tex(c, { repeat = false, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
  }
  t.anisotropy = 8;
  return t;
}

/** Fine sand grain, kept low-contrast so it does not moiré at altitude. */
export function makeSandTexture(size = 512) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const n = (x, y) => {
    x = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grain = n(x, y) * 0.55 + n((x / 4) | 0, (y / 4) | 0) * 0.45;
      const streak = n((x / 23) | 0, y) * 0.5 + 0.5;
      let v = 214 + (grain - 0.5) * 20 + (streak - 0.5) * 10;
      v = Math.max(0, Math.min(255, v));
      const i = (y * size + x) * 4;
      d[i] = v;
      d[i + 1] = v * 0.955;
      d[i + 2] = v * 0.87;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return tex(c, { repeat: true });
}

export function makeGlowTexture(size = 128, core = 0.12) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(core, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.32)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return tex(c, { srgb: false });
}

export function makeSmokeTexture(size = 128) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.26)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // blotch it up a bit
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const ang = Math.atan2(y - size / 2, x - size / 2);
      const rad = Math.hypot(x - size / 2, y - size / 2) / (size / 2);
      const k = 1 + 0.18 * Math.sin(ang * 5 + rad * 9) + 0.1 * Math.sin(ang * 11 - rad * 4);
      d[i + 3] = Math.min(255, d[i + 3] * k * (1 - rad * 0.15));
    }
  }
  ctx.putImageData(img, 0, 0);
  return tex(c, { srgb: false });
}

export function makeSparkTexture(size = 64) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.7)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillRect(size / 2 - 1, 0, 2, size);
  ctx.fillRect(0, size / 2 - 1, size, 2);
  return tex(c, { srgb: false });
}

export function makeRingTexture(size = 128) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.18, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.1)');
  g.addColorStop(0.82, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return tex(c, { srgb: false });
}

export function makeMarkerTexture(size = 64) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x / size - 0.5;
      const dy = y / size - 0.5;
      const r = Math.hypot(dx, dy) * 2;
      let v;
      if (r < 0.5) v = 1.0;
      else if (r < 0.72) v = 0.16 + (0.72 - r) * 2.6;
      else v = 0;
      const a = r < 0.58 ? 1 : Math.max(0, 1 - (r - 0.58) / 0.35);
      const i = (y * size + x) * 4;
      d[i] = 255 * v;
      d[i + 1] = 255 * v;
      d[i + 2] = 255 * v;
      d[i + 3] = 255 * a;
    }
  }
  ctx.putImageData(img, 0, 0);
  return tex(c, { srgb: false });
}

export function makeShadowTexture(size = 128) {  const c = canvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.25, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.3)');
  g.addColorStop(0.85, 'rgba(0,0,0,0.1)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return tex(c, { srgb: false });
}

export function makeScorchTexture(size = 128) {  const c = canvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(22,16,10,0.85)');
  g.addColorStop(0.5, 'rgba(30,22,14,0.55)');
  g.addColorStop(1, 'rgba(30,22,14,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return tex(c, { srgb: true });
}

export function makePortalTexture(size = 256) {
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - size / 2) / (size / 2);
      const dy = (y - size / 2) / (size / 2);
      const r = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx);
      const swirl = Math.sin(a * 3 + r * 13) * 0.5 + 0.5;
      let v = Math.max(0, 1 - Math.abs(r - 0.62) * 5) * (0.55 + swirl * 0.45);
      v += (1 - r) * 0.55 * (0.4 + swirl * 0.6);
      const i = (y * size + x) * 4;
      d[i] = 210 * v;
      d[i + 1] = 70 * v;
      d[i + 2] = 255 * v;
      d[i + 3] = 255 * Math.min(1, v * 1.6);
    }
  }
  ctx.putImageData(img, 0, 0);
  return tex(c, { srgb: true });
}

export function makeSmokePuffTexture(size = 64) {
  return makeSmokeTexture(size);
}
