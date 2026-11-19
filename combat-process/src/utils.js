// ---------------------------------------------------------------------------
// COMBAT PROCESS — math / random / collision helpers
// ---------------------------------------------------------------------------

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (v - a) / (b - a || 1);
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
};
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
export const chance = (p) => Math.random() < p;
export const choice = (arr) => arr[(Math.random() * arr.length) | 0];
export const shuffle = (arr) => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};
export const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const angleLerp = (a, b, t) => {
  let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return a + d * t;
};

// Deterministic RNG (mulberry32) used for floor layouts.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function makeRng(seed) {
  const f = mulberry32(seed);
  return {
    next: f,
    range: (a, b) => a + f() * (b - a),
    int: (a, b) => Math.floor(a + f() * (b - a + 1)),
    pick: (arr) => arr[(f() * arr.length) | 0],
    chance: (p) => f() < p,
  };
}

// ---------------------------------------------------------------------------
// AABB helpers. Boxes are {min:{x,y,z}, max:{x,y,z}, ...meta}
// ---------------------------------------------------------------------------
export function makeBox(cx, cy, cz, sx, sy, sz, meta = {}) {
  return {
    min: { x: cx - sx / 2, y: cy - sy / 2, z: cz - sz / 2 },
    max: { x: cx + sx / 2, y: cy + sy / 2, z: cz + sz / 2 },
    ...meta,
  };
}
export function pointInAABB(x, y, z, b) {
  return x >= b.min.x && x <= b.max.x && y >= b.min.y && y <= b.max.y && z >= b.min.z && z <= b.max.z;
}
export function aabbOverlap(a, b) {
  return (
    a.min.x <= b.max.x && a.max.x >= b.min.x &&
    a.min.y <= b.max.y && a.max.y >= b.min.y &&
    a.min.z <= b.max.z && a.max.z >= b.min.z
  );
}
// Ray vs AABB (slab). Returns entry distance or Infinity.
export function rayAABB(ox, oy, oz, dx, dy, dz, b, maxT = 1e9) {
  let tmin = 0, tmax = maxT;
  // x
  if (Math.abs(dx) < 1e-9) {
    if (ox < b.min.x || ox > b.max.x) return Infinity;
  } else {
    const inv = 1 / dx;
    let t1 = (b.min.x - ox) * inv, t2 = (b.max.x - ox) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  if (Math.abs(dy) < 1e-9) {
    if (oy < b.min.y || oy > b.max.y) return Infinity;
  } else {
    const inv = 1 / dy;
    let t1 = (b.min.y - oy) * inv, t2 = (b.max.y - oy) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  if (Math.abs(dz) < 1e-9) {
    if (oz < b.min.z || oz > b.max.z) return Infinity;
  } else {
    const inv = 1 / dz;
    let t1 = (b.min.z - oz) * inv, t2 = (b.max.z - oz) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return Infinity;
  }
  return tmin;
}
export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const lx = cx - ox, ly = cy - oy, lz = cz - oz;
  const tca = lx * dx + ly * dy + lz * dz;
  if (tca < 0) return Infinity;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  const r2 = r * r;
  if (d2 > r2) return Infinity;
  const thc = Math.sqrt(r2 - d2);
  return tca - thc;
}
export function segmentBlocked(ax, ay, az, bx, by, bz, boxes, ignore) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-5) return false;
  const nx = dx / len, ny = dy / len, nz = dz / len;
  for (const b of boxes) {
    if (ignore && ignore(b)) continue;
    if (rayAABB(ax, ay, az, nx, ny, nz, b, len) < len) return true;
  }
  return false;
}

export const fmt = (n, d = 0) => Number(n).toFixed(d);
export const pad2 = (n) => String(n).padStart(2, '0');
