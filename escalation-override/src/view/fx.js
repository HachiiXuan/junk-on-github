import * as THREE from 'three';
import { MAX_GLOW, MAX_SMOKE, MAX_STREAKS } from '../config.js';
import {
  makeGlowTexture, makeSmokeTexture, makeSparkTexture, makeRingTexture, makeScorchTexture,
} from '../util/textures.js';

const _c = new THREE.Color();
const colorCache = new Map();
function colorOf(hex) {
  let c = colorCache.get(hex);
  if (!c) { c = new THREE.Color(hex); colorCache.set(hex, c); }
  return c;
}

const TRACERS = [colorOf(0xaed8ff), colorOf(0xffb14e), colorOf(0xff5ce0)];

// =============================================================================
// Instanced screen-space streaks (bullets, lasers, beams)
// =============================================================================
class Streaks {
  constructor(scene, capacity) {
    this.capacity = capacity;
    this.count = 0;
    this.start = new Float32Array(capacity * 3);
    this.end = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.width = new Float32Array(capacity);

    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    geo.setAttribute('aStart', new THREE.InstancedBufferAttribute(this.start, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aEnd', new THREE.InstancedBufferAttribute(this.end, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aWidth', new THREE.InstancedBufferAttribute(this.width, 1).setUsage(THREE.DynamicDrawUsage));
    geo.instanceCount = 0;

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uResolution: { value: new THREE.Vector2(1600, 900) } },
      vertexShader: /* glsl */ `
        attribute vec3 aStart;
        attribute vec3 aEnd;
        attribute vec3 aColor;
        attribute float aWidth;
        uniform vec2 uResolution;
        varying vec3 vColor;
        varying vec2 vUv;
        void main() {
          vec4 vs = modelViewMatrix * vec4(aStart, 1.0);
          vec4 ve = modelViewMatrix * vec4(aEnd, 1.0);
          vec4 cs = projectionMatrix * vs;
          vec4 ce = projectionMatrix * ve;
          float sw = max(0.0001, abs(cs.w));
          float ew = max(0.0001, abs(ce.w));
          vec2 ss = cs.xy / sw;
          vec2 se = ce.xy / ew;
          vec2 dir = (se - ss) * uResolution;
          float len = length(dir);
          dir = len > 1e-4 ? dir / len : vec2(0.0, 1.0);
          vec2 perp = vec2(-dir.y, dir.x);
          vec4 clip = mix(cs, ce, position.y + 0.5);
          clip.x += perp.x * (aWidth / uResolution.x) * clip.w * position.x;
          clip.y += perp.y * (aWidth / uResolution.y) * clip.w * position.x;
          gl_Position = clip;
          vColor = aColor;
          vUv = uv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying vec2 vUv;
        void main() {
          float edge = 1.0 - abs(vUv.x * 2.0 - 1.0);
          float core = pow(edge, 1.4);
          float along = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.8, 1.0, vUv.y));
          gl_FragColor = vec4(vColor, core * (0.35 + 0.65 * along) * 0.95);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    scene.add(mesh);
    this.geo = geo;
    this.mesh = mesh;
  }

  reset() { this.count = 0; }

  add(x1, y1, z1, x2, y2, z2, width, color, intensity = 1) {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    const o = i * 3;
    this.start[o] = x1; this.start[o + 1] = y1; this.start[o + 2] = z1;
    this.end[o] = x2; this.end[o + 1] = y2; this.end[o + 2] = z2;
    this.col[o] = color.r * intensity;
    this.col[o + 1] = color.g * intensity;
    this.col[o + 2] = color.b * intensity;
    this.width[i] = width;
  }

  finish() {
    this.geo.instanceCount = this.count;
    this.geo.attributes.aStart.needsUpdate = true;
    this.geo.attributes.aEnd.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aWidth.needsUpdate = true;
  }

  setResolution(w, h) {
    this.material.uniforms.uResolution.value.set(w, h);
  }
}

// =============================================================================
// CPU-simulated point particles (glow / smoke)
// =============================================================================
class Particles {
  constructor(scene, { capacity, texture, additive, gravity = 0, renderOrder = 30, sizeScale = 1 }) {
    this.capacity = capacity;
    this.count = 0;
    this.pos = new Float32Array(capacity * 3);
    this.col = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.grow = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.gravity = gravity;
    this.sizeScale = sizeScale;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    this.geo = geo;

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uMap: { value: texture },
        uScale: { value: 900 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uScale;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float z = max(0.1, -mv.z);
          gl_PointSize = clamp(aSize * uScale / z, 1.0, 1024.0);
          gl_Position = projectionMatrix * mv;
          vColor = aColor;
          vAlpha = aAlpha;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(uMap, gl_PointCoord);
          if (t.a * vAlpha < 0.01) discard;
          gl_FragColor = vec4(vColor, t.a * vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const points = new THREE.Points(geo, this.material);
    points.frustumCulled = false;
    points.renderOrder = renderOrder;
    scene.add(points);
    this.points = points;
  }

  emit(x, y, z, vx, vy, vz, size, life, color, alpha = 1, grow = 0, drag = 0.6) {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    const o = i * 3;
    this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
    this.vel[o] = vx; this.vel[o + 1] = vy; this.vel[o + 2] = vz;
    this.col[o] = color.r; this.col[o + 1] = color.g; this.col[o + 2] = color.b;
    this.size[i] = size;
    this.alpha[i] = alpha;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grow[i] = grow;
    this.drag[i] = drag;
  }

  update(dt) {
    let n = this.count;
    for (let i = n - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const last = --n;
        if (i !== last) this.swap(i, last);
        continue;
      }
      const o = i * 3;
      const drag = 1 - this.drag[i] * dt;
      this.vel[o] *= drag;
      this.vel[o + 1] = this.vel[o + 1] * drag - this.gravity * dt;
      this.vel[o + 2] *= drag;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const t = this.life[i] / this.maxLife[i];
      this.alpha[i] = t * t * (0.55 + 0.45 * t);
    }
    this.count = n;
    this.geo.setDrawRange(0, n);
    if (n > 0) {
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.aColor.needsUpdate = true;
      this.geo.attributes.aSize.needsUpdate = true;
      this.geo.attributes.aAlpha.needsUpdate = true;
    }
  }

  swap(a, b) {
    const ao = a * 3, bo = b * 3;
    for (let k = 0; k < 3; k++) {
      let t = this.pos[ao + k]; this.pos[ao + k] = this.pos[bo + k]; this.pos[bo + k] = t;
      t = this.col[ao + k]; this.col[ao + k] = this.col[bo + k]; this.col[bo + k] = t;
      t = this.vel[ao + k]; this.vel[ao + k] = this.vel[bo + k]; this.vel[bo + k] = t;
    }
    let t = this.size[a]; this.size[a] = this.size[b]; this.size[b] = t;
    t = this.alpha[a]; this.alpha[a] = this.alpha[b]; this.alpha[b] = t;
    t = this.life[a]; this.life[a] = this.life[b]; this.life[b] = t;
    t = this.maxLife[a]; this.maxLife[a] = this.maxLife[b]; this.maxLife[b] = t;
    t = this.grow[a]; this.grow[a] = this.grow[b]; this.grow[b] = t;
    t = this.drag[a]; this.drag[a] = this.drag[b]; this.drag[b] = t;
  }

  setScale(s) { this.material.uniforms.uScale.value = s; }
}

// =============================================================================
// Ground-aligned decals (shockwave rings, scorch marks)
// =============================================================================
class Decals {
  constructor(scene, { capacity, texture, additive, renderOrder = 5, color = 0xffffff }) {
    this.capacity = capacity;
    this.count = 0;
    this.offset = new Float32Array(capacity * 3);
    this.scale = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.color = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.targetScale = new Float32Array(capacity);
    this.baseColor = new THREE.Color(color);

    const base = new THREE.PlaneGeometry(1, 1);
    base.rotateX(-Math.PI / 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(this.offset, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(this.scale, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    geo.instanceCount = 0;

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uMap: { value: texture } },
      vertexShader: /* glsl */ `
        attribute vec3 aOffset;
        attribute float aScale;
        attribute float aAlpha;
        attribute vec3 aColor;
        varying float vAlpha;
        varying vec3 vColor;
        varying vec2 vUv;
        void main() {
          vec3 p = position * vec3(aScale, 1.0, aScale) + aOffset;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          vUv = uv;
          vAlpha = aAlpha;
          vColor = aColor;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying float vAlpha;
        varying vec3 vColor;
        varying vec2 vUv;
        void main() {
          vec4 t = texture2D(uMap, vUv);
          gl_FragColor = vec4(vColor, t.a * vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = renderOrder;
    scene.add(mesh);
    this.geo = geo;
    this.mesh = mesh;
  }

  add(x, y, z, startScale, endScale, life, color = this.baseColor, alpha = 1) {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    const o = i * 3;
    this.offset[o] = x; this.offset[o + 1] = y; this.offset[o + 2] = z;
    this.scale[i] = startScale;
    this.targetScale[i] = endScale;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.alpha[i] = alpha;
    this.color[o] = color.r; this.color[o + 1] = color.g; this.color[o + 2] = color.b;
  }

  update(dt) {
    let n = this.count;
    for (let i = n - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const last = --n;
        if (i !== last) this.swap(i, last);
        continue;
      }
      const t = 1 - this.life[i] / this.maxLife[i];
      this.scale[i] += (this.targetScale[i] - this.scale[i]) * Math.min(1, dt * 5);
      this.alpha[i] = (1 - t) * (1 - t);
    }
    this.count = n;
    this.geo.instanceCount = n;
    if (n > 0) {
      this.geo.attributes.aOffset.needsUpdate = true;
      this.geo.attributes.aScale.needsUpdate = true;
      this.geo.attributes.aAlpha.needsUpdate = true;
      this.geo.attributes.aColor.needsUpdate = true;
    }
  }

  swap(a, b) {
    const ao = a * 3, bo = b * 3;
    for (let k = 0; k < 3; k++) {
      let t = this.offset[ao + k]; this.offset[ao + k] = this.offset[bo + k]; this.offset[bo + k] = t;
      t = this.color[ao + k]; this.color[ao + k] = this.color[bo + k]; this.color[bo + k] = t;
    }
    let t = this.scale[a]; this.scale[a] = this.scale[b]; this.scale[b] = t;
    t = this.targetScale[a]; this.targetScale[a] = this.targetScale[b]; this.targetScale[b] = t;
    t = this.alpha[a]; this.alpha[a] = this.alpha[b]; this.alpha[b] = t;
    t = this.life[a]; this.life[a] = this.life[b]; this.life[b] = t;
    t = this.maxLife[a]; this.maxLife[a] = this.maxLife[b]; this.maxLife[b] = t;
  }
}

// =============================================================================
// Void spawn light columns (narrow at the top, wide at the ground)
// =============================================================================
class SpawnColumns {
  constructor(scene, capacity = 192) {
    this.capacity = capacity;
    this.count = 0;
    this.off = new Float32Array(capacity * 3);
    this.height = new Float32Array(capacity);
    this.radius = new Float32Array(capacity);
    this.col = new Float32Array(capacity * 3);
    this.alpha = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);

    const base = new THREE.CylinderGeometry(0.14, 1, 1, 10, 1, true);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('normal', base.attributes.normal);
    geo.setAttribute('uv', base.attributes.uv);
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(this.off, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aHeight', new THREE.InstancedBufferAttribute(this.height, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aRadius', new THREE.InstancedBufferAttribute(this.radius, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.instanceCount = 0;

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 aOffset;
        attribute float aHeight;
        attribute float aRadius;
        attribute vec3 aColor;
        attribute float aAlpha;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          p.x *= aRadius;
          p.z *= aRadius;
          p.y = (p.y + 0.5) * aHeight;
          vec3 world = aOffset + p;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
          vUv = uv;
          vColor = aColor;
          vAlpha = aAlpha;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float bottom = smoothstep(0.0, 0.06, vUv.y);
          float top = 1.0 - smoothstep(0.55, 1.0, vUv.y);
          float bands = 0.72 + 0.28 * sin(vUv.y * 34.0 - uTime * 12.0 + vUv.x * 6.283);
          float a = vAlpha * bottom * top * (0.22 + 0.20 * bands);
          gl_FragColor = vec4(vColor * 1.25, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 22;
    scene.add(mesh);
    this.geo = geo;
  }

  add(x, y, z, height, radius, color, life = 1.3) {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    const o = i * 3;
    this.off[o] = x; this.off[o + 1] = y; this.off[o + 2] = z;
    this.height[i] = height;
    this.radius[i] = radius;
    this.col[o] = color.r; this.col[o + 1] = color.g; this.col[o + 2] = color.b;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.alpha[i] = 0;
  }

  update(dt) {
    this.material.uniforms.uTime.value += dt;
    let n = this.count;
    for (let i = n - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const last = --n;
        if (i !== last) this.swap(i, last);
        continue;
      }
      const s = 1 - this.life[i] / this.maxLife[i];
      this.alpha[i] = Math.min(1, s * 10) * Math.pow(1 - s, 0.55);
      this.radius[i] *= 1 + dt * 0.6;
    }
    this.count = n;
    this.geo.instanceCount = n;
    if (n > 0) {
      this.geo.attributes.aOffset.needsUpdate = true;
      this.geo.attributes.aHeight.needsUpdate = true;
      this.geo.attributes.aRadius.needsUpdate = true;
      this.geo.attributes.aColor.needsUpdate = true;
      this.geo.attributes.aAlpha.needsUpdate = true;
    }
  }

  swap(a, b) {
    const ao = a * 3, bo = b * 3;
    for (let k = 0; k < 3; k++) {
      let t = this.off[ao + k]; this.off[ao + k] = this.off[bo + k]; this.off[bo + k] = t;
      t = this.col[ao + k]; this.col[ao + k] = this.col[bo + k]; this.col[bo + k] = t;
    }
    let t = this.height[a]; this.height[a] = this.height[b]; this.height[b] = t;
    t = this.radius[a]; this.radius[a] = this.radius[b]; this.radius[b] = t;
    t = this.alpha[a]; this.alpha[a] = this.alpha[b]; this.alpha[b] = t;
    t = this.life[a]; this.life[a] = this.life[b]; this.life[b] = t;
    t = this.maxLife[a]; this.maxLife[a] = this.maxLife[b]; this.maxLife[b] = t;
  }
}

// =============================================================================
// Ambient wind-blown dust (detail mode only)
// =============================================================================
class Dust {
  constructor(scene, count = 700) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      this.pos[o] = (Math.random() - 0.5) * 420;
      this.pos[o + 1] = -10 + Math.random() * 120;
      this.pos[o + 2] = (Math.random() - 0.5) * 420;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.PointsMaterial({
      size: 0.45,
      map: makeGlowTexture(32),
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      color: 0xe2d2ae,
      sizeAttenuation: true,
      blending: THREE.NormalBlending,
      fog: true,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 24;
    this.points.visible = false;
    scene.add(this.points);
    this.time = 0;
  }

  setVisible(visible) {
    this.points.visible = !!visible;
  }

  update(dt, camera) {
    if (!this.points.visible) return;
    this.time += dt;
    this.points.position.set(camera.position.x, camera.position.y - 24, camera.position.z);
    const pos = this.pos;
    for (let i = 0; i < this.count; i++) {
      const o = i * 3;
      pos[o] += dt * (2.2 + (i & 7) * 0.18);
      pos[o + 1] += Math.sin(this.time * 0.8 + i) * dt * 0.7;
      if (pos[o] > 210) pos[o] -= 420;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.material.opacity = 0.24 + Math.sin(this.time * 0.7) * 0.04;
  }
}

// =============================================================================
// FX orchestrator
// =============================================================================
export class FX {
  constructor(scene, camera, renderer) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.sim = null;
    this.time = 0;
    this.shake = 0;
    this.shakeCooldown = 0;

    this.streaks = new Streaks(scene, MAX_STREAKS);
    const glowTex = makeSparkTexture(64);
    const bloodTex = makeGlowTexture(64);
    const smokeTex = makeSmokeTexture(128);
    const ringTex = makeRingTexture(128);
    const scorchTex = makeScorchTexture(128);

    this.glow = new Particles(scene, {
      capacity: MAX_GLOW, texture: glowTex, additive: true, gravity: 0, renderOrder: 32,
    });
    this.smoke = new Particles(scene, {
      capacity: MAX_SMOKE, texture: smokeTex, additive: false, gravity: -1.5, renderOrder: 30,
    });
    this.blood = new Particles(scene, {
      capacity: 6000, texture: bloodTex, additive: false, gravity: -26, renderOrder: 31,
    });
    this.rings = new Decals(scene, {
      capacity: 96, texture: ringTex, additive: true, renderOrder: 8,
    });
    this.scorch = new Decals(scene, {
      capacity: 96, texture: scorchTex, additive: false, renderOrder: 6, color: 0x201811,
    });
    this.bloodDecals = new Decals(scene, {
      capacity: 96, texture: scorchTex, additive: false, renderOrder: 7, color: 0x73090f,
    });
    this.columns = new SpawnColumns(scene, 192);
    this._lastSpawnColumn = -10;
    this.detail = false;
    this.dust = new Dust(scene, 700);

    this.beams = [];
    this.beamPool = [];
    for (let i = 0; i < 3200; i++) {
      this.beamPool.push({
        x1: 0, y1: 0, z1: 0, x2: 0, y2: 0, z2: 0,
        width: 2, life: 0, maxLife: 1, color: new THREE.Color(),
      });
    }
    this.fires = [];

    this._lastMuzzle = 0;
    this._lastImpact = 0;
    this.setSize(renderer.domElement.width, renderer.domElement.height);
    this.resize();
  }

  resize() {
    const size = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(size);
    this.streaks.setResolution(size.x, size.y);
    const cam = this.camera;
    const scale = size.y / (2 * Math.tan((cam.fov * Math.PI) / 360));
    this.glow.setScale(scale);
    this.smoke.setScale(scale);
    this.blood.setScale(scale);
  }

  setSize(w, h) {
    this.streaks.setResolution(w, h);
  }

  setDetail(enabled) {
    this.detail = !!enabled;
    this.dust.setVisible(this.detail);
  }

  dist2(x, z) {
    const dx = this.camera.position.x - x;
    const dz = this.camera.position.z - z;
    return dx * dx + dz * dz;
  }

  near(x, z, range) {
    return this.dist2(x, z) < range * range;
  }

  // ---- events from simulation --------------------------------------------
  spawn(x, y, z, faction, type) {
    if (!this.near(x, z, 4200)) return;
    if (faction === 2) {
      // voidborn reinforcements arrive in a tall purple light column
      const purple = colorOf(0xa64cff);
      const lowCamera = this.camera.position.y < 90;
      const close = this.dist2(x, z) < (lowCamera ? 120 * 120 : 45 * 45);
      if (!close && this.time - this._lastSpawnColumn > 0.15) {
        this._lastSpawnColumn = this.time;
        this.columns.add(x, y, z, 230 + Math.random() * 110, 5.0 + Math.random() * 2.0, purple, 1.0 + Math.random() * 0.35);
        this.rings.add(x, y + 0.18, z, 3.0, 12, 0.5, purple, 0.5);
      }
      for (let i = 0; i < 3; i++) {
        this.glow.emit(x + (Math.random() - 0.5) * 2.4, y + Math.random() * 14, z + (Math.random() - 0.5) * 2.4,
          0, 8 + Math.random() * 12, 0, 0.45, 0.5, purple, 0.7, 0.7, 1.1);
      }
    } else {
      this.smoke.emit(x, y + 0.4, z, (Math.random() - 0.5) * 2, 1.2, (Math.random() - 0.5) * 2,
        2.2, 1.1, colorOf(0xb8a17c), 0.28, 2.6, 1.2);
    }
  }

  death(x, y, z, faction, type, groundY) {
    if (!this.near(x, z, 2500)) return;
    // all living creatures bleed; no death explosion
    const dark = Math.random() < 0.5;
    const col = colorOf(dark ? 0x9c0f16 : 0xc0141f);
    const n = (this.detail ? 18 : 12) + ((Math.random() * 6) | 0);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.8 + Math.random() * 4.5;
      this.blood.emit(
        x + (Math.random() - 0.5) * 0.6,
        y + (Math.random() - 0.5) * 0.6,
        z + (Math.random() - 0.5) * 0.6,
        Math.cos(a) * sp, 0.3 + Math.random() * 3.4, Math.sin(a) * sp,
        0.12 + Math.random() * 0.2, 0.4 + Math.random() * 0.45,
        col, 0.95, 0.1, 1.5
      );
    }
    // soft red spray cloud so the death reads from mid altitude too
    for (let i = 0; i < (this.detail ? 6 : 4); i++) {
      this.blood.emit(
        x + (Math.random() - 0.5) * 1.1, y + (Math.random() - 0.5) * 0.5, z + (Math.random() - 0.5) * 1.1,
        (Math.random() - 0.5) * 2.2, 0.9 + Math.random() * 1.6, (Math.random() - 0.5) * 2.2,
        1.0 + Math.random() * 0.8, 0.62, colorOf(0xb0151e), 0.32, 1.5, 1.1
      );
    }
    this.smoke.emit(
      x, y - 0.2, z, (Math.random() - 0.5) * 1.6, 0.6 + Math.random() * 1.2, (Math.random() - 0.5) * 1.6,
      1.0 + Math.random() * 0.7, 0.6, colorOf(0x6d0d12), 0.25, 1.3, 1.2
    );
    const gy = groundY !== undefined ? groundY : y - 1;
    if (this.near(x, z, 1100) && Math.random() < 0.5) {
      this.bloodDecals.add(x, gy + 0.16, z, 0.8 + Math.random() * 0.5, 1.8 + Math.random() * 1.1,
        22, this.bloodDecals.baseColor, 0.85);
    }
  }

  muzzle(x, y, z, faction, size = 1) {
    if (!this.near(x, z, 1100)) return;
    if (Math.random() > (this.detail ? 0.55 : 0.34)) return;
    const col = TRACERS[faction] || TRACERS[0];
    this.glow.emit(x, y, z, 0, 0, 0, 0.55 * size, 0.07, colorOf(0xfff1c9), 1, 2.2, 0.2);
    this.glow.emit(x, y, z, 0, 0, 0, 0.9 * size, 0.06, col, 0.7, 2.6, 0.2);
  }

  impact(x, y, z, faction) {
    if (!this.near(x, z, 1600)) return;
    if (Math.random() > (this.detail ? 0.58 : 0.45)) return;
    const col = TRACERS[faction] || TRACERS[0];
    for (let i = 0; i < (this.detail ? 4 : 2); i++) {
      this.glow.emit(x, y, z,
        (Math.random() - 0.5) * 14, 3 + Math.random() * 8, (Math.random() - 0.5) * 14,
        0.35, 0.32, i === 0 ? colorOf(0xffd9a0) : col, 0.8, 0.4, 0.9);
    }
    this.smoke.emit(x, y, z, 0.4, 1.6, 0.4, 1.6, 0.9, colorOf(0xa89070), 0.3, 3.2, 1);
  }

  beam(x1, y1, z1, x2, y2, z2, width, colorHex, life) {
    if (!this.beamPool.length) return;
    const b = this.beamPool.pop();
    b.x1 = x1; b.y1 = y1; b.z1 = z1;
    b.x2 = x2; b.y2 = y2; b.z2 = z2;
    b.width = width;
    b.life = life;
    b.maxLife = life;
    b.color.copy(colorOf(colorHex));
    this.beams.push(b);
  }

  melee(x, y, z, heading, faction) {
    if (!this.near(x, z, 1400)) return;
    const col = TRACERS[faction] || TRACERS[0];
    const hexes = [0xcfe9ff, 0xffc27a, 0xff7ce8];
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    this.beam(x - fx * 1.4, y - 0.2, z - fz * 1.4, x + fx * 2.8, y + 0.7, z + fz * 2.8, 5, hexes[faction] || 0xffffff, 0.11);
    this.glow.emit(x, y, z, 0, 0, 0, 1.2, 0.12, col, 0.8, 0.8, 1);
  }

  jump(x, y, z, faction) {
    if (!this.near(x, z, 1600)) return;
    const col = TRACERS[faction] || TRACERS[0];
    for (let i = 0; i < (this.detail ? 8 : 5); i++) {
      this.smoke.emit(x, y - 1, z,
        (Math.random() - 0.5) * 10, 1 + Math.random() * 4, (Math.random() - 0.5) * 10,
        1.8, 0.8, colorOf(0xbba37e), 0.3, 2.5, 1.6);
    }
    this.glow.emit(x, y, z, 0, 0, 0, 2, 0.2, col, 0.5, 2, 1);
  }

  explosion(x, y, z, radius, kind) {
    const big = kind === 3;
    const scale = big ? 2.0 : Math.min(1.7, radius / 6);
    if (this.near(x, z, 5200)) {
      const fcol = colorOf(0xffae4f);
      const hot = colorOf(0xfff4d2);
      // brilliant core flash
      this.glow.emit(x, y + radius * 0.2, z, 0, 0, 0, radius * 2.2, 0.18, hot, 1, radius * 1.5, 1.5);
      // fire core
      const boost = this.detail ? 1.65 : 1;
      const nfire = Math.round((big ? 9 : 4) * boost);
      for (let i = 0; i < nfire; i++) {
        this.glow.emit(
          x + (Math.random() - 0.5) * radius * 0.6,
          y + Math.random() * radius * 0.4,
          z + (Math.random() - 0.5) * radius * 0.6,
          (Math.random() - 0.5) * 8, 5 + Math.random() * 12, (Math.random() - 0.5) * 8,
          radius * (1.2 + Math.random() * 1.1) * (big ? 1.25 : 1), 0.5 + Math.random() * 0.35,
          i === 0 ? hot : fcol, 0.95, radius * 2.4, 1.2
        );
      }
      // sparks
      const nspark = Math.round((big ? 44 : 16) * boost);
      for (let i = 0; i < nspark; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 20 + Math.random() * (big ? 100 : 50);
        this.glow.emit(x, y + 1, z,
          Math.cos(a) * sp, 10 + Math.random() * sp * 0.8, Math.sin(a) * sp,
          0.6 + Math.random() * (big ? 1.4 : 0.6), 0.6 + Math.random() * 1.1,
          hot, 1, -0.4, 0.5);
      }
      // smoke
      const nsmoke = Math.round((big ? 26 : 10) * boost);
      for (let i = 0; i < nsmoke; i++) {
        const a = Math.random() * Math.PI * 2;
        this.smoke.emit(x + Math.cos(a) * radius * 0.3, y + Math.random() * radius * 0.5, z + Math.sin(a) * radius * 0.3,
          Math.cos(a) * (5 + Math.random() * 10), 5 + Math.random() * 9, Math.sin(a) * (5 + Math.random() * 10),
          radius * (0.7 + Math.random() * 1.0), 1.9 + Math.random() * 1.8,
          colorOf(0x5d5145), 0.5, radius * 1.6, 1.0);
      }
      this.rings.add(x, y + 0.25, z, radius * 0.3, radius * 2.8, 0.6, fcol, 1.0);
      if (big) this.rings.add(x, y + 0.4, z, radius * 0.4, radius * 4.2, 1.0, hot, 0.8);
      this.scorch.add(x, y + 0.18, z, radius * 0.4, radius * 1.6, 16, this.scorch.baseColor, 0.6);
      const d2 = this.dist2(x, z);
      if ((big || radius >= 22) && this.shakeCooldown <= 0 && d2 < 1200 * 1200) {
        const dist = Math.sqrt(d2);
        this.shake = Math.max(this.shake, 0.08 + 0.3 * (1 - dist / 1200));
        this.shakeCooldown = 0.9;
      }
      if (big || radius > 18 || (radius > 9 && Math.random() < 0.22)) {
        this.addFire(x, y, z, big ? 2 : 1);
      }
    }
  }

  addFire(x, y, z, size) {
    if (this.fires.length >= 26) return;
    this.fires.push({
      x, y, z, size, t: 0, life: 12 + Math.random() * 10,
      smokeT: Math.random() * 0.2, glowT: 0,
    });
  }

  updateFires(dt) {
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.t += dt;
      if (f.t > f.life) { this.fires.splice(i, 1); continue; }
      f.smokeT -= dt;
      f.glowT -= dt;
      if (f.smokeT <= 0) {
        f.smokeT = 0.16;
        const a = Math.random() * Math.PI * 2;
        this.smoke.emit(
          f.x + Math.cos(a) * 1.5 * f.size, f.y + 1.5, f.z + Math.sin(a) * 1.5 * f.size,
          (Math.random() - 0.5) * 3 + 1.2, 6 + Math.random() * 5 * f.size, (Math.random() - 0.5) * 3 + 0.8,
          (2.4 + Math.random() * 2.4) * f.size, 2.4 + Math.random() * 2.4,
          colorOf(0x413a33), 0.34, 5.5 * f.size, 0.8
        );
      }
      if (f.glowT <= 0) {
        f.glowT = 0.07;
        this.glow.emit(
          f.x + (Math.random() - 0.5) * 4 * f.size, f.y + 0.4,
          f.z + (Math.random() - 0.5) * 4 * f.size,
          (Math.random() - 0.5) * 2, 3 + Math.random() * 4, (Math.random() - 0.5) * 2,
          (0.9 + Math.random() * 1.4) * f.size, 0.3 + Math.random() * 0.3,
          colorOf(0xff8a3d), 0.75, 0.8, 0.7
        );
      }
    }
  }

  rocketTrail(x, y, z, kind) {
    if (!this.near(x, z, 2600)) return;
    if (Math.random() > 0.7) return;
    this.smoke.emit(x, y, z, (Math.random() - 0.5) * 2, 1.2, (Math.random() - 0.5) * 2,
      kind === 2 ? 1.6 : 1.2, 0.9, colorOf(0x8e8478), 0.28, 2.4, 0.7);
    if (Math.random() < 0.4) this.glow.emit(x, y, z, 0, 0, 0, 0.8, 0.08, colorOf(0xffc272), 0.9, 0.5, 0.3);
  }

  shellTrail(x, y, z) {
    if (!this.near(x, z, 6000)) return;
    this.glow.emit(x, y, z, 0, 0, 0, 5.2, 0.18, colorOf(0xffd9a0), 1.0, 1.6, 0.5);
    if (Math.random() < 0.5) {
      this.smoke.emit(x, y, z, 0, 1, 0, 2.8, 1.5, colorOf(0x9b8e7c), 0.28, 3.4, 1);
    }
  }

  mgShot(x, y, z) {
    if (!this.near(x, z, 1400)) return;
    if (Math.random() > 0.5) return;
    this.glow.emit(x, y, z, 0, 0, 0, 1.6, 0.08, colorOf(0xfff0c9), 1, 3, 0.2);
  }

  mantaBeam(x, y, z, radius) {
    if (!this.near(x, z, 3200)) return;
    const col = colorOf(0xffd35c);
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius;
      this.glow.emit(x + Math.cos(a) * r, y + 0.3, z + Math.sin(a) * r,
        Math.cos(a) * 6, 8 + Math.random() * 20, Math.sin(a) * 6,
        1.0 + Math.random() * 1.4, 0.5 + Math.random() * 0.4, col, 0.9, 0.4, 0.7);
    }
    if (Math.random() < 0.4) {
      this.smoke.emit(x + (Math.random() - 0.5) * radius, y + 0.5, z + (Math.random() - 0.5) * radius,
        (Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6,
        3.2, 1.5, colorOf(0x8d7a5e), 0.25, 3.4, 1);
    }
    this.rings.add(x, y + 0.2, z, radius * 0.7, radius * 1.6, 0.24, col, 0.4);
  }

  support(name, x, y, z) {
    if (name === 'cannon_fire') {
      if (!this.near(x, z, 4000)) return;
      for (let i = 0; i < 10; i++) {
        this.smoke.emit(x, y, z,
          (Math.random() - 0.5) * 18, Math.random() * 8, (Math.random() - 0.5) * 18,
          3 + Math.random() * 3, 1.4, colorOf(0xa49782), 0.4, 5, 1.1);
      }
      this.glow.emit(x, y, z, 0, 0, 0, 8, 0.3, colorOf(0xffd6a0), 1, 4, 1);
    } else if (name === 'manta_in' || name === 'manta_out') {
      if (!this.near(x, z, 6000)) return;
      const col = colorOf(0xff5ce1);
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = 20 + Math.random() * 50;
        this.glow.emit(x + Math.cos(a) * r, y + (Math.random() - 0.5) * 80, z + Math.sin(a) * r,
          -Math.cos(a) * 30, (Math.random() - 0.5) * 30, -Math.sin(a) * 30,
          1.6 + Math.random() * 3, 0.8 + Math.random() * 0.8, col, 0.9, 1, 0.8);
      }
      this.rings.add(x, y, z, 20, 160, 1.2, col, 0.5);
    } else if (name === 'drone_deploy') {
      if (!this.near(x, z, 5000)) return;
      this.rings.add(x, y, z, 20, 120, 0.9, colorOf(0x9fe7ff), 0.4);
    }
  }

  // ---- frame --------------------------------------------------------------
  update(dt) {
    this.time += dt;
    this.shakeCooldown = Math.max(0, this.shakeCooldown - dt);
    this.shake = Math.max(0, this.shake - dt * 3.2);

    this.glow.update(dt);
    this.smoke.update(dt);
    this.blood.update(dt);
    this.rings.update(dt);
    this.scorch.update(dt);
    this.bloodDecals.update(dt);
    this.columns.update(dt);
    this.dust.update(dt, this.camera);
    this.updateFires(dt);

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.beams[i] = this.beams[this.beams.length - 1];
        this.beams.pop();
        this.beamPool.push(b);
      }
    }

    this.streaks.reset();
    // live projectiles
    if (this.sim) {
      const p = this.sim.projectiles;
      for (let k = 0; k < p.count; k++) {
        const i = p.active[k];
        const kind = p.kind[i];
        const speed = Math.hypot(p.vx[i], p.vy[i], p.vz[i]) || 1;
        const tail = kind === 0 ? 0.014 : 0.03;
        const tx = p.x[i] - p.vx[i] * tail;
        const ty = p.y[i] - p.vy[i] * tail;
        const tz = p.z[i] - p.vz[i] * tail;
        if (kind === 0) {
          this.streaks.add(tx, ty, tz, p.x[i], p.y[i], p.z[i], 2.2, TRACERS[p.faction[i]] || TRACERS[0], 1.15);
        } else {
          this.streaks.add(tx, ty, tz, p.x[i], p.y[i], p.z[i], 6.0, colorOf(0xffa64d), 1.5);
          this.streaks.add(tx, ty, tz, p.x[i], p.y[i], p.z[i], 2.2, colorOf(0xfff2cf), 1.4);
        }
      }
    }
    // beams
    for (const b of this.beams) {
      const k = Math.max(0, Math.min(1, b.life / b.maxLife));
      this.streaks.add(b.x1, b.y1, b.z1, b.x2, b.y2, b.z2, b.width, b.color, 0.7 + 1.1 * k);
    }
    this.streaks.finish();
  }
}
