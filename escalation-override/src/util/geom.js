import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _color = new THREE.Color();

/** Paint a primitive with a flat colour + emissive strength and bake a transform. */
export function part(geo, colorHex, opts = {}) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = opts.pos || [0, 0, 0];
  const r = opts.rot || [0, 0, 0];
  const sc = opts.scale ?? 1;
  const s = typeof sc === 'number' ? [sc, sc, sc] : sc;
  _e.set(r[0], r[1], r[2]);
  _q.setFromEuler(_e);
  _v.set(p[0], p[1], p[2]);
  _s.set(s[0], s[1], s[2]);
  _m.compose(_v, _q, _s);
  g.applyMatrix4(_m);

  const count = g.attributes.position.count;
  _color.set(colorHex);
  const col = new Float32Array(count * 3);
  const emi = new Float32Array(count);
  const er = _color.r, eg = _color.g, eb = _color.b;
  const em = opts.emissive ?? 0;
  for (let i = 0; i < count; i++) {
    col[i * 3] = er; col[i * 3 + 1] = eg; col[i * 3 + 2] = eb;
    emi[i] = em;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aEmissive', new THREE.BufferAttribute(emi, 1));
  return g;
}

/** Merge geometries that all carry position / normal / color / aEmissive. */
export function mergeParts(parts) {
  let total = 0;
  for (const g of parts) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  const emi = new Float32Array(total);
  let o = 0;
  for (const g of parts) {
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    const c = g.attributes.color.array;
    const e = g.attributes.aEmissive.array;
    pos.set(p, o * 3);
    nor.set(n, o * 3);
    col.set(c, o * 3);
    emi.set(e, o);
    o += g.attributes.position.count;
    g.dispose?.();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('aEmissive', new THREE.BufferAttribute(emi, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

export const box = (w, h, d, color, opts = {}) =>
  part(new THREE.BoxGeometry(w, h, d), color, opts);
export const cyl = (rt, rb, h, seg, color, opts = {}) =>
  part(new THREE.CylinderGeometry(rt, rb, h, seg, 1, false), color, opts);
export const cone = (r, h, seg, color, opts = {}) =>
  part(new THREE.ConeGeometry(r, h, seg, 1, false), color, opts);
export const ico = (r, detail, color, opts = {}) =>
  part(new THREE.IcosahedronGeometry(r, detail), color, opts);
export const sph = (r, ws, hs, color, opts = {}) =>
  part(new THREE.SphereGeometry(r, ws, hs), color, opts);

/**
 * MeshLambertMaterial + per-vertex emissive attribute. Gives glowing visors,
 * eyes, windows and runes without extra draw calls or lights.
 */
export function createLitMaterial(opts = {}) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, ...opts });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float aEmissive;\nvarying float vEmissive;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvEmissive = aEmissive;'
    );
    shader.fragmentShader = 'varying float vEmissive;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      'vec3 totalEmissiveRadiance = emissive;',
      'vec3 totalEmissiveRadiance = emissive + vColor.rgb * vEmissive * 1.7;'
    );
  };
  mat.customProgramCacheKey = () => 'lit-emissive-v1';
  return mat;
}

/**
 * Instanced unit material: same stylised lighting as structures, so soldiers
 * stay readable from eye level instead of crushing to black.
 */
export function createUnitMaterial() {
  return new THREE.ShaderMaterial({
    vertexColors: true,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.38, 0.92, 0.25).normalize() },
      uSunColor: { value: new THREE.Color(0xffe8c0) },
      uSkyColor: { value: new THREE.Color(0xa9c8ea) },
      uGroundColor: { value: new THREE.Color(0x9a7a52) },
      uFogColor: { value: new THREE.Color(0xd8c3a0) },
      uFogNear: { value: 2800 },
      uFogFar: { value: 9200 },
    },
    vertexShader: /* glsl */ `
      attribute float aEmissive;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying float vEmissive;
      varying float vFogDepth;
      void main() {
        vec4 localPos = vec4(position, 1.0);
        vec3 localNormal = normal;
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
          localNormal = mat3(instanceMatrix) * localNormal;
        #endif
        vec4 wp = modelMatrix * localPos;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        vNormal = normalize(mat3(modelMatrix) * localNormal);
        vColor = color;
        vEmissive = aEmissive;
        vFogDepth = -mvPosition.z;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uGroundColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying float vEmissive;
      varying float vFogDepth;
      void main() {
        vec3 n = normalize(vNormal);
        float ndl = max(dot(n, uSunDir), 0.0);
        float hemi = 0.5 + 0.5 * n.y;
        vec3 ambient = mix(uGroundColor, uSkyColor, hemi);
        vec3 light = uSunColor * (0.44 + 0.88 * ndl) + ambient * 1.05;
        vec3 col = vColor * light + vColor * vEmissive * 1.7;
        float fog = smoothstep(uFogNear, uFogFar, vFogDepth);
        col = mix(col, uFogColor, fog);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}


/**
 * Static structure material with a slightly stylised lighting model: vertical
 * surfaces receive a generous sky fill so steel/concrete walls do not crush to
 * black under a high noon sun.
 */
export function createStructureMaterial(opts = {}) {
  const sunDir = new THREE.Vector3(0.38, 0.92, 0.25).normalize();
  const mat = new THREE.ShaderMaterial({
    vertexColors: true,
    fog: false,
    side: opts.side ?? THREE.FrontSide,
    uniforms: {
      uSunDir: { value: sunDir },
      uSunColor: { value: new THREE.Color(0xffe8c0) },
      uSkyColor: { value: new THREE.Color(0x9bbfe8) },
      uGroundColor: { value: new THREE.Color(0x8a6f4c) },
      uFogColor: { value: new THREE.Color(0xd8c3a0) },
      uFogNear: { value: 2800 },
      uFogFar: { value: 9200 },
    },
    vertexShader: /* glsl */ `
      attribute float aEmissive;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying float vEmissive;
      varying float vFogDepth;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vColor = color;
        vEmissive = aEmissive;
        vFogDepth = -mvPosition.z;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uGroundColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying float vEmissive;
      varying float vFogDepth;
      void main() {
        vec3 n = normalize(vNormal);
        float ndl = max(dot(n, uSunDir), 0.0);
        float hemi = 0.5 + 0.5 * n.y;
        vec3 ambient = mix(uGroundColor, uSkyColor, hemi);
        vec3 light = uSunColor * (0.30 + 0.95 * ndl) + ambient * 0.85;
        vec3 col = vColor * light + vColor * vEmissive * 1.7;
        float fog = smoothstep(uFogNear, uFogFar, vFogDepth);
        col = mix(col, uFogColor, fog);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return mat;
}
