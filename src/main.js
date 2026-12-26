import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Belt } from './belt.js';
import { createAudio } from './audio.js';
import { buildVehicleBody, M as VMAT } from './vehicles.js';
import { renderBoosterIcons } from './icons.js';
import {
  COLORS,
  SLOT_COUNT,
  generateLevel,
  generateLevelAsync,
  designRingBelt,
  computeRemovalOrder,
  rearrange,
  difficultyOf,
  WILD,
  mulberry32,
  buildOccupancy,
  pathCells,
  isPathClear,
  exitPlan,
  vehicleCells,
  vehicleDir,
} from './levelgen.js';
import { solve, explainMove } from './solver.js';
import { createConfetti } from './confetti.js';
import { hatGeometry, specialGeometry } from './accessories.js';
import { worldOf, isWorldStart, WORLDS } from './worlds.js';
import { SKINS, HATS, SPECIALS, ensureColl, buyItem, equipItem, albumProgress, checkAlbum, recordSpecial, pickSpecials, ALBUM_NAMES, ALBUM_REWARDS } from './collection.js';
import { store } from './storage.js';
import { pickHidden, giftPlan, giftReward, WHEEL, spinWheel, wheelGain, wheelAngle } from './surprises.js';
import { makeChallenge, challengeEvent, challengeTick, challengeText, nextChallengeAt } from './challenges.js';
import {
  DAILY_REWARDS,
  CHEST_REWARD,
  dayKey,
  msUntilReset,
  dailyStatus,
  claimDaily,
  ensureMissions,
  recordEvent,
  recordWin,
  claimMission,
  claimChest,
  claimable,
  missionText,
  missionDone,
  allMissionsDone,
} from './missions.js';

// ---------------------------------------------------------------------------
// Layout del mondo (unità = 1 cella della griglia)
// ---------------------------------------------------------------------------
// La griglia occupa tutta la larghezza dello schermo (come nel gioco originale): meno colonne = celle e veicoli più grandi.
const GRID_W = 10.4; // larghezza che la griglia vuole occupare (unità del mondo)
const CELL_MAX = 1.2;
let CELL = 1.0; // cella della griglia (impostata in buildBoard)
let GRID_SC = 1.0; // scala dei veicoli in griglia (= CELL)
const TOTAL_SLOTS = SLOT_COUNT + 1; // indice 0 = slot VIP (sbloccabile col booster), 1..5 = slot normali
const RUN_SPEED = 6.5; // velocità dei passeggeri che corrono verso il veicolo
const BOARD_INTERVAL = 0.05; // intervallo minimo tra due passeggeri che salgono
const DISPLAY_SLOTS = 8; // 6 giocabili (VIP + 5) e 2 bloccati con il "+"
const maxUnlocked = () => parseInt(store.getItem('trafficMax') || '1', 10) || 1;
const SLOT_X = (i) => (i - (DISPLAY_SLOTS - 1) / 2) * 1.3;
const SLOT_Z = -0.05; // il bordo alto degli slot sta sotto il bordo basso dell'anello (nessuna sovrapposizione)
const SLOT_LEN = 2.3;
const SLOT_W = 1.16;
const PARK_SC = 1.0; // scala dei veicoli una volta nello slot
const ROAD_Z = 1.9; // corsia davanti agli slot
const GRID_TOP = 3.0; // z del bordo superiore della griglia
let paused = false;
// la griglia è ruotata di qualche grado ("a sghembo") come nel gioco originale
const GRID_ROT = -0.2;
const SLOT_ROT = 0.2; // gli slot (e i veicoli parcheggiati) pendono dal lato opposto, come nel gioco originale
const gridCenter = new THREE.Vector3();
const gridToWorld = (p, out = new THREE.Vector3()) => {
  const c = Math.cos(GRID_ROT), sn = Math.sin(GRID_ROT);
  const x = p.x - gridCenter.x, z = p.z - gridCenter.z;
  return out.set(gridCenter.x + x * c + z * sn, p.y || 0, gridCenter.z - x * sn + z * c);
};
const gridDir = (dx, dy) => {
  const c = Math.cos(GRID_ROT), sn = Math.sin(GRID_ROT);
  return [dx * c + dy * sn, -dx * sn + dy * c];
};
// il punto (coordinate del mondo) è sopra la plancia della griglia? (la polizia "salta" mentre ci passa sopra)
const inBoard = (p) => {
  const c = Math.cos(GRID_ROT), sn = Math.sin(GRID_ROT);
  const px = p.x - gridCenter.x, pz = p.z - gridCenter.z;
  const gx = px * c - pz * sn, gz = gridCenter.z + px * sn + pz * c;
  return gx > boardRect.x0 - 0.3 && gx < boardRect.x1 + 0.3 && gz > boardRect.z0 - 0.3 && gz < boardRect.z1 + 0.3;
};
const GATE = new THREE.Vector3(0, 0, -3.0); // punto di uscita dei passeggeri

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf0c9d6);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);

// ---------------------------------------------------------------------------
// Temi: "sakura" (giardino, come il gioco originale) e "rock" (palco hard rock, originale)
// ---------------------------------------------------------------------------
const THEMES = {
  sakura: {
    bg: 0xf0c9d6, hemi: [0xffffff, 0xb9b6d6, 1.25], sun: [0xffffff, 1.9],
    top: 0xf0c9d6, park: 0xc6c9e6, road: 0x8a8ba0, curb: 0xb9bacd,
    slotB: 0xc9cadb, slotF: 0x737489, lockB: 0x6fcf8a, lockF: 0x7f8c9a, plus: '#6fe08c',
    board: [0xe4e6f7, 0xc3c6e4, 0xd7d9ee], wall: 0xffffff, border: 0xffffff, floor: 0x666880,
  },
  rock: {
    bg: 0x07060d, hemi: [0x8f86ff, 0x1c0b1a, 0.95], sun: [0xfff1e6, 1.5],
    top: 0x120f1b, park: 0x17131f, road: 0x2a2833, curb: 0xe0192f,
    slotB: 0x6b6b80, slotF: 0x26252f, lockB: 0xe0192f, lockF: 0x2d2630, plus: '#ff4a5e',
    board: [0x2e2e3b, 0x15151d, 0x3a3a4b], wall: 0x62627c, border: 0xe0192f, floor: 0x1d1c27,
  },
};
THEMES.spiaggia = {
  bg: 0x8fd8ef, hemi: [0xffffff, 0xf3deb0, 1.3], sun: [0xfff3d6, 1.9],
  top: 0x8fd8ef, park: 0xf2dca4, road: 0xb98a5a, curb: 0xf5e9c8,
  slotB: 0xf0e2b8, slotF: 0x9c8a62, lockB: 0x6fcf8a, lockF: 0x8a8f94, plus: '#4cc47a',
  board: [0xf5e6bd, 0xe3cf9d, 0xefdcae], wall: 0xfff6e0, border: 0xffffff, floor: 0x6b8aa0,
};
THEMES.neve = {
  bg: 0xcfe6f7, hemi: [0xffffff, 0xb6c8e6, 1.3], sun: [0xf4f8ff, 1.7],
  top: 0xcfe6f7, park: 0xe9f1fa, road: 0x8fa3b8, curb: 0xffffff,
  slotB: 0xdfe8f2, slotF: 0x7b8aa0, lockB: 0x6fcf8a, lockF: 0x8a96a6, plus: '#4cc47a',
  board: [0xeef4fb, 0xd2deec, 0xe3ebf6], wall: 0xffffff, border: 0xbfe0ff, floor: 0x5f7792,
};
THEMES.notte = {
  bg: 0x0b1233, hemi: [0x9fb0ff, 0x151a3d, 0.95], sun: [0xcfd8ff, 1.2],
  top: 0x0b1233, park: 0x1a2145, road: 0x2a3156, curb: 0xffd24a,
  slotB: 0x55608f, slotF: 0x1c2142, lockB: 0x4cc47a, lockF: 0x2b3150, plus: '#ffd24a',
  board: [0x2a3156, 0x151a3d, 0x333b66], wall: 0x5a6aa8, border: 0x45e0ff, floor: 0x151a3d,
};
const THEME_KEY = 'trafficTheme';
// modalità: 'auto' = lo scenario cambia ogni 20 livelli (mondi); 'rock' = palco rock forzato (pulsante 🎸)
let themeMode = (() => {
  const q = new URLSearchParams(location.search).get('theme');
  const t = q || store.getItem(THEME_KEY) || 'auto';
  return THEMES[t] && t !== 'sakura' ? t : 'auto';
})();
let themeName = themeMode === 'auto' ? 'sakura' : themeMode;
const TH = () => THEMES[themeName];
const audio = createAudio();
const sfx = audio.sfx;
audio.setTheme(themeName);

const hemi = new THREE.HemisphereLight(0xffffff, 0xb9b6d6, 1.25);
scene.add(hemi);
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
const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const arrowBadMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });


const arrowShape = new THREE.Shape();
[
  [0.3, 0], [0.02, 0.24], [0.02, 0.09], [-0.3, 0.09], [-0.3, -0.09], [0.02, -0.09], [0.02, -0.24],
].forEach(([x, y], i) => (i ? arrowShape.lineTo(x, y) : arrowShape.moveTo(x, y)));
const arrowGeo = new THREE.ShapeGeometry(arrowShape).rotateX(-Math.PI / 2);

// Passeggero: "fagiolino" con testa
const PALETTE = COLORS.map((c) => new THREE.Color(c.hex));
// Omino "gelatina" come nel gioco originale: grossa testa tonda e lucida, corpo piccolo
// e piedini che sporgono. Dall'alto si vede soprattutto la testa. I colori per vertice
// scuriscono il basso di ogni parte, così tra una testa e l'altra si crea un po' di ombra.
const personGeo = (() => {
  const parts = [];
  const add = (geo, x, y, z, sx, sy, sz, shade) => {
    geo = geo.toNonIndexed();
    geo.scale(sx, sy, sz);
    geo.translate(x, y, z);
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const pos = geo.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const t = (pos.getY(i) - bb.min.y) / Math.max(bb.max.y - bb.min.y, 1e-6);
      const k = shade[0] + (shade[1] - shade[0]) * t;
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    parts.push(geo);
  };
  const sphere = (r) => new THREE.SphereGeometry(r, 18, 14);
  add(sphere(0.15), 0, 0.4, 0, 1, 0.96, 1, [0.78, 1.0]); // testa
  add(sphere(0.12), 0, 0.2, 0.03, 1.05, 1.1, 0.9, [0.6, 0.82]); // corpo
  add(sphere(0.055), -0.065, 0.06, 0.06, 1, 1, 1.1, [0.5, 0.68]); // piedi
  add(sphere(0.055), 0.065, 0.06, 0.06, 1, 1, 1.1, [0.5, 0.68]);
  add(sphere(0.05), -0.14, 0.22, 0.03, 1, 1.2, 1, [0.62, 0.85]); // braccia
  add(sphere(0.05), 0.14, 0.22, 0.03, 1, 1.2, 1, [0.62, 0.85]);
  const merged = mergeGeometries(parts);
  // la camera guarda quasi dall'alto: il corpo scivola verso il basso dello schermo (+z) per restare visibile sotto la testa
  const pp = merged.getAttribute('position');
  for (let i = 0; i < pp.count; i++) pp.setZ(i, pp.getZ(i) + (0.42 - pp.getY(i)) * 0.55);
  merged.computeVertexNormals();
  return merged;
})();

// ---------------------------------------------------------------------------
// Veicoli
// ---------------------------------------------------------------------------
const MAT_HEX = (color) => '#' + COLORS[color].hex.toString(16).padStart(6, '0');

function makeBadge(hex) {
  const canvas = document.createElement('canvas');
  canvas.width = 192; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sprite.scale.set(1.25, 0.83, 1);
  sprite.renderOrder = 10;
  const set = (n) => {
    ctx.clearRect(0, 0, 192, 128);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(4, 4, 184, 120, 36); ctx.fill();
    if (hex) {
      ctx.fillStyle = hex;
    } else {
      // veicolo jolly: sfondo arcobaleno
      const gr = ctx.createLinearGradient(12, 0, 180, 0);
      ['#e5383b', '#ff8a1f', '#ffc914', '#2fc441', '#3a86ff', '#9b51ff'].forEach((c, i) => gr.addColorStop(i / 5, c));
      ctx.fillStyle = gr;
    }
    ctx.beginPath(); ctx.roundRect(12, 12, 168, 104, 28); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 92px "Trebuchet MS", "Arial Black", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 12; ctx.strokeStyle = 'rgba(40,20,70,0.55)';
    ctx.strokeText(String(n), 96, 68);
    ctx.fillText(String(n), 96, 68);
    tex.needsUpdate = true;
  };
  return { sprite, set };
}

// ombra morbida sotto ai veicoli (senza lastra a terra altrimenti sembrerebbero sospesi)
const shadowTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.filter = 'blur(10px)';
  x.fillStyle = '#000';
  x.beginPath(); x.roundRect(24, 24, 80, 80, 26); x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.42, depthWrite: false, color: 0x2a2450 });

// veicoli "?": carrozzeria scura con un punto interrogativo finché non hanno la strada libera
const mysteryMat = new THREE.MeshStandardMaterial({ color: 0x343242, roughness: 0.5 });
const mysteryMats = COLORS.map(() => mysteryMat);
const qGeo = new THREE.PlaneGeometry(0.62, 0.62).rotateX(-Math.PI / 2);
const qMat = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.beginPath(); x.arc(64, 64, 58, 0, Math.PI * 2); x.fill();
  x.lineWidth = 9; x.strokeStyle = '#ffd21f'; x.stroke();
  x.fillStyle = '#5b21b6';
  x.font = '900 92px "Trebuchet MS", system-ui, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('?', 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
})();

function revealVehicle(v) {
  v.hidden = false;
  v.mesh.traverse((o) => { if (o.material === mysteryMat) o.material = mats[v.color]; });
  if (v.mesh.userData.q) v.mesh.remove(v.mesh.userData.q);
  popVehicle(v);
  spawnDust(v.mesh.position.x, v.mesh.position.z, 7, 1, COLORS[v.color].hex);
  sfx.reveal();
}

function makeVehicleMesh(v) {
  const { group: g, topY, L } = buildVehicleBody(v, v.hidden ? mysteryMats : mats);
  const isTruck = v.type === 'truck';
  const isBig = v.type === 'van' || v.type === 'coach';
  const isMoto = v.type === 'moto';

  // freccia sul tetto
  const arrow = new THREE.Mesh(arrowGeo, arrowMat);
  arrow.position.set(isTruck ? -L * 0.2 : isBig ? 0 : isMoto ? 0.05 : -0.07 * L, topY + 0.012, 0);
  arrow.scale.setScalar(isTruck ? 1.15 : isBig ? 1.25 : isMoto ? 0.7 : 0.95);
  arrow.userData.vehicleId = v.id;
  g.add(arrow);
  if (v.special === 'taxi') {
    // il taxi può uscire anche in retromarcia: freccia doppia
    const back = arrow.clone();
    back.rotation.y = Math.PI;
    back.position.x = -arrow.position.x - 0.14 * L;
    arrow.position.x += 0.3 * L;
    back.position.x = arrow.position.x - 0.6 * L;
    back.userData.vehicleId = v.id;
    g.add(back);
    arrow.userData.twin = back;
  }

  // contatore dei passeggeri ancora da caricare (come nel gioco originale)
  const badge = makeBadge(v.wild ? null : MAT_HEX(v.color));
  badge.sprite.position.set(-(L / 2 + 0.3), 0.3, 0);
  badge.sprite.visible = false;
  g.add(badge.sprite);

  const sh = new THREE.Mesh(shadowGeo, shadowMat);
  sh.scale.set(L + 0.5, 1, 1.5);
  sh.position.set(0, 0.012, 0);
  sh.raycast = () => {};
  sh.renderOrder = -1;
  g.add(sh);

  g.userData = { arrow, topY, L, badge, shadow: sh };
  if (v.hidden) {
    const q = new THREE.Mesh(qGeo, qMat);
    q.position.set(-L * 0.36, topY + 0.03, 0);
    q.raycast = () => {};
    q.renderOrder = 2;
    g.add(q);
    g.userData.q = q;
  }
  return g;
}

// ---------------------------------------------------------------------------
// Ambiente
// ---------------------------------------------------------------------------
const world = new THREE.Group();
scene.add(world);
const sceneryA = new THREE.Group(); // giardino giapponese (tema sakura)
const sceneryR = new THREE.Group(); // palco rock
const sceneryB = new THREE.Group(); // spiaggia
const sceneryC = new THREE.Group(); // neve
const sceneryD = new THREE.Group(); // città di notte
scene.add(sceneryA, sceneryR, sceneryB, sceneryC, sceneryD);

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
const ground = {
  top: addPlane(60, 60, 0, -20, 0xf0c9d6, -0.02),
  park: addPlane(60, 40, 0, 17, 0xc6c9e6, -0.015), // parcheggio: da z=-4.3 in giù
  road: addPlane(40, 4.35, 0, 0.275, 0x8a8ba0, 0.0, true, 0), // asfalto slot, a tutta larghezza
  curb: addPlane(40, 0.16, 0, 2.45, 0xb9bacd, 0.004, true, 0), // cordolo chiaro
};

// Giardino giapponese: ciliegi, lanterna, fontana di bambù e petali sul prato
function makeSakura(x, z, sc) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 1.1, 8), std(0x8a5a44));
  trunk.position.y = 0.5;
  g.add(trunk);
  const pinks = [0xffb7d1, 0xff9ec3, 0xffc6dc, 0xf88fb8];
  const blobs = [[0, 1.6, 0, 1.15], [-0.75, 1.25, 0.2, 0.8], [0.8, 1.3, -0.1, 0.85], [0.1, 2.15, 0.1, 0.8], [-0.2, 1.4, 0.8, 0.7], [0.3, 1.5, -0.8, 0.7]];
  blobs.forEach(([bx, by, bz, r], i) => {
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), std(pinks[i % 4], { roughness: 0.9 }));
    b.position.set(bx, by, bz);
    b.castShadow = true;
    g.add(b);
  });
  g.position.set(x, 0, z);
  g.scale.setScalar(sc);
  sceneryA.add(g);
}
makeSakura(-5.5, -4.6, 0.75);
makeSakura(5.6, -5.4, 0.8);
function makeLantern(x, z) {
  const g = new THREE.Group();
  const stone = std(0xc9c6cf, { roughness: 0.8 });
  const part = (geo, y) => { const m = new THREE.Mesh(geo, stone); m.position.y = y; m.castShadow = true; g.add(m); };
  part(new THREE.CylinderGeometry(0.3, 0.36, 0.14, 10), 0.07);
  part(new THREE.CylinderGeometry(0.11, 0.13, 0.5, 8), 0.4);
  part(new THREE.BoxGeometry(0.46, 0.3, 0.46), 0.8);
  part(new THREE.ConeGeometry(0.46, 0.28, 4).rotateY(Math.PI / 4), 1.08);
  g.position.set(x, 0, z);
  sceneryA.add(g);
}
makeLantern(4.55, -3.3);
(function fountain() {
  const g = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.22, 16), std(0xb8b5c2));
  rim.position.y = 0.11;
  const water = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.02, 16), std(0xa9e3c4, { roughness: 0.2 }));
  water.position.y = 0.23;
  const bamboo = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 8), std(0x7fbf5a));
  bamboo.position.set(-0.6, 0.55, 0);
  g.add(rim, water, bamboo);
  g.position.set(-4.4, 0, -3.3);
  sceneryA.add(g);
})();
(function petals() {
  const geo = new THREE.CircleGeometry(0.1, 6).rotateX(-Math.PI / 2).scale(1, 1, 0.65);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffeef4 });
  const im = new THREE.InstancedMesh(geo, mat, 60);
  const rnd = mulberry32(7);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 60; i++) {
    m4.makeRotationY(rnd() * 6.28);
    m4.setPosition((rnd() - 0.5) * 16, 0.005, -3.8 - rnd() * 8);
    im.setMatrixAt(i, m4);
  }
  sceneryA.add(im);
})();

// ---------------------------------------------------------------------------
// Mondi: spiaggia, neve, città di notte (decorazioni ai lati dell'anello)
// ---------------------------------------------------------------------------
(function buildBeach() {
  function palm(x, z, sc, lean) {
    const g = new THREE.Group();
    for (let k = 0; k < 6; k++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.1 - k * 0.008, 0.12 - k * 0.008, 0.5, 8), std(k % 2 ? 0x9a6a3a : 0xb07a44));
      seg.position.set(lean * k * k * 0.03, 0.25 + k * 0.48, 0);
      seg.rotation.z = -lean * k * 0.06;
      seg.castShadow = true;
      g.add(seg);
    }
    const topX = lean * 36 * 0.03, topY = 3.1;
    for (let k = 0; k < 7; k++) {
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.2, 1.5, 4).rotateZ(Math.PI / 2).translate(0.75, 0, 0), std(k % 2 ? 0x2fa84f : 0x3cc45c, { roughness: 0.8 }));
      leaf.position.set(topX, topY, 0);
      leaf.rotation.y = (k / 7) * Math.PI * 2;
      leaf.rotation.z = -0.35;
      leaf.scale.set(1, 0.35, 1);
      g.add(leaf);
    }
    g.position.set(x, 0, z);
    g.scale.setScalar(sc);
    sceneryB.add(g);
  }
  palm(-5.7, -4.4, 0.75, 0.35);
  palm(5.8, -5.2, 0.8, -0.35);
  palm(-6.4, -9.2, 0.95, 0.3);
  palm(6.5, -9.8, 0.95, -0.3);
  function umbrella(x, z, c1) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 6), std(0xf3f3f3));
    pole.position.y = 0.75;
    const top = new THREE.Mesh(new THREE.ConeGeometry(0.85, 0.4, 12), std(c1, { roughness: 0.8 }));
    top.position.y = 1.55;
    const towel = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.02, 0.5), std(0xffffff));
    towel.position.set(0.1, 0.01, 0.75);
    g.add(pole, top, towel);
    g.position.set(x, 0, z);
    g.rotation.z = 0.12;
    sceneryB.add(g);
  }
  umbrella(-4.4, -3.2, 0xff5a5a);
  umbrella(4.5, -3.4, 0xffc933);
  // onde sulla riva e conchiglie
  const wave = new THREE.Mesh(new THREE.PlaneGeometry(40, 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xb8ecf7, transparent: true, opacity: 0.8 }));
  wave.position.set(0, 0.006, -14.5);
  sceneryB.add(wave);
  const geo = new THREE.SphereGeometry(0.09, 8, 6).scale(1, 0.5, 1);
  const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffe2ec }), 30);
  const rnd = mulberry32(11), m4 = new THREE.Matrix4();
  for (let i = 0; i < 30; i++) { m4.makeRotationY(rnd() * 6.28); m4.setPosition((rnd() - 0.5) * 16, 0.04, -3.8 - rnd() * 8); im.setMatrixAt(i, m4); }
  sceneryB.add(im);
})();
(function buildSnow() {
  function pine(x, z, sc) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.6, 7), std(0x7a5236));
    trunk.position.y = 0.3;
    g.add(trunk);
    for (let k = 0; k < 4; k++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(1.0 - k * 0.2, 0.95, 9), std(0x2f8a5a, { roughness: 0.9 }));
      c.position.y = 0.95 + k * 0.62;
      c.castShadow = true;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.6 - k * 0.13, 0.4, 9), std(0xffffff, { roughness: 1 }));
      cap.position.y = 1.2 + k * 0.62;
      g.add(c, cap);
    }
    g.position.set(x, 0, z);
    g.scale.setScalar(sc);
    sceneryC.add(g);
  }
  pine(-5.6, -4.6, 0.7);
  pine(5.7, -5.4, 0.75);
  pine(-6.5, -9.4, 0.95);
  pine(6.6, -9.9, 0.95);
  function snowman(x, z) {
    const g = new THREE.Group();
    const w = std(0xffffff, { roughness: 0.9 });
    for (const [y, r] of [[0.4, 0.4], [1.0, 0.3], [1.45, 0.22]]) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), w);
      b.position.y = y;
      b.castShadow = true;
      g.add(b);
    }
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.22, 6).rotateX(Math.PI / 2), std(0xff8a1f));
    nose.position.set(0, 1.45, 0.24);
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 10), std(0x222230));
    hat.position.y = 1.72;
    g.add(nose, hat);
    g.position.set(x, 0, z);
    sceneryC.add(g);
  }
  snowman(-4.4, -3.3);
  snowman(4.5, -3.4);
  // fiocchi sul terreno
  const geo = new THREE.CircleGeometry(0.07, 6).rotateX(-Math.PI / 2);
  const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }), 80);
  const rnd = mulberry32(21), m4 = new THREE.Matrix4();
  for (let i = 0; i < 80; i++) { m4.makeRotationY(rnd() * 6.28); m4.setPosition((rnd() - 0.5) * 16, 0.006, -3.8 - rnd() * 9); im.setMatrixAt(i, m4); }
  sceneryC.add(im);
})();
(function buildNight() {
  const rnd = mulberry32(31);
  function tower(x, z, w, h, d) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), std(0x232a52, { roughness: 0.9 }));
    body.position.y = h / 2;
    body.castShadow = true;
    g.add(body);
    // finestre accese (una sola istanza per palazzo)
    const rows = Math.floor(h / 0.55), cols = Math.max(2, Math.floor(w / 0.5));
    const win = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.2, 0.28), new THREE.MeshBasicMaterial({ color: 0xffd98a }), rows * cols);
    const m4 = new THREE.Matrix4();
    let k = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const on = rnd() < 0.55;
      m4.makeTranslation(-w / 2 + (c + 0.5) * (w / cols), 0.45 + r * 0.55, d / 2 + 0.01);
      if (!on) m4.scale(new THREE.Vector3(0, 0, 0));
      win.setMatrixAt(k++, m4);
    }
    g.add(win);
    g.position.set(x, 0, z);
    sceneryD.add(g);
  }
  tower(-5.9, -4.6, 1.5, 3.4, 1.2);
  tower(5.9, -5.2, 1.6, 4.4, 1.2);
  tower(-7.0, -9.2, 2.0, 6.0, 1.5);
  tower(7.0, -9.8, 2.0, 5.2, 1.5);
  // lampioni e luna
  function lamp(x, z) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 2.0, 6), std(0x2a2f55));
    pole.position.y = 1;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe9a6 }));
    bulb.position.y = 2.05;
    const glow = new THREE.PointLight(0xffd98a, 10, 6, 2);
    glow.position.y = 2.0;
    g.add(pole, bulb, glow);
    g.position.set(x, 0, z);
    sceneryD.add(g);
  }
  lamp(-4.4, -3.2);
  lamp(4.5, -3.3);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(1.1, 20, 16), new THREE.MeshBasicMaterial({ color: 0xf6f1d4 }));
  moon.position.set(-3, 9, -22);
  sceneryD.add(moon);
  const stars = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 5, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), 60);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 60; i++) { m4.setPosition((rnd() - 0.5) * 30, 4 + rnd() * 10, -20 - rnd() * 4); stars.setMatrixAt(i, m4); }
  sceneryD.add(stars);
})();

const slotMeshes = [];
const slotParts = []; // [mesh, chiave colore del tema]
let plusLabels = [];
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
for (let i = 0; i < DISPLAY_SLOTS; i++) {
  const vip = i === 0;
  const locked = i >= TOTAL_SLOTS;
  const border = addPlane(SLOT_W + 0.1, SLOT_LEN + 0.1, SLOT_X(i), SLOT_Z, vip ? 0xffc233 : locked ? 0x6fcf8a : 0xc9cadb, 0.012, true, 0.16);
  const fill = addPlane(SLOT_W, SLOT_LEN, SLOT_X(i), SLOT_Z, locked ? 0x7f8c9a : 0x737489, 0.02, true, 0.13);
  border.rotation.y = fill.rotation.y = SLOT_ROT;
  slotParts.push([border, vip ? null : locked ? 'lockB' : 'slotB'], [fill, vip ? null : locked ? 'lockF' : 'slotF']);
  if (locked) {
    const plus = new THREE.Mesh(
      new THREE.PlaneGeometry(0.7, 0.7).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: labelTexture('+', '#6fe08c'), transparent: true })
    );
    plus.position.set(SLOT_X(i), 0.03, SLOT_Z);
    plus.rotation.y = SLOT_ROT;
    scene.add(plus);
    plusLabels.push(plus);
    continue;
  }
  const m = { border, fill, label: null };
  if (i === TOTAL_SLOTS - 1) {
    // lucchetto sull'ultimo posteggio, visibile solo nei livelli con un posto in meno
    const lock = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.62).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: labelTexture('🔒', '#ffffff'), transparent: true })
    );
    lock.position.set(SLOT_X(i), 0.035, SLOT_Z);
    lock.rotation.y = SLOT_ROT;
    lock.visible = false;
    scene.add(lock);
    m.lock = lock;
  }
  if (vip) {
    m.label = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: labelTexture('VIP', '#ffc233'), transparent: true })
    );
    m.label.position.set(SLOT_X(i), 0.03, SLOT_Z);
    m.label.rotation.y = SLOT_ROT;
    scene.add(m.label);
  }
  slotMeshes.push(m);
}
function paintLastSlot(locked) {
  const m = slotMeshes[TOTAL_SLOTS - 1];
  m.border.material.color.setHex(TH()[locked ? 'lockB' : 'slotB']);
  m.fill.material.color.setHex(TH()[locked ? 'lockF' : 'slotF']);
  m.lock.visible = locked;
}
function paintVipSlot(active) {
  const m = slotMeshes[0];
  m.border.material.color.setHex(active ? 0xffd25a : 0x9b8340);
  m.fill.material.color.setHex(active ? 0x6d6040 : 0x4e5166);
  m.label.material.opacity = active ? 1 : 0.55;
}
paintVipSlot(false);

// ---------------------------------------------------------------------------
// Palco rock: amplificatori, fulmini al neon, riflettori
// ---------------------------------------------------------------------------
const beams = [];
(function buildRockStage() {
  const black = () => std(0x14141a, { roughness: 0.8 });
  // pila di amplificatori (testata + 2 casse), fronte verso la camera (+z)
  function amp(x, z, sc, rotY = 0) {
    const g = new THREE.Group();
    const cab = (y, h) => {
      const b = new THREE.Mesh(new RoundedBoxGeometry(1.5, h, 0.8, 3, 0.05), black());
      b.position.y = y + h / 2;
      b.castShadow = true;
      g.add(b);
      const grille = new THREE.Mesh(new THREE.PlaneGeometry(1.3, h - 0.18), std(0x2c2c36, { roughness: 1 }));
      grille.position.set(0, y + h / 2, 0.41);
      g.add(grille);
      for (const sx of [-0.33, 0.33]) {
        for (const sy of [-1, 1]) {
          const cone = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), std(0x0b0b0f, { roughness: 1 }));
          cone.position.set(sx, y + h / 2 + sy * (h / 4 - 0.02), 0.415);
          g.add(cone);
        }
      }
    };
    cab(0, 1.05);
    cab(1.05, 1.05);
    const head = new THREE.Mesh(new RoundedBoxGeometry(1.5, 0.5, 0.7, 3, 0.04), std(0x1b1b22, { roughness: 0.6 }));
    head.position.y = 2.1 + 0.25;
    head.castShadow = true;
    g.add(head);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.1), new THREE.MeshBasicMaterial({ color: 0xe7d8a8 }));
    strip.position.set(0, 2.1 + 0.25, 0.356);
    g.add(strip);
    for (let k = 0; k < 6; k++) {
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 8).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xcfcfd8 }));
      knob.position.set(-0.5 + k * 0.2, 2.1 + 0.14, 0.375);
      g.add(knob);
    }
    const led = new THREE.Mesh(new THREE.CircleGeometry(0.04, 8), new THREE.MeshBasicMaterial({ color: 0xff2640 }));
    led.position.set(0.62, 2.1 + 0.36, 0.365);
    g.add(led);
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    g.scale.setScalar(sc);
    sceneryR.add(g);
  }
  amp(-5.6, -4.8, 0.95, 0.35);
  amp(5.7, -5.4, 1.0, -0.35);
  amp(-6.4, -9.5, 1.15, 0.3);
  amp(6.5, -10, 1.15, -0.3);

  // fulmine al neon (forma originale a zig-zag), con alone rosso
  function bolt(x, z, sc, rot, col, y) {
    const sh = new THREE.Shape();
    const pts = [[0.15, 1.6], [-0.6, 0.15], [-0.05, 0.15], [-0.35, -1.6], [0.6, 0.35], [0.05, 0.35], [0.5, 1.6]];
    sh.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    sh.closePath();
    const m = new THREE.Mesh(new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.rotation.y = rot;
    m.scale.setScalar(sc);
    sceneryR.add(m);
  }
  for (const [x, z, sc, rot] of [[-5.6, -1.8, 1.0, 0.25], [5.7, -2.2, 0.9, -0.2], [-4.2, -7.6, 1.5, 0.15], [4.4, -7.2, 1.4, -0.15]]) {
    bolt(x, z, sc * 1.14, rot, 0xe0192f, 0.005);
    bolt(x, z, sc, rot, 0xffd21f, 0.008);
  }
  // riflettori: coni di luce additivi che oscillano lentamente
  const beamGeo = new THREE.ConeGeometry(1.6, 14, 24, 1, true).translate(0, -7, 0);
  for (const [x, col, ph] of [[-5, 0xff2a52, 0], [5, 0x4a7bff, 1.7], [0, 0xffc233, 3.2]]) {
    const m = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(x, 12, -11);
    m.userData = { ph, x };
    sceneryR.add(m);
    beams.push(m);
  }
  // luci colorate di scena
  const l1 = new THREE.PointLight(0xff2a52, 90, 22, 2);
  l1.position.set(-6, 5, -3);
  const l2 = new THREE.PointLight(0x4a7bff, 90, 22, 2);
  l2.position.set(6, 5, -3);
  sceneryR.add(l1, l2);
})();

function applyTheme(name) {
  themeName = THEMES[name] ? name : 'sakura';
  const t = TH();
  scene.background.setHex(t.bg);
  hemi.color.setHex(t.hemi[0]);
  hemi.groundColor.setHex(t.hemi[1]);
  hemi.intensity = t.hemi[2];
  sun.color.setHex(t.sun[0]);
  sun.intensity = t.sun[1];
  ground.top.material.color.setHex(t.top);
  ground.park.material.color.setHex(t.park);
  ground.road.material.color.setHex(t.road);
  ground.curb.material.color.setHex(t.curb);
  for (const [mesh, key] of slotParts) if (key) mesh.material.color.setHex(t[key]);
  for (const p of plusLabels) {
    p.material.map.dispose();
    p.material.map = labelTexture('+', t.plus);
    p.material.needsUpdate = true;
  }
  sceneryA.visible = themeName === 'sakura';
  sceneryR.visible = themeName === 'rock';
  sceneryB.visible = themeName === 'spiaggia';
  sceneryC.visible = themeName === 'neve';
  sceneryD.visible = themeName === 'notte';
  document.body.classList.toggle('dark', themeName === 'notte');
  document.body.classList.toggle('rock', themeName === 'rock');
  const fl = document.querySelector('#level .fl');
  if (fl) fl.textContent = themeName === 'rock' ? '⚡⚡' : '🔥🔥';
  const tb = document.getElementById('thm');
  if (tb) tb.textContent = themeMode === 'rock' ? WORLDS[0].ico : '🎸';
  audio.setTheme(themeName);
}

// piastra della griglia (costruita per livello)
let boardGroup = null;
let boardRect = null;

function buildBoard(cols, rows) {
  CELL = GRID_SC = Math.min(CELL_MAX, GRID_W / cols);
  if (boardGroup) scene.remove(boardGroup);
  boardGroup = new THREE.Group();
  const w = cols * CELL, d = rows * CELL;
  const zc = GRID_TOP + d / 2;
  // niente lastra: i veicoli stanno direttamente sul piazzale (come nel gioco originale)
  gridCenter.set(0, 0, zc);
  boardGroup.position.set(0, 0, -zc);
  const pivot = new THREE.Group();
  pivot.add(boardGroup);
  pivot.position.set(0, 0, zc);
  pivot.rotation.y = GRID_ROT;
  scene.add(pivot);
  boardGroup = pivot;
  boardRect = { x0: -w / 2, x1: w / 2, z0: GRID_TOP, z1: GRID_TOP + d };
}

const cellX = (c, cols) => (c - (cols - 1) / 2) * CELL;
const cellZ = (r) => GRID_TOP + (r + 0.5) * CELL;

// ---------------------------------------------------------------------------
// Stato di gioco
// ---------------------------------------------------------------------------
const ui = {
  level: document.getElementById('level-t'),
  pause: document.getElementById('pause'),
  levelBtn: document.getElementById('level'),
  levels: document.getElementById('levels'),
  lvGrid: document.getElementById('lv-grid'),
  lvClose: document.getElementById('lv-close'),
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
  bTurret: document.getElementById('b-turret'),
  bHint: document.getElementById('b-hint'),
  aim: document.getElementById('aim'),
  aimChips: document.getElementById('aim-chips'),
  stDiff: document.getElementById('st-diff'),
  stStars: document.getElementById('st-stars'),
  stName: document.getElementById('st-name'),
  stScore: document.getElementById('st-score-n'),
  stCoins: document.getElementById('st-coins'),
  stCoinsN: document.getElementById('st-coins-n'),
  banner: document.getElementById('banner'),
  lvTot: document.getElementById('lv-tot'),
  shop: document.getElementById('shop'),
  shopRows: document.getElementById('shop-rows'),
  shopCoins: document.getElementById('shop-coins'),
  chal: document.getElementById('chal'),
  chalT: document.getElementById('chal-t'),
  chalN: document.getElementById('chal-n'),
  chalBar: document.getElementById('chal-bar'),
  combo: document.getElementById('combo'),
  fx: document.getElementById('fx'),
  gifts: document.getElementById('gifts'),
  wheel: document.getElementById('wheel'),
  whDisc: document.getElementById('wh-disc'),
  whMsg: document.getElementById('wh-msg'),
  whBtn: document.getElementById('wh-btn'),
  col: document.getElementById('col'),
  coll: document.getElementById('coll'),
  clRows: document.getElementById('cl-rows'),
  mis: document.getElementById('mis'),
  misDot: document.getElementById('mis-dot'),
  daily: document.getElementById('daily'),
  dlDays: document.getElementById('dl-days'),
  dlClaim: document.getElementById('dl-claim'),
  dlMsg: document.getElementById('dl-msg'),
  dlStreak: document.getElementById('dl-streak'),
  msRows: document.getElementById('ms-rows'),
  msTimer: document.getElementById('ms-timer'),
};

// ---------------------------------------------------------------------------
// Profilo del giocatore: monete, punteggio, record e bonus accumulati (salvati nel browser)
// ---------------------------------------------------------------------------
const BOOSTERS = {
  vip: { name: 'VIP', ico: '👑', price: 40, desc: 'Sblocca lo slot extra' },
  arrange: { name: 'Disporre', ico: '🔀', price: 30, desc: 'Riordina la griglia' },
  shuffle: { name: 'Mescola', ico: '🎲', price: 30, desc: 'Rimescola i passeggeri' },
  turret: { name: 'Torretta', ico: '🎯', price: 60, desc: 'Elimina un colore' },
  hint: { name: 'Aiuto', ico: '💡', price: 15, desc: 'Evidenzia il veicolo da toccare' },
};
const BOOSTER_KEYS = Object.keys(BOOSTERS);
// icone 3D (immagini disegnate una volta con three.js); se WebGL non basta restano le emoji
const ICONS = renderBoosterIcons();
const iconHtml = (k, cls = 'ico3d') => (ICONS[k] ? '<img class="' + cls + '" alt="" src="' + ICONS[k] + '">' : BOOSTERS[k].ico);
for (const k of BOOSTER_KEYS) {
  const btn = document.getElementById('b-' + k);
  if (btn && ICONS[k]) btn.querySelector('.ico').innerHTML = iconHtml(k);
}
function loadProfile() {
  let p = null;
  try { p = JSON.parse(store.getItem('trafficProfile')); } catch (e) { p = null; }
  if (!p || typeof p !== 'object') p = {};
  p.coins = Number.isFinite(p.coins) ? p.coins : 100;
  p.score = Number.isFinite(p.score) ? p.score : 0;
  p.best = p.best && typeof p.best === 'object' ? p.best : {}; // livello -> { score, stars }
  p.inv = p.inv && typeof p.inv === 'object' ? p.inv : {};
  for (const k of BOOSTER_KEYS) p.inv[k] = Number.isFinite(p.inv[k]) ? Math.max(0, p.inv[k]) : k === 'hint' ? 3 : 1;
  dailyStatus(p); // normalizza p.daily (profili salvati prima dei premi giornalieri non lo hanno)
  ensureMissions(p, new Date(), maxUnlocked());
  return p;
}
const profile = loadProfile();
const saveProfile = () => { try { store.setItem('trafficProfile', JSON.stringify(profile)); } catch (e) { /* storage pieno o bloccato */ } };
// i progressi delle missioni cambiano di continuo (a ogni passeggero): si salvano a intervalli
let saveT = 0;
const saveSoon = () => { if (!saveT) saveT = setTimeout(() => { saveT = 0; saveProfile(); }, 1500); };
window.addEventListener('pagehide', saveProfile);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveProfile(); });
const starsText = (n, max = 5) => '★'.repeat(n) + '<i>' + '★'.repeat(max - n) + '</i>';
function paintCoins() {
  ui.stCoinsN.textContent = profile.coins;
}
function paintScore() {
  ui.stScore.textContent = G ? Math.round(G.base * G.diff.mult) : 0;
}
function paintDiff(d) {
  ui.stStars.innerHTML = d.bonus ? '🎁' : starsText(d.stars);
  ui.stName.textContent = d.name + (d.hard ? ' 🔥' : '');
  ui.stDiff.className = 'chip2 ' + (d.bonus ? 'bonus' : 'd' + d.stars);
}
function showBanner(n, d, notes = []) {
  document.getElementById('bn-4').innerHTML = notes.join('<br>');
  document.getElementById('bn-1').textContent = 'Livello ' + n;
  const b2 = document.getElementById('bn-2');
  b2.innerHTML = d.bonus ? '🎁 Livello bonus' : '<span class="st">' + '★'.repeat(d.stars) + '</span> ' + d.name;
  b2.style.background = d.bonus ? '#e08a00' : getComputedStyle(ui.stDiff).backgroundColor;
  document.getElementById('bn-3').textContent = d.bonus ? 'Breve e facile: monete ×3!' : d.hard ? 'Livello speciale: punti ×' + d.mult : 'Punti ×' + d.mult;
  ui.banner.classList.remove('show');
  void ui.banner.offsetWidth; // riavvia l'animazione
  ui.banner.classList.add('show');
}

const HINT_DEFAULT = document.getElementById('hint').textContent;
let toastT = 0;
function toast(text) {
  ui.hint.textContent = text;
  ui.hint.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => ui.hint.classList.remove('show'), 2400);
}

// coriandoli di fine livello
const confetti = createConfetti(document.getElementById('confetti'));
const confettiColors = () => [...COLORS.map((c) => '#' + c.hex.toString(16).padStart(6, '0')), '#ffd24a', '#ffffff', '#ff4d6d'];

// anello luminoso che indica il veicolo suggerito
const hintRing = (() => {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.shadowColor = '#ffd21f'; x.shadowBlur = 14;
  x.strokeStyle = '#ffe36a'; x.lineWidth = 13;
  x.beginPath(); x.roundRect(16, 16, 224, 96, 34); x.stroke();
  x.stroke();
  x.stroke();
  x.fillStyle = 'rgba(255,226,106,0.16)'; x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.visible = false;
  m.raycast = () => {};
  m.renderOrder = 5;
  scene.add(m);
  return m;
})();

let G = null; // stato del livello corrente
const tmp = new THREE.Vector3();

function clearLevel() {
  confetti.stop();
  ui.gifts.innerHTML = '';
  ui.wheel.classList.remove('show');
  ui.chal.className = '';
  if (!G) return;
  G.vehicles.forEach((v) => {
    if (!v.mesh) return;
    scene.remove(v.mesh);
    v.mesh.traverse((o) => o.isMesh && o.geometry.dispose());
    v.mesh.userData.badge.sprite.material.map.dispose();
  });
  hintRing.visible = false;
  G.belt.dispose();
}

// passeggeri ancora in coda per colore e posti ancora da riempire sui veicoli colorati (vedi tryBoard)
function recount() {
  G.avail = {};
  G.need = {};
  for (const p of G.belt.remaining()) G.avail[p.color] = (G.avail[p.color] || 0) + 1;
  for (const v of G.vehicles) {
    if (v.wild || v.state === 'leaving' || v.state === 'gone') continue;
    G.need[v.color] = (G.need[v.color] || 0) + Math.max(0, v.cap - v.reserved);
  }
}

// il livello successivo si prepara in anticipo, mentre si gioca: così «Avanti» parte subito
let prefetchT = 0;
let prefetchCancel = null;
function prefetchNext(n) {
  clearTimeout(prefetchT);
  if (prefetchCancel) prefetchCancel();
  prefetchT = setTimeout(() => { prefetchCancel = generateLevelAsync(n + 1, () => { prefetchCancel = null; }); }, 2500);
}

const hatCache = {};
const hatFor = (id) => (id === 'none' ? null : (hatCache[id] ||= hatGeometry(id)));
let spGeos = null;
const specialGeos = () => (spGeos ||= Object.fromEntries(SPECIALS.map((x) => [x.id, specialGeometry(x.id)])));

function startLevel(n) {
  clearLevel();
  store.setItem('trafficLevel', String(n));
  unlockLevel(n);
  const wanted = themeMode === 'auto' ? worldOf(n).theme : themeMode;
  if (wanted !== themeName) applyTheme(wanted);
  const lvl = generateLevel(n);
  buildBoard(lvl.cols, lvl.rows);
  paintLastSlot(lvl.slots < SLOT_COUNT);

  const occ0 = buildOccupancy(lvl.vehicles);
  const hidden = new Set(difficultyOf(n).bonus ? [] : pickHidden(n, lvl.vehicles, (v) => isPathClear(v, occ0, lvl.cols, lvl.rows), mulberry32(n * 53 + 11)));
  const vehicles = lvl.vehicles.map((src) => {
    const v = { ...src, state: 'grid', boarded: 0, reserved: 0, slot: -1, seq: -1, shake: 0, anim: null, hidden: hidden.has(src.id) };
    v.mesh = makeVehicleMesh(v);
    v.psc = v.type === 'moto' ? 1.3 : Math.min(PARK_SC, (SLOT_LEN - 0.15) / (v.len - 0.06));
    const cells = vehicleCells(v);
    const cx = cells.reduce((s, c) => s + cellX(c[0], lvl.cols), 0) / cells.length;
    const cz = cells.reduce((s, c) => s + cellZ(c[1]), 0) / cells.length;
    v.gbase = new THREE.Vector3(cx, 0, cz);
    v.base = gridToWorld(v.gbase);
    v.mesh.position.copy(v.base);
    const [dx, dy] = vehicleDir(v);
    v.heading = Math.atan2(-dy, dx) + GRID_ROT;
    v.mesh.rotation.y = v.heading;
    v.mesh.scale.setScalar(v.type === 'moto' ? GRID_SC * 1.2 : GRID_SC);
    if (v.hidden) v.mesh.userData.q.rotation.y = -v.heading; // il "?" resta dritto qualunque sia il verso del veicolo
    scene.add(v.mesh);
    return v;
  });

  const belt = new Belt(scene, personGeo, PALETTE, GATE.z);
  Object.assign(belt.colors, { wall: TH().wall, border: TH().border, floor: TH().floor });
  // accessori: cappello scelto nella collezione e passeggeri speciali (pochi, con un cimiero e un premio)
  // ai livelli bonus i passeggeri speciali sono il triplo
  const specials = pickSpecials(n, lvl.belt.length * (difficultyOf(n).bonus ? 3 : 1), mulberry32(n * 131 + 7));
  belt.acc = { hat: hatFor(ensureColl(profile).hat), specials, geos: specialGeos() };
  belt.build(lvl.belt, lvl.ringShare);

  G = {
    n,
    level: lvl,
    vehicles,
    occ: buildOccupancy(vehicles),
    slots: new Array(TOTAL_SLOTS).fill(null),
    vipActive: false,
    hintId: -1,
    hintT: 0,
    boosters: profile.inv, // i bonus si accumulano: restano a disposizione anche nei livelli successivi
    diff: difficultyOf(n),
    base: 0, // punti grezzi (prima del moltiplicatore di difficoltà)
    mistakes: 0,
    used: 0,
    departed: 0,
    boardedTot: 0,
    total: vehicles.reduce((t, v) => t + v.cap, 0),
    avail: {},
    need: {},
    turretT: 0,
    turretFx: null,
    aiming: false,
    arrangeT: 0,
    belt,
    flights: [],
    phase: 'play',
    nextBoard: 0,
    seqCounter: 0,
    loseTimer: 0,
    pops: [],
    time: 0,
    clock: 0, // tempo del giocatore (sfide, combo, bonus tempo): vedi update
    rt: 0, // tempo reale trascorso (lampeggi e pulsazioni non accelerano)
    combo: 0,
    bestCombo: 0,
    lastDepart: -99,
    challenge: null,
    chDone: 0,
    chNext: nextChallengeAt(n, 0, 0),
    chRnd: mulberry32(n * 977 + 5),
    gift: null,
    giftCount: 0,
    giftNext: giftPlan(difficultyOf(n).bonus).first,
    giftRnd: mulberry32((Math.random() * 1e9) | 0),
  };
  ui.chal.classList.remove('show');
  recount();
  ui.aim.classList.remove('show');
  ui.bTurret.classList.remove('on');
  turret.g.visible = false;
  ui.level.textContent = 'Livello ' + n;
  paintDiff(G.diff);
  prefetchNext(n);
  paintScore();
  paintCoins();
  const notes = [];
  if (isWorldStart(n) && themeMode === 'auto') notes.push(worldOf(n).ico + ' Nuovo mondo: ' + worldOf(n).name);
  if (lvl.slots < SLOT_COUNT) notes.push('🔒 Livello tosto: solo ' + lvl.slots + ' posteggi');
  if (hidden.size) notes.push('❓ Veicoli a sorpresa: il colore si scopre quando hanno via libera');
  if (G.diff.bonus) notes.push('🎈 Tocca i regali volanti!');
  if (vehicles.some((v) => v.special === 'police')) notes.push('🚓 La polizia salta il traffico');
  if (vehicles.some((v) => v.special === 'ambulance')) notes.push('🚑 L\'ambulanza passa sopra le auto');
  if (vehicles.some((v) => v.special === 'taxi')) notes.push('🚕 Il taxi esce anche in retromarcia');
  if (vehicles.some((v) => v.special === 'fire')) notes.push('🚒 L\'autopompa scavalca un veicolo');
  showBanner(n, G.diff, notes);
  ui.overlay.classList.remove('show');
  ui.hint.textContent = HINT_DEFAULT;
  ui.hint.classList.toggle('show', n === 1);
  paintVipSlot(false);
  refreshBoosters();
  fitCamera();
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
  const s = v.gbase;
  const [dx, dy] = vehicleDir(v);
  // i primi tratti sono nel sistema di riferimento (ruotato) della griglia, poi si passa alla corsia del mondo
  let gp;
  if (dy < 0) {
    gp = [P(s.x, s.z), P(s.x, top - 0.6)];
  } else if (dx !== 0) {
    const side = dx < 0 ? left : right;
    gp = [P(s.x, s.z), P(side, s.z), P(side, top - 0.6)];
  } else {
    const side = s.x < 0 ? left : right;
    gp = [P(s.x, s.z), P(s.x, bottom), P(side, bottom), P(side, top - 0.6)];
  }
  const pts = gp.map((q) => gridToWorld(q));
  pts.push(P(sx, top), P(sx, SLOT_Z));
  return roundedPath(pts, 0.75);
}

function startDrive(v, slotIndex) {
  sfx.drive();
  spawnDust(v.base.x, v.base.z, 6);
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
  for (let i = 1; i <= G.level.slots; i++) if (!G.slots[i]) return i;
  return G.vipActive && !G.slots[0] ? 0 : -1;
}
const slotsFull = () => freeSlot() < 0;

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

canvas.addEventListener('pointerdown', (e) => {
  if (!G || paused || G.phase !== 'play' || G.arrangeT > 0) return;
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
  const { cols, rows } = G.level;
  const plan = exitPlan(v, G.occ, (i) => G.vehicles[i], cols, rows);
  const free = !!plan;
  v.jump = !!plan && plan.jump;
  if (!free || slotIndex < 0) {
    v.shake = 0.35;
    v.mesh.userData.arrow.material = arrowBadMat;
    if (v.mesh.userData.arrow.userData.twin) v.mesh.userData.arrow.userData.twin.material = arrowBadMat;
    if (!free) { G.mistakes++; comboBreak(); chEvent('mistake'); } // conta solo i tocchi su veicoli bloccati (non quelli a slot pieni)
    sfx.bad();
    return false;
  }
  sfx.tap();
  ui.hint.classList.remove('show');
  for (const [x, y] of vehicleCells(v)) G.occ.delete(x + ',' + y);
  if (v.jump || (v.special && v.special !== 'taxi')) sfx.siren();
  if (plan.rev) {
    // taxi in retromarcia: si inverte il senso di marcia (l'animazione lo fa girare)
    v.dir = -v.dir;
    spawnSmoke(v.base.x, v.base.z, 5, 1);
  }
  v.slot = slotIndex;
  v.seq = G.seqCounter++;
  G.slots[slotIndex] = v;
  if (G.hintId === v.id) G.hintT = 0;
  startDrive(v, slotIndex);
  if (v.jump && v.special === 'police') missionEvent('police');
  return true;
}

// ---------------------------------------------------------------------------
// Aggiornamento
// ---------------------------------------------------------------------------
// un passeggero in transito davanti al cancello sale sul veicolo parcheggiato da più tempo
// (e con posti liberi) del suo stesso colore
function tryBoard(p) {
  // la fila indiana ha un ritmo: al massimo un passeggero ogni BOARD_INTERVAL secondi
  if (G.time < G.nextBoard || p.doomed) return false;
  let target = null;
  for (const v of G.slots) {
    if (v && !v.wild && v.color === p.color && v.reserved < v.cap && (!target || v.seq < target.seq)) target = v;
  }
  // veicolo jolly: prende chi non ha un veicolo del suo colore a cui salire, ma solo se di quel colore
  // ci sono più passeggeri di quanti ne servano ai veicoli colorati (così nessun colore resta a corto)
  if (!target && G.avail[p.color] - (G.need[p.color] || 0) > 0) {
    for (const v of G.slots) {
      if (v && v.wild && v.reserved < v.cap && (!target || v.seq < target.seq)) target = v;
    }
  }
  if (!target || target.state !== 'parked') return false;
  G.nextBoard = G.time + BOARD_INTERVAL;
  G.avail[p.color]--;
  if (!target.wild) G.need[p.color]--;
  target.reserved++;
  p.where = 'flight';
  target.mesh.userData.badge.set(target.cap - target.reserved);
  // percorso: dalla posizione sull'anello al cancello, poi dritti fino al veicolo e un salto sul tetto
  const start = p.pos.clone();
  start.y = 0;
  const front = new THREE.Vector3(SLOT_X(target.slot), 0, SLOT_Z - SLOT_LEN / 2 - 0.1);
  target.mesh.updateMatrixWorld(true);
  const roof = target.mesh.localToWorld(new THREE.Vector3(0, target.mesh.userData.topY, 0));
  const pts = [start, new THREE.Vector3(0, 0, GATE.z + 0.3), front, roof];
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + pts[i].distanceTo(pts[i - 1]));
  G.flights.push({ p, v: target, pts, lens, total: lens[lens.length - 1], d: 0 });
  return true;
}

// polvere bianca quando i veicoli partono e arrivano
const puffGeo = new THREE.SphereGeometry(0.2, 14, 10);
const puffs = [];
function spawnDust(x, z, n = 6, power = 1, hex = 0xffffff) {
  for (let i = 0; i < n && puffs.length < 90; i++) {
    const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.85, depthWrite: false }));
    const a = Math.random() * Math.PI * 2, r = Math.random() * 0.35;
    m.position.set(x + Math.cos(a) * r, 0.15, z + Math.sin(a) * r);
    scene.add(m);
    puffs.push({ m, vx: Math.cos(a) * 0.9 * power, vz: Math.sin(a) * 0.9 * power, t: 0, life: 0.5 + Math.random() * 0.35 });
  }
}
// fumo delle gomme: nuvole grigio-bianche più grandi e che restano più a lungo
function spawnSmoke(x, z, n = 2, power = 1) {
  for (let i = 0; i < n && puffs.length < 160; i++) {
    const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({ color: 0xf4f4fa, transparent: true, opacity: 0.8, depthWrite: false }));
    const a = Math.random() * Math.PI * 2, r = Math.random() * 0.22;
    m.position.set(x + Math.cos(a) * r, 0.18 + Math.random() * 0.1, z + Math.sin(a) * r);
    m.scale.setScalar(0.8 + Math.random() * 0.5);
    scene.add(m);
    puffs.push({ m, vx: Math.cos(a) * 0.5 * power, vz: Math.sin(a) * 0.5 * power, t: 0, life: 0.7 + Math.random() * 0.5, grow: 2.8 });
  }
}

function updatePuffs(dt) {
  for (let i = puffs.length - 1; i >= 0; i--) {
    const q = puffs[i];
    q.t += dt;
    const u = q.t / q.life;
    if (u >= 1) {
      scene.remove(q.m);
      q.m.material.dispose();
      puffs.splice(i, 1);
      continue;
    }
    q.m.position.x += q.vx * dt;
    q.m.position.z += q.vz * dt;
    q.m.position.y += dt * 0.5;
    q.m.scale.setScalar(1 + u * (q.grow || 2.2));
    q.m.material.opacity = (q.grow ? 0.8 : 0.85) * (1 - u);
  }
}

function departVehicle(v) {
  // esce di lato "sgommando": prima si stacca dallo slot verso la corsia, poi sfreccia fuori dallo schermo
  const P = (x, z) => new THREE.Vector3(x, 0, z);
  const sx = SLOT_X(v.slot);
  const side = sx <= 0 ? -1 : 1;
  const lane = ROAD_Z + 0.05;
  const pts = roundedPath([P(sx, SLOT_Z), P(sx, lane - 0.2), P(sx, lane), P(side * 12, lane)], 0.8, 10);
  const lens = [0];
  for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + pts[i].distanceTo(pts[i - 1]));
  spawnSmoke(sx, SLOT_Z + 0.4, 8, 1.4);
  sfx.depart();
  G.slots[v.slot] = null;
  G.departed++;
  missionEvent('vehicles');
  comboDepart(v);
  chEvent('depart');
  G.base += 40;
  paintScore();
  v.state = 'leaving';
  v.anim = { kind: 'leave', pts, lens, total: lens[lens.length - 1], d: 0, speed: 1.5, smokeT: 0 };
}

function popVehicle(v) {
  v.pop = 0.28;
}

// c'è un passeggero sull'anello che può salire su uno dei veicoli nello slot?
function ringCanBoard() {
  // un jolly parcheggiato con posti liberi può caricare i passeggeri "extra" di un colore (vedi tryBoard)
  const wildSeat = G.slots.some((v) => v && v.wild && v.reserved < v.cap);
  return G.belt.ringHasMatch((color) => G.slots.some((v) => v && !v.wild && v.color === color && v.reserved < v.cap) || (wildSeat && G.avail[color] - (G.need[color] || 0) > 0));
}

// il gioco sta lavorando (veicoli in manovra, passeggeri che salgono, anello che si riempie) o aspetta una mossa?
function worldBusy() {
  if (G.flights.length || G.turretFx || G.vehicles.some((v) => v.state === 'driving' || v.move)) return true;
  return ringCanBoard() || (G.belt.ringHoles() > 0 && !G.belt.feedersEmpty());
}

// dt = tempo di gioco (moltiplicato dalla velocità), real = tempo effettivamente trascorso
function update(dt, real = dt) {
  if (!G) return;
  G.time += dt;
  G.rt += real;
  // il tempo "del giocatore" (sfide, combo, bonus tempo) segue l'azione mentre il gioco lavora e il tempo reale
  // mentre aspetta una mossa: la velocità salta le attese senza accorciare il tempo per pensare
  const cdt = worldBusy() ? dt : real;
  G.clock += cdt;
  tickChallenge(cdt);
  tickGift(real);

  // lampeggianti della polizia (rosso e blu alternati)
  const flash = Math.floor(G.rt * 5) % 2;
  VMAT.sirenR.emissiveIntensity = flash ? 0.1 : 1.2;
  VMAT.sirenB.emissiveIntensity = flash ? 1.2 : 0.1;

  // anello del suggerimento
  const hv = G.hintT > 0 ? G.vehicles[G.hintId] : null;
  if (hv && hv.state === 'grid') {
    G.hintT -= real;
    hintRing.visible = true;
    hintRing.position.set(hv.mesh.position.x, 0.04, hv.mesh.position.z);
    hintRing.rotation.y = hv.mesh.rotation.y;
    hintRing.scale.set((hv.mesh.userData.L + 0.55) * GRID_SC, 1, 1.45 * GRID_SC);
    hintRing.material.opacity = 0.6 + 0.4 * Math.sin(G.rt * 9);
  } else hintRing.visible = false;

  // veicoli
  for (const v of G.vehicles) {
    const m = v.mesh;
    if (v.hidden && (v.state !== 'grid' || (!v.move && isPathClear(v, G.occ, G.level.cols, G.level.rows)))) revealVehicle(v);
    if (v.hidden) m.userData.q.rotation.y = -m.rotation.y;
    if (v.state === 'driving') {
      const a = v.anim;
      a.speed = Math.min(a.speed + dt * 26, 13);
      a.d += a.speed * dt;
      const h = sampleAnim(a, a.d, tmp);
      m.position.copy(tmp);
      if (v.jump) {
        // la polizia salta sopra al traffico finché è sulla plancia della griglia
        v.lift = (v.lift || 0) + ((inBoard(tmp) ? 0.9 : 0) - (v.lift || 0)) * Math.min(1, dt * 10);
        m.position.y = v.lift;
        m.userData.shadow.visible = v.lift < 0.08;
      }
      v.heading = angleLerp(v.heading, h, Math.min(1, dt * 14));
      m.rotation.y = v.heading;
      m.scale.setScalar(m.scale.x + (v.psc - m.scale.x) * Math.min(1, dt * 3));
      if (a.d >= a.total) {
        v.state = 'parked';
        m.position.set(SLOT_X(v.slot), 0, SLOT_Z);
        m.userData.shadow.visible = true;
        v.jump = false;
        v.heading = Math.PI / 2 + SLOT_ROT; // frontale verso il nastro (−z), inclinato come lo slot
        m.rotation.y = v.heading;
        m.userData.arrow.visible = false;
        if (m.userData.arrow.userData.twin) m.userData.arrow.userData.twin.visible = false;
        m.userData.badge.sprite.visible = true;
        // il contatore resta della stessa dimensione sullo schermo anche sui veicoli lunghi, che da parcheggiati si rimpiccioliscono
        m.userData.badge.sprite.scale.set(1.25 / v.psc, 0.83 / v.psc, 1);
        m.userData.badge.sprite.position.set(-(m.userData.L / 2 + 0.5 / v.psc), 0.3 / v.psc, 0);
        m.userData.badge.set(v.cap - v.reserved);
        popVehicle(v);
        sfx.park();
        spawnDust(SLOT_X(v.slot), SLOT_Z + 1.2, 5, 0.8);
        v.anim = null;
        if (v.boarded >= v.cap) departVehicle(v); // niente passeggeri da caricare (torretta)
      }
    } else if (v.state === 'leaving') {
      const a = v.anim;
      a.speed = Math.min(a.speed + dt * 30, 16);
      a.d += a.speed * dt;
      const h = sampleAnim(a, a.d, tmp);
      m.position.copy(tmp);
      v.heading = angleLerp(v.heading, h, Math.min(1, dt * 16));
      m.rotation.y = v.heading;
      // fumo delle gomme dietro al veicolo
      a.smokeT -= dt;
      if (a.smokeT <= 0 && a.d < a.total - 0.5) {
        a.smokeT = 0.035;
        const bx = m.position.x - Math.cos(v.heading) * 0.55 * v.psc * 2;
        const bz = m.position.z + Math.sin(v.heading) * 0.55 * v.psc * 2;
        spawnSmoke(bx, bz, 2, 0.6);
      }
      if (a.d >= a.total) {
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
        v.shake -= real;
        const [dx, dy] = gridDir(...vehicleDir(v));
        const o = Math.sin(v.shake * 60) * 0.09 * Math.max(0, v.shake / 0.35);
        m.position.set(v.base.x + dx * o, 0, v.base.z + dy * o);
        if (v.shake <= 0) {
          m.position.copy(v.base);
          m.userData.arrow.material = arrowMat;
          if (m.userData.arrow.userData.twin) m.userData.arrow.userData.twin.material = arrowMat;
        }
      }
    }
    if (v.pop > 0) {
      v.pop -= dt;
      const t = Math.max(0, v.pop) / 0.28;
      m.scale.setScalar(v.psc * (1 + Math.sin(t * Math.PI) * 0.12));
      if (v.pop <= 0) m.scale.setScalar(v.psc);
    }
  }

  // passeggeri in marcia verso il veicolo (in fila indiana) e salto sul tetto
  for (let i = G.flights.length - 1; i >= 0; i--) {
    const f = G.flights[i];
    f.d += RUN_SPEED * dt;
    const d = Math.min(f.d, f.total);
    let seg = 1;
    while (seg < f.lens.length - 1 && f.lens[seg] < d) seg++;
    const u = (d - f.lens[seg - 1]) / Math.max(f.lens[seg] - f.lens[seg - 1], 1e-6);
    f.p.pos.lerpVectors(f.pts[seg - 1], f.pts[seg], u);
    if (seg === f.pts.length - 1) {
      f.p.pos.y += Math.sin(Math.PI * u) * 0.8;
      f.p.scale = 1 - 0.55 * u;
    } else {
      f.p.pos.y = Math.abs(Math.sin(f.d * 9)) * 0.07;
    }
    if (f.d >= f.total) {
      G.belt.hide(f.p);
      f.v.boarded++;
      G.boardedTot++;
      missionEvent('passengers');
      chEvent('board');
      if (f.p.special) specialBoarded(f.p, f.v);
      G.base += 10;
      paintScore();
      sfx.board();
      f.v.pop = 0.18;
      G.flights.splice(i, 1);
      if (f.v.state === 'parked' && f.v.boarded >= f.v.cap) departVehicle(f.v);
    }
  }

  updatePuffs(dt);
  updateTracers(dt);
  updateTurret(dt);
  if (G.turretT > 0) G.turretT -= dt;
  if (G.arrangeT > 0) G.arrangeT -= dt;
  const vm = slotMeshes[0];
  if (vm.pop > 0) {
    vm.pop -= dt;
    const k = 1 + Math.sin((Math.max(0, vm.pop) / 0.5) * Math.PI) * 0.18;
    vm.border.scale.set(k, 1, k);
    vm.fill.scale.set(k, 1, k);
  }
  G.belt.update(dt, { play: G.phase === 'play', tryBoard });
  const nc = G.belt.nextColor();
  ui.next.style.background = nc === null ? '#ccc' : '#' + COLORS[nc].hex.toString(16).padStart(6, '0');
  checkEnd(dt);
}

function checkEnd(dt) {
  if (G.phase !== 'play') return;
  // vittoria
  if (!G.belt.count() && !G.flights.length && G.vehicles.every((v) => v.state === 'leaving' || v.state === 'gone')) {
    G.phase = 'won';
    sfx.win();
    refreshBoosters();
    const gameRef = G;
    const res = settleWin();
    // festa: più coriandoli se il livello è perfetto (3 stelle) o è un record
    confetti.start(confettiColors(), 1 + (res.perf - 1) * 0.35 + (res.record && !res.first ? 0.2 : 0));
    const summary = () => {
      sfx.coin();
      const extras = [{ label: '🛒 Negozio', fn: openShop }];
      const waiting = claimable(profile, new Date(), maxUnlocked());
      if (waiting) extras.push({ label: '🎁 Premi e missioni (' + waiting + ')', fn: openDaily });
      showOverlay('Livello completato!', winSummary(res), 'Avanti', () => startLevel(G.n + 1), extras, true);
    };
    setTimeout(() => {
      unlockLevel(G.n + 1);
      // la ruota gira solo la prima volta che si supera un livello
      if (G === gameRef) { if (res.first) openWheel(res, summary); else summary(); }
    }, 1100);
    return;
  }
  // sconfitta: slot tutti occupati e nessun passeggero sull'anello può salire su un veicolo parcheggiato.
  // Se l'anello ha ancora dei vuoti che i rami possono riempire, si aspetta.
  if (G.belt.count() && !G.flights.length && !(G.turretT > 0) && slotsFull()) {
    const any = ringCanBoard();
    const refilling = G.belt.ringHoles() > 0 && !G.belt.feedersEmpty();
    if (!any && !refilling) {
      G.loseTimer += dt;
      if (G.loseTimer > 0.6) {
        G.phase = 'lost';
        sfx.lose();
        refreshBoosters();
        showLose();
      }
      return;
    }
  }
  G.loseTimer = 0;
}

function showLose() {
  const extras = [];
  if (G.boosters.shuffle > 0) extras.push({ label: '🎲 Usa Mescola (' + G.boosters.shuffle + ')', fn: () => resumeWith(useShuffle) });
  if (G.boosters.vip > 0 && !G.vipActive) extras.push({ label: '👑 Usa VIP (' + G.boosters.vip + ')', fn: () => resumeWith(useVip) });
  extras.push({ label: '🛒 Negozio (🪙 ' + profile.coins + ')', fn: openShop });
  showOverlay('Slot pieni!', 'Sull\'anello non c\'è nessun passeggero che possa salire sui veicoli parcheggiati.', 'Riprova', () => startLevel(G.n), extras);
}

// ---- fine livello: punteggio, monete e premi ----
// punti: 10 a passeggero, 40 a veicolo partito, bonus tempo, bonus "nessun errore" e "nessun bonus usato";
// tutto moltiplicato per la difficoltà del livello
function settleWin() {
  const d = G.diff;
  const par = 20 + G.total * 0.25;
  const timeBonus = Math.max(0, Math.round((par - G.clock) * 6));
  const clean = G.mistakes === 0 ? 150 : 0;
  const noBoost = G.used === 0 ? 150 : 0;
  const points = Math.round((G.base + timeBonus + clean + noBoost) * d.mult);
  const perf = 1 + (G.mistakes === 0 ? 1 : 0) + (G.used === 0 ? 1 : 0);
  const prev = profile.best[G.n];
  const first = !prev;
  const record = !prev || points > prev.score;
  let coins = 10 + d.stars * 6 + perf * 5 + (d.hard ? 15 : 0);
  if (d.bonus) coins *= 3;
  if (!first) coins = Math.ceil(coins / 2); // rigiocare un livello già superato frutta la metà
  let gift = null;
  if (first && G.n % 3 === 0) {
    gift = BOOSTER_KEYS[(G.n / 3 - 1) % BOOSTER_KEYS.length];
    profile.inv[gift]++;
  }
  profile.coins += coins;
  profile.score += first ? points : Math.max(0, points - prev.score);
  if (record) profile.best[G.n] = { score: points, stars: Math.max(perf, prev ? prev.stars : 0) };
  else if (perf > prev.stars) prev.stars = perf;
  // missioni del giorno: livello vinto, punti, "senza bonus", "senza errori", 3 stelle, difficoltà alta
  const missions = recordWin(profile, { stars: d.stars, perf, clean: G.mistakes === 0, noBoost: G.used === 0, points }, new Date(), maxUnlocked());
  saveProfile();
  paintCoins();
  paintMissionDot();
  return { d, base: G.base, timeBonus, clean, noBoost, points, perf, record, coins, first, gift, prevBest: prev ? prev.score : 0, missions, combo: G.bestCombo };
}
function winSummary(r) {
  const row = (a, b) => '<div>' + a + '<b>' + b + '</b></div>';
  let h = '<div class="stars3">' + '★'.repeat(r.perf) + '<i>' + '★'.repeat(3 - r.perf) + '</i></div>';
  h += '<div class="sum">';
  h += row('Difficoltà', r.d.bonus ? '🎁 Bonus: monete ×3' : '<span style="color:#c27a00">' + '★'.repeat(r.d.stars) + '</span> ' + r.d.name + ' ×' + r.d.mult);
  h += row('Passeggeri e veicoli', r.base);
  h += row('Bonus tempo', '+' + r.timeBonus);
  if (r.clean) h += row('Nessun errore', '+' + r.clean);
  if (r.noBoost) h += row('Nessun bonus usato', '+' + r.noBoost);
  h += '<div class="tot">' + 'Punteggio<b>' + r.points + (r.record && !r.first ? '<span class="rec">RECORD</span>' : '') + '</b></div>';
  h += '<div class="tot">' + '🪙 Monete' + '<b>+' + r.coins + '</b></div>';
  if (r.wheel) h += row('🎡 Ruota', r.wheel);
  if (r.combo >= 2) h += row('Combo massimo', '×' + r.combo);
  if (r.gift) h += '<div>🎁 Regalo<b>' + BOOSTERS[r.gift].ico + ' ' + BOOSTERS[r.gift].name + '</b></div>';
  for (const m of r.missions || []) h += '<div>🎯 Missione completata<b>✓</b></div><div style="font-size:12px;margin-top:-4px;opacity:.75">' + missionText(m) + '</div>';
  h += '</div>';
  if (!r.first) h += '<div style="font-size:12px;margin:-6px 0 10px;opacity:.7">Livello già superato: monete dimezzate</div>';
  return h;
}

// ---- regali volanti: passano mentre si gioca, si toccano al volo ----
const nextGiftDelay = () => { const p = giftPlan(G.diff.bonus); return p.min + G.giftRnd() * (p.max - p.min); };
function removeGift() {
  if (!G.gift) return;
  G.gift.el.remove();
  G.gift = null;
  G.giftNext = G.rt + nextGiftDelay();
}
function spawnGift() {
  const el = document.createElement('button');
  el.className = 'gift';
  el.setAttribute('aria-label', 'Regalo volante');
  el.innerHTML = '<i class="bal"></i><b>🎁</b>';
  const g = { el, t: 0, dur: 8, dir: G.giftRnd() < 0.5 ? 1 : -1, y: 31 + G.giftRnd() * 11 };
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); takeGift(g); });
  G.gift = g;
  G.giftCount++;
  placeGift(g);
  ui.gifts.appendChild(el);
}
function placeGift(g) {
  const u = g.t / g.dur;
  g.el.style.left = (g.dir > 0 ? -10 + 120 * u : 110 - 120 * u).toFixed(2) + '%';
  g.el.style.top = (g.y + Math.sin(g.t * 2.4) * 2).toFixed(2) + '%';
}
function tickGift(dt) {
  if (G.phase !== 'play') { removeGift(); return; }
  if (G.gift) {
    G.gift.t += dt;
    if (G.gift.t >= G.gift.dur) removeGift();
    else placeGift(G.gift);
  } else if (G.giftCount < giftPlan(G.diff.bonus).count && G.rt >= G.giftNext) spawnGift();
}
function takeGift(g) {
  if (G.gift !== g || paused || G.phase !== 'play') return;
  const r = giftReward(G.giftRnd);
  if (r.coins) profile.coins += r.coins;
  if (r.inv) profile.inv[r.inv]++;
  const el = document.createElement('div');
  el.className = 'ft gold';
  el.textContent = r.coins ? '+' + r.coins + ' 🪙' : '+1 ' + BOOSTERS[r.inv].name;
  el.style.left = Math.min(80, Math.max(20, parseFloat(g.el.style.left))) + '%';
  el.style.top = g.el.style.top;
  ui.fx.appendChild(el);
  setTimeout(() => el.remove(), 1600);
  removeGift();
  sfx.special();
  saveProfile();
  paintCoins();
  refreshBoosters();
}

// ---- ruota della fortuna a fine livello ----
(() => {
  const step = 360 / WHEEL.length;
  ui.whDisc.style.background = 'conic-gradient(' + WHEEL.map((p, i) => p.color + ' ' + i * step + 'deg ' + (i + 1) * step + 'deg').join(',') + ')';
  ui.whDisc.innerHTML = WHEEL.map((p, i) => '<span style="transform: rotate(' + (i + 0.5) * step + 'deg) translateY(-80px)">' + p.label + '</span>').join('');
})();
function openWheel(res, done) {
  const gameRef = G;
  const SPIN = 3.2;
  ui.whDisc.style.transition = 'none';
  ui.whDisc.style.transform = 'rotate(0deg)';
  ui.whMsg.textContent = 'Monete del livello: ' + res.coins;
  ui.whBtn.textContent = 'Gira!';
  ui.whBtn.disabled = false;
  ui.whBtn.onclick = () => {
    ui.whBtn.disabled = true;
    const i = spinWheel(Math.random);
    const gain = wheelGain(i, res.coins);
    // il premio si assegna subito (così non si perde se si chiude la pagina), si mostra quando il disco si ferma
    profile.coins += gain.coins;
    if (gain.inv) profile.inv[gain.inv]++;
    saveProfile();
    res.coins += gain.coins;
    res.wheel = WHEEL[i].label;
    void ui.whDisc.offsetWidth;
    ui.whDisc.style.transition = 'transform ' + SPIN + 's cubic-bezier(.12,.7,.12,1)';
    ui.whDisc.style.transform = 'rotate(' + wheelAngle(i, 5, Math.random() * 2 - 1) + 'deg)';
    sfx.wheel(SPIN);
    setTimeout(() => {
      if (G !== gameRef) return;
      ui.whMsg.textContent = gain.inv ? 'Hai vinto: +1 ' + BOOSTERS[gain.inv].name + '!' : 'Hai vinto: +' + gain.coins + ' monete!';
      sfx.special();
      paintCoins();
      refreshBoosters();
      ui.whBtn.textContent = 'Continua';
      ui.whBtn.disabled = false;
      ui.whBtn.onclick = () => { ui.wheel.classList.remove('show'); done(); };
    }, SPIN * 1000 + 150);
  };
  ui.wheel.classList.add('show');
}

// ---- negozio dei bonus ----
let shopPrevPause = false;
function paintShop() {
  ui.shopCoins.textContent = '🪙 ' + profile.coins;
  ui.shopRows.innerHTML = '';
  for (const k of BOOSTER_KEYS) {
    const b = BOOSTERS[k];
    const row = document.createElement('div');
    row.className = 'shop-row';
    row.innerHTML = '<span class="ico">' + iconHtml(k, 'ico3d big') + '</span><span class="nm">' + b.name + '<small>' + b.desc + ' · ne hai ' + profile.inv[k] + '</small></span>';
    const btn = document.createElement('button');
    btn.textContent = '🪙 ' + b.price;
    btn.disabled = profile.coins < b.price;
    btn.onclick = () => buyBooster(k);
    row.appendChild(btn);
    ui.shopRows.appendChild(row);
  }
}
function buyBooster(k) {
  const price = BOOSTERS[k].price;
  if (profile.coins < price) return false;
  profile.coins -= price;
  profile.inv[k]++;
  saveProfile();
  sfx.coin();
  paintCoins();
  paintShop();
  if (G) refreshBoosters();
  return true;
}
function openShop() {
  if (ui.shop.classList.contains('show')) return;
  shopPrevPause = paused;
  paused = true;
  audio.setPaused(true);
  paintShop();
  ui.shop.classList.add('show');
}
function closeShop() {
  ui.shop.classList.remove('show');
  paused = shopPrevPause;
  audio.setPaused(paused);
  if (G) refreshBoosters();
  if (G && G.phase === 'lost') showLose(); // aggiorna i pulsanti dei bonus acquistati
}
document.getElementById('shop-close').addEventListener('click', closeShop);
ui.stCoins.addEventListener('click', openShop);



// ---- effetti: testi che salgono, combo, sfide a tempo, passeggeri speciali ----
function floatText(text, worldPos, cls = '') {
  tmp.copy(worldPos).project(camera);
  const el = document.createElement('div');
  el.className = 'ft ' + cls;
  el.textContent = text;
  el.style.left = ((tmp.x * 0.5 + 0.5) * 100).toFixed(1) + '%';
  el.style.top = ((-tmp.y * 0.5 + 0.5) * 100).toFixed(1) + '%';
  ui.fx.appendChild(el);
  setTimeout(() => el.remove(), 1600);
}

// combo: veicoli che partono di fila senza errori (e senza lunghe pause) fanno guadagnare punti extra
const COMBO_WINDOW = 22;
function comboDepart(v) {
  if (G.clock - G.lastDepart > COMBO_WINDOW) G.combo = 0;
  G.lastDepart = G.clock;
  G.combo++;
  G.bestCombo = Math.max(G.bestCombo, G.combo);
  if (G.combo < 2) return;
  const bonus = 20 * Math.min(G.combo - 1, 5);
  G.base += bonus;
  paintScore();
  sfx.combo(G.combo);
  ui.combo.innerHTML = 'COMBO ×' + G.combo + '<small>+' + bonus + ' punti</small>';
  ui.combo.classList.remove('show');
  void ui.combo.offsetWidth;
  ui.combo.classList.add('show');
  floatText('+' + bonus, v.mesh.position, 'gold');
}
function comboBreak() {
  G.combo = 0;
}

function paintChallenge() {
  const c = G.challenge;
  if (!c) return;
  ui.chalT.textContent = '⏱ ' + challengeText(c);
  ui.chalN.textContent = c.progress + '/' + c.goal + ' · ' + Math.ceil(c.left) + 's';
  ui.chalBar.style.width = Math.max(0, (100 * c.left) / c.time) + '%';
}
function startChallenge() {
  G.challenge = makeChallenge(G.n, G.chRnd);
  ui.chal.className = 'show';
  paintChallenge();
  sfx.challenge();
}
function finishChallenge(ok) {
  const c = G.challenge;
  G.challenge = null;
  G.chDone++;
  G.chNext = nextChallengeAt(G.n, G.chDone, G.clock);
  ui.chal.className = 'show ' + (ok ? 'ok' : 'bad');
  ui.chalT.textContent = ok ? '✅ Sfida superata!' : '⌛ Sfida scaduta';
  ui.chalN.textContent = ok ? (c.reward.coins ? '+' + c.reward.coins + ' 🪙' : '+1 Aiuto') : '';
  setTimeout(() => { if (!G.challenge) ui.chal.classList.remove('show'); }, 1800);
  if (!ok) return;
  if (c.reward.coins) profile.coins += c.reward.coins;
  for (const [k, n] of Object.entries(c.reward.inv || {})) profile.inv[k] += n;
  sfx.special();
  saveProfile();
  paintCoins();
  refreshBoosters();
}
function chEvent(ev) {
  const c = G && G.challenge;
  if (!c) return;
  challengeEvent(c, ev);
  if (c.state === 'done') finishChallenge(true);
  else paintChallenge();
}
function tickChallenge(dt) {
  if (G.phase !== 'play') return;
  if (!G.challenge) {
    if (G.chNext != null && G.clock >= G.chNext) startChallenge();
    return;
  }
  challengeTick(G.challenge, dt);
  if (G.challenge.state === 'failed') finishChallenge(false);
  else paintChallenge();
}

// passeggero speciale salito a bordo: premio, scoperta nell'album
function specialBoarded(p, v) {
  const def = SPECIALS.find((x) => x.id === p.special);
  if (!def) return;
  const rw = def.reward;
  if (rw.coins) profile.coins += rw.coins;
  if (rw.points) { G.base += rw.points; paintScore(); }
  for (const [k, n] of Object.entries(rw.inv || {})) profile.inv[k] += n;
  floatText(def.ico + ' ' + def.desc, v.mesh.position, 'gold');
  sfx.special();
  const first = recordSpecial(profile, p.special);
  const done = checkAlbum(profile);
  if (first) toast('📖 Nuovo nell\'album: ' + def.name + '!');
  if (done.length) toast('📖 Sezione completata: ' + done.map((k) => ALBUM_NAMES[k]).join(', ') + ' — premio!');
  saveProfile();
  paintCoins();
  refreshBoosters();
}

// ---- collezione: vernici, cappelli, album ----
function applySkin(id) {
  const P = { standard: [0.4, 0, 0], lucida: [0.12, 0.3, 0], opaca: [0.95, 0, 0], neon: [0.35, 0, 0.45], caramella: [0.08, 0.15, 0.15] }[id] || [0.4, 0, 0];
  for (const i in mats) {
    const m = mats[i];
    m.roughness = P[0];
    m.metalness = P[1];
    m.emissive.copy(m.color);
    m.emissiveIntensity = P[2];
  }
}
function applyHat(id) {
  if (G) G.belt.setHat(hatFor(id));
}
function paintColl() {
  const c = ensureColl(profile);
  const prog = albumProgress(profile);
  ui.clRows.innerHTML = '';
  const section = (key, title) => {
    const h = document.createElement('div');
    h.className = 'dl-sec';
    const r = ALBUM_REWARDS[key];
    h.innerHTML = '<span>' + title + '</span><small>' + prog[key].have + '/' + prog[key].total + (c.album[key] ? ' · album completato ✓' : ' · premio: ' + (r.coins ? r.coins + ' monete' : '') + (r.inv ? ' + ' + Object.keys(r.inv).map((k) => BOOSTERS[k].name).join(', ') : '')) + '</small>';
    ui.clRows.appendChild(h);
  };
  const row = (sw, name, desc, btnText, cls, disabled, fn, extraCls = '') => {
    const d = document.createElement('div');
    d.className = 'cl-row ' + extraCls;
    d.innerHTML = '<span class="sw"' + (sw.startsWith('linear') ? ' style="background:' + sw + '"' : '') + '>' + (sw.startsWith('linear') ? '' : sw) + '</span><span class="nm">' + name + '<small>' + desc + '</small></span>';
    if (btnText) {
      const b = document.createElement('button');
      b.textContent = btnText;
      b.className = cls;
      b.disabled = disabled;
      b.onclick = fn;
      d.appendChild(b);
    }
    ui.clRows.appendChild(d);
  };
  const item = (kind, it) => {
    const own = c.own[it.id];
    const cur = c[kind] === it.id;
    const sw = kind === 'skin' ? it.swatch : it.ico;
    if (own) row(sw, it.name, it.desc, cur ? 'In uso ✓' : 'Usa', 'eq', cur, () => { equipItem(profile, kind, it.id); if (kind === 'skin') applySkin(it.id); else applyHat(it.id); saveProfile(); sfx.coin(); paintColl(); });
    else row(sw, it.name, it.desc, '🪙 ' + it.price, '', profile.coins < it.price, () => {
      if (!buyItem(profile, kind, it.id)) return;
      equipItem(profile, kind, it.id);
      if (kind === 'skin') applySkin(it.id); else applyHat(it.id);
      const done = checkAlbum(profile);
      saveProfile(); sfx.coin(); paintCoins(); paintColl();
      if (done.length) toast('📖 Sezione completata: ' + done.map((k) => ALBUM_NAMES[k]).join(', ') + ' — premio!');
    });
  };
  section('skins', '🎨 Vernici dei veicoli');
  SKINS.forEach((it) => item('skin', it));
  section('hats', '🎩 Cappelli dei passeggeri');
  HATS.forEach((it) => item('hat', it));
  section('specials', '📖 Passeggeri speciali');
  SPECIALS.forEach((sp) => {
    const n = c.specials[sp.id] || 0;
    row(sp.ico, n ? sp.name : '???', n ? sp.desc + ' · saliti: ' + n : 'Non ancora incontrato: li riconosci dal cimiero e dalla taglia grande', '', '', true, null, n ? 'sp' : 'sp unk');
  });
}
let collPrevPause = false;
function openColl() {
  if (ui.coll.classList.contains('show')) return;
  collPrevPause = paused;
  paused = true;
  audio.setPaused(true);
  paintColl();
  ui.coll.classList.add('show');
}
function closeColl() {
  ui.coll.classList.remove('show');
  paused = collPrevPause;
  audio.setPaused(paused);
  if (G) refreshBoosters();
  if (G && G.phase === 'lost') showLose();
}
document.getElementById('coll-close').addEventListener('click', closeColl);
ui.col.addEventListener('click', openColl);

// ---- premi giornalieri e missioni ----
function missionEvent(ev, amount = 1) {
  const done = recordEvent(profile, ev, amount, new Date(), maxUnlocked());
  if (done.length) {
    // le missioni completate con la vittoria si mostrano nel riepilogo; le altre con un avviso
    if (ev !== 'levels') {
      toast('🎯 Missione completata: ' + missionText(done[0]) + (done.length > 1 ? ' (+' + (done.length - 1) + ')' : ''));
      sfx.coin();
    }
    saveProfile();
    paintMissionDot();
  } else saveSoon();
  if (ui.daily.classList.contains('show')) paintDaily();
}
function paintMissionDot() {
  const n = claimable(profile, new Date(), maxUnlocked());
  ui.mis.classList.toggle('has', n > 0);
  ui.misDot.textContent = n;
}
const rewardHtml = (rw) => {
  const parts = [];
  if (rw.coins) parts.push('🪙 ' + rw.coins);
  for (const [k, n] of Object.entries(rw.inv || {})) parts.push(iconHtml(k, 'ico3d mini') + '×' + n);
  return parts.join(' ');
};
const rewardText = (rw) => {
  const parts = [];
  if (rw.coins) parts.push(rw.coins + ' monete');
  for (const [k, n] of Object.entries(rw.inv || {})) parts.push(n + '× ' + BOOSTERS[k].name);
  return parts.join(' + ');
};
const timeLeftText = () => {
  const m = Math.ceil(msUntilReset(new Date()) / 60000);
  return 'nuove tra ' + (m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min');
};
let dailyPrevPause = false;
let dailyTimer = 0;
function paintDaily() {
  const now = new Date();
  const st = dailyStatus(profile, now);
  const ms = ensureMissions(profile, now, maxUnlocked());
  ui.dlStreak.textContent = st.streak > 0 ? 'Serie: ' + st.streak + (st.streak === 1 ? ' giorno' : ' giorni') : 'Torna ogni giorno!';
  ui.dlDays.innerHTML = '';
  DAILY_REWARDS.forEach((rw, i) => {
    const done = st.claimed ? i <= st.index : i < st.index;
    const d = document.createElement('div');
    d.className = 'dc' + (done ? ' done' : '') + (!st.claimed && i === st.index ? ' today' : '') + (i === 6 ? ' big' : '');
    const icon = rw.inv ? iconHtml(Object.keys(rw.inv)[0], 'ico3d mini') : '🪙';
    const extra = rw.inv && rw.coins ? ' +🪙' + rw.coins : '';
    const val = rw.inv ? '×' + Object.values(rw.inv)[0] + extra : rw.coins;
    d.innerHTML = '<span class="dn">Giorno ' + (i + 1) + '</span><span class="di">' + icon + '</span><span class="dv">' + val + '</span>' + (done ? '<span class="ck">✓</span>' : '');
    if (i === 6) d.innerHTML = '<span class="dn">Giorno 7 · Premio grosso</span><span class="di">🪙 ' + iconHtml('vip', 'ico3d mini') + iconHtml('turret', 'ico3d mini') + '</span><span class="dv">' + rw.coins + ' monete + VIP + Torretta</span>' + (done ? '<span class="ck">✓</span>' : '');
    ui.dlDays.appendChild(d);
  });
  ui.dlClaim.disabled = st.claimed;
  ui.dlClaim.textContent = st.claimed ? 'Già ritirato: torna domani' : 'Ritira il premio';
  ui.msTimer.textContent = timeLeftText();
  ui.msRows.innerHTML = '';
  ms.list.forEach((m, i) => {
    const row = document.createElement('div');
    const fin = missionDone(m);
    row.className = 'ms-row' + (m.claimed ? ' fin' : '');
    const pct = Math.round((100 * m.progress) / m.goal);
    row.innerHTML = '<div class="mt">' + missionText(m) + '<div class="bar"><i style="width:' + pct + '%"></i></div><small>' + (m.claimed ? 'Ritirato' : (fin ? 'Completata · ' : m.progress + ' / ' + m.goal + ' · ') + rewardHtml(m.rw)) + '</small></div>';
    const btn = document.createElement('button');
    btn.textContent = m.claimed ? '✓' : 'Ritira';
    btn.disabled = !fin || m.claimed;
    btn.onclick = () => claimMissionUi(i);
    row.appendChild(btn);
    ui.msRows.appendChild(row);
  });
  const chest = document.createElement('div');
  const all = allMissionsDone(profile);
  chest.className = 'ms-row chest' + (ms.chestClaimed ? ' fin' : '');
  chest.innerHTML = '<div class="mt">🎁 Bonus: tutte e 3<small>' + ms.list.filter(missionDone).length + ' / 3 · ' + rewardHtml(CHEST_REWARD) + '</small></div>';
  const cb = document.createElement('button');
  cb.textContent = ms.chestClaimed ? '✓' : 'Ritira';
  cb.disabled = !all || ms.chestClaimed;
  cb.onclick = claimChestUi;
  chest.appendChild(cb);
  ui.msRows.appendChild(chest);
}
function afterClaim(rw, msg) {
  sfx.coin();
  saveProfile();
  paintCoins();
  paintMissionDot();
  ui.dlMsg.textContent = msg + rewardText(rw);
  paintDaily();
}
function claimDailyUi() {
  const rw = claimDaily(profile, new Date());
  if (rw) afterClaim(rw, 'Hai ricevuto: ');
  return rw;
}
function claimMissionUi(i) {
  const rw = claimMission(profile, i, new Date(), maxUnlocked());
  if (rw) afterClaim(rw, 'Missione: ');
  return rw;
}
function claimChestUi() {
  const rw = claimChest(profile, new Date(), maxUnlocked());
  if (rw) afterClaim(rw, 'Bonus del giorno: ');
  return rw;
}
function openDaily() {
  if (ui.daily.classList.contains('show')) return;
  dailyPrevPause = paused;
  paused = true;
  audio.setPaused(true);
  ui.dlMsg.textContent = '';
  paintDaily();
  ui.daily.classList.add('show');
  dailyTimer = setInterval(() => { ui.msTimer.textContent = timeLeftText(); if (dayKey() !== profile.missions.day || (dailyStatus(profile).claimed && !ui.dlClaim.disabled)) paintDaily(); }, 20000);
}
function closeDaily() {
  ui.daily.classList.remove('show');
  clearInterval(dailyTimer);
  paused = dailyPrevPause;
  audio.setPaused(paused);
  if (G) refreshBoosters();
  if (G && G.phase === 'lost') showLose();
}
document.getElementById('daily-close').addEventListener('click', closeDaily);
ui.dlClaim.addEventListener('click', claimDailyUi);
ui.mis.addEventListener('click', openDaily);

// ---- selezione livelli ----
const LEVELS_SHOWN = 60;
function unlockLevel(n) {
  if (n > maxUnlocked()) store.setItem('trafficMax', String(n));
}
function openLevels() {
  const max = Math.max(maxUnlocked(), G ? G.n : 1);
  ui.lvGrid.innerHTML = '';
  ui.lvTot.textContent = '⭐ ' + profile.score + ' punti · 🪙 ' + profile.coins;
  for (let n = 1; n <= Math.max(LEVELS_SHOWN, max + 5); n++) {
    const b = document.createElement('button');
    const d = difficultyOf(n);
    const best = profile.best[n];
    // sotto il numero: le stelle ottenute (se già completato) oppure la difficoltà
    b.innerHTML = '<span>' + n + '</span><small' + (best ? ' class="perf"' : '') + '>' + (best ? '★'.repeat(best.stars) + '☆'.repeat(3 - best.stars) : d.bonus ? '🎁' : '●'.repeat(d.stars) + '○'.repeat(5 - d.stars)) + '</small>';
    b.title = 'Livello ' + n + ' · ' + d.name + (best ? ' · record ' + best.score : '');
    if (n < max) b.classList.add('done');
    if (n > 1 && n % 5 === 0) b.classList.add('hard');
    if (d.bonus) b.classList.add('bonus');
    if (G && n === G.n) b.classList.add('cur');
    b.disabled = n > max;
    b.onclick = () => { ui.levels.classList.remove('show'); ui.overlay.classList.remove('show'); paused = false; ui.pause.classList.remove('on'); startLevel(n); };
    ui.lvGrid.appendChild(b);
  }
  ui.levels.classList.add('show');
  const cur = ui.lvGrid.querySelector('.cur');
  if (cur) cur.scrollIntoView({ block: 'center' });
}
ui.levelBtn.addEventListener('click', openLevels);
ui.lvClose.addEventListener('click', () => ui.levels.classList.remove('show'));

function showOverlay(title, text, btn, action, extras = [], html = false) {
  ui.title.textContent = title;
  if (html) ui.text.innerHTML = text; else ui.text.textContent = text;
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
    // a quota zero il pulsante mostra "+" e apre il negozio; il tocco è bloccato solo quando il bonus non ha senso
    btn.querySelector('.count').textContent = n > 0 ? n : '+';
    btn.classList.toggle('empty', n <= 0);
    btn.disabled = disabled || G.phase !== 'play';
  };
  saveProfile();
  set(ui.bVip, G.boosters.vip, G.vipActive);
  set(ui.bArrange, G.boosters.arrange, false);
  set(ui.bShuffle, G.boosters.shuffle, false);
  set(ui.bTurret, G.boosters.turret, G.belt.count() < 1);
  set(ui.bHint, G.boosters.hint, false);
  if (G.phase !== 'play') hideAim();
}

// VIP: sblocca lo slot extra
function useVip() {
  if (G.boosters.vip <= 0 || G.vipActive) return false;
  G.boosters.vip--;
  G.used++;
  missionEvent('booster');
  G.vipActive = true;
  sfx.vip();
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

// stato reale della partita nel formato del risolutore (src/solver.js): griglia, anello, rami e slot
function liveState() {
  const { parked, grid } = currentState();
  const people = G.belt.remaining().filter((p) => !p.doomed);
  return {
    cols: G.level.cols,
    rows: G.level.rows,
    vehicles: grid.map((v) => ({ id: v.id, type: v.type, len: v.len, cap: v.cap, color: v.color, wild: !!v.wild, special: v.special, x: v.x, y: v.y, horiz: v.horiz, dir: v.dir })),
    ring: people.filter((p) => p.where === 'ring').map((p) => p.color),
    queue: people.filter((p) => p.where !== 'ring').map((p) => p.color),
    parked: parked.map((v) => ({ color: v.wild ? WILD : v.color, wild: !!v.wild, left: Math.max(0, v.cap - v.reserved) })).filter((e) => e.left > 0),
    slots: G.level.slots + (G.vipActive ? 1 : 0),
  };
}

// Aiuto: cerca davvero una sequenza vincente dallo stato attuale (anello, rami, slot, dipendenze della griglia)
// ed evidenzia la prima mossa, spiegando perché
function useHint() {
  if (!G || G.phase !== 'play' || G.boosters.hint <= 0 || G.arrangeT > 0) return false;
  if (!G.vehicles.some((v) => v.state === 'grid')) return false;
  if (freeSlot() < 0) { toast('Slot pieni: aspetta che parta un veicolo'); return false; }
  const st = liveState();
  const r = solve(st, { ms: 350 });
  if (r.status === 'lost') {
    toast('Da qui non si vince più: prova Mescola o Disporre');
    return false;
  }
  if (r.first == null) { toast('Nessuna mossa utile adesso'); return false; }
  const why = explainMove(st, r.first);
  const nm = (c) => (COLORS[c] ? COLORS[c].name : '');
  let msg;
  if (why.imm > 0) msg = why.full ? 'Si riempie subito: ' + why.imm + (why.imm === 1 ? ' passeggero sale' : ' passeggeri salgono') : 'Carica subito ' + why.imm + (why.imm === 1 ? ' passeggero' : ' passeggeri');
  else {
    const best = why.unlocks.filter((u) => !u.wild).sort((a, b) => b.onRing - a.onRing)[0];
    if (best && best.onRing > 0) msg = 'Muovilo: libera il veicolo ' + nm(best.color) + ' (' + best.onRing + (best.onRing === 1 ? ' passeggero già sull\'anello)' : ' passeggeri già sull\'anello)');
    else if (why.unlocks.length) msg = 'Muovilo: apre la strada ai prossimi veicoli';
    else msg = 'Mossa sicura: i suoi passeggeri arriveranno presto';
  }
  if (r.status === 'unknown') msg = 'Mossa consigliata. ' + msg;
  G.boosters.hint--;
  G.used++;
  missionEvent('booster');
  G.hintId = r.first;
  G.hintT = 8;
  sfx.hint();
  toast(msg);
  refreshBoosters();
  return true;
}

// Mescola: rimescola i passeggeri rimasti (con le regole reali dell'anello), in modo che il livello sia di nuovo risolvibile
function useShuffle() {
  if (G.boosters.shuffle <= 0 || G.belt.count() < 2) return false;
  const st = liveState();
  const { parked, grid } = currentState();
  const rnd = mulberry32((Math.random() * 1e9) | 0);
  const parkedInit = st.parked;
  const active = st.slots;
  const slots = Math.max(parkedInit.length + 1, active - 1);
  let nb = null;
  for (let attempt = 0; attempt < 12 && !nb; attempt++) {
    const order = computeRemovalOrder(grid, G.level.cols, G.level.rows, rnd);
    if (!order) return false;
    const total = parkedInit.reduce((t, e) => t + e.left, 0) + order.reduce((t, v) => t + v.cap, 0);
    if (total !== G.belt.count()) return false;
    nb = designRingBelt(order, G.level.cols, G.level.rows, Math.min(active, slots), rnd, { parked: parkedInit, ringStart: st.ring.length, trap: 0, reserve: 8, flock: G.level.flock });
  }
  if (!nb) return false;
  G.belt.recolor(nb);
  recount();
  sfx.shuffle();
  G.boosters.shuffle--;
  G.used++;
  missionEvent('booster');
  refreshBoosters();
  return true;
}

// Disporre: riorganizza i veicoli ancora in griglia, mettendo per primi "liberi" quelli che servono prima
function useArrange() {
  if (G.boosters.arrange <= 0 || G.arrangeT > 0) return false;
  const { parked, grid } = currentState();
  if (grid.length < 2) return false;
  const pr = {};
  for (const v of parked) if (!v.wild) pr[v.color] = (pr[v.color] || 0) + (v.cap - v.reserved);
  // più disposizioni possibili: si tiene la prima da cui, secondo il risolutore, si può ancora vincere
  const base = liveState();
  const colors = G.belt.remaining().map((p) => p.color);
  let res = null, fallback = null;
  for (let attempt = 0; attempt < 8 && !res; attempt++) {
    const cand = rearrange(grid, G.level.cols, G.level.rows, colors, pr, Math.random);
    if (!cand) continue;
    const by = new Map(cand.map((r) => [r.id, r]));
    const st = { ...base, vehicles: base.vehicles.map((v) => ({ ...v, ...by.get(v.id) })) };
    const sol = solve(st, { ms: 100 });
    if (sol.status === 'win') res = cand;
    else if (sol.status === 'unknown' && !fallback) fallback = cand;
  }
  res = res || fallback;
  if (!res) { toast('Non trovo una disposizione che aiuti'); return false; }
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
      toH: Math.atan2(-dy, dx) + GRID_ROT,
      t: 0,
      delay: Math.random() * 0.2,
    };
    v.gbase = nb;
    v.base = gridToWorld(nb);
    v.shake = 0;
    v.mesh.userData.arrow.material = arrowMat;
    if (v.mesh.userData.arrow.userData.twin) v.mesh.userData.arrow.userData.twin.material = arrowMat;
  }
  G.occ = buildOccupancy(G.vehicles.filter((v) => v.state === 'grid'));
  G.hintT = 0;
  G.arrangeT = 0.95;
  sfx.arrange();
  G.boosters.arrange--;
  G.used++;
  missionEvent('booster');
  refreshBoosters();
  return true;
}


// ---------------------------------------------------------------------------
// Torretta: elimina tutti i passeggeri di un colore scelto dal giocatore
// ---------------------------------------------------------------------------
const turret = (() => {
  const g = new THREE.Group();
  const dark = std(0x3b3e4f, { roughness: 0.5, metalness: 0.3 });
  const steel = std(0xb9bed0, { roughness: 0.35, metalness: 0.5 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.72, 0.28, 20), dark);
  base.position.y = 0.14;
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.06, 20), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  ring.position.y = 0.3;
  const head = new THREE.Group();
  head.position.y = 0.62;
  const body = new THREE.Mesh(new RoundedBoxGeometry(0.82, 0.42, 0.66, 3, 0.14), steel);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  dome.position.set(-0.05, 0.2, 0);
  head.add(body, dome);
  for (const z of [-0.17, 0.17]) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.95, 10).rotateZ(Math.PI / 2), dark);
    barrel.position.set(0.7, 0.02, z);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.1, 10).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd25a }));
    tip.position.set(1.2, 0.02, z);
    head.add(barrel, tip);
  }
  g.add(base, ring, head);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.visible = false;
  scene.add(g);
  return { g, head, ring, dome, pos: new THREE.Vector3(0, 0, -4.9), scale: 0.85 };
})();
turret.g.position.copy(turret.pos);

// scie luminose dei colpi
const tracers = [];
const tracerGeo = new THREE.BoxGeometry(1, 0.06, 0.06);
function spawnTracer(from, to, hex) {
  const m = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.95 }));
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  m.scale.x = len;
  m.position.set(from.x + dx / 2, from.y + dy / 2, from.z + dz / 2);
  m.rotation.order = 'YZX';
  m.rotation.y = Math.atan2(-dz, dx);
  m.rotation.z = Math.asin(dy / Math.max(len, 1e-6));
  scene.add(m);
  tracers.push({ m, t: 0 });
}
function updateTracers(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const q = tracers[i];
    q.t += dt;
    q.m.material.opacity = 0.95 * (1 - q.t / 0.09);
    if (q.t >= 0.09) {
      scene.remove(q.m);
      q.m.material.dispose();
      tracers.splice(i, 1);
    }
  }
}

function hideAim() {
  if (!G) return;
  G.aiming = false;
  ui.aim.classList.remove('show');
  ui.bTurret.classList.remove('on');
}

// scelta del colore da eliminare
function showAim() {
  if (G.boosters.turret <= 0 || G.turretFx) return;
  ui.aimChips.innerHTML = '';
  let any = false;
  COLORS.forEach((c, i) => {
    const n = G.avail[i] || 0;
    if (n <= 0) return;
    any = true;
    const b = document.createElement('button');
    b.className = 'chip';
    b.style.background = '#' + c.hex.toString(16).padStart(6, '0');
    b.innerHTML = '<span>' + n + '</span>';
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      hideAim();
      useTurret(i);
    });
    ui.aimChips.appendChild(b);
  });
  if (!any) return;
  G.aiming = true;
  ui.aim.classList.add('show');
  ui.bTurret.classList.add('on');
}

// toglie `amount` posti dalla capienza dei veicoli indicati (prima quelli già parcheggiati, poi quelli in griglia)
function shrinkCaps(list, amount) {
  const rank = (v) => (v.state === 'grid' ? 1e6 - v.cap : v.seq);
  for (const v of list.slice().sort((a, b) => rank(a) - rank(b))) {
    if (amount <= 0) break;
    const d = Math.min(v.cap - v.reserved, amount);
    if (d <= 0) continue;
    v.cap -= d;
    amount -= d;
    if (v.state !== 'grid') v.mesh.userData.badge.set(v.cap - v.reserved);
    // veicolo parcheggiato che non ha più nessuno da aspettare: riparte subito
    if (v.state === 'parked' && v.boarded >= v.cap) departVehicle(v);
  }
  return amount;
}

function useTurret(color) {
  if (!G || G.phase !== 'play' || G.boosters.turret <= 0 || G.turretFx) return false;
  const list = G.belt.remaining().filter((p) => p.color === color && !p.doomed);
  if (!list.length) return false;
  const K = list.length;
  list.forEach((p) => (p.doomed = true));
  // i posti che servivano a quel colore spariscono con i suoi passeggeri; l'eventuale eccedenza
  // (passeggeri destinati ai jolly) toglie posti ai veicoli jolly
  const live = (v) => v.state === 'grid' || v.state === 'driving' || v.state === 'parked';
  const left = shrinkCaps(G.vehicles.filter((v) => live(v) && !v.wild && v.color === color), K);
  G.need[color] = Math.max(0, (G.need[color] || 0) - (K - left));
  shrinkCaps(G.vehicles.filter((v) => live(v) && v.wild), left);
  G.avail[color] = Math.max(0, (G.avail[color] || 0) - K);
  G.boosters.turret--;
  G.used++;
  missionEvent('booster');
  const gap = Math.min(0.12, 1.6 / K);
  G.turretFx = { t: 0, list, i: 0, gap, color, hex: COLORS[color].hex, last: 0.35 + (K - 1) * gap };
  G.turretT = G.turretFx.last + 1.2;
  turret.ring.material.color.setHex(COLORS[color].hex);
  turret.dome.material.color.setHex(COLORS[color].hex);
  turret.g.visible = true;
  turret.g.scale.setScalar(0.01);
  sfx.turretOn();
  refreshBoosters();
  return true;
}

const _muz = new THREE.Vector3();
const _tgt = new THREE.Vector3();
function updateTurret(dt) {
  const fx = G.turretFx;
  if (!fx) return;
  fx.t += dt;
  const sc = turret.scale;
  const appear = Math.min(1, fx.t / 0.3);
  const vanish = Math.max(0, Math.min(1, (fx.t - fx.last - 0.7) / 0.3));
  const e = appear * appear * (3 - 2 * appear);
  turret.g.scale.setScalar(Math.max(0.01, sc * e * (1 - vanish)));
  turret.g.position.y = (1 - e) * -0.3;
  while (fx.i < fx.list.length && fx.t - 0.35 >= fx.i * fx.gap) {
    const p = fx.list[fx.i++];
    if (p.hidden) continue;
    _tgt.set(p.pos.x, 0.45, p.pos.z);
    const yaw = Math.atan2(-(_tgt.z - turret.pos.z), _tgt.x - turret.pos.x);
    turret.head.rotation.y = yaw;
    _muz.set(turret.pos.x + Math.cos(yaw) * 1.1 * sc, 0.62 * sc, turret.pos.z - Math.sin(yaw) * 1.1 * sc);
    spawnTracer(_muz, _tgt, 0xffe27a);
    spawnDust(p.pos.x, p.pos.z, 2, 0.9, fx.hex);
    G.belt.remove(p);
    sfx.shot();
  }
  if (fx.t > fx.last + 1.0) {
    turret.g.visible = false;
    G.turretFx = null;
  }
}

// a quota zero il tocco sul pulsante apre il negozio
const withStock = (key, fn) => () => {
  if (G.phase !== 'play') return;
  if (G.boosters[key] <= 0) { openShop(); return; }
  fn();
};
ui.bHint.addEventListener('click', withStock('hint', useHint));
ui.bVip.addEventListener('click', withStock('vip', useVip));
ui.bShuffle.addEventListener('click', withStock('shuffle', useShuffle));
ui.bArrange.addEventListener('click', withStock('arrange', useArrange));
ui.bTurret.addEventListener('click', withStock('turret', () => {
  if (G.aiming) hideAim(); else showAim();
}));

ui.restart.addEventListener('click', () => { paused = false; ui.pause.classList.remove('on'); G && startLevel(G.n); });
ui.pause.addEventListener('click', () => { paused = !paused; ui.pause.classList.toggle('on', paused); audio.setPaused(paused); });
ui.restart.addEventListener('click', () => audio.setPaused(false));

// ---- suono e tema ----
const unlockAudio = () => audio.unlock();
for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(ev, unlockAudio, { passive: true });
document.addEventListener('visibilitychange', () => audio.setPaused(document.hidden || paused));
const SPEEDS = [1, 2, 4, 8];
const SPEED_KEY = 'trafficSpeed';
let speed = SPEEDS.includes(+store.getItem(SPEED_KEY)) ? +store.getItem(SPEED_KEY) : 1;
const spdBtn = document.getElementById('spd');
const paintSpeed = () => { spdBtn.textContent = speed + '×'; spdBtn.classList.toggle('on', speed > 1); };
spdBtn.addEventListener('click', () => {
  speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
  store.setItem(SPEED_KEY, String(speed));
  paintSpeed();
});
paintSpeed();
const sndBtn = document.getElementById('snd');
const paintSnd = () => { sndBtn.textContent = audio.isMuted() ? '🔇' : '🔊'; sndBtn.classList.toggle('off', audio.isMuted()); };
sndBtn.addEventListener('click', () => { audio.setMuted(!audio.isMuted()); paintSnd(); });
paintSnd();
document.getElementById('thm').addEventListener('click', () => {
  // 🎸: palco rock forzato; di nuovo: tornano i mondi (cambiano ogni 20 livelli)
  themeMode = themeMode === 'rock' ? 'auto' : 'rock';
  store.setItem(THEME_KEY, themeMode);
  if (G) startLevel(G.n); // ricostruisce plancia e anello con i colori del tema
});
// tocco su qualunque pulsante (tranne i booster, che hanno un loro suono)
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('button');
  if (b && !b.classList.contains('boost') && b.id !== 'snd') sfx.tap();
});

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------
// Camera dal basso (come nel gioco originale): vista quasi dall'alto, inclinata in avanti,
// così si vedono le fiancate dei veicoli rivolte verso il giocatore e la parte alta è più lontana.
const TILT = (-14 * Math.PI) / 180;

function fitCamera() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const cols = G ? G.level.cols : 7;
  const rows = G ? G.level.rows : 9;
  let beltMinZ = GATE.z - 3, beltHalfW = 2, beltLobeZ = GATE.z - 3;
  if (G) {
    const e = G.belt.extents();
    // i rami escono dallo schermo (come nel gioco originale): si inquadra solo la parte vicina all'anello
    beltMinZ = Math.max(e.minZ, e.ringTopZ - 1.7) - 0.3;
    beltHalfW = e.halfW + 0.3;
    beltLobeZ = e.lobeZ;
  }
  // punti che devono restare nell'inquadratura: lobi dell'anello (a tutta larghezza), cima dei rami e piastra ruotata
  const gz = GRID_TOP + (rows * CELL) / 2;
  const hw = (cols * CELL) / 2 + 0.4, hd = (rows * CELL) / 2 + 0.4;
  const corners = [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]].map(([x, z]) => gridToWorld(new THREE.Vector3(x, 0, gz + z)));
  const zBottom = Math.max(...corners.map((c) => c.z)) + 0.6;
  const zTop = Math.min(beltMinZ, GATE.z - 3);
  const ringHalf = Math.max(beltHalfW, 4.2);
  const pts = [
    new THREE.Vector3(-ringHalf, 0, beltLobeZ), new THREE.Vector3(ringHalf, 0, beltLobeZ),
    new THREE.Vector3(-ringHalf * 0.8, 0, zTop), new THREE.Vector3(ringHalf * 0.8, 0, zTop),
    ...corners,
  ];
  const tz = (zTop + zBottom) / 2;
  const dirv = new THREE.Vector3(0, Math.cos(TILT), -Math.sin(TILT));
  camera.up.set(0, 0, -1);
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
  const TOP = 0.84, BOTTOM = -0.85;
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
// velocità 1×-8×: si ripete la simulazione a passi piccoli, così il comportamento resta identico a 1×
function advance(dt) {
  if (speed === 1) return update(dt);
  const n = Math.ceil(dt * speed * 60 - 1e-6);
  for (let i = 0; i < n && !paused; i++) update((dt * speed) / n, dt / n);
}
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (!paused) advance(dt);
  if (themeName === 'rock') {
    const tt = now / 1000;
    for (const b of beams) b.rotation.z = Math.sin(tt * 0.6 + b.userData.ph) * 0.35, b.rotation.x = Math.cos(tt * 0.45 + b.userData.ph) * 0.12;
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

const params = new URLSearchParams(location.search);
const startN = parseInt(params.get('level') || store.getItem('trafficLevel') || '1', 10) || 1;
applyTheme(themeName);
applySkin(ensureColl(profile).skin);
startLevel(startN);
requestAnimationFrame(frame);
paintMissionDot();
// all'avvio, se il premio di oggi non è stato ritirato, si propone subito
if (!dailyStatus(profile).claimed) setTimeout(openDaily, 1200);

// API di debug / test automatici
window.__game = {
  get state() { return G; },
  tap: (id) => tapVehicle(id),
  start: (n) => startLevel(n),
  pathClear: (id, occ) => isPathClear(G.vehicles[id], occ, G.level.cols, G.level.rows),
  audio,
  applyTheme: (n) => { themeMode = n === 'sakura' ? 'auto' : n; G && startLevel(G.n); },
  get theme() { return themeName; },
  profile,
  get inv() { return profile.inv; },
  refill: (n = 5) => { for (const k of BOOSTER_KEYS) profile.inv[k] = n; G && refreshBoosters(); },
  buy: buyBooster,
  solve: () => solve(liveState(), { ms: 600 }),
  confetti,
  openDaily,
  openColl,
  closeColl,
  coll: () => ensureColl(profile),
  get belt() { return G.belt; },
  closeDaily,
  claimDaily: claimDailyUi,
  claimMission: claimMissionUi,
  claimChest: claimChestUi,
  mission: missionEvent,
  boost: (name, arg) => ({ vip: useVip, shuffle: useShuffle, arrange: useArrange, turret: useTurret, hint: useHint })[name](arg),
  step: (dt, n = 1) => { for (let i = 0; i < n; i++) update(dt); },
  advance,
  openWheel,
  spawnGift,
  get speed() { return speed; },
  busy: () => worldBusy(),
};
