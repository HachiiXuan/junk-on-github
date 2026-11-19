// ---------------------------------------------------------------------------
// COMBAT PROCESS — the facility: cylindrical arena, central elevator, floors
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { TAU, clamp, makeRng, smoothstep, segmentBlocked } from './utils.js';

export const ARENA_RADIUS = 36;
export const ARENA_HEIGHT = 32;
const ELEV = { half: 3.5, inner: 2.5, doorW: 4.6, doorH: 3.4, doorZ: 3.42 };

export const THEMES = [
  { layout: 'pillars', accent: 0x5ff0ff, accent2: 0xff5ad9, fog: 0x021018, floor: 0x0d2a30, wall: 0x071820, name: 'COOLANT' },
  { layout: 'walkways', accent: 0xffc247, accent2: 0x5ff0ff, fog: 0x0e0903, floor: 0x2a2110, wall: 0x1a1208, name: 'SERVO' },
  { layout: 'terraces', accent: 0xff5ad9, accent2: 0x7cffb2, fog: 0x0d0414, floor: 0x241226, wall: 0x150b1a, name: 'MEMORY' },
  { layout: 'containers', accent: 0xff7a3c, accent2: 0xffc247, fog: 0x120604, floor: 0x2c140c, wall: 0x1c0b06, name: 'SLAG' },
  { layout: 'tanks', accent: 0x7cffb2, accent2: 0x5ff0ff, fog: 0x03120c, floor: 0x0e2a1c, wall: 0x071a12, name: 'NEURAL' },
  { layout: 'ringwall', accent: 0xa9a9ff, accent2: 0xff5ad9, fog: 0x080818, floor: 0x16162e, wall: 0x0b0b1c, name: 'NULL' },
];

const WHITE_MATS = new Map();
function whiteMat(hex) {
  if (!WHITE_MATS.has(hex)) {
    const m = new THREE.MeshLambertMaterial({ color: hex, emissive: 0x111111 });
    m.userData.shared = true;
    WHITE_MATS.set(hex, m);
  }
  return WHITE_MATS.get(hex);
}

function mat(color, emissive = 0x000000, opts = {}) {
  return new THREE.MeshLambertMaterial({ color, emissive, ...opts });
}

export class World {
  constructor(scene, audio) {
    this.scene = scene;
    this.audio = audio;
    this.root = new THREE.Group();
    scene.add(this.root);

    this.floor = 1;
    this.themeIndex = 0;
    this.theme = THEMES[0];
    this.whitebox = false;
    this.time = 0;

    this.colliders = []; // static elevator colliders
    this.obstacleColliders = [];
    this.dynamicColliders = [];
    this.obstacleRoot = null;
    this.jumpPads = [];
    this.arenaAccentMats = [];
    this.spinRings = [];
    this.wallLights = [];
    this.floorDecor = null;

    this.doorAnim = 0; // 0 closed, 1 open
    this.doorTarget = 0;
    this.cleared = false;
    this.ride = null;
    this.needsExit = false;
    this.closeTimer = 0;
    this.elevatorLight = 0xff2a3c;

    this.onRideStart = null;
    this.onRideArrive = null;
    this.onCleared = null;

    this.fog = new THREE.FogExp2(THEMES[0].fog, 0.0205);
    scene.fog = this.fog;

    this._buildLights();
    this._buildArena();
    this._buildElevator();
    this.loadFloor(1, true);
  }

  // =========================================================================
  // construction
  // =========================================================================
  _buildLights() {
    this.ambient = new THREE.AmbientLight(0xbfe4ff, 0.72);
    this.scene.add(this.ambient);
    this.hemi = new THREE.HemisphereLight(0x8fd8ff, 0x061018, 1.3);
    this.scene.add(this.hemi);
    this.dir = new THREE.DirectionalLight(0xd8fbff, 1.8);
    this.dir.position.set(14, 26, 8);
    this.scene.add(this.dir);

    this.lightA = new THREE.PointLight(THEMES[0].accent, 420, 46, 2);
    this.lightA.position.set(18, 9, 14);
    this.scene.add(this.lightA);
    this.lightB = new THREE.PointLight(THEMES[0].accent2, 360, 44, 2);
    this.lightB.position.set(-17, 7, -15);
    this.scene.add(this.lightB);

    this.elevPoint = new THREE.PointLight(0xff2a3c, 110, 22, 2);
    this.elevPoint.position.set(0, 2.6, 0);
    this.scene.add(this.elevPoint);
    this.elevOuter = new THREE.PointLight(0xff2a3c, 90, 18, 2);
    this.elevOuter.position.set(0, 3.4, 5.2);
    this.scene.add(this.elevOuter);
  }

  _buildArena() {
    const theme = this.theme;
    this.arenaGroup = new THREE.Group();
    this.root.add(this.arenaGroup);

    // floor
    const floorGeo = new THREE.CircleGeometry(ARENA_RADIUS, 96);
    floorGeo.rotateX(-Math.PI / 2);
    this.floorMat = mat(theme.floor, 0x031014);
    const floor = new THREE.Mesh(floorGeo, this.floorMat);
    floor.position.y = 0;
    this._tag(floor, 0x8c8c8c);
    this.arenaGroup.add(floor);

    // ceiling
    const ceilGeo = new THREE.CircleGeometry(ARENA_RADIUS, 96);
    ceilGeo.rotateX(Math.PI / 2);
    this.ceilMat = mat(0x04090d, 0x000000);
    const ceil = new THREE.Mesh(ceilGeo, this.ceilMat);
    ceil.position.y = ARENA_HEIGHT;
    this._tag(ceil, 0x6e6e6e);
    this.arenaGroup.add(ceil);

    // wall
    const wallGeo = new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS, ARENA_HEIGHT, 96, 1, true);
    this.wallMat = mat(theme.wall, 0x01070a, { side: THREE.BackSide });
    const wall = new THREE.Mesh(wallGeo, this.wallMat);
    wall.position.y = ARENA_HEIGHT / 2;
    this._tag(wall, 0xa0a0a0);
    this.arenaGroup.add(wall);

    // floor grid
    const gridPos = [];
    for (let r = 5; r <= 35; r += 5) {
      const seg = 96;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
        gridPos.push(Math.cos(a0) * r, 0.025, Math.sin(a0) * r, Math.cos(a1) * r, 0.025, Math.sin(a1) * r);
      }
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPos, 3));
    this.gridMat = new THREE.LineBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.20 });
    const grid = new THREE.LineSegments(gridGeo, this.gridMat);
    grid.userData.deco = true;
    this.arenaGroup.add(grid);

    const radialPos = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      radialPos.push(Math.cos(a) * 4.2, 0.03, Math.sin(a) * 4.2, Math.cos(a) * 35.6, 0.03, Math.sin(a) * 35.6);
    }
    const radGeo = new THREE.BufferGeometry();
    radGeo.setAttribute('position', new THREE.Float32BufferAttribute(radialPos, 3));
    this.radialMat = new THREE.LineBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.12 });
    const radial = new THREE.LineSegments(radGeo, this.radialMat);
    radial.userData.deco = true;
    this.arenaGroup.add(radial);

    // glowing rings around the elevator
    this.floorRings = [];
    for (let i = 0; i < 3; i++) {
      const mati = new THREE.MeshBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.5 - i * 0.12 });
      this.arenaAccentMats.push({ mat: mati, kind: 'accent' });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(5.6 + i * 2.4, 0.035, 6, 120), mati);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.045;
      ring.userData.deco = true;
      this.arenaGroup.add(ring);
      this.floorRings.push(ring);
    }

    // wall ribs + neon strips
    const ribMat = mat(0x0c1a20, 0x010406);
    const ribGeo = new THREE.BoxGeometry(0.45, ARENA_HEIGHT, 0.9);
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * TAU + Math.PI / 20;
      const rib = new THREE.Mesh(ribGeo, ribMat);
      rib.position.set(Math.cos(a) * (ARENA_RADIUS - 0.5), ARENA_HEIGHT / 2, Math.sin(a) * (ARENA_RADIUS - 0.5));
      rib.rotation.y = -a;
      this._tag(rib, 0x9a9a9a);
      this.arenaGroup.add(rib);
    }
    const stripMat = new THREE.MeshBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.6 });
    this.wallStripMat = stripMat;
    this.arenaAccentMats.push({ mat: stripMat, kind: 'accent' });
    const stripGeo = new THREE.BoxGeometry(0.1, 17, 0.16);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.set(Math.cos(a) * (ARENA_RADIUS - 0.15), 11.5, Math.sin(a) * (ARENA_RADIUS - 0.15));
      strip.rotation.y = -a;
      strip.userData.deco = true;
      this.arenaGroup.add(strip);
    }

    // wall light panels
    const panelGeo = new THREE.PlaneGeometry(4, 6);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU + 0.3;
      const pm = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? theme.accent : theme.accent2,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
      });
      this.wallLights.push(pm);
      this.arenaAccentMats.push({ mat: pm, kind: i % 2 === 0 ? 'accent' : 'accent2' });
      const p = new THREE.Mesh(panelGeo, pm);
      p.position.set(Math.cos(a) * (ARENA_RADIUS - 0.9), 13 + (i % 3) * 4.5, Math.sin(a) * (ARENA_RADIUS - 0.9));
      p.lookAt(0, p.position.y, 0);
      p.userData.deco = true;
      this.arenaGroup.add(p);
    }

    // ceiling machinery
    const ceilRing1 = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.18, 8, 96), new THREE.MeshBasicMaterial({ color: theme.accent2, transparent: true, opacity: 0.55 }));
    ceilRing1.rotation.x = Math.PI / 2;
    ceilRing1.position.y = ARENA_HEIGHT - 0.7;
    ceilRing1.userData.deco = true;
    this.arenaGroup.add(ceilRing1);
    const ceilRing2 = new THREE.Mesh(new THREE.TorusGeometry(11, 0.1, 6, 96), new THREE.MeshBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.4 }));
    ceilRing2.rotation.x = Math.PI / 2;
    ceilRing2.position.y = ARENA_HEIGHT - 1.4;
    ceilRing2.userData.deco = true;
    this.arenaGroup.add(ceilRing2);
    this.spinRings.push({ obj: ceilRing1, speed: 0.06 }, { obj: ceilRing2, speed: -0.04 });

    // hanging cables
    const cableMat = mat(0x0a1418, 0x000000);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + 0.2;
      const r = 18 + (i % 3) * 5;
      const h = 5 + (i % 4) * 2;
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, h, 5), cableMat);
      cable.position.set(Math.cos(a) * r, ARENA_HEIGHT - h / 2, Math.sin(a) * r);
      this._tag(cable, 0x777777);
      this.arenaGroup.add(cable);
    }

    // hazard chevrons in front of elevator
    const hzMat = new THREE.MeshBasicMaterial({ color: 0xffc247, transparent: true, opacity: 0.22 });
    for (let i = 0; i < 3; i++) {
      const hz = new THREE.Mesh(new THREE.BoxGeometry(4.8 - i * 0.6, 0.02, 0.12), hzMat);
      hz.position.set(0, 0.035, 5.7 + i * 0.8);
      hz.userData.deco = true;
      this.arenaGroup.add(hz);
    }

    this.wbGrid = new THREE.GridHelper(78, 39, 0x9a9a9a, 0x4a4a4a);
    this.wbGrid.position.y = 0.04;
    this.wbGrid.visible = false;
    this.arenaGroup.add(this.wbGrid);
  }

  _buildElevator() {
    const g = new THREE.Group();
    this.root.add(g);
    this.elevGroup = g;
    const frameMat = mat(0x334b58, 0x0b1a22);
    const innerMat = mat(0x1a2e37, 0x07161c);
    const trimMat = new THREE.MeshBasicMaterial({ color: 0x5ff0ff, transparent: true, opacity: 0.85 });
    this.elevTrimMat = trimMat;
    this.doorFrameMat = new THREE.MeshBasicMaterial({ color: 0xff2a3c });
    this.towerBandMat = new THREE.MeshBasicMaterial({ color: 0x8a1a22 });

    // side walls (hollow tower)
    const wallGeoTall = new THREE.BoxGeometry(1.0, ARENA_HEIGHT, 7.0);
    const left = new THREE.Mesh(wallGeoTall, frameMat);
    left.position.set(-3.0, ARENA_HEIGHT / 2, 0);
    this._tag(left, 0xd0d0d0);
    g.add(left);
    const right = left.clone();
    right.position.x = 3.0;
    this._tag(right, 0xd0d0d0);
    g.add(right);

    const back = new THREE.Mesh(new THREE.BoxGeometry(5.0, ARENA_HEIGHT, 1.0), frameMat);
    back.position.set(0, ARENA_HEIGHT / 2, -3.0);
    this._tag(back, 0xc4c4c4);
    g.add(back);

    // front header above doors
    const headerH = ARENA_HEIGHT - ELEV.doorH;
    const header = new THREE.Mesh(new THREE.BoxGeometry(5.0, headerH, 1.0), frameMat);
    header.position.set(0, ELEV.doorH + headerH / 2, 3.0);
    this._tag(header, 0xbcbcbc);
    g.add(header);

    // inner lining
    const innerW = new THREE.Mesh(new THREE.BoxGeometry(0.12, ARENA_HEIGHT, 5.0), innerMat);
    innerW.position.set(-2.5, ARENA_HEIGHT / 2, 0);
    this._tag(innerW, 0x8e8e8e);
    g.add(innerW);
    const innerE = innerW.clone();
    innerE.position.x = 2.5;
    this._tag(innerE, 0x8e8e8e);
    g.add(innerE);
    const innerB = new THREE.Mesh(new THREE.BoxGeometry(5.0, ARENA_HEIGHT, 0.12), innerMat);
    innerB.position.set(0, ARENA_HEIGHT / 2, -2.5);
    this._tag(innerB, 0x8e8e8e);
    g.add(innerB);

    // interior floor + marker ring
    const innerFloor = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.08, 4.9), mat(0x101c20, 0x072026));
    innerFloor.position.y = 0.05;
    this._tag(innerFloor, 0x9c9c9c);
    g.add(innerFloor);
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.04, 6, 64), trimMat);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = 0.1;
    innerRing.userData.deco = true;
    g.add(innerRing);

    // trim strips inside
    const trimGeo = new THREE.BoxGeometry(0.05, 2.9, 0.08);
    for (const sx of [-2.4, 2.4]) {
      for (const sz of [-2.4, 2.4]) {
        const tr = new THREE.Mesh(trimGeo, trimMat);
        tr.position.set(sx, 1.5, sz);
        tr.userData.deco = true;
        g.add(tr);
      }
    }

    // door frame
    const frameMat2 = mat(0x2a343a, 0x05090c);
    const postGeo = new THREE.BoxGeometry(0.22, ELEV.doorH + 0.3, 0.3);
    for (const sx of [-2.4, 2.4]) {
      const post = new THREE.Mesh(postGeo, frameMat2);
      post.position.set(sx, (ELEV.doorH + 0.3) / 2, 3.48);
      this._tag(post, 0xe0e0e0);
      g.add(post);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.28, 0.32), frameMat2);
    lintel.position.set(0, ELEV.doorH + 0.16, 3.48);
    this._tag(lintel, 0xe0e0e0);
    g.add(lintel);

    // light bar above door
    this.doorLightMat = new THREE.MeshBasicMaterial({ color: 0xff2a3c });
    const lightBar = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.16, 0.14), this.doorLightMat);
    lightBar.position.set(0, ELEV.doorH + 0.62, 3.56);
    lightBar.userData.deco = true;
    g.add(lightBar);
    const lightBar2 = lightBar.clone();
    lightBar2.position.y = ELEV.doorH + 0.86;
    lightBar2.scale.x = 0.6;
    g.add(lightBar2);

    // sign
    const c = document.createElement('canvas');
    c.width = 512; c.height = 160;
    this.signCanvas = c;
    this.signCtx = c.getContext('2d');
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    this.signTex = tex;
    this.signMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 1.03), this.signMat);
    sign.position.set(0, ELEV.doorH + 1.55, 3.515);
    sign.userData.deco = true;
    g.add(sign);
    this._drawSign(1, false);

    // glowing door frame
    const frameBarV = new THREE.BoxGeometry(0.16, ELEV.doorH + 0.2, 0.06);
    for (const sx of [-2.48, 2.48]) {
      const bar = new THREE.Mesh(frameBarV, this.doorFrameMat);
      bar.position.set(sx, (ELEV.doorH + 0.2) / 2, 3.58);
      bar.userData.deco = true;
      g.add(bar);
    }
    const frameBarH = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.16, 0.06), this.doorFrameMat);
    frameBarH.position.set(0, ELEV.doorH + 0.15, 3.58);
    frameBarH.userData.deco = true;
    g.add(frameBarH);

    // vertical corner light strips
    const cornerGeo = new THREE.BoxGeometry(0.07, ARENA_HEIGHT - 0.4, 0.07);
    for (const sx of [-3.46, 3.46]) {
      for (const sz of [-3.46, 3.46]) {
        const strip = new THREE.Mesh(cornerGeo, this.towerBandMat);
        strip.position.set(sx, ARENA_HEIGHT / 2, sz);
        strip.userData.deco = true;
        g.add(strip);
      }
    }
    // horizontal bands on the tower
    for (let yy = 6; yy < 29; yy += 4.5) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(6.94, 0.06, 0.06), this.towerBandMat);
      band.position.set(0, yy, 3.52);
      band.userData.deco = true;
      g.add(band);
      const band2 = band.clone();
      band2.position.z = -3.52;
      g.add(band2);
    }
    // interior ceiling panel + light
    const panel = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.06, 3.2), new THREE.MeshBasicMaterial({ color: 0xbff8ff }));
    panel.position.set(0, 4.05, 0);
    panel.userData.deco = true;
    g.add(panel);
    const panelGlow = new THREE.PointLight(0xbff8ff, 45, 9, 2);
    panelGlow.position.set(0, 3.7, 0);
    g.add(panelGlow);
    this.panelGlow = panelGlow;

    // doors: two panels sliding vertically (bottom into the floor, top into header)
    const doorMat = mat(0x6a8794, 0x1a2e38);
    const doorMat2 = mat(0x3f5864, 0x0c1e26);
    const makePanel = (h, innerSign) => {
      const grp = new THREE.Group();
      const panel = new THREE.Mesh(new THREE.BoxGeometry(ELEV.doorW - 0.06, h, 0.12), doorMat);
      panel.userData.baseMat = doorMat;
      panel.userData.wbColor = 0xf0f0f0;
      grp.add(panel);
      for (let i = 1; i < 3; i++) {
        const ridge = new THREE.Mesh(new THREE.BoxGeometry(ELEV.doorW - 0.3, 0.04, 0.04), doorMat2);
        ridge.position.set(0, -h / 2 + (h / 3) * i, 0.075);
        ridge.userData.baseMat = doorMat2;
        ridge.userData.wbColor = 0xd8d8d8;
        grp.add(ridge);
      }
      const glow = new THREE.Mesh(new THREE.BoxGeometry(ELEV.doorW - 1.0, 0.055, 0.03), trimMat);
      glow.position.set(0, h / 2 - 0.14, 0.075);
      glow.userData.deco = true;
      grp.add(glow);
      // bright seal along the opening edge of each half
      const seam = new THREE.Mesh(new THREE.BoxGeometry(ELEV.doorW - 0.25, 0.06, 0.03), this.doorFrameMat);
      seam.position.set(0, innerSign * (h / 2 - 0.035), 0.08);
      seam.userData.deco = true;
      grp.add(seam);
      // vertical panel ribs
      for (const sx of [-1.45, 1.45]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.055, h - 0.18, 0.02), this.towerBandMat);
        rib.position.set(sx, 0, 0.076);
        rib.userData.deco = true;
        grp.add(rib);
      }
      return grp;
    };
    this.doorBottom = makePanel(1.7, 1);
    this.doorBottom.position.set(0, 0.85, 3.42);
    g.add(this.doorBottom);
    this.doorTop = makePanel(1.7, -1);
    this.doorTop.position.set(0, 2.55, 3.42);
    g.add(this.doorTop);

    // static colliders (walls + header + door jambs)
    const cb = (x0, y0, z0, x1, y1, z1) => ({
      min: { x: x0, y: y0, z: z0 },
      max: { x: x1, y: y1, z: z1 },
    });
    this.colliders = [
      cb(-ELEV.half, 0, -ELEV.half, -ELEV.inner, ARENA_HEIGHT, ELEV.half),
      cb(ELEV.inner, 0, -ELEV.half, ELEV.half, ARENA_HEIGHT, ELEV.half),
      cb(-ELEV.inner, 0, -ELEV.half, ELEV.inner, ARENA_HEIGHT, -ELEV.inner),
      cb(-ELEV.inner, ELEV.doorH, ELEV.inner, ELEV.inner, ARENA_HEIGHT, ELEV.half),
      cb(-ELEV.inner, 0, ELEV.inner, -ELEV.doorW / 2, ELEV.doorH, ELEV.half),
      cb(ELEV.doorW / 2, 0, ELEV.inner, ELEV.inner, ELEV.doorH, ELEV.half),
    ];
  }

  _tag(mesh, wbColor = 0xcccccc) {
    mesh.userData.baseMat = mesh.material;
    mesh.userData.wbColor = wbColor;
    return mesh;
  }

  _drawSign(floor, open) {
    if (!this.signCtx) return;
    const ctx = this.signCtx;
    const c = this.signCanvas;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(2,10,8,0.85)';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = open ? '#7cffb2' : '#ff3b52';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, c.width - 8, c.height - 8);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = open ? '#7cffb2' : '#ff5d6e';
    ctx.font = '700 34px Consolas, monospace';
    ctx.fillText('E L E V A T O R', c.width / 2, 40);
    ctx.fillStyle = '#e8fff5';
    ctx.font = '700 54px Consolas, monospace';
    ctx.fillText('LVL ' + String(floor).padStart(2, '0'), c.width / 2, 105);
    this.signTex.needsUpdate = true;
  }

  // =========================================================================
  // floor loading
  // =========================================================================
  loadFloor(floor, initial = false) {
    this.floor = floor;
    this.themeIndex = (floor - 1) % THEMES.length;
    this.theme = THEMES[this.themeIndex];
    this._applyTheme();
    this._generateObstacles(floor);
    this.needsExit = false;
    this.closeTimer = 0;
    if (initial) {
      this.cleared = false;
      this.doorAnim = 0;
      this.doorTarget = 0;
      this.ride = null;
      this._setElevatorLight('red');
      this._drawSign(floor, false);
    }
    this._updateDoorTransforms();
  }

  _applyTheme() {
    const t = this.theme;
    this.fog.color.setHex(t.fog);
    this.fog.density = 0.0205;
    this.floorMat.color.setHex(t.floor).multiplyScalar(1.16);
    this.floorMat.emissive.setHex(t.floor).multiplyScalar(0.10);
    this.wallMat.color.setHex(t.wall).multiplyScalar(1.28);
    this.wallMat.emissive.setHex(t.wall).multiplyScalar(0.18);
    this.gridMat.color.setHex(t.accent);
    this.radialMat.color.setHex(t.accent);
    this.wallStripMat.color.setHex(t.accent);
    this.elevTrimMat.color.setHex(t.accent2);
    this.dir.color.setHex(0xd8fbff);
    this.hemi.color.setHex(t.accent);
    this.hemi.groundColor.setHex(0x061018);
    this.lightA.color.setHex(t.accent);
    this.lightB.color.setHex(t.accent2);
    this.ambient.intensity = 0.72;
    this.hemi.intensity = 1.3;
    this.dir.intensity = 1.8;
    this.lightA.intensity = 420;
    this.lightB.intensity = 360;
    for (const entry of this.arenaAccentMats) {
      if (entry.kind === 'accent2') entry.mat.color.setHex(t.accent2);
      else entry.mat.color.setHex(t.accent);
    }
    for (let i = 0; i < this.wallLights.length; i++) {
      this.wallLights[i].color.setHex(i % 2 === 0 ? t.accent : t.accent2);
    }
    // keep state colors on the door strips
    this._applyElevatorStateColor();
  }

  _generateObstacles(floor) {
    if (this.obstacleRoot) {
      this.obstacleRoot.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.userData.baseMat && o.userData.baseMat !== o.material && !o.userData.baseMat.userData.shared) o.userData.baseMat.dispose();
        if (o.material && !o.material.userData.shared) o.material.dispose();
      });
      this.root.remove(this.obstacleRoot);
    }
    this.obstacleRoot = new THREE.Group();
    this.root.add(this.obstacleRoot);
    this.obstacleColliders = [];
    this.floorDecor = [];
    this.jumpPads = [];

    const rng = makeRng(floor * 7919 + 17);
    const layout = this.theme.layout;
    if (floor % 10 === 0) this._layoutBossArena(rng);
    else if (layout === 'pillars') this._layoutPillars(rng);
    else if (layout === 'walkways') this._layoutWalkways(rng);
    else if (layout === 'terraces') this._layoutTerraces(rng);
    else if (layout === 'containers') this._layoutContainers(rng);
    else if (layout === 'tanks') this._layoutTanks(rng);
    else this._layoutRingwall(rng);

    this._addJumpPads(rng, floor);
    this._addFloorDecals(rng);
    if (this.whitebox) this._applyWhiteboxTo(this.obstacleRoot);
  }

  // --- placement helpers ---------------------------------------------------
  _free(x, z, r) {
    if (Math.hypot(x, z) + r > ARENA_RADIUS - 2.2) return false;
    if (Math.hypot(x, z) - r < 4.6) return false; // elevator clearance
    // do not block the door corridor
    if (z > 3.4 && z < 10.5 && Math.abs(x) < 5.2) return false;
    return true;
  }

  getJumpPadAt(x, z) {
    for (const p of this.jumpPads) {
      const dx = x - p.x, dz = z - p.z;
      if (dx * dx + dz * dz < p.r * p.r) return p;
    }
    return null;
  }

  _addJumpPads(rng, floor) {
    const avoid = floor % 10 === 0
      ? [[-14, 4], [14, 4], [-16, 20]]
      : [];
    const count = 4;
    let tries = 0;
    while (this.jumpPads.length < count && tries < 150) {
      tries++;
      const a = rng.range(0, TAU);
      const rad = rng.range(8.5, 29);
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      if (!this._free(x, z, 3.8)) continue;
      if (this._overlapsBox(x, 0, z, 4.7, 0.5, 4.7, 0.4)) continue;
      if (this.jumpPads.some((p) => Math.hypot(p.x - x, p.z - z) < 7)) continue;
      if (avoid.some(([ax, az]) => Math.hypot(ax - x, az - z) < 6.5)) continue;
      this._buildJumpPad(x, z, rng);
    }
  }

  _buildJumpPad(x, z, rng) {
    const accent = this.theme.accent2;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(2.35, 2.5, 0.16, 32),
      mat(0x122024, new THREE.Color(accent).multiplyScalar(0.08).getHex()),
    );
    base.position.y = 0.08;
    g.add(base);

    const coreMat = new THREE.MeshBasicMaterial({
      color: accent, transparent: true, opacity: 0.18, depthWrite: false,
    });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 0.03, 32), coreMat);
    core.position.y = 0.19;
    g.add(core);

    const ringMat = new THREE.MeshBasicMaterial({
      color: accent, transparent: true, opacity: 0.8, depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.075, 6, 48), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.23;
    g.add(ring);

    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false,
    });
    const inner = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.035, 5, 40), innerMat);
    inner.rotation.x = Math.PI / 2;
    inner.position.y = 0.24;
    g.add(inner);

    // four arrowheads pointing outward
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      const arrow = new THREE.Mesh(
        new THREE.ConeGeometry(0.34, 0.78, 3),
        new THREE.MeshBasicMaterial({
          color: accent, transparent: true, opacity: 0.72, depthWrite: false,
        }),
      );
      arrow.rotation.x = Math.PI / 2;
      arrow.rotation.z = Math.PI;
      arrow.position.set(Math.cos(a) * 1.28, 0.22, Math.sin(a) * 1.28);
      arrow.rotation.y = -a;
      g.add(arrow);
    }

    const haloMat = new THREE.MeshBasicMaterial({
      color: accent, transparent: true, opacity: 0.4,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.04, 5, 40), haloMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 1.1;
    g.add(halo);

    const markerMat = new THREE.MeshBasicMaterial({
      color: accent, transparent: true, opacity: 0.8,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const marker = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.95, 4), markerMat);
    marker.position.y = 2.15;
    g.add(marker);

    this.obstacleRoot.add(g);
    this.jumpPads.push({
      x, z, r: 2.15, group: g, ring, ringMat, innerMat, core, coreMat, halo, haloMat,
      marker, markerMat, phase: rng.range(0, TAU), pulse: 0,
    });
  }

  _overlapsBox(x, y, z, w, h, d, pad = 0.55) {
    const a = { min: { x: x - w / 2 - pad, y: y - pad, z: z - d / 2 - pad }, max: { x: x + w / 2 + pad, y: y + h + pad, z: z + d / 2 + pad } };
    for (const b of this.obstacleColliders) {
      if (a.min.x <= b.max.x && a.max.x >= b.min.x && a.min.y <= b.max.y && a.max.y >= b.min.y && a.min.z <= b.max.z && a.max.z >= b.min.z) return true;
    }
    for (const b of this.colliders) {
      if (a.min.x <= b.max.x && a.max.x >= b.min.x && a.min.y <= b.max.y && a.max.y >= b.min.y && a.min.z <= b.max.z && a.max.z >= b.min.z) return true;
    }
    return false;
  }

  _block(x, z, yBase, w, h, d, opts = {}) {
    const pad = opts.pad === undefined ? 0.5 : opts.pad;
    if (!opts.ignoreClearance) {
      if (!this._free(x, z, Math.max(w, d) / 2)) return null;
      if (this._overlapsBox(x, yBase, z, w, h, d, pad)) return null;
    }
    const theme = this.theme;
    const tint = opts.tint || (opts.tint2 ? theme.accent2 : theme.accent);
    const base = new THREE.Color(tint).multiplyScalar(opts.bright || 0.20).add(new THREE.Color(theme.floor).multiplyScalar(0.55));
    const m = mat(base.getHex(), new THREE.Color(tint).multiplyScalar(0.045).getHex());
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, yBase + h / 2, z);
    mesh.userData.baseMat = m;
    mesh.userData.wbColor = opts.wbColor || 0xd2d2d2;
    this.obstacleRoot.add(mesh);

    // outline
    const edgeMat = new THREE.LineBasicMaterial({ color: tint, transparent: true, opacity: opts.edgeOpacity || 0.34 });
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
    edges.position.copy(mesh.position);
    edges.userData.deco = true;
    edges.visible = !this.whitebox;
    this.obstacleRoot.add(edges);

    if (opts.strip !== false) {
      const stripMat = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.75 });
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 0.045, Math.min(0.15, d * 0.35)), stripMat);
      strip.position.set(x, yBase + h + 0.035, z - d * 0.32);
      strip.userData.deco = true;
      strip.visible = !this.whitebox;
      this.obstacleRoot.add(strip);
    }

    this.obstacleColliders.push({
      min: { x: x - w / 2, y: yBase, z: z - d / 2 },
      max: { x: x + w / 2, y: yBase + h, z: z + d / 2 },
      kind: 'obstacle',
    });

    // support legs for elevated blocks
    if (yBase > 1.1 && opts.legs !== false) {
      const legMat = mat(0x0a1418, 0x010406);
      const legH = yBase;
      const legGeo = new THREE.BoxGeometry(0.28, legH, 0.28);
      const lx = Math.max(0.5, w / 2 - 0.5), lz = Math.max(0.4, d / 2 - 0.4);
      for (const sx of [-lx, lx]) {
        for (const sz of [-lz, lz]) {
          const leg = new THREE.Mesh(legGeo, legMat);
          leg.position.set(x + sx, legH / 2, z + sz);
          leg.userData.baseMat = legMat;
          leg.userData.wbColor = 0xa8a8a8;
          this.obstacleRoot.add(leg);
        }
      }
    }
    return mesh;
  }

  _cylinder(x, z, yBase, radius, height, opts = {}) {
    if (!this._free(x, z, radius)) return null;
    const boxW = radius * 1.8, boxD = radius * 1.8;
    if (this._overlapsBox(x, yBase, z, boxW, height, boxD, 0.4)) return null;
    const theme = this.theme;
    const tint = opts.tint || theme.accent2;
    const col = new THREE.Color(tint).multiplyScalar(0.18).add(new THREE.Color(theme.floor).multiplyScalar(0.5));
    const m = mat(col.getHex(), new THREE.Color(tint).multiplyScalar(0.05).getHex());
    const geo = new THREE.CylinderGeometry(radius, radius, height, 14, 1, false);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, yBase + height / 2, z);
    mesh.userData.baseMat = m;
    mesh.userData.wbColor = 0xd8d8d8;
    this.obstacleRoot.add(mesh);
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.01, 0.045, 6, 40), new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.55 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, yBase + height * (0.25 + i * 0.5), z);
      ring.userData.deco = true;
      ring.visible = !this.whitebox;
      this.obstacleRoot.add(ring);
    }
    this.obstacleColliders.push({
      min: { x: x - radius * 0.9, y: yBase, z: z - radius * 0.9 },
      max: { x: x + radius * 0.9, y: yBase + height, z: z + radius * 0.9 },
      kind: 'obstacle',
    });
    return mesh;
  }

  _pipe(x0, z0, x1, z1, y, radius = 0.16) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.5) return;
    const geo = new THREE.CylinderGeometry(radius, radius, len, 6);
    const m = mat(0x0c181c, 0x010506);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    mesh.rotation.z = Math.PI / 2;
    mesh.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    mesh.userData.baseMat = m;
    mesh.userData.wbColor = 0x9a9a9a;
    this.obstacleRoot.add(mesh);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.5, 0.03, 4, 12), new THREE.MeshBasicMaterial({ color: this.theme.accent, transparent: true, opacity: 0.5 }));
    trim.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    trim.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    trim.userData.deco = true;
    trim.visible = !this.whitebox;
    this.obstacleRoot.add(trim);
  }

  // --- layouts -------------------------------------------------------------
  _layoutPillars(rng) {
    const n = 13;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rng.range(-0.2, 0.2);
      const r = rng.range(10.5, 31);
      const w = rng.range(1.6, 3.0);
      const d = rng.range(1.6, 3.0);
      const h = rng.range(4.2, 10.5);
      this._block(Math.cos(a) * r, Math.sin(a) * r, 0, w, h, d, { tint: i % 3 === 0 ? this.theme.accent2 : this.theme.accent });
    }
    for (let i = 0; i < 9; i++) {
      const a = rng.range(0, TAU), r = rng.range(8.5, 30);
      const s = rng.range(2.0, 3.6);
      this._block(Math.cos(a) * r, Math.sin(a) * r, 0, s, rng.range(1.2, 2.8), s, {
        tint: this.theme.accent2, bright: 0.24, wbColor: 0xe4e4e4,
      });
    }
  }

  _layoutWalkways(rng) {
    const y1 = 4.4, y2 = 6.6, y3 = 8.8;
    this._block(-13, -2, y1, 15, 0.6, 3.0, { tint: this.theme.accent, legs: true, wbColor: 0xf2f2f2 });
    this._block(12, 4, y2, 3.0, 0.6, 17, { tint: this.theme.accent2, legs: true, wbColor: 0xf2f2f2 });
    this._block(3, -14, y3, 14, 0.6, 2.6, { tint: this.theme.accent2, legs: true, wbColor: 0xf2f2f2 });
    // stepping crates up to the first walkway
    this._block(-20, -2, 0, 3.2, 2.0, 3.2, { tint: this.theme.accent2, wbColor: 0xe8e8e8 });
    this._block(-16.5, -2, 0, 3.2, 3.4, 3.2, { tint: this.theme.accent2, wbColor: 0xe8e8e8 });
    this._block(12, 13, 0, 3.0, 2.4, 3.0, { tint: this.theme.accent, wbColor: 0xe8e8e8 });
    this._block(12, 10, 0, 3.0, 4.4, 2.6, { tint: this.theme.accent, wbColor: 0xe8e8e8 });
    this._block(3, -19, 0, 3.0, 3.0, 3.0, { tint: this.theme.accent, wbColor: 0xe8e8e8 });
    for (let i = 0; i < 6; i++) {
      const a = rng.range(0, TAU), r = rng.range(9, 29);
      this._block(Math.cos(a) * r, Math.sin(a) * r, 0, rng.range(1.6, 2.8), rng.range(1.0, 2.6), rng.range(1.6, 2.8), {
        tint: this.theme.accent2,
      });
    }
  }

  _layoutTerraces(rng) {
    for (let ring = 0; ring < 4; ring++) {
      const count = 7 + ring;
      const radius = 10.5 + ring * 4.4;
      const y = 1.4 + ring * 1.35;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU + ring * 0.6 + rng.range(-0.06, 0.06);
        const w = rng.range(3.4, 5.6);
        const d = rng.range(2.2, 3.0);
        this._block(Math.cos(a) * radius, Math.sin(a) * radius, y, w, 0.55, d, {
          tint: ring % 2 === 0 ? this.theme.accent : this.theme.accent2,
          legs: ring > 0,
          pad: 0.35,
          wbColor: 0xf0f0f0,
        });
      }
    }
    for (let i = 0; i < 5; i++) {
      const a = rng.range(0, TAU), r = rng.range(10, 29);
      this._block(Math.cos(a) * r, Math.sin(a) * r, 0, 1.7, rng.range(2.4, 5.2), 1.7, { tint: this.theme.accent });
    }
  }

  _layoutContainers(rng) {
    const colors = [this.theme.accent, this.theme.accent2, 0xffc247];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + rng.range(-0.25, 0.25);
      const r = rng.range(10.5, 29);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const stack = rng.int(2, 3);
      for (let s = 0; s < stack; s++) {
        const w = 3.5, d = 2.3, h = 2.15;
        this._block(x + rng.range(-0.15, 0.15), z + rng.range(-0.15, 0.15), s * h, w, h * 0.96, d, {
          tint: colors[(i + s) % colors.length],
          strip: s === stack - 1,
          pad: 0.1,
          wbColor: 0xe0e0e0,
        });
      }
    }
    for (let i = 0; i < 5; i++) {
      const a = rng.range(0, TAU), r = rng.range(9, 28);
      this._block(Math.cos(a) * r, Math.sin(a) * r, 0, 2.2, rng.range(1.1, 2.2), 2.2, { tint: this.theme.accent2 });
    }
  }

  _layoutTanks(rng) {
    const tanks = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + rng.range(-0.2, 0.2);
      const r = rng.range(11.5, 28);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const rad = rng.range(1.9, 2.9);
      const h = rng.range(4.5, 8.0);
      const m = this._cylinder(x, z, 0, rad, h, { tint: i % 2 ? this.theme.accent : this.theme.accent2 });
      if (m) tanks.push({ x, z, h });
    }
    for (let i = 0; i < tanks.length - 1; i += 2) {
      const a = tanks[i], b = tanks[i + 1];
      if (Math.hypot(a.x - b.x, a.z - b.z) < 22) this._pipe(a.x, a.z, b.x, b.z, Math.min(a.h, b.h) * 0.7 + 0.6, 0.2);
    }
    for (let i = 0; i < 6; i++) {
      const a = rng.range(0, TAU), r = rng.range(8.5, 29);
      this._block(Math.cos(a) * r, Math.sin(a) * r, 0, rng.range(1.6, 2.6), rng.range(1.0, 2.2), rng.range(1.6, 2.6), { tint: this.theme.accent2 });
    }
  }

  _layoutRingwall(rng) {
    const n = 18;
    for (let i = 0; i < n; i++) {
      if (i % 5 === 2) continue;
      const a = (i / n) * TAU;
      const r = 18.5 + Math.sin(i * 2.3) * 2.2;
      const h = rng.range(2.8, 6.4);
      const w = rng.range(3.8, 5.2);
      this._block(Math.cos(a) * r, Math.sin(a) * r, 0, w, h, 1.5, {
        tint: i % 3 === 0 ? this.theme.accent2 : this.theme.accent,
        wbColor: 0xd8d8d8,
        pad: 0.4,
      });
    }
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + 0.3;
      const r = rng.range(9.5, 30);
      this._block(Math.cos(a) * r, Math.sin(a) * r, 0, rng.range(1.8, 3.2), rng.range(1.1, 3.0), rng.range(1.8, 3.2), {
        tint: this.theme.accent2,
      });
    }
  }

  _layoutBossArena(rng) {
    // Open kill floor for the Security Node. Keep the central lane and the
    // three battery pads clear; only low cover at the outer rim.
    const covers = [
      [-27, -5, 4.4, 1.8], [27, -5, 4.4, 1.8],
      [-29, 15, 3.8, 1.4], [29, 15, 3.8, 1.4],
      [-19, 28, 4.8, 2.0], [19, 28, 4.8, 2.0],
      [-11, -27, 4.0, 1.6], [11, -27, 4.0, 1.6],
    ];
    for (const [x, z, w, h] of covers) {
      this._block(x + rng.range(-0.4, 0.4), z + rng.range(-0.4, 0.4), 0, w, h, 2.4, {
        tint: this.theme.accent2, bright: 0.28, wbColor: 0xdedede,
      });
    }
    // tall frames at the far left/right, outside the laser lane
    for (const x of [-31, 31]) {
      this._block(x, 4, 0, 1.2, 5.2, 5.2, {
        tint: this.theme.accent, bright: 0.22, wbColor: 0xf0f0f0,
      });
    }
  }

  _addFloorDecals(rng) {
    const tint = this.theme.accent;
    const dark = new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.22 });
    for (let i = 0; i < 6; i++) {
      const a = rng.range(0, TAU);
      const r = rng.range(10, 30);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(rng.range(1.4, 3.0), 0.012, 0.1), dark);
      bar.position.set(Math.cos(a) * r, 0.02, Math.sin(a) * r);
      bar.rotation.y = rng.range(0, TAU);
      bar.userData.deco = true;
      bar.visible = !this.whitebox;
      this.obstacleRoot.add(bar);
    }
  }

  // =========================================================================
  // elevator state
  // =========================================================================
  _setElevatorLight(state) {
    this.elevatorState = state;
    const c = state === 'green' ? 0x4dffb0 : state === 'amber' ? 0xffc247 : state === 'cyan' ? 0x5ff0ff : 0xff2a3c;
    const dim = state === 'green' ? 0x2ad08a : state === 'amber' ? 0xd8a82a : state === 'cyan' ? 0x2ab8c8 : 0xc22836;
    this.elevatorLight = c;
    this.doorLightMat.color.setHex(c);
    this.doorFrameMat.color.setHex(c);
    this.towerBandMat.color.setHex(dim);
    this.elevTrimMat.color.setHex(state === 'green' ? 0x4dffb0 : state === 'amber' ? 0xffc247 : state === 'cyan' ? 0x5ff0ff : this.theme.accent2);
    this.elevPoint.color.setHex(c);
    this.elevOuter.color.setHex(c);
    this._drawSign(this.floor, state === 'green' || state === 'cyan');
  }

  _applyElevatorStateColor() {
    if (this.ride) this._setElevatorLight(this.ride.phase === 'travel' ? 'cyan' : 'amber');
    else if (this.cleared) this._setElevatorLight('green');
    else this._setElevatorLight('red');
  }

  setCleared(flag) {
    if (flag && !this.cleared) {
      this.cleared = true;
      this.doorTarget = 1;
      this._setElevatorLight('green');
      this.needsExit = false;
      if (this.audio) {
        this.audio.play('ding');
        this.audio.play('door');
      }
    } else if (!flag) {
      this.cleared = false;
      this.doorTarget = 0;
      this._setElevatorLight('red');
    }
  }

  isInsideElevator(pos) {
    return Math.abs(pos.x) < 2.25 && Math.abs(pos.z) < 2.25 && pos.y < 30;
  }

  isNearDoor(pos) {
    return Math.abs(pos.x) < 2.4 && pos.z > 2.0 && pos.z < 5.5;
  }

  requestRide() {
    if (this.ride || !this.cleared || this.doorAnim < 0.85 || this.needsExit) return false;
    this.ride = { phase: 'closing', t: 0, rebuilt: false, pendingFloor: this.floor + 1 };
    this.doorTarget = 0;
    this._setElevatorLight('amber');
    if (this.audio) this.audio.play('door');
    if (this.onRideStart) this.onRideStart();
    return true;
  }

  closeDoors() {
    if (this.ride) return;
    this.doorTarget = 0;
    this.needsExit = false;
    if (this.audio) this.audio.play('door');
  }

  update(dt, playerPos) {
    this.time += dt;
    const prevDoor = this.doorAnim;
    if (this.doorAnim < this.doorTarget) {
      this.doorAnim = Math.min(1, this.doorAnim + dt / 0.55);
    } else if (this.doorAnim > this.doorTarget) {
      this.doorAnim = Math.max(0, this.doorAnim - dt / 0.45);
    }
    this._updateDoorTransforms();

    if (prevDoor < 0.98 && this.doorAnim >= 0.98 && this.audio) this.audio.play('ding');

    // ride sequence: close 3s, rebuild the floor while sealed, open
    if (this.ride) {
      const r = this.ride;
      if (r.phase === 'closing') {
        if (this.doorAnim <= 0.001) {
          if (playerPos && !this.isInsideElevator(playerPos)) {
            // the player backed out before the doors sealed: cancel the ascent
            this.ride = null;
            this.cleared = true;
            this.doorTarget = 1;
            this._setElevatorLight('green');
            if (this.onRideAbort) this.onRideAbort();
          } else {
            r.phase = 'travel';
            r.t = 0;
            this._setElevatorLight('cyan');
            if (this.audio) this.audio.play('elevator');
          }
        }
      } else if (r.phase === 'travel') {
        r.t += dt;
        if (!r.rebuilt && r.t >= 1.2) {
          r.rebuilt = true;
          this._prepareFloor(r.pendingFloor);
        }
        if (r.t >= 2.55) {
          r.phase = 'arriving';
          this.floor = r.pendingFloor;
          this.cleared = false;
          this.doorTarget = 1;
          this.needsExit = true;
          this.closeTimer = 0;
          this._setElevatorLight('red');
          if (this.audio) this.audio.play('ding');
          if (this.onRideArrive) this.onRideArrive(this.floor);
          this.ride = null;
        }
      }
    }

    // close doors after the player has left the newly-arrived floor's elevator
    if (this.needsExit && playerPos) {
      if (!this.isInsideElevator(playerPos) && !this.isNearDoor(playerPos)) {
        this.closeTimer += dt;
        if (this.closeTimer > 0.9 && this.doorAnim > 0.98) this.closeDoors();
      } else {
        this.closeTimer = 0;
      }
    }

    // pulsing/motion
    for (const r of this.spinRings) r.obj.rotation.z += dt * r.speed;
    if (!this.cleared && !this.ride) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 3.2);
      this.elevPoint.intensity = 22 + pulse * 26;
      this.elevOuter.intensity = 16 + pulse * 18;
    } else if (this.ride) {
      this.elevPoint.intensity = 40;
      this.elevOuter.intensity = 30;
    } else {
      this.elevPoint.intensity = 62;
      this.elevOuter.intensity = 45;
    }
    for (let i = 0; i < this.floorRings.length; i++) {
      const m = this.floorRings[i].material;
      m.opacity = 0.22 + 0.16 * Math.sin(this.time * 1.5 - i * 0.8);
    }
    for (let i = 0; i < this.wallLights.length; i++) {
      this.wallLights[i].opacity = 0.11 + 0.05 * Math.sin(this.time * 0.9 + i);
    }

    for (const p of this.jumpPads) {
      p.pulse = Math.max(0, p.pulse - dt * 1.8);
      const t = this.time * 2.4 + p.phase;
      const wave = 0.5 + 0.5 * Math.sin(t);
      p.ringMat.opacity = 0.5 + wave * 0.35 + p.pulse * 0.5;
      p.ring.scale.setScalar(1 + wave * 0.03 + p.pulse * 0.08);
      p.innerMat.opacity = 0.22 + wave * 0.18;
      p.coreMat.opacity = 0.1 + wave * 0.13 + p.pulse * 0.24;
      p.haloMat.opacity = 0.25 + wave * 0.28 + p.pulse * 0.4;
      p.halo.position.y = 1.02 + Math.sin(t * 0.72) * 0.18 + p.pulse * 0.25;
      p.halo.scale.setScalar(1 + wave * 0.045 + p.pulse * 0.12);
      p.markerMat.opacity = 0.45 + wave * 0.4 + p.pulse * 0.4;
      p.marker.position.y = 2.12 + Math.sin(t * 0.9) * 0.16 + p.pulse * 0.3;
      p.marker.rotation.y += dt * 1.3;
    }
  }

  _prepareFloor(floor) {
    this.floor = floor;
    this.themeIndex = (floor - 1) % THEMES.length;
    this.theme = THEMES[this.themeIndex];
    this._applyTheme();
    this._generateObstacles(floor);
  }

  _updateDoorTransforms() {
    const a = this.doorAnim;
    if (this.doorBottom) this.doorBottom.position.y = 0.85 - 1.7 * a;
    if (this.doorTop) this.doorTop.position.y = 2.55 + 1.7 * a;
  }

  getDoorColliders() {
    const a = this.doorAnim;
    if (a > 0.97) return [];
    return [
      { min: { x: -ELEV.doorW / 2, y: -1.7 * a, z: 3.3 }, max: { x: ELEV.doorW / 2, y: 1.7 - 1.7 * a, z: 3.58 } },
      { min: { x: -ELEV.doorW / 2, y: 1.7 + 1.7 * a, z: 3.3 }, max: { x: ELEV.doorW / 2, y: ELEV.doorH + 1.7 * a, z: 3.58 } },
    ];
  }

  getColliders() {
    return this.colliders.concat(this.obstacleColliders, this.dynamicColliders, this.getDoorColliders());
  }

  setDynamicColliders(list) {
    this.dynamicColliders = list || [];
  }

  // =========================================================================
  // whitebox debug
  // =========================================================================
  setWhitebox(on) {
    this.whitebox = on;
    this.root.traverse((o) => {
      if (o.userData.deco) {
        o.visible = !on && o.userData.baseVisible !== false;
      } else if (o.isMesh && o.userData.baseMat) {
        o.material = on ? whiteMat(o.userData.wbColor || 0xcccccc) : o.userData.baseMat;
      }
    });
    this.wbGrid.visible = on;
    this.fog.density = on ? 0.006 : 0.0205;
    if (on) {
      this.ambient.color.setHex(0xffffff);
      this.ambient.intensity = 0.38;
      this.hemi.color.setHex(0xffffff);
      this.hemi.groundColor.setHex(0x303030);
      this.hemi.intensity = 0.8;
      this.dir.color.setHex(0xffffff);
      this.dir.intensity = 1.6;
      this.lightA.color.setHex(0xffffff);
      this.lightA.intensity = 60;
      this.lightB.color.setHex(0xdddddd);
      this.lightB.intensity = 45;
    } else {
      this._applyTheme();
    }
    this.scene.background = null;
    this._applyElevatorStateColor();
  }

  _applyWhiteboxTo(group) {
    group.traverse((o) => {
      if (o.userData.deco) o.visible = false;
      else if (o.isMesh && o.userData.baseMat) o.material = whiteMat(o.userData.wbColor || 0xcccccc);
    });
  }

  // =========================================================================
  // queries
  // =========================================================================
  heightAt(x, z) {
    let h = 0;
    for (const b of this.obstacleColliders.concat(this.dynamicColliders)) {
      if (x >= b.min.x - 0.2 && x <= b.max.x + 0.2 && z >= b.min.z - 0.2 && z <= b.max.z + 0.2) {
        if (b.max.y > h && b.max.y < 12) h = b.max.y;
      }
    }
    return h;
  }

  isFreeSpot(x, z, radius = 0.8) {
    if (Math.hypot(x, z) > ARENA_RADIUS - radius - 0.5) return false;
    if (Math.abs(x) < ELEV.half + radius + 0.3 && Math.abs(z) < ELEV.half + radius + 0.3) return false;
    for (const b of this.obstacleColliders.concat(this.dynamicColliders)) {
      const cx = clamp(x, b.min.x, b.max.x);
      const cz = clamp(z, b.min.z, b.max.z);
      if ((x - cx) ** 2 + (z - cz) ** 2 < radius * radius && b.min.y < 1.8) return false;
    }
    return true;
  }

  findSpawnPoint(playerPos, rng, minR = 11, maxR = 23) {
    for (let i = 0; i < 24; i++) {
      const a = rng.range(0, TAU);
      const r = rng.range(minR, maxR);
      const x = playerPos.x + Math.cos(a) * r;
      const z = playerPos.z + Math.sin(a) * r;
      if (Math.hypot(x, z) > ARENA_RADIUS - 2) continue;
      if (Math.abs(x) < 4.4 && Math.abs(z) < 4.4) continue;
      if (this.isFreeSpot(x, z, 0.9)) {
        return { x, y: this.heightAt(x, z), z };
      }
    }
    return null;
  }

  getPlayerSpawn(rng) {
    const clear = [];
    const any = [];
    for (let i = 0; i < 18; i++) {
      const a = rng.range(0, TAU);
      const r = rng.range(25, 30.5);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (!this.isFreeSpot(x, z, 1.9)) continue;
      if (this.floor % 10 === 0) {
        const avoid = [[-14, 4], [14, 4], [-16, 20]];
        if (avoid.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < 6.5)) continue;
      }
      const yaw = Math.atan2(x, z);
      const cand = { x, z, yaw };
      any.push(cand);
      // prefer a spawn with a clear view toward the chamber center
      const dx = -x / r, dz = -z / r;
      const blocked = segmentBlocked(x, 1.6, z, x + dx * 11, 1.6, z + dz * 11, this.obstacleColliders);
      if (!blocked) clear.push(cand);
    }
    if (clear.length) return clear[(rng.next() * clear.length) | 0];
    if (any.length) return any[(rng.next() * any.length) | 0];
    // fallback: search a ring
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * TAU;
      const x = Math.cos(a) * 28, z = Math.sin(a) * 28;
      if (this.isFreeSpot(x, z, 1.9)) return { x, z, yaw: Math.atan2(x, z) };
    }
    return { x: 0, z: 26, yaw: 0 };
  }

  // ray vs arena shell supplement for hitscan
  clipRayToArena(ox, oy, oz, dx, dy, dz, maxT) {
    let t = maxT;
    // cylinder wall
    const a = dx * dx + dz * dz;
    if (a > 1e-8) {
      const b = 2 * (ox * dx + oz * dz);
      const c = ox * ox + oz * oz - (ARENA_RADIUS - 0.05) ** 2;
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const t0 = (-b + Math.sqrt(disc)) / (2 * a);
        if (t0 > 0 && t0 < t) t = t0;
      }
    }
    if (dy < -1e-6) {
      const tf = (0.02 - oy) / dy;
      if (tf > 0 && tf < t) t = tf;
    }
    if (dy > 1e-6) {
      const tc = (ARENA_HEIGHT - 0.02 - oy) / dy;
      if (tc > 0 && tc < t) t = tc;
    }
    return t;
  }
}
