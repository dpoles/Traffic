import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Nastro dei passeggeri: un anello che gira di continuo, alimentato da due rami.
//
//  - L'anello ruota a velocità costante. I passeggeri sono in "righe" di 2-6 colonne.
//  - In basso c'è il cancello: i passeggeri che ci passano davanti salgono sul
//    veicolo parcheggiato del loro colore (se c'è), gli altri fanno un altro giro.
//  - Quando qualcuno sale resta un vuoto che gira con l'anello. Il primo ramo
//    (sinistro, poi destro) che il vuoto incontra lo riempie col suo prossimo passeggero.
//  - I passeggeri sono disegnati con un'unica InstancedMesh (centinaia di persone, una sola draw call).
// ---------------------------------------------------------------------------

const ROW_GAP = 0.62; // distanza minima tra le righe lungo l'anello
const COL_GAP = 0.62; // distanza tra le colonne
const FEED_GAP = 0.62; // distanza tra le righe nei rami
const FEED_ROWS_MAX = 26; // righe massime per ramo
const MAX_P = 24; // perimetro massimo dell'anello
const MAX_ROW_GAP = 0.36; // oltre questa spaziatura l'anello sembrerebbe troppo rado
export const PERSON_SCALE = 2.2;
export const RING_SPEED = 2.1; // unità al secondo
const RING_HALF = 5.1; // semilarghezza della linea centrale dell'anello
const INJECT_LEAD = 0.35; // l'innesto parte poco prima che la riga passi davanti al ramo
const INJECT_TIME = 0.55; // durata del salto dal ramo all'anello (s)
const INJECT_STAGGER = 0.09; // ritardo tra un omino e il successivo
const GATE_WINDOW = 1.0; // tratto prima del cancello in cui si può salire

const laneWidth = (cols) => cols * COL_GAP + 0.56;
const FEED_COLS = 3; // gli omini nei rami stanno su più colonne che sull'anello
const minPerimeter = (cols) => 6.5 + 2.5 * cols;

// Dimensiona anello e rami in base al numero di passeggeri.
// share = quota di passeggeri che sta sull'anello all'inizio (il resto aspetta nei rami)
export function planRing(total, share = 0.4) {
  // 3 colonne di omini; l'anello occupa sempre tutta la larghezza, quanti omini ci stanno sopra all'inizio dipende dal livello
  const cols = 3;
  const ringTarget = Math.min(total, Math.max(Math.round(total * share), 40));
  return { cols, ringTarget };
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
  // palette: array di THREE.Color, uno per colore di gioco
  constructor(scene, personGeo, palette, gateZ) {
    this.scene = scene;
    this.personGeo = personGeo;
    this.palette = palette;
    this.gateZ = gateZ;
    this.colors = { wall: 0xffffff, border: 0xffffff, floor: 0x666880 }; // sostituibili dal tema prima di build()
    this.objects = [];
    this.people = [];
    this.rows = [];
    this.feeders = [];
    this.theta = 0;
    this.inst = null;
    this.hatInst = null;
    this.spInst = {};
    this.acc = { hat: null, specials: new Map(), geos: {} }; // accessori (cappello di tutti, passeggeri speciali): impostati prima di build()
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
  }

  // ---- costruzione -------------------------------------------------------
  build(colors, share = 0.4) {
    this.dispose();
    const T = colors.length;
    const { cols, ringTarget } = planRing(T, share);
    let P = 0, N = 0;
    this.cols = cols;
    this.laneW = laneWidth(cols);
    this.fcols = FEED_COLS;
    this.feedW = laneWidth(FEED_COLS);

    // curva a "cuore": due lobi in alto (da cui partono i rami), incavo al centro e punta
    // in basso sul cancello. Spline chiusa, scalata al perimetro P; il giro parte dal
    // cancello e va verso sinistra.
    // anello come nel gioco originale: arco in alto sopra un'isola a punta (picca), fascia larga in
    // basso con il cancello al centro; i rami (più larghi) entrano dalle due spalle
    const half = [[0, 0], [-1.2, 0.02], [-2.1, 0.22], [-2.8, 0.75], [-3.0, 1.55], [-3.5, 2.55], [-2.85, 3.1], [-1.75, 3.45], [-0.8, 3.9], [0, 4.1]];
    const RY = 1.22; // la forma si allunga un po' in verticale: l'isola centrale resta grande anche con la corsia più larga
    const base = half.map(([x, y]) => [x, y * RY]);
    for (let i = half.length - 2; i >= 1; i--) base.push([-half[i][0], half[i][1] * RY]);
    const curve = new THREE.CatmullRomCurve3(base.map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'centripetal');
    const spaced = curve.getSpacedPoints(720);
    let L0 = 0;
    for (let i = 1; i < spaced.length; i++) L0 += spaced[i].distanceTo(spaced[i - 1]);
    P = L0;
    N = Math.max(8, Math.floor(P / ROW_GAP));
    this.N = N;
    const fill = Math.min(T, N * cols, ringTarget);
    const pts = spaced.map((q) => new THREE.Vector3(q.x, 0, this.gateZ - q.y));
    pts[pts.length - 1].copy(pts[0]);
    const lens = [0];
    for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + pts[i].distanceTo(pts[i - 1]));
    this.ring = { pts, lens };
    this.P = lens[lens.length - 1];
    this.delta = this.P / N;
    // i rami entrano dalle spalle (prima il sinistro, poi il destro)
    const near = (tx, tz) => {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const d = Math.hypot(pts[i].x - tx, pts[i].z - tz);
        if (d < bd) { bd = d; bi = i; }
      }
      return bi;
    };
    const iA = near(-3.4, this.gateZ - 2.55 * RY), iB = near(3.4, this.gateZ - 2.55 * RY);
    this.sA = lens[iA];
    this.sB = lens[iB];
    this.theta = 0;

    // passeggeri (un'istanza ciascuno)
    this.inst = new THREE.InstancedMesh(this.personGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, vertexColors: true }), T);
    this.inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.inst.castShadow = true;
    this.inst.frustumCulled = false;
    this.scene.add(this.inst);
    this.objects.push(this.inst);
    this.people = colors.map((color, id) => {
      this.inst.setColorAt(id, this.palette[color]);
      return { id, color, pos: new THREE.Vector3(), scale: 1, hidden: false, where: 'ring', pulse: undefined };
    });
    this.inst.instanceColor.needsUpdate = true;

    // cappello indossato da tutti (istanze bianche: i colori sono nella geometria) e cimieri dei passeggeri speciali
    const accMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, vertexColors: true });
    this.hatInst = new THREE.InstancedMesh(this.acc.hat || this.personGeo, accMat, T);
    this.hatInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.hatInst.frustumCulled = false;
    this.hatInst.visible = !!this.acc.hat;
    this.scene.add(this.hatInst);
    this.objects.push(this.hatInst);
    this.spInst = {};
    const byType = {};
    for (const [id, type] of this.acc.specials) if (id < T && this.acc.geos[type]) { (byType[type] ||= []).push(id); this.people[id].special = type; }
    for (const [type, ids] of Object.entries(byType)) {
      const im = new THREE.InstancedMesh(this.acc.geos[type], accMat, ids.length);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      this.scene.add(im);
      this.objects.push(im);
      this.spInst[type] = { im, ids };
    }

    // i primi riempiono l'anello (nell'ordine in cui arriveranno al cancello),
    // poi il ramo sinistro e infine il destro
    this.rows = Array.from({ length: N }, () => new Array(cols).fill(null));
    this.passedA = new Array(N).fill(false);
    const ringCount = fill;
    let idx = 0;
    for (let k = N - 1; k >= 0 && idx < ringCount; k--) {
      for (let c = 0; c < cols && idx < ringCount; c++) {
        const p = this.people[idx++];
        p.where = 'ring'; p.ringRow = k; p.ringCol = c;
        this.rows[k][c] = p;
      }
    }
    const rest = this.people.slice(ringCount);
    const nA = Math.ceil(rest.length / 2);
    this.feeders = [
      this._makeFeeder('L', this.sA, rest.slice(0, nA)),
      this._makeFeeder('R', this.sB, rest.slice(nA)),
    ];
    this._drawTracks();
    this.update(0, { play: false });
  }

  _makeFeeder(name, sJ, list) {
    const J = this._ringAt(sJ, new THREE.Vector3());
    const inward = -Math.sign(J.x);
    const rowsF = Math.ceil(list.length / this.fcols);
    // la coda si ferma fuori dall'anello: gli omini non si sovrappongono a chi gira
    const front = this.feedW / 2 + 0.1;
    // i rami escono dallo schermo in alto: la coda continua oltre il bordo
    const length = Math.max(front + rowsF * FEED_GAP + 1.0, 14);
    // percorso curvo: sale dal lobo e si piega verso il centro
    const STEP = 0.1;
    const path = [J.clone()];
    const cur = J.clone();
    for (let u = 0; u < length; u += STEP) {
      const th = Math.min(0.4, -0.3 + 0.2 * u);
      cur.x += inward * Math.sin(th) * STEP;
      cur.z -= Math.cos(th) * STEP;
      path.push(cur.clone());
    }
    // lato: la colonna c del ramo deve stare dallo stesso lato della colonna c dell'anello
    const a = this._ringAt(sJ - 0.05, new THREE.Vector3()), b = this._ringAt(sJ + 0.05, new THREE.Vector3());
    const nrm = new THREE.Vector3(-(b.z - a.z), 0, b.x - a.x);
    const side = Math.sign(1 * nrm.x) || 1; // perpendicolare iniziale del ramo = +x
    list.forEach((p, i) => {
      p.where = 'feeder';
      p.feeder = name;
      p.origRow = Math.floor(i / this.fcols);
      p.col = i % this.fcols;
      p.sf = front + p.origRow * FEED_GAP;
    });
    return { name, sJ, J, path, step: STEP, length, list, front, side };
  }

  // punto del ramo a distanza `sf` dalla giunzione, spostato lateralmente di `off`
  _feedAt(f, sf, off, out) {
    const n = f.path.length - 1;
    const u = Math.min(Math.max(sf, 0) / f.step, n - 1e-6);
    const i = Math.floor(u), t = u - i;
    const a = f.path[i], b = f.path[Math.min(i + 1, n)];
    const tx = b.x - a.x, tz = b.z - a.z;
    const l = Math.hypot(tx, tz) || 1;
    out.set(a.x + tx * t + (-tz / l) * off, 0, a.z + tz * t + (tx / l) * off);
    return out;
  }

  _feederTarget(f, p) {
    return f.front + (p.origRow - f.list[0].origRow) * FEED_GAP;
  }

  _drawTracks() {
    const w = this.laneW;
    const add = (pts, width, color, y) => {
      const m = new THREE.Mesh(ribbonGeometry(pts, width), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
      m.position.y = y;
      m.receiveShadow = true;
      this.scene.add(m);
      this.objects.push(m);
    };
    const ringPts = this.ring.pts.filter((_, i) => i % 3 === 0);
    ringPts.push(this.ring.pts[0].clone());
    const feedPts = (f) => f.path.filter((_, i) => i % 4 === 0);
    add(ringPts, w + 0.34, this.colors.border, 0.01);
    for (const f of this.feeders) add(feedPts(f), this.feedW + 0.34, this.colors.border, 0.012);
    add(ringPts, w, this.colors.floor, 0.02);
    for (const f of this.feeders) add(feedPts(f), this.feedW, this.colors.floor, 0.022);
    this._drawWalls();
    // linea del cancello
    const gate = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.3, 0.14).rotateX(-Math.PI / 2), mkMat(0xffc933));
    gate.position.set(0, 0.03, this.gateZ);
    this.scene.add(gate);
    this.objects.push(gate);
  }

  // bordi in rilievo (bianchi, in 3D) lungo anello e rami, aperti dove i rami entrano e al cancello
  _drawWalls() {
    const w = this.laneW;
    const T = 0.38, H = 0.6;
    const off = w / 2 + T / 2 - 0.02;
    const offF = this.feedW / 2 + T / 2 - 0.02;
    const runs = [];
    const split = (pts, keep) => {
      let cur = [];
      for (const p of pts) {
        if (keep(p)) cur.push(p);
        else { if (cur.length > 1) runs.push(cur); cur = []; }
      }
      if (cur.length > 1) runs.push(cur);
    };
    const inArm = (p) => {
      for (const f of this.feeders) {
        let bi = 0, bd = Infinity;
        for (let i = 0; i < f.path.length; i += 2) {
          const d = Math.hypot(f.path[i].x - p.x, f.path[i].z - p.z);
          if (d < bd) { bd = d; bi = i; }
        }
        const a = f.path[bi], b = f.path[Math.min(bi + 1, f.path.length - 1)];
        const tx = b.x - a.x, tz = b.z - a.z;
        const l = Math.hypot(tx, tz) || 1;
        const rx = p.x - a.x, rz = p.z - a.z;
        const along = (rx * tx + rz * tz) / l + bi * f.step;
        const lat = Math.abs((rx * -tz + rz * tx) / l);
        if (along > -0.4 && lat < this.feedW / 2 - 0.25) return true;
      }
      return false;
    };
    // anello
    const rp = this.ring.pts;
    for (const sign of [1, -1]) {
      const pts = [];
      for (let i = 0; i < rp.length - 1; i += 2) {
        const a = rp[i], b = rp[(i + 2) % (rp.length - 1)];
        const tx = b.x - a.x, tz = b.z - a.z;
        const l = Math.hypot(tx, tz) || 1;
        pts.push(new THREE.Vector3(a.x + (-tz / l) * off * sign, 0, a.z + (tx / l) * off * sign));
      }
      // il giro parte dal cancello (in basso): per non spezzare il bordo lo si fa ripartire da metà
      const half = pts.length >> 1;
      const ordered = pts.slice(half).concat(pts.slice(0, half + 1));
      split(ordered, (p) => !inArm(p) && !(p.z > this.gateZ + 0.2 && Math.abs(p.x) < 1.5));
    }
    // rami
    const dist2ring = (p) => {
      let m = Infinity;
      for (let i = 0; i < rp.length; i += 4) m = Math.min(m, Math.hypot(rp[i].x - p.x, rp[i].z - p.z));
      return m;
    };
    for (const f of this.feeders) {
      for (const sign of [1, -1]) {
        const pts = [];
        for (let a = 0; a <= f.length; a += 0.25) pts.push(this._feedAt(f, a, offF * sign, new THREE.Vector3()));
        split(pts, (p) => dist2ring(p) > w / 2 + 0.1);
      }
    }
    const mat = new THREE.MeshStandardMaterial({ color: this.colors.wall, roughness: 0.45, side: THREE.DoubleSide });
    for (const run of runs) {
      const pos = [], idx = [];
      const n = run.length;
      for (let i = 0; i < n; i++) {
        const a = run[Math.max(i - 1, 0)], b = run[Math.min(i + 1, n - 1)];
        const tx = b.x - a.x, tz = b.z - a.z;
        const l = Math.hypot(tx, tz) || 1;
        const nx = -tz / l, nz = tx / l;
        const p = run[i], hw = T / 2;
        // profilo: base sx, spalla sx, cima, spalla dx, base dx
        const prof = [[-hw, 0], [-hw, H * 0.8], [-hw * 0.55, H], [hw * 0.55, H], [hw, H * 0.8], [hw, 0]];
        for (const [o, y] of prof) pos.push(p.x + nx * o, y, p.z + nz * o);
      }
      for (let i = 0; i < n - 1; i++) {
        for (let k = 0; k < 5; k++) {
          const a = i * 6 + k, b = (i + 1) * 6 + k;
          idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.castShadow = false;
      m.receiveShadow = false;
      this.scene.add(m);
      this.objects.push(m);
    }
  }

  dispose() {
    for (const o of this.objects) {
      this.scene.remove(o);
      if (o.geometry && o.geometry !== this.personGeo && o !== this.hatInst && !Object.values(this.spInst).some((x) => x.im === o)) o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose();
    }
    this.objects = [];
    this.people = [];
    this.rows = [];
    this.feeders = [];
    this.inst = null;
  }

  // ---- geometria -----------------------------------------------------------
  _ringAt(s, out) {
    const { pts, lens } = this.ring;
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
        if (sNow < sPrev) this.passedA[k] = false; // nuovo giro: ripassa dal cancello
        for (const f of this.feeders) {
          if (this._crossed(sPrev, sNow, f.sJ - INJECT_LEAD)) {
            // il ramo destro riempie solo le righe che hanno già incontrato il sinistro in questo giro
            if (f.name === 'L') this.passedA[k] = true;
            else if (!this.passedA[k]) continue;
            this._inject(k, f);
          }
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
    this.commit();
  }

  _inject(k, f) {
    let n = 0;
    for (let c = 0; c < this.cols; c++) {
      if (this.rows[k][c] || !f.list.length) continue;
      const p = f.list.shift();
      p.where = 'ring';
      p.ringRow = k;
      p.ringCol = c;
      // salta uno alla volta dal ramo all'anello
      p.tween = { t: -(n++) * INJECT_STAGGER / INJECT_TIME, from: p.pos.clone() };
      this.rows[k][c] = p;
    }
    // la coda avanza solo quando chi salta ha lasciato il suo posto
    if (n) f.hold = Math.max(f.hold || 0, (n - 1) * INJECT_STAGGER + 0.2);
  }

  _place(dt) {
    const a = this._tmpA, b = this._tmpB;
    const ease = (t) => t * t * (3 - 2 * t);
    // anello
    for (let k = 0; k < this.N; k++) {
      const row = this.rows[k];
      let any = false;
      for (let c = 0; c < this.cols; c++) if (row[c]) { any = true; break; }
      if (!any) continue;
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
          p.tween.t += dt / INJECT_TIME;
          const u = Math.min(1, Math.max(0, p.tween.t));
          const e = ease(u);
          p.pos.set(p.tween.from.x + (x - p.tween.from.x) * e, Math.sin(Math.PI * u) * 0.55, p.tween.from.z + (z - p.tween.from.z) * e);
          p.scale = 1 + Math.sin(Math.PI * u) * 0.12;
          if (p.tween.t >= 1) { p.tween = null; p.scale = 1; }
        } else {
          p.pos.set(x, 0, z);
        }
        this._pulse(p, dt);
      }
    }
    // rami
    const k = dt >= 1 ? 1 : 1 - Math.exp(-dt * 9);
    for (const f of this.feeders) {
      if (f.hold > 0) f.hold -= dt;
      for (const p of f.list) {
        if (!(f.hold > 0)) p.sf += (this._feederTarget(f, p) - p.sf) * k;
        const off = (p.col - (this.fcols - 1) / 2) * COL_GAP * f.side;
        this._feedAt(f, p.sf, off, p.pos);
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
      p.scale = 1 + s * 0.55;
      p.pos.y += s * 0.35;
      if (!p.recolored) {
        p.recolored = true;
        this.inst.setColorAt(p.id, this.palette[p.color]);
        this.inst.instanceColor.needsUpdate = true;
      }
    } else if (u >= 0.4) {
      p.scale = 1;
      p.pulse = undefined;
    }
  }

  // scrive le matrici delle istanze (posizione + scala di ogni passeggero)
  commit() {
    const arr = this.inst.instanceMatrix.array;
    for (let i = 0; i < this.people.length; i++) {
      const p = this.people[i];
      const s = p.hidden ? 0 : p.scale * PERSON_SCALE * (p.special ? 1.3 : 1);
      const o = i * 16;
      arr[o] = s; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = s; arr[o + 11] = 0;
      arr[o + 12] = p.pos.x; arr[o + 13] = p.pos.y; arr[o + 14] = p.pos.z; arr[o + 15] = 1;
    }
    this.inst.instanceMatrix.needsUpdate = true;
    if (this.hatInst.visible) {
      // il cappello segue il passeggero (chi ha un cimiero speciale non lo porta)
      const h = this.hatInst.instanceMatrix.array;
      h.set(arr);
      for (let i = 0; i < this.people.length; i++) if (this.people[i].special) h.fill(0, i * 16, i * 16 + 16);
      this.hatInst.instanceMatrix.needsUpdate = true;
    }
    for (const { im, ids } of Object.values(this.spInst)) {
      const a = im.instanceMatrix.array;
      ids.forEach((id, k) => a.set(arr.subarray(id * 16, id * 16 + 16), k * 16));
      im.instanceMatrix.needsUpdate = true;
    }
  }

  // cambia il cappello di tutti i passeggeri (null = nessuno)
  setHat(geo) {
    this.acc.hat = geo;
    if (!this.hatInst) return;
    if (geo) this.hatInst.geometry = geo;
    this.hatInst.visible = !!geo;
  }

  // il passeggero è salito: non va più disegnato
  hide(p) {
    p.hidden = true;
  }

  // toglie un passeggero dal nastro (colpito dalla torretta): libera il posto sull'anello o nel ramo
  remove(p) {
    if (p.hidden) return;
    if (p.where === 'ring') {
      const row = this.rows[p.ringRow];
      if (row && row[p.ringCol] === p) row[p.ringCol] = null;
    } else if (p.where === 'feeder') {
      const f = this.feeders.find((q) => q.name === p.feeder);
      const i = f ? f.list.indexOf(p) : -1;
      if (i >= 0) {
        f.list.splice(i, 1);
        // la coda si richiude: ricalcola righe e colonne
        f.list.forEach((q, j) => { q.origRow = Math.floor(j / this.fcols); q.col = j % this.fcols; });
      }
    }
    p.hidden = true;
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
      p.pulseDelay = Math.min(i, 60) * 0.012;
      p.recolored = false;
    });
  }

  // ingombro: `minZ` è la cima dei rami, `ringTopZ` la cima dell'anello
  extents() {
    let ringTopZ = Infinity, halfW = 0, lobeZ = this.gateZ;
    for (const p of this.ring.pts) {
      ringTopZ = Math.min(ringTopZ, p.z);
      halfW = Math.max(halfW, Math.abs(p.x));
    }
    if (this.feeders.length) lobeZ = this.feeders[0].J.z;
    let minZ = ringTopZ;
    for (const f of this.feeders) {
      const end = f.path[f.path.length - 1];
      minZ = Math.min(minZ, end.z);
      halfW = Math.max(halfW, Math.abs(f.J.x));
    }
    return { minZ, ringTopZ, lobeZ, halfW: halfW + this.feedW / 2 };
  }
}
