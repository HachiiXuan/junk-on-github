import * as THREE from 'three';
import { box, cone, cyl, ico, sph, mergeParts, part } from '../util/geom.js';

/**
 * Low-poly unit meshes, origin at the feet, facing +Z. All coloured parts are
 * baked into vertex colours + emissive attributes so each unit type is a single
 * instanced draw call.
 */

const SEC = {
  cloth: 0x7397b2,
  clothDark: 0x4d6679,
  armor: 0x5d7a95,
  helmet: 0x465e71,
  metal: 0x2b343c,
  glow: 0x9fe8ff,
  accent: 0xff9a3d,
};

const REB = {
  cloth: 0xb79c69,
  clothDark: 0x8c7650,
  armor: 0x8c7753,
  helmet: 0xa38d5f,
  metal: 0x332e26,
  glow: 0xff8a3d,
  accent: 0xc95d2c,
};

const VOID = {
  dark: 0x3c2450,
  mid: 0x5a3278,
  light: 0x874bb0,
  glow: 0xff5ce1,
  eye: 0xffd35c,
};

export function buildUnitGeometry(typeId) {
  switch (typeId) {
    case 0: return secRifle();
    case 1: return secElite();
    case 2: return rebRifle();
    case 3: return rebPro();
    case 4: return voidTripod();
    case 5: return voidDefender();
    case 6: return player();
    default: return secRifle();
  }
}

function humanoidLegs(parts, cloth, metal, scale = 1) {
  const w = 0.2 * scale;
  for (const s of [-1, 1]) {
    parts.push(box(w, 0.8, 0.24, cloth, { pos: [s * 0.16, 0.42, 0] }));
    parts.push(box(w * 1.15, 0.16, 0.34, metal, { pos: [s * 0.16, 0.09, 0.05] }));
  }
}

function secRifle() {
  const p = [];
  humanoidLegs(p, SEC.clothDark, SEC.metal);
  p.push(box(0.58, 0.6, 0.34, SEC.cloth, { pos: [0, 1.06, 0] }));
  p.push(box(0.62, 0.4, 0.43, SEC.armor, { pos: [0, 1.15, 0.02] }));
  p.push(box(0.18, 0.16, 0.34, SEC.clothDark, { pos: [-0.37, 1.32, 0] }));
  p.push(box(0.18, 0.16, 0.34, SEC.clothDark, { pos: [0.37, 1.32, 0] }));
  p.push(box(0.3, 0.3, 0.32, SEC.helmet, { pos: [0, 1.56, 0] }));
  p.push(box(0.35, 0.14, 0.38, SEC.clothDark, { pos: [0, 1.69, 0] }));
  p.push(box(0.27, 0.07, 0.03, SEC.glow, { pos: [0, 1.57, 0.165], emissive: 1.3 }));
  p.push(box(0.14, 0.5, 0.16, SEC.cloth, { pos: [-0.34, 1.1, 0.03], rot: [0.12, 0, 0.08] }));
  p.push(box(0.14, 0.46, 0.16, SEC.cloth, { pos: [0.3, 1.16, 0.16], rot: [-0.95, 0, -0.1] }));
  p.push(box(0.3, 0.36, 0.16, SEC.clothDark, { pos: [0, 1.12, -0.25] }));
  // rifle
  p.push(box(0.09, 0.12, 0.74, SEC.metal, { pos: [0.2, 1.22, 0.38] }));
  p.push(box(0.05, 0.05, 0.32, 0x101418, { pos: [0.2, 1.23, 0.88] }));
  p.push(box(0.08, 0.16, 0.12, SEC.metal, { pos: [0.2, 1.12, 0.28] }));
  p.push(box(0.1, 0.13, 0.2, SEC.armor, { pos: [0.2, 1.2, 0.04] }));
  return mergeParts(p);
}

function secElite() {
  const p = [];
  for (const s of [-1, 1]) {
    p.push(box(0.28, 0.85, 0.32, SEC.clothDark, { pos: [s * 0.21, 0.44, 0] }));
    p.push(box(0.32, 0.18, 0.42, SEC.metal, { pos: [s * 0.21, 0.1, 0.05] }));
    p.push(box(0.24, 0.28, 0.3, SEC.armor, { pos: [s * 0.21, 0.78, 0.02] }));
  }
  p.push(box(0.78, 0.7, 0.46, SEC.cloth, { pos: [0, 1.1, 0] }));
  p.push(box(0.88, 0.52, 0.56, SEC.armor, { pos: [0, 1.16, 0.02] }));
  p.push(box(0.3, 0.26, 0.44, SEC.clothDark, { pos: [-0.55, 1.38, 0] }));
  p.push(box(0.3, 0.26, 0.44, SEC.clothDark, { pos: [0.55, 1.38, 0] }));
  p.push(box(0.34, 0.3, 0.34, SEC.helmet, { pos: [0, 1.66, 0] }));
  p.push(box(0.42, 0.12, 0.44, SEC.metal, { pos: [0, 1.82, 0] }));
  p.push(box(0.3, 0.06, 0.03, 0xffb45c, { pos: [0, 1.67, 0.18], emissive: 1.4 }));
  p.push(box(0.16, 0.5, 0.18, SEC.clothDark, { pos: [-0.52, 1.1, 0.05], rot: [0.1, 0, 0.06] }));
  p.push(box(0.16, 0.45, 0.18, SEC.clothDark, { pos: [0.52, 1.2, 0.1], rot: [-0.5, 0, 0.1] }));
  p.push(box(0.6, 0.5, 0.2, SEC.metal, { pos: [0, 1.24, -0.34] }));
  p.push(box(0.14, 0.14, 0.08, 0xff8a3d, { pos: [-0.26, 1.3, -0.45], emissive: 1.5 }));
  // shoulder launcher
  p.push(cyl(0.17, 0.2, 1.25, 7, SEC.metal, { pos: [0.28, 1.72, 0.32], rot: [Math.PI / 2, 0, 0] }));
  p.push(cyl(0.24, 0.24, 0.16, 7, SEC.armor, { pos: [0.28, 1.72, 0.94], rot: [Math.PI / 2, 0, 0] }));
  p.push(cyl(0.06, 0.06, 0.3, 5, 0x0d1114, { pos: [0.28, 1.72, 1.06], rot: [Math.PI / 2, 0, 0] }));
  p.push(box(0.18, 0.22, 0.3, SEC.clothDark, { pos: [0.28, 1.72, -0.32] }));
  p.push(box(0.1, 0.12, 0.12, 0xffb45c, { pos: [0.28, 1.88, 0.05], emissive: 1.2 }));
  return mergeParts(p);
}

function rebRifle() {
  const p = [];
  humanoidLegs(p, REB.clothDark, REB.metal);
  p.push(box(0.56, 0.58, 0.32, REB.cloth, { pos: [0, 1.05, 0] }));
  p.push(box(0.56, 0.38, 0.4, REB.armor, { pos: [0, 1.11, 0.02] }));
  p.push(box(0.3, 0.3, 0.32, REB.cloth, { pos: [0, 1.54, 0] }));
  p.push(box(0.34, 0.12, 0.36, REB.clothDark, { pos: [0, 1.68, 0] }));
  p.push(box(0.27, 0.06, 0.03, 0xd9c7a0, { pos: [0, 1.56, 0.17] }));
  p.push(box(0.26, 0.34, 0.22, REB.clothDark, { pos: [0, 1.06, -0.24] }));
  p.push(box(0.14, 0.48, 0.15, REB.cloth, { pos: [-0.33, 1.08, 0.04], rot: [0.15, 0, 0.08] }));
  p.push(box(0.14, 0.44, 0.15, REB.cloth, { pos: [0.3, 1.14, 0.15], rot: [-0.9, 0, -0.1] }));
  // rifle
  p.push(box(0.08, 0.1, 0.68, REB.metal, { pos: [0.19, 1.2, 0.36] }));
  p.push(box(0.06, 0.07, 0.3, 0x1a1613, { pos: [0.19, 1.21, 0.83] }));
  p.push(box(0.08, 0.18, 0.13, REB.accent, { pos: [0.19, 1.1, 0.3] }));
  p.push(box(0.09, 0.11, 0.22, 0x4b3720, { pos: [0.19, 1.18, 0.02] }));
  return mergeParts(p);
}

function rebPro() {
  const p = [];
  humanoidLegs(p, 0x3d332a, REB.metal);
  p.push(box(0.52, 0.58, 0.3, 0x5e4038, { pos: [0, 1.05, 0] }));
  p.push(box(0.56, 0.34, 0.38, 0x6d4a3c, { pos: [0, 1.12, 0.02] }));
  p.push(box(0.3, 0.3, 0.32, 0x4e3a31, { pos: [0, 1.54, 0] }));
  p.push(box(0.38, 0.1, 0.4, 0x3a2b25, { pos: [0, 1.69, -0.02] }));
  p.push(box(0.25, 0.05, 0.03, 0xff8a3d, { pos: [0, 1.55, 0.17], emissive: 1.2 }));
  p.push(box(0.14, 0.46, 0.15, 0x5e4038, { pos: [-0.33, 1.06, 0.04], rot: [0.2, 0, 0.08] }));
  p.push(box(0.14, 0.42, 0.15, 0x5e4038, { pos: [0.29, 1.12, 0.16], rot: [-1.0, 0, -0.1] }));
  // long coat tails
  p.push(box(0.18, 0.7, 0.08, 0x4a332b, { pos: [-0.18, 0.62, -0.19], rot: [0.16, 0, 0] }));
  p.push(box(0.18, 0.7, 0.08, 0x4a332b, { pos: [0.18, 0.62, -0.19], rot: [0.16, 0, 0] }));
  // laser rifle
  p.push(box(0.1, 0.12, 0.95, 0x26211d, { pos: [0.19, 1.22, 0.42] }));
  p.push(box(0.06, 0.06, 0.44, 0x1a1613, { pos: [0.19, 1.24, 1.02] }));
  p.push(box(0.11, 0.1, 0.1, 0xff8a3d, { pos: [0.19, 1.24, 1.26], emissive: 1.8 }));
  p.push(box(0.12, 0.06, 0.5, 0xff6a2d, { pos: [0.19, 1.31, 0.55], emissive: 0.9 }));
  p.push(box(0.08, 0.16, 0.14, 0x4a332b, { pos: [0.19, 1.12, 0.36] }));
  return mergeParts(p);
}

function voidTripod() {
  const p = [];
  // three legs
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const tilt = 0.34;
    p.push(box(0.2, 2.1, 0.2, VOID.dark, {
      pos: [Math.sin(a) * 0.62, 1.0, Math.cos(a) * 0.62],
      rot: [Math.cos(a) * tilt, -a, -Math.sin(a) * tilt],
    }));
    p.push(cone(0.28, 0.5, 4, VOID.mid, {
      pos: [Math.sin(a) * 1.35, 0.2, Math.cos(a) * 1.35],
      rot: [Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5],
    }));
  }
  // body
  p.push(ico(0.95, 0, VOID.mid, { pos: [0, 1.95, 0], scale: [1.1, 0.95, 1.25], emissive: 0.05 }));
  p.push(ico(0.55, 0, VOID.dark, { pos: [0, 1.55, -0.2], scale: [1.3, 0.7, 1.2] }));
  p.push(box(0.6, 0.5, 0.15, VOID.light, { pos: [0, 2.25, 0.55], rot: [-0.25, 0, 0], emissive: 0.2 }));
  // glowing eye cluster
  p.push(ico(0.32, 0, VOID.glow, { pos: [0, 2.32, 0.78], emissive: 1.7 }));
  p.push(ico(0.16, 0, 0xffffff, { pos: [0, 2.34, 0.99], emissive: 2.0 }));
  p.push(ico(0.12, 0, VOID.glow, { pos: [-0.35, 2.12, 0.79], emissive: 1.4 }));
  p.push(ico(0.12, 0, VOID.glow, { pos: [0.35, 2.12, 0.79], emissive: 1.4 }));
  // upper spines
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    p.push(cone(0.12, 0.9, 4, VOID.light, {
      pos: [Math.sin(a) * 0.45, 2.65, Math.cos(a) * 0.45],
      rot: [Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35], emissive: 0.3,
    }));
  }
  // front arms / claws
  for (const s of [-1, 1]) {
    p.push(box(0.16, 0.15, 1.1, VOID.dark, {
      pos: [s * 0.7, 1.95, 0.85], rot: [0.25, s * 0.4, 0],
    }));
    p.push(cone(0.12, 0.6, 4, VOID.light, {
      pos: [s * 0.92, 1.78, 1.42], rot: [Math.PI / 2, 0, 0], emissive: 0.4,
    }));
  }
  return mergeParts(p);
}

function voidDefender() {
  const p = [];
  // lower tentacles
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    p.push(cone(0.16, 0.9, 4, VOID.dark, {
      pos: [Math.sin(a) * 0.45, 0.5, Math.cos(a) * 0.45],
      rot: [Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35],
    }));
  }
  // crystal dome (open hemisphere)
  p.push(part(new THREE.SphereGeometry(1.25, 8, 4, 0, Math.PI * 2, 0, 1.75), VOID.mid, {
    pos: [0, 1.7, 0], scale: [1.35, 1.15, 1.35], emissive: 0.06,
  }));
  p.push(cyl(1.78, 1.85, 0.28, 8, VOID.dark, { pos: [0, 1.36, 0], emissive: 0.1 }));
  // eye
  p.push(sph(0.56, 8, 6, VOID.glow, { pos: [0, 1.02, 0.42], emissive: 1.7 }));
  p.push(sph(0.24, 8, 6, 0x1c0f24, { pos: [0, 1.02, 0.88] }));
  p.push(sph(0.08, 6, 4, 0xffffff, { pos: [0, 1.06, 1.02], emissive: 2.0 }));
  // crown spikes
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.3;
    p.push(cone(0.18, 0.8, 4, VOID.light, {
      pos: [Math.sin(a) * 0.9, 2.9, Math.cos(a) * 0.9],
      rot: [Math.cos(a) * 0.4, 0, -Math.sin(a) * 0.4], emissive: 0.45,
    }));
  }
  // floating shards
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 1.2;
    p.push(ico(0.22, 0, VOID.glow, {
      pos: [Math.sin(a) * 1.75, 2.15, Math.cos(a) * 1.75], emissive: 1.1,
    }));
  }
  return mergeParts(p);
}

function player() {
  const p = [];
  humanoidLegs(p, 0x506d80, 0x26333c);
  p.push(box(0.56, 0.6, 0.34, 0x5d7f96, { pos: [0, 1.06, 0] }));
  p.push(box(0.6, 0.4, 0.42, 0x41596b, { pos: [0, 1.15, 0.02] }));
  p.push(box(0.18, 0.16, 0.34, 0x9fdcff, { pos: [-0.37, 1.32, 0], emissive: 0.5 }));
  p.push(box(0.18, 0.16, 0.34, 0x9fdcff, { pos: [0.37, 1.32, 0], emissive: 0.5 }));
  p.push(box(0.3, 0.3, 0.32, 0x2d3b46, { pos: [0, 1.56, 0] }));
  p.push(box(0.35, 0.14, 0.38, 0x41596b, { pos: [0, 1.69, 0] }));
  p.push(box(0.27, 0.07, 0.03, 0x9fe8ff, { pos: [0, 1.57, 0.165], emissive: 1.4 }));
  p.push(box(0.14, 0.5, 0.16, 0x5d7f96, { pos: [-0.34, 1.1, 0.03], rot: [0.12, 0, 0.08] }));
  p.push(box(0.14, 0.5, 0.16, 0x5d7f96, { pos: [0.34, 1.1, 0.03], rot: [0.12, 0, -0.08] }));
  p.push(box(0.3, 0.36, 0.16, 0x334a5a, { pos: [0, 1.12, -0.25] }));
  p.push(cyl(0.02, 0.02, 1.2, 4, 0x9fe8ff, { pos: [0.15, 1.9, -0.28], emissive: 0.9 }));
  p.push(box(0.16, 0.16, 0.16, 0xffd35c, { pos: [0, 1.86, -0.3], emissive: 1.4 }));
  return mergeParts(p);
}
