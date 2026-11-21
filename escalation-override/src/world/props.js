import * as THREE from 'three';
import { WORLD } from '../config.js';
import { RNG } from '../util/rng.js';
import { cone, box, ico, mergeParts, part, createLitMaterial } from '../util/geom.js';

/** Rocks, dry brush, wrecked vehicles and scattered debris across the desert. */
export function createProps(scene, layout, heightfield, seed) {
  const rng = new RNG((seed ^ 0x51ed270b) >>> 0);
  const group = new THREE.Group();

  // ---- rocks -------------------------------------------------------------
  const rockCount = 1200;
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const col = new THREE.Color();
  const rockColors = [0x8f7a5f, 0x9d8467, 0x77644f, 0xa38c70];
  for (let i = 0; i < rockCount; i++) {
    let x = 0, z = 0;
    for (let tries = 0; tries < 12; tries++) {
      x = rng.range(-WORLD.playHalf, WORLD.playHalf);
      z = rng.range(-WORLD.playHalf, WORLD.playHalf);
      let bad = false;
      for (const site of layout.sites) {
        if (Math.hypot(x - site.x, z - site.z) < site.radius + 60) { bad = true; break; }
      }
      if (!bad) break;
    }
    const edge = Math.max(Math.abs(x), Math.abs(z)) / WORLD.playHalf;
    const sc = rng.range(0.7, 2.2) * (0.7 + edge * 3.4);
    p.set(x, heightfield.heightAt(x, z) + sc * 0.25, z);
    e.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
    q.setFromEuler(e);
    s.set(sc * rng.range(0.8, 1.5), sc * rng.range(0.4, 0.9), sc * rng.range(0.8, 1.5));
    m.compose(p, q, s);
    rocks.setMatrixAt(i, m);
    col.set(rockColors[Math.floor(rng.next() * rockColors.length)]);
    rocks.setColorAt(i, col);
  }
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  rocks.frustumCulled = false;
  group.add(rocks);

  // ---- dry shrubs --------------------------------------------------------
  const shrubParts = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    shrubParts.push(cone(0.16, rng.range(0.8, 1.4), 3, i % 2 ? 0x6f6a42 : 0x83764a, {
      pos: [Math.sin(a) * 0.18, 0.5, Math.cos(a) * 0.18],
      rot: [Math.cos(a) * 0.4, a, -Math.sin(a) * 0.4],
    }));
  }
  const shrubGeo = mergeParts(shrubParts);
  const shrubMat = createLitMaterial({ side: THREE.DoubleSide });
  const shrubCount = 2600;
  const shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubCount);
  for (let i = 0; i < shrubCount; i++) {
    const x = rng.range(-WORLD.playHalf * 0.95, WORLD.playHalf * 0.95);
    const z = rng.range(-WORLD.playHalf * 0.95, WORLD.playHalf * 0.95);
    const sc = rng.range(0.7, 1.8);
    p.set(x, heightfield.heightAt(x, z), z);
    e.set(0, rng.range(0, 6.28), 0);
    q.setFromEuler(e);
    s.set(sc, sc * rng.range(0.7, 1.4), sc);
    m.compose(p, q, s);
    shrubs.setMatrixAt(i, m);
    col.setHSL(0.13 + rng.range(-0.03, 0.03), 0.18 + rng.range(0, 0.12), rng.range(0.24, 0.4));
    shrubs.setColorAt(i, col);
  }
  shrubs.instanceMatrix.needsUpdate = true;
  if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
  shrubs.frustumCulled = false;
  group.add(shrubs);

  // ---- wrecked vehicles --------------------------------------------------
  const wreckParts = [];
  const wrecks = 10;
  for (let i = 0; i < wrecks; i++) {
    let x = rng.range(-1500, 1500);
    let z = rng.range(-1500, 1500);
    for (const site of layout.sites) {
      if (Math.hypot(x - site.x, z - site.z) < 220) {
        x += (x - site.x) * 0.4;
        z += (z - site.z) * 0.4;
      }
    }
    const y = heightfield.heightAt(x, z);
    const a = rng.range(0, 6.28);
    const dark = rng.chance(0.5) ? 0x3a3530 : 0x4a4038;
    wreckParts.push(box(7, 1.5, 3.4, dark, { pos: [x, y + 0.7, z], rot: [0.05, a, 0.08] }));
    wreckParts.push(box(2.6, 1.4, 3, 0x2c2925, { pos: [x + Math.cos(a) * 1.7, y + 1.9, z - Math.sin(a) * 1.7], rot: [0.1, a, 0] }));
    wreckParts.push(box(1.2, 0.8, 3.6, 0x25221f, { pos: [x + Math.cos(a) * 3.1, y + 1.2, z - Math.sin(a) * 3.1], rot: [0, a, 0.2] }));
    for (let k = 0; k < 4; k++) {
      const ox = (k % 2 ? 1 : -1) * 2.2;
      const oz = (k < 2 ? 1 : -1) * 1.3;
      wreckParts.push(cone(0.8, 1.2, 6, 0x1e1c19, {
        pos: [x + Math.cos(a) * ox + Math.sin(a) * oz, y + 0.5, z - Math.sin(a) * ox + Math.cos(a) * oz],
        rot: [Math.PI / 2, a, 0],
      }));
    }
    // scattered pieces
    for (let k = 0; k < 5; k++) {
      wreckParts.push(box(rng.range(0.4, 1.4), rng.range(0.2, 0.7), rng.range(0.3, 1.2), 0x302b26, {
        pos: [x + rng.range(-8, 8), y + 0.4, z + rng.range(-8, 8)],
        rot: [rng.range(0, 1), rng.range(0, 6), rng.range(0, 1)],
      }));
    }
  }
  const wreckMesh = new THREE.Mesh(mergeParts(wreckParts), createLitMaterial({ flatShading: true }));
  group.add(wreckMesh);

  // ---- distant survey pylons --------------------------------------------
  const pylons = [];
  for (let i = 0; i < 14; i++) {
    const a = rng.range(0, 6.28);
    const r = rng.range(900, 2200);
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const y = heightfield.heightAt(x, z);
    pylons.push(box(0.8, 18, 0.8, 0x5a5147, { pos: [x, y + 9, z] }));
    pylons.push(box(4.5, 0.6, 0.6, 0x5a5147, { pos: [x, y + 17, z] }));
    pylons.push(ico(0.6, 0, 0xe8a33d, { pos: [x, y + 18.1, z], emissive: 1.2 }));
  }
  group.add(new THREE.Mesh(mergeParts(pylons), createLitMaterial()));

  scene.add(group);
  return group;
}
