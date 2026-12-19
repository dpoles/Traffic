// Logica pura (nessuna dipendenza da three.js): colori, veicoli, generazione livelli.

import { RING_CAP, boardStep } from './ringmodel.js';
import { playPlan, planSeconds, measureFast } from './ringsim.js';

export const COLORS = [
  { name: 'rosso', hex: 0xe5383b },
  { name: 'blu', hex: 0x3a86ff },
  { name: 'verde', hex: 0x2fc441 },
  { name: 'giallo', hex: 0xffc914 },
  { name: 'arancio', hex: 0xff8a1f },
  { name: 'viola', hex: 0x9b51ff },
  { name: 'rosa', hex: 0xff5fb4 },
  { name: 'marrone', hex: 0x8d5a2e },
  { name: 'turchese', hex: 0x12c8c0 },
];

// len = celle occupate sulla griglia. La capienza (cap) varia da veicolo a veicolo
// e cresce col livello (vedi capacityFor).
export const VEHICLE_TYPES = {
  car: { len: 2 }, // auto (berlina, utilitaria, sportiva)
  van: { len: 3 }, // furgone
  coach: { len: 4 }, // corriera (dal livello 6): molto capiente
  truck: { len: 4 }, // camion con cassone (dal livello 10): il più capiente
};

// Colore speciale dei veicoli "jolly": caricano passeggeri di qualunque colore
export const WILD = -1;

// Capienza: a pieno regime le auto portano 12-16 passeggeri e i bus 26-34 (nel gioco originale
// i contatori arrivano a quasi 40); nei primi livelli molti meno.
export function capacityFor(type, capMul, rnd) {
  switch (type) {
    case 'truck': return 2 * Math.round(11 * capMul) + 4 * Math.floor(rnd() * 3);
    case 'coach': return 2 * Math.round(9 * capMul) + 4 * Math.floor(rnd() * 3);
    case 'van': return 2 * Math.round(8 * capMul) + 4 * Math.floor(rnd() * 3);
    default: return 2 * Math.round(4 * capMul) + 2 * Math.floor(rnd() * 3);
  }
}

export const SLOT_COUNT = 5;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Curva di difficoltà: cresce a lungo (griglia, veicoli, colori, capienze, veicoli che si bloccano a
// vicenda, slot necessari alla soluzione) e poi continua a salire piano. Ogni 5 livelli c'è un livello "duro".
export function levelConfig(n) {
  const k = n - 1;
  const hard = n > 1 && n % 5 === 0;
  const kk = k + (hard ? 2 : 0); // i livelli duri pesano come due livelli più avanti
  const lin = (a, b, k0, k1) => a + (b - a) * Math.min(1, Math.max(0, (kk - k0) / (k1 - k0)));
  const cfg = {
    // griglia al massimo 9×9: i veicoli restano grandi come nel gioco originale e riempiono la larghezza dello schermo
    cols: Math.min(9, 5 + Math.floor(kk / 4)),
    rows: Math.min(9, 6 + Math.floor(kk / 4)),
    vehicles: Math.min(36, 8 + Math.round(kk * 2.4)),
    colors: Math.min(COLORS.length, 3 + Math.floor(kk / 2)),
    vanRatio: Math.min(0.4, 0.2 + kk * 0.02),
    // veicoli jolly (dal livello 8): raccolgono i passeggeri di qualunque colore
    wildCount: kk >= 7 ? Math.min(3, 1 + Math.floor((kk - 7) / 14)) : 0,
    coachRatio: kk >= 5 ? lin(0.04, 0.2, 5, 60) : 0,
    truckRatio: kk >= 9 ? lin(0.03, 0.18, 9, 70) : 0,
    capMul: Math.min(1.7, 0.8 + kk * 0.03),
    // probabilità che un veicolo inserito debba bloccarne un altro: catene di dipendenze più lunghe
    blockBias: lin(0, 0.97, 3, 60),
    // probabilità che il nuovo veicolo chiuda l'uscita di veicoli che ora sono liberi (e che ne chiuda due): pochi veicoli liberi all'inizio
    closeBias: lin(0, 1, 4, 24),
    closeDeep: lin(0, 0.8, 8, 36),
    // ostacoli fissi (coni, barili, casse, barriere) che occupano una cella per sempre: dal livello 5
    obstacles: kk >= 4 ? Math.min(8, 1 + Math.floor((kk - 4) / 5)) : 0,
    // veicoli speciali: la polizia salta il traffico (dal livello ~7), la ruspa spazza via gli ostacoli (dal ~10)
    policeCount: kk >= 6 ? (kk >= 24 ? 2 : 1) : 0,
    plowCount: kk >= 9 ? 1 : 0,
    // quanto spesso il nastro mette sull'anello passeggeri che ancora non si possono servire (vedi designRingBelt)
    trap: lin(0, 1, 3, 36),
    // fasce di colore per profondità dei veicoli (1 = nessuna) e quota di colori "fuori fascia"
    bands: kk >= 20 ? 4 : kk >= 9 ? 3 : kk >= 4 ? 2 : 1,
    bandMix: Math.max(0, 0.4 - kk * 0.02),
    // passeggeri "utili" che il nastro tiene sempre in circolo per i veicoli parcheggiati: ai livelli alti l'anello è quasi tutto zavorra
    reserve: Math.round(lin(30, 10, 0, 44)),
    hard,
  };
  return cfg;
}

// difficoltà "percepita" del livello: cresce con il numero del livello, i livelli ogni 5 pesano di più
export const DIFF_NAMES = ['Facile', 'Medio', 'Difficile', 'Molto difficile', 'Estremo'];
// soglie (sul numero di livello "pesato") per passare alla fascia successiva: 4 → Medio, 12 → Difficile, 24 → Molto difficile, 38 → Estremo
const DIFF_STEPS = [4, 12, 24, 38];
export function difficultyOf(n) {
  const hard = n > 1 && n % 5 === 0;
  const v = n - 1 + (hard ? 3 : 0);
  const stars = 1 + DIFF_STEPS.filter((t) => v >= t).length;
  return {
    stars,
    name: DIFF_NAMES[stars - 1],
    hard,
    mult: Math.round((1 + 0.35 * (stars - 1) + (hard ? 0.25 : 0)) * 100) / 100,
  };
}

export function vehicleCells(v) {
  const cells = [];
  for (let i = 0; i < v.len; i++) cells.push([v.x + (v.horiz ? i : 0), v.y + (v.horiz ? 0 : i)]);
  return cells;
}

export function vehicleDir(v) {
  return v.horiz ? [v.dir, 0] : [0, v.dir];
}

// celle che il veicolo deve attraversare per uscire dalla griglia
export function pathCells(v, cols, rows) {
  const cells = vehicleCells(v);
  const [dx, dy] = vehicleDir(v);
  const head = v.dir > 0 ? cells[cells.length - 1] : cells[0];
  const out = [];
  let x = head[0] + dx;
  let y = head[1] + dy;
  while (x >= 0 && y >= 0 && x < cols && y < rows) {
    out.push([x, y]);
    x += dx;
    y += dy;
  }
  return out;
}

// id usato nella mappa di occupazione per le celle degli ostacoli fissi
export const OBSTACLE_ID = -2;
export const OBSTACLE_KINDS = ['cone', 'barrel', 'crate', 'barrier'];

export function buildOccupancy(vehicles, obstacles = []) {
  const occ = new Map();
  for (const v of vehicles) for (const [x, y] of vehicleCells(v)) occ.set(x + ',' + y, v.id);
  for (const o of obstacles) occ.set(o.x + ',' + o.y, OBSTACLE_ID);
  return occ;
}

export function isPathClear(v, occ, cols, rows) {
  for (const [x, y] of pathCells(v, cols, rows)) if (occ.has(x + ',' + y)) return false;
  return true;
}

// veicoli che si possono toccare ora (stessa regola del gioco: la polizia salta i veicoli, la ruspa spazza gli ostacoli)
export function freeVehicles(left, obs, cols, rows) {
  const occ = buildOccupancy(left, obs);
  const occV = obs.length ? buildOccupancy(left) : occ;
  const occO = obs.length ? buildOccupancy([], obs) : null;
  return left.filter((v) => {
    if (isPathClear(v, occ, cols, rows)) return true;
    if (v.special === 'plow') return isPathClear(v, occV, cols, rows);
    if (v.special === 'police') return occO ? isPathClear(v, occO, cols, rows) : true;
    return false;
  });
}

// Progetta il nastro con le regole REALI (anello da RING_CAP posti che si riempie dai rami, vedi ringmodel.js) in modo che
// la soluzione di progetto (`order`) vinca sicuramente. Restituisce l'ordine di entrata dei passeggeri (i primi riempiono l'anello)
// oppure null se per questa strategia non si trova una soluzione.
//  - trap (0..1): quanto spesso si mettono sull'anello, prima del necessario, i passeggeri di veicoli ancora BLOCCATI in griglia
//    (colori che nessun veicolo libero può caricare): chi gioca vede sull'anello colori che non può servire e deve capire quali
//    veicoli parcheggiare per liberare quelli giusti. Con trap=0 il nastro è "comodo": arrivano solo i colori che servono.
//  - opts.parked / opts.ringStart: stato di partenza (per Mescola): veicoli già parcheggiati e passeggeri già sull'anello.
export function designRingBelt(order, cols, rows, obstacles, slots, rnd, opts = {}) {
  const trap = opts.trap ?? 0;
  const parkedInit = opts.parked || [];
  const pool = {};
  const need = {};
  let wildSeats = 0;
  const palette = new Set();
  for (const e of parkedInit) {
    if (e.wild) wildSeats += e.left;
    else { pool[e.color] = (pool[e.color] || 0) + e.left; need[e.color] = (need[e.color] || 0) + e.left; palette.add(e.color); }
  }
  for (const v of order) {
    if (v.wild) wildSeats += v.cap;
    else { pool[v.color] = (pool[v.color] || 0) + v.cap; need[v.color] = (need[v.color] || 0) + v.cap; palette.add(v.color); }
  }
  const pal = [...palette];
  if (!pal.length) return wildSeats ? null : [];
  for (let i = 0; i < wildSeats; i++) { const c = pal[Math.floor(rnd() * pal.length)]; pool[c]++; }
  const leftPool = { ...pool };
  let leftTotal = Object.values(leftPool).reduce((a, b) => a + b, 0);
  const s = { ring: {}, ringTotal: 0, avail: { ...pool }, need, parked: parkedInit.map((e) => ({ color: e.color, wild: !!e.wild, left: e.left })), slots };
  const belt = [];
  const total = leftTotal;
  const ringStart = Math.min(opts.ringStart ?? RING_CAP, RING_CAP);
  let i = 0;
  let freeColors = new Set();
  let blockedSeats = {};
  let freeSeats = {};
  const K = opts.reserve ?? 3;
  const refreshFree = () => {
    const left = order.slice(i);
    const free = new Set(freeVehicles(left, obstacles, cols, rows));
    freeColors = new Set();
    blockedSeats = {};
    freeSeats = {};
    for (const v of left) {
      if (v.wild) continue;
      if (free.has(v)) { freeColors.add(v.color); freeSeats[v.color] = (freeSeats[v.color] || 0) + v.cap; }
      else blockedSeats[v.color] = (blockedSeats[v.color] || 0) + v.cap;
    }
    for (const e of s.parked) if (!e.wild) freeColors.add(e.color);
  };
  const pickWeighted = (cands) => {
    let t = 0;
    for (const [, w] of cands) t += w;
    let r = rnd() * t;
    for (const [c, w] of cands) { r -= w; if (r <= 0) return c; }
    return cands[cands.length - 1][0];
  };
  const inject = (c) => {
    belt.push(c);
    s.ring[c] = (s.ring[c] || 0) + 1;
    s.ringTotal++;
    leftPool[c]--;
    leftTotal--;
  };
  const choose = () => {
    // passeggeri che servono ai veicoli già parcheggiati e non ancora sull'anello
    const seats = {};
    let wildLeft = 0;
    let carriers = 0;
    for (const e of s.parked) {
      if (e.wild) wildLeft += e.left;
      else { seats[e.color] = (seats[e.color] || 0) + e.left; carriers += Math.min(e.left, s.ring[e.color] || 0); }
    }
    const needed = [];
    for (const c in seats) {
      const u = seats[c] - (s.ring[c] || 0);
      if (u > 0 && leftPool[c] > 0) needed.push([+c, u]);
    }
    if (wildLeft > 0) {
      for (const c of pal) {
        const surplus = (s.avail[c] || 0) - (s.need[c] || 0) - (s.ring[c] || 0);
        if (surplus > 0 && leftPool[c] > 0) needed.push([c, Math.min(surplus, wildLeft)]);
      }
    }
    const initial = s.parked.length === 0 && s.ringTotal < RING_CAP && belt.length < RING_CAP;
    const flowOK = initial || carriers >= K;
    // 1) passeggeri "trappola": colori di veicoli ancora BLOCCATI in griglia (nessun veicolo libero li può caricare):
    //    riempiono l'anello senza poter salire finché non si libera la strada giusta
    if (trap > 0 && flowOK && rnd() < trap) {
      const dead = [];
      for (const c of pal) {
        if (leftPool[c] <= 0) continue;
        const score = (blockedSeats[c] || 0) - (s.ring[c] || 0);
        if (score <= 0) continue;
        dead.push([c, score * (freeSeats[c] ? 1 : 5)]);
      }
      if (dead.length) return pickWeighted(dead);
    }
    // 2) chi serve ai veicoli parcheggiati
    if (needed.length) return pickWeighted(needed);
    // 3) altrimenti i colori che servono ai veicoli liberi e, in ultimo, qualunque colore rimasto
    const soon = [];
    for (const c of pal) if (leftPool[c] > 0 && (freeSeats[c] || 0) - (s.ring[c] || 0) > 0) soon.push([c, freeSeats[c] - (s.ring[c] || 0)]);
    if (soon.length) return pickWeighted(soon);
    const any = pal.filter((c) => leftPool[c] > 0);
    return any[Math.floor(rnd() * any.length)];
  };
  const settleDesign = (limit) => {
    for (let guard = 0; guard < 100000; guard++) {
      const m = boardStep(s);
      let inj = 0;
      while (s.ringTotal < Math.min(limit, RING_CAP) && leftTotal > 0) { inject(choose()); inj++; }
      limit = RING_CAP;
      if (!m && !inj) break;
    }
  };
  refreshFree();
  settleDesign(ringStart);
  while (i < order.length) {
    if (s.parked.length >= slots) return null;
    const v = order[i++];
    s.parked.push({ color: v.wild ? -1 : v.color, wild: !!v.wild, left: v.cap });
    refreshFree();
    settleDesign(RING_CAP);
  }
  boardStep(s);
  return leftTotal === 0 && s.ringTotal === 0 && s.parked.length === 0 && belt.length === total ? belt : null;
}


// Un ordine di uscita valido per i veicoli rimasti (scelta casuale tra quelli liberi).
export function computeRemovalOrder(vehicles, cols, rows, rnd = Math.random, obstacles = []) {
  const left = vehicles.slice();
  let obs = obstacles.slice();
  const order = [];
  while (left.length) {
    const occ = buildOccupancy(left, obs);
    // la ruspa può passare sopra agli ostacoli (e li spazza via), ma non sopra ai veicoli
    const vOcc = obs.length ? buildOccupancy(left) : occ;
    const free = left.filter((v) => isPathClear(v, v.special === 'plow' ? vOcc : occ, cols, rows));
    if (!free.length) return null;
    const v = free[Math.floor(rnd() * free.length)];
    order.push(v);
    left.splice(left.indexOf(v), 1);
    if (v.special === 'plow') {
      const gone = new Set(pathCells(v, cols, rows).map(([x, y]) => x + ',' + y));
      obs = obs.filter((o) => !gone.has(o.x + ',' + o.y));
    }
  }
  return order;
}

export function rearrange(vehicles, cols, rows, belt, parkedRemaining, rnd = Math.random, obstacles = []) {
  // priorità = posizione nel nastro del primo passeggero che servirà a quel veicolo
  const occurrences = {};
  belt.forEach((c, i) => (occurrences[c] = occurrences[c] || []).push(i));
  const used = {};
  const prio = new Map();
  const byCap = vehicles.slice().sort((a, b) => b.cap - a.cap + (rnd() - 0.5) * 0.1);
  for (const v of byCap) {
    const off = (used[v.color] ?? (parkedRemaining[v.color] || 0));
    prio.set(v.id, (occurrences[v.color] || [])[off] ?? Infinity);
    used[v.color] = off + v.cap;
  }
  const removal = vehicles.slice().sort((a, b) => prio.get(a.id) - prio.get(b.id) || rnd() - 0.5);

  for (let attempt = 0; attempt < 900; attempt++) {
    // dopo i primi tentativi si rilassa l'ordine: qualche scambio casuale tra veicoli vicini;
    // se la griglia è molto piena, alla fine si prova con ordini completamente casuali
    const order = removal.slice();
    if (attempt >= 300) {
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
    }
    const swaps = attempt >= 300 ? 0 : attempt < 40 ? 0 : Math.min(order.length, Math.floor((attempt - 40) / 10) + 1);
    for (let i = 0; i < swaps; i++) {
      const j = Math.floor(rnd() * (order.length - 1));
      [order[j], order[j + 1]] = [order[j + 1], order[j]];
    }
    const insertion = order.reverse();
    const occ = buildOccupancy([], obstacles);
    const result = [];
    let ok = true;
    for (const v of insertion) {
      const cands = [];
      for (const horiz of [true, false]) {
        const w = horiz ? v.len : 1;
        const h = horiz ? 1 : v.len;
        for (let x = 0; x + w <= cols; x++) {
          for (let y = 0; y + h <= rows; y++) {
            for (const dir of [1, -1]) {
              const t = { ...v, x, y, horiz, dir };
              if (vehicleCells(t).some(([cx, cy]) => occ.has(cx + ',' + cy))) continue;
              if (!isPathClear(t, occ, cols, rows)) continue;
              // contatto con bordi e veicoli già posti: favorisce disposizioni compatte
              let contact = 0;
              for (const [cx, cy] of vehicleCells(t)) {
                for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                  const nx = cx + ax, ny = cy + ay;
                  if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || occ.has(nx + ',' + ny)) contact++;
                }
              }
              t.score = contact + rnd() * 3;
              cands.push(t);
            }
          }
        }
      }
      if (!cands.length) { ok = false; break; }
      cands.sort((a, b) => b.score - a.score);
      const t = cands[Math.floor(rnd() * Math.min(cands.length, 6))];
      result.push({ id: v.id, x: t.x, y: t.y, horiz: t.horiz, dir: t.dir });
      for (const [cx, cy] of vehicleCells(t)) occ.set(cx + ',' + cy, v.id);
    }
    if (ok) return result;
  }
  return null;
}

export function tryGenerate(n, seed) {
  const cfg = levelConfig(n);
  const rnd = mulberry32(seed);
  const { cols, rows } = cfg;
  const placed = []; // in ordine di inserimento: l'ultimo inserito è il primo a poter uscire
  const occ = new Map();

  // ostacoli fissi: occupano la cella per tutta la partita, quindi nessun veicolo può avere il percorso di uscita su di essi
  const obstacles = [];
  for (let i = 0, tries = 0; i < cfg.obstacles && tries < 200; tries++) {
    const x = Math.floor(rnd() * cols), y = Math.floor(rnd() * rows);
    if (occ.has(x + ',' + y)) continue;
    obstacles.push({ x, y, kind: OBSTACLE_KINDS[(i + Math.floor(rnd() * 4)) % OBSTACLE_KINDS.length] });
    occ.set(x + ',' + y, OBSTACLE_ID);
    i++;
  }
  // un ostacolo "da ruspa": i veicoli inseriti prima della ruspa possono avere l'uscita su di esso, perché la ruspa
  // (che esce prima di loro) lo spazza via. Per i veicoli inseriti dopo la ruspa resta un ostacolo normale.
  const gate = cfg.plowCount > 0 && obstacles.length ? obstacles[Math.floor(rnd() * obstacles.length)] : null;
  const gateKey = gate ? gate.x + ',' + gate.y : null;
  const obstacleKeys = new Set(obstacles.map((o) => o.x + ',' + o.y).filter((k) => k !== gateKey));
  const pocc = new Map(occ); // occupazione "per i percorsi": come occ, ma senza l'ostacolo da ruspa finché la ruspa non è inserita
  if (gate) pocc.delete(gateKey);
  let plowDone = !gate;
  const plowAt = 2 + Math.floor(rnd() * 4); // la ruspa entra presto: finché la griglia è vuota è facile darle un percorso sull'ostacolo
  const crossesGate = (v) => pathCells(v, cols, rows).some(([cx, cy]) => cx + ',' + cy === gateKey);
  let freeNow = []; // veicoli già inseriti che al momento hanno la strada libera: un nuovo veicolo che li chiude riduce le uscite
  const put = (v) => {
    placed.push(v);
    for (const [cx, cy] of vehicleCells(v)) { occ.set(cx + ',' + cy, v.id); pocc.set(cx + ',' + cy, v.id); }
    freeNow = placed.filter((o) => isPathClear(o, pocc, cols, rows));
  };
  // inserisce la ruspa: furgone con il percorso di uscita che attraversa l'ostacolo da ruspa
  const placePlow = () => {
    const cands = [];
    for (const horiz of [true, false]) {
      const len = VEHICLE_TYPES.van.len;
      const w = horiz ? len : 1, h = horiz ? 1 : len;
      for (let x = 0; x + w <= cols; x++) for (let y = 0; y + h <= rows; y++) for (const dir of [1, -1]) {
        const t = { id: placed.length, type: 'van', len, cap: 0, horiz, dir, x, y, color: 0, special: 'plow' };
        if (vehicleCells(t).some(([cx, cy]) => occ.has(cx + ',' + cy))) continue;
        if (!crossesGate(t) || !isPathClear(t, pocc, cols, rows)) continue;
        cands.push(t);
      }
    }
    if (!cands.length) return false;
    const t = cands[Math.floor(rnd() * cands.length)];
    t.cap = capacityFor('van', cfg.capMul, rnd);
    put(t);
    pocc.set(gateKey, OBSTACLE_ID); // d'ora in poi gli inserimenti non possono attraversarlo
    plowDone = true;
    return true;
  };

  for (let attempt = 0; attempt < 4000 && placed.length < cfg.vehicles; attempt++) {
    if (!plowDone && placed.length >= plowAt && !placePlow()) return null;
    const r = rnd();
    let type = 'car', acc = 0;
    for (const [t, q] of [['truck', cfg.truckRatio], ['coach', cfg.coachRatio], ['van', cfg.vanRatio]]) {
      acc += q;
      if (r < acc) { type = t; break; }
    }
    const { len } = VEHICLE_TYPES[type];
    const cap = capacityFor(type, cfg.capMul, rnd);
    const horiz = rnd() < 0.5;
    const dir = rnd() < 0.5 ? 1 : -1;
    const w = horiz ? len : 1;
    const h = horiz ? 1 : len;
    if (w > cols || h > rows) continue;
    const x = Math.floor(rnd() * (cols - w + 1));
    const y = Math.floor(rnd() * (rows - h + 1));
    const v = { id: placed.length, type, len, cap, horiz, dir, x, y, color: 0 };
    if (vehicleCells(v).some(([cx, cy]) => occ.has(cx + ',' + cy))) continue;
    // il veicolo deve poter uscire quando tutti quelli inseriti prima di lui sono ancora in griglia
    if (!isPathClear(v, pocc, cols, rows)) continue;
    // prima della ruspa, una parte dei veicoli ha l'uscita sull'ostacolo da ruspa: serve la ruspa per liberarli
    if (!plowDone && rnd() < 0.4 && !crossesGate(v)) continue;
    // più il livello è alto, più si preferiscono veicoli che bloccano l'uscita di altri già inseriti
    if (cfg.blockBias > 0 && placed.length > 3 && rnd() < cfg.blockBias) {
      const mine = new Set(vehicleCells(v).map(([cx, cy]) => cx + ',' + cy));
      const blocks = placed.some((o) => pathCells(o, cols, rows).some(([cx, cy]) => mine.has(cx + ',' + cy)));
      if (!blocks) continue;
    }
    // livelli alti: il nuovo veicolo deve chiudere l'uscita a veicoli che ora sono LIBERI (uno o due), così all'inizio
    // restano pochi veicoli da toccare e la sequenza giusta va trovata ragionando sulle dipendenze
    if (cfg.closeBias > 0 && placed.length > 3 && rnd() < cfg.closeBias) {
      const mine = new Set(vehicleCells(v).map(([cx, cy]) => cx + ',' + cy));
      const closed = freeNow.filter((o) => pathCells(o, cols, rows).some(([cx, cy]) => mine.has(cx + ',' + cy))).length;
      if (closed < (rnd() < cfg.closeDeep ? 2 : 1)) continue;
    }
    put(v);
  }
  if (!plowDone && !placePlow()) return null;

  // Riempimento dei vuoti: un veicolo "inserito per primo" (esce per ultimo) può avere la strada bloccata
  // da chiunque, purché nessun altro veicolo debba passare sopra di lui. Così la griglia diventa fitta.
  for (let attempt = 0; attempt < 3000 && placed.length < cfg.vehicles; attempt++) {
    const r = rnd();
    let type = 'car', acc = 0;
    for (const [t, q] of [['truck', cfg.truckRatio], ['coach', cfg.coachRatio], ['van', cfg.vanRatio]]) {
      acc += q;
      if (r < acc) { type = t; break; }
    }
    const { len } = VEHICLE_TYPES[type];
    const horiz = rnd() < 0.5;
    const w = horiz ? len : 1;
    const h = horiz ? 1 : len;
    if (w > cols || h > rows) continue;
    const v = { id: -1, type, len, cap: capacityFor(type, cfg.capMul, rnd), horiz, dir: rnd() < 0.5 ? 1 : -1, x: Math.floor(rnd() * (cols - w + 1)), y: Math.floor(rnd() * (rows - h + 1)), color: 0 };
    if (vehicleCells(v).some(([cx, cy]) => occ.has(cx + ',' + cy))) continue;
    const mine = new Set(vehicleCells(v).map(([cx, cy]) => cx + ',' + cy));
    if (placed.some((o) => pathCells(o, cols, rows).some(([cx, cy]) => mine.has(cx + ',' + cy)))) continue;
    if (pathCells(v, cols, rows).some(([cx, cy]) => obstacleKeys.has(cx + ',' + cy))) continue; // gli ostacoli non spariscono mai
    placed.unshift(v);
    for (const [cx, cy] of vehicleCells(v)) occ.set(cx + ',' + cy, -1);
  }
  placed.forEach((v, i) => (v.id = i));

  // Ordine di uscita garantito: inverso rispetto all'inserimento
  const order = placed.map((v) => v.id).reverse();

  // Veicoli jolly: qualunque veicolo tranne le moto
  const wildIds = new Set();
  if (placed.length >= 6) {
    const cand = placed.filter((v) => !v.special).map((v) => v.id);
    for (let i = 0; i < cfg.wildCount && cand.length; i++) wildIds.add(cand.splice(Math.floor(rnd() * cand.length), 1)[0]);
  }
  for (const v of placed) if (wildIds.has(v.id)) { v.wild = true; v.color = WILD; }

  // Veicoli speciali (solo su veicoli non jolly): non cambiano la soluzione di progetto, aggiungono solo opzioni
  const plain = placed.filter((v) => !v.wild);
  const pick = (type, n, tag) => {
    const c = plain.filter((v) => v.type === type && !v.special);
    for (let i = 0; i < n && c.length; i++) c.splice(Math.floor(rnd() * c.length), 1)[0].special = tag;
  };
  pick('car', cfg.policeCount, 'police');

  // Colori. Livelli bassi: distribuzione bilanciata a caso. Livelli alti: i colori seguono la "profondità" del veicolo
  // (quante mosse servono prima che possa uscire): i veicoli subito liberi hanno colori diversi da quelli che si sbloccano dopo.
  // Così l'anello si riempie dei colori dei veicoli ancora bloccati e chi gioca deve capire quali veicoli liberi spostare
  // (anche senza poterli riempire subito) per sbloccare quelli giusti.
  const normal = placed.filter((v) => !v.wild);
  const depth = new Map();
  for (const id of order) {
    const u = placed[id];
    const mine = new Set(pathCells(u, cols, rows).map(([cx, cy]) => cx + ',' + cy));
    let d = -1;
    for (const w of placed) {
      if (w === u || !vehicleCells(w).some(([cx, cy]) => mine.has(cx + ',' + cy))) continue;
      d = Math.max(d, depth.get(w.id) ?? 0);
    }
    depth.set(u.id, d + 1);
  }
  const bands = cfg.bands;
  const shuffled = Array.from({ length: cfg.colors }, (_, i) => i);
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const groups = Array.from({ length: bands }, () => []);
  shuffled.forEach((c, i) => groups[i % bands].push(c));
  const cnt = new Array(cfg.colors).fill(0);
  for (const v of normal) {
    const g = groups[Math.min(depth.get(v.id), bands - 1)];
    const cand = rnd() < cfg.bandMix ? shuffled : g;
    // il colore meno usato tra i candidati (a parità, a caso): distribuzione bilanciata
    let best = [], lo = Infinity;
    for (const c of cand) { if (cnt[c] < lo) { lo = cnt[c]; best = [c]; } else if (cnt[c] === lo) best.push(c); }
    v.color = best[Math.floor(rnd() * best.length)];
    cnt[v.color]++;
  }

  // Costruzione del nastro simulando la soluzione di progetto
  const belt = designRingBelt(order.map((id) => placed[id]), cols, rows, obstacles, SLOT_COUNT, rnd, { trap: cfg.trap, reserve: cfg.reserve });
  if (!belt) return null;

  // veicoli che escono solo dopo che la ruspa ha spazzato via l'ostacolo: danno senso alla ruspa
  const gated = gate ? placed.filter((v) => v.special !== 'plow' && crossesGate(v) && order.indexOf(v.id) > order.indexOf(placed.find((q) => q.special === 'plow').id)).length : 0;
  return { n, seed, cols, rows, vehicles: placed, obstacles, gated, order, belt, ringShare: 1, targetVehicles: cfg.vehicles };
}

// Difficoltà MISURATA richiesta a un livello: vittorie massime di chi gioca "d'istinto" (tocca il veicolo che carica più passeggeri
// subito) e minime di chi ragiona (considera anche quali veicoli libera). Ai livelli alti l'istinto non basta: bisogna trovare la sequenza.
export function difficultyTarget(n) {
  const { stars, hard } = difficultyOf(n);
  const greedy = [1, 0.99, 0.85, 0.45, 0.2][stars - 1] * (hard && stars > 2 ? 0.8 : 1);
  const smart = stars >= 3 ? 0.45 : 0;
  return { greedy, smart };
}

const levelCache = new Map();
export function generateLevel(n) {
  if (levelCache.has(n)) return levelCache.get(n);
  const lvl = generateLevelUncached(n);
  if (levelCache.size > 60) levelCache.delete(levelCache.keys().next().value);
  levelCache.set(n, lvl);
  return lvl;
}

function generateLevelUncached(n) {
  let best = null, bestScore = Infinity, fallback = null;
  const cfg0 = levelConfig(n);
  const target = difficultyTarget(n);
  const check = target.greedy < 1 || target.smart > 0;
  let tries = 0;
  for (let i = 0; i < 160; i++) {
    const lvl = tryGenerate(n, n * 7919 + i * 104729 + 17);
    if (!lvl) continue;
    if (!playPlan(lvl)) continue;
    // la ruspa deve avere un senso: almeno un veicolo aspetta che spazzi la strada
    const gatedOk = lvl.gated > 0 || !lvl.obstacles.length || cfg0.plowCount === 0;
    // durata stimata (giri dell'anello): i livelli non devono trascinarsi per minuti
    const okShape = lvl.vehicles.length >= Math.min(lvl.targetVehicles * 0.6, 20) && planSeconds(lvl) <= 600;
    if (!gatedOk || !okShape) {
      if (!fallback || (gatedOk && lvl.vehicles.length > fallback.vehicles.length)) fallback = lvl;
      continue;
    }
    let diff = 0;
    if (check) {
      const m = measureFast(lvl, mulberry32, 20, n * 31 + i, target.greedy);
      if (m.skipped) { m.smart = 1; }
      lvl.measured = m;
      // quanto si discosta dal bersaglio: troppo facile per l'istinto, o troppo difficile anche per chi ragiona
      diff = Math.max(0, m.greedy - target.greedy) + Math.max(0, target.smart - m.smart) * 2;
    }
    const score = diff - lvl.vehicles.length * 0.01;
    if (score < bestScore) { best = lvl; bestScore = score; }
    if (diff <= (target.greedy > 0.8 ? 0.1 : 0.03)) break;
    if (++tries >= (target.greedy < 0.6 ? 24 : 12)) break;
  }
  return best || fallback;
}
