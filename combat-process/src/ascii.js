// ---------------------------------------------------------------------------
// COMBAT PROCESS — ASCII post-processing renderer
//
// The 3D scene is rendered into a tiny offscreen buffer (one pixel per glyph
// cell), read back, converted to colored glyphs, and then drawn full-screen as
// a single instanced draw call using a baked monospace glyph atlas.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { clamp } from './utils.js';

const ATLAS_COLS = 16;
const ATLAS_ROWS = 6;
const GLYPH_COUNT = 95;
const CELL_W = 64;
const CELL_H = 112;
const CHAR_ASPECT = CELL_W / CELL_H;

// Lazily ordered by visual density (space → @).
export const RAMP = ' .:-=+*#%&@';
const RAMP_GLYPHS = Uint8Array.from(RAMP, (ch) => {
  const c = ch.charCodeAt(0) - 32;
  return c >= 0 && c < GLYPH_COUNT ? c : 0;
});
const RAMP_LEN = RAMP_GLYPHS.length;

export class AsciiRenderer {
  constructor(renderer) {
    this.renderer = renderer;
    this.rows = 52;
    this.cols = 164;
    this.gain = 1.36;
    this.gamma = 0.98;
    this.edge = 0.15;
    this.glitch = 0;
    this.time = 0;
    this.whitebox = false;
    this.atlas = this._makeAtlas();

    this.rt = null;
    this.buf = null;
    this.data = null;
    this.geometry = null;
    this.mesh = null;

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._buildBackground();
    this._buildPixelRatio = 0;

    this._buildQuad();
    this._rebuildGrid(164, 52);
  }

  _makeAtlas() {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_COLS * CELL_W;
    canvas.height = ATLAS_ROWS * CELL_H;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 104px "Consolas", "Cascadia Mono", "Courier New", monospace';
    for (let i = 0; i < GLYPH_COUNT; i++) {
      const col = i % ATLAS_COLS;
      const row = (i / ATLAS_COLS) | 0;
      const ch = String.fromCharCode(32 + i);
      if (ch === ' ') continue;
      ctx.fillText(ch, col * CELL_W + CELL_W / 2, row * CELL_H + CELL_H / 2 + 2);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  _buildBackground() {
    const geo = new THREE.PlaneGeometry(2, 2);
    const mat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {},
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        varying vec2 vUv;
        void main() {
          float d = length(vUv - vec2(0.5, 0.5));
          vec3 bottom = vec3(0.003, 0.008, 0.012);
          vec3 top = vec3(0.006, 0.020, 0.026);
          vec3 c = mix(bottom, top, vUv.y);
          c += vec3(0.0, 0.012, 0.016) * (1.0 - smoothstep(0.1, 0.72, d));
          c *= 1.0 - smoothstep(0.55, 1.15, d) * 0.35;
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    this.scene.add(mesh);
  }

  _buildQuad() {
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uAtlas: { value: this.atlas },
        uCols: { value: this.cols },
        uRows: { value: this.rows },
        uGain: { value: this.gain },
        uTime: { value: 0 },
      },
      vertexShader: `
        attribute float aIndex;
        attribute vec4 aData;
        uniform float uCols;
        uniform float uRows;
        varying vec3 vColor;
        varying vec2 vUv;
        void main() {
          float ix = mod(aIndex, uCols);
          float iy = floor(aIndex / uCols);
          vec2 cellNdc = vec2(2.0 / uCols, 2.0 / uRows);
          vec2 topLeft = vec2(-1.0 + ix * cellNdc.x, 1.0 - iy * cellNdc.y);
          vec2 p = topLeft + vec2(uv.x * cellNdc.x, (uv.y - 1.0) * cellNdc.y);
          gl_Position = vec4(p, 0.0, 1.0);

          float gi = aData.w;
          float gx = mod(gi, 16.0);
          float gy = floor(gi / 16.0);
          vUv = vec2((gx + uv.x) / 16.0, 1.0 - (gy + 1.0 - uv.y) / 6.0);
          vColor = aData.rgb;
        }
      `,
      fragmentShader: `
        uniform sampler2D uAtlas;
        uniform float uGain;
        varying vec3 vColor;
        varying vec2 vUv;
        void main() {
          float a = texture2D(uAtlas, vUv).a;
          if (a < 0.10) discard;
          gl_FragColor = vec4(vColor * a * uGain, 1.0);
        }
      `,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.deleteAttribute('normal');
    this.plane = geo;
    // mesh created in _rebuildGrid once instanced geometry exists
  }

  _rebuildGrid(cols, rows) {
    this.cols = Math.max(40, Math.round(cols));
    this.rows = Math.max(24, Math.round(rows));
    const count = this.cols * this.rows;
    if (this.rt) this.rt.dispose();
    this.rt = new THREE.WebGLRenderTarget(this.cols, this.rows, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      stencilBuffer: false,
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.SRGBColorSpace,
    });
    this.buf = new Uint8Array(this.cols * this.rows * 4);
    this.lum = new Float32Array(this.cols * this.rows);
    this.data = new Float32Array(count * 4);

    const geo = new THREE.InstancedBufferGeometry();
    geo.index = this.plane.index;
    geo.setAttribute('position', this.plane.getAttribute('position'));
    geo.setAttribute('uv', this.plane.getAttribute('uv'));
    const idx = new Float32Array(count);
    for (let i = 0; i < count; i++) idx[i] = i;
    const aIndex = new THREE.InstancedBufferAttribute(idx, 1);
    const aData = new THREE.InstancedBufferAttribute(this.data, 4);
    aData.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aIndex', aIndex);
    geo.setAttribute('aData', aData);
    geo.instanceCount = count;

    if (this.mesh) this.scene.remove(this.mesh);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.scene.add(this.mesh);
    this.geometry = geo;
    this.aData = aData;

    this.mat.uniforms.uCols.value = this.cols;
    this.mat.uniforms.uRows.value = this.rows;
  }

  resize(cssWidth, cssHeight) {
    const rows = clamp(Math.round(cssHeight / 7.2), 86, 160);
    const cols = clamp(Math.round((rows * (cssWidth / cssHeight)) / CHAR_ASPECT), 150, 500);
    if (cols !== this.cols || rows !== this.rows) {
      this._rebuildGrid(cols, rows);
    }
  }

  setGlitch(v) {
    this.glitch = Math.max(this.glitch, clamp(v, 0, 1));
  }

  addGlitch(v) {
    this.glitch = clamp(this.glitch + v, 0, 1);
  }

  update(dt) {
    this.time += dt;
    this.glitch = Math.max(0, this.glitch - dt * 1.8);
  }

  render(scene, camera, overlayScene, overlayCamera) {
    const r = this.renderer;
    const auto = r.autoClear;
    // 1. render world into tiny buffer
    r.setRenderTarget(this.rt);
    r.autoClear = true;
    r.setClearColor(0x000000, 1);
    r.clear(true, true, true);
    r.render(scene, camera);

    if (overlayScene && overlayCamera) {
      r.clearDepth();
      r.autoClear = false;
      r.render(overlayScene, overlayCamera);
      r.autoClear = auto;
    }

    // 2. read pixels (bottom-up)
    r.readRenderTargetPixels(this.rt, 0, 0, this.cols, this.rows, this.buf);

    // 3. convert to glyph instances
    const cols = this.cols;
    const rows = this.rows;
    const buf = this.buf;
    const data = this.data;
    const lumArr = this.lum;
    const glitch = this.glitch;
    const glitchChance = glitch * glitch * 0.05;
    const time = this.time;
    const gain = this.gain;
    const gamma = this.gamma;
    const edgeThreshold = this.edge;

    // pass 1: luminance
    for (let i = 0, p = 0; i < cols * rows; i++, p += 4) {
      const r8 = buf[p], g8 = buf[p + 1], b8 = buf[p + 2];
      lumArr[i] = (0.299 * r8 + 0.587 * g8 + 0.114 * b8) / 255;
    }

    // pass 2: glyphs + directional edges
    for (let y = 0; y < rows; y++) {
      const srcY = rows - 1 - y;
      const rowBase = srcY * cols;
      let o = y * cols * 4;
      for (let x = 0; x < cols; x++) {
        const i = rowBase + x;
        const p = i * 4;
        const r8 = buf[p];
        const g8 = buf[p + 1];
        const b8 = buf[p + 2];
        const lum = lumArr[i];
        let v = Math.pow(lum, gamma) * gain;
        let ri = Math.min(1, (r8 / 255) * 1.35 + lum * 0.08);
        let gi = Math.min(1, (g8 / 255) * 1.30 + lum * 0.08);
        let bi = Math.min(1, (b8 / 255) * 1.35 + lum * 0.08);
        let glyphIdx = 0;

        // screen-space gradient of luminance
        const xm = x > 0 ? i - 1 : i;
        const xp = x < cols - 1 ? i + 1 : i;
        const ym = y > 0 ? i - cols : i;
        const yp = y < rows - 1 ? i + cols : i;
        const gx = (lumArr[xp] - lumArr[xm]) * 0.5;
        const gy = (lumArr[yp] - lumArr[ym]) * 0.5;
        const grad = Math.abs(gx) + Math.abs(gy);
        const isEdge = grad > edgeThreshold && lum > 0.018;

        if (isEdge) {
          const ax = Math.abs(gx), ay = Math.abs(gy);
          if (ax > ay * 1.7) glyphIdx = 92; // | (ascii 124)
          else if (ay > ax * 1.7) glyphIdx = 13; // - (ascii 45)
          else glyphIdx = gx * gy > 0 ? 15 : 60; // / or \
          // whiten and brighten outlines
          const w = 0.55;
          ri = Math.min(1, ri * (1 - w) + w);
          gi = Math.min(1, gi * (1 - w) + w);
          bi = Math.min(1, bi * (1 - w) + w);
          v = Math.max(v, 0.82);
        } else if (v >= 0.95) {
          v = 1;
        }

        if (v < 0.026 && !isEdge) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
        } else {
          if (!isEdge) {
            glyphIdx = RAMP_GLYPHS[Math.min(RAMP_LEN - 1, (v * RAMP_LEN) | 0)];
          }
          if (glitchChance > 0 && Math.random() < glitchChance) {
            glyphIdx = (Math.random() * GLYPH_COUNT) | 0;
            ri = 1; gi = 0.2; bi = 0.35;
          }
          data[o] = ri;
          data[o + 1] = gi;
          data[o + 2] = bi;
          data[o + 3] = glyphIdx;
        }
        o += 4;
      }
    }
    this.aData.needsUpdate = true;
    this.mat.uniforms.uGain.value = gain;
    this.mat.uniforms.uTime.value = time;

    // 4. present
    r.setRenderTarget(null);
    r.setClearColor(0x000000, 1);
    r.clear(true, true, true);
    r.render(this.scene, this.camera);
  }
}
