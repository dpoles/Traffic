import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  COLORS,
  SLOT_COUNT,
  generateLevel,
  designBelt,
  computeRemovalOrder,
  rearrange,
  mulberry32,
  buildOccupancy,
  isPathClear,
  vehicleCells,
  vehicleDir,
} from './levelgen.js';

// ---------------------------------------------------------------------------
// Layout del mondo (unità = 1 cella della griglia)
// ---------------------------------------------------------------------------
const CELL = 1;
const TOTAL_SLOTS = SLOT_COUNT + 1; // indice 0 = slot VIP (sbloccabile col booster), 1..5 = slot normali
const BOOSTER_USES = 1; // usi di ogni booster per livello
const SLOT_X = (i) => (i - (TOTAL_SLOTS - 1) / 2) * 1.55;
const SLOT_Z = -0.7;
const SLOT_LEN = 3.2;
const SLOT_W = 1.2;
const ROAD_Z = 1.5; // corsia davanti agli slot
const GRID_TOP = 2.6; // z del bordo superiore della griglia
const GATE = new THREE.Vector3(0, 0, -6.0); // punto di uscita dei passeggeri
const BELT_CENTER_Z = -9.4;

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf0c9d6);
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);

scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b6d6, 1.25));
const sun = new THREE.DirectionalLight(0xffffff, 1.9);
sun.position.set(-7, 18, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -14;
sun.shadow.camera.right = 14;
sun.shadow.camera.top = 22;
sun.shadow.camera.bottom = -22;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 60;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03;
scene.add(sun);
sun.target.position.set(0, 0, 0);
scene.add(sun.target);

// ---------------------------------------------------------------------------
// Materiali / geometrie condivisi
// ---------------------------------------------------------------------------
const mats = {};
const std = (hex, opts = {}) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.55, metalness: 0.0, ...opts });
COLORS.forEach((c, i) => (mats[i] = std(c.hex, { roughness: 0.4 })));
const glassMat = std(0xcfeaff, { roughness: 0.15, metalness: 0.1 });
const wheelMat = std(0x2b2d3a, { roughness: 0.8 });
const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff3b0, emissive: 0xffe680, emissiveIntensity: 0.6 });
const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const arrowBadMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
const seatEmptyMat = new THREE.MeshStandardMaterial({ color: 0x3a3d52, roughness: 0.7 });

const wheelGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.12, 14).rotateX(Math.PI / 2);
const lightGeo = new THREE.BoxGeometry(0.06, 0.07, 0.16);
const seatGeo = new THREE.SphereGeometry(0.1, 12, 10);

const arrowShape = new THREE.Shape();
[
  [0.3, 0], [0.02, 0.24], [0.02, 0.09], [-0.3, 0.09], [-0.3, -0.09], [0.02, -0.09], [0.02, -0.24],
].forEach(([x, y], i) => (i ? arrowShape.lineTo(x, y) : arrowShape.moveTo(x, y)));
const arrowGeo = new THREE.ShapeGeometry(arrowShape).rotateX(-Math.PI / 2);

// Passeggero: "fagiolino" con testa
const personGeo = (() => {
  const body = new THREE.CapsuleGeometry(0.13, 0.16, 4, 10).translate(0, 0.21, 0);
  const head = new THREE.SphereGeometry(0.12, 12, 10).translate(0, 0.52, 0);
  return mergeGeometries([body.toNonIndexed(), head.toNonIndexed()]);
})();

// ---------------------------------------------------------------------------
// Veicoli
// ---------------------------------------------------------------------------
function makeVehicleMesh(v) {
  const g = new THREE.Group();
  const L = v.len * CELL - 0.1;
  const W = 0.8;
  const mat = mats[v.color];
  const isBus = v.type === 'bus';
  const wheelY = 0.15;
  let topY;

  if (isBus) {
    const bodyH = 0.62;
    const body = new THREE.Mesh(new RoundedBoxGeometry(L, bodyH, W, 4, 0.14), mat);
    body.position.y = wheelY + bodyH / 2 - 0.02;
    g.add(body);
    const win = new THREE.Mesh(new RoundedBoxGeometry(L * 0.74, 0.2, W + 0.03, 3, 0.06), glassMat);
    win.position.set(-L * 0.06, wheelY + bodyH * 0.72, 0);
    g.add(win);
    const wind = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.24, W * 0.78, 2, 0.02), glassMat);
    wind.position.set(L / 2 - 0.02, wheelY + bodyH * 0.7, 0);
    g.add(wind);
    topY = wheelY + bodyH - 0.02;
  } else {
    const bodyH = 0.34;
    const body = new THREE.Mesh(new RoundedBoxGeometry(L, bodyH, W, 4, 0.12), mat);
    body.position.y = wheelY + bodyH / 2 - 0.02;
    g.add(body);
    const cab = new THREE.Mesh(new RoundedBoxGeometry(L * 0.52, 0.26, W * 0.86, 4, 0.1), mat);
    cab.position.set(-L * 0.06, wheelY + bodyH + 0.1, 0);
    g.add(cab);
    const win = new THREE.Mesh(new RoundedBoxGeometry(L * 0.46, 0.16, W * 0.9, 3, 0.05), glassMat);
    win.position.set(-L * 0.06, wheelY + bodyH + 0.12, 0);
    g.add(win);
    topY = wheelY + bodyH + 0.23;
  }
  // ruote e fari
  for (const sx of [-0.3, 0.3]) {
    for (const sz of [-1, 1]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(sx * L, wheelY, sz * (W / 2 - 0.02));
      w.castShadow = true;
      g.add(w);
    }
  }
  for (const sz of [-1, 1]) {
    const l = new THREE.Mesh(lightGeo, lightMat);
    l.position.set(L / 2, wheelY + 0.16, sz * W * 0.3);
    g.add(l);
  }
  g.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.userData.vehicleId = v.id;
    }
  });

  // freccia sul tetto
  const arrow = new THREE.Mesh(arrowGeo, arrowMat);
  arrow.position.set(isBus ? 0 : -L * 0.06, topY + 0.012, 0);
  arrow.scale.setScalar(isBus ? 1.15 : 0.9);
  arrow.userData.vehicleId = v.id;
  g.add(arrow);

  // posti (visibili solo quando parcheggiato)
  const seats = new THREE.Group();
  const gap = isBus ? 0.36 : 0.3;
  const seatMeshes = [];
  for (let i = 0; i < v.cap; i++) {
    const s = new THREE.Mesh(seatGeo, seatEmptyMat);
    s.position.set((i - (v.cap - 1) / 2) * gap, topY + 0.1, 0);
    seats.add(s);
    seatMeshes.push(s);
  }
  seats.visible = false;
  g.add(seats);

  g.userData = { arrow, seats, seatMeshes, topY, L };
  return g;
}

// ---------------------------------------------------------------------------
// Ambiente
// ---------------------------------------------------------------------------
const world = new THREE.Group();
scene.add(world);

function addPlane(w, d, x, z, color, y = 0, receive = true, radius = 0) {
  let geo;
  if (radius > 0) {
    const s = new THREE.Shape();
    const hw = w / 2, hd = d / 2, r = radius;
    s.moveTo(-hw + r, -hd);
    s.lineTo(hw - r, -hd); s.quadraticCurveTo(hw, -hd, hw, -hd + r);
    s.lineTo(hw, hd - r); s.quadraticCurveTo(hw, hd, hw - r, hd);
    s.lineTo(-hw + r, hd); s.quadraticCurveTo(-hw, hd, -hw, hd - r);
    s.lineTo(-hw, -hd + r); s.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
    geo = new THREE.ShapeGeometry(s, 8).rotateX(-Math.PI / 2);
  } else {
    geo = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
  }
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
  m.position.set(x, y, z);
  m.receiveShadow = receive;
  scene.add(m);
  return m;
}

// Terra: parte alta rosa (giardino), parte bassa lavanda (parcheggio)
addPlane(60, 60, 0, -20, 0xf0c9d6, -0.02);
addPlane(60, 40, 0, 14.4, 0xc6c9e6, -0.015); // fino a z=-5.6 circa
addPlane(13, 7.5, 0, -1.85, 0x6e7189, 0.0, true, 0.5); // asfalto slot
const slotMeshes = [];
function labelTexture(text, color) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const x = c.getContext('2d');
  x.translate(64, 64);
  x.rotate(-Math.PI / 2);
  x.font = '900 64px "Trebuchet MS", sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = color;
  x.fillText(text, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
for (let i = 0; i < TOTAL_SLOTS; i++) {
  const vip = i === 0;
  const border = addPlane(SLOT_W + 0.14, SLOT_LEN + 0.14, SLOT_X(i), SLOT_Z, vip ? 0xffc233 : 0xd9dcef, 0.012, true, 0.22);
  const fill = addPlane(SLOT_W, SLOT_LEN, SLOT_X(i), SLOT_Z, 0x585b72, 0.02, true, 0.18);
  const m = { border, fill, label: null };
  if (vip) {
    m.label = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: labelTexture('VIP', '#ffc233'), transparent: true })
    );
    m.label.position.set(SLOT_X(i), 0.03, SLOT_Z);
    scene.add(m.label);
  }
  slotMeshes.push(m);
}
function paintVipSlot(active) {
  const m = slotMeshes[0];
  m.border.material.color.setHex(active ? 0xffd25a : 0x9b8340);
  m.fill.material.color.setHex(active ? 0x6d6040 : 0x4e5166);
  m.label.material.opacity = active ? 1 : 0.55;
}
paintVipSlot(false);

// piastra della griglia (costruita per livello)
let boardGroup = null;
let boardRect = null;

function buildBoard(cols, rows) {
  if (boardGroup) scene.remove(boardGroup);
  boardGroup = new THREE.Group();
  const w = cols * CELL, d = rows * CELL;
  const zc = GRID_TOP + d / 2;
  const base = addPlane(w + 1.0, d + 1.0, 0, zc, 0xe4e6f7, 0.004, true, 0.45);
  scene.remove(base);
  boardGroup.add(base);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if ((r + c) % 2) continue;
      const t = addPlane(CELL, CELL, cellX(c, cols), cellZ(r), 0xd7d9ee, 0.01, true);
      scene.remove(t);
      boardGroup.add(t);
    }
  }
  scene.add(boardGroup);
  boardRect = { x0: -w / 2, x1: w / 2, z0: GRID_TOP, z1: GRID_TOP + d };
}

const cellX = (c, cols) => (c - (cols - 1) / 2) * CELL;
const cellZ = (r) => GRID_TOP + (r + 0.5) * CELL;

// ---------------------------------------------------------------------------
// Binario dei passeggeri (spirale ellittica che termina al "cancello")
// ---------------------------------------------------------------------------
const LANE = 0.95; // distanza tra le spire
const COL_OFF = 0.17; // scostamento laterale delle due colonne
let track = null;

function buildTrack(passengerCount) {
  const a0 = 4.7, b0 = 3.4;
  const pts = [];
  const lens = [0];
  const rowsNeeded = Math.ceil(passengerCount / 2);
  const spacing = 0.31;
  const needed = rowsNeeded * spacing + 1.2;
  let phi = 0;
  let len = 0;
  const step = 0.05;
  const point = (p) => {
    const t = p / (Math.PI * 2);
    const a = Math.max(a0 - LANE * t, 0.5);
    const b = Math.max(b0 - LANE * t, 0.4);
    return new THREE.Vector3(a * Math.sin(p), 0, BELT_CENTER_Z + b * Math.cos(p));
  };
  pts.push(point(0));
  while (len < needed && phi < Math.PI * 2 * 4) {
    phi += step;
    const p = point(phi);
    len += p.distanceTo(pts[pts.length - 1]);
    pts.push(p);
    lens.push(len);
  }
  const total = len;
  const at = (s, out = new THREE.Vector3()) => {
    s = Math.min(Math.max(s, 0), total);
    let lo = 0, hi = lens.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (lens[mid] <= s) lo = mid; else hi = mid;
    }
    const f = (s - lens[lo]) / Math.max(lens[hi] - lens[lo], 1e-6);
    return out.lerpVectors(pts[lo], pts[hi], f);
  };
  return { pts, lens, total, at, spacing };
}

function ribbonGeometry(pts, width) {
  const pos = [];
  const idx = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)];
    const tx = b.x - a.x, tz = b.z - a.z;
    const l = Math.hypot(tx, tz) || 1;
    const nx = -tz / l, nz = tx / l;
    pos.push(pts[i].x + nx * width / 2, 0, pts[i].z + nz * width / 2);
    pos.push(pts[i].x - nx * width / 2, 0, pts[i].z - nz * width / 2);
    if (i < pts.length - 1) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // le normali devono puntare verso l'alto
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

let trackMeshes = [];
function drawTrack() {
  trackMeshes.forEach((m) => scene.remove(m));
  trackMeshes = [];
  const outer = new THREE.Mesh(ribbonGeometry(track.pts, 0.86), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }));
  outer.position.y = 0.01;
  outer.receiveShadow = true;
  const inner = new THREE.Mesh(ribbonGeometry(track.pts, 0.7), new THREE.MeshStandardMaterial({ color: 0xaeb2cc, roughness: 0.9, side: THREE.DoubleSide }));
  inner.position.y = 0.02;
  inner.receiveShadow = true;
  scene.add(outer, inner);
  trackMeshes.push(outer, inner);
}

// ---------------------------------------------------------------------------
// Stato di gioco
// ---------------------------------------------------------------------------
const ui = {
  level: document.getElementById('level'),
  restart: document.getElementById('restart'),
  overlay: document.getElementById('overlay'),
  title: document.getElementById('ov-title'),
  text: document.getElementById('ov-text'),
  btn: document.getElementById('ov-btn'),
  hint: document.getElementById('hint'),
  next: document.getElementById('next-color'),
  extra: document.getElementById('ov-extra'),
  bVip: document.getElementById('b-vip'),
  bArrange: document.getElementById('b-arrange'),
  bShuffle: document.getElementById('b-shuffle'),
};

let G = null; // stato del livello corrente
const tmp = new THREE.Vector3();

function clearLevel() {
  if (!G) return;
  G.vehicles.forEach((v) => v.mesh && scene.remove(v.mesh));
  G.belt.forEach((p) => scene.remove(p.mesh));
  G.flights.forEach((f) => scene.remove(f.p.mesh));
}

function startLevel(n) {
  clearLevel();
  localStorage.setItem('trafficLevel', String(n));
  const lvl = generateLevel(n);
  buildBoard(lvl.cols, lvl.rows);

  const vehicles = lvl.vehicles.map((src) => {
    const v = { ...src, state: 'grid', boarded: 0, reserved: 0, slot: -1, seq: -1, shake: 0, anim: null };
    v.mesh = makeVehicleMesh(v);
    const cells = vehicleCells(v);
    const cx = cells.reduce((s, c) => s + cellX(c[0], lvl.cols), 0) / cells.length;
    const cz = cells.reduce((s, c) => s + cellZ(c[1]), 0) / cells.length;
    v.base = new THREE.Vector3(cx, 0, cz);
    v.mesh.position.copy(v.base);
    const [dx, dy] = vehicleDir(v);
    v.heading = Math.atan2(-dy, dx);
    v.mesh.rotation.y = v.heading;
    scene.add(v.mesh);
    return v;
  });

  track = buildTrack(lvl.belt.length);
  drawTrack();
  const belt = lvl.belt.map((color, i) => {
    const mesh = new THREE.Mesh(personGeo, mats[color]);
    mesh.castShadow = true;
    scene.add(mesh);
    const row = i >> 1;
    return { color, row, col: i & 1, s: row * track.spacing, mesh };
  });

  G = {
    n,
    level: lvl,
    vehicles,
    occ: buildOccupancy(vehicles),
    slots: new Array(TOTAL_SLOTS).fill(null),
    vipActive: false,
    boosters: { vip: BOOSTER_USES, arrange: BOOSTER_USES, shuffle: BOOSTER_USES },
    plan: lvl.order.slice(),
    arrangeT: 0,
    belt,
    flights: [],
    boardTimer: 0.4,
    phase: 'play',
    seqCounter: 0,
    loseTimer: 0,
    pops: [],
    time: 0,
  };
  ui.level.textContent = 'Livello ' + n;
  ui.overlay.classList.remove('show');
  ui.hint.classList.toggle('show', n === 1);
  paintVipSlot(false);
  refreshBoosters();
  fitCamera();
  updateBeltPositions(1);
}

// ---------------------------------------------------------------------------
// Percorso animato verso lo slot
// ---------------------------------------------------------------------------
function roundedPath(points, radius, seg = 8) {
  const out = [points[0].clone()];
  for (let i = 1; i < points.length - 1; i++) {
    const p0 = points[i - 1], p1 = points[i], p2 = points[i + 1];
    const d1 = p1.distanceTo(p0), d2 = p2.distanceTo(p1);
    if (d1 < 1e-4 || d2 < 1e-4) continue;
    const r = Math.min(radius, d1 / 2, d2 / 2);
    const a = p1.clone().lerp(p0, r / d1);
    const b = p1.clone().lerp(p2, r / d2);
    // se i tre punti sono allineati non serve curvare
    const cross = (p1.x - p0.x) * (p2.z - p1.z) - (p1.z - p0.z) * (p2.x - p1.x);
    if (Math.abs(cross) < 1e-5) { out.push(p1.clone()); continue; }
    for (let k = 0; k <= seg; k++) {
      const t = k / seg;
      const x = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * p1.x + t * t * b.x;
      const z = (1 - t) * (1 - t) * a.z + 2 * (1 - t) * t * p1.z + t * t * b.z;
      out.push(new THREE.Vector3(x, 0, z));
    }
  }
  out.push(points[points.length - 1].clone());
  return out;
}

function buildDrivePath(v, slotIndex) {
  const P = (x, z) => new THREE.Vector3(x, 0, z);
  const { x0, x1, z0, z1 } = boardRect;
  const left = x0 - 0.95, right = x1 + 0.95, bottom = z1 + 0.95;
  const top = ROAD_Z;
  const sx = SLOT_X(slotIndex);
  const s = v.base;
  const [dx, dy] = vehicleDir(v);
  const pts = [P(s.x, s.z)];
  if (dy < 0) {
    pts.push(P(s.x, top), P(sx, top), P(sx, SLOT_Z));
  } else if (dx !== 0) {
    const side = dx < 0 ? left : right;
    pts.push(P(side, s.z), P(side, top), P(sx, top), P(sx, SLOT_Z));
  } else {
    const side = s.x < 0 ? left : right;
    pts.push(P(s.x, bottom), P(side, bottom), P(side, top), P(sx, top), P(sx, SLOT_Z));
  }
  return roundedPath(pts, 0.75);
}

function startDrive(v, slotIndex) {
  const pts = buildDrivePath(v, slotIndex);
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + pts[i].distanceTo(pts[i - 1]));
  v.anim = { kind: 'drive', pts, lens, total: lens[lens.length - 1], d: 0, speed: 2 };
  v.state = 'driving';
}

function sampleAnim(a, d, outPos) {
  d = Math.min(d, a.total);
  let lo = 0, hi = a.lens.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (a.lens[mid] <= d) lo = mid; else hi = mid;
  }
  const f = (d - a.lens[lo]) / Math.max(a.lens[hi] - a.lens[lo], 1e-6);
  outPos.lerpVectors(a.pts[lo], a.pts[hi], f);
  return Math.atan2(-(a.pts[hi].z - a.pts[lo].z), a.pts[hi].x - a.pts[lo].x);
}

function angleLerp(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// ---------------------------------------------------------------------------
// Slot
// ---------------------------------------------------------------------------
const slotActive = (i) => i > 0 || G.vipActive;
// prima gli slot normali, il VIP solo se sbloccato e gli altri sono pieni
function freeSlot() {
  for (let i = 1; i < TOTAL_SLOTS; i++) if (!G.slots[i]) return i;
  return G.vipActive && !G.slots[0] ? 0 : -1;
}
const slotsFull = () => freeSlot() < 0;

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

canvas.addEventListener('pointerdown', (e) => {
  if (!G || G.phase !== 'play' || G.arrangeT > 0) return;
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const targets = G.vehicles.filter((v) => v.state === 'grid').map((v) => v.mesh);
  const hit = raycaster.intersectObjects(targets, true)[0];
  if (!hit) return;
  const id = hit.object.userData.vehicleId;
  if (id === undefined) return;
  tapVehicle(id);
});

function tapVehicle(id) {
  const v = G.vehicles[id];
  if (!v || v.state !== 'grid' || G.phase !== 'play' || G.arrangeT > 0) return false;
  const slotIndex = freeSlot();
  const free = isPathClear(v, G.occ, G.level.cols, G.level.rows);
  if (!free || slotIndex < 0) {
    v.shake = 0.35;
    v.mesh.userData.arrow.material = arrowBadMat;
    return false;
  }
  ui.hint.classList.remove('show');
  for (const [x, y] of vehicleCells(v)) G.occ.delete(x + ',' + y);
  v.slot = slotIndex;
  v.seq = G.seqCounter++;
  G.slots[slotIndex] = v;
  startDrive(v, slotIndex);
  return true;
}

// ---------------------------------------------------------------------------
// Aggiornamento
// ---------------------------------------------------------------------------
function updateBeltPositions(dt) {
  if (!G.belt.length) return;
  const front = G.belt[0].row;
  const k = dt >= 1 ? 1 : 1 - Math.exp(-dt * 9);
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const p of G.belt) {
    const target = (p.row - front) * track.spacing;
    p.s += (target - p.s) * k;
    track.at(p.s, a);
    track.at(p.s + 0.05, b);
    const tx = b.x - a.x, tz = b.z - a.z;
    const l = Math.hypot(tx, tz) || 1;
    const off = (p.col ? 1 : -1) * COL_OFF;
    p.mesh.position.set(a.x + (-tz / l) * off, 0, a.z + (tx / l) * off);
    p.mesh.rotation.y = Math.atan2(-tz, tx) + Math.PI / 2;
    if (p.pulse !== undefined) {
      p.pulse += dt;
      const u = p.pulse - p.pulseDelay;
      if (u >= 0 && u < 0.4) {
        p.mesh.scale.setScalar(1 + Math.sin((u / 0.4) * Math.PI) * 0.55);
        p.mesh.position.y += Math.sin((u / 0.4) * Math.PI) * 0.35;
        if (!p.recolored) { p.recolored = true; p.mesh.material = mats[p.color]; }
      } else if (u >= 0.4) {
        p.mesh.scale.setScalar(1);
        p.pulse = undefined;
      }
    }
  }
  // mostra il colore in testa
  ui.next.style.background = '#' + COLORS[G.belt[0].color].hex.toString(16).padStart(6, '0');
}

function seatWorld(v, index, out) {
  const s = v.mesh.userData.seatMeshes[index];
  return s.getWorldPosition(out);
}

function departVehicle(v) {
  G.slots[v.slot] = null;
  v.state = 'leaving';
  v.mesh.userData.seats.visible = true;
  v.anim = { kind: 'leave', t: 0 };
}

function popVehicle(v) {
  v.pop = 0.28;
}

function update(dt) {
  if (!G) return;
  G.time += dt;

  // veicoli
  for (const v of G.vehicles) {
    const m = v.mesh;
    if (v.state === 'driving') {
      const a = v.anim;
      a.speed = Math.min(a.speed + dt * 26, 13);
      a.d += a.speed * dt;
      const h = sampleAnim(a, a.d, tmp);
      m.position.copy(tmp);
      v.heading = angleLerp(v.heading, h, Math.min(1, dt * 14));
      m.rotation.y = v.heading;
      if (a.d >= a.total) {
        v.state = 'parked';
        m.position.set(SLOT_X(v.slot), 0, SLOT_Z);
        v.heading = Math.PI / 2; // frontale verso il nastro (−z)
        m.rotation.y = v.heading;
        m.userData.arrow.visible = false;
        m.userData.seats.visible = true;
        popVehicle(v);
        v.anim = null;
      }
    } else if (v.state === 'leaving') {
      const a = v.anim;
      a.t += dt;
      const speed = 2 + a.t * 18;
      m.position.z -= speed * dt;
      const sc = a.t > 0.3 ? Math.max(0, 1 - (a.t - 0.3) / 0.35) : 1;
      m.scale.setScalar(sc);
      if (a.t > 0.65) {
        v.state = 'gone';
        m.visible = false;
      }
    } else if (v.state === 'grid') {
      if (v.move) {
        const a = v.move;
        a.t += dt;
        const t = Math.min(1, Math.max(0, (a.t - a.delay) / 0.65));
        const e = t * t * (3 - 2 * t);
        m.position.lerpVectors(a.from, v.base, e);
        m.position.y = Math.sin(Math.PI * t) * 0.9;
        v.heading = angleLerp(a.fromH, a.toH, e);
        m.rotation.y = v.heading;
        if (t >= 1) {
          v.move = null;
          m.position.copy(v.base);
          v.heading = a.toH;
          m.rotation.y = a.toH;
        }
      } else if (v.shake > 0) {
        v.shake -= dt;
        const [dx, dy] = vehicleDir(v);
        const o = Math.sin(v.shake * 60) * 0.09 * Math.max(0, v.shake / 0.35);
        m.position.set(v.base.x + dx * o, 0, v.base.z + dy * o);
        if (v.shake <= 0) {
          m.position.copy(v.base);
          m.userData.arrow.material = arrowMat;
        }
      }
    }
    if (v.pop > 0) {
      v.pop -= dt;
      const t = Math.max(0, v.pop) / 0.28;
      m.scale.setScalar(1 + Math.sin(t * Math.PI) * 0.12);
      if (v.pop <= 0) m.scale.setScalar(1);
    }
  }

  // imbarco: il passeggero in testa sale sul veicolo parcheggiato da più tempo
  // (e con posti liberi) del suo stesso colore
  G.boardTimer -= dt;
  if (G.phase === 'play' && G.belt.length && G.boardTimer <= 0) {
    const p = G.belt[0];
    if (p.s < 0.08) {
      let target = null;
      for (const v of G.slots) {
        if (v && v.color === p.color && v.reserved < v.cap && (!target || v.seq < target.seq)) target = v;
      }
      if (target && target.state === 'parked') {
        G.belt.shift();
        target.reserved++;
        G.flights.push({ p, v: target, seat: target.reserved - 1, t: 0, from: p.mesh.position.clone() });
        G.boardTimer = 0.085;
      }
    }
  }

  // passeggeri in volo
  for (let i = G.flights.length - 1; i >= 0; i--) {
    const f = G.flights[i];
    f.t += dt / 0.34;
    const t = Math.min(f.t, 1);
    seatWorld(f.v, f.seat, tmp);
    const e = t * t * (3 - 2 * t);
    f.p.mesh.position.lerpVectors(f.from, tmp, e);
    f.p.mesh.position.y += Math.sin(Math.PI * t) * 1.3;
    f.p.mesh.scale.setScalar(1 - 0.6 * e);
    if (f.t >= 1) {
      scene.remove(f.p.mesh);
      f.v.boarded++;
      f.v.mesh.userData.seatMeshes[f.seat].material = mats[f.v.color];
      f.v.pop = 0.18;
      G.flights.splice(i, 1);
      if (f.v.boarded === f.v.cap) departVehicle(f.v);
    }
  }

  if (G.arrangeT > 0) G.arrangeT -= dt;
  const vm = slotMeshes[0];
  if (vm.pop > 0) {
    vm.pop -= dt;
    const k = 1 + Math.sin((Math.max(0, vm.pop) / 0.5) * Math.PI) * 0.18;
    vm.border.scale.set(k, 1, k);
    vm.fill.scale.set(k, 1, k);
  }
  updateBeltPositions(dt);
  checkEnd(dt);
}

function checkEnd(dt) {
  if (G.phase !== 'play') return;
  // vittoria
  if (!G.belt.length && !G.flights.length && G.vehicles.every((v) => v.state === 'leaving' || v.state === 'gone')) {
    G.phase = 'won';
    refreshBoosters();
    const gameRef = G;
    setTimeout(() => {
      if (G === gameRef) showOverlay('Livello completato!', 'Tutti i passeggeri sono a bordo.', 'Avanti', () => startLevel(G.n + 1));
    }, 500);
    return;
  }
  // sconfitta: slot tutti occupati e nessun veicolo può accogliere il passeggero in testa
  if (G.belt.length && !G.flights.length && slotsFull()) {
    const front = G.belt[0].color;
    const any = G.slots.some((v) => v && v.color === front && v.reserved < v.cap);
    if (!any) {
      G.loseTimer += dt;
      if (G.loseTimer > 0.6) {
        G.phase = 'lost';
        refreshBoosters();
        const extras = [];
        if (G.boosters.shuffle > 0) extras.push({ label: '🎲 Usa Mescola', fn: () => resumeWith(useShuffle) });
        if (G.boosters.vip > 0 && !G.vipActive) extras.push({ label: '👑 Usa VIP', fn: () => resumeWith(useVip) });
        showOverlay('Slot pieni!', 'Nessun veicolo parcheggiato può caricare il prossimo passeggero.', 'Riprova', () => startLevel(G.n), extras);
      }
      return;
    }
  }
  G.loseTimer = 0;
}

function showOverlay(title, text, btn, action, extras = []) {
  ui.title.textContent = title;
  ui.text.textContent = text;
  ui.btn.textContent = btn;
  ui.btn.onclick = action;
  ui.extra.innerHTML = '';
  for (const e of extras) {
    const b = document.createElement('button');
    b.className = 'alt';
    b.textContent = e.label;
    b.onclick = e.fn;
    ui.extra.appendChild(b);
  }
  ui.overlay.classList.add('show');
}

// dalla schermata "slot pieni": usa un booster e riprendi a giocare
function resumeWith(fn) {
  if (fn()) {
    ui.overlay.classList.remove('show');
    G.phase = 'play';
    G.loseTimer = 0;
    refreshBoosters();
  }
}

// ---------------------------------------------------------------------------
// Booster
// ---------------------------------------------------------------------------
function refreshBoosters() {
  const set = (btn, n, disabled) => {
    btn.querySelector('.count').textContent = n;
    btn.disabled = disabled || n <= 0 || G.phase !== 'play';
  };
  set(ui.bVip, G.boosters.vip, G.vipActive);
  set(ui.bArrange, G.boosters.arrange, false);
  set(ui.bShuffle, G.boosters.shuffle, false);
}

// VIP: sblocca lo slot extra
function useVip() {
  if (G.boosters.vip <= 0 || G.vipActive) return false;
  G.boosters.vip--;
  G.vipActive = true;
  paintVipSlot(true);
  slotMeshes[0].pop = 0.5;
  refreshBoosters();
  return true;
}

// stato attuale: veicoli già assegnati a uno slot (in ordine di arrivo) e veicoli ancora in griglia
function currentState() {
  const parked = G.slots.filter(Boolean).sort((a, b) => a.seq - b.seq);
  const grid = G.vehicles.filter((v) => v.state === 'grid');
  return { parked, grid };
}

// Mescola: rimescola i passeggeri rimasti, in modo che il livello sia di nuovo risolvibile
function useShuffle() {
  if (G.boosters.shuffle <= 0 || G.belt.length < 2) return false;
  const { parked, grid } = currentState();
  const rnd = mulberry32((Math.random() * 1e9) | 0);
  const order = computeRemovalOrder(grid, G.level.cols, G.level.rows, rnd);
  if (!order) return false;
  const parkedInit = parked.map((v) => ({ color: v.color, remaining: v.cap - v.reserved })).filter((e) => e.remaining > 0);
  const total = parkedInit.reduce((t, e) => t + e.remaining, 0) + order.reduce((t, v) => t + v.cap, 0);
  if (total !== G.belt.length) return false;
  const active = slotActive(0) ? TOTAL_SLOTS : SLOT_COUNT;
  const slots = Math.max(parkedInit.length, active - 1);
  const belt = designBelt(parkedInit, order, slots, rnd);
  G.belt.forEach((p, i) => {
    p.color = belt[i];
    p.pulse = 0;
    p.pulseDelay = Math.min(i, 40) * 0.018;
    p.recolored = false;
  });
  G.plan = order.map((v) => v.id);
  G.boosters.shuffle--;
  refreshBoosters();
  return true;
}

// Disporre: riorganizza i veicoli ancora in griglia, mettendo per primi "liberi" quelli che servono prima
function useArrange() {
  if (G.boosters.arrange <= 0 || G.arrangeT > 0) return false;
  const { parked, grid } = currentState();
  if (grid.length < 2) return false;
  const pr = {};
  for (const v of parked) pr[v.color] = (pr[v.color] || 0) + (v.cap - v.reserved);
  const res = rearrange(grid, G.level.cols, G.level.rows, G.belt.map((p) => p.color), pr);
  if (!res) return false;
  for (const r of res) {
    const v = G.vehicles[r.id];
    Object.assign(v, { x: r.x, y: r.y, horiz: r.horiz, dir: r.dir });
    const cells = vehicleCells(v);
    const nb = new THREE.Vector3(
      cells.reduce((t, c) => t + cellX(c[0], G.level.cols), 0) / cells.length,
      0,
      cells.reduce((t, c) => t + cellZ(c[1]), 0) / cells.length
    );
    const [dx, dy] = vehicleDir(v);
    v.move = {
      from: v.mesh.position.clone(),
      fromH: v.heading,
      toH: Math.atan2(-dy, dx),
      t: 0,
      delay: Math.random() * 0.2,
    };
    v.base = nb;
    v.shake = 0;
    v.mesh.userData.arrow.material = arrowMat;
  }
  G.occ = buildOccupancy(G.vehicles.filter((v) => v.state === 'grid'));
  G.arrangeT = 0.95;
  G.boosters.arrange--;
  refreshBoosters();
  return true;
}

ui.bVip.addEventListener('click', () => G.phase === 'play' && useVip());
ui.bShuffle.addEventListener('click', () => G.phase === 'play' && useShuffle());
ui.bArrange.addEventListener('click', () => G.phase === 'play' && useArrange());

ui.restart.addEventListener('click', () => G && startLevel(G.n));

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------
const PITCH = (64 * Math.PI) / 180;

function fitCamera() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const cols = G ? G.level.cols : 7;
  const rows = G ? G.level.rows : 9;
  let beltMinZ = GATE.z - 3, beltHalfW = 2;
  if (track) {
    beltMinZ = Math.min(...track.pts.map((p) => p.z)) - 1.0;
    beltHalfW = Math.max(...track.pts.map((p) => Math.abs(p.x))) + 1.0;
  }
  const halfW = Math.max(cols / 2 + 1.3, 4.6, beltHalfW);
  const zBottom = GRID_TOP + rows + 1.2;
  const zTop = Math.min(beltMinZ, GATE.z - 3);
  const pts = [
    [-halfW, zTop], [halfW, zTop], [-halfW, zBottom], [halfW, zBottom],
  ].map(([x, z]) => new THREE.Vector3(x, 0, z));
  const tz = (zTop + zBottom) / 2;
  const dirv = new THREE.Vector3(0, Math.sin(PITCH), Math.cos(PITCH));
  const fits = (d, shift) => {
    camera.position.set(0, 0, tz + shift).addScaledVector(dirv, d);
    camera.lookAt(0, 0, tz + shift);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
    let maxX = 0, minY = 1, maxY = -1;
    for (const p of pts) {
      const q = p.clone().project(camera);
      maxX = Math.max(maxX, Math.abs(q.x));
      minY = Math.min(minY, q.y);
      maxY = Math.max(maxY, q.y);
    }
    return { maxX, minY, maxY };
  };
  // distanza minima tale che il contenuto stia nel frame (spazio per barra in alto e suggerimento in basso)
  const TOP = 0.84, BOTTOM = -0.72;
  let shift = 0;
  let d = 60;
  for (let outer = 0; outer < 3; outer++) {
    let lo = 5, hi = 200;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const r = fits(mid, shift);
      if (r.maxX < 0.97 && r.maxY < TOP && r.minY > BOTTOM) hi = mid; else lo = mid;
    }
    d = hi;
    // centra verticalmente il contenuto nella finestra [BOTTOM, TOP]
    const r0 = fits(d, shift), r1 = fits(d, shift + 0.5);
    const c0 = (r0.minY + r0.maxY) / 2, c1 = (r1.minY + r1.maxY) / 2;
    const slope = (c1 - c0) / 0.5;
    if (Math.abs(slope) > 1e-6) shift += ((TOP + BOTTOM) / 2 - c0) / slope;
  }
  fits(d, shift);
}

function resize() {
  fitCamera();
}
window.addEventListener('resize', resize);

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

const params = new URLSearchParams(location.search);
const startN = parseInt(params.get('level') || localStorage.getItem('trafficLevel') || '1', 10) || 1;
startLevel(startN);
requestAnimationFrame(frame);

// API di debug / test automatici
window.__game = {
  get state() { return G; },
  tap: (id) => tapVehicle(id),
  start: (n) => startLevel(n),
  pathClear: (id, occ) => isPathClear(G.vehicles[id], occ, G.level.cols, G.level.rows),
  boost: (name) => ({ vip: useVip, shuffle: useShuffle, arrange: useArrange })[name](),
  step: (dt, n = 1) => { for (let i = 0; i < n; i++) update(dt); },
};
