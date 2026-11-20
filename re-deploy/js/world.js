/* ============================================================
   RE-DEPLOY / world.js
   Battlefield generation: terrain, sky, bunkers, trenches,
   crashed airship, turrets, weapon pickups, mission battery
   ============================================================ */
(function () {
  'use strict';
  const RD = (window.RD = window.RD || {});
  const U = RD.u;
  const T = THREE;
  const clamp = U.clamp, lerp = U.lerp, smoothstep = U.smoothstep;

  const SIZE = 240;
  const HALF = SIZE / 2;
  const GRID = 210;
  const CELL = SIZE / GRID;

  const LAYOUT = {
    bunkers: [
      { x: -20, z: -30, rot: 0 },
      { x: 44, z: 10, rot: Math.PI / 2 },
      { x: -48, z: 40, rot: Math.PI },
    ],
    turrets: [
      { x: -4, z: 4, type: 'mg' },
      { x: 34, z: -28, type: 'flak' },
      { x: -38, z: 22, type: 'mg' },
      { x: 22, z: 44, type: 'flak' },
    ],
    weapons: [
      { type: 'shotgun', x: 8, z: 26 },
      { type: 'sniper', x: -26, z: -12 },
      { type: 'rpg', x: 52, z: 22 },
      { type: 'shotgun', x: -54, z: 46 },
      { type: 'sniper', x: 62, z: -14 },
      { type: 'rpg', x: -16, z: -46 },
    ],
    battery: { x: 14, z: -8 },
    airship: { x: 60, z: -52, rot: -0.62 },
    trenches: [
      [[-2, 44], [8, 40], [12, 30], [24, 28], [28, 18], [36, 16]],
      [[-14, 58], [-2, 54], [4, 62], [18, 58], [26, 64]],
      [[48, 36], [54, 26], [64, 28], [70, 18]],
      [[-34, -2], [-26, -10], [-20, -2], [-12, -8]],
    ],
    barrels: [
      [-14, -24], [-12, -22.8], [-43, 36], [41, 5], [43, 6.2], [7, 34],
      [26, -22], [58, 18], [-56, 30], [18, 52], [-7, 14], [31, 4],
    ],
    spawns: [
      [6, 22, 0.3], [24, 8, -0.6], [-8, 30, 0.9], [30, 38, 2.2],
      [-28, -4, 1.2], [4, -28, -1.8], [50, 40, 2.8], [-10, 52, 0.2],
      [20, 58, 3.0], [-36, 14, 1.6], [38, -8, -2.2], [-2, -42, 0.4],
    ],
    mechSpawns: [
      [-32, -46], [38, -42], [55, 16], [-58, 8], [2, 66], [-12, 36], [46, 46],
    ],
  };

  class World {
    constructor(game) {
      this.game = game;
      this.scene = game.scene;
      this.renderer = game.renderer;
      this.layout = LAYOUT;
      this.colliders = [];
      this.turrets = [];
      this.pickups = [];
      this.barrels = [];
      this.bunkers = [];
      this.bunkersById = {};
      this.spawnPoints = LAYOUT.spawns.map(([x, z, yaw]) => ({ x, z, yaw }));
      this.mechSpawns = LAYOUT.mechSpawns.map(([x, z]) => ({ x, z }));
      this.time = 0;
      this.ambientTimer = 6;
      this.airships = [];
      this.horizonSprites = [];
      this.fogSprites = [];
      this.bagData = [];
      this.rockData = [];
      this.group = new T.Group();
      this.scene.add(this.group);
      this.envGroup = new T.Group();
      this.unitGeo = {
        box: new T.BoxGeometry(1, 1, 1),
        cyl: new T.CylinderGeometry(1, 1, 1, 12, 1, false),
        cylOpen: new T.CylinderGeometry(1, 1, 1, 16, 1, true),
        cone: new T.ConeGeometry(1, 1, 16, 1, false),
        sphere: new T.SphereGeometry(1, 20, 14),
        plane: new T.PlaneGeometry(1, 1),
        torus: new T.TorusGeometry(1, 0.04, 5, 24),
      };
      this.sunDir = new T.Vector3(0.55, 0.34, -0.76).normalize();
      this.landPoint = { x: 6, z: 22 };
    }

    /* ============================================================
       BUILD
       ============================================================ */
    async build(onProgress) {
      const steps = [
        ['build.heightfield', () => this._buildHeightfield()],
        ['build.terrain', () => this._buildTerrainMesh()],
        ['build.environment', () => this._buildEnvironment()],
        ['build.sky', () => this._buildSky()],
        ['build.bunkers', () => this._buildBunkers()],
        ['build.airship', () => this._buildAirship()],
        ['build.turrets', () => this._buildTurrets()],
        ['build.pickups', () => this._buildPickups()],
        ['build.battery', () => this._buildBattery()],
        ['build.scatter', () => this._buildScatter()],
        ['build.atmosphere', () => this._buildAtmosphere()],
      ];
      for (let i = 0; i < steps.length; i++) {
        onProgress && onProgress(i / steps.length, steps[i][0]);
        await new Promise((r) => setTimeout(r, 0));
        steps[i][1]();
      }
      onProgress && onProgress(1, 'build.done');
      this._finalizeBunkers();
    }

    /* ---------------- heightfield ---------------- */
    _buildHeightfield() {
      this.noiseA = U.makeFBM(1337, 4, 2.0, 0.5);
      this.noiseB = U.makeFBM(4242, 3, 2.3, 0.48);
      this.noiseC = U.makeNoise2D(777);
      this.noiseD = U.makeFBM(9091, 3, 2.0, 0.5);
      this.craters = this._makeCraters();

      this.pads = [];
      LAYOUT.bunkers.forEach((b) => this.pads.push({ x: b.x, z: b.z, w: 13.5, d: 12, rot: b.rot, blend: 3.2, kind: 'bunker' }));
      this.pads.push({ x: LAYOUT.airship.x, z: LAYOUT.airship.z, w: 48, d: 27, rot: LAYOUT.airship.rot, blend: 6, kind: 'airship' });
      this.pads.push({ x: LAYOUT.battery.x, z: LAYOUT.battery.z, w: 16, d: 15, rot: 0, blend: 4, kind: 'battery' });
      LAYOUT.turrets.forEach((t) => this.pads.push({ x: t.x, z: t.z, w: 5, d: 5, rot: 0, blend: 2.2, kind: 'turret' }));

      const n = GRID + 1;
      this.hN = n;
      this.heights = new Float32Array(n * n);
      const raw = new Float32Array(n * n);
      for (let iz = 0; iz < n; iz++) {
        const z = -HALF + iz * CELL;
        for (let ix = 0; ix < n; ix++) {
          const x = -HALF + ix * CELL;
          raw[iz * n + ix] = this._rawHeight(x, z);
        }
      }
      // pad heights
      for (const pad of this.pads) {
        let sum = 0, cnt = 0;
        for (let i = 0; i < 5; i++) {
          const a = (i / 4) * Math.PI * 2;
          const rr = i === 0 ? 0 : Math.min(pad.w, pad.d) * 0.3;
          const x = pad.x + Math.cos(a) * rr, z = pad.z + Math.sin(a) * rr;
          sum += this._rawHeight(x, z);
          cnt++;
        }
        pad.y = sum / cnt;
      }
      // apply pads
      for (let iz = 0; iz < n; iz++) {
        const z = -HALF + iz * CELL;
        for (let ix = 0; ix < n; ix++) {
          const x = -HALF + ix * CELL;
          let h = raw[iz * n + ix];
          for (const pad of this.pads) {
            const dx = x - pad.x, dz = z - pad.z;
            const c = Math.cos(-pad.rot), s = Math.sin(-pad.rot);
            const lx = dx * c + dz * s;
            const lz = -dx * s + dz * c;
            const wx = 1 - smoothstep(pad.w * 0.5, pad.w * 0.5 + pad.blend, Math.abs(lx));
            const wz = 1 - smoothstep(pad.d * 0.5, pad.d * 0.5 + pad.blend, Math.abs(lz));
            const w = wx * wz;
            if (w > 0) h = lerp(h, pad.y, w);
          }
          this.heights[iz * n + ix] = h;
        }
      }
    }

    _rawHeight(x, z) {
      let h = 0;
      h += this.noiseA(x * 0.016 + 11, z * 0.016 - 7) * 7.2;
      h += this.noiseB(x * 0.055, z * 0.055) * 1.75;
      h += this.noiseC(x * 0.16, z * 0.16) * 0.35;

      // valley to the west
      const vx = -62 + Math.sin(z * 0.028) * 10;
      const vd = Math.abs(x - vx);
      h -= 9.5 * Math.exp(-Math.pow(vd / 17, 2));
      h += 4.6 * Math.exp(-Math.pow((vd - 27) / 10.5, 2));
      h += 1.2 * Math.exp(-Math.pow((vd - 27) / 3, 2)) * this.noiseD(z * 0.08, 3.2);

      // eastern basin
      h -= 2.3 * Math.exp(-(Math.pow((x - 28) / 52, 2) + Math.pow((z - 8) / 62, 2)));

      // landmark hills
      h += 6.2 * Math.exp(-((Math.pow(x - 62, 2) + Math.pow(z + 6, 2)) / 720));
      h += 4.4 * Math.exp(-((Math.pow(x + 8, 2) + Math.pow(z - 74, 2)) / 950));
      h += 3.4 * Math.exp(-((Math.pow(x + 32, 2) + Math.pow(z + 56, 2)) / 640));
      h += 2.4 * Math.exp(-((Math.pow(x - 26, 2) + Math.pow(z - 44, 2)) / 520));

      // terrain rim
      const r = Math.hypot(x, z);
      h += smoothstep(94, 124, r) * 20 * (0.75 + 0.25 * this.noiseD(x * 0.03, z * 0.03));

      // craters
      for (const c of this.craters) {
        const d = Math.hypot(x - c.x, z - c.z);
        if (d < c.r * 2.4) {
          const t = d / c.r;
          if (t < 1.2) {
            h -= c.depth * (1 - smoothstep(0.15, 1.12, t));
            h += c.depth * 0.3 * Math.exp(-Math.pow((t - 1.07) / 0.14, 2));
          }
        }
      }

      // trenches
      for (const line of LAYOUT.trenches) {
        let best = 999;
        for (let i = 0; i < line.length - 1; i++) {
          const d = U.pointSegDist2D(x, z, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]);
          if (d < best) best = d;
        }
        if (best < 4.2) {
          const cut = 1.95 * (1 - smoothstep(1.0, 2.5, best));
          h -= cut;
          h += 0.32 * Math.exp(-Math.pow((best - 2.9) / 0.8, 2));
          h += 0.06 * this.noiseD(x * 0.4, z * 0.4);
        }
      }
      return h;
    }

    _makeCraters() {
      const rng = U.RNG(5150);
      const list = [
        { x: 2, z: 9, r: 8.5, depth: 1.9 },
        { x: 26, z: 4, r: 5.2, depth: 1.3 },
        { x: -8, z: -6, r: 4.2, depth: 1.0 },
        { x: 40, z: 22, r: 6.8, depth: 1.7 },
        { x: -4, z: 34, r: 5.5, depth: 1.4 },
        { x: 18, z: -26, r: 7.2, depth: 1.6 },
        { x: -24, z: 8, r: 3.6, depth: 0.8 },
        { x: 34, z: -6, r: 4.6, depth: 1.0 },
      ];
      for (let i = 0; i < 14; i++) {
        const x = rng.range(-86, 86), z = rng.range(-84, 84);
        if (Math.hypot(x, z) < 12) continue;
        if (Math.abs(x - LAYOUT.airship.x) < 30 && Math.abs(z - LAYOUT.airship.z) < 20) continue;
        list.push({ x, z, r: rng.range(2.5, 6.5), depth: rng.range(0.5, 1.4) });
      }
      return list;
    }

    heightAt(x, z) {
      const n = this.hN;
      let fx = (x + HALF) / CELL;
      let fz = (z + HALF) / CELL;
      fx = clamp(fx, 0, n - 1.001);
      fz = clamp(fz, 0, n - 1.001);
      const ix = Math.floor(fx), iz = Math.floor(fz);
      const tx = fx - ix, tz = fz - iz;
      const h00 = this.heights[iz * n + ix];
      const h10 = this.heights[iz * n + ix + 1];
      const h01 = this.heights[(iz + 1) * n + ix];
      const h11 = this.heights[(iz + 1) * n + ix + 1];
      return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
    }

    normalAt(x, z) {
      const e = 0.7;
      const hl = this.heightAt(x - e, z);
      const hr = this.heightAt(x + e, z);
      const hd = this.heightAt(x, z - e);
      const hu = this.heightAt(x, z + e);
      return new T.Vector3(hl - hr, 2 * e, hd - hu).normalize();
    }

    /* ---------------- terrain mesh ---------------- */
    _buildTerrainMesh() {
      const geo = new T.PlaneGeometry(SIZE, SIZE, GRID, GRID);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        pos.setY(i, this.heightAt(x, z));
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();

      const normals = geo.attributes.normal;
      const colors = new Float32Array(pos.count * 3);
      const dirt = new T.Color(0x8d7a60);
      const dirtDark = new T.Color(0x514436);
      const rockCol = new T.Color(0x6b6862);
      const ashCol = new T.Color(0xa39a8b);
      const c = new T.Color();
      const noise = U.makeNoise2D(313);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
        const ny = normals.getY(i);
        const n1 = noise(x * 0.04, z * 0.04) * 0.5 + 0.5;
        const n2 = noise(x * 0.17 + 40, z * 0.17) * 0.5 + 0.5;
        c.copy(dirt).lerp(dirtDark, clamp(n1 * 0.7 + (y < 0 ? 0.2 : 0), 0, 1));
        if (ny < 0.82) c.lerp(rockCol, smoothstep(0.82, 0.5, ny) * 0.9);
        if (y > 6) c.lerp(ashCol, smoothstep(6, 16, y) * 0.35);
        c.offsetHSL(0, 0, (n2 - 0.5) * 0.09);
        // scorched crater bowls
        let scorch = 0;
        for (const cr of this.craters) {
          const d = Math.hypot(x - cr.x, z - cr.z);
          if (d < cr.r * 1.55) scorch = Math.max(scorch, 1 - d / (cr.r * 1.55));
        }
        if (scorch > 0) c.lerp(new T.Color(0x211a15), scorch * 0.55);
        // subtle scorched patches
        if (n1 > 0.72) c.lerp(ashCol, 0.08);
        colors[i * 3] = c.r * 1.28;
        colors[i * 3 + 1] = c.g * 1.28;
        colors[i * 3 + 2] = c.b * 1.28;
      }
      geo.setAttribute('color', new T.BufferAttribute(colors, 3));

      this.terrainTex = U.terrainTexture(7);
      this.terrainTex.wrapS = this.terrainTex.wrapT = T.RepeatWrapping;
      this.terrainTex.repeat.set(22, 22);
      this.terrainTex.anisotropy = 8;
      const mat = new T.MeshStandardMaterial({
        map: this.terrainTex,
        bumpMap: this.terrainTex,
        bumpScale: 0.3,
        vertexColors: true,
        roughness: 0.96,
        metalness: 0.02,
        color: 0xffffff,
      });
      const mesh = new T.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.name = 'terrain';
      this.terrain = mesh;
      this.group.add(mesh);

      // subtle dark crater scorch decals
      this._scorchDecal = U.decalTexture(4);
    }

    /* ---------------- environment / lights ---------------- */
    _buildEnvironment() {
      const scene = this.scene;
      scene.fog = new T.FogExp2(0x223044, 0.0045);

      const hemi = new T.HemisphereLight(0xa5bee2, 0x55412e, 1.48);
      this.group.add(hemi);
      this.hemi = hemi;

      const sun = new T.DirectionalLight(0xffbd8c, 3.9);
      sun.position.copy(this.sunDir).multiplyScalar(100);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.left = -52;
      sun.shadow.camera.right = 52;
      sun.shadow.camera.top = 52;
      sun.shadow.camera.bottom = -52;
      sun.shadow.camera.near = 5;
      sun.shadow.camera.far = 260;
      sun.shadow.bias = -0.00035;
      sun.shadow.normalBias = 0.035;
      sun.target.position.set(0, 0, 0);
      this.group.add(sun);
      this.group.add(sun.target);
      this.sun = sun;

      const fill = new T.DirectionalLight(0x7095ff, 1.35);
      fill.position.set(-this.sunDir.x * 80, 40, -this.sunDir.z * 80);
      this.group.add(fill);

      const amb = new T.AmbientLight(0x4a5f7c, 0.86);
      this.group.add(amb);

      // procedural environment map for metal reflections
      const envScene = new T.Scene();
      const envSky = new T.Mesh(
        new T.SphereGeometry(100, 32, 16),
        new T.MeshBasicMaterial({ color: 0x1a2436, side: T.BackSide })
      );
      envScene.add(envSky);
      const sunBall = new T.Mesh(
        new T.SphereGeometry(7, 16, 10),
        new T.MeshBasicMaterial({ color: new T.Color().setRGB(7.5, 4.4, 2.1) })
      );
      sunBall.position.set(58, 26, -62);
      envScene.add(sunBall);
      const coolPanel = new T.Mesh(
        new T.PlaneGeometry(80, 40),
        new T.MeshBasicMaterial({ color: new T.Color().setRGB(0.08, 0.35, 0.9) })
      );
      coolPanel.position.set(-42, 12, 30);
      coolPanel.lookAt(0, 0, 0);
      envScene.add(coolPanel);
      const warmPanel = new T.Mesh(
        new T.PlaneGeometry(70, 26),
        new T.MeshBasicMaterial({ color: new T.Color().setRGB(0.8, 0.35, 0.12) })
      );
      warmPanel.position.set(20, 5, -45);
      warmPanel.lookAt(0, 0, 0);
      envScene.add(warmPanel);
      const groundPanel = new T.Mesh(
        new T.PlaneGeometry(200, 200),
        new T.MeshBasicMaterial({ color: new T.Color().setRGB(0.015, 0.014, 0.013) })
      );
      groundPanel.rotation.x = -Math.PI / 2;
      groundPanel.position.y = -10;
      envScene.add(groundPanel);

      const pmrem = new T.PMREMGenerator(this.renderer);
      pmrem.compileEquirectangularShader();
      const envRT = pmrem.fromScene(envScene, 0.03);
      scene.environment = envRT.texture;
      scene.environmentIntensity = 1.08;
      pmrem.dispose();
      envScene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      this.envRT = envRT;

      scene.background = null;
    }

    /* ---------------- sky ---------------- */
    _buildSky() {
      const skyGeo = new T.SphereGeometry(1200, 40, 24);
      const skyMat = new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTime: { value: 0 },
          uSunDir: { value: this.sunDir.clone() },
          uZenith: { value: new T.Color(0x050810) },
          uMid: { value: new T.Color(0x17213a) },
          uHorizon: { value: new T.Color(0x6b3a2c) },
          uSunColor: { value: new T.Color(0xffb070) },
          uNebulaA: { value: new T.Color(0x3b1b58) },
          uNebulaB: { value: new T.Color(0x0e3b50) },
        },
        vertexShader: `
          varying vec3 vDir;
          void main(){
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `precision highp float;
          varying vec3 vDir;
          uniform float uTime;
          uniform vec3 uSunDir, uZenith, uMid, uHorizon, uSunColor, uNebulaA, uNebulaB;

          float hash(vec3 p){
            p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
            p *= 17.0;
            return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
          }
          float noise3(vec3 p){
            vec3 i = floor(p); vec3 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float n000 = hash(i);
            float n100 = hash(i + vec3(1,0,0));
            float n010 = hash(i + vec3(0,1,0));
            float n110 = hash(i + vec3(1,1,0));
            float n001 = hash(i + vec3(0,0,1));
            float n101 = hash(i + vec3(1,0,1));
            float n011 = hash(i + vec3(0,1,1));
            float n111 = hash(i + vec3(1,1,1));
            float nx00 = mix(n000, n100, f.x);
            float nx10 = mix(n010, n110, f.x);
            float nx01 = mix(n001, n101, f.x);
            float nx11 = mix(n011, n111, f.x);
            return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
          }
          float fbm(vec3 p){
            float s = 0.0, a = 0.5;
            for(int i = 0; i < 4; i++){
              s += a * noise3(p);
              p *= 2.07;
              a *= 0.5;
            }
            return s;
          }
          void main(){
            vec3 dir = normalize(vDir);
            float h = clamp(dir.y, -0.2, 1.0);
            vec3 col = mix(uHorizon, uMid, smoothstep(-0.02, 0.26, h));
            col = mix(col, uZenith, smoothstep(0.2, 0.85, h));

            float sunDot = max(dot(dir, uSunDir), 0.0);
            col += uSunColor * pow(sunDot, 6.0) * 0.10;
            col += uSunColor * pow(sunDot, 90.0) * 0.35;
            col += uSunColor * pow(sunDot, 1400.0) * 2.4;

            // nebula bands
            vec3 np = dir * 2.6 + vec3(0.0, uTime * 0.002, 0.0);
            float n = fbm(np + vec3(4.2, 1.3, 7.7));
            float band = smoothstep(0.42, 0.78, n) * smoothstep(-0.25, 0.42, dir.y);
            col += mix(uNebulaA, uNebulaB, clamp(dir.y * 1.5 + 0.4, 0.0, 1.0)) * band * 0.85;
            float n2 = fbm(dir * 6.2 + vec3(11.0, 3.0, 2.0));
            col += uNebulaB * smoothstep(0.62, 0.9, n2) * 0.18 * smoothstep(0.0, 0.6, dir.y);

            // distant sun haze
            col += vec3(0.18, 0.06, 0.03) * pow(1.0 - abs(h), 12.0) * 0.6;

            // fine stars
            vec3 sp = dir * 640.0;
            float st = hash(floor(sp));
            float star = step(0.9985, st);
            float tw = 0.45 + 0.55 * sin(uTime * 1.7 + st * 91.0);
            col += vec3(0.75, 0.85, 1.0) * star * tw * smoothstep(0.0, 0.35, dir.y) * 1.2;

            gl_FragColor = vec4(col, 1.0);
          }`,
      });
      this.sky = new T.Mesh(skyGeo, skyMat);
      this.sky.renderOrder = -20;
      this.sky.frustumCulled = false;
      this.scene.add(this.sky);
      this.skyMat = skyMat;

      // stars
      const starGeo = new T.BufferGeometry();
      const starCount = 1400;
      const sp = new Float32Array(starCount * 3);
      const rng = U.RNG(808);
      for (let i = 0; i < starCount; i++) {
        const a = rng.range(0, Math.PI * 2);
        const y = rng.range(0.04, 1);
        const r = Math.sqrt(1 - y * y);
        sp[i * 3] = Math.cos(a) * r * 1050;
        sp[i * 3 + 1] = y * 1050;
        sp[i * 3 + 2] = Math.sin(a) * r * 1050;
      }
      starGeo.setAttribute('position', new T.BufferAttribute(sp, 3));
      const starMat = new T.PointsMaterial({
        size: 5.5, map: U.glowTexture(64), color: 0xcfe2ff, transparent: true,
        opacity: 0.85, depthWrite: false, depthTest: false, blending: T.AdditiveBlending,
        sizeAttenuation: true, fog: false, toneMapped: false,
      });
      const stars = new T.Points(starGeo, starMat);
      stars.renderOrder = -19;
      stars.frustumCulled = false;
      this.scene.add(stars);
      this.stars = stars;

      // gas giant
      const planetGroup = new T.Group();
      const planetPos = new T.Vector3(-440, 250, -950);
      planetGroup.position.copy(planetPos);
      planetGroup.rotation.z = 0.24;
      planetGroup.rotation.x = 0.16;
      const planetMat = new T.MeshBasicMaterial({ map: U.gasGiantTexture(19), fog: false });
      const planet = new T.Mesh(new T.SphereGeometry(150, 48, 28), planetMat);
      planet.frustumCulled = false;
      planetGroup.add(planet);
      // atmosphere glow
      const atm = U.makeSprite(U.glowTexture(128), 0x5f7cff, 0.4);
      atm.scale.setScalar(460);
      planetGroup.add(atm);
      // ring plane
      const ringCanvas = document.createElement('canvas');
      ringCanvas.width = 512; ringCanvas.height = 512;
      const rc = ringCanvas.getContext('2d');
      rc.clearRect(0, 0, 512, 512);
      const rrng = U.RNG(77);
      for (let r = 168; r < 246; r += 1) {
        const a = (0.22 + 0.55 * Math.pow(Math.sin(r * 0.4), 2)) * (0.4 + 0.6 * Math.sin((r - 160) / 90 * Math.PI));
        rc.strokeStyle = `rgba(${170 + rrng.range(-25, 25)},${180 + rrng.range(-25, 25)},${205 + rrng.range(-25, 25)},${clamp(a, 0, 0.5)})`;
        rc.lineWidth = rrng.range(0.8, 2.4);
        rc.beginPath();
        rc.arc(256, 256, r, 0, Math.PI * 2);
        rc.stroke();
      }
      for (let i = 0; i < 16; i++) {
        const r = rrng.range(170, 242);
        rc.strokeStyle = 'rgba(0,0,0,0)';
        rc.lineWidth = rrng.range(2, 8);
        rc.globalCompositeOperation = 'destination-out';
        rc.beginPath(); rc.arc(256, 256, r, 0, Math.PI * 2); rc.stroke();
        rc.globalCompositeOperation = 'source-over';
      }
      const ringTex = U.canvasTexture(ringCanvas, { srgb: true });
      const ringMat = new T.MeshBasicMaterial({
        map: ringTex, transparent: true, opacity: 0.34, color: 0xb8c2d6, side: T.DoubleSide,
        depthWrite: false, depthTest: true, fog: false,
      });
      const ring = new T.Mesh(new T.PlaneGeometry(680, 680), ringMat);
      ring.rotation.x = -Math.PI / 2 + 1.15;
      ring.rotation.z = 0.2;
      planetGroup.add(ring);
      planetGroup.renderOrder = -18;
      this.scene.add(planetGroup);
      this.planet = planetGroup;

      // small moon
      const moon = new T.Mesh(
        new T.SphereGeometry(22, 24, 16),
        new T.MeshBasicMaterial({ map: U.gasGiantTexture(55), color: 0x8d99b4, fog: false })
      );
      moon.position.set(-250, 320, -760);
      this.scene.add(moon);
      this.moon = moon;

      // sun halo
      const sunSprite = U.makeSprite(U.glowTexture(128), 0xffc48a, 0.55);
      sunSprite.position.copy(this.sunDir).multiplyScalar(980);
      sunSprite.scale.setScalar(280);
      sunSprite.material.depthTest = false;
      sunSprite.renderOrder = -17;
      this.scene.add(sunSprite);
      this.sunSprite = sunSprite;

      // mountain silhouettes
      this._mountainRing(196, 26, 0x1b2433, 21, 80);
      this._mountainRing(318, 58, 0x121a26, 33, 70);
      this._mountainRing(470, 95, 0x0c121c, 71, 56);
    }

    _mountainRing(radius, height, color, seed, segments) {
      const rng = U.RNG(seed);
      const noise = U.makeFBM(seed, 3, 2.1, 0.5);
      const positions = [];
      const heights = [];
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        const n = noise(Math.cos(a) * 2 + 5, Math.sin(a) * 2 + 3) * 0.5 + 0.5;
        const hn = height * (0.35 + 0.65 * n) * (0.8 + rng.range(0, 0.4));
        heights.push(hn);
        const r = radius * (0.94 + rng.range(0, 0.12));
        positions.push(Math.cos(a) * r, -30, Math.sin(a) * r);
        positions.push(Math.cos(a) * r, hn, Math.sin(a) * r);
      }
      const indices = [];
      for (let i = 0; i < segments; i++) {
        const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
        indices.push(a, c, b, b, c, d);
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mat = new T.MeshBasicMaterial({ color, side: T.DoubleSide, fog: true });
      const mesh = new T.Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      return mesh;
    }

    /* ---------------- shared props ---------------- */
    _box(parent, mat, x, y, z, w, h, d, ry = 0) {
      const m = new T.Mesh(this.unitGeo.box, mat);
      m.position.set(x, y, z);
      m.scale.set(w, h, d);
      m.rotation.y = ry;
      parent.add(m);
      return m;
    }

    _cyl(parent, mat, x, y, z, r, h, rx = 0, ry = 0, rz = 0, open = false) {
      const m = new T.Mesh(open ? this.unitGeo.cylOpen : this.unitGeo.cyl, mat);
      m.position.set(x, y, z);
      m.scale.set(r, h, r);
      m.rotation.set(rx, ry, rz);
      parent.add(m);
      return m;
    }

    _sphere(parent, mat, x, y, z, r) {
      const m = new T.Mesh(this.unitGeo.sphere, mat);
      m.position.set(x, y, z);
      m.scale.setScalar(r);
      parent.add(m);
      return m;
    }

    _addCollider(minX, maxX, minY, maxY, minZ, maxZ) {
      this.colliders.push({ minX, maxX, minY, maxY, minZ, maxZ });
    }

    _addLocalCollider(cx, cz, lx, lz, hx, hz, rot, y0, y1) {
      const c = Math.cos(rot), s = Math.sin(rot);
      const corners = [
        [lx - hx, lz - hz], [lx + hx, lz - hz], [lx - hx, lz + hz], [lx + hx, lz + hz],
      ];
      let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
      for (const [px, pz] of corners) {
        const wx = cx + px * c + pz * s;
        const wz = cz - px * s + pz * c;
        minX = Math.min(minX, wx); maxX = Math.max(maxX, wx);
        minZ = Math.min(minZ, wz); maxZ = Math.max(maxZ, wz);
      }
      this._addCollider(minX, maxX, y0, y1, minZ, maxZ);
    }

    _segmentBlocked(a, b) {
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      for (const c of this.colliders) {
        let t0 = 0, t1 = 1;
        let ok = true;
        const axes = [
          [a.x, dx, c.minX, c.maxX],
          [a.y, dy, c.minY, c.maxY],
          [a.z, dz, c.minZ, c.maxZ],
        ];
        for (const [o, d, lo, hi] of axes) {
          if (Math.abs(d) < 1e-8) {
            if (o < lo || o > hi) { ok = false; break; }
          } else {
            let tA = (lo - o) / d, tB = (hi - o) / d;
            if (tA > tB) { const t = tA; tA = tB; tB = t; }
            t0 = Math.max(t0, tA);
            t1 = Math.min(t1, tB);
            if (t0 > t1) { ok = false; break; }
          }
        }
        if (ok) return true;
      }
      return false;
    }

    segmentBlocked(a, b) {
      return this._segmentBlocked(a, b);
    }

    pointBlocked(x, z, y = 0.5, radius = 0.8) {
      for (const c of this.colliders) {
        if (x + radius > c.minX && x - radius < c.maxX && z + radius > c.minZ && z - radius < c.maxZ && y >= c.minY - 0.4 && y <= c.maxY + 1.7) {
          return true;
        }
      }
      return false;
    }

    rayTerrain(origin, dir, maxDist = 300) {
      let prev = 0;
      const p = new T.Vector3();
      for (let t = 1.2; t <= maxDist; t += 2.2) {
        p.copy(origin).addScaledVector(dir, t);
        if (p.y <= this.heightAt(p.x, p.z)) {
          let lo = prev, hi = t;
          for (let i = 0; i < 9; i++) {
            const mid = (lo + hi) * 0.5;
            p.copy(origin).addScaledVector(dir, mid);
            if (p.y <= this.heightAt(p.x, p.z)) hi = mid; else lo = mid;
          }
          p.copy(origin).addScaledVector(dir, hi);
          return { point: p.clone(), dist: hi };
        }
        prev = t;
      }
      return null;
    }

    /* ---------------- bunkers ---------------- */
    _buildBunkers() {
      this.mats = this.mats || {};
      const mats = this.mats;
      mats.concrete = new T.MeshStandardMaterial({
        map: U.concreteTexture(21), color: 0xaaa49a, roughness: 0.94, metalness: 0.03,
      });
      mats.concreteDark = new T.MeshStandardMaterial({
        map: U.concreteTexture(22), color: 0x67635b, roughness: 0.96, metalness: 0.04,
      });
      mats.metal = new T.MeshStandardMaterial({
        map: U.metalTexture(11, '#2c3037', 3), color: 0x828892, metalness: 0.82, roughness: 0.44,
      });
      mats.darkMetal = new T.MeshStandardMaterial({
        map: U.metalTexture(12, '#1b1e23', 3), color: 0x4e555f, metalness: 0.88, roughness: 0.38,
      });
      mats.rust = new T.MeshStandardMaterial({
        map: U.metalTexture(13, '#3a2a22', 2), color: 0x8a5a3c, metalness: 0.55, roughness: 0.82,
      });
      mats.sandbag = new T.MeshStandardMaterial({ color: 0x8a7956, roughness: 0.98, metalness: 0.02 });
      mats.rock = new T.MeshStandardMaterial({ color: 0x5d5a53, roughness: 0.98, metalness: 0.02, flatShading: true });
      mats.hazard = new T.MeshStandardMaterial({ map: U.hazardTexture(5), roughness: 0.8, metalness: 0.2 });
      mats.cyan = new T.MeshStandardMaterial({ color: 0x071a1e, emissive: 0x5feaff, emissiveIntensity: 2.2, roughness: 0.4 });
      mats.amberGlow = new T.MeshStandardMaterial({ color: 0x1a0d02, emissive: 0xff9a3c, emissiveIntensity: 2.4, roughness: 0.4 });
      mats.redGlow = new T.MeshStandardMaterial({ color: 0x1b0305, emissive: 0xff3344, emissiveIntensity: 2.5, roughness: 0.4 });
      mats.screen = new T.MeshStandardMaterial({
        map: U.screenTexture(['GRID DEFENSE', 'SECTOR A-9', 'LINK READY']),
        emissiveMap: U.screenTexture(['GRID DEFENSE', 'SECTOR A-9', 'LINK READY']),
        emissive: 0x66eaff, emissiveIntensity: 0.9, roughness: 0.4, metalness: 0.2,
      });
      mats.glass = new T.MeshStandardMaterial({ color: 0x142430, metalness: 0.6, roughness: 0.1, transparent: true, opacity: 0.55 });

      LAYOUT.bunkers.forEach((cfg, idx) => this._buildBunker(cfg, idx));
    }

    _buildBunker(cfg, idx) {
      const y = this.heightAt(cfg.x, cfg.z);
      const g = new T.Group();
      g.position.set(cfg.x, y, cfg.z);
      g.rotation.y = cfg.rot;
      this.group.add(g);
      const m = this.mats;
      const W = 10.6, D = 9.2;

      // foundation
      this._box(g, m.concreteDark, 0, 0.12, 0, W + 1.4, 0.4, D + 1.2);
      // walls
      this._box(g, m.concrete, 0, 1.65, -4.35, W, 2.9, 0.55);
      this._addLocalCollider(cfg.x, cfg.z, 0, -4.35, W / 2, 0.28, cfg.rot, y, y + 3.1);
      this._box(g, m.concrete, -4.95, 1.65, 0, 0.55, 2.9, D);
      this._addLocalCollider(cfg.x, cfg.z, -4.95, 0, 0.28, D / 2, cfg.rot, y, y + 3.1);
      this._box(g, m.concrete, 4.95, 1.65, 0, 0.55, 2.9, D);
      this._addLocalCollider(cfg.x, cfg.z, 4.95, 0, 0.28, D / 2, cfg.rot, y, y + 3.1);
      // front wall with doorway
      this._box(g, m.concrete, -3.05, 1.65, 4.35, 4.5, 2.9, 0.55);
      this._addLocalCollider(cfg.x, cfg.z, -3.05, 4.35, 2.25, 0.28, cfg.rot, y, y + 3.1);
      this._box(g, m.concrete, 3.05, 1.65, 4.35, 4.5, 2.9, 0.55);
      this._addLocalCollider(cfg.x, cfg.z, 3.05, 4.35, 2.25, 0.28, cfg.rot, y, y + 3.1);
      this._box(g, m.concrete, 0, 2.5, 4.35, 1.6, 0.8, 0.55);
      this._addLocalCollider(cfg.x, cfg.z, 0, 4.35, 0.8, 0.28, cfg.rot, y + 2.1, y + 3.1);
      // roof
      this._box(g, m.concreteDark, 0, 3.02, 0, W + 0.8, 0.38, D + 0.6);
      this._addLocalCollider(cfg.x, cfg.z, 0, 0, (W + 0.8) / 2, (D + 0.6) / 2, cfg.rot, y + 2.83, y + 3.22);

      // roof details
      this._box(g, m.darkMetal, 0, 3.32, 0, 4.4, 0.18, 0.18);
      this._box(g, m.darkMetal, 0, 3.32, 0, 0.18, 0.18, 4.0);
      this._cyl(g, m.darkMetal, 3.6, 3.7, -2.2, 0.07, 1.4);
      const lamp = this._sphere(g, m.redGlow, 3.6, 4.42, -2.2, 0.09);
      // antenna
      this._cyl(g, m.metal, -3.2, 4.3, -3.2, 0.035, 2.8);
      this._box(g, m.metal, -3.2, 5.4, -3.2, 1.4, 0.03, 0.03);
      this._sphere(g, m.redGlow, -2.5, 5.4, -3.2, 0.07);
      // vents
      this._box(g, m.darkMetal, 1.6, 3.3, 2.8, 1.2, 0.4, 0.9);
      // doorway frame
      this._box(g, m.hazard, 0, 2.72, 4.62, 2.5, 0.3, 0.1);
      this._box(g, m.darkMetal, -1.7, 1.2, 4.62, 1.5, 2.4, 0.12);
      this._box(g, m.darkMetal, 1.7, 1.2, 4.62, 1.5, 2.4, 0.12);
      // interior light, bench, crates
      this._box(g, m.cyan, 0, 2.82, 1.4, 3.4, 0.05, 0.16);
      const eLight = new T.PointLight(0x66eaff, 10, 8, 2);
      eLight.position.set(0, 2.6, 1.2);
      g.add(eLight);
      this._box(g, m.darkMetal, -3.8, 0.65, 1.2, 1.4, 0.7, 2.2);
      this._box(g, m.rust, 3.7, 0.55, 2.6, 0.9, 0.9, 0.9);
      this._box(g, m.rust, 3.7, 1.35, 2.2, 0.7, 0.7, 0.7);
      // firing slit
      this._box(g, m.darkMetal, 0, 1.55, -4.66, 4.4, 0.42, 0.08);
      this._box(g, m.concreteDark, 0, 1.28, -4.64, 4.4, 0.12, 0.16);
      // sandbag pile outside
      for (let i = 0; i < 3; i++) {
        this._box(g, m.sandbag, -5.9, 0.35 + i * 0.26, 3.4 - i * 0.2, 2.8, 0.28, 0.6, 0.05);
        this._box(g, m.sandbag, 5.9, 0.35 + i * 0.26, 3.0 + i * 0.2, 2.2, 0.28, 0.6, -0.06);
      }
      // flanking blast walls leave a clear approach to the doorway
      this._box(g, m.concreteDark, -4.2, 1.1, 7.0, 2.4, 2.2, 0.45);
      this._addLocalCollider(cfg.x, cfg.z, -4.2, 7.0, 1.2, 0.24, cfg.rot, y, y + 2.2);
      this._box(g, m.concreteDark, 4.2, 1.1, 7.0, 2.4, 2.2, 0.45);
      this._addLocalCollider(cfg.x, cfg.z, 4.2, 7.0, 1.2, 0.24, cfg.rot, y, y + 2.2);
      this._box(g, m.hazard, -4.2, 1.1, 6.74, 2.4, 0.28, 0.04);
      this._box(g, m.hazard, 4.2, 1.1, 6.74, 2.4, 0.28, 0.04);
      // doorway light + access sign
      this._box(g, m.cyan, 0, 2.28, 4.66, 1.85, 0.05, 0.05);
      const signCanvas = document.createElement('canvas');
      signCanvas.width = 256; signCanvas.height = 96;
      const sc = signCanvas.getContext('2d');
      sc.fillStyle = '#05090c'; sc.fillRect(0, 0, 256, 96);
      sc.strokeStyle = 'rgba(126,240,255,.45)'; sc.strokeRect(5.5, 5.5, 245, 85);
      sc.fillStyle = 'rgba(126,240,255,.9)'; sc.font = '600 26px Consolas, monospace';
      sc.fillText('B-0' + (idx + 1) + '  //  ACCESS', 22, 46);
      sc.fillStyle = 'rgba(255,180,92,.85)'; sc.font = '14px Consolas, monospace';
      sc.fillText('SHELTER  ·  REDEPLOY NODE', 22, 72);
      const sign = new T.Mesh(new T.PlaneGeometry(1.5, 0.56), new T.MeshBasicMaterial({
        map: U.canvasTexture(signCanvas, { srgb: true }), toneMapped: false,
      }));
      sign.position.set(0, 2.55, 4.64);
      g.add(sign);

      // collider for crates
      this._addLocalCollider(cfg.x, cfg.z, 3.7, 2.4, 0.6, 0.6, cfg.rot, y, y + 1.7);

      this.bunkers.push({
        cfg, group: g, index: idx, y,
        interior: this._localToWorld(cfg, 0, 1.6),
        door: this._localToWorld(cfg, 0, 5.4),
        yaw: cfg.rot + Math.PI,
      });
      this.bunkersById[idx] = this.bunkers[this.bunkers.length - 1];
      // respawn point offset toward doorway
      const sp = this._localToWorld(cfg, 0, 2.5);
      const py = this.heightAt(sp.x, sp.z);
      this.spawnPoints.push({ x: sp.x, z: sp.z, yaw: cfg.rot + Math.PI, bunker: idx, y: py });
    }

    _localToWorld(cfg, lx, lz) {
      const c = Math.cos(cfg.rot), s = Math.sin(cfg.rot);
      return {
        x: cfg.x + lx * c + lz * s,
        z: cfg.z - lx * s + lz * c,
      };
    }

    _finalizeBunkers() {
      // already colliders registered
    }

    /* ---------------- airship ---------------- */
    _buildAirship() {
      const cfg = LAYOUT.airship;
      const y = this.heightAt(cfg.x, cfg.z);
      const g = new T.Group();
      g.position.set(cfg.x, y + 3.1, cfg.z);
      g.rotation.y = cfg.rot;
      g.rotation.z = 0.13;
      this.group.add(g);
      const m = this.mats;
      const hullMat = new T.MeshStandardMaterial({
        map: U.metalTexture(31, '#252a31', 5), color: 0x6a707a, metalness: 0.86, roughness: 0.42,
      });
      const hullDark = new T.MeshStandardMaterial({
        map: U.metalTexture(32, '#14171c', 4), color: 0x3c424b, metalness: 0.9, roughness: 0.5,
      });
      const trim = new T.MeshStandardMaterial({ color: 0x8d5a3a, metalness: 0.65, roughness: 0.65 });

      const hull = new T.Mesh(this.unitGeo.cylOpen, hullMat);
      hull.position.set(-6, 0, 0);
      hull.rotation.z = Math.PI / 2;
      hull.scale.set(5.4, 30, 5.4);
      hull.castShadow = true;
      g.add(hull);
      const hull2 = new T.Mesh(this.unitGeo.cylOpen, hullDark);
      hull2.position.set(-6, 0, 0);
      hull2.rotation.z = Math.PI / 2;
      hull2.scale.set(4.9, 29, 4.9);
      g.add(hull2);
      // nose and tail cones
      const nose = new T.Mesh(this.unitGeo.cone, hullMat);
      nose.position.set(-22.5, 0, 0);
      nose.rotation.z = -Math.PI / 2;
      nose.scale.set(5.3, 7.2, 5.3);
      nose.castShadow = true;
      g.add(nose);
      const tail = new T.Mesh(this.unitGeo.cone, hullDark);
      tail.position.set(19.2, 0.2, 0);
      tail.rotation.z = Math.PI / 2;
      tail.scale.set(4.7, 8, 4.7);
      g.add(tail);

      // ribs
      for (let i = 0; i < 9; i++) {
        const x = -20 + i * 4.3;
        const rr = i > 6 ? 4.3 : 5.35;
        const rib = new T.Mesh(this.unitGeo.torus, hullDark);
        rib.position.set(x, 0, 0);
        rib.rotation.y = Math.PI / 2;
        rib.scale.set(rr, rr, 3);
        g.add(rib);
      }
      // side greebles / panels
      const rng = U.RNG(404);
      for (let i = 0; i < 34; i++) {
        const side = i % 2 ? 1 : -1;
        const x = rng.range(-19, 16);
        const ang = rng.range(-0.7, 0.7);
        const r = 5.3;
        const px = x;
        const py = Math.sin(ang) * r;
        const pz = side * Math.cos(ang) * r;
        const plate = this._box(g, rng.chance(0.2) ? trim : hullDark, px, py, pz, rng.range(1.2, 4.2), rng.range(0.25, 0.9), 0.18, ang);
        plate.rotation.z = rng.range(-0.15, 0.15);
      }
      // windows strip
      for (let i = 0; i < 12; i++) {
        const x = -18 + i * 2.8;
        const win = this._box(g, m.cyan, x, 1.4, 5.15, 0.8, 0.32, 0.06);
        win.material = rng.chance(0.35) ? m.amberGlow : m.cyan;
      }
      // cockpit
      this._box(g, m.darkMetal, -20.5, 1.7, 0, 3.2, 1.1, 4.4);
      this._box(g, m.glass, -21.6, 1.8, 0, 0.2, 0.55, 3.1);
      // broken midsection
      this._box(g, hullDark, 4.2, 0, 0, 4.5, 7.2, 7.0);
      this._box(g, trim, 4.4, 2.7, 0, 3.8, 0.2, 6.2);
      // exposed ribs
      for (let i = 0; i < 5; i++) {
        const rib = new T.Mesh(this.unitGeo.torus, hullDark);
        rib.position.set(2 + i * 1.2, 0, 0);
        rib.rotation.y = Math.PI / 2;
        rib.rotation.x = i * 0.11;
        rib.scale.set(5.0 - i * 0.15, 5.0 - i * 0.15, 2);
        g.add(rib);
      }
      // engine nacelles
      [-1, 1].forEach((side, i) => {
        const nac = new T.Mesh(this.unitGeo.cylOpen, hullDark);
        nac.position.set(10, -1.2, side * 4.3);
        nac.rotation.z = Math.PI / 2;
        nac.rotation.x = i ? 0.18 : -0.1;
        nac.scale.set(1.7, 7.5, 1.7);
        g.add(nac);
        const ring = new T.Mesh(this.unitGeo.torus, trim);
        ring.position.set(13.7, -1.2, side * 4.3);
        ring.rotation.y = Math.PI / 2;
        ring.scale.set(1.75, 1.75, 1.5);
        g.add(ring);
        const glow = U.makeSprite(U.glowTexture(64), 0xff6a2a, 0.6);
        glow.position.set(14.2, -1.2, side * 4.3);
        glow.scale.setScalar(2.2);
        g.add(glow);
      });
      // tail fins
      this._box(g, hullDark, 17, 2.2, 0, 4.5, 0.35, 9.5);
      this._box(g, hullDark, 17, 4.2, 0, 2.4, 3.4, 0.35);
      // landing gear / broken struts
      this._box(g, m.darkMetal, -12, -4.4, 2.6, 0.35, 4.0, 0.35);
      this._box(g, m.darkMetal, -12, -6.3, 2.6, 2.2, 0.3, 0.3);
      this._box(g, m.darkMetal, 8, -4.1, -2.8, 0.3, 3.2, 0.3);
      // hazard stripe on nose
      this._box(g, m.hazard, -19.8, 3.4, 0, 2.2, 0.4, 0.05);
      // debris field
      for (let i = 0; i < 18; i++) {
        const ang = rng.range(0, Math.PI * 2), rad = rng.range(8, 26);
        const dx = Math.cos(ang) * rad, dz = Math.sin(ang) * rad;
        const d = this._box(g, rng.chance(0.4) ? trim : hullDark, dx, -3.0 + rng.range(0, 1.2), dz, rng.range(0.6, 3.5), rng.range(0.1, 0.5), rng.range(0.5, 2.2), rng.range(0, 3));
        d.rotation.z = rng.range(-0.5, 0.5);
      }

      // colliders: split the hull into short segments so the rotated AABBs
      // follow the wreck instead of swallowing the surrounding battlefield
      for (let i = 0; i < 6; i++) {
        this._addLocalCollider(cfg.x, cfg.z, -19 + i * 4.2, 0, 2.3, 5.0, cfg.rot, y + 2.5, y + 9.2);
      }
      for (let i = 0; i < 2; i++) {
        this._addLocalCollider(cfg.x, cfg.z, 16 + i * 4.4, 0, 2.3, 4.1, cfg.rot, y + 2.5, y + 8.2);
      }

      // smoke / fire
      if (this.game.fx) {
        this.game.fx.addSmokeColumn(new T.Vector3(cfg.x + 3 * Math.cos(cfg.rot), y + 6.5, cfg.z - 3 * Math.sin(cfg.rot)), 1.7, 0x232628);
        this.game.fx.addSmokeColumn(new T.Vector3(cfg.x + 11 * Math.cos(cfg.rot), y + 5.4, cfg.z - 11 * Math.sin(cfg.rot)), 1.2, 0x2b2a28);
        this.game.fx.addFire(new T.Vector3(cfg.x + 4.5, y + 5.2, cfg.z), 1.3);
        this.game.fx.addFire(new T.Vector3(cfg.x - 20, y + 4.2, cfg.z - 2), 0.8);
      }
      this.airship = { cfg, group: g, y };
      // a few collider crates around
      this._addCollider(cfg.x + 20, cfg.x + 23, y, y + 1.2, cfg.z + 8, cfg.z + 10);
    }

    /* ---------------- turrets ---------------- */
    _buildTurrets() {
      LAYOUT.turrets.forEach((cfg) => {
        const y = this.heightAt(cfg.x, cfg.z);
        const turret = new Turret(this, cfg, y);
        this.turrets.push(turret);
        this.spawnPoints.length; // noop
      });
    }

    /* ---------------- weapon pickups ---------------- */
    _buildPickups() {
      // shuffle weapon types between the supply points each deployment
      const types = U.shuffle(LAYOUT.weapons.map((w) => w.type));
      LAYOUT.weapons.forEach((cfg, i) => {
        const y = this.heightAt(cfg.x, cfg.z);
        const p = new WeaponPickup(this, { ...cfg, type: types[i] }, y);
        this.pickups.push(p);
      });
    }

    /* ---------------- mission battery ---------------- */
    _buildBattery() {
      const cfg = LAYOUT.battery;
      const y = this.heightAt(cfg.x, cfg.z);
      this.battery = new BatteryNode(this, cfg, y);
    }

    /* ---------------- scatter: sandbags, rocks, crates, barrels ---------------- */
    _buildScatter() {
      const m = this.mats;

      // --- sandbags along trenches ---
      for (const line of LAYOUT.trenches) {
        for (let i = 0; i < line.length - 1; i++) {
          const [ax, az] = line[i], [bx, bz] = line[i + 1];
          const len = Math.hypot(bx - ax, bz - az);
          const steps = Math.max(2, Math.floor(len / 0.62));
          const dx = (bx - ax) / len, dz = (bz - az) / len;
          const nx = dz, nz = -dx;
          for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            const x = ax + dx * len * t, z = az + dz * len * t;
            for (const side of [-1, 1]) {
              const ox = x + nx * side * 2.25, oz = z + nz * side * 2.25;
              const gy = this.heightAt(ox, oz);
              const ang = Math.atan2(dx, dz) + (Math.random() - 0.5) * 0.2;
              this.bagData.push({ x: ox, y: gy + 0.14, z: oz, ang, layer: 0 });
              if (Math.random() < 0.92) {
                this.bagData.push({ x: ox + nx * 0.06 * side, y: gy + 0.38, z: oz + nz * 0.06 * side, ang: ang + 0.07, layer: 1 });
              }
            }
          }
        }
      }
      // bags around bunkers / battery / barricades
      for (const b of this.bunkers) {
        for (let i = 0; i < 12; i++) {
          const lx = -5.7 + i * 0.95;
          const lz = 5.3;
          const w = this._localToWorld(b.cfg, lx, lz);
          const gy = this.heightAt(w.x, w.z);
          this.bagData.push({ x: w.x, y: gy + 0.15, z: w.z, ang: -b.cfg.rot + Math.PI / 2, layer: 0 });
          this.bagData.push({ x: w.x, y: gy + 0.4, z: w.z, ang: -b.cfg.rot + Math.PI / 2 + 0.04, layer: 1 });
        }
      }
      const bat = LAYOUT.battery;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        if (Math.abs(a - Math.PI * 0.5) < 0.4) continue;
        const x = bat.x + Math.cos(a) * 7.2, z = bat.z + Math.sin(a) * 7.2;
        const gy = this.heightAt(x, z);
        this.bagData.push({ x, y: gy + 0.15, z, ang: -a, layer: 0 });
        this.bagData.push({ x, y: gy + 0.4, z, ang: -a - 0.05, layer: 1 });
      }

      // sandbag instanced mesh
      const bagGeo = new T.CapsuleGeometry(0.19, 0.34, 3, 6);
      bagGeo.rotateZ(Math.PI / 2);
      const bagMat = new T.MeshStandardMaterial({ map: U.sandbagTexture(31), color: 0xffffff, roughness: 1, metalness: 0.02 });
      const bagMesh = new T.InstancedMesh(bagGeo, bagMat, this.bagData.length);
      bagMesh.receiveShadow = true;
      bagMesh.castShadow = false;
      const dummy = new T.Object3D();
      const bagColors = [0xb2a383, 0x9c8d6b, 0xc0ad88, 0x8a7c5c];
      for (let i = 0; i < this.bagData.length; i++) {
        const b = this.bagData[i];
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(0, b.ang, (Math.random() - 0.5) * 0.12);
        dummy.scale.set(0.92 + Math.random() * 0.25, 0.9 + Math.random() * 0.2, 0.9 + Math.random() * 0.25);
        dummy.updateMatrix();
        bagMesh.setMatrixAt(i, dummy.matrix);
        const c = new T.Color(bagColors[(Math.random() * bagColors.length) | 0]);
        bagMesh.setColorAt(i, c);
      }
      bagMesh.instanceMatrix.needsUpdate = true;
      if (bagMesh.instanceColor) bagMesh.instanceColor.needsUpdate = true;
      this.group.add(bagMesh);
      this.bagMesh = bagMesh;

      // --- rocks ---
      const rockGeo = new T.DodecahedronGeometry(1, 0);
      const rockMat = new T.MeshStandardMaterial({ color: 0x5b5852, roughness: 0.97, metalness: 0.03, flatShading: true });
      const rng = U.RNG(981);
      const rocks = [];
      for (let i = 0; i < 190; i++) {
        const x = rng.range(-108, 108), z = rng.range(-108, 108);
        if (Math.hypot(x, z) < 10) continue;
        if (this._nearPad(x, z, 8)) continue;
        if (this._nearTrench(x, z, 4.5)) continue;
        if (this._nearBunker(x, z, 10)) continue;
        const s = rng.chance(0.12) ? rng.range(1.6, 3.0) : rng.range(0.25, 1.5);
        rocks.push({ x, z, s, y: this.heightAt(x, z) - s * 0.25, rx: rng.range(0, 3), ry: rng.range(0, 3), rz: rng.range(0, 3) });
      }
      const rockMesh = new T.InstancedMesh(rockGeo, rockMat, rocks.length);
      rockMesh.receiveShadow = true;
      rockMesh.castShadow = false;
      for (let i = 0; i < rocks.length; i++) {
        const r = rocks[i];
        dummy.position.set(r.x, r.y, r.z);
        dummy.rotation.set(r.rx, r.ry, r.rz);
        dummy.scale.set(r.s, r.s * rng.range(0.55, 1.0), r.s);
        dummy.updateMatrix();
        rockMesh.setMatrixAt(i, dummy.matrix);
        if (r.s > 1.7) this._addCollider(r.x - r.s * 0.6, r.x + r.s * 0.6, r.y - 0.5, r.y + r.s, r.z - r.s * 0.6, r.z + r.s * 0.6);
      }
      rockMesh.instanceMatrix.needsUpdate = true;
      this.group.add(rockMesh);
      this.rockMesh = rockMesh;

      // --- barrels ---
      const barrelGeo = new T.CylinderGeometry(0.38, 0.38, 1.1, 12);
      const barrelMat = new T.MeshStandardMaterial({
        map: U.metalTexture(66, '#3a3328', 1), color: 0x9a7d4c, metalness: 0.55, roughness: 0.7,
      });
      const hazardMat = this.mats.hazard;
      LAYOUT.barrels.forEach(([x, z]) => {
        const y = this.heightAt(x, z);
        const g = new T.Group();
        g.position.set(x, y + 0.55, z);
        const body = new T.Mesh(barrelGeo, barrelMat);
        body.castShadow = true;
        g.add(body);
        const band = new T.Mesh(new T.CylinderGeometry(0.4, 0.4, 0.18, 12), hazardMat);
        band.position.y = 0.18;
        g.add(band);
        const top = new T.Mesh(new T.CylinderGeometry(0.36, 0.36, 0.06, 12), this.mats.darkMetal);
        top.position.y = 0.57;
        g.add(top);
        this.group.add(g);
        this.barrels.push({ group: g, pos: new T.Vector3(x, y, z), hp: 30, dead: false });
      });

      // --- crates / barriers / tank traps ---
      const crateMat = new T.MeshStandardMaterial({ map: U.metalTexture(90, '#3d3a2b', 1), color: 0x7d7355, metalness: 0.4, roughness: 0.8 });
      const cratePositions = [
        [-13, -26], [46, 16], [-44, 44], [6, 30], [30, 42], [-36, 18],
        [40, -24], [-58, 34], [22, 50], [56, 12],
      ];
      for (const [x, z] of cratePositions) {
        const y = this.heightAt(x, z);
        const n = 1 + ((Math.random() * 3) | 0);
        for (let i = 0; i < n; i++) {
          const s = 0.8 + Math.random() * 0.5;
          this._box(this.group, crateMat, x + (Math.random() - 0.5) * 1.2, y + s * 0.5 + i * s * 0.8, z + (Math.random() - 0.5) * 1.2, s, s * 0.8, s, Math.random() * 0.5);
        }
        this._addCollider(x - 1.0, x + 1.0, y, y + 2.2, z - 1.0, z + 1.0);
      }

      // HESCO barriers around battery approach
      const hescoMat = new T.MeshStandardMaterial({ map: U.concreteTexture(77), color: 0x918873, roughness: 1 });
      for (let i = 0; i < 4; i++) {
        const x = bat.x - 6.5 - i * 2.6, z = bat.z + 5.6;
        const y = this.heightAt(x, z);
        this._box(this.group, hescoMat, x, y + 0.65, z, 2.4, 1.3, 1.0, (Math.random() - 0.5) * 0.06);
        this._addCollider(x - 1.2, x + 1.2, y, y + 1.35, z - 0.5, z + 0.5);
      }
      // tank traps
      const trapMat = this.mats.darkMetal;
      const trapPos = [[-26, 24], [-22, 28], [36, 8], [42, 36], [-4, 52], [58, 32]];
      for (const [x, z] of trapPos) {
        const y = this.heightAt(x, z);
        const g = new T.Group();
        g.position.set(x, y + 0.7, z);
        for (let i = 0; i < 3; i++) {
          const b = this._box(g, trapMat, 0, 0, 0, 0.18, 2.4, 0.18);
          b.rotation.z = Math.PI / 4 + i * Math.PI / 3;
        }
        this.group.add(g);
      }

      // dead trees / comms masts in valley
      const trunkMat = new T.MeshStandardMaterial({ color: 0x241f1b, roughness: 1 });
      const trunkGeo = new T.CylinderGeometry(0.09, 0.17, 1, 5);
      for (let i = 0; i < 26; i++) {
        const x = -88 + Math.random() * 55, z = -80 + Math.random() * 165;
        if (this._nearTrench(x, z, 2) || this._nearBunker(x, z, 4)) continue;
        const y = this.heightAt(x, z);
        const h = 2.2 + Math.random() * 4.5;
        const t = new T.Mesh(trunkGeo, trunkMat);
        t.position.set(x, y + h / 2, z);
        t.scale.set(0.7 + Math.random() * 0.8, h, 0.7 + Math.random() * 0.8);
        t.rotation.z = (Math.random() - 0.5) * 0.25;
        this.group.add(t);
        for (let b = 0; b < 3; b++) {
          const br = new T.Mesh(trunkGeo, trunkMat);
          br.position.set(x + (Math.random() - 0.5) * 1.4, y + h * (0.5 + Math.random() * 0.4), z + (Math.random() - 0.5) * 1.4);
          br.scale.set(0.25, 1.4, 0.25);
          br.rotation.z = (Math.random() - 0.5) * 1.8;
          br.rotation.x = (Math.random() - 0.5) * 1.2;
          this.group.add(br);
        }
      }

      // corpses / body bags for atmosphere
      const bodyMat = new T.MeshStandardMaterial({ color: 0x30352f, roughness: 0.95 });
      const bodyPos = [[-6, 16], [16, 36], [-30, 4], [50, -8], [-20, 54], [8, -34]];
      for (const [x, z] of bodyPos) {
        const y = this.heightAt(x, z);
        const g = new T.Group();
        g.position.set(x, y + 0.22, z);
        g.rotation.y = Math.random() * 6;
        this._box(g, bodyMat, 0, 0, 0, 1.5, 0.28, 0.5);
        this._sphere(g, bodyMat, -0.85, 0.03, 0, 0.16);
        this.group.add(g);
      }
    }

    _nearPad(x, z, margin) {
      for (const pad of this.pads) {
        if (Math.abs(x - pad.x) < pad.w / 2 + margin && Math.abs(z - pad.z) < pad.d / 2 + margin) return true;
      }
      return false;
    }

    _nearTrench(x, z, margin) {
      for (const line of LAYOUT.trenches) {
        for (let i = 0; i < line.length - 1; i++) {
          if (U.pointSegDist2D(x, z, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]) < margin) return true;
        }
      }
      return false;
    }

    _nearBunker(x, z, margin) {
      for (const b of LAYOUT.bunkers) {
        if (Math.hypot(x - b.x, z - b.z) < 10 + margin) return true;
      }
      return false;
    }

    /* ---------------- atmosphere ---------------- */
    _buildAtmosphere() {
      const m = this.mats;
      // floodlights near battery / bunker / airship
      const floodPositions = [
        { x: LAYOUT.battery.x - 9, z: LAYOUT.battery.z - 5, yaw: -0.6 },
        { x: 52, z: -36, yaw: -2.4 },
      ];
      for (const f of floodPositions) {
        const y = this.heightAt(f.x, f.z);
        const g = new T.Group();
        g.position.set(f.x, y, f.z);
        g.rotation.y = f.yaw;
        this._cyl(g, m.darkMetal, 0, 3.2, 0, 0.12, 6.4);
        this._box(g, m.darkMetal, 0, 6.2, 0, 0.9, 0.35, 1.5);
        this._box(g, m.cyan, 0, 6.0, 0, 0.8, 0.08, 1.35);
        const spot = new T.SpotLight(0xcfe6ff, 420, 70, 0.52, 0.6, 2);
        spot.position.set(0, 6.0, 0);
        spot.target.position.set(-6, 0, -14);
        g.add(spot);
        g.add(spot.target);
        const lampGlow = U.makeSprite(U.glowTexture(64), 0xbdeaff, 0.45);
        lampGlow.position.set(0, 6.1, -0.1);
        lampGlow.scale.setScalar(2.2);
        g.add(lampGlow);
        this.group.add(g);
      }

      // horizon fires / distant flashes
      const rng = U.RNG(333);
      const glowTex = U.glowTexture(128);
      for (let i = 0; i < 9; i++) {
        const a = rng.range(0, Math.PI * 2);
        const r = rng.range(150, 205);
        const sp = U.makeSprite(glowTex, rng.chance(0.7) ? 0xff6a30 : 0x5f9bff, rng.range(0.05, 0.16));
        sp.position.set(Math.cos(a) * r, rng.range(3, 22), Math.sin(a) * r);
        sp.scale.setScalar(rng.range(16, 45));
        sp.material.depthTest = true;
        this.scene.add(sp);
        this.horizonSprites.push({ sprite: sp, base: sp.material.opacity, phase: rng.range(0, 10) });
      }

      // low drifting fog sprites
      for (let i = 0; i < 14; i++) {
        const a = rng.range(0, Math.PI * 2);
        const r = rng.range(10, 95);
        const sp = U.makeSprite(U.smokeTexture(9), 0x6a7c90, rng.range(0.02, 0.06));
        sp.material.blending = T.NormalBlending;
        sp.position.set(Math.cos(a) * r, rng.range(1.5, 4.5), Math.sin(a) * r);
        sp.scale.set(rng.range(25, 60), rng.range(10, 22), 1);
        this.scene.add(sp);
        this.fogSprites.push({ sprite: sp, drift: rng.range(0.1, 0.4), phase: rng.range(0, 10) });
      }

      // distant patrol ships
      for (let i = 0; i < 2; i++) {
        const g = new T.Group();
        const mat = new T.MeshStandardMaterial({ color: 0x1a2028, metalness: 0.8, roughness: 0.5 });
        const body = new T.Mesh(this.unitGeo.box, mat);
        body.scale.set(7, 1.2, 2.2);
        g.add(body);
        this._box(g, this.mats.redGlow, -3, 0.4, 0, 0.2, 0.2, 0.2);
        this._box(g, this.mats.cyan, 3.4, 0.2, 0, 0.6, 0.08, 0.6);
        const start = i ? 100 : -40;
        g.position.set(start, 85 + i * 20, -140 + i * 90);
        g.rotation.y = i ? 0.1 : 2.8;
        this.scene.add(g);
        this.airships.push({ group: g, speed: (i ? -1 : 1) * (3 + i), startX: start, z: g.position.z, y: g.position.y });
      }

      // lingering smoke over craters
      if (this.game.fx) {
        this.game.fx.addFire(new T.Vector3(2, this.heightAt(2, 9) + 0.2, 9), 0.7);
        this.game.fx.addSmokeColumn(new T.Vector3(-30, this.heightAt(-30, 6) + 0.4, 6), 0.6, 0x2a2b28);
      }
    }

    /* ---------------- runtime helpers ---------------- */
    getOpenSpawn(minDistFromMech = 22) {
      const mech = this.game.mech;
      const candidates = this.spawnPoints.filter((p) => {
        if (p.bunker !== undefined) return false;
        if (this.pointBlocked(p.x, p.z, this.heightAt(p.x, p.z) + 0.6, 0.7)) return false;
        if (mech && Math.hypot(p.x - mech.pos.x, p.z - mech.pos.z) < minDistFromMech) return false;
        return true;
      });
      if (!candidates.length) return this.spawnPoints[0];
      return candidates[(Math.random() * candidates.length) | 0];
    }

    getMechSpawn(minDistFromPlayer = 35) {
      const player = this.game.player;
      const candidates = this.mechSpawns.filter((p) => {
        if (player && player.alive && Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < minDistFromPlayer) return false;
        return true;
      });
      if (!candidates.length) return this.mechSpawns[0];
      return candidates[(Math.random() * candidates.length) | 0];
    }

    nearestBunker(pos) {
      let best = this.bunkers[0], bd = 1e9;
      for (const b of this.bunkers) {
        const d = Math.hypot(b.cfg.x - pos.x, b.cfg.z - pos.z);
        if (d < bd) { bd = d; best = b; }
      }
      return best;
    }

    explodeBarrel(barrel) {
      if (!barrel || barrel.dead) return;
      barrel.dead = true;
      barrel.group.visible = false;
      const pos = barrel.pos.clone();
      this.game.fx.explosion(pos, 1.05, {
        damage: 55, radius: 6.2, source: 'world', color: 0xffaa55,
      });
      // chain
      for (const b of this.barrels) {
        if (b.dead || b === barrel) continue;
        const d = b.pos.distanceTo(pos);
        if (d < 6 && Math.random() < 0.8) {
          setTimeout(() => this.explodeBarrel(b), 120 + Math.random() * 180);
        }
      }
    }

    update(dt) {
      this.time += dt;
      const game = this.game;
      const focus = (game.player && game.player.alive ? game.player.pos : null) || (game.mech ? game.mech.pos : { x: 0, y: 0, z: 0 });

      // sun shadow follows player
      if (this.sun) {
        this.sun.position.set(focus.x + this.sunDir.x * 90, focus.y + this.sunDir.y * 90, focus.z + this.sunDir.z * 90);
        this.sun.target.position.set(focus.x, focus.y, focus.z);
        this.sun.target.updateMatrixWorld();
      }
      if (this.skyMat) this.skyMat.uniforms.uTime.value = this.time;

      // turrets / pickups / battery
      for (const t of this.turrets) t.update(dt);
      for (const p of this.pickups) p.update(dt);
      if (this.battery) this.battery.update(dt);

      // horizon flash
      this.ambientTimer -= dt;
      if (this.ambientTimer <= 0) {
        const h = this.horizonSprites[(Math.random() * this.horizonSprites.length) | 0];
        if (h) {
          h.flash = 0.35;
          h.sprite.material.opacity = 0.4;
        }
        this.ambientTimer = 3 + Math.random() * 6;
        if (game.audio) {
          const a = Math.random() * Math.PI * 2;
          game.audio.explosion({ x: focus.x + Math.cos(a) * 150, y: 0, z: focus.z + Math.sin(a) * 150 }, 1.1, true);
        }
      }
      for (const h of this.horizonSprites) {
        if (h.flash > 0) {
          h.flash -= dt;
          h.sprite.material.opacity = h.base + h.flash * 0.8;
        } else {
          h.sprite.material.opacity = h.base * (0.6 + 0.4 * Math.sin(this.time * 0.8 + h.phase));
        }
      }

      // fog drift
      for (const f of this.fogSprites) {
        f.sprite.position.x += f.drift * dt;
        f.sprite.position.z += f.drift * 0.4 * dt;
        if (f.sprite.position.x > 110) f.sprite.position.x = -110;
        if (f.sprite.position.z > 110) f.sprite.position.z = -110;
        f.sprite.material.opacity = 0.03 + 0.02 * (0.5 + 0.5 * Math.sin(this.time * 0.2 + f.phase));
      }

      // patrol ships
      for (const s of this.airships) {
        s.group.position.x += s.speed * dt;
        if (s.group.position.x > 260) s.group.position.x = -260;
        if (s.group.position.x < -260) s.group.position.x = 260;
      }

      // planet drift
      if (this.planet) this.planet.rotation.y += dt * 0.002;
    }
  }

  /* ============================================================
     TURRET
     ============================================================ */
  class Turret {
    constructor(world, cfg, y) {
      this.world = world;
      this.cfg = cfg;
      this.type = cfg.type;
      this.y = y;
      this.pos = new T.Vector3(cfg.x, y, cfg.z);
      this.hp = 520;
      this.maxHp = 520;
      this.ammo = cfg.type === 'mg' ? 420 : 60;
      this.maxAmmo = this.ammo;
      this.heat = 0;
      this.alive = true;
      this.mounted = false;
      this.yaw = Math.random() * Math.PI * 2;
      this.pitch = -0.05;
      this.cooldown = 0;
      this.disabledTimer = 0;
      this.build();
    }

    build() {
      const m = this.world.mats;
      const g = new T.Group();
      g.position.copy(this.pos);
      const base = new T.Group();
      g.add(base);
      const baseMat = m.darkMetal;
      const baseMesh = new T.Mesh(this.world.unitGeo.cyl, baseMat);
      baseMesh.position.y = 0.24;
      baseMesh.scale.set(1.35, 0.48, 1.35);
      baseMesh.castShadow = true;
      baseMesh.receiveShadow = true;
      base.add(baseMesh);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const leg = new T.Mesh(this.world.unitGeo.box, baseMat);
        leg.position.set(Math.cos(a) * 1.05, 0.18, Math.sin(a) * 1.05);
        leg.rotation.y = -a;
        leg.rotation.z = 0.2;
        leg.scale.set(0.28, 0.55, 1.4);
        base.add(leg);
      }
      this._box = (parent, mat, x, y, z, w, h, d, ry = 0) => {
        const mesh = new T.Mesh(this.world.unitGeo.box, mat);
        mesh.position.set(x, y, z);
        mesh.scale.set(w, h, d);
        mesh.rotation.y = ry;
        mesh.castShadow = true;
        parent.add(mesh);
        return mesh;
      };
      // mast
      const mast = new T.Mesh(this.world.unitGeo.cyl, m.metal);
      mast.position.y = 0.65;
      mast.scale.set(0.34, 0.5, 0.34);
      base.add(mast);
      // rotating head
      this.head = new T.Group();
      this.head.position.y = 1.06;
      g.add(this.head);
      const hm = this.type === 'mg' ? m.darkMetal : m.metal;
      this._box(this.head, hm, 0, 0, 0.1, 0.85, 0.55, 1.1);
      this._box(this.head, m.darkMetal, 0, 0.22, 0.45, 0.7, 0.22, 0.7, 0);
      // shield
      const shield = this._box(this.head, m.concreteDark, 0, 0.1, 0.85, 1.6, 0.9, 0.14, 0);
      shield.rotation.x = -0.18;
      this._box(this.head, m.cyan, 0, 0.4, 0.1, 1.15, 0.04, 0.04);
      this._box(this.head, m.cyan, 0, -0.2, 0.1, 0.8, 0.03, 0.03);
      // sensor mast
      const sensorMast = new T.Mesh(this.world.unitGeo.cyl, m.metal);
      sensorMast.position.set(0.55, 0.45, 0.2);
      sensorMast.scale.set(0.025, 0.9, 0.025);
      this.head.add(sensorMast);
      const sensorTip = new T.Mesh(this.world.unitGeo.sphere, m.cyan);
      sensorTip.position.set(0.55, 0.92, 0.2);
      sensorTip.scale.setScalar(0.06);
      this.head.add(sensorTip);
      // barrel(s)
      if (this.type === 'mg') {
        this.barrelL = new T.Mesh(this.world.unitGeo.cyl, m.metal);
        this.barrelL.position.set(-0.16, 0.04, -1.4);
        this.barrelL.rotation.x = Math.PI / 2;
        this.barrelL.scale.set(0.05, 2.2, 0.05);
        this.barrelL.castShadow = true;
        this.head.add(this.barrelL);
        this.barrelR = this.barrelL.clone();
        this.barrelR.position.x = 0.16;
        this.head.add(this.barrelR);
        this._box(this.head, m.darkMetal, 0, -0.1, -0.3, 0.5, 0.3, 0.8);
        this._cyl = new T.Mesh(this.world.unitGeo.cyl, m.rust);
        this._cyl.position.set(0.65, 0, 0.35);
        this._cyl.rotation.z = Math.PI / 2;
        this._cyl.scale.set(0.25, 0.7, 0.25);
        this.head.add(this._cyl);
      } else {
        const barrel = new T.Mesh(this.world.unitGeo.cyl, m.metal);
        barrel.position.set(0, 0.06, -1.7);
        barrel.rotation.x = Math.PI / 2;
        barrel.scale.set(0.1, 2.9, 0.1);
        barrel.castShadow = true;
        this.head.add(barrel);
        this.barrel = barrel;
        // muzzle brake
        for (let i = 0; i < 3; i++) {
          const ring = new T.Mesh(this.world.unitGeo.torus, m.darkMetal);
          ring.position.set(0, 0.06, -2.9 - i * 0.12);
          ring.rotation.y = Math.PI / 2;
          ring.scale.setScalar(0.14);
          this.head.add(ring);
        }
        this._box(this.head, m.rust, -0.55, -0.1, 0.1, 0.35, 0.7, 1.4);
      }
      // seat and screen
      const seat = this._box(base, m.rust, 0, 0.72, 1.05, 0.75, 0.16, 0.75);
      this._box(base, m.darkMetal, 0, 1.1, 1.35, 0.75, 0.8, 0.16);
      this._box(base, m.cyan, 0, 1.28, 1.27, 0.5, 0.22, 0.02);
      this.muzzle = new T.Object3D();
      this.muzzle.position.set(0, 0.05, this.type === 'mg' ? -2.2 : -2.85);
      this.head.add(this.muzzle);
      // visible deployment beacon ring and holo label
      const beaconRing = new T.Mesh(
        new T.TorusGeometry(1.35, 0.035, 4, 32),
        new T.MeshBasicMaterial({ color: 0x6ff2ff, transparent: true, opacity: 0.5, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false })
      );
      beaconRing.rotation.x = -Math.PI / 2;
      beaconRing.position.y = 0.52;
      base.add(beaconRing);
      this.beaconRing = beaconRing;
      const labelCanvas = document.createElement('canvas');
      labelCanvas.width = 256; labelCanvas.height = 96;
      const lc = labelCanvas.getContext('2d');
      lc.clearRect(0, 0, 256, 96);
      lc.fillStyle = 'rgba(5,15,20,.72)';
      lc.fillRect(4, 4, 248, 88);
      lc.strokeStyle = 'rgba(126,240,255,.6)'; lc.strokeRect(5.5, 5.5, 245, 85);
      lc.fillStyle = 'rgba(126,240,255,.95)'; lc.font = '600 28px Consolas, monospace';
      lc.fillText(this.type === 'mg' ? 'M-9  MG' : 'A-7  FLAK', 22, 44);
      lc.fillStyle = 'rgba(255,180,92,.9)'; lc.font = '15px Consolas, monospace';
      lc.fillText('E  //  MOUNT', 22, 72);
      const labelTex = U.canvasTexture(labelCanvas, { srgb: true });
      const label = new T.Sprite(new T.SpriteMaterial({
        map: labelTex, transparent: true, opacity: 0.85, depthWrite: false, depthTest: true, toneMapped: false,
      }));
      label.position.set(0, 2.9, 0);
      label.scale.set(1.5, 0.56, 1);
      g.add(label);
      this.holoLabel = label;
      this.group = g;
      this.world.group.add(g);
      this.world._addCollider(this.pos.x - 1.35, this.pos.x + 1.35, this.y, this.y + 1.5, this.pos.z - 1.35, this.pos.z + 1.35);
      this.baseYaw = Math.atan2(this.cfg.x, this.cfg.z);
    }

    update(dt) {
      this.cooldown = Math.max(0, this.cooldown - dt);
      this.heat = Math.max(0, this.heat - dt * 0.7);
      if (!this.alive) {
        this.disabledTimer -= dt;
        if (this.disabledTimer <= 0) this.repair();
        return;
      }
      if (!this.mounted) {
        // idle scan
        const targetYaw = this.baseYaw + Math.sin(this.world.time * 0.25 + this.cfg.x) * 0.55;
        this.yaw = U.dampAngle(this.yaw, targetYaw, 2, dt);
        this.pitch = U.damp(this.pitch, -0.02 + Math.sin(this.world.time * 0.3) * 0.04, 2, dt);
      }
      this.head.rotation.y = this.yaw;
      this.head.rotation.x = this.pitch;
      if (this.beaconRing) this.beaconRing.material.opacity = 0.3 + 0.18 * Math.sin(this.world.time * 2.2 + this.cfg.x);
      if (this.holoLabel) this.holoLabel.material.opacity = 0.65 + 0.15 * Math.sin(this.world.time * 1.6);
      // barrel recoil
      if (this.recoil > 0) {
        this.recoil = Math.max(0, this.recoil - dt * 6);
        const off = Math.sin(this.recoil * Math.PI) * 0.12;
        if (this.barrel) this.barrel.position.z = -1.7 + off;
        if (this.barrelL) { this.barrelL.position.z = -1.4 + off; this.barrelR.position.z = -1.4 + off; }
      }
    }

    muzzleWorld() {
      return this.muzzle.getWorldPosition(new T.Vector3());
    }

    fire() {
      this.recoil = 1;
    }

    damage(amount) {
      if (!this.alive) return;
      this.hp -= amount;
      if (this.hp <= 0) this.destroy();
    }

    destroy() {
      if (!this.alive) return;
      this.alive = false;
      this.mounted = false;
      this.disabledTimer = 45;
      this.group.rotation.z = 0.28;
      if (this.holoLabel) this.holoLabel.visible = false;
      if (this.beaconRing) this.beaconRing.material.opacity = 0.05;
      const p = this.pos.clone();
      p.y += 1;
      this.world.game.fx.explosion(p, 0.8, { silent: false });
      this.world.game.fx.addSmokeColumn(p, 0.7, 0x242424);
      if (this.world.game.audio) this.world.game.audio.explosion(p, 0.8);
    }

    repair() {
      this.alive = true;
      this.hp = this.maxHp;
      this.ammo = this.maxAmmo;
      this.group.rotation.z = 0;
      if (this.holoLabel) this.holoLabel.visible = true;
      if (this.beaconRing) this.beaconRing.visible = true;
    }
  }

  /* ============================================================
     WEAPON PICKUP
     ============================================================ */
  class WeaponPickup {
    constructor(world, cfg, y) {
      this.world = world;
      this.type = cfg.type;
      this.pos = new T.Vector3(cfg.x, y, cfg.z);
      this.taken = false;
      this.phase = Math.random() * Math.PI * 2;
      this.group = new T.Group();
      this.group.position.set(cfg.x, y, cfg.z);
      this.crate = new T.Mesh(world.unitGeo.box, world.mats.darkMetal);
      this.crate.position.y = 0.32;
      this.crate.scale.set(1.1, 0.65, 0.8);
      this.crate.castShadow = true;
      this.crate.receiveShadow = true;
      this.group.add(this.crate);
      this.ring = new T.Mesh(
        new T.RingGeometry(0.75, 0.82, 32),
        new T.MeshBasicMaterial({ color: 0xffb45c, transparent: true, opacity: 0.6, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false })
      );
      this.ring.rotation.x = -Math.PI / 2;
      this.ring.position.y = 0.68;
      this.group.add(this.ring);
      this.beam = new T.Mesh(
        new T.CylinderGeometry(0.045, 0.11, 3.2, 8, 1, true),
        new T.MeshBasicMaterial({ color: 0xffb45c, transparent: true, opacity: 0.2, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false })
      );
      this.beam.position.y = 2.2;
      this.group.add(this.beam);
      this.gun = new T.Group();
      this.gun.position.y = 1.15;
      if (RD.buildGunModel) {
        const model = RD.buildGunModel(this.type, false);
        model.scale.setScalar(1.15);
        this.gun.add(model);
      } else {
        const b = new T.Mesh(world.unitGeo.box, world.mats.metal);
        b.scale.set(0.14, 0.16, 1.2);
        this.gun.add(b);
      }
      this.group.add(this.gun);
      this.glow = U.makeSprite(U.glowTexture(64), 0xffb45c, 0.7);
      this.glow.position.y = 1.15;
      this.glow.scale.setScalar(2.2);
      this.group.add(this.glow);
      this.world.group.add(this.group);
      this.label = this.type;
    }

    update(dt) {
      if (this.taken) {
        this.respawnTimer = (this.respawnTimer || 0) - dt;
        if (this.respawnTimer <= 0) this.respawn();
        return;
      }
      this.phase += dt;
      this.gun.position.y = 1.15 + Math.sin(this.phase * 1.8) * 0.1;
      this.gun.rotation.y += dt * 0.9;
      this.ring.material.opacity = 0.4 + 0.25 * Math.sin(this.phase * 2.2);
      this.beam.material.opacity = 0.14 + 0.07 * Math.sin(this.phase * 1.4);
    }

    take() {
      this.taken = true;
      this.respawnTimer = 55;
      this.group.visible = false;
    }

    respawn() {
      this.taken = false;
      this.phase = 0;
      this.group.visible = true;
      if (this.world.game.fx) {
        const g = this.world.game;
        g.fx.ring({ x: this.pos.x, y: this.pos.y + 0.6, z: this.pos.z }, 0.3, 2.4, 0xffb45c, 0.6, 0.5);
      }
    }
  }

  /* ============================================================
     MISSION BATTERY NODE
     ============================================================ */
  class BatteryNode {
    constructor(world, cfg, y) {
      this.world = world;
      this.cfg = cfg;
      this.pos = new T.Vector3(cfg.x, y, cfg.z);
      this.hp = 1000;
      this.maxHp = 1000;
      this.state = 'idle';
      this.shieldHit = 0;
      this.group = new T.Group();
      this.group.position.copy(this.pos);
      this.time = 0;
      const m = world.mats;
      const g = this.group;

      // platform
      const base = new T.Mesh(world.unitGeo.box, m.darkMetal);
      base.position.y = 0.2;
      base.scale.set(5.6, 0.4, 4.6);
      base.receiveShadow = true;
      base.castShadow = true;
      g.add(base);
      const trim = new T.Mesh(world.unitGeo.box, m.hazard);
      trim.position.set(0, 0.42, 2.05);
      trim.scale.set(5.2, 0.08, 0.4);
      g.add(trim);
      // frame
      for (const sx of [-2.2, 2.2]) {
        for (const sz of [-1.5, 1.5]) {
          const post = new T.Mesh(world.unitGeo.box, m.metal);
          post.position.set(sx, 1.7, sz);
          post.scale.set(0.18, 3.0, 0.18);
          post.castShadow = true;
          g.add(post);
        }
      }
      const top = new T.Mesh(world.unitGeo.box, m.darkMetal);
      top.position.set(0, 3.2, 0);
      top.scale.set(5.0, 0.22, 3.6);
      g.add(top);
      // cells
      this.cells = [];
      const cellPositions = [
        [-1.1, -0.7], [1.1, -0.7], [-1.1, 0.7], [1.1, 0.7],
      ];
      cellPositions.forEach(([x, z], i) => {
        const cell = new T.Group();
        cell.position.set(x, 1.8, z);
        const body = new T.Mesh(world.unitGeo.cyl, m.darkMetal);
        body.scale.set(0.42, 2.4, 0.42);
        body.castShadow = true;
        cell.add(body);
        const glowMat = new T.MeshStandardMaterial({
          color: 0x031417, emissive: 0x5feaff, emissiveIntensity: 2.0, roughness: 0.3,
        });
        const glow = new T.Mesh(world.unitGeo.cyl, glowMat);
        glow.scale.set(0.46, 1.5, 0.46);
        cell.add(glow);
        for (let r = 0; r < 3; r++) {
          const ring = new T.Mesh(world.unitGeo.torus, m.metal);
          ring.position.y = -1.0 + r * 1.0;
          ring.rotation.x = Math.PI / 2;
          ring.scale.setScalar(0.5);
          cell.add(ring);
        }
        g.add(cell);
        this.cells.push({ group: cell, mat: glowMat, index: i });
        // top emitter
        const emitter = new T.Mesh(world.unitGeo.cyl, m.cyan);
        emitter.position.set(x, 3.35, z);
        emitter.scale.set(0.2, 0.18, 0.2);
        g.add(emitter);
      });
      // central core
      const coreMat = new T.MeshStandardMaterial({ color: 0x04181c, emissive: 0x7ffcff, emissiveIntensity: 2.6, roughness: 0.25 });
      const core = new T.Mesh(world.unitGeo.cyl, coreMat);
      core.position.y = 1.9;
      core.scale.set(0.3, 2.7, 0.3);
      g.add(core);
      this.coreMat = coreMat;
      // panel
      this.panel = new T.Group();
      this.panel.position.set(0, 1.3, 2.4);
      this.panel.rotation.x = -0.28;
      const panelBody = new T.Mesh(world.unitGeo.box, m.darkMetal);
      panelBody.scale.set(1.7, 1.0, 0.14);
      this.panel.add(panelBody);
      const screen = new T.Mesh(world.unitGeo.plane, m.screen);
      screen.position.z = 0.08;
      screen.scale.set(1.4, 0.75, 1);
      this.panel.add(screen);
      this.screen = screen;
      g.add(this.panel);
      this.panelWorld = this.panel.getWorldPosition(new T.Vector3());
      // beacon column
      const beamMat = new T.MeshBasicMaterial({
        color: 0x6ff2ff, transparent: true, opacity: 0.06, side: T.DoubleSide,
        blending: T.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      this.beam = new T.Mesh(new T.CylinderGeometry(0.28, 0.8, 24, 16, 1, true), beamMat);
      this.beam.position.y = 14;
      g.add(this.beam);
      // shield
      this.shieldMat = new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        blending: T.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0 },
          uHit: { value: 0 },
          uColor: { value: new T.Color(0x66eaff) },
        },
        vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
          void main(){
            vN = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vV = normalize(-mv.xyz);
            vP = position;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `precision highp float;
          varying vec3 vN; varying vec3 vV; varying vec3 vP;
          uniform float uTime, uOpacity, uHit; uniform vec3 uColor;
          void main(){
            float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
            float bands = 0.55 + 0.45 * sin(vP.y * 8.0 - uTime * 3.0);
            float grid = step(0.972, fract(vP.y * 3.0)) * 0.4;
            float a = (fres * 0.3 + 0.012 + grid * fres * 0.5) * uOpacity;
            a += uHit * fres * 0.55;
            gl_FragColor = vec4(uColor * (0.55 + bands * 0.3), a);
          }`,
      });
      this.shield = new T.Mesh(new T.SphereGeometry(3.8, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.55), this.shieldMat);
      this.shield.position.y = 0.1;
      this.shield.visible = false;
      g.add(this.shield);
      // lights
      const pl = new T.PointLight(0x66eaff, 9, 10, 2);
      pl.position.set(0, 2.2, 0);
      g.add(pl);
      this.light = pl;
      world.group.add(g);
      world._addCollider(cfg.x - 2.9, cfg.x + 2.9, y, y + 3.4, cfg.z - 2.4, cfg.z + 2.4);
    }

    update(dt) {
      this.time += dt;
      this.shieldHit = Math.max(0, this.shieldHit - dt * 2.2);
      this.screen.material.emissiveIntensity = 0.9 + Math.sin(this.time * 2.2) * 0.25;
      this.cells.forEach((c, i) => {
        const pulse = 0.75 + 0.3 * Math.sin(this.time * 2 + i * 1.7);
        const dmg = this.state === 'active' ? clamp(this.hp / this.maxHp, 0.15, 1) : 1;
        c.mat.emissiveIntensity = 0.35 + pulse * 0.5 * dmg;
      });
      this.coreMat.emissiveIntensity = 0.8 + Math.sin(this.time * 2.4) * 0.25;
      this.beam.material.opacity = (this.state === 'active' ? 0.045 : 0.016) + 0.008 * Math.sin(this.time * 1.6);
      this.beam.rotation.y += dt * 0.2;
      if (this.shield.visible) {
        this.shieldMat.uniforms.uTime.value = this.time;
        this.shieldMat.uniforms.uHit.value = this.shieldHit;
        this.shieldMat.uniforms.uOpacity.value = U.damp(this.shieldMat.uniforms.uOpacity.value, this.state === 'active' ? 0.55 : 0, 3, dt);
        if (this.state !== 'active' && this.shieldMat.uniforms.uOpacity.value < 0.01) this.shield.visible = false;
      }
      if (this.state === 'destroyed') {
        this.light.intensity = 0.5;
      }
    }

    setActive(active) {
      if (active) {
        this.state = 'active';
        this.hp = this.maxHp;
        this.shield.visible = true;
        this.shieldMat.uniforms.uOpacity.value = 0.01;
        this.light.intensity = 14;
      } else {
        if (this.state === 'active') this.state = 'idle';
        this.shieldMat.uniforms.uOpacity.value = 0.55;
      }
    }

    damage(amount, point) {
      if (this.state !== 'active') return;
      this.hp = Math.max(0, this.hp - amount);
      this.shieldHit = 1;
      const g = this.world.game;
      if (g.fx) {
        g.fx.sparkBurst(point || this.pos.clone().setY(this.pos.y + 1.5), 10, 7, 0x7ffcff, 0.08);
        g.fx.shake(0.08);
      }
      if (g.audio && Math.random() < 0.5) g.audio.impact('metal', point || this.pos);
    }

    explode() {
      this.state = 'destroyed';
      this.shield.visible = true;
      const g = this.world.game;
      const pos = this.pos.clone();
      pos.y += 1.5;
      if (g.fx) {
        g.fx.explosion(pos, 2.4, { silent: true });
        g.fx.addSmokeColumn(pos, 1.2, 0x222222);
        g.fx.addFire(pos, 0.8);
      }
      if (g.audio) g.audio.explosion(pos, 2.2);
      this.cells.forEach((c) => { c.mat.emissiveIntensity = 0.08; });
      this.coreMat.emissiveIntensity = 0.05;
      this.light.intensity = 0;
      this.beam.material.opacity = 0.01;
    }

    repair() {
      this.state = 'idle';
      this.hp = this.maxHp;
      this.shield.visible = false;
      this.shieldMat.uniforms.uOpacity.value = 0;
      this.cells.forEach((c) => { c.mat.emissiveIntensity = 2; });
      this.coreMat.emissiveIntensity = 2;
      this.light.intensity = 18;
    }

    getPanelPos() {
      return new T.Vector3(this.cfg.x, this.pos.y + 1.3, this.cfg.z + 2.6);
    }
  }

  RD.World = World;
  RD.Turret = Turret;
  RD.WeaponPickup = WeaponPickup;
  RD.BatteryNode = BatteryNode;
  RD.WORLD_LAYOUT = LAYOUT;
})();
