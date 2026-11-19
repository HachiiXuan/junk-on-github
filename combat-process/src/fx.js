// ---------------------------------------------------------------------------
// COMBAT PROCESS — particle bursts, scan rings, impact effects
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { TAU, rand } from './utils.js';

function makeParticleTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 13px "Consolas", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = '#%&@$*+=?!<>/\\|';
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      if (Math.random() < 0.3) continue;
      ctx.globalAlpha = 0.4 + Math.random() * 0.6;
      ctx.fillText(chars[(Math.random() * chars.length) | 0], 8 + x * 16, 8 + y * 16);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.max = 620;
    this.parts = [];
    this.tex = makeParticleTexture();

    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 3);
    this.sizes = new Float32Array(this.max);
    for (let i = 0; i < this.max; i++) {
      this.pos[i * 3 + 1] = -999;
      this.col[i * 3] = 1;
      this.col[i * 3 + 1] = 1;
      this.col[i * 3 + 2] = 1;
      this.sizes[i] = 0;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({
      size: 0.55,
      map: this.tex,
      transparent: true,
      alphaTest: 0.03,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      fog: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    scene.add(this.points);

    this.rings = [];
    this.beams = [];
    this.events = [];
    this._tmpColor = new THREE.Color();
    this.asciiMode = false;
  }

  setAsciiMode(on) {
    this.asciiMode = on;
    const m = this.points.material;
    // World-space point size explodes when a particle is close to the camera.
    // In ASCII mode use a fixed pixel size in the tiny offscreen buffer instead.
    m.sizeAttenuation = !on;
    m.size = on ? 2.7 : 0.52;
    m.needsUpdate = true;
  }

  burst(x, y, z, color, count = 14, opts = {}) {
    const speed = opts.speed === undefined ? 6 : opts.speed;
    const life = opts.life === undefined ? 0.7 : opts.life;
    const gravity = opts.gravity === undefined ? 9 : opts.gravity;
    const size = opts.size === undefined ? 0.5 : opts.size;
    const spread = opts.spread === undefined ? 1 : opts.spread;
    const c = this._tmpColor.setHex(color);
    for (let i = 0; i < count; i++) {
      if (this.parts.length >= this.max) this.parts.shift();
      const p = {
        x, y, z,
        vx: rand(-1, 1) * speed * spread,
        vy: rand(-0.2, 1) * speed,
        vz: rand(-1, 1) * speed * spread,
        life: life * rand(0.55, 1.25),
        maxLife: life,
        r: c.r, g: c.g, b: c.b,
        size: size * rand(0.6, 1.5),
        gravity,
        drag: opts.drag === undefined ? 1.6 : opts.drag,
      };
      this.parts.push(p);
    }
  }

  ring(x, y, z, color, maxRadius = 30, life = 1.6) {
    const geo = new THREE.RingGeometry(0.9, 1.0, 80);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + 0.08, z);
    mesh.scale.setScalar(0.4);
    mesh.renderOrder = 5;
    this.scene.add(mesh);
    this.rings.push({ mesh, mat, geo, t: 0, life, maxRadius });
    return mesh;
  }

  // expanding scan wave + a bright pulse column
  scan(x, y, z, color) {
    this.ring(x, y, z, color, 32, 1.9);
    const geo = new THREE.CylinderGeometry(1, 1, 0.7, 32, 1, true);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + 0.4, z);
    mesh.scale.set(0.5, 1, 0.5);
    mesh.renderOrder = 5;
    this.scene.add(mesh);
    this.rings.push({ mesh, mat, geo, t: 0, life: 1.2, maxRadius: 18, column: true });
    this.burst(x, y + 1, z, color, 26, { speed: 3.5, life: 1.1, gravity: -1, size: 0.6 });
  }

  impact(x, y, z, color) {
    this.burst(x, y, z, color, 7, { speed: 3.5, life: 0.35, gravity: 5, size: 0.32 });
  }

  clear() {
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.geo.dispose();
      r.mat.dispose();
    }
    this.rings.length = 0;
    for (const b of this.beams) {
      this.scene.remove(b.line);
      b.geo.dispose();
      b.mat.dispose();
    }
    this.beams.length = 0;
    this.parts.length = 0;
    for (let i = 0; i < this.max; i++) {
      this.pos[i * 3 + 1] = -999;
      this.sizes[i] = 0;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }

  beam(ax, ay, az, bx, by, bz, color, life = 0.06) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([ax, ay, az, bx, by, bz], 3));
    const mat = new THREE.LineBasicMaterial({
      color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    line.renderOrder = 6;
    this.scene.add(line);
    this.beams.push({ line, geo, mat, t: 0, life });
  }

  update(dt) {
    let wi = 0;
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.parts.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      const d = Math.max(0, 1 - p.drag * dt);
      p.vx *= d; p.vz *= d;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
    }
    for (let i = 0; i < this.max; i++) {
      const p = this.parts[i];
      if (!p) {
        this.sizes[i] = 0;
        this.pos[i * 3 + 1] = -999;
        continue;
      }
      this.pos[i * 3] = p.x;
      this.pos[i * 3 + 1] = p.y;
      this.pos[i * 3 + 2] = p.z;
      this.col[i * 3] = p.r;
      this.col[i * 3 + 1] = p.g;
      this.col[i * 3 + 2] = p.b;
      this.sizes[i] = p.size * Math.min(1, p.life / (p.maxLife * 0.5));
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const k = Math.min(1, r.t / r.life);
      const e = 1 - Math.pow(1 - k, 2);
      if (r.column) {
        r.mesh.scale.set(0.5 + e * 1.6, 1, 0.5 + e * 1.6);
        r.mat.opacity = 0.5 * (1 - k);
      } else {
        r.mesh.scale.setScalar(0.4 + e * r.maxRadius);
        r.mat.opacity = 0.85 * (1 - k) * (1 - k);
      }
      if (k >= 1) {
        this.scene.remove(r.mesh);
        r.geo.dispose();
        r.mat.dispose();
        this.rings.splice(i, 1);
      }
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.t += dt;
      const k = Math.min(1, b.t / b.life);
      b.mat.opacity = 0.9 * (1 - k);
      if (k >= 1) {
        this.scene.remove(b.line);
        b.geo.dispose();
        b.mat.dispose();
        this.beams.splice(i, 1);
      }
    }
  }
}
