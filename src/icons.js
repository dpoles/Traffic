// Icone 3D dei booster: ogni modello viene disegnato una sola volta con three.js su un canvas
// trasparente e convertito in immagine, che poi si usa nei pulsanti e nel negozio.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.08, ...o });

function add(g, geo, m, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
}

// corona dorata con gemme
function crown() {
  const g = new THREE.Group();
  const gold = mat(0xffc21a, { roughness: 0.25, metalness: 0.35 });
  const dark = mat(0xe08a00, { roughness: 0.35 });
  const points = 5, R = 0.62;
  add(g, new THREE.CylinderGeometry(R, R * 1.06, 0.5, 40, 1, true), mat(0xffc21a, { roughness: 0.25, metalness: 0.35, side: THREE.DoubleSide }), 0, -0.3, 0);
  add(g, new THREE.TorusGeometry(R * 1.06, 0.06, 12, 40), dark, 0, -0.55, 0).rotation.x = Math.PI / 2;
  add(g, new THREE.TorusGeometry(R, 0.06, 12, 40), dark, 0, -0.05, 0).rotation.x = Math.PI / 2;
  const gems = [0xff3b4e, 0x38d0ff, 0x56e06a, 0x38d0ff, 0xff3b4e];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const x = Math.sin(a) * R, z = Math.cos(a) * R;
    add(g, new THREE.ConeGeometry(0.2, 0.62, 16), gold, x, 0.26, z);
    add(g, new THREE.SphereGeometry(0.105, 18, 14), mat(0xfff3b0, { roughness: 0.15 }), x, 0.6, z);
    add(g, new THREE.SphereGeometry(0.09, 16, 12), mat(gems[i], { roughness: 0.1, emissive: gems[i], emissiveIntensity: 0.25 }), Math.sin(a) * (R + 0.03), -0.3, Math.cos(a) * (R + 0.03));
  }
  g.rotation.set(0.4, -0.5, 0);
  g.position.y = -0.12;
  g.scale.setScalar(1.05);
  return g;
}

// due frecce curve che si scambiano
function arrange() {
  const g = new THREE.Group();
  const cols = [0x1ec8b4, 0xff8a1f];
  const R = 0.62;
  for (let k = 0; k < 2; k++) {
    const m = mat(cols[k], { roughness: 0.28 });
    const arc = new THREE.Mesh(new THREE.TorusGeometry(R, 0.15, 16, 40, Math.PI * 0.82), m);
    arc.rotation.z = k * Math.PI + 0.35;
    g.add(arc);
    const a0 = k * Math.PI + 0.35 + Math.PI * 0.82;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.5, 24), m);
    head.position.set(Math.cos(a0) * R, Math.sin(a0) * R, 0);
    head.rotation.z = a0; // la punta segue la tangente dell'arco
    g.add(head);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), m);
    const a1 = k * Math.PI + 0.35;
    cap.position.set(Math.cos(a1) * R, Math.sin(a1) * R, 0);
    g.add(cap);
  }
  // tre mattoncini colorati al centro (la griglia che si riordina)
  const bc = [0xe5383b, 0x3a86ff, 0xffc914];
  bc.forEach((c, i) => add(g, new RoundedBoxGeometry(0.3, 0.3, 0.3, 3, 0.06), mat(c), (i - 1) * 0.34, (i === 1 ? 0.12 : -0.1), 0.05));
  g.rotation.set(0.35, -0.38, 0);
  g.scale.setScalar(1.12);
  return g;
}

// dado con i punti
function dice() {
  const g = new THREE.Group();
  const body = add(g, new RoundedBoxGeometry(1.1, 1.1, 1.1, 5, 0.2), mat(0xffffff, { roughness: 0.25 }));
  const pip = mat(0x25283a, { roughness: 0.3 });
  const geo = new THREE.CylinderGeometry(0.1, 0.1, 0.05, 20);
  const S = 0.555;
  const faces = [
    { n: [0, 0, 1], pips: [[0, 0]] },
    { n: [1, 0, 0], pips: [[-0.25, -0.25], [0.25, 0.25]] },
    { n: [0, 1, 0], pips: [[-0.27, -0.27], [0.27, 0.27], [-0.27, 0.27], [0.27, -0.27], [0, 0]] },
    { n: [0, 0, -1], pips: [[-0.25, -0.25], [0.25, 0.25], [0, 0], [-0.25, 0.25], [0.25, -0.25], [0, -0.3]].slice(0, 5) },
    { n: [-1, 0, 0], pips: [[-0.25, -0.25], [0.25, 0.25], [0, 0]] },
    { n: [0, -1, 0], pips: [[-0.27, -0.27], [0.27, 0.27], [-0.27, 0.27], [0.27, -0.27], [-0.27, 0], [0.27, 0]] },
  ];
  for (const f of faces) {
    const n = new THREE.Vector3(...f.n);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    for (const [u, v] of f.pips) {
      const p = new THREE.Mesh(geo, pip);
      // u,v sono coordinate sulla faccia
      const t1 = Math.abs(n.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const t2 = new THREE.Vector3().crossVectors(n, t1);
      p.position.copy(n).multiplyScalar(S).addScaledVector(t1, u).addScaledVector(t2, v);
      p.quaternion.copy(q);
      body.add(p);
    }
  }
  g.rotation.set(0.55, -0.7, 0.18);
  g.scale.setScalar(1.05);
  return g;
}

// torretta con mirino
function turret() {
  const g = new THREE.Group();
  add(g, new THREE.CylinderGeometry(0.62, 0.72, 0.28, 32), mat(0x5b6277, { roughness: 0.4 }), 0, -0.55, 0);
  add(g, new THREE.CylinderGeometry(0.5, 0.6, 0.2, 32), mat(0x8790a8), 0, -0.35, 0);
  const red = mat(0xe5283e, { roughness: 0.25 });
  add(g, new THREE.SphereGeometry(0.46, 32, 20, 0, Math.PI * 2, 0, Math.PI / 2), red, 0, -0.25, 0);
  const barrel = new THREE.Group();
  add(barrel, new THREE.CylinderGeometry(0.13, 0.13, 0.95, 20), mat(0x2d3144, { roughness: 0.3, metalness: 0.3 }), 0, 0, 0).rotation.z = Math.PI / 2;
  add(barrel, new THREE.CylinderGeometry(0.19, 0.19, 0.16, 20), mat(0xffd21f), 0.52, 0, 0).rotation.z = Math.PI / 2;
  add(barrel, new THREE.CylinderGeometry(0.17, 0.17, 0.3, 20), mat(0xffffff), -0.1, 0, 0).rotation.z = Math.PI / 2;
  barrel.position.set(0.28, 0.1, 0.1);
  barrel.rotation.z = 0.5;
  g.add(barrel);
  // mirino dietro
  const sight = new THREE.Group();
  const white = mat(0xffffff, { roughness: 0.3 });
  add(sight, new THREE.TorusGeometry(0.78, 0.055, 12, 48), mat(0xffd21f), 0, 0, 0);
  for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const t = add(sight, new THREE.BoxGeometry(0.06, 0.26, 0.06), white, Math.sin(a) * 0.78, Math.cos(a) * 0.78, 0);
    t.rotation.z = -a;
  }
  sight.position.set(0.05, 0.28, -0.35);
  g.add(sight);
  g.rotation.set(0.38, -0.5, 0);
  g.scale.setScalar(0.98);
  g.position.y = -0.05;
  return g;
}

// lampadina con raggi
function bulb() {
  const g = new THREE.Group();
  const glass = mat(0xfff08a, { roughness: 0.12, emissive: 0xffd21f, emissiveIntensity: 0.55 });
  add(g, new THREE.SphereGeometry(0.55, 32, 24), glass, 0, 0.2, 0);
  add(g, new THREE.CylinderGeometry(0.3, 0.2, 0.3, 24), mat(0xffd9a0, { roughness: 0.2, emissive: 0xffc24a, emissiveIntensity: 0.4 }), 0, -0.34, 0);
  const metal = mat(0x8e96ad, { roughness: 0.35, metalness: 0.4 });
  for (const [i, y] of [-0.52, -0.66, -0.8].entries()) add(g, new THREE.CylinderGeometry(0.24 - i * 0.03, 0.24 - i * 0.03, 0.1, 20), metal, 0, y, 0);
  add(g, new THREE.SphereGeometry(0.1, 12, 8), mat(0x2d3144), 0, -0.9, 0);
  const ray = mat(0xffc21a);
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI - Math.PI * 0.07 + 0.0;
    const x = Math.cos(a) * 0.82, y = 0.2 + Math.sin(a) * 0.82;
    add(g, new RoundedBoxGeometry(0.2, 0.07, 0.07, 2, 0.03), ray, x, y, 0).rotation.z = a;
  }
  g.rotation.set(0.2, -0.35, 0);
  g.scale.setScalar(0.95);
  g.position.y = 0.05;
  return g;
}

const MODELS = { vip: crown, arrange, shuffle: dice, turret, hint: bulb };

export function renderBoosterIcons(size = 160) {
  const out = {};
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch (e) {
    return out; // senza WebGL i pulsanti restano con l'emoji
  }
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a86a8, 1.55));
  const sun = new THREE.DirectionalLight(0xffffff, 2.3);
  sun.position.set(-2.5, 4, 5);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0xbfd8ff, 0.8);
  rim.position.set(3, 1, -3);
  scene.add(rim);
  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  cam.position.set(0, 0.2, 5.4);
  cam.lookAt(0, 0, 0);
  for (const [k, make] of Object.entries(MODELS)) {
    const model = make();
    scene.add(model);
    renderer.render(scene, cam);
    out[k] = renderer.domElement.toDataURL('image/png');
    scene.remove(model);
    model.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  }
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
