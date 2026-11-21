import * as THREE from 'three';
import { WORLD } from '../config.js';
import { fbm } from './heightfield.js';
import { smoothstep } from '../util/rng.js';
import { makeSandTexture } from '../util/textures.js';
import { box, cone, mergeParts, part, createStructureMaterial } from '../util/geom.js';

export function createTerrain(scene, heightfield, layout) {
  const size = WORLD.half * 2;
  const segments = 224;

  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);

  const light = new THREE.Color(0xecd096);
  const mid = new THREE.Color(0xc99d60);
  const dark = new THREE.Color(0x9a7247);
  const rock = new THREE.Color(0x7d6650);
  const concrete = new THREE.Color(0x95876f);
  const c = new THREE.Color();

  const sites = layout.sites;
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = heightfield.heightAt(x, z);
    pos.setY(i, y);

    const n1 = fbm(x * 0.0032 + 7.3, z * 0.0032 - 2.1, 3);
    const n2 = fbm(x * 0.014 + 3.0, z * 0.014 + 9.0, 2);
    const mixDune = fbm(x * 0.0009 - 4.2, z * 0.0009 + 1.3, 2);
    const edge = smoothstep(WORLD.half * 0.5, WORLD.half * 0.95, Math.max(Math.abs(x), Math.abs(z)));

    c.copy(mid).lerp(light, Math.min(1, n1 * 1.2));
    c.lerp(dark, smoothstep(0.42, 0.9, n2) * 0.6);
    c.lerp(light, smoothstep(0.55, 0.85, mixDune) * 0.28);
    c.lerp(rock, edge * (0.35 + 0.45 * n2));
    c.multiplyScalar(0.9 + n2 * 0.16);

    for (let s = 0; s < sites.length; s++) {
      const site = sites[s];
      const d = Math.hypot(x - site.x, z - site.z);
      if (d < site.radius * 1.7) {
        const t = 1 - smoothstep(site.radius * 1.02, site.radius * 1.7, d);
        c.lerp(concrete, t * 0.42);
      }
    }

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const map = makeSandTexture(512);
  map.repeat.set(320, 320);
  const mat = new THREE.MeshLambertMaterial({ map, vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.receiveShadow = false;
  scene.add(mesh);

  // far ground skirt so the horizon never shows empty space
  const skirtGeo = new THREE.CircleGeometry(16000, 64);
  skirtGeo.rotateX(-Math.PI / 2);
  const skirt = new THREE.Mesh(
    skirtGeo,
    new THREE.MeshBasicMaterial({ color: 0xb49a73, fog: true })
  );
  skirt.position.y = -70;
  scene.add(skirt);

  // distant mountain ring for scale
  const mountains = buildMountains(layout);
  scene.add(mountains);

  return { mesh, skirt, mountains, material: mat };
}

function buildMountains(layout) {
  const rng = new (class { constructor() { this.s = 12345; } next() { this.s = (this.s * 16807) % 2147483647; return this.s / 2147483647; } })();
  const parts = [];
  const colors = [0xb69a74, 0xa98e6b, 0xc0a67f, 0x9f876a];
  const cx = layout.sites.reduce((a, s) => a + s.x, 0) / 3;
  const cz = layout.sites.reduce((a, s) => a + s.z, 0) / 3;
  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2 + rng.next() * 0.2;
    const rad = 6200 + rng.next() * 2600;
    const x = cx + Math.cos(ang) * rad;
    const z = cz + Math.sin(ang) * rad;
    const h = 180 + rng.next() * 360;
    const r = 380 + rng.next() * 760;
    const col = colors[Math.floor(rng.next() * colors.length)];
    const y = -80;
    parts.push(cone(r, h, 5 + Math.floor(rng.next() * 3), col, {
      pos: [x, y + h / 2, z],
      rot: [0, rng.next() * Math.PI, 0],
      scale: [1, 1, 0.6 + rng.next() * 0.5],
    }));
  }
  const geo = mergeParts(parts);
  const mat = createStructureMaterial();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}
