import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Nastro dei passeggeri: un anello che gira di continuo, alimentato da due rami.
//
//  - L'anello ruota a velocità costante. I passeggeri sono in "righe" (1-3 colonne).
//  - In basso c'è il cancello: i passeggeri che ci passano davanti salgono sul
//    veicolo parcheggiato del loro colore (se c'è), gli altri fanno un altro giro.
//  - Quando qualcuno sale resta un vuoto che gira con l'anello. Il primo ramo
//    (sinistro, poi destro) che il vuoto incontra lo riempie col suo prossimo passeggero.
// ---------------------------------------------------------------------------

const ROW_GAP = 0.36; // distanza minima tra le righe lungo l'anello
const COL_GAP = 0.3; // distanza tra le colonne
const FEED_GAP = 0.36; // distanza tra le righe nei rami
export const RING_SPEED = 3.0; // unità al secondo
const GATE_WINDOW = 0.75; // tratto prima del cancello in cui si può salire
const A_RATIO = 1.7; // rapporto tra semiassi dell'ellisse

// share = quota di passeggeri che sta sull'anello all'inizio (il resto aspetta nei rami)
export function planRing(total, share = 0.4) {
  const ringTarget = total <= 12 ? total : Math.max(Math.round(total * share), 12);
  const cols = ringTarget < 18 ? 1 : ringTarget <= 70 ? 2 : 3;
  const rows = Math.max(4, Math.ceil(ringTarget / cols));
  const minP = { 1: 10, 2: 13, 3: 17 }[cols];
  const P = Math.min(Math.max(rows * ROW_GAP, minP), 20.5);
  const N = Math.min(rows, Math.floor(P / ROW_GAP));
  return { cols, N, P };
}

const mkMat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide, ...extra });

function ribbonGeometry(pts, width) {
  const pos = [];
  const idx = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)];
    const tx = b.x - a.x, tz = b.z - a.z;
    const l = Math.hypot(tx, tz) || 1;
    const nx = -tz / l, nz = tx / l;
    pos.push(pts[i].x + (nx * width) / 2, 0, pts[i].z + (nz * width) / 2);
    pos.push(pts[i].x - (nx * width) / 2, 0, pts[i].z - (nz * width) / 2);
    if (i < pts.length - 1) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

export class Belt {
  constructor(scene, mats, personGeo, gateZ) {
    this.scene = scene;
    this.mats = mats;
    this.personGeo = personGeo;
    this.gateZ = gateZ;
    this.objects = [];
    this.rows = [];
    this.feeders = [];
    this.theta = 0;
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
  }

  // ---- costruzione -------------------------------------------------------
  build(colors, share = 0.4) {
    this.dispose();
    const T = colors.length;
    const { cols, N, P } = planRing(T, share);
    this.cols = cols;
    this.N = N;

    // ellisse con perimetro P, partenza in basso (cancello) e senso di marcia verso sinistra
    const sample = (b, steps) => {
      const a = A_RATIO * b;
      const pts = [];
      const lens = [0];
      for (let i = 0; i <= steps; i++) {
        const phi = (i / steps) * Math.PI * 2;
        pts.push(new THREE.Vector3(-a * Math.sin(phi), 0, b * Math.cos(phi)));
        if (i) lens.push(lens[i - 1] + pts[i].distanceTo(pts[i - 1]));
      }
      return { pts, lens, a };
    };
    const unit = sample(1, 720);
    const b = P / unit.lens[unit.lens.length - 1];
    const ell = sample(b, 720);
    const cz = this.gateZ - b;
    ell.pts.forEach((p) => (p.z += cz));
    this.ring = { pts: ell.pts, lens: ell.lens, P: ell.lens[ell.lens.length - 1], a: ell.a, b, cz };
    this.P = this.ring.P;
    this.delta = this.P / N;
    this.sA = 0.36 * this.P;
    this.sB = 0.64 * this.P;
    this.theta = 0;

    // passeggeri: i primi riempiono l'anello (nell'ordine in cui arriveranno al cancello),
    // poi il ramo sinistro e infine il destro
    const people = colors.map((color) => {
      const mesh = new THREE.Mesh(this.personGeo, this.mats[color]);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.objects.push(mesh);
      return { color, mesh, where: 'ring', pulse: undefined };
    });
    this.rows = Array.from({ length: N }, () => new Array(cols).fill(null));
    const ringCount = Math.min(T, N * cols);
    let idx = 0;
    for (let k = N - 1; k >= 0 && idx < ringCount; k--) {
      for (let c = 0; c < cols && idx < ringCount; c++) {
        const p = people[idx++];
        p.where = 'ring'; p.ringRow = k; p.ringCol = c;
        this.rows[k][c] = p;
      }
    }
    const rest = people.slice(ringCount);
    const nA = Math.ceil(rest.length / 2);
    this.feeders = [
      this._makeFeeder('L', this.sA, rest.slice(0, nA)),
      this._makeFeeder('R', this.sB, rest.slice(nA)),
    ];
    this._drawTracks();
    this.update(0, { play: false });
    // i passeggeri dei rami partono già in posizione
    for (const f of this.feeders) for (const p of f.list) p.sf = this._feederTarget(f, p);
    this.update(0, { play: false });
  }

  _makeFeeder(name, sJ, list) {
    const J = this._ringAt(sJ, new THREE.Vector3());
    const dir = new THREE.Vector3(Math.sign(J.x) * 0.22, 0, -1).normalize();
    const perp = new THREE.Vector3(-dir.z, 0, dir.x);
    const rowsF = Math.ceil(list.length / this.cols);
    const length = rowsF * FEED_GAP + 1.0;
    list.forEach((p, i) => {
      p.where = 'feeder';
      p.feeder = name;
      p.origRow = Math.floor(i / this.cols);
      p.col = i % this.cols;
      p.sf = 0.45 + p.origRow * FEED_GAP;
    });
    return { name, sJ, J, dir, perp, length, list };
  }

  _feederTarget(f, p) {
    return 0.45 + (p.origRow - f.list[0].origRow) * FEED_GAP;
  }

  _drawTracks() {
    const w = (this.cols - 1) * COL_GAP + 0.62;
    const add = (pts, width, color, y) => {
      const m = new THREE.Mesh(ribbonGeometry(pts, width), mkMat(color));
      m.position.y = y;
      m.receiveShadow = true;
      this.scene.add(m);
      this.objects.push(m);
    };
    const ringPts = this.ring.pts.filter((_, i) => i % 3 === 0);
    ringPts.push(this.ring.pts[0].clone());
    add(ringPts, w + 0.18, 0xffffff, 0.01);
    for (const f of this.feeders) {
      const end = f.J.clone().addScaledVector(f.dir, f.length);
      add([f.J.clone().addScaledVector(f.dir, -0.2), end], w + 0.18, 0xffffff, 0.012);
    }
    add(ringPts, w, 0xaeb2cc, 0.02);
    for (const f of this.feeders) {
      const end = f.J.clone().addScaledVector(f.dir, f.length);
      add([f.J.clone().addScaledVector(f.dir, -0.2), end], w, 0xaeb2cc, 0.022);
    }
    // linea del cancello
    const gate = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.35, 0.14).rotateX(-Math.PI / 2), mkMat(0xffc933));
    gate.position.set(0, 0.03, this.gateZ);
    this.scene.add(gate);
    this.objects.push(gate);
  }

  dispose() {
    for (const o of this.objects) {
      this.scene.remove(o);
      if (o.geometry && o.geometry !== this.personGeo) o.geometry.dispose();
    }
    this.objects = [];
    this.rows = [];
    this.feeders = [];
  }

  // ---- geometria -----------------------------------------------------------
  _ringAt(s, out) {
    const { pts, lens } = this.ring || { pts: null };
    const P = lens[lens.length - 1];
    s = ((s % P) + P) % P;
    let lo = 0, hi = lens.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (lens[mid] <= s) lo = mid; else hi = mid;
    }
    const f = (s - lens[lo]) / Math.max(lens[hi] - lens[lo], 1e-6);
    return out.lerpVectors(pts[lo], pts[hi], f);
  }

  rowS(k, theta = this.theta) {
    return (((k * this.delta + theta) % this.P) + this.P) % this.P;
  }

  _crossed(prev, now, j) {
    if (now >= prev) return prev < j && j <= now;
    return j > prev || j <= now;
  }

  // ---- aggiornamento -----------------------------------------------------
  // ctx: { play: bool, tryBoard(p) -> bool }
  update(dt, ctx) {
    if (!this.ring) return;
    const prevTheta = this.theta;
    if (ctx.play) this.theta = (this.theta + RING_SPEED * dt) % this.P;

    if (ctx.play) {
      for (let k = 0; k < this.N; k++) {
        const sPrev = this.rowS(k, prevTheta);
        const sNow = this.rowS(k);
        // alimentazione: il primo ramo incontrato riempie i vuoti
        for (const f of this.feeders) {
          if (this._crossed(sPrev, sNow, f.sJ)) this._inject(k, f);
        }
        // imbarco al cancello
        if (this.P - sNow <= GATE_WINDOW) {
          for (let c = 0; c < this.cols; c++) {
            const p = this.rows[k][c];
            if (p && !p.tween && ctx.tryBoard(p)) this.rows[k][c] = null;
          }
        }
      }
    }
    this._place(dt);
  }

  _inject(k, f) {
    for (let c = 0; c < this.cols; c++) {
      if (this.rows[k][c] || !f.list.length) continue;
      const p = f.list.shift();
      p.where = 'ring';
      p.ringRow = k;
      p.ringCol = c;
      p.tween = { t: 0, from: p.mesh.position.clone() };
      this.rows[k][c] = p;
    }
  }

  _place(dt) {
    const a = this._tmpA, b = this._tmpB;
    const ease = (t) => t * t * (3 - 2 * t);
    // anello
    for (let k = 0; k < this.N; k++) {
      const row = this.rows[k];
      if (!row.some(Boolean)) continue;
      const s = this.rowS(k);
      this._ringAt(s, a);
      this._ringAt(s + 0.05, b);
      const tx = b.x - a.x, tz = b.z - a.z;
      const l = Math.hypot(tx, tz) || 1;
      const nx = -tz / l, nz = tx / l;
      for (let c = 0; c < this.cols; c++) {
        const p = row[c];
        if (!p) continue;
        const off = (c - (this.cols - 1) / 2) * COL_GAP;
        const x = a.x + nx * off, z = a.z + nz * off;
        if (p.tween) {
          p.tween.t += dt / 0.3;
          const e = ease(Math.min(1, p.tween.t));
          p.mesh.position.set(p.tween.from.x + (x - p.tween.from.x) * e, Math.sin(Math.PI * e) * 0.25, p.tween.from.z + (z - p.tween.from.z) * e);
          if (p.tween.t >= 1) p.tween = null;
        } else {
          p.mesh.position.set(x, 0, z);
        }
        this._pulse(p, dt);
      }
    }
    // rami
    const k = dt >= 1 ? 1 : 1 - Math.exp(-dt * 9);
    for (const f of this.feeders) {
      for (const p of f.list) {
        p.sf += (this._feederTarget(f, p) - p.sf) * k;
        const off = (p.col - (this.cols - 1) / 2) * COL_GAP;
        p.mesh.position.set(
          f.J.x + f.dir.x * p.sf + f.perp.x * off,
          0,
          f.J.z + f.dir.z * p.sf + f.perp.z * off
        );
        this._pulse(p, dt);
      }
    }
  }

  _pulse(p, dt) {
    if (p.pulse === undefined) return;
    p.pulse += dt;
    const u = p.pulse - p.pulseDelay;
    if (u >= 0 && u < 0.4) {
      const s = Math.sin((u / 0.4) * Math.PI);
      p.mesh.scale.setScalar(1 + s * 0.55);
      p.mesh.position.y += s * 0.35;
      if (!p.recolored) { p.recolored = true; p.mesh.material = this.mats[p.color]; }
    } else if (u >= 0.4) {
      p.mesh.scale.setScalar(1);
      p.pulse = undefined;
    }
  }

  // ---- interrogazioni ------------------------------------------------------
  // tutti i passeggeri rimasti, nell'ordine in cui "servono": prima quelli sull'anello
  // (dal più vicino al cancello), poi il ramo sinistro e il destro
  remaining() {
    const ring = [];
    for (let k = 0; k < this.N; k++) {
      const d = this.P - this.rowS(k);
      for (let c = 0; c < this.cols; c++) if (this.rows[k][c]) ring.push({ p: this.rows[k][c], d: d + c * 1e-4 });
    }
    ring.sort((x, y) => x.d - y.d);
    const out = ring.map((e) => e.p);
    for (const f of this.feeders) out.push(...f.list);
    return out;
  }

  count() {
    let n = 0;
    for (const r of this.rows) for (const p of r) if (p) n++;
    for (const f of this.feeders) n += f.list.length;
    return n;
  }

  ringHoles() {
    let n = 0;
    for (const r of this.rows) for (const p of r) if (!p) n++;
    return n;
  }

  feedersEmpty() {
    return this.feeders.every((f) => !f.list.length);
  }

  ringHasMatch(pred) {
    for (const r of this.rows) for (const p of r) if (p && pred(p.color)) return true;
    return false;
  }

  // colore del passeggero che arriverà per primo al cancello
  nextColor() {
    let best = null, bd = Infinity;
    for (let k = 0; k < this.N; k++) {
      const d = this.P - this.rowS(k);
      if (d < bd) for (const p of this.rows[k]) if (p) { best = p; bd = d; break; }
    }
    if (best) return best.color;
    for (const f of this.feeders) if (f.list.length) return f.list[0].color;
    return null;
  }

  // assegna nuovi colori ai passeggeri rimasti (stesso ordine di remaining())
  recolor(colors) {
    const list = this.remaining();
    list.forEach((p, i) => {
      p.color = colors[i];
      p.pulse = 0;
      p.pulseDelay = Math.min(i, 50) * 0.016;
      p.recolored = false;
    });
  }

  extents() {
    let minZ = Infinity, halfW = 0;
    for (const p of this.ring.pts) { minZ = Math.min(minZ, p.z); halfW = Math.max(halfW, Math.abs(p.x)); }
    for (const f of this.feeders) {
      const end = f.J.clone().addScaledVector(f.dir, f.length);
      minZ = Math.min(minZ, end.z);
      halfW = Math.max(halfW, Math.abs(end.x), Math.abs(f.J.x));
    }
    return { minZ, halfW };
  }
}
