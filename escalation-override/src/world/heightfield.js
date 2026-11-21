import { WORLD } from '../config.js';
import { smoothstep, lerp, clamp } from '../util/rng.js';

/**
 * Analytic desert heightfield. Cheap enough to be sampled by thousands of
 * units every tick, and shared by the terrain mesh so units walk exactly on
 * the visible ground.
 */

export function createHeightfield(layout) {
  const pads = layout.sites.map((s) => ({
    x: s.x,
    z: s.z,
    h: rawHeight(s.x, s.z),
    r: WORLD.padRadius,
    blend: WORLD.padBlend,
  }));

  for (const s of layout.sites) {
    s.y = pads.find((p) => p.x === s.x && p.z === s.z)?.h ?? rawHeight(s.x, s.z);
  }

  function heightAt(x, z) {
    let h = rawHeight(x, z);
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      const dx = x - p.x;
      const dz = z - p.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < p.r) return p.h;
      if (d < p.r + p.blend) {
        const t = smoothstep(p.r, p.r + p.blend, d);
        h = lerp(p.h, h, t);
      }
    }
    return h;
  }

  function slopeAt(x, z, e = 6) {
    const hx = heightAt(x + e, z) - heightAt(x - e, z);
    const hz = heightAt(x, z + e) - heightAt(x, z - e);
    return { hx: hx / (2 * e), hz: hz / (2 * e) };
  }

  return { heightAt, slopeAt, pads, rawHeight };
}

export function rawHeight(x, z) {
  const s1 = Math.sin(x * 0.00105 + 1.7) * Math.cos(z * 0.00086 - 0.4);
  const s2 = Math.sin((x - z) * 0.00063 + 0.9);
  const s3 = Math.cos(x * 0.00215 + z * 0.00171 + 2.2);
  const s4 = Math.sin(x * 0.0043 + 0.2) * Math.cos(z * 0.0037 + 1.9);
  const s5 = Math.sin(x * 0.0036 + 2.3) * Math.cos(z * 0.0029 - 0.8);
  const s6 = Math.sin((x + z) * 0.0071 + 1.1) * Math.cos((x - z) * 0.0063);
  const radial = Math.sqrt(x * x + z * z);
  const basin = smoothstep(260, 2400, radial); // flatter battlefield centre
  let h = (s1 * 30 + s2 * 40 + s3 * 7 + s4 * 3 + s5 * 18 + s6 * 4 + 8) * (0.72 + 0.28 * basin);

  const e = smoothstep(WORLD.half * 0.56, WORLD.half * 1.02, Math.max(Math.abs(x), Math.abs(z)));
  h += e * e * 300;
  h += e * 26 * Math.sin(x * 0.0031 + z * 0.0023) + e * 14 * Math.cos(x * 0.0061 - z * 0.0049);
  return h;
}

// ---- value noise used for terrain detail and colour -------------------------
function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

export function fbm(x, y, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += vnoise(x * f, y * f) * amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return clamp(sum, 0, 1);
}
