import * as THREE from 'three';
import { GLTFLoader } from './vendor/addons/loaders/GLTFLoader.js';
import { RGBELoader } from './vendor/addons/loaders/RGBELoader.js';

// ---------- settings ----------
const ROUTE = 4000;          // route length (meters)
const ROAD_HALF = 4.6;       // half road width
const LAT_LIMIT = 8.5;       // edge of the playable area
const STEP = 2;              // mesh sampling step (meters)
const FUEL_MAX = 100;
const PUMP_BOOST = 55;
const UP = new THREE.Vector3(0, 1, 0);

const VEHICLES = {
  jeep:   { name: 'জিপ',   note: 'ভারসাম্যপূর্ণ', color: 0xc62828, accent: 0xf9a825, size: [2.0, 0.9, 3.6], cargo: false, accel: 9.0,  maxV: 29, handle: 1.0, fuel: 1.0 },
  pickup: { name: 'পিকআপ', note: 'দ্রুতগামী',     color: 0xf2b705, accent: 0x263238, size: [2.1, 1.0, 4.2], cargo: false, accel: 10.5, maxV: 33, handle: 0.9, fuel: 1.1 },
  truck:  { name: 'ট্রাক', note: 'ভারী, ধীর',     color: 0x1565c0, accent: 0xffd54f, size: [2.4, 1.3, 4.6], cargo: true,  accel: 6.5,  maxV: 25, handle: 0.7, fuel: 1.3 },
};

// ---------- helpers ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261223);
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const toBn = (x) => String(x).replace(/\d/g, (d) => BN_DIGITS[d]);
const $ = (id) => document.getElementById(id);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return String(m).padStart(2, '0') + ':' + s.toFixed(1).padStart(4, '0');
}

// ---------- road math (the route is a curve along -Z) ----------
function roadX(s) { return 60 * Math.sin(s * 0.0031) + 22 * Math.sin(s * 0.0117 + 1.3); }
function roadY(s) { return 28 * Math.sin(s * 0.0019) + 10 * Math.sin(s * 0.0063 + 0.5) + s * 0.018; }
function center(s, out = new THREE.Vector3()) { return out.set(roadX(s), roadY(s), -s); }
const _ta = new THREE.Vector3(), _tb = new THREE.Vector3();
function tangent(s, out = new THREE.Vector3()) {
  center(s + 0.5, _ta); center(s - 0.5, _tb);
  return out.subVectors(_ta, _tb).normalize();
}
function right(t, out = new THREE.Vector3()) { return out.set(-t.z, 0, t.x).normalize(); }
function groundY(s, lat) {
  const base = roadY(s);
  const d = Math.abs(lat) - ROAD_HALF;
  if (d <= 0) return base;
  if (lat < 0) return base + Math.pow(d, 1.2) * 0.42 + 1.5 * Math.sin(s * 0.02 + lat * 0.05); // mountain side
  return base - Math.min(d, 30) * 0.35 + 1.0 * Math.sin(s * 0.03 + lat * 0.04);               // valley side
}

// ---------- renderer / scene ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const FOG_COLOR = new THREE.Color(0xbfd0cc);
scene.background = FOG_COLOR.clone();
scene.fog = new THREE.Fog(FOG_COLOR, 90, 470);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 900);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

scene.add(new THREE.HemisphereLight(0xdff3ff, 0x3b4a2a, 0.8));
const SUN_OFFSET = new THREE.Vector3(-60, 120, 40);
const sun = new THREE.DirectionalLight(0xffe3b0, 2.0);
sun.position.copy(SUN_OFFSET);
sun.castShadow = true;
sun.shadow.mapSize.set(512, 512);
sun.shadow.camera.left = -40;
sun.shadow.camera.right = 40;
sun.shadow.camera.top = 40;
sun.shadow.camera.bottom = -40;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 300;
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.4;
scene.add(sun);
scene.add(sun.target);

// Real sky/light probe (CC0 HDRI from Poly Haven) for natural reflections and light
const pmrem = new THREE.PMREMGenerator(renderer);
new RGBELoader().load('assets/hdr/forest_slope_1k.hdr', (hdr) => {
  scene.environment = pmrem.fromEquirectangular(hdr).texture;
  hdr.dispose();
}, undefined, (e) => console.warn('HDRI load failed', e));

// ---------- textures ----------
function makeRoadTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#5a5955';
  g.fillRect(0, 0, 128, 512);
  for (let i = 0; i < 1200; i++) {
    const v = 70 + Math.floor(Math.random() * 40);
    g.fillStyle = `rgba(${v},${v},${v - 4},0.35)`;
    g.fillRect(Math.random() * 128, Math.random() * 512, 2, 2);
  }
  g.fillStyle = '#e8c547';
  g.fillRect(4, 0, 10, 512);
  g.fillRect(114, 0, 10, 512);
  g.fillStyle = '#f2f2f2';
  for (let y = 0; y < 512; y += 128) g.fillRect(61, y + 16, 6, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeShadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.6)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// ---------- world ----------
function buildRoad() {
  const rows = Math.floor(ROUTE / STEP) + 2;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < rows; i++) {
    const s = i * STEP;
    const c = center(s);
    const r = right(tangent(s));
    const L = c.clone().addScaledVector(r, -ROAD_HALF);
    const R = c.clone().addScaledVector(r, ROAD_HALF);
    pos.push(L.x, L.y + 0.03, L.z, R.x, R.y + 0.03, R.z);
    uv.push(0, s / 10, 1, s / 10);
  }
  for (let i = 0; i < rows - 1; i++) {
    const a = i * 2, b = a + 1, c2 = a + 2, d = a + 3;
    idx.push(a, c2, b, b, c2, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: makeRoadTexture(), roughness: 0.95, side: THREE.DoubleSide });
  { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; scene.add(m); }
}

function buildTerrain(sign) {
  const lats = [4.3, 5.0, 6.5, 8.5, 11, 15, 21, 30, 42, 60, 90].map((v) => v * sign);
  const rows = Math.floor(ROUTE / STEP) + 2;
  const cols = lats.length;
  const pos = [], col = [], idx = [];
  const cGrass = new THREE.Color(0x7aa34a);
  const cForest = new THREE.Color(0x2c5d2c);
  const cDry = new THREE.Color(0x9c8650);
  const tmp = new THREE.Color();
  for (let i = 0; i < rows; i++) {
    const s = i * STEP;
    const c = center(s);
    const r = right(tangent(s));
    for (let j = 0; j < cols; j++) {
      const lat = lats[j];
      const y = groundY(s, lat);
      const p = c.clone().addScaledVector(r, lat);
      p.y = y;
      pos.push(p.x, p.y, p.z);
      const h = y - c.y;
      tmp.copy(cGrass).lerp(cForest, clamp01(h / 18));
      tmp.lerp(cDry, clamp01((h - 20) / 20) * 0.6);
      const k = 0.92 + rand() * 0.16;
      col.push(tmp.r * k, tmp.g * k, tmp.b * k);
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j, b = a + 1, c3 = a + cols, d = c3 + 1;
      idx.push(a, b, c3, b, d, c3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; scene.add(m); }
}

// ---------- real 3D nature models (CC0, Poly Haven + simplified) ----------
const gltfLoader = new GLTFLoader();
function loadModel(url) {
  return new Promise((resolve, reject) => gltfLoader.load(url, resolve, undefined, reject));
}
// Scale a model so its height is targetH and its base sits on y=0
function normalise(gltfScene, targetH) {
  const box = new THREE.Box3().setFromObject(gltfScene);
  const size = new THREE.Vector3();
  box.getSize(size);
  const s = targetH / Math.max(0.001, size.y);
  gltfScene.scale.setScalar(s);
  gltfScene.position.y = -box.min.y * s;
  const holder = new THREE.Group();
  holder.add(gltfScene);
  holder.traverse((o) => { if (o.isMesh) { o.receiveShadow = true; } });
  return holder;
}

async function buildNature() {
  try {
    const [ta, tb, tc, rb, rk] = await Promise.all([
      loadModel('assets/low/tree_a.glb'),
      loadModel('assets/low/tree_b.glb'),
      loadModel('assets/low/tree_c.glb'),
      loadModel('assets/models/boulder_01/boulder_01_1k.gltf'),
      loadModel('assets/models/rock_07/rock_07_1k.gltf'),
    ]);
    const trees = [normalise(ta.scene, 12), normalise(tb.scene, 10), normalise(tc.scene, 11)];
    const rockProtos = [normalise(rb.scene, 2.2), normalise(rk.scene, 1.6)];
    const group = new THREE.Group();
    scene.add(group);

    for (let i = 0; i < 80; i++) {
      const s = rand() * ROUTE;
      const side = rand() < 0.5 ? -1 : 1;
      const lat = side * (ROAD_HALF + 4 + Math.pow(rand(), 1.4) * 55);
      const c = center(s), r = right(tangent(s));
      const p = c.clone().addScaledVector(r, lat);
      p.y = groundY(s, lat);
      const obj = trees[i % trees.length].clone();
      obj.position.copy(p);
      obj.rotation.y = rand() * Math.PI * 2;
      obj.scale.multiplyScalar(0.8 + rand() * 0.6);
      group.add(obj);
    }
    for (let i = 0; i < 20; i++) {
      const s = rand() * ROUTE;
      const side = rand() < 0.5 ? -1 : 1;
      const lat = side * (ROAD_HALF + 1.5 + rand() * 18);
      const c = center(s), r = right(tangent(s));
      const p = c.clone().addScaledVector(r, lat);
      p.y = groundY(s, lat);
      const obj = rockProtos[i % rockProtos.length].clone();
      obj.position.copy(p);
      obj.rotation.y = rand() * Math.PI * 2;
      obj.scale.multiplyScalar(0.7 + rand() * 1.1);
      group.add(obj);
    }
  } catch (e) {
    console.warn('Nature models failed to load', e);
  }
}

const rocks = [];
const coins = [];
const pumps = [];
let carRoot = null;
let carWheels = [];
const shadowTex = makeShadowTexture();

function buildObstacles() {
  // rocks on the road
  const rockGeo = new THREE.DodecahedronGeometry(0.9, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: 1, flatShading: true });
  for (let s = 260; s < ROUTE - 300; s += 120 + rand() * 150) {
    const lat = (rand() - 0.5) * 6.4;
    const c = center(s), r = right(tangent(s));
    const mesh = new THREE.Mesh(rockGeo, rockMat);
    const p = c.clone().addScaledVector(r, lat);
    mesh.position.set(p.x, p.y + 0.4, p.z);
    mesh.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    const k = 0.8 + rand() * 0.6;
    mesh.scale.set(k, k, k);
    scene.add(mesh);
    rocks.push({ s, lat, mesh, hit: false, home: mesh.position.clone() });
  }

  // coins in groups of six
  const coinGeo = new THREE.TorusGeometry(0.55, 0.16, 8, 16);
  const coinMat = new THREE.MeshStandardMaterial({ color: 0xffc83d, metalness: 0.8, roughness: 0.25, emissive: 0x5a3a00, emissiveIntensity: 0.6 });
  for (let s0 = 80; s0 < ROUTE - 80; s0 += 90 + rand() * 120) {
    const lat = (rand() - 0.5) * 5;
    for (let k = 0; k < 6; k++) {
      const s = s0 + k * 5;
      const c = center(s), r = right(tangent(s));
      const mesh = new THREE.Mesh(coinGeo, coinMat);
      const p = c.clone().addScaledVector(r, lat);
      mesh.position.set(p.x, p.y + 1.2, p.z);
      scene.add(mesh);
      coins.push({ s, lat, mesh, done: false });
    }
  }

  // fuel pumps on the right side of the road
  const pumpGeo = new THREE.BoxGeometry(0.9, 1.3, 0.7);
  const pumpMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.5 });
  const topMat = new THREE.MeshStandardMaterial({ color: 0xd32f2f, roughness: 0.5 });
  const screenMat = new THREE.MeshStandardMaterial({ color: 0x0b2b1a, emissive: 0x2ecc71, emissiveIntensity: 0.7 });
  for (let s = 500; s < ROUTE - 200; s += 800) {
    const lat = ROAD_HALF + 2.2;
    const c = center(s), t = tangent(s), r = right(t);
    const p = c.clone().addScaledVector(r, lat);
    p.y = groundY(s, lat);
    const g = new THREE.Group();
    const base = new THREE.Mesh(pumpGeo, pumpMat); base.position.y = 0.65; g.add(base);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.25, 0.72), topMat); top.position.y = 1.4; g.add(top);
    const scr = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.45, 0.05), screenMat); scr.position.set(0, 0.9, 0.37); g.add(scr);
    g.position.copy(p);
    g.lookAt(p.clone().add(t));
    scene.add(g);
    pumps.push({ s, used: false });
  }

  // finish arch
  const fc = center(ROUTE), ft = tangent(ROUTE);
  const arch = new THREE.Group();
  arch.position.copy(fc);
  arch.lookAt(fc.clone().sub(ft));
  const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 6, 0.6), postMat);
    post.position.set(sx * (ROAD_HALF + 0.8), 3, 0);
    arch.add(post);
  }
  const bc = document.createElement('canvas');
  bc.width = 1024; bc.height = 160;
  const bg = bc.getContext('2d');
  for (let x = 0; x < 1024; x += 40) for (let y = 0; y < 160; y += 40) {
    bg.fillStyle = ((x / 40 + y / 40) % 2) ? '#111' : '#f5f5f5';
    bg.fillRect(x, y, 40, 40);
  }
  bg.fillStyle = 'rgba(0,0,0,0.55)';
  bg.fillRect(250, 40, 524, 80);
  bg.fillStyle = '#ffd45c';
  bg.font = 'bold 72px "Noto Sans Bengali", sans-serif';
  bg.textAlign = 'center';
  bg.textBaseline = 'middle';
  bg.fillText('শেষ লাইন', 512, 82);
  const bannerTex = new THREE.CanvasTexture(bc);
  bannerTex.colorSpace = THREE.SRGBColorSpace;
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry((ROAD_HALF + 0.8) * 2, 1.6),
    new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.6, side: THREE.DoubleSide })
  );
  banner.position.y = 5.8;
  arch.add(banner);
  scene.add(arch);
}

function buildWorld() {
  buildRoad();
  buildTerrain(-1);
  buildTerrain(1);
  buildNature();
  buildObstacles();
}

// ---------- car ----------
function buildCar(def) {
  const g = new THREE.Group(); // front of the car faces +Z
  const [w, h, l] = def.size;
  const clear = 0.55;
  const paint = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.45, metalness: 0.05 });
  const accent = new THREE.MeshStandardMaterial({ color: def.accent, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d1d1d, roughness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x22313b, roughness: 0.15, metalness: 0.4 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf1efe8, roughness: 0.6 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff3c4, emissive: 0xffe9a0, emissiveIntensity: 0.8 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xb71c1c, emissive: 0x7a0000, emissiveIntensity: 0.6 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x8d6e4a, roughness: 0.9 });
  const leaf = new THREE.MeshStandardMaterial({ color: 0x4caf50, roughness: 0.9 });

  const add = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };

  // body + side stripes
  add(new THREE.BoxGeometry(w, h, l), paint, 0, clear + h / 2, 0);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.02, 0.18, l * 0.9), accent, sx * (w / 2 + 0.01), clear + h * 0.6, 0);

  // cabin, windows, roof
  const cargo = def.cargo;
  const cabH = h * 0.85;
  const cabL = l * (cargo ? 0.4 : 0.5);
  const cabZ = cargo ? l * 0.18 : -l * 0.12;
  const cabY = clear + h + cabH / 2;
  add(new THREE.BoxGeometry(w * 0.92, cabH, cabL), paint, 0, cabY, cabZ);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.03, cabH * 0.55, cabL * 0.8), glass, sx * (w * 0.46 + 0.01), cabY + cabH * 0.08, cabZ);
  add(new THREE.BoxGeometry(w * 0.86, cabH * 0.5, 0.03), glass, 0, cabY + cabH * 0.1, cabZ + cabL / 2 + 0.01);
  add(new THREE.BoxGeometry(w * 0.95, 0.08, cabL * 1.02), white, 0, cabY + cabH / 2 + 0.04, cabZ);

  // grille, bumpers, lights
  add(new THREE.BoxGeometry(w * 0.6, h * 0.45, 0.05), dark, 0, clear + h * 0.45, l / 2 + 0.02);
  add(new THREE.BoxGeometry(w * 1.04, 0.28, 0.3), dark, 0, clear + 0.15, l / 2 + 0.08);
  add(new THREE.BoxGeometry(w * 1.04, 0.28, 0.3), dark, 0, clear + 0.15, -l / 2 - 0.08);
  for (const sx of [-1, 1]) {
    add(new THREE.SphereGeometry(0.2, 10, 8), headMat, sx * w * 0.32, clear + h * 0.55, l / 2 + 0.02);
    add(new THREE.BoxGeometry(0.4, 0.22, 0.06), tailMat, sx * w * 0.32, clear + h * 0.6, -l / 2 - 0.02);
  }

  // truck cargo with bundles
  if (cargo) {
    add(new THREE.BoxGeometry(w * 0.96, 0.9, l * 0.42), wood, 0, clear + h + 0.45, -l * 0.25);
    for (let i = 0; i < 6; i++) {
      add(new THREE.SphereGeometry(0.45, 8, 6), leaf, (rand() - 0.5) * w * 0.7, clear + h + 1.1 + rand() * 0.2, -l * 0.35 + rand() * l * 0.2);
    }
  }

  // wheels (rotated so they spin around X)
  const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.4, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.42, 10);
  hubGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const wg = new THREE.Group();
      wg.position.set(sx * (w / 2 + 0.12), 0.5, sz * l * 0.32);
      wg.add(new THREE.Mesh(wheelGeo, dark), new THREE.Mesh(hubGeo, white));
      g.add(wg);
      wheels.push(wg);
    }
  }

  // blob shadow
  const sh = new THREE.Mesh(
    new THREE.PlaneGeometry(w * 2.2, l * 1.6),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  );
  sh.rotation.x = -Math.PI / 2;
  sh.position.y = 0.03;
  g.add(sh);

  return { group: g, wheels };
}

// ---------- real car models (CC0, Mint.gg) ----------
// Both models have their front on +Z, the same as the game's car.
const MODEL_SCALE = { jeep: 1.0, pickup: 1.0, truck: 1.0 };
const MODEL_FOR = { jeep: 'pickup', pickup: 'pickup', truck: 'container' };
const carProtos = {}; // 'pickup' | 'container' -> { scene, minY, lenZ }

function prepareProto(gltfScene) {
  const box = new THREE.Box3().setFromObject(gltfScene);
  return { scene: gltfScene, minY: box.min.y, lenZ: box.max.z - box.min.z };
}

function buildCarFromModel(def) {
  const proto = carProtos[MODEL_FOR[def.key]];
  const g = new THREE.Group();
  const m = proto.scene.clone(true);
  const s = (def.size[2] / proto.lenZ) * (MODEL_SCALE[def.key] || 1);
  m.scale.setScalar(s);
  m.position.y = -proto.minY * s; // lift so the wheels sit on the road
  m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.add(m);
  const sh = new THREE.Mesh(
    new THREE.PlaneGeometry(def.size[0] * 2.2, def.size[2] * 1.6),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  );
  sh.rotation.x = -Math.PI / 2;
  sh.position.y = 0.03;
  g.add(sh);
  return { group: g, wheels: [] };
}

function setCar(key) {
  if (carRoot) scene.remove(carRoot);
  const def = Object.assign({ key }, VEHICLES[key]);
  const built = carProtos[MODEL_FOR[key]] ? buildCarFromModel(def) : buildCar(def);
  carRoot = built.group;
  carWheels = built.wheels;
  scene.add(carRoot);
}

async function loadCar() {
  try {
    const [pick, cont] = await Promise.all([
      loadModel('assets/car/car.glb'),
      loadModel('assets/truck/container-truck.glb'),
    ]);
    carProtos.pickup = prepareProto(pick.scene);
    carProtos.container = prepareProto(cont.scene);
    setCar(state.vehicle);
  } catch (e) {
    console.warn('Car models failed to load, using the built-in car', e);
  }
}

// ---------- game state ----------
const state = {
  mode: 'menu',          // menu | playing | paused | over
  vehicle: 'jeep',
  s: 0, lat: 0, v: 0,
  fuel: FUEL_MAX, coins: 0, time: 0,
  shake: 0, msgT: 0,
};
let best = null;
try { best = JSON.parse(localStorage.getItem('pahar-rush-best')); } catch (e) { best = null; }
let camBase = new THREE.Vector3();
let camInit = false;

const touch = { gas: false, brake: false, left: false, right: false };
const keys = new Set();

// ---------- audio (simple engine hum + beeps) ----------
let audioCtx = null, engineOsc = null, engineGain = null;
function ensureAudio() {
  if (audioCtx) { audioCtx.resume && audioCtx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  audioCtx = new AC();
  engineOsc = audioCtx.createOscillator();
  engineOsc.type = 'sawtooth';
  const filt = audioCtx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.value = 650;
  engineGain = audioCtx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(filt).connect(engineGain).connect(audioCtx.destination);
  engineOsc.start();
}
function updateAudio() {
  if (!audioCtx) return;
  const sp = Math.min(1, state.v / VEHICLES[state.vehicle].maxV);
  const t = audioCtx.currentTime;
  engineOsc.frequency.setTargetAtTime(55 + sp * 90, t, 0.05);
  engineGain.gain.setTargetAtTime(state.mode === 'playing' ? 0.035 + sp * 0.035 : 0, t, 0.1);
}
function beep(freq = 660, dur = 0.12) {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.12, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(audioCtx.destination);
  o.start(t);
  o.stop(t + dur);
}

// ---------- input ----------
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyR' && state.mode !== 'menu') startGame();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

document.querySelectorAll('[data-k]').forEach((btn) => {
  const k = btn.dataset.k;
  const on = (e) => { e.preventDefault(); touch[k] = true; btn.classList.add('on'); };
  const off = (e) => { e.preventDefault(); touch[k] = false; btn.classList.remove('on'); };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('pointerleave', off);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
});

function readInput() {
  const any = (...codes) => codes.some((c) => keys.has(c));
  const left = touch.left || any('ArrowLeft', 'KeyA');
  const right = touch.right || any('ArrowRight', 'KeyD');
  return {
    gas: touch.gas || any('ArrowUp', 'KeyW'),
    brake: touch.brake || any('ArrowDown', 'KeyS', 'Space'),
    steer: (right ? 1 : 0) - (left ? 1 : 0),
  };
}

// ---------- HUD helpers ----------
function show(id) { $(id).classList.remove('hidden'); }
function hide(id) { $(id).classList.add('hidden'); }
function showMsg(text, dur = 1.8) {
  $('msg').textContent = text;
  $('msg').classList.add('show');
  state.msgT = dur;
}
function updateHUD() {
  const def = VEHICLES[state.vehicle];
  $('dist').textContent = toBn(Math.max(0, Math.round(ROUTE - state.s)));
  $('speed').textContent = toBn(Math.round(state.v * 3.6));
  $('coins').textContent = toBn(state.coins);
  $('time').textContent = toBn(fmtTime(state.time));
  const f = Math.max(0, state.fuel) / FUEL_MAX;
  $('fuelBar').style.width = (f * 100).toFixed(1) + '%';
  $('fuelBar').style.background = f < 0.25 ? '#ff5252' : f < 0.5 ? '#ffb300' : '#7cd152';
  if (state.msgT > 0) {
    state.msgT -= 1 / 60;
    if (state.msgT <= 0) $('msg').classList.remove('show');
  }
  void def;
}

// ---------- game flow ----------
function resetRun() {
  state.s = 0; state.lat = 0; state.v = 0;
  state.fuel = FUEL_MAX; state.coins = 0; state.time = 0; state.shake = 0; state.msgT = 0;
  $('msg').classList.remove('show');
  for (const c of coins) { c.done = false; c.mesh.visible = true; }
  for (const r of rocks) { r.hit = false; r.mesh.visible = true; }
  for (const p of pumps) p.used = false;
  camInit = false;
}

function startGame() {
  ensureAudio();
  resetRun();
  hide('menu'); hide('end'); hide('pause');
  show('hud');
  state.mode = 'playing';
}

function showMenu() {
  state.mode = 'menu';
  resetRun();
  hide('hud'); hide('pause'); hide('end');
  show('menu');
  $('best').textContent = best != null ? toBn(fmtTime(best)) : '—';
  setCar(state.vehicle);
}

function togglePause() {
  if (state.mode === 'playing') {
    state.mode = 'paused';
    show('pause');
  } else if (state.mode === 'paused') {
    state.mode = 'playing';
    hide('pause');
  }
}

function finish(win) {
  state.mode = 'over';
  const score = state.coins * 10 + Math.round(Math.min(state.s, ROUTE) / 10) + (win ? 300 : 0);
  $('endTitle').textContent = win ? 'শেষ লাইনে পৌঁছেছো!' : 'তেল শেষ!';
  $('endSub').textContent = win ? 'দারুণ! রাস্তাটা জয় করেছো।' : 'আবার চেষ্টা করো, এবার তেলের দিকে নজর রাখো।';
  $('endStats').innerHTML =
    `সময়: <b>${toBn(fmtTime(state.time))}</b><br>` +
    `কয়েন: <b>${toBn(state.coins)}</b><br>` +
    `স্কোর: <b>${toBn(score)}</b>`;
  if (win && (best == null || state.time < best)) {
    best = state.time;
    try { localStorage.setItem('pahar-rush-best', JSON.stringify(best)); } catch (e) { /* ignore */ }
    $('endStats').innerHTML += '<br><b>নতুন সেরা সময়!</b>';
  }
  hide('hud');
  show('end');
}

// ---------- physics update ----------
function update(dt) {
  const def = VEHICLES[state.vehicle];
  const inp = readInput();
  const sp = Math.min(1, state.v / def.maxV);
  const slope = roadY(state.s + 1) - roadY(state.s); // rise per meter

  // longitudinal
  let a = -9.8 * slope * 0.9 - 0.12 - 0.0035 * state.v * state.v;
  if (inp.gas && state.fuel > 0) a += def.accel * (1 - sp * sp);
  if (inp.brake) a -= state.v > 0.5 ? 13 : 0;
  state.v = Math.max(0, state.v + a * dt);

  // lateral steering (only when moving)
  if (state.v > 0.5) state.lat += inp.steer * 4.2 * def.handle * sp * dt;

  // fuel use
  if (state.v > 0.2 || inp.gas) {
    state.fuel -= dt * (0.2 + 0.7 * sp + (inp.gas ? 0.2 : 0)) * def.fuel;
  }
  state.fuel = Math.max(0, state.fuel);

  // off the road: slow down and use more fuel
  if (Math.abs(state.lat) > ROAD_HALF) {
    state.v *= Math.max(0, 1 - 0.9 * dt);
    if (state.v > 0.5) state.fuel = Math.max(0, state.fuel - dt * 0.6);
  }
  // invisible edge
  if (Math.abs(state.lat) > LAT_LIMIT) {
    state.lat = Math.sign(state.lat) * LAT_LIMIT;
    state.v *= Math.max(0, 1 - 4 * dt);
    state.shake = Math.max(state.shake, 0.3);
  }

  state.s += state.v * dt;
  state.time += dt;
  state.shake = Math.max(0, state.shake - dt * 2);

  // rocks
  for (const r of rocks) {
    if (!r.hit && Math.abs(r.s - state.s) < 1.8 && Math.abs(r.lat - state.lat) < 1.7) {
      r.hit = true;
      r.mesh.visible = false;
      state.v *= 0.35;
      state.shake = 1;
      showMsg('পাথরে ধাক্কা!');
      beep(120, 0.2);
    }
  }
  // coins
  for (const c of coins) {
    if (!c.done && Math.abs(c.s - state.s) < 2 && Math.abs(c.lat - state.lat) < 2.2) {
      c.done = true;
      c.mesh.visible = false;
      state.coins++;
      beep(880, 0.08);
    }
  }
  // fuel pumps
  for (const p of pumps) {
    if (!p.used && state.s >= p.s) {
      p.used = true;
      state.fuel = Math.min(FUEL_MAX, state.fuel + PUMP_BOOST);
      showMsg('তেল ভরা হলো');
      beep(520, 0.15);
    }
  }

  if (state.s >= ROUTE) {
    state.s = ROUTE;
    finish(true);
    return;
  }
  if (state.fuel <= 0 && state.v < 0.5) finish(false);
}

// ---------- car & camera placement ----------
function placeCar(dt) {
  const def = VEHICLES[state.vehicle];
  const t = tangent(state.s);
  const r = right(t);
  const c = center(state.s);
  const pos = c.clone().addScaledVector(r, state.lat);
  pos.y = c.y + 0.02;
  carRoot.position.copy(pos);
  carRoot.lookAt(pos.clone().add(t));
  sun.position.copy(pos).add(SUN_OFFSET);
  sun.target.position.copy(pos);

  const spin = (state.v * dt) / 0.5;
  for (const w of carWheels) w.rotation.x += spin;

  const sp = Math.min(1, state.v / def.maxV);
  const desired = pos.clone()
    .addScaledVector(t, -(8.5 + sp * 3.5))
    .addScaledVector(r, state.lat * 0.3)
    .add(new THREE.Vector3(0, 3.6 + sp * 1.2, 0));
  if (!camInit) { camBase.copy(desired); camInit = true; }
  camBase.lerp(desired, 1 - Math.exp(-7 * dt));

  const jit = state.shake * 0.35;
  camera.position.set(
    camBase.x + (Math.random() - 0.5) * jit,
    camBase.y + (Math.random() - 0.5) * jit,
    camBase.z + (Math.random() - 0.5) * jit
  );
  const look = pos.clone().addScaledVector(t, 14).add(new THREE.Vector3(0, 1.4, 0));
  camera.lookAt(look);
  const fov = 62 + sp * 12;
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

// ---------- finish banner & pumps are built in buildObstacles ----------

// ---------- UI wiring ----------
document.querySelectorAll('.veh').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.vehicle = btn.dataset.v;
    document.querySelectorAll('.veh').forEach((b) => b.classList.toggle('sel', b === btn));
    setCar(state.vehicle);
  });
});
$('startBtn').addEventListener('click', startGame);
$('pauseBtn').addEventListener('click', togglePause);
$('resumeBtn').addEventListener('click', togglePause);
$('restartBtn').addEventListener('click', startGame);
$('pauseMenuBtn').addEventListener('click', showMenu);
$('endRetryBtn').addEventListener('click', startGame);
$('endMenuBtn').addEventListener('click', showMenu);

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

// ---------- main loop ----------
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state.mode === 'playing') update(dt);
  if (carRoot) placeCar(dt);
  if (state.mode === 'playing') updateHUD();
  updateAudio();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

buildWorld();
document.querySelector('.veh[data-v="jeep"]').classList.add('sel');
showMenu();
loadCar();
requestAnimationFrame(loop);
