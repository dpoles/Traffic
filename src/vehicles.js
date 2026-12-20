import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// Modelli dei veicoli: moto, auto (berlina / utilitaria / sportiva), furgone, corriera e camion.
// Ogni modello è composto da tante piccole parti "gommose" (scatole arrotondate, cilindri) che
// vengono fuse in poche mesh, una per materiale, così il costo di disegno resta basso.
// Sistema di riferimento locale: +x = davanti, +y = su, z = lateralmente.
// ---------------------------------------------------------------------------

const std = (hex, o = {}) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.55, ...o });
export const M = {
  glass: std(0xbfe3ff, { roughness: 0.12, metalness: 0.15 }),
  dark: std(0x23242f, { roughness: 0.85 }),
  trim: std(0x3b3e4f, { roughness: 0.7 }),
  hub: std(0xcfd3e2, { roughness: 0.35, metalness: 0.35 }),
  chrome: std(0xe3e6f0, { roughness: 0.25, metalness: 0.5 }),
  white: std(0xf6f7fc, { roughness: 0.45 }),
  pearl: std(0xf1edff, { roughness: 0.3 }),
  light: new THREE.MeshStandardMaterial({ color: 0xfff3b0, emissive: 0xffe680, emissiveIntensity: 0.7 }),
  tail: new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0xb01212, emissiveIntensity: 0.6 }),
  amber: new THREE.MeshStandardMaterial({ color: 0xffa31a, emissive: 0xff8a00, emissiveIntensity: 0.8 }),
  plate: std(0xfdfdf2, { roughness: 0.5 }),
  // lampeggianti della polizia (l'intensità si anima in main.js)
  sirenR: new THREE.MeshStandardMaterial({ color: 0xff2a3a, emissive: 0xff1020, emissiveIntensity: 1 }),
  sirenB: new THREE.MeshStandardMaterial({ color: 0x2f6bff, emissive: 0x1a50ff, emissiveIntensity: 0.2 }),
  gold: new THREE.MeshBasicMaterial({ color: 0xffc933 }),
};

class Parts {
  constructor() {
    this.map = new Map();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  add(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    this._e.set(rx, ry, rz);
    this._q.setFromEuler(this._e);
    geo.applyMatrix4(this._m.compose(this._p.set(x, y, z), this._q, this._s.set(sx, sy, sz)));
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!this.map.has(mat)) this.map.set(mat, []);
    this.map.get(mat).push(g);
  }

  // scatola arrotondata w (x) × h (y) × d (z)
  box(w, h, d, r, mat, x, y, z, rz = 0, ry = 0) {
    const rr = Math.max(0.002, Math.min(r, w / 2, h / 2, d / 2) * 0.98);
    this.add(new RoundedBoxGeometry(w, h, d, 2, rr), mat, x, y, z, 0, ry, rz);
  }

  // cilindro con asse lungo y (poi ruotabile)
  cyl(rt, rb, h, mat, x, y, z, rx = 0, ry = 0, rz = 0, seg = 10) {
    this.add(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, rx, ry, rz);
  }

  sphere(r, mat, x, y, z, sx = 1, sy = 1, sz = 1) {
    this.add(new THREE.SphereGeometry(r, 10, 8), mat, x, y, z, 0, 0, 0, sx, sy, sz);
  }

  // ruota con asse lungo z
  wheel(x, z, r, t = 0.13) {
    this.add(new THREE.CylinderGeometry(r, r, t, 16).rotateX(Math.PI / 2), M.dark, x, r, z);
    const out = Math.sign(z) || 1;
    this.add(new THREE.CylinderGeometry(r * 0.55, r * 0.55, t + 0.03, 12).rotateX(Math.PI / 2), M.hub, x, r, z + out * 0.004);
  }

  build(group, hitId) {
    for (const [mat, geos] of this.map) {
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
      mesh.castShadow = true;
      mesh.userData.vehicleId = hitId;
      group.add(mesh);
      geos.forEach((g) => g.dispose());
    }
  }
}

const star = (() => {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 ? 0.4 : 1;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r); else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
})();

// fasce arcobaleno sulle fiancate dei veicoli jolly + stella sul tetto
function rainbow(P, mats, x, y, len, W, starX, topY, sc = 1, roofX = starX, roofLen = 0.6, roofY = topY) {
  [0, 4, 3, 2, 1].forEach((ci, i) => {
    P.box(len, 0.05, W + 0.014, 0.012, mats[ci], x, y + i * 0.05, 0);
    // strisce anche sul tetto: dall'alto il jolly si riconosce subito
    P.box(roofLen, 0.014, 0.1, 0.005, mats[ci], roofX, roofY + 0.004, (i - 2) * 0.11);
  });
  P.add(star.clone(), M.gold, starX, topY + 0.02, 0, 0, 0, 0, 0.17 * sc, 0.17 * sc, 0.17 * sc);
}

// ---- modelli --------------------------------------------------------------
function moto(P, body, L) {
  P.wheel(0.36, 0, 0.2, 0.11);
  P.wheel(-0.36, 0, 0.2, 0.11);
  // forcella e manubrio
  for (const z of [-0.08, 0.08]) P.cyl(0.025, 0.025, 0.5, M.chrome, 0.31, 0.45, z, 0, 0, 0.32);
  P.cyl(0.022, 0.022, 0.54, M.chrome, 0.23, 0.71, 0, Math.PI / 2);
  for (const z of [-0.27, 0.27]) P.cyl(0.03, 0.03, 0.1, M.dark, 0.23, 0.71, z, Math.PI / 2);
  P.box(0.3, 0.22, 0.22, 0.06, M.trim, 0, 0.33, 0); // motore
  P.box(0.38, 0.2, 0.32, 0.09, body, 0.1, 0.54, 0); // serbatoio
  P.box(0.32, 0.07, 0.25, 0.03, M.dark, -0.17, 0.53, 0); // sella
  P.box(0.3, 0.15, 0.24, 0.06, body, -0.33, 0.5, 0, 0.25); // codino
  P.sphere(0.075, M.light, 0.37, 0.6, 0, 0.7, 1, 1); // faro
  P.box(0.02, 0.17, 0.24, 0.01, M.glass, 0.31, 0.7, 0, 0.55); // cupolino
  P.cyl(0.04, 0.03, 0.55, M.chrome, -0.12, 0.2, 0.15, 0, 0, Math.PI / 2); // scarico
  P.box(0.04, 0.07, 0.14, 0.02, M.tail, -0.47, 0.52, 0);
  return 0.78;
}

function car(P, body, L, W, variant, mats, wild, special) {
  const wy = 0.17;
  let topY;
  if (variant === 0) {
    // berlina
    P.box(L, 0.36, W, 0.13, body, 0, 0.32, 0);
    P.box(L * 0.5, 0.3, W * 0.82, 0.12, body, -0.07 * L, 0.63, 0);
    P.box(L * 0.42, 0.2, W * 0.9, 0.05, M.glass, -0.07 * L, 0.64, 0);
    P.box(0.05, 0.25, W * 0.74, 0.02, M.glass, 0.185 * L, 0.63, 0, 0.55);
    P.box(0.05, 0.23, W * 0.74, 0.02, M.glass, -0.325 * L, 0.63, 0, -0.55);
    topY = 0.78;
  } else if (variant === 1) {
    // utilitaria con portellone
    P.box(L, 0.36, W, 0.13, body, 0, 0.32, 0);
    P.box(L * 0.6, 0.33, W * 0.82, 0.13, body, -0.15 * L, 0.64, 0);
    P.box(L * 0.52, 0.22, W * 0.9, 0.05, M.glass, -0.15 * L, 0.65, 0);
    P.box(0.05, 0.27, W * 0.74, 0.02, M.glass, 0.158 * L, 0.64, 0, 0.5);
    P.box(0.05, 0.26, W * 0.74, 0.02, M.glass, -0.455 * L, 0.65, 0, -0.18);
    for (const z of [-0.3, 0.3]) P.box(L * 0.5, 0.03, 0.035, 0.012, M.trim, -0.15 * L, 0.82, z);
    topY = 0.81;
  } else {
    // sportiva con alettone e strisce
    P.box(L, 0.3, W, 0.13, body, 0, 0.29, 0);
    P.box(L * 0.36, 0.22, W * 0.76, 0.1, body, -0.06 * L, 0.55, 0);
    P.box(L * 0.3, 0.14, W * 0.84, 0.04, M.glass, -0.06 * L, 0.56, 0);
    P.box(0.05, 0.2, W * 0.66, 0.02, M.glass, 0.11 * L, 0.55, 0, 0.75);
    P.box(0.05, 0.18, W * 0.66, 0.02, M.glass, -0.235 * L, 0.55, 0, -0.75);
    P.box(L * 0.1, 0.035, W * 0.86, 0.012, body, -0.43 * L, 0.6, 0); // alettone
    for (const z of [-0.3, 0.3]) P.box(0.04, 0.12, 0.04, 0.01, M.trim, -0.43 * L, 0.5, z);
    if (!wild) {
      P.box(L * 0.32, 0.012, 0.15, 0.005, M.white, 0.3 * L, 0.446, 0);
      P.box(L * 0.3, 0.012, 0.15, 0.005, M.white, -0.06 * L, 0.666, 0);
      P.box(L * 0.18, 0.012, 0.15, 0.005, M.white, -0.36 * L, 0.446, 0);
    }
    topY = 0.68;
  }
  const bumperY = 0.22;
  P.box(0.1, 0.12, W * 0.86, 0.04, M.trim, L / 2 - 0.01, bumperY, 0);
  P.box(0.1, 0.12, W * 0.86, 0.04, M.trim, -L / 2 + 0.01, bumperY, 0);
  for (const z of [-0.3, 0.3]) {
    P.box(0.05, 0.08, 0.2, 0.02, M.light, L / 2 + 0.01, 0.38, z);
    P.box(0.05, 0.08, 0.2, 0.02, M.tail, -L / 2 - 0.01, 0.38, z);
    P.box(0.07, 0.05, 0.09, 0.02, body, 0.17 * L, 0.56, Math.sign(z) * (W / 2 + 0.035));
  }
  P.box(0.03, 0.09, 0.28, 0.01, M.dark, L / 2 + 0.008, 0.33, 0);
  // dettagli: griglia cromata, targhe, scarico, porte con maniglie, specchietti, antenna, prese d'aria
  P.box(0.035, 0.02, 0.3, 0.008, M.chrome, L / 2 + 0.012, 0.395, 0);
  P.box(0.02, 0.07, 0.17, 0.01, M.plate, L / 2 + 0.052, 0.22, 0);
  P.box(0.02, 0.07, 0.17, 0.01, M.plate, -L / 2 - 0.052, 0.22, 0);
  P.cyl(0.028, 0.028, 0.1, M.chrome, -L / 2 - 0.04, 0.12, 0.26, 0, 0, Math.PI / 2, 8);
  for (const z of [-1, 1]) {
    const zz = z * (W / 2 + 0.006);
    P.box(0.012, 0.22, 0.008, 0.003, M.trim, 0.1 * L, 0.42, zz);
    P.box(0.012, 0.22, 0.008, 0.003, M.trim, -0.2 * L, 0.42, zz);
    P.box(0.07, 0.022, 0.014, 0.008, M.chrome, 0.02 * L, 0.46, zz);
    P.box(0.07, 0.022, 0.014, 0.008, M.chrome, -0.27 * L, 0.46, zz);
    P.box(0.03, 0.05, 0.03, 0.01, M.dark, 0.17 * L, 0.56, z * (W / 2 + 0.07)); // specchietto
  }
  if (variant < 2) P.cyl(0.009, 0.009, 0.24, M.dark, -0.3 * L, topY + 0.07, 0.3, 0, 0, 0.35, 6); // antenna
  if (variant === 2) for (const z of [-0.18, 0.18]) P.box(L * 0.1, 0.02, 0.06, 0.008, M.dark, 0.31 * L, 0.455, z); // prese d'aria
  if (special === 'police') {
    // pattuglia: fascia bianca sulle fiancate, barra di lampeggianti rossi e blu sul tetto, faro cercapersone
    const rx = variant === 1 ? -0.4 * L : variant === 2 ? -0.22 * L : -0.27 * L;
    for (const z of [-1, 1]) P.box(L * 0.72, 0.07, 0.012, 0.004, M.white, -0.02 * L, 0.36, z * (W / 2 + 0.008));
    P.box(0.24, 0.05, 0.8, 0.02, M.dark, rx, topY + 0.03, 0);
    P.box(0.22, 0.11, 0.36, 0.04, M.sirenR, rx, topY + 0.09, -0.21);
    P.box(0.22, 0.11, 0.36, 0.04, M.sirenB, rx, topY + 0.09, 0.21);
    P.box(0.14, 0.014, 0.5, 0.005, M.white, 0.28 * L, 0.447, 0);
  }
  if (special === 'taxi') {
    // taxi: fascia a scacchi sulle fiancate e insegna luminosa sul tetto
    for (const z of [-1, 1]) for (let k = 0; k < 9; k++) P.box(L * 0.075, 0.045, 0.012, 0.003, k % 2 ? M.white : M.dark, (-0.34 + k * 0.075) * L, 0.35, z * (W / 2 + 0.008));
    P.box(0.3, 0.1, 0.24, 0.03, M.amber, -0.07 * L, topY + 0.07, 0);
    P.box(0.34, 0.03, 0.28, 0.01, M.dark, -0.07 * L, topY + 0.015, 0);
  }
  for (const sx of [-0.3, 0.3]) for (const sz of [-1, 1]) P.wheel(sx * L, sz * (W / 2 - 0.01), wy);
  if (wild) rainbow(P, mats, 0, 0.29, L * 0.86, W, -0.34 * L, topY, 1, -0.07 * L, L * 0.34, topY - 0.0);
  return topY;
}

function van(P, body, L, W, mats, wild, special) {
  P.box(L * 0.97, 0.12, W * 0.86, 0.04, M.trim, 0, 0.2, 0);
  P.box(0.7 * L, 0.9, W, 0.14, body, -0.15 * L, 0.6, 0); // vano di carico + abitacolo
  P.box(0.32 * L, 0.46, W * 0.97, 0.12, body, 0.34 * L, 0.37, 0); // cofano
  P.box(0.05, 0.4, W * 0.8, 0.02, M.glass, 0.2 * L, 0.83, 0, 0.4); // parabrezza
  P.box(0.16 * L, 0.26, W * 1.01, 0.06, M.glass, 0.07 * L, 0.86, 0); // finestrini cabina
  if (!wild) P.box(0.68 * L, 0.1, W * 1.012, 0.02, M.white, -0.15 * L, 0.45, 0); // fascia bianca
  P.box(0.02, 0.5, W * 1.016, 0.005, M.trim, -0.14 * L, 0.63, 0); // porta scorrevole
  P.box(0.02, 0.5, W * 1.016, 0.005, M.trim, -0.4 * L, 0.63, 0);
  for (const z of [-0.3, 0.3]) P.box(0.5 * L, 0.035, 0.035, 0.012, M.trim, -0.2 * L, 1.08, z); // barre sul tetto
  P.box(0.1, 0.12, W * 0.9, 0.04, M.trim, L / 2 - 0.01, 0.22, 0);
  P.box(0.1, 0.12, W * 0.9, 0.04, M.trim, -L / 2 + 0.01, 0.22, 0);
  for (const z of [-0.3, 0.3]) {
    P.box(0.05, 0.1, 0.2, 0.02, M.light, L / 2 + 0.01, 0.4, z);
    P.box(0.05, 0.14, 0.12, 0.02, M.tail, -L / 2 - 0.01, 0.55, z * 1.35);
  }
  for (const z of [-1, 1]) P.box(0.08, 0.06, 0.1, 0.02, body, 0.2 * L, 0.78, z * (W / 2 + 0.05));
  P.box(0.03, 0.1, 0.34, 0.01, M.dark, L / 2 + 0.008, 0.36, 0);
  // dettagli: griglia, targhe, portellone posteriore, prese d'aria sul tetto, logo sulle fiancate
  P.box(0.035, 0.02, 0.36, 0.008, M.chrome, L / 2 + 0.012, 0.43, 0);
  P.box(0.02, 0.07, 0.17, 0.01, M.plate, L / 2 + 0.052, 0.22, 0);
  P.box(0.02, 0.08, 0.2, 0.01, M.plate, -L / 2 - 0.052, 0.3, 0);
  P.box(0.012, 0.66, 0.012, 0.004, M.trim, -L / 2 - 0.004, 0.62, 0);
  for (const z of [-1, 1]) P.box(0.02, 0.05, 0.05, 0.01, M.chrome, -L / 2 - 0.012, 0.6, z * 0.07);
  P.cyl(0.028, 0.028, 0.1, M.chrome, -L / 2 - 0.04, 0.14, 0.3, 0, 0, Math.PI / 2, 8);
  P.box(0.26, 0.05, 0.3, 0.02, M.white, 0.0 * L, 1.07, 0);
  if (!wild) for (const z of [-1, 1]) {
    P.cyl(0.13, 0.13, 0.012, M.gold, -0.28 * L, 0.78, z * (W / 2 + 0.008), Math.PI / 2, 0, 0, 20);
    P.box(0.012, 0.1, 0.012, 0.004, M.dark, -0.28 * L, 0.78, z * (W / 2 + 0.018));
    P.box(0.07, 0.025, 0.018, 0.008, M.chrome, -0.04 * L, 0.7, z * (W / 2 + 0.012)); // maniglia
  }
  for (const sx of [-0.31, 0.32]) for (const sz of [-1, 1]) P.wheel(sx * L, sz * (W / 2 - 0.01), 0.19);
  if (wild) rainbow(P, mats, -0.15 * L, 0.4, 0.7 * L, W, -0.4 * L, 1.1, 1, -0.1 * L, 0.5 * L, 1.052);
  if (special === 'ambulance') {
    // ambulanza: barra di lampeggianti sul tetto e croce rossa su fondo bianco sulle fiancate
    P.box(0.2, 0.05, 0.74, 0.02, M.dark, 0.12 * L, 1.1, 0);
    P.box(0.18, 0.1, 0.34, 0.04, M.sirenR, 0.12 * L, 1.18, -0.2);
    P.box(0.18, 0.1, 0.34, 0.04, M.sirenB, 0.12 * L, 1.18, 0.2);
    for (const z of [-1, 1]) {
      P.box(0.4, 0.4, 0.014, 0.004, M.white, -0.18 * L, 0.66, z * (W / 2 + 0.03));
      P.box(0.26, 0.075, 0.016, 0.004, M.tail, -0.18 * L, 0.66, z * (W / 2 + 0.036));
      P.box(0.075, 0.26, 0.016, 0.004, M.tail, -0.18 * L, 0.66, z * (W / 2 + 0.036));
    }
  }
  return 1.1;
}

function coach(P, body, L, W, mats, wild) {
  P.box(L, 0.5, W, 0.14, body, 0, 0.39, 0);
  P.box(L * 0.97, 0.36, W * 1.02, 0.07, M.glass, 0, 0.82, 0);
  const n = 6;
  for (let i = 0; i <= n; i++) P.box(0.08, 0.38, W * 1.03, 0.02, body, -L * 0.485 + (i / n) * L * 0.97, 0.82, 0);
  P.box(L * 0.99, 0.14, W * 0.98, 0.1, body, 0, 1.07, 0); // tetto (colorato: si legge dall'alto)
  P.box(0.9, 0.09, 0.5, 0.04, M.white, -0.2 * L, 1.18, 0); // climatizzatore
  P.box(0.06, 0.4, W * 0.9, 0.02, M.glass, L / 2 - 0.03, 0.8, 0, 0.18); // parabrezza
  if (!wild) P.box(L * 0.92, 0.07, W * 1.03, 0.02, M.white, 0, 0.53, 0);
  for (const x of [-0.3 * L, 0, 0.3 * L]) P.box(0.6, 0.24, W * 1.03, 0.04, M.trim, x, 0.33, 0); // bagagliai
  P.box(0.1, 0.12, W * 0.9, 0.04, M.trim, L / 2 - 0.01, 0.2, 0);
  P.box(0.1, 0.12, W * 0.9, 0.04, M.trim, -L / 2 + 0.01, 0.2, 0);
  P.box(0.03, 0.09, W * 0.62, 0.02, M.amber, L / 2, 1.03, 0); // indicatore di destinazione
  // dettagli: porta d'ingresso, prese d'aria sul tetto, specchietti, griglia del motore, targhe, ruote con parafanghi
  P.box(0.5, 0.42, 0.02, 0.02, M.trim, 0.3 * L, 0.7, W / 2 + 0.022);
  P.box(0.02, 0.4, 0.02, 0.005, M.glass, 0.3 * L, 0.7, W / 2 + 0.034);
  for (const x of [0.22 * L, 0.38 * L]) P.box(0.34, 0.05, 0.36, 0.02, M.white, x, 1.17, 0);
  for (const z of [-1, 1]) {
    P.box(0.03, 0.3, 0.03, 0.01, M.dark, L / 2 - 0.12, 0.88, z * (W / 2 + 0.11));
    P.box(0.05, 0.16, 0.06, 0.02, M.dark, L / 2 - 0.12, 0.9, z * (W / 2 + 0.15));
  }
  P.box(0.02, 0.18, W * 0.6, 0.01, M.dark, -L / 2 - 0.006, 0.5, 0);
  P.box(0.02, 0.07, 0.2, 0.01, M.plate, L / 2 + 0.052, 0.2, 0);
  P.box(0.02, 0.07, 0.2, 0.01, M.plate, -L / 2 - 0.052, 0.2, 0);
  for (const x of [0.32 * L, -0.27 * L, -0.37 * L]) for (const z of [-1, 1]) P.box(0.52, 0.04, 0.03, 0.01, M.trim, x, 0.44, z * (W / 2 + 0.012));

  for (const z of [-0.33, 0.33]) {
    P.box(0.05, 0.1, 0.2, 0.02, M.light, L / 2 + 0.01, 0.34, z);
    P.box(0.05, 0.1, 0.16, 0.02, M.tail, -L / 2 - 0.01, 0.4, z);
  }
  for (const sx of [0.32, -0.27, -0.37]) for (const sz of [-1, 1]) P.wheel(sx * L, sz * (W / 2 - 0.01), 0.2);
  if (wild) rainbow(P, mats, 0, 0.42, L * 0.9, W, 0.36 * L, 1.14, 1.1, 0.05 * L, 0.5 * L, 1.142);
  return 1.15;
}

function truck(P, body, L, W, mats, wild, special) {
  const cabL = L * 0.27;
  const cx = L / 2 - cabL / 2;
  P.box(L * 0.98, 0.14, W * 0.88, 0.04, M.trim, 0, 0.24, 0); // telaio
  P.box(cabL, 0.85, W, 0.15, body, cx, 0.65, 0); // cabina
  P.box(0.05, 0.34, W * 0.8, 0.02, M.glass, L / 2 - 0.02, 0.92, 0, 0.3); // parabrezza
  P.box(cabL * 0.5, 0.28, W * 1.01, 0.05, M.glass, cx + 0.03, 0.92, 0); // finestrini
  P.box(0.05, 0.3, W * 0.72, 0.02, M.chrome, L / 2, 0.45, 0); // calandra
  P.box(cabL * 0.7, 0.16, W * 0.8, 0.07, body, cx - 0.1, 1.17, 0); // deflettore
  for (const z of [-0.33, 0.33]) P.box(0.05, 0.1, 0.18, 0.02, M.light, L / 2 + 0.005, 0.4, z);
  P.box(0.1, 0.1, W * 0.92, 0.04, M.trim, L / 2 - 0.01, 0.2, 0);
  const boxL = L - cabL - 0.1;
  const bx = -L / 2 + boxL / 2;
  P.box(boxL, 1.15, W + 0.04, 0.08, body, bx, 0.82, 0); // container colorato (si legge dall'alto)
  P.box(boxL + 0.01, 0.2, W + 0.07, 0.05, M.white, bx, 0.62, 0); // fascia bianca
  P.box(0.02, 1.0, W * 0.9, 0.005, M.trim, -L / 2 + 0.005, 0.82, 0);
  for (const z of [-1, 1]) P.cyl(0.045, 0.045, 0.85, M.chrome, L / 2 - cabL - 0.06, 0.92, z * (W / 2 + 0.03));
  for (const z of [-0.3, 0.3]) P.box(0.04, 0.12, 0.2, 0.02, M.tail, -L / 2 + 0.005, 0.34, z);
  // dettagli: nervature del container, maniglie e targa sul retro, luci ambra sul tetto, serbatoi, paraspruzzi
  for (let x = -L / 2 + 0.4; x < -L / 2 + boxL - 0.1; x += 0.4) for (const z of [-1, 1]) P.box(0.03, 0.98, 0.014, 0.005, M.trim, x, 0.84, z * (W / 2 + 0.028));
  if (!wild) for (const z of [-0.3, 0.3]) P.box(boxL * 0.9, 0.014, 0.035, 0.005, M.trim, bx, 1.4, z);
  for (const z of [-0.18, 0.18]) P.box(0.025, 0.7, 0.03, 0.008, M.trim, -L / 2 - 0.004, 0.82, z); // sbarre della porta posteriore
  P.box(0.02, 0.06, 0.34, 0.01, M.chrome, -L / 2 - 0.01, 0.74, 0);
  P.box(0.02, 0.07, 0.2, 0.01, M.plate, -L / 2 - 0.012, 0.5, 0);
  P.box(0.02, 0.07, 0.2, 0.01, M.plate, L / 2 + 0.052, 0.22, 0);
  for (const z of [-0.22, 0, 0.22]) P.box(0.07, 0.05, 0.07, 0.02, M.amber, cx - 0.1, 1.29, z);
  for (const z of [-1, 1]) {
    P.cyl(0.1, 0.1, 0.5, M.chrome, L / 2 - cabL - 0.55, 0.27, z * (W / 2 - 0.04), Math.PI / 2, 0, Math.PI / 2, 14);
    P.box(0.03, 0.2, 0.16, 0.01, M.dark, -0.24 * L - 0.32, 0.2, z * (W / 2 - 0.08)); // paraspruzzi
    P.box(0.34, 0.03, 0.03, 0.01, M.chrome, cx + 0.12, 0.38, z * (W / 2 + 0.01)); // gradino
  }
  for (const sx of [0.36, -0.24, -0.35]) for (const sz of [-1, 1]) P.wheel(sx * L, sz * (W / 2 - 0.01), 0.2);
  if (wild) rainbow(P, mats, bx, 0.8, boxL * 0.9, W + 0.04, bx - 0.4, 1.4, 1.2, bx + 0.3, boxL * 0.5, 1.395);
  if (special === 'fire') {
    // autopompa: scala sul cassone, lampeggianti sulla cabina, manichetta arrotolata sulla fiancata
    for (const z of [-0.2, 0.2]) P.box(boxL * 0.92, 0.05, 0.05, 0.015, M.chrome, bx, 1.47, z);
    for (let x = -boxL * 0.42; x < boxL * 0.44; x += 0.26) P.box(0.035, 0.035, 0.44, 0.01, M.chrome, bx + x, 1.47, 0);
    P.box(0.16, 0.06, 0.7, 0.02, M.dark, cx - 0.02, 1.26, 0);
    P.box(0.14, 0.1, 0.3, 0.04, M.sirenR, cx - 0.02, 1.34, -0.2);
    P.box(0.14, 0.1, 0.3, 0.04, M.sirenB, cx - 0.02, 1.34, 0.2);
    for (const z of [-1, 1]) P.cyl(0.17, 0.17, 0.1, M.white, bx, 0.9, z * (W / 2 + 0.06), Math.PI / 2, 0, 0, 14);
  }
  return 1.4;
}

// Restituisce un gruppo con i pezzi fusi, l'altezza del tetto (topY) e la lunghezza.
export function buildVehicleBody(v, mats) {
  const g = new THREE.Group();
  const P = new Parts();
  const L = v.len - 0.06;
  const W = 0.97;
  const body = v.wild ? M.pearl : mats[v.color];
  let topY;
  switch (v.type) {
    case 'moto': topY = moto(P, body, L); break;
    case 'van': topY = van(P, body, L, W, mats, v.wild, v.special); break;
    case 'coach': topY = coach(P, body, L, W, mats, v.wild); break;
    case 'truck': topY = truck(P, body, L, W, mats, v.wild, v.special); break;
    default: topY = car(P, body, L, W, v.id % 3, mats, v.wild, v.special);
  }
  P.build(g, v.id);
  if (v.type === 'moto') {
    // la moto è sottile: un volume invisibile rende facile toccarla
    const hit = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.9, 0.75), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.4;
    hit.userData.vehicleId = v.id;
    g.add(hit);
  }
  return { group: g, topY, L };
}
