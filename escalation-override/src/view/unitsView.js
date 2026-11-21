import * as THREE from 'three';
import { MAX_UNITS, T, UNIT_TYPES } from '../config.js';
import { createUnitMaterial } from '../util/geom.js';
import { buildUnitGeometry } from './unitModels.js';
import { makeMarkerTexture } from '../util/textures.js';

// expected worst-case counts per unit type at the population cap
const CAPACITY = [7800, 1000, 7200, 2000, 8000, 700, 1];

const DOT_COLORS = [
  new THREE.Color(0x58b6ff),
  new THREE.Color(0xffb257),
  new THREE.Color(0xc96bff),
  new THREE.Color(0x9fe8ff),
];
const DOT_HEIGHT = [2.0, 2.4, 2.0, 2.1, 3.1, 3.9, 2.0];

/**
 * Faction-coloured point overlay. At strategic altitude individual soldiers are
 * sub-pixel in the model pass, so these give the formations readable colour.
 */
class UnitDots {
  constructor(scene) {
    const cap = MAX_UNITS + 1;
    this.cap = cap;
    this.count = 0;
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.size = new Float32Array(cap);
    this.alpha = new Float32Array(cap);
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
      blending: THREE.NormalBlending,
      uniforms: {
        uMap: { value: makeMarkerTexture(64) },
        uPR: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPR;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uPR;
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
          float a = t.a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 18;
    scene.add(this.points);
  }

  update(units, camera) {
    const px = units.px, py = units.py, pz = units.pz;
    const CAM = camera.position;
    let n = 0;
    for (let i = 0; i < units.usedMax && n < this.cap; i++) {
      if (!(units.flags[i] & 1)) continue;
      const type = units.type[i];
      if (type === T.PLAYER) continue;
      const cfg = UNIT_TYPES[type];
      const dx = px[i] - CAM.x;
      const dz = pz[i] - CAM.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 150 * 150) continue;
      const dist = Math.sqrt(d2);
      const lift = 1 + Math.min(2.4, Math.max(0, (dist - 260) / 1050));
      const y = py[i] + (cfg.hover || 0) + DOT_HEIGHT[type] * cfg.scale * lift;
      const dotA = Math.min(1, (dist - 150) / 260);
      const o = n * 3;
      this.pos[o] = px[i];
      this.pos[o + 1] = y;
      this.pos[o + 2] = pz[i];
      const c = DOT_COLORS[units.faction[i]] || DOT_COLORS[0];
      this.col[o] = c.r;
      this.col[o + 1] = c.g;
      this.col[o + 2] = c.b;
      this.size[n] = 4.6;
      this.alpha[n] = dotA * 0.95;
      n++;
    }
    this.count = n;
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}

export class UnitsView {
  constructor(scene, sim, camera) {
    this.sim = sim;
    this.camera = camera;
    this.material = createUnitMaterial();
    this.entries = [];
    this.time = 0;

    for (let t = 0; t < UNIT_TYPES.length; t++) {
      const geo = buildUnitGeometry(t);
      const mesh = new THREE.InstancedMesh(geo, this.material, CAPACITY[t]);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      scene.add(mesh);
      this.entries.push({
        mesh,
        arr: mesh.instanceMatrix.array,
        count: 0,
        capacity: CAPACITY[t],
      });
    }

    // player marker
    const ringGeo = new THREE.TorusGeometry(1.05, 0.08, 4, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.markerMat = new THREE.MeshBasicMaterial({
      color: 0x9fe8ff, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.marker = new THREE.Mesh(ringGeo, this.markerMat);
    this.marker.visible = false;
    this.marker.frustumCulled = false;
    scene.add(this.marker);

    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0x9fe8ff, transparent: true, opacity: 0.09,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const beaconGeo = new THREE.CylinderGeometry(0.55, 0.9, 34, 8, 1, true);
    this.beacon = new THREE.Mesh(beaconGeo, beaconMat);
    this.beacon.visible = false;
    scene.add(this.beacon);

    this.dots = new UnitDots(scene);
  }

  update(dt) {
    const sim = this.sim;
    const u = sim.units;
    this.time += dt;
    const t = this.time;
    const counts = [0, 0, 0, 0, 0, 0, 0];
    const cam = this.camera.position;

    for (let i = 0; i < u.usedMax; i++) {
      if (!(u.flags[i] & 1)) continue;
      const type = u.type[i];
      if (type === T.PLAYER) continue;
      const entry = this.entries[type];
      const idx = counts[type];
      if (idx >= entry.capacity) continue;
      counts[type] = idx + 1;

      const cfg = UNIT_TYPES[type];
      const arr = entry.arr;
      const o = idx * 16;
      const h = u.heading[i];
      const c = Math.cos(h);
      const s = Math.sin(h);

      let y = u.py[i];
      if (cfg.hover) y += cfg.hover;
      if (type === T.VOID_TRIPOD) {
        y += Math.sin(t * 3.4 + u.phase[i] * 6.283) * 0.14;
      } else if (type === T.VOID_DEFENDER) {
        y += Math.sin(t * 1.6 + u.phase[i] * 6.283) * 0.35;
      } else {
        y += Math.sin(t * 6.5 + u.phase[i] * 6.283) * 0.045 + 0.02;
      }

      // subtle zoom-dependent scale keeps formations readable from altitude
      const dx = u.px[i] - cam.x;
      const dy = y - cam.y;
      const dz = u.pz[i] - cam.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const lift = 1 + Math.min(2.4, Math.max(0, (dist - 260) / 1050));
      const sc = cfg.scale * lift;

      arr[o] = c * sc;
      arr[o + 1] = 0;
      arr[o + 2] = -s * sc;
      arr[o + 3] = 0;
      arr[o + 4] = 0;
      arr[o + 5] = sc;
      arr[o + 6] = 0;
      arr[o + 7] = 0;
      arr[o + 8] = s * sc;
      arr[o + 9] = 0;
      arr[o + 10] = c * sc;
      arr[o + 11] = 0;
      arr[o + 12] = u.px[i];
      arr[o + 13] = y;
      arr[o + 14] = u.pz[i];
      arr[o + 15] = 1;
    }

    for (let type = 0; type < this.entries.length; type++) {
      const e = this.entries[type];
      e.mesh.count = counts[type];
      if (counts[type] > 0) e.mesh.instanceMatrix.needsUpdate = true;
    }

    const p = sim.player;
    // first-person observer: no body, marker or beacon is drawn
    this.marker.visible = false;
    this.beacon.visible = false;

    this.dots.update(u, this.camera);
  }
}
