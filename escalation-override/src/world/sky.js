import * as THREE from 'three';

export const SUN_DIR = new THREE.Vector3(0.38, 0.92, 0.25).normalize();

export function createSky(scene) {
  const uniforms = {
    uZenith: { value: new THREE.Color(0x174f9e) },
    uMid: { value: new THREE.Color(0x4f89c9) },
    uHorizon: { value: new THREE.Color(0xe1cda9) },
    uSunColor: { value: new THREE.Color(0xfff1cf) },
    uSunDir: { value: SUN_DIR.clone() },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = wp.xyz - cameraPosition;
        vec4 clip = projectionMatrix * viewMatrix * wp;
        gl_Position = clip;
        gl_Position.z = gl_Position.w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -1.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.09, h));
        col = mix(col, uZenith, smoothstep(0.10, 0.55, h));
        col = mix(uHorizon * 0.78, col, smoothstep(-0.12, 0.01, h));

        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float disc = smoothstep(0.99982, 0.99994, sunDot);
        float glow = pow(sunDot, 120.0) * 0.55 + pow(sunDot, 16.0) * 0.10;
        col += uSunColor * (disc * 4.0 + glow);
        // gentle dithering removes gradient banding
        float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        col += (n - 0.5) / 255.0;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const geo = new THREE.SphereGeometry(15000, 32, 20);
  const sky = new THREE.Mesh(geo, mat);
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  scene.add(sky);
  return sky;
}

export function createLighting(scene) {
  const sun = new THREE.DirectionalLight(0xffe8bd, 3.6);
  sun.position.copy(SUN_DIR).multiplyScalar(3000);
  sun.target.position.set(0, 0, 0);
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(0xb9d2ec, 0xc59a63, 0.95);
  scene.add(hemi);

  const fill = new THREE.DirectionalLight(0x9dbbdd, 0.5);
  fill.position.set(-0.4, 0.5, -0.7).multiplyScalar(1000);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xffd9b2, 0.28);
  rim.position.set(0.7, 0.35, 0.5).multiplyScalar(1000);
  scene.add(rim);

  return { sun, hemi, fill, rim };
}
