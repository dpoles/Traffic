import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Ostacoli fissi della griglia (un'unica cella): cono, barile, cassa e barriera.
// Geometrie e materiali sono condivisi tra tutte le istanze (non vanno rilasciati a ogni livello).
const mat = (hex, o = {}) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.55, ...o });
const MAT = {
  orange: mat(0xff7a1a),
  white: mat(0xf6f7fc),
  gray: mat(0x585b70),
  yellow: mat(0xffc21a),
  black: mat(0x23242f),
  blue: mat(0x2f6fe0),
  wood: mat(0xb9803f, { roughness: 0.85 }),
  woodDark: mat(0x7e5226, { roughness: 0.85 }),
  red: mat(0xe5383b),
};
const G = {
  base: new RoundedBoxGeometry(0.78, 0.07, 0.78, 2, 0.03),
  cone: new THREE.ConeGeometry(0.27, 0.78, 20),
  band: new THREE.CylinderGeometry(0.17, 0.2, 0.15, 20),
  drum: new THREE.CylinderGeometry(0.31, 0.31, 0.8, 22),
  ring: new THREE.TorusGeometry(0.315, 0.035, 8, 24),
  lid: new THREE.CylinderGeometry(0.27, 0.27, 0.03, 22),
  crate: new RoundedBoxGeometry(0.76, 0.76, 0.76, 3, 0.07),
  plank: new RoundedBoxGeometry(0.8, 0.1, 0.8, 2, 0.03),
  post: new RoundedBoxGeometry(0.09, 0.2, 0.09, 2, 0.02),
  seg: new RoundedBoxGeometry(0.28, 0.2, 0.1, 2, 0.03),
  lamp: new THREE.SphereGeometry(0.07, 10, 8),
};

function put(g, geo, m, x, y, z, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  g.add(mesh);
  return mesh;
}

export const OBSTACLE_BUILDERS = {
  // cono stradale su base quadrata
  cone(g) {
    put(g, G.base, MAT.gray, 0, 0.035, 0);
    put(g, G.cone, MAT.orange, 0, 0.46, 0);
    put(g, G.band, MAT.white, 0, 0.42, 0);
  },
  // fusto giallo con due fasce nere
  barrel(g) {
    put(g, G.drum, MAT.yellow, 0, 0.4, 0);
    for (const y of [0.22, 0.58]) put(g, G.ring, MAT.black, 0, y, 0, Math.PI / 2);
    put(g, G.lid, MAT.black, 0, 0.8, 0);
  },
  // cassa di legno con assi più scure
  crate(g) {
    put(g, G.crate, MAT.wood, 0, 0.38, 0);
    for (const y of [0.1, 0.38, 0.66]) put(g, G.plank, MAT.woodDark, 0, y, 0);
    for (const [x, z] of [[-0.38, -0.38], [0.38, -0.38], [-0.38, 0.38], [0.38, 0.38]]) put(g, G.post, MAT.woodDark, x * 0.97, 0.38, z * 0.97).scale.y = 3.5;
  },
  // barriera a strisce rosse e bianche con due lampeggianti
  barrier(g) {
    for (const x of [-0.3, 0.3]) put(g, G.post, MAT.gray, x, 0.1, 0).scale.set(1.2, 1, 1.2);
    [-0.28, 0, 0.28].forEach((x, i) => {
      put(g, G.seg, i % 2 ? MAT.white : MAT.red, x, 0.4, 0).scale.set(1, 1.15, 1);
    });
    for (const x of [-0.3, 0.3]) put(g, G.lamp, MAT.orange, x, 0.58, 0);
    for (const x of [-0.34, 0.34]) put(g, G.post, MAT.gray, x, 0.3, 0).scale.set(0.9, 2.2, 0.9);
  },
};

export function makeObstacle(kind) {
  const g = new THREE.Group();
  (OBSTACLE_BUILDERS[kind] || OBSTACLE_BUILDERS.cone)(g);
  return g;
}
