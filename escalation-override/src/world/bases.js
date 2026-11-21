import * as THREE from 'three';
import { FACTION } from '../config.js';
import { RNG } from '../util/rng.js';
import { box, cyl, cone, ico, sph, part, mergeParts, createStructureMaterial } from '../util/geom.js';
import { makePortalTexture, makeShadowTexture } from '../util/textures.js';

const C = {
  steel: 0x40505f,
  steelDark: 0x29343e,
  steelLight: 0x66798a,
  cyan: 0x8fe3ff,
  concrete: 0x8f846f,
  concreteDark: 0x6a6254,
  concreteLight: 0xa79c86,
  rust: 0x9a6238,
  orange: 0xff9a3d,
  voidDark: 0x332043,
  voidMid: 0x5a2c78,
  voidLight: 0x8f54bd,
  voidGlow: 0xff5ce1,
  yellow: 0xffd35c,
};

/**
 * Procedural faction bases. All static detail is merged into a single mesh per
 * base (one draw call); a handful of animated objects (radar, floating
 * crystals, portal) stay separate.
 */
export function createBases(scene, layout, heightfield) {
  const bases = [];
  const shadowTex = makeShadowTexture(128);
  for (const site of layout.sites) {
    const group = new THREE.Group();
    group.position.set(site.x, site.y, site.z);
    site.colliders = [];
    site.wall = null;
    const rng = new RNG((site.id * 7919 + site.faction * 104729 + 17) >>> 0);
    const parts = [];
    const animated = [];

    if (site.faction === FACTION.SEC) buildSecurity(parts, animated, site, rng);
    else if (site.faction === FACTION.REB) buildRebel(parts, animated, site, rng);
    else buildVoid(parts, animated, site, rng);

    const geo = mergeParts(parts);
    const mat = sharedBaseMaterial();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = true;
    group.add(mesh);

    // soft contact shadow around the base plate
    const shadowGeo = new THREE.CircleGeometry(site.radius + 46, 40);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadow = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({
        map: shadowTex, color: 0x1a140d, transparent: true, opacity: 0.5,
        depthWrite: false, blending: THREE.NormalBlending,
      })
    );
    shadow.position.y = 0.02;
    shadow.renderOrder = 1;
    shadow.frustumCulled = false;
    group.add(shadow);

    for (const a of animated) group.add(a.obj);
    scene.add(group);

    const base = { site, group, animated, mesh };
    site.base = base;
    bases.push(base);
  }
  return bases;
}

let _baseMat = null;
function sharedBaseMaterial() {
  if (!_baseMat) _baseMat = createStructureMaterial({ flatShading: false });
  return _baseMat;
}

// ---------------------------------------------------------------------------
// SECURITY — dark blue steel bastion
// ---------------------------------------------------------------------------
function buildSecurity(parts, animated, site, rng) {
  const R = 190;
  site.wall = { radius: 158, gateHalf: 0.135, gates: [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3] };
  site.colliders.push({ x: site.x, z: site.z, r: 60 });
  // armoured apron (thin, so units stand on top of it)
  parts.push(cyl(R, R + 6, 0.12, 48, C.steelDark, { pos: [0, 0.06, 0] }));
  parts.push(cyl(R - 8, R - 8, 0.18, 48, C.steel, { pos: [0, 0.16, 0] }));
  // inlaid panel rings
  for (let i = 0; i < 5; i++) {
    const r = 38 + i * 30;
    parts.push(cyl(r, r, 0.05, 48, C.steelLight, { pos: [0, 0.28, 0], emissive: i === 0 ? 0.2 : 0 }));
  }
  // radial seams
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    parts.push(box(0.8, 0.04, 150, C.steelLight, {
      pos: [Math.sin(a) * 95, 0.3, Math.cos(a) * 95], rot: [0, a, 0],
    }));
  }

  // perimeter wall with three gates
  const wallR = 158;
  const segs = 15;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const gate = Math.abs(((a % (Math.PI * 2 / 3)) + Math.PI * 2) % (Math.PI * 2 / 3)) < 0.13;
    if (gate) continue;
    const len = 2 * wallR * Math.sin(Math.PI / segs) - 2;
    const w = box(len, 15, 6, C.steel, {
      pos: [Math.sin(a) * wallR, 7.9, Math.cos(a) * wallR],
      rot: [0, a, 0],
    });
    parts.push(w);
    parts.push(box(len + 1, 0.5, 6.6, C.cyan, {
      pos: [Math.sin(a) * wallR, 15.5, Math.cos(a) * wallR], rot: [0, a, 0], emissive: 0.9,
    }));
    // buttress
    parts.push(box(4.5, 17, 7.5, C.steelDark, {
      pos: [Math.sin(a + Math.PI / segs) * wallR, 8.1, Math.cos(a + Math.PI / segs) * wallR],
      rot: [0, a + Math.PI / segs, 0],
    }));
  }
  // gate pylons
  for (let g = 0; g < 3; g++) {
    const a0 = (g / 3) * Math.PI * 2;
    for (const off of [-0.15, 0.15]) {
      const a = a0 + off;
      parts.push(box(9, 24, 10, C.steelDark, {
        pos: [Math.sin(a) * wallR, 12.6, Math.cos(a) * wallR], rot: [0, a, 0],
      }));
      parts.push(box(4, 1.2, 4, C.cyan, {
        pos: [Math.sin(a) * wallR, 25, Math.cos(a) * wallR], emissive: 1.4,
      }));
      parts.push(box(7.5, 9, 0.4, C.cyan, {
        pos: [Math.sin(a) * wallR, 13, Math.cos(a) * wallR], rot: [0, a, 0], emissive: 0.35,
      }));
    }
  }

  // corner towers
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i / 4) * Math.PI * 2;
    const x = Math.sin(a) * 150;
    const z = Math.cos(a) * 150;
    site.colliders.push({ x: site.x + x, z: site.z + z, r: 15 });
    parts.push(cyl(9, 13, 22, 8, C.steelDark, { pos: [x, 11.5, z] }));
    parts.push(cyl(13, 10, 3, 8, C.steel, { pos: [x, 24, z] }));
    parts.push(box(16, 7, 16, C.steelLight, { pos: [x, 29, z] }));
    parts.push(box(16.5, 1.1, 16.5, C.cyan, { pos: [x, 29, z], emissive: 1.1 }));
    parts.push(cyl(0.5, 0.5, 13, 5, C.steelLight, { pos: [x, 39, z] }));
    parts.push(box(1.4, 1.4, 1.4, C.orange, { pos: [x, 45.6, z], emissive: 1.6 }));
    // sloped supports
    for (let k = 0; k < 4; k++) {
      const b = (k / 4) * Math.PI * 2;
      parts.push(box(2.2, 10, 2.2, C.steel, {
        pos: [x + Math.sin(b) * 7, 8, z + Math.cos(b) * 7],
        rot: [Math.cos(b) * 0.35, 0, -Math.sin(b) * 0.35],
      }));
    }
  }

  // central keep
  parts.push(cyl(48, 54, 7, 8, C.steelDark, { pos: [0, 3.5, 0] }));
  parts.push(cyl(34, 40, 34, 8, C.steel, { pos: [0, 23, 0] }));
  parts.push(cyl(26, 32, 20, 8, C.steelLight, { pos: [0, 49, 0] }));
  parts.push(cyl(13, 16, 12, 8, C.steel, { pos: [0, 64, 0] }));
  parts.push(cyl(17, 17, 1.2, 8, C.cyan, { pos: [0, 70.2, 0], emissive: 1.2 }));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    parts.push(box(0.9, 30, 0.9, C.cyan, {
      pos: [Math.sin(a) * 39.5, 23, Math.cos(a) * 39.5], rot: [0, a, 0], emissive: 0.55,
    }));
    parts.push(box(1.1, 14, 1.1, C.cyan, {
      pos: [Math.sin(a) * 31, 49, Math.cos(a) * 31], rot: [0, a, 0], emissive: 0.75,
    }));
  }
  // command windows
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    parts.push(box(7, 1.6, 0.6, C.cyan, {
      pos: [Math.sin(a) * 15.6, 64, Math.cos(a) * 15.6], rot: [0, a, 0], emissive: 0.9,
    }));
  }
  // top antenna
  parts.push(cyl(0.7, 0.7, 26, 5, C.steelLight, { pos: [0, 82, 0] }));
  parts.push(box(1.2, 1.2, 1.2, C.orange, { pos: [0, 95.4, 0], emissive: 1.6 }));

  // radar dish (animated)
  const dishGeo = mergeParts([
    part(new THREE.SphereGeometry(11, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), C.steelLight, {
      pos: [0, 0, 0], rot: [Math.PI, 0, 0],
    }),
    cyl(1.2, 1.2, 9, 6, C.steelDark, { pos: [0, 4, 0] }),
    box(1, 1, 12, C.steelDark, { pos: [0, 0, -6] }),
  ]);
  const dish = new THREE.Mesh(dishGeo, sharedBaseMaterial());
  dish.position.set(0, 82, 0);
  dish.rotation.z = 0.24;
  dish.scale.setScalar(0.85);
  animated.push({
    obj: dish,
    update: (t) => { dish.rotation.y = t * 0.35; },
  });

  // two hangar buildings
  for (const s of [-1, 1]) {
    const a = s > 0 ? 0.9 : -0.9;
    const x = Math.sin(a) * 108;
    const z = Math.cos(a) * 108;
    site.colliders.push({ x: site.x + x, z: site.z + z, r: 34 });
    parts.push(box(58, 15, 38, C.steel, { pos: [x, 8, z], rot: [0, a, 0] }));
    parts.push(box(62, 2, 42, C.steelDark, { pos: [x, 16, z], rot: [0, a, 0] }));
    parts.push(box(30, 9, 1.5, C.steelDark, { pos: [x + Math.sin(a) * 19.5, 5, z + Math.cos(a) * 19.5], rot: [0, a, 0] }));
    for (let k = -2; k <= 2; k++) {
      parts.push(box(5.8, 0.8, 0.4, C.orange, {
        pos: [x + Math.sin(a) * 19.3 + Math.cos(a) * k * 6, 2.2, z + Math.cos(a) * 19.3 - Math.sin(a) * k * 6],
        rot: [0, a, 0], emissive: 0.8,
      }));
    }
  }

  // landing pads
  for (const s of [-1, 1]) {
    const a = s > 0 ? 2.35 : -2.35;
    const x = Math.sin(a) * 112;
    const z = Math.cos(a) * 112;
    parts.push(cyl(24, 24, 0.12, 20, C.steelDark, { pos: [x, 0.3, z] }));
    const ring = new THREE.TorusGeometry(20, 0.55, 4, 32);
    parts.push(part(ring, C.cyan, { pos: [x, 0.4, z], rot: [-Math.PI / 2, 0, 0], emissive: 1.5 }));
    parts.push(box(12, 0.06, 1.6, C.cyan, { pos: [x, 0.4, z], emissive: 1.2 }));
    parts.push(box(1.6, 0.06, 12, C.cyan, { pos: [x, 0.4, z], emissive: 1.2 }));
  }

  // floodlight masts
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i / 4) * Math.PI * 2;
    const x = Math.sin(a) * 168;
    const z = Math.cos(a) * 168;
    parts.push(cyl(0.35, 0.7, 24, 5, C.steelDark, { pos: [x, 12, z] }));
    parts.push(box(3.2, 1.2, 1.4, C.steel, { pos: [x, 24.4, z], rot: [0, a, 0] }));
    parts.push(box(2.4, 0.4, 0.4, 0xffe0a8, {
      pos: [x + Math.sin(a) * 1.2, 24.2, z + Math.cos(a) * 1.2], rot: [0, a, 0], emissive: 1.1,
    }));
  }

  // gate chevrons
  for (let g = 0; g < 3; g++) {
    const a = (g / 3) * Math.PI * 2;
    for (let k = -1; k <= 1; k++) {
      parts.push(box(7, 0.06, 0.8, C.orange, {
        pos: [Math.sin(a) * 174 + Math.cos(a) * k * 7, 0.34, Math.cos(a) * 174 - Math.sin(a) * k * 7],
        rot: [0, a + 0.5, 0], emissive: 0.35,
      }));
    }
  }

  // missile pods on hangar roofs
  for (const s of [-1, 1]) {
    const a = s > 0 ? 0.9 : -0.9;
    const x = Math.sin(a) * 108;
    const z = Math.cos(a) * 108;
    parts.push(box(10, 4, 7, C.steelDark, { pos: [x, 20, z], rot: [0, a, 0] }));
    for (let k = 0; k < 2; k++) {
      for (let h = 0; h < 2; h++) {
        parts.push(cyl(0.5, 0.5, 3.2, 6, C.steelLight, {
          pos: [x + Math.cos(a) * (k - 0.5) * 3, 22.4, z - Math.sin(a) * (k - 0.5) * 3 + (h - 0.5) * 2.4],
          rot: [0.35, a, 0],
        }));
      }
    }
  }

  // fuel bladders near the wall
  for (let i = 0; i < 2; i++) {
    const a = 3.9 + i * 0.22;
    const x = Math.sin(a) * 120;
    const z = Math.cos(a) * 120;
    site.colliders.push({ x: site.x + x, z: site.z + z, r: 9 });
    parts.push(cyl(6.5, 6.5, 9, 12, C.steelDark, { pos: [x, 4.8, z] }));
    parts.push(cyl(6.7, 6.7, 0.4, 12, C.steelLight, { pos: [x, 9.4, z] }));
    parts.push(box(10, 0.4, 0.6, C.orange, { pos: [x, 2.4, z], emissive: 0.35 }));
  }

  // crates / containers
  for (let i = 0; i < 16; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(60, 135);
    const w = rng.range(4, 11);
    const h = rng.range(2.5, 7);
    const col = rng.chance(0.3) ? C.rust : rng.chance(0.5) ? C.steelDark : C.steel;
    parts.push(box(w, h, rng.range(3, 9), col, {
      pos: [Math.sin(a) * r, h / 2 + 0.35, Math.cos(a) * r],
      rot: [0, rng.range(0, Math.PI), 0],
    }));
  }

  // perimeter amber markers
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    parts.push(box(0.9, 0.9, 0.9, C.orange, {
      pos: [Math.sin(a) * 174, 0.6, Math.cos(a) * 174], emissive: 1.3,
    }));
  }

  site.landingPads = [];
  for (const s of [-1, 1]) {
    const a = s > 0 ? 2.35 : -2.35;
    site.landingPads.push({ x: site.x + Math.sin(a) * 112, z: site.z + Math.cos(a) * 112 });
  }
}

// ---------------------------------------------------------------------------
// REBELS — concrete bunkers, sandbag lines, artillery revetments
// ---------------------------------------------------------------------------
function buildRebel(parts, animated, site, rng) {
  const R = 190;
  site.wall = { radius: 162, gateHalf: 0.165, gates: [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3] };
  site.colliders.push({ x: site.x, z: site.z, r: 38 });
  parts.push(cyl(R, R + 8, 0.1, 40, C.concreteDark, { pos: [0, 0.05, 0] }));
  parts.push(cyl(R - 10, R - 10, 0.16, 40, C.concrete, { pos: [0, 0.14, 0] }));
  // cracks / wear
  for (let i = 0; i < 30; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(20, 170);
    parts.push(box(rng.range(6, 26), 0.04, 0.5, C.concreteDark, {
      pos: [Math.sin(a) * r, 0.24, Math.cos(a) * r], rot: [0, rng.range(0, Math.PI), 0],
    }));
  }

  // sandbag perimeter (low, gapped)
  const wallR = 162;
  const segs = 20;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    if (Math.abs(((a % (Math.PI * 2 / 3)) + Math.PI * 2) % (Math.PI * 2 / 3)) < 0.16) continue;
    const len = 2 * wallR * Math.sin(Math.PI / segs) - 1;
    parts.push(box(len, 3.4, 5, i % 3 === 0 ? C.concrete : 0x8f7f60, {
      pos: [Math.sin(a) * wallR, 2.6, Math.cos(a) * wallR], rot: [0, a, 0],
    }));
    parts.push(box(len * 0.9, 0.4, 4.2, 0x9c8b6a, {
      pos: [Math.sin(a) * wallR, 4.4, Math.cos(a) * wallR], rot: [0, a, 0],
    }));
  }
  // gate bunkers
  for (let g = 0; g < 3; g++) {
    const a = (g / 3) * Math.PI * 2;
    for (const off of [-0.14, 0.14]) {
      const aa = a + off;
      parts.push(box(16, 7, 14, C.concrete, {
        pos: [Math.sin(aa) * wallR, 4.2, Math.cos(aa) * wallR], rot: [0, aa, 0],
      }));
      parts.push(box(12, 1.1, 1.5, C.cyan, {
        pos: [Math.sin(aa) * (wallR - 7), 5.8, Math.cos(aa) * (wallR - 7)], rot: [0, aa, 0], emissive: 0.45,
      }));
      parts.push(box(16, 0.4, 14, C.orange, {
        pos: [Math.sin(aa) * wallR, 7.8, Math.cos(aa) * wallR], rot: [0, aa, 0], emissive: 0.4,
      }));
    }
  }

  // broad stains and blast marks
  for (let i = 0; i < 8; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(35, 165);
    const rad = rng.range(6, 16);
    parts.push(cyl(rad, rad, 0.022, 12, i % 2 ? 0x90826b : 0x8b7d67, {
      pos: [Math.sin(a) * r, 0.263, Math.cos(a) * r],
    }));
  }

  // central command bunker
  parts.push(box(58, 15, 44, C.concrete, { pos: [0, 8.4, 0] }));
  parts.push(box(50, 12, 36, C.concreteLight, { pos: [0, 19, 0] }));
  parts.push(box(62, 1.2, 48, C.concreteDark, { pos: [0, 25.4, 0] }));
  parts.push(box(18, 4, 1.2, C.voidDark, { pos: [0, 5, 22.5] }));
  for (let i = 0; i < 6; i++) {
    parts.push(box(2.4, 1.1, 0.6, C.orange, {
      pos: [-15 + i * 5.5, 21, 18.2], emissive: 0.55,
    }));
  }
  // roof comms
  parts.push(cyl(0.6, 0.6, 30, 5, C.steelDark, { pos: [-15, 41, -8] }));
  parts.push(cyl(0.6, 0.6, 22, 5, C.steelDark, { pos: [14, 37, 5] }));
  parts.push(box(2, 2, 2, C.orange, { pos: [-15, 56.5, -8], emissive: 1.4 }));
  parts.push(box(2, 2, 2, C.orange, { pos: [14, 48.5, 5], emissive: 1.4 }));
  parts.push(cyl(3, 5, 8, 8, C.steelDark, { pos: [0, 30, 0] }));
  // flag
  parts.push(cyl(0.3, 0.3, 26, 4, C.steelLight, { pos: [24, 25, 16] }));
  parts.push(box(12, 6, 0.2, 0xc96a32, { pos: [30.3, 34, 16], rot: [0, 0, 0.06], emissive: 0.15 }));

  // buildings around
  const spots = [
    [0.5, 112, 42, 13, 28], [1.25, 138, 30, 9, 22], [1.9, 118, 40, 17, 30],
    [2.6, 132, 26, 10, 20], [3.3, 108, 46, 12, 26], [4.0, 140, 34, 15, 24],
    [4.7, 120, 30, 8, 22], [5.4, 142, 38, 12, 26],
  ];
  for (const [a, r, w, h, d] of spots) {
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const rot = rng.range(0, Math.PI);
    site.colliders.push({ x: site.x + x, z: site.z + z, r: Math.max(w, d) * 0.5 + 2 });
    parts.push(box(w, h, d, rng.chance(0.5) ? C.concrete : C.concreteDark, {
      pos: [x, h / 2 + 0.3, z], rot: [0, rot, 0],
    }));
    parts.push(box(w + 2, 0.8, d + 2, C.concreteDark, {
      pos: [x, h + 0.6, z], rot: [0, rot, 0],
    }));
    // roof structure
    if (rng.chance(0.7)) {
      parts.push(box(w * 0.35, 3, d * 0.35, C.steelDark, { pos: [x, h + 2.8, z], rot: [0, rot, 0] }));
    }
    // vents, doorway and warning paint
    const fx2 = Math.sin(rot);
    const fz2 = Math.cos(rot);
    parts.push(box(3, 1.6, 2.4, C.steelDark, {
      pos: [x + fz2 * w * 0.25, h + 1.9, z - fx2 * w * 0.25], rot: [0, rot, 0],
    }));
    parts.push(box(4.2, 4, 0.6, 0x3a342c, {
      pos: [x + fx2 * (d / 2 + 0.25), 2.2, z + fz2 * (d / 2 + 0.25)], rot: [0, rot, 0],
    }));
    parts.push(box(5, 0.6, 0.1, C.orange, {
      pos: [x + fx2 * (d / 2 + 0.32), 5.1, z + fz2 * (d / 2 + 0.32)], rot: [0, rot, 0], emissive: 0.35,
    }));
    parts.push(box(0.8, 0.5, d * 0.5, 0x2f2a23, {
      pos: [x + fx2 * (w / 2 + 0.3), h * 0.55, z + fz2 * (w / 2 + 0.3)], rot: [0, rot, 0],
    }));
    if (rng.chance(0.35)) {
      parts.push(box(w * 0.8, 0.25, d * 0.8, 0x7b7752, {
        pos: [x, h + 1.3, z], rot: [0.03, rot, 0.02],
      }));
    }
  }

  // fuel depot
  for (let i = 0; i < 2; i++) {
    const a = 3.45 + i * 0.26;
    const x = Math.sin(a) * 132;
    const z = Math.cos(a) * 132;
    site.colliders.push({ x: site.x + x, z: site.z + z, r: 8 });
    parts.push(cyl(5.2, 5.4, 9, 12, 0x9b9688, { pos: [x, 4.8, z] }));
    parts.push(cyl(5.4, 5.4, 0.5, 12, C.concreteDark, { pos: [x, 9.5, z] }));
    parts.push(box(9, 0.5, 0.5, C.rust, { pos: [x, 3, z], emissive: 0.05 }));
  }
  // pipe run
  parts.push(cyl(0.5, 0.5, 30, 6, 0x8a7d68, {
    pos: [Math.sin(3.6) * 122, 1.2, Math.cos(3.6) * 122], rot: [0, 0, Math.PI / 2],
  }));

  // radio lattice tower
  {
    const a = 1.95;
    const bx = Math.sin(a) * 146;
    const bz = Math.cos(a) * 146;
    site.colliders.push({ x: site.x + bx, z: site.z + bz, r: 7 });
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
      parts.push(box(1, 34, 1, C.steelDark, {
        pos: [bx + Math.sin(ang) * 3.4, 18, bz + Math.cos(ang) * 3.4],
        rot: [Math.cos(ang) * 0.06, 0, -Math.sin(ang) * 0.06],
      }));
    }
    for (let k = 0; k < 4; k++) {
      const y = 8 + k * 7;
      const s = 4.2 - k * 0.7;
      parts.push(box(s * 2, 0.6, 0.6, C.steel, { pos: [bx, y, bz], rot: [0, k * 0.8, 0] }));
      parts.push(box(0.6, 0.6, s * 2, C.steel, { pos: [bx, y, bz], rot: [0, k * 0.8, 0] }));
    }
    parts.push(box(1, 1, 1, C.orange, { pos: [bx, 36, bz], emissive: 1.4 }));
    parts.push(cyl(2.4, 0.2, 5, 4, C.steelDark, { pos: [bx, 39, bz] }));
  }

  // sandbag gun nests along the perimeter
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.35;
    const r = 138;
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    for (let k = 0; k < 7; k++) {
      const ang = a + Math.PI + (k - 3) * 0.26;
      parts.push(box(5.5, 2.2, 2.2, k % 2 ? 0x9a8b6d : C.concreteDark, {
        pos: [x + Math.sin(ang) * 7.5, 1.5, z + Math.cos(ang) * 7.5], rot: [0, ang, 0],
      }));
    }
    parts.push(box(2.4, 0.9, 0.3, C.orange, { pos: [x, 3.1, z + 2], emissive: 0.4 }));
  }

  // painted apron markings
  for (let g = 0; g < 3; g++) {
    const a = (g / 3) * Math.PI * 2;
    for (let k = -1; k <= 1; k++) {
      parts.push(box(8, 0.04, 1.4, C.orange, {
        pos: [Math.sin(a) * 168 + Math.cos(a) * k * 8, 0.32, Math.cos(a) * 168 - Math.sin(a) * k * 8],
        rot: [0, a + 0.4, 0], emissive: 0.15,
      }));
    }
  }

  // watchtowers
  for (const s of [-1, 1]) {
    const a = s > 0 ? 1.57 : -1.57;
    const x = Math.sin(a) * 172;
    const z = Math.cos(a) * 172;
    site.colliders.push({ x: site.x + x, z: site.z + z, r: 9 });
    for (let k = 0; k < 4; k++) {
      const b = (k / 4) * Math.PI * 2 + Math.PI / 4;
      parts.push(box(1.4, 26, 1.4, C.steelDark, {
        pos: [x + Math.sin(b) * 4, 14, z + Math.cos(b) * 4], rot: [0, 0, 0],
      }));
    }
    parts.push(box(13, 4, 13, C.concrete, { pos: [x, 28, z] }));
    parts.push(box(14, 0.8, 14, C.concreteDark, { pos: [x, 30.5, z] }));
    parts.push(box(2, 2, 2, C.orange, { pos: [x, 32.4, z], emissive: 1.2 }));
    // search light boom
    parts.push(cyl(0.3, 0.3, 8, 4, C.steelLight, { pos: [x + 6, 33, z], rot: [0, 0, -0.7] }));
    parts.push(box(1.6, 1.6, 2.4, C.steelDark, { pos: [x + 9, 36, z] }));
    parts.push(box(1.2, 0.6, 1.2, C.yellow, { pos: [x + 9.4, 35.8, z + 1.2], emissive: 1.3 }));
  }

  // three artillery revetments
  site.cannonAnchors = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const x = Math.sin(a) * 104;
    const z = Math.cos(a) * 104;
    parts.push(cyl(26, 28, 1.6, 20, C.concreteDark, { pos: [x, 1.8, z] }));
    parts.push(cyl(22, 22, 2.2, 20, C.concrete, { pos: [x, 2.4, z] }));
    // revetment walls
    for (let k = 0; k < 3; k++) {
      const b = a + Math.PI + (k - 1) * 0.55;
      parts.push(box(19, 4.2, 4, C.concrete, {
        pos: [x + Math.sin(b) * 24, 3.6, z + Math.cos(b) * 24], rot: [0, b, 0],
      }));
    }
    // ammo crates
    for (let k = 0; k < 4; k++) {
      parts.push(box(2.6, 1.8, 3.6, C.rust, {
        pos: [x + Math.sin(a + 1.2) * (18 + k * 3), 2.4, z + Math.cos(a + 1.2) * (18 + k * 3)],
        rot: [0, a, 0],
      }));
    }
    parts.push(box(3, 3, 3, C.orange, { pos: [x + Math.sin(a + 2) * 22, 4, z + Math.cos(a + 2) * 22], emissive: 0.9 }));
    site.cannonAnchors.push({
      x: site.x + x,
      z: site.z + z,
      y: site.y + 0.6,
      facing: Math.atan2(-site.x, -site.z) + (i - 1) * 0.7,
    });
    site.colliders.push({ x: site.x + x, z: site.z + z, r: 16 });
  }

  // tents and clutter
  for (let i = 0; i < 14; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(40, 150);
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    if (rng.chance(0.5)) {
      parts.push(box(9, 3, 7, 0x9a8058, { pos: [x, 2.6, z], rot: [0, a, 0] }));
      parts.push(cyl(0.2, 4.8, 3.6, 4, 0x8a7048, { pos: [x, 5.6, z], rot: [0, a, Math.PI / 2] }));
    } else {
      parts.push(box(3, 1.6, 4, C.rust, { pos: [x, 2.2, z], rot: [0, rng.range(0, 3), 0] }));
    }
  }
  // rubble
  for (let i = 0; i < 22; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(30, 180);
    parts.push(ico(rng.range(0.6, 2.4), 0, rng.chance(0.5) ? C.concreteDark : C.concrete, {
      pos: [Math.sin(a) * r, 1.4, Math.cos(a) * r], rot: [rng.range(0, 3), rng.range(0, 3), 0],
    }));
  }
}

// ---------------------------------------------------------------------------
// VOIDBORN — purple crystal cathedral
// ---------------------------------------------------------------------------
function buildVoid(parts, animated, site, rng) {
  const R = 190;
  site.colliders.push({ x: site.x, z: site.z, r: 40 });
  parts.push(cyl(R, R + 10, 0.12, 12, C.voidDark, { pos: [0, 0.06, 0] }));
  parts.push(cyl(R - 20, R - 12, 0.18, 12, C.voidMid, { pos: [0, 0.17, 0] }));
  // glowing radial cracks
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + rng.range(-0.1, 0.1);
    const len = rng.range(40, 160);
    parts.push(box(0.7, 0.05, len, C.voidGlow, {
      pos: [Math.sin(a) * (30 + len / 2), 0.3, Math.cos(a) * (30 + len / 2)],
      rot: [0, a, 0], emissive: 0.9,
    }));
  }
  // dark organic rim rocks
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const r = 178 + rng.range(-8, 10);
    parts.push(ico(rng.range(4, 11), 0, C.voidDark, {
      pos: [Math.sin(a) * r, 2 + rng.range(0, 4), Math.cos(a) * r],
      scale: [1.4, rng.range(0.8, 2.2), 1.1],
      rot: [rng.range(0, 3), a, rng.range(0, 3)],
    }));
  }

  // ring of leaning crystal spires
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * Math.PI * 2 + rng.range(-0.08, 0.08);
    const r = 150 + rng.range(-16, 14);
    const h = rng.range(36, 118);
    const rad = rng.range(9, 20);
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const lean = rng.range(0.06, 0.26);
    site.colliders.push({ x: site.x + x, z: site.z + z, r: rad * 1.15 + 2 });
    parts.push(cone(rad, h, 5, rng.chance(0.5) ? C.voidMid : C.voidLight, {
      pos: [x, h / 2 + 1, z],
      rot: [Math.cos(a) * lean, a, -Math.sin(a) * lean],
    }));
    // faceted base
    parts.push(ico(rad * 1.5, 0, C.voidDark, {
      pos: [x, rad * 0.7, z], scale: [1.2, 0.7, 1.2], rot: [0, a, 0],
    }));
    if (i % 3 === 0) {
      parts.push(ico(rad * 0.35, 0, C.voidGlow, {
        pos: [x, h * 0.55, z], emissive: 1.3,
      }));
    }
  }

  // inner circle of pillars
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const r = 82;
    const h = 46 + (i % 3) * 18;
    site.colliders.push({ x: site.x + Math.sin(a) * r, z: site.z + Math.cos(a) * r, r: 7 });
    parts.push(cone(7, h, 6, C.voidMid, {
      pos: [Math.sin(a) * r, h / 2 + 1, Math.cos(a) * r],
      rot: [Math.cos(a) * 0.12, a, -Math.sin(a) * 0.12],
    }));
    parts.push(box(1.1, h * 0.7, 1.1, C.voidGlow, {
      pos: [Math.sin(a) * (r + 4), h * 0.4, Math.cos(a) * (r + 4)], rot: [0, a, 0], emissive: 1.1,
    }));
  }

  // central altar
  parts.push(cyl(34, 42, 4, 8, C.voidDark, { pos: [0, 2.9, 0] }));
  parts.push(cyl(24, 30, 3, 8, C.voidMid, { pos: [0, 6, 0] }));
  parts.push(cyl(4, 10, 18, 6, C.voidLight, { pos: [0, 16, 0] }));
  parts.push(cone(16, 34, 6, C.voidMid, { pos: [0, 42, 0] }));
  parts.push(ico(6, 0, C.voidGlow, { pos: [0, 62, 0], emissive: 1.6 }));

  // floating central crystal (animated)
  const crystalGeo = mergeParts([
    ico(15, 0, 0x8a4fc4, { pos: [0, 0, 0], scale: [0.9, 1.9, 0.9], emissive: 0.55 }),
    ico(4, 0, C.voidGlow, { pos: [0, 18, 0], emissive: 1.7 }),
  ]);
  const crystal = new THREE.Mesh(crystalGeo, sharedBaseMaterial());
  crystal.position.set(0, 88, 0);
  animated.push({
    obj: crystal,
    update: (t) => {
      crystal.rotation.y = t * 0.22;
      crystal.position.y = 88 + Math.sin(t * 0.7) * 4;
    },
  });

  // floating shards
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const r = 55 + (i % 3) * 18;
    const shard = new THREE.Mesh(
      mergeParts([ico(3 + (i % 3), 0, C.voidLight, { pos: [0, 0, 0], scale: [0.7, 2.2, 0.7], emissive: 0.35 })]),
      sharedBaseMaterial()
    );
    shard.position.set(Math.sin(a) * r, 40 + (i % 4) * 12, Math.cos(a) * r);
    const baseY = shard.position.y;
    animated.push({
      obj: shard,
      update: (t) => {
        shard.position.y = baseY + Math.sin(t * 0.8 + i) * 3;
        shard.rotation.y = t * (0.2 + i * 0.03);
      },
    });
  }

  // portal frame (animated glow)
  const portal = new THREE.Group();
  portal.position.set(0, 34, -108);
  const ringGeo = new THREE.TorusGeometry(24, 2.6, 6, 30);
  const ring = new THREE.Mesh(mergeParts([part(ringGeo, C.voidDark, { pos: [0, 0, 0], emissive: 0.15 })]), sharedBaseMaterial());
  portal.add(ring);
  const inner = new THREE.Mesh(
    new THREE.PlaneGeometry(45, 45),
    new THREE.MeshBasicMaterial({
      map: makePortalTexture(256),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      opacity: 0.75,
    })
  );
  portal.add(inner);
  animated.push({
    obj: portal,
    update: (t) => {
      inner.rotation.z = t * 0.5;
      inner.material.opacity = 0.55 + Math.sin(t * 2.2) * 0.15;
      portal.scale.setScalar(1 + Math.sin(t * 1.4) * 0.015);
    },
  });
  site.portal = portal;

  // curved ribs
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const arc = new THREE.TorusGeometry(120, 2.2, 4, 24, Math.PI * 0.6);
    parts.push(part(arc, C.voidMid, {
      pos: [0, 0, 0], rot: [Math.PI / 2, a, 0], emissive: 0.05,
    }));
  }

  // tendrils
  for (let i = 0; i < 18; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(20, 175);
    const h = rng.range(4, 26);
    parts.push(cone(rng.range(0.6, 2.4), h, 4, C.voidDark, {
      pos: [Math.sin(a) * r, h / 2 + 1, Math.cos(a) * r],
      rot: [Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3],
    }));
  }
}
