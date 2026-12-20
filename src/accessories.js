// Cappelli per i passeggeri e "cimieri" dei passeggeri speciali: geometrie con colori per vertice (indipendenti dal colore del passeggero).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// stesso adattamento dell'omino (vedi personGeo in main.js): la camera guarda quasi dall'alto e il corpo scivola verso +z
const shear = (geo) => {
  const pp = geo.getAttribute('position');
  for (let i = 0; i < pp.count; i++) pp.setZ(i, pp.getZ(i) + (0.42 - pp.getY(i)) * 0.55);
  geo.computeVertexNormals();
  return geo;
};

function piece(geo, hex, x, y, z, { s = [1, 1, 1], rx = 0, ry = 0, rz = 0 } = {}) {
  geo = geo.toNonIndexed();
  geo.scale(s[0], s[1], s[2]);
  if (rx || ry || rz) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  geo.translate(x, y, z);
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color(hex);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - bb.min.y) / Math.max(bb.max.y - bb.min.y, 1e-6);
    const k = 0.78 + 0.22 * t; // un po' di ombra verso il basso, come per i passeggeri
    col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.deleteAttribute('uv');
  return geo;
}
const sph = (r) => new THREE.SphereGeometry(r, 12, 10);
const cyl = (r0, r1, h, seg = 14) => new THREE.CylinderGeometry(r0, r1, h, seg);
const cone = (r, h, seg = 14) => new THREE.ConeGeometry(r, h, seg);
const HEAD = 0.54; // cima della testa

const HATS = {
  cone: () => [piece(cone(0.095, 0.24), 0xff4ad8, 0, HEAD + 0.08, 0, { rz: 0.12 }), piece(sph(0.03), 0xffe14a, 0.014, HEAD + 0.205, 0)],
  cap: () => [
    piece(new THREE.SphereGeometry(0.115, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0xf5f5f5, 0, HEAD - 0.045, 0, { s: [1, 0.9, 1] }),
    piece(new THREE.BoxGeometry(0.16, 0.016, 0.09), 0xe0192f, 0, HEAD - 0.045, 0.125),
    piece(sph(0.016), 0xe0192f, 0, HEAD + 0.056, 0),
  ],
  flower: () => {
    const out = [piece(sph(0.032), 0xffc400, 0.02, HEAD + 0.02, 0.03)];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      out.push(piece(sph(0.032), 0xffffff, 0.02 + Math.cos(a) * 0.05, HEAD + 0.02, 0.03 + Math.sin(a) * 0.05, { s: [1, 0.7, 1] }));
    }
    return out;
  },
  tophat: () => [
    piece(cyl(0.062, 0.062, 0.15), 0x15151c, 0, HEAD + 0.08, 0),
    piece(cyl(0.12, 0.12, 0.016), 0x15151c, 0, HEAD + 0.005, 0),
    piece(cyl(0.064, 0.064, 0.032), 0xe0192f, 0, HEAD + 0.032, 0),
  ],
  santa: () => [
    piece(cone(0.115, 0.26), 0xe0192f, -0.02, HEAD + 0.1, -0.01, { rz: 0.25 }),
    piece(new THREE.TorusGeometry(0.12, 0.035, 8, 16).rotateX(Math.PI / 2), 0xffffff, 0, HEAD - 0.01, 0),
    piece(sph(0.04), 0xffffff, -0.09, HEAD + 0.22, -0.01),
  ],
};

const SPECIAL = {
  vip: () => {
    const out = [piece(cyl(0.1, 0.1, 0.07), 0xffc933, 0, HEAD + 0.03, 0)];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      out.push(piece(cone(0.035, 0.1, 8), 0xffc933, Math.cos(a) * 0.09, HEAD + 0.12, Math.sin(a) * 0.09));
    }
    out.push(piece(sph(0.03), 0xe0192f, 0, HEAD + 0.03, 0.105));
    return out;
  },
  kid: () => [
    piece(cyl(0.006, 0.006, 0.42, 5), 0xffffff, 0.05, HEAD + 0.2, 0),
    piece(sph(0.13), 0xff3b4d, 0.05, HEAD + 0.5, 0, { s: [1, 1.15, 1] }),
    piece(cone(0.022, 0.04, 6), 0xff3b4d, 0.05, HEAD + 0.34, 0, { rx: Math.PI }),
  ],
  rock: () => {
    const out = [];
    for (let k = 0; k < 5; k++) out.push(piece(cone(0.035, 0.1 + 0.04 * Math.sin((k / 4) * Math.PI), 6), k % 2 ? 0xff2a8a : 0xe0192f, 0, HEAD + 0.03, -0.1 + k * 0.05));
    return out;
  },
};

export const hatGeometry = (id) => (HATS[id] ? shear(mergeGeometries(HATS[id]())) : null);
export const specialGeometry = (id) => (SPECIAL[id] ? shear(mergeGeometries(SPECIAL[id]())) : null);
