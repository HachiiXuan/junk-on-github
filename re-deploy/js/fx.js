/* ============================================================
   RE-DEPLOY / fx.js
   Post-processing, particles, tracers, explosions, projectiles,
   decals, camera shake and ground rings
   ============================================================ */
(function () {
  'use strict';
  const RD = (window.RD = window.RD || {});
  const U = RD.u;
  const T = THREE;
  const clamp = U.clamp, lerp = U.lerp;

  /* ============================================================
     POST FX : HDR pipeline, bloom, ACES, grade, vignette
     ============================================================ */
  class PostFX {
    constructor(renderer, scene, camera) {
      this.renderer = renderer;
      this.scene = scene;
      this.camera = camera;
      this.enabled = !!(renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float'));
      this.time = 0;
      this.exposure = 1.5;
      this.bloomStrength = 0.78;
      this.quality = 1;
      this.width = 1;
      this.height = 1;
      if (!this.enabled) {
        console.warn('[postfx] HDR render targets unavailable, falling back to direct render');
        return;
      }
      this.sceneRT = new T.WebGLRenderTarget(1, 1, {
        type: T.HalfFloatType,
        format: T.RGBAFormat,
        minFilter: T.LinearFilter,
        magFilter: T.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        samples: 4,
      });
      this.sceneRT.texture.colorSpace = T.LinearSRGBColorSpace;
      this.brightRT = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false, stencilBuffer: false });
      this.brightRT.texture.colorSpace = T.LinearSRGBColorSpace;
      this.blurA = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false, stencilBuffer: false });
      this.blurA.texture.colorSpace = T.LinearSRGBColorSpace;
      this.blurB = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false, stencilBuffer: false });
      this.blurB.texture.colorSpace = T.LinearSRGBColorSpace;

      this.quadScene = new T.Scene();
      this.quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      this.quad = new T.Mesh(new T.PlaneGeometry(2, 2));
      this.quad.frustumCulled = false;
      this.quadScene.add(this.quad);

      this.brightMat = new T.ShaderMaterial({
        uniforms: {
          tDiffuse: { value: null },
          uThreshold: { value: 1.2 },
          uKnee: { value: 0.9 },
        },
        vertexShader: `varying vec2 vUv;
          void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: `precision highp float;
          varying vec2 vUv;
          uniform sampler2D tDiffuse;
          uniform float uThreshold, uKnee;
          void main(){
            vec3 c = texture2D(tDiffuse, vUv).rgb;
            float l = max(max(c.r, c.g), c.b);
            float f = smoothstep(uThreshold, uThreshold + uKnee, l);
            gl_FragColor = vec4(c * f, 1.0);
          }`,
        depthTest: false,
        depthWrite: false,
      });

      this.blurMat = new T.ShaderMaterial({
        uniforms: {
          tDiffuse: { value: null },
          uDirection: { value: new T.Vector2(1, 0) },
          uTexel: { value: new T.Vector2(1, 1) },
        },
        vertexShader: `varying vec2 vUv;
          void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: `precision highp float;
          varying vec2 vUv;
          uniform sampler2D tDiffuse;
          uniform vec2 uDirection;
          uniform vec2 uTexel;
          void main(){
            vec2 o = uDirection * uTexel;
            vec3 c = texture2D(tDiffuse, vUv).rgb * 0.227027;
            c += (texture2D(tDiffuse, vUv + o * 1.3846).rgb + texture2D(tDiffuse, vUv - o * 1.3846).rgb) * 0.316216;
            c += (texture2D(tDiffuse, vUv + o * 3.2308).rgb + texture2D(tDiffuse, vUv - o * 3.2308).rgb) * 0.070270;
            gl_FragColor = vec4(c, 1.0);
          }`,
        depthTest: false,
        depthWrite: false,
      });

      this.compMat = new T.ShaderMaterial({
        uniforms: {
          tScene: { value: null },
          tBloom: { value: null },
          uTime: { value: 0 },
          uExposure: { value: this.exposure },
          uBloom: { value: this.bloomStrength },
          uDamage: { value: 0 },
        },
        vertexShader: `varying vec2 vUv;
          void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: `precision highp float;
          varying vec2 vUv;
          uniform sampler2D tScene, tBloom;
          uniform float uTime, uExposure, uBloom, uDamage;

          vec3 aces(vec3 x){
            const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
            return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
          }
          vec3 toSRGB(vec3 c){
            vec3 lo = c * 12.92;
            vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
            return mix(hi, lo, step(c, vec3(0.0031308)));
          }
          float hash(vec2 p){
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }
          void main(){
            vec2 uv = vUv;
            vec2 d = uv - 0.5;
            float r2 = dot(d, d);
            vec2 ca = d * r2 * 0.014;
            vec3 base;
            base.r = texture2D(tScene, uv + ca).r;
            base.g = texture2D(tScene, uv).g;
            base.b = texture2D(tScene, uv - ca).b;

            vec3 bloom = texture2D(tBloom, uv).rgb;
            vec3 col = base + bloom * uBloom;

            // cool shadows, warm highlights
            float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
            col = mix(col * vec3(0.94, 0.99, 1.07), col * vec3(1.04, 1.005, 0.96), smoothstep(0.05, 0.9, lum));
            col *= uExposure;
            col = aces(col);
            col = col * 1.01 + 0.006;
            float lum2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
            col = mix(vec3(lum2), col, 1.06);

            // damage edge tint
            float edge = smoothstep(0.28, 0.72, length(d));
            col = mix(col, vec3(0.34, 0.015, 0.02) + col * 0.4, uDamage * edge * 0.75);

            float vig = 1.0 - smoothstep(0.28, 0.95, length(d) * 1.16);
            col *= mix(0.74, 1.0, vig);

            float n = hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 143.17) - 0.5;
            col += n * 0.007;
            col *= 1.0 - 0.014 * step(0.5, fract(uv.y * 720.0));

            col = toSRGB(clamp(col, 0.0, 1.0));
            gl_FragColor = vec4(col, 1.0);
          }`,
        depthTest: false,
        depthWrite: false,
      });

      this.setSize();
    }

    setSize() {
      if (!this.enabled) return;
      const size = this.renderer.getDrawingBufferSize(new T.Vector2());
      this.width = Math.max(2, size.x);
      this.height = Math.max(2, size.y);
      this.sceneRT.setSize(this.width, this.height);
      const q = this.quality;
      const bw = Math.max(2, Math.floor(this.width * 0.5 * q));
      const bh = Math.max(2, Math.floor(this.height * 0.5 * q));
      this.brightRT.setSize(bw, bh);
      this.blurA.setSize(bw, bh);
      this.blurB.setSize(bw, bh);
      this.texel = new T.Vector2(1 / bw, 1 / bh);
    }

    setQuality(q) {
      this.quality = q;
      this.setSize();
    }

    _pass(mat, target) {
      this.quad.material = mat;
      this.renderer.setRenderTarget(target);
      this.renderer.clear();
      this.renderer.render(this.quadScene, this.quadCam);
    }

    render(dt) {
      if (!this.enabled) return;
      this.time += dt;
      const r = this.renderer;

      r.setRenderTarget(this.sceneRT);
      r.clear();
      r.render(this.scene, this.camera);

      this.brightMat.uniforms.tDiffuse.value = this.sceneRT.texture;
      this._pass(this.brightMat, this.brightRT);

      let input = this.brightRT;
      this.blurMat.uniforms.uTexel.value.copy(this.texel);
      for (let i = 0; i < 2; i++) {
        this.blurMat.uniforms.tDiffuse.value = input.texture;
        this.blurMat.uniforms.uDirection.value.set(1, 0);
        this._pass(this.blurMat, this.blurA);
        this.blurMat.uniforms.tDiffuse.value = this.blurA.texture;
        this.blurMat.uniforms.uDirection.value.set(0, 1);
        this._pass(this.blurMat, this.blurB);
        input = this.blurB;
      }

      this.compMat.uniforms.tScene.value = this.sceneRT.texture;
      this.compMat.uniforms.tBloom.value = this.blurB.texture;
      this.compMat.uniforms.uTime.value = this.time;
      this.compMat.uniforms.uExposure.value = this.exposure;
      this.compMat.uniforms.uBloom.value = this.bloomStrength;
      this._pass(this.compMat, null);
      r.setRenderTarget(null);
    }

    setDamage(v) {
      if (this.compMat) this.compMat.uniforms.uDamage.value = v;
    }
  }

  /* ============================================================
     PARTICLE LAYER
     ============================================================ */
  class ParticleLayer {
    constructor(scene, capacity, map, blending, opts = {}) {
      this.capacity = capacity;
      this.count = 0;
      this.parts = [];
      this.pool = [];
      for (let i = 0; i < capacity; i++) {
        this.parts.push({
          alive: false,
          p: new T.Vector3(), v: new T.Vector3(),
          c0: new T.Color(), c1: new T.Color(),
          life: 0, maxLife: 1, size0: 1, size1: 1, alpha0: 1, alpha1: 0,
          grav: 0, drag: 0, glow: 0,
        });
      }
      const positions = new Float32Array(capacity * 3);
      const colors = new Float32Array(capacity * 3);
      const sizes = new Float32Array(capacity);
      const alphas = new Float32Array(capacity);
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(positions, 3).setUsage(T.DynamicDrawUsage));
      geo.setAttribute('aColor', new T.BufferAttribute(colors, 3).setUsage(T.DynamicDrawUsage));
      geo.setAttribute('aSize', new T.BufferAttribute(sizes, 1).setUsage(T.DynamicDrawUsage));
      geo.setAttribute('aAlpha', new T.BufferAttribute(alphas, 1).setUsage(T.DynamicDrawUsage));
      this.geo = geo;
      this.posAttr = geo.attributes.position;
      this.colAttr = geo.attributes.aColor;
      this.sizeAttr = geo.attributes.aSize;
      this.alphaAttr = geo.attributes.aAlpha;

      this.mat = new T.ShaderMaterial({
        uniforms: {
          uMap: { value: map },
          uProjScale: { value: 900 },
        },
        vertexShader: `attribute vec3 aColor;
          attribute float aSize;
          attribute float aAlpha;
          varying vec3 vColor;
          varying float vAlpha;
          uniform float uProjScale;
          void main(){
            vColor = aColor;
            vAlpha = aAlpha;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = clamp(aSize * uProjScale / max(0.15, -mv.z), 1.0, 900.0);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `precision highp float;
          varying vec3 vColor;
          varying float vAlpha;
          uniform sampler2D uMap;
          void main(){
            vec4 t = texture2D(uMap, gl_PointCoord);
            float a = t.a * vAlpha;
            if (a < 0.003) discard;
            gl_FragColor = vec4(vColor * t.rgb, a);
          }`,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending,
        toneMapped: false,
      });
      this.points = new T.Points(geo, this.mat);
      this.points.frustumCulled = false;
      this.points.renderOrder = opts.renderOrder || 3;
      scene.add(this.points);
      this.drawCount = 0;
    }

    spawn(cfg) {
      let p;
      if (this.pool.length) p = this.pool.pop();
      else if (this.count < this.capacity) p = this.parts[this.count++];
      else p = this.parts[(Math.random() * this.count) | 0];
      p.alive = true;
      p.p.copy(cfg.pos);
      p.v.copy(cfg.vel || { x: 0, y: 0, z: 0 });
      p.life = 0;
      p.maxLife = cfg.life || 1;
      p.size0 = cfg.size0 !== undefined ? cfg.size0 : 0.5;
      p.size1 = cfg.size1 !== undefined ? cfg.size1 : p.size0;
      p.alpha0 = cfg.alpha0 !== undefined ? cfg.alpha0 : 1;
      p.alpha1 = cfg.alpha1 !== undefined ? cfg.alpha1 : 0;
      p.grav = cfg.grav || 0;
      p.drag = cfg.drag || 0;
      p.c0.set(cfg.color0 !== undefined ? cfg.color0 : 0xffffff);
      p.c1.set(cfg.color1 !== undefined ? cfg.color1 : cfg.color0 !== undefined ? cfg.color0 : 0xffffff);
      return p;
    }

    update(dt) {
      let write = 0;
      const pos = this.posAttr.array, col = this.colAttr.array, sizes = this.sizeAttr.array, alphas = this.alphaAttr.array;
      for (let i = 0; i < this.count; i++) {
        const p = this.parts[i];
        if (!p.alive) continue;
        p.life += dt;
        const t = p.life / p.maxLife;
        if (t >= 1) {
          p.alive = false;
          this.pool.push(p);
          continue;
        }
        p.v.y += p.grav * dt;
        if (p.drag) p.v.multiplyScalar(Math.max(0, 1 - p.drag * dt));
        p.p.addScaledVector(p.v, dt);
        const e = t * t * (3 - 2 * t);
        const size = lerp(p.size0, p.size1, e);
        const alpha = lerp(p.alpha0, p.alpha1, e);
        pos[write * 3] = p.p.x;
        pos[write * 3 + 1] = p.p.y;
        pos[write * 3 + 2] = p.p.z;
        col[write * 3] = lerp(p.c0.r, p.c1.r, e);
        col[write * 3 + 1] = lerp(p.c0.g, p.c1.g, e);
        col[write * 3 + 2] = lerp(p.c0.b, p.c1.b, e);
        sizes[write] = size;
        alphas[write] = alpha;
        write++;
      }
      this.drawCount = write;
      this.geo.setDrawRange(0, write);
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
      this.sizeAttr.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
    }

    setProjectionScale(s) {
      this.mat.uniforms.uProjScale.value = s;
    }
  }

  /* ============================================================
     FX SYSTEM
     ============================================================ */
  class FX {
    constructor(scene, camera, audio) {
      this.scene = scene;
      this.camera = camera;
      this.audio = audio;
      this.game = null;
      this.time = 0;
      this.trauma = 0;
      this.tracers = [];
      this.flashes = [];
      this.decals = [];
      this.rings = [];
      this.projectiles = [];
      this.emitters = [];
      this.lights = [];
      this.smokeTimer = 0;
      this.emberTimer = 0;
      this.projScale = 900;

      this.glowTex = U.glowTexture(128);
      this.sparkTex = U.sparkTexture(64);
      this.smokeTex = U.smokeTexture(3);
      this.decalTex = U.decalTexture(2);
      this.streakTex = U.streakTexture(128);

      this.additive = new ParticleLayer(scene, 1500, this.sparkTex, T.AdditiveBlending, { renderOrder: 4 });
      this.smoke = new ParticleLayer(scene, 700, this.smokeTex, T.NormalBlending, { renderOrder: 3 });
      this.dust = new ParticleLayer(scene, 500, this.smokeTex, T.NormalBlending, { renderOrder: 3 });

      this._initTracers();
      this._initFlashes();
      this._initDecals();
      this._initLights();
    }

    /* ---------------- init pools ---------------- */
    _initTracers() {
      const geo = new T.BoxGeometry(0.035, 0.035, 1);
      for (let i = 0; i < 80; i++) {
        const mat = new T.MeshBasicMaterial({
          color: 0xffd9a0, transparent: true, opacity: 1, blending: T.AdditiveBlending,
          depthWrite: false, toneMapped: false,
        });
        const mesh = new T.Mesh(geo, mat);
        mesh.visible = false;
        mesh.frustumCulled = false;
        mesh.renderOrder = 4;
        this.scene.add(mesh);
        this.tracers.push({ mesh, life: 0, maxLife: 0.09, active: false });
      }
    }

    _initFlashes() {
      for (let i = 0; i < 22; i++) {
        const mat = new T.SpriteMaterial({
          map: this.glowTex, color: 0xffffff, transparent: true, opacity: 0,
          blending: T.AdditiveBlending, depthWrite: false, depthTest: true, toneMapped: false,
        });
        const sp = new T.Sprite(mat);
        sp.visible = false;
        this.scene.add(sp);
        this.flashes.push({ sprite: sp, life: 0, maxLife: 0.12, active: false, s0: 1, s1: 2 });
      }
    }

    _initDecals() {
      const geo = new T.PlaneGeometry(1, 1);
      for (let i = 0; i < 70; i++) {
        const mat = new T.MeshBasicMaterial({
          map: this.decalTex, transparent: true, opacity: 0, depthWrite: false,
          polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
          toneMapped: true, color: 0x080808,
        });
        const mesh = new T.Mesh(geo, mat);
        mesh.visible = false;
        mesh.rotation.x = -Math.PI / 2;
        this.scene.add(mesh);
        this.decals.push({ mesh, life: 0, maxLife: 24, active: false });
      }
    }

    _initLights() {
      for (let i = 0; i < 3; i++) {
        const l = new T.PointLight(0xffa050, 0, 30, 2);
        l.visible = false;
        this.scene.add(l);
        this.lights.push({ light: l, life: 0, maxLife: 0.4, active: false, peak: 0 });
      }
    }

    /* ---------------- helpers ---------------- */
    getCameraPos() {
      return this.camera ? this.camera.position : new T.Vector3();
    }

    shake(amount) {
      this.trauma = Math.min(1, this.trauma + amount);
    }

    flashScreen() {
      const el = document.getElementById('flash');
      if (!el) return;
      el.classList.remove('on');
      void el.offsetWidth;
      el.classList.add('on');
    }

    setProjection(camera) {
      const h = this.game && this.game.renderer ? this.game.renderer.getDrawingBufferSize(new T.Vector2()).y : window.innerHeight;
      const scale = h / (2 * Math.tan((camera.fov * Math.PI) / 360));
      this.projScale = scale;
      this.additive.setProjectionScale(scale);
      this.smoke.setProjectionScale(scale);
      this.dust.setProjectionScale(scale);
    }

    /* ---------------- tracers ---------------- */
    tracer(from, to, color = 0xffd9a0, width = 1, maxLife = 0.1) {
      const dir = new T.Vector3().subVectors(to, from);
      const len = dir.length();
      if (len < 0.1) return;
      let tr = this.tracers.find((t) => !t.active);
      if (!tr) tr = this.tracers[(Math.random() * this.tracers.length) | 0];
      tr.active = true;
      tr.life = 0;
      tr.maxLife = maxLife;
      tr.mesh.visible = true;
      tr.mesh.position.copy(from).addScaledVector(dir, 0.5);
      tr.mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), dir.normalize());
      tr.mesh.scale.set(width, width, len);
      tr.mesh.material.color.set(color);
      tr.mesh.material.opacity = 0.95;
    }

    _updateTracers(dt) {
      for (const tr of this.tracers) {
        if (!tr.active) continue;
        tr.life += dt;
        const t = tr.life / tr.maxLife;
        if (t >= 1) {
          tr.active = false;
          tr.mesh.visible = false;
          continue;
        }
        tr.mesh.material.opacity = 0.95 * (1 - t) * (1 - t);
      }
    }

    /* ---------------- flashes ---------------- */
    _flashSprite(pos, size0, size1, color, life = 0.12, opacity = 0.9) {
      let f = this.flashes.find((x) => !x.active);
      if (!f) f = this.flashes[(Math.random() * this.flashes.length) | 0];
      f.active = true;
      f.life = 0;
      f.maxLife = life;
      f.s0 = size0;
      f.s1 = size1;
      f.sprite.visible = true;
      f.sprite.position.copy(pos);
      f.sprite.material.color.set(color);
      f.sprite.material.opacity = opacity;
      f.sprite.scale.setScalar(size0);
      f.sprite.material.rotation = Math.random() * 6.28;
      return f;
    }

    _updateFlashes(dt) {
      for (const f of this.flashes) {
        if (!f.active) continue;
        f.life += dt;
        const t = f.life / f.maxLife;
        if (t >= 1) { f.active = false; f.sprite.visible = false; continue; }
        f.sprite.scale.setScalar(lerp(f.s0, f.s1, t));
        f.sprite.material.opacity *= Math.pow(1 - t, 2);
      }
    }

    /* ---------------- decals ---------------- */
    decal(pos, normal, size = 0.8, life = 22, opacity = 0.85, color = 0x080808) {
      let d = this.decals.find((x) => !x.active);
      if (!d) d = this.decals[(Math.random() * this.decals.length) | 0];
      d.active = true;
      d.life = 0;
      d.maxLife = life;
      d.mesh.visible = true;
      d.opacity = opacity;
      d.mesh.position.copy(pos).addScaledVector(normal, 0.025);
      d.mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), normal.clone().normalize());
      d.mesh.rotateZ(Math.random() * Math.PI * 2);
      d.mesh.scale.setScalar(size);
      d.mesh.material.opacity = opacity;
      d.mesh.material.color.set(color);
    }

    _updateDecals(dt) {
      for (const d of this.decals) {
        if (!d.active) continue;
        d.life += dt;
        if (d.life >= d.maxLife) { d.active = false; d.mesh.visible = false; continue; }
        if (d.life > d.maxLife - 3) d.mesh.material.opacity = d.opacity * ((d.maxLife - d.life) / 3);
      }
    }

    /* ---------------- lights ---------------- */
    lightFlash(pos, color, peak, duration = 0.35, distance = 30) {
      let l = this.lights.find((x) => !x.active);
      if (!l) l = this.lights[(Math.random() * this.lights.length) | 0];
      l.active = true;
      l.life = 0;
      l.maxLife = duration;
      l.peak = peak;
      l.light.visible = true;
      l.light.position.copy(pos);
      l.light.color.set(color);
      l.light.distance = distance;
      l.light.intensity = peak;
    }

    _updateLights(dt) {
      for (const l of this.lights) {
        if (!l.active) continue;
        l.life += dt;
        const t = l.life / l.maxLife;
        if (t >= 1) { l.active = false; l.light.visible = false; l.light.intensity = 0; continue; }
        l.light.intensity = l.peak * Math.pow(1 - t, 3);
      }
    }

    /* ---------------- particles ---------------- */
    _burst(layer, count, cfgFn) {
      for (let i = 0; i < count; i++) layer.spawn(cfgFn(i));
    }

    sparkBurst(pos, count = 12, speed = 8, color = 0xffc070, size = 0.12) {
      this._burst(this.additive, count, () => {
        const a = Math.random() * Math.PI * 2;
        const p = Math.random() * Math.PI;
        const v = speed * (0.35 + Math.random() * 0.65);
        return {
          pos,
          vel: {
            x: Math.cos(a) * Math.sin(p) * v,
            y: Math.cos(p) * v + speed * 0.3,
            z: Math.sin(a) * Math.sin(p) * v,
          },
          life: 0.25 + Math.random() * 0.5,
          size0: size * (0.6 + Math.random()), size1: 0.01,
          color0: color, color1: 0xff4410,
          alpha0: 1, alpha1: 0,
          grav: -14, drag: 1.6,
        };
      });
    }

    dustBurst(pos, count = 10, radius = 1.5, color = 0x6f6455) {
      this._burst(this.dust, count, () => {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * radius;
        return {
          pos: { x: pos.x + Math.cos(a) * r, y: pos.y + Math.random() * 0.4, z: pos.z + Math.sin(a) * r },
          vel: { x: Math.cos(a) * (0.7 + Math.random() * 3.5), y: 0.5 + Math.random() * 2.2, z: Math.sin(a) * (0.7 + Math.random() * 3.5) },
          life: 0.6 + Math.random() * 1.2,
          size0: 0.8 + Math.random() * 1.6, size1: 2.5 + Math.random() * 3,
          color0: color, color1: 0x3a332c,
          alpha0: 0.26, alpha1: 0,
          grav: 0.4, drag: 1.1,
        };
      });
    }

    smokeBurst(pos, count = 10, size = 4, color = 0x2a2a28, life = 3) {
      this._burst(this.smoke, count, () => {
        const a = Math.random() * Math.PI * 2;
        return {
          pos: { x: pos.x + (Math.random() - 0.5) * 2, y: pos.y + Math.random() * 1.2, z: pos.z + (Math.random() - 0.5) * 2 },
          vel: { x: Math.cos(a) * (0.3 + Math.random() * 1.5), y: 0.7 + Math.random() * 1.6, z: Math.sin(a) * (0.3 + Math.random() * 1.5) },
          life: life * (0.6 + Math.random() * 0.8),
          size0: size * 0.35, size1: size * (0.9 + Math.random() * 0.9),
          color0: color, color1: 0x151719,
          alpha0: 0.3, alpha1: 0,
          grav: 0.5, drag: 0.8,
        };
      });
    }

    muzzle(pos, color = 0xffd28a, size = 0.55) {
      this._flashSprite(pos, size * 0.7, size * 1.4, color, 0.055, 0.95);
      this._burst(this.additive, 3, () => ({
        pos,
        vel: { x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: (Math.random() - 0.5) * 2 },
        life: 0.05 + Math.random() * 0.06,
        size0: 0.35, size1: 0.05, color0: 0xffe0a0, color1: 0xff6a20,
        alpha0: 0.9, alpha1: 0,
      }));
    }

    shellCasing(pos, vel) {
      this.additive.spawn({
        pos, vel,
        life: 0.8 + Math.random() * 0.4,
        size0: 0.06, size1: 0.04,
        color0: 0xffc060, color1: 0x9a5a20,
        alpha0: 0.8, alpha1: 0,
        grav: -12, drag: 0.2,
      });
    }

    mechHitSparks(pos, amount = 1) {
      this.sparkBurst(pos, Math.round(6 + amount * 5), 7, 0xffd0a0, 0.09);
      this._flashSprite(pos, 0.3, 0.9, 0xffb070, 0.08, 0.8);
    }

    /* ---------------- emitters ---------------- */
    addSmokeColumn(pos, scale = 1, color = 0x1f2222) {
      this.emitters.push({ pos: pos.clone(), scale, color, timer: Math.random() * 0.3, kind: 'smoke' });
    }

    addFire(pos, scale = 1) {
      const e = { pos: pos.clone(), scale, color: 0xff7a30, timer: 0, kind: 'fire' };
      this.emitters.push(e);
      return e;
    }

    _updateEmitters(dt) {
      for (const e of this.emitters) {
        e.timer -= dt;
        if (e.timer > 0) continue;
        if (e.kind === 'smoke') {
          e.timer = 0.13 + Math.random() * 0.12;
          this.smoke.spawn({
            pos: { x: e.pos.x + (Math.random() - 0.5) * 1.5 * e.scale, y: e.pos.y, z: e.pos.z + (Math.random() - 0.5) * 1.5 * e.scale },
            vel: { x: (Math.random() - 0.5) * 0.5, y: 0.8 + Math.random() * 1.4, z: (Math.random() - 0.5) * 0.5 },
            life: 5 + Math.random() * 4,
            size0: 1.2 * e.scale, size1: (5 + Math.random() * 3) * e.scale,
            color0: e.color, color1: 0x101315,
            alpha0: 0.22, alpha1: 0,
            grav: 0.3, drag: 0.2,
          });
          if (Math.random() < 0.35) {
            this.additive.spawn({
              pos: { x: e.pos.x + (Math.random() - 0.5) * 0.8, y: e.pos.y + Math.random() * 0.5, z: e.pos.z + (Math.random() - 0.5) * 0.8 },
              vel: { x: (Math.random() - 0.5) * 0.7, y: 1 + Math.random() * 1.4, z: (Math.random() - 0.5) * 0.7 },
              life: 0.7 + Math.random() * 0.8,
              size0: 0.16, size1: 0.02,
              color0: 0xff9a40, color1: 0xff3000,
              alpha0: 0.9, alpha1: 0, grav: 0.6, drag: 0.6,
            });
          }
        } else {
          e.timer = 0.045 + Math.random() * 0.05;
          this.additive.spawn({
            pos: { x: e.pos.x + (Math.random() - 0.5) * 1.2 * e.scale, y: e.pos.y + Math.random() * 0.3, z: e.pos.z + (Math.random() - 0.5) * 1.2 * e.scale },
            vel: { x: (Math.random() - 0.5) * 0.8, y: 1.2 + Math.random() * 2.2 * e.scale, z: (Math.random() - 0.5) * 0.8 },
            life: 0.35 + Math.random() * 0.5,
            size0: (1.3 + Math.random() * 0.9) * e.scale, size1: 0.1,
            color0: 0xffb050, color1: 0xff2a00,
            alpha0: 0.55, alpha1: 0, grav: 1.4, drag: 0.7,
          });
          if (Math.random() < 0.4) {
            this.smoke.spawn({
              pos: { x: e.pos.x, y: e.pos.y + 0.8, z: e.pos.z },
              vel: { x: (Math.random() - 0.5) * 0.6, y: 0.8 + Math.random(), z: (Math.random() - 0.5) * 0.6 },
              life: 2.4 + Math.random() * 2,
              size0: 0.5, size1: 3.2,
              color0: 0x232120, color1: 0x101112,
              alpha0: 0.25, alpha1: 0, grav: 0.4, drag: 0.5,
            });
          }
        }
      }
    }

    _updateAmbientEmbers(dt) {
      this.emberTimer -= dt;
      if (this.emberTimer > 0) return;
      this.emberTimer = 0.06;
      const cp = this.getCameraPos();
      const a = Math.random() * Math.PI * 2;
      const r = 6 + Math.random() * 30;
      const pos = { x: cp.x + Math.cos(a) * r, y: cp.y + 1 + Math.random() * 12, z: cp.z + Math.sin(a) * r };
      this.additive.spawn({
        pos,
        vel: { x: 0.2 + Math.random() * 0.5, y: 0.3 + Math.random() * 0.6, z: -0.2 + Math.random() * 0.4 },
        life: 3 + Math.random() * 4,
        size0: 0.04 + Math.random() * 0.06, size1: 0.01,
        color0: 0xffa050, color1: 0xff5020,
        alpha0: 0.8, alpha1: 0,
        grav: 0.05, drag: 0.1,
      });
      // drifting ash flakes
      if (Math.random() < 0.45) {
        this.smoke.spawn({
          pos: { x: cp.x + (Math.random() - 0.5) * 22, y: cp.y + 1 + Math.random() * 8, z: cp.z + (Math.random() - 0.5) * 22 },
          vel: { x: 0.3 + Math.random() * 0.5, y: -0.15 - Math.random() * 0.3, z: -0.15 + Math.random() * 0.3 },
          life: 5 + Math.random() * 5,
          size0: 0.05 + Math.random() * 0.05, size1: 0.06,
          color0: 0x9a9a94, color1: 0x6a6a66,
          alpha0: 0.24, alpha1: 0,
          grav: -0.08, drag: 0.05,
        });
      }
    }

    /* ---------------- explosions ---------------- */
    explosion(pos, size = 1, opts = {}) {
      const silent = !!opts.silent;
      const color = opts.color || 0xffa050;
      const count = Math.round(20 * size);
      this._burst(this.additive, count, () => {
        const a = Math.random() * Math.PI * 2;
        const p = Math.random() * Math.PI;
        const v = (6 + Math.random() * 16) * size;
        return {
          pos: { x: pos.x, y: pos.y + 0.4, z: pos.z },
          vel: { x: Math.cos(a) * Math.sin(p) * v, y: Math.abs(Math.cos(p)) * v * 0.7 + 2, z: Math.sin(a) * Math.sin(p) * v },
          life: 0.35 + Math.random() * 0.85,
          size0: (0.9 + Math.random() * 1.3) * size, size1: 0.05,
          color0: color, color1: 0xff2200,
          alpha0: 1, alpha1: 0,
          grav: -2, drag: 1.9,
        };
      });
      this.sparkBurst(pos, Math.round(16 * size), 16 * size, 0xffe0a0, 0.1);
      this.smokeBurst(pos, Math.round(10 * size), 4.5 * size, 0x202020, 3.4);
      this._flashSprite(pos, 1.5 * size, 7 * size, color, 0.22, 1);
      this.lightFlash(pos, color, 260 * size, 0.45, 34 * size);
      this.ring(pos, 0.4, 7 * size, color, 0.75, 0.55);
      const groundY = this.game && this.game.world ? this.game.world.heightAt(pos.x, pos.z) : pos.y;
      if (Math.abs(pos.y - groundY) < 3.5) {
        this.decal({ x: pos.x, y: groundY + 0.02, z: pos.z }, new T.Vector3(0, 1, 0), 2.2 * size, 26, 0.75);
        this.dustBurst({ x: pos.x, y: groundY, z: pos.z }, Math.round(12 * size), 2.4 * size);
      }
      if (!silent && this.audio) this.audio.explosion(pos, size);
      if (this.camera) {
        const d = this.camera.position.distanceTo(pos);
        const s = clamp(1 - d / (35 * Math.max(1, size)), 0, 1);
        if (s > 0) this.shake(0.18 + s * 0.55 * Math.min(2, size));
      }
      if (opts.damage && this.game) {
        this.game.applyExplosionDamage(pos, opts.radius || 4 * size, opts.damage, opts.source || 'world', opts);
      }
    }

    ring(pos, startRadius, endRadius, color = 0xffc080, life = 0.6, opacity = 0.8, tilt = 0) {
      let r = this.rings.find((x) => !x.active);
      if (!r) {
        const geo = new T.RingGeometry(0.86, 1, 64);
        const mat = new T.MeshBasicMaterial({
          color, transparent: true, opacity: 0, side: T.DoubleSide,
          blending: T.AdditiveBlending, depthWrite: false, toneMapped: false,
        });
        const mesh = new T.Mesh(geo, mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        r = { mesh, active: false };
        this.rings.push(r);
      }
      r.active = true;
      r.life = 0;
      r.maxLife = life;
      r.start = startRadius;
      r.end = endRadius;
      r.opacity = opacity;
      r.mesh.visible = true;
      r.mesh.material.color.set(color);
      r.mesh.material.opacity = opacity;
      r.mesh.rotation.set(-Math.PI / 2, 0, tilt);
      r.mesh.position.copy(pos);
      r.mesh.position.y = Math.max(pos.y, this.game && this.game.world ? this.game.world.heightAt(pos.x, pos.z) + 0.05 : pos.y + 0.05);
      r.mesh.scale.setScalar(startRadius);
      return r;
    }

    _updateRings(dt) {
      for (const r of this.rings) {
        if (!r.active) continue;
        r.life += dt;
        const t = r.life / r.maxLife;
        if (t >= 1) { r.active = false; r.mesh.visible = false; continue; }
        const e = 1 - Math.pow(1 - t, 3);
        r.mesh.scale.setScalar(lerp(r.start, r.end, e));
        r.mesh.material.opacity = r.opacity * Math.pow(1 - t, 2);
      }
    }

    shockwave(pos, radius = 20) {
      const y = this.game && this.game.world ? this.game.world.heightAt(pos.x, pos.z) + 0.1 : pos.y + 0.1;
      for (let i = 0; i < 3; i++) {
        setTimeout(() => {
          if (this.time > 0) this.ring({ x: pos.x, y, z: pos.z }, 1, radius * (1 - i * 0.06), 0xff5a40, 0.9 + i * 0.2, 0.9 - i * 0.2);
        }, i * 90);
      }
      this._flashSprite({ x: pos.x, y: y + 0.5, z: pos.z }, 2, radius * 2.2, 0xff7a50, 0.5, 0.9);
      this.dustBurst({ x: pos.x, y, z: pos.z }, 26, radius * 0.5);
      this.shake(0.9);
      if (this.audio) this.audio.shockwave(pos);
      this.lightFlash({ x: pos.x, y: y + 2, z: pos.z }, 0xff6030, 1200, 0.7, 60);
    }

    /* ---------------- projectiles ---------------- */
    fireProjectile(opts) {
      const {
        pos, dir, speed = 60, damage = 10, owner = 'mech', type = 'bolt',
        radius = 0.28, color = 0xff5533, splash = 1.4, gravity = 0, target = null,
      } = opts;
      const mat = new T.MeshBasicMaterial({ color, toneMapped: false });
      const geo = new T.SphereGeometry(radius, 8, 6);
      const mesh = new T.Mesh(geo, mat);
      mesh.position.copy(pos);
      mesh.renderOrder = 4;
      this.scene.add(mesh);
      const spr = U.makeSprite(this.glowTex, color, 0.9);
      spr.scale.setScalar(radius * 8);
      mesh.add(spr);
      const p = {
        mesh, pos: pos.clone(), prev: pos.clone(),
        vel: dir.clone().normalize().multiplyScalar(speed),
        damage, owner, type, radius, color, splash, life: 0, maxLife: 4.5,
        gravity, target, trail: 0, dead: false,
      };
      this.projectiles.push(p);
      return p;
    }

    _segmentSphereDist(a, b, center, radius) {
      const ab = new T.Vector3().subVectors(b, a);
      const ac = new T.Vector3().subVectors(center, a);
      const len2 = ab.lengthSq() || 1e-6;
      let t = ac.dot(ab) / len2;
      t = clamp(t, 0, 1);
      const closest = a.clone().addScaledVector(ab, t);
      return { dist: closest.distanceTo(center), point: closest };
    }

    _updateProjectiles(dt) {
      const game = this.game;
      if (!game) return;
      for (const p of this.projectiles) {
        if (p.dead) continue;
        p.life += dt;
        if (p.life > p.maxLife) { this._killProjectile(p); continue; }
        p.prev.copy(p.pos);
        p.vel.y += p.gravity * dt;
        p.pos.addScaledVector(p.vel, dt);
        p.mesh.position.copy(p.pos);

        // trail
        p.trail -= dt;
        if (p.trail <= 0) {
          p.trail = 0.016;
          this.additive.spawn({
            pos: { x: p.pos.x + (Math.random() - 0.5) * 0.15, y: p.pos.y + (Math.random() - 0.5) * 0.15, z: p.pos.z + (Math.random() - 0.5) * 0.15 },
            vel: { x: 0, y: 0, z: 0 },
            life: 0.22 + Math.random() * 0.2,
            size0: p.type === 'rocket' ? 0.45 : 0.28, size1: 0.03,
            color0: p.color, color1: 0x220000,
            alpha0: 0.75, alpha1: 0,
            grav: 0, drag: 0.4,
          });
          if (p.type === 'rocket') {
            this.smoke.spawn({
              pos: p.pos, vel: { x: Math.random() - 0.5, y: 0.3, z: Math.random() - 0.5 },
              life: 1.4, size0: 0.35, size1: 1.8,
              color0: 0x60605a, color1: 0x202020, alpha0: 0.2, alpha1: 0, grav: 0.6, drag: 0.8,
            });
          }
        }

        // terrain
        const ground = game.world.heightAt(p.pos.x, p.pos.z);
        if (p.pos.y <= ground + 0.3 || p.pos.x < -115 || p.pos.x > 115 || p.pos.z < -115 || p.pos.z > 115) {
          this._projectileHit(p, { x: p.pos.x, y: Math.max(ground + 0.25, p.pos.y), z: p.pos.z }, 'terrain');
          continue;
        }
        // world colliders
        if (game.world.segmentBlocked(p.prev, p.pos)) {
          this._projectileHit(p, p.prev, 'wall');
          continue;
        }

        if (p.owner === 'mech') {
          // player
          if (game.player && game.player.alive && !game.player.invulnerable) {
            const ps = new T.Vector3(game.player.pos.x, game.player.pos.y + 1.0, game.player.pos.z);
            const d = this._segmentSphereDist(p.prev, p.pos, ps, 0.75);
            if (d.dist < 0.85) {
              this._projectileHit(p, d.point, 'player');
              continue;
            }
          }
          // soldiers
          for (const s of game.soldiers) {
            if (!s.alive) continue;
            const ss = new T.Vector3(s.pos.x, s.pos.y + 1.0, s.pos.z);
            const d = this._segmentSphereDist(p.prev, p.pos, ss, 0.6);
            if (d.dist < 0.7) { this._projectileHit(p, d.point, 'soldier', s); break; }
          }
          // mission battery
          if (game.mission && game.mission.state === 'active') {
            const bp = game.mission.batteryPos;
            const d = this._segmentSphereDist(p.prev, p.pos, new T.Vector3(bp.x, bp.y + 1.2, bp.z), 1.9);
            if (d.dist < 2.0) this._projectileHit(p, d.point, 'battery');
          }
        } else {
          // mech
          if (game.mech && !game.mech.overloaded) {
            const hit = game.mech.segmentHit(p.prev, p.pos, p.radius + 0.2);
            if (hit) { this._projectileHit(p, hit.point, 'mech', hit); continue; }
          }
          // barrels
          if (game.world.barrels) {
            for (const b of game.world.barrels) {
              if (b.dead) continue;
              const d = this._segmentSphereDist(p.prev, p.pos, new T.Vector3(b.pos.x, b.pos.y + 0.55, b.pos.z), 0.6);
              if (d.dist < 0.75) { this._projectileHit(p, d.point, 'barrel', b); break; }
            }
          }
        }
      }
      this.projectiles = this.projectiles.filter((p) => !p.dead);
    }

    _killProjectile(p) {
      p.dead = true;
      if (p.mesh.parent) this.scene.remove(p.mesh);
      p.mesh.geometry.dispose();
      p.mesh.material.dispose();
    }

    _projectileHit(p, point, kind, data) {
      if (p.dead) return;
      if (this.game && this.game.world && (kind === 'terrain' || kind === 'wall')) {
        this.impact(point, new T.Vector3(0, 1, 0), 'dirt');
      }
      if (p.type === 'rocket' || p.type === 'flak' || p.splash > 0.5) {
        this._killProjectile(p);
        this.explosion(point, p.type === 'rocket' ? 1.2 : 0.7, {
          damage: p.damage, radius: p.splash, source: p.owner,
        });
      } else {
        this._killProjectile(p);
        if (this.game) {
          if (kind === 'mech' && data && this.game.mech) this.game.mech.takeDamage(p.damage, data.part, point);
          else if (kind === 'player' && this.game.player) this.game.player.damage(p.damage, point, RD.t('damage.mechFire'));
          else if (kind === 'soldier' && data) data.damage(p.damage, point);
          else if (kind === 'battery' && this.game.mission) this.game.mission.damageBattery(p.damage, point);
          else if (kind === 'barrel' && data) data.damage ? data.damage(p.damage) : this.game.world.explodeBarrel(data);
        }
        this.impact(point, new T.Vector3(0, 1, 0), kind === 'mech' ? 'metal' : 'dirt');
        if (kind === 'mech' && this.game.mech) this.game.mech.sparkAt(point);
      }
    }

    impact(point, normal, kind = 'dirt') {
      if (kind === 'metal') {
        this.sparkBurst(point, 8, 6, 0xffe0b0, 0.07);
      } else {
        this.dustBurst(point, 4, 0.5);
        this.sparkBurst(point, 3, 4, 0xffc080, 0.05);
        if (this.game && this.game.world) {
          const n = this.game.world.normalAt(point.x, point.z);
          this.decal({ x: point.x, y: point.y + 0.01, z: point.z }, n, 0.25 + Math.random() * 0.2, 20, 0.6);
        }
      }
    }

    /* ---------------- camera ---------------- */
    applyCameraShake(camera) {
      if (this.trauma <= 0.001) return;
      const s = this.trauma * this.trauma;
      const t = this.time;
      const ox = (Math.sin(t * 37.2) + 0.5 * Math.sin(t * 61.7)) * 0.09 * s;
      const oy = (Math.sin(t * 43.1) + 0.5 * Math.sin(t * 71.3)) * 0.07 * s;
      const rz = Math.sin(t * 47.3) * 0.018 * s;
      const rx = Math.sin(t * 53.7) * 0.012 * s;
      camera.position.x += ox * 0.5;
      camera.position.y += oy * 0.6;
      camera.rotation.z += rz;
      camera.rotation.x += rx;
    }

    update(dt, camera) {
      this.time += dt;
      this.trauma = Math.max(0, this.trauma - dt * 1.7);
      this._updateTracers(dt);
      this._updateFlashes(dt);
      this._updateDecals(dt);
      this._updateRings(dt);
      this._updateLights(dt);
      this._updateProjectiles(dt);
      this._updateEmitters(dt);
      this._updateAmbientEmbers(dt);
      this.additive.update(dt);
      this.smoke.update(dt);
      this.dust.update(dt);
      if (camera) this.setProjection(camera);
    }
  }

  RD.PostFX = PostFX;
  RD.FX = FX;
})();
