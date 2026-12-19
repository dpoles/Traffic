// Logica pura (nessuna dipendenza da three.js): colori, veicoli, generazione livelli.

export const COLORS = [
  { name: 'rosso', hex: 0xe5383b },
  { name: 'blu', hex: 0x3a86ff },
  { name: 'verde', hex: 0x2fc441 },
  { name: 'giallo', hex: 0xffc914 },
  { name: 'arancio', hex: 0xff8a1f },
  { name: 'viola', hex: 0x9b51ff },
  { name: 'rosa', hex: 0xff5fb4 },
  { name: 'marrone', hex: 0x8d5a2e },
];

// len = celle occupate sulla griglia, cap = passeggeri che può portare
export const VEHICLE_TYPES = {
  car: { len: 2, cap: 4 },
  bus: { len: 3, cap: 6 },
};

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

export function levelConfig(n) {
  const k = n - 1;
  return {
    cols: Math.min(7, 5 + Math.floor(k / 3)),
    rows: Math.min(9, 6 + Math.floor(k / 2)),
    vehicles: Math.min(24, 6 + k * 2),
    colors: Math.min(COLORS.length, 3 + Math.floor(k / 2)),
    busRatio: Math.min(0.45, 0.25 + k * 0.03),
    // quanti slot servono al minimo per la soluzione "di progetto":
    // più è basso, più il livello è permissivo
    designSlots: Math.min(SLOT_COUNT - 1, 3 + Math.floor(k / 4)),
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

export function buildOccupancy(vehicles) {
  const occ = new Map();
  for (const v of vehicles) for (const [x, y] of vehicleCells(v)) occ.set(x + ',' + y, v.id);
  return occ;
}

export function isPathClear(v, occ, cols, rows) {
  for (const [x, y] of pathCells(v, cols, rows)) if (occ.has(x + ',' + y)) return false;
  return true;
}

function tryGenerate(n, seed) {
  const cfg = levelConfig(n);
  const rnd = mulberry32(seed);
  const { cols, rows } = cfg;
  const placed = []; // in ordine di inserimento: l'ultimo inserito è il primo a poter uscire
  const occ = new Map();

  for (let attempt = 0; attempt < 4000 && placed.length < cfg.vehicles; attempt++) {
    const type = rnd() < cfg.busRatio ? 'bus' : 'car';
    const { len, cap } = VEHICLE_TYPES[type];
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
    if (!isPathClear(v, occ, cols, rows)) continue;
    placed.push(v);
    for (const [cx, cy] of vehicleCells(v)) occ.set(cx + ',' + cy, v.id);
  }

  // Ordine di uscita garantito: inverso rispetto all'inserimento
  const order = placed.map((v) => v.id).reverse();

  // Colori: distribuzione bilanciata
  const palette = [];
  for (let i = 0; i < placed.length; i++) palette.push(i % cfg.colors);
  for (let i = palette.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [palette[i], palette[j]] = [palette[j], palette[i]];
  }
  placed.forEach((v, i) => (v.color = palette[i]));

  // Costruzione del nastro simulando la soluzione di progetto:
  // si parcheggia nell'ordine `order`, e ogni tanto si "emettono" passeggeri
  // di un veicolo già parcheggiato. Così esiste sempre almeno una soluzione.
  const byId = (id) => placed[id];
  const parked = []; // { v, remaining }
  const belt = [];
  let next = 0;
  while (next < order.length || parked.length > 0) {
    const canPark = next < order.length && parked.length < cfg.designSlots;
    const canEmit = parked.length > 0;
    let doPark;
    if (canPark && canEmit) doPark = rnd() < 0.7;
    else doPark = canPark;
    if (doPark) {
      const v = byId(order[next++]);
      parked.push({ v, remaining: v.cap });
    } else {
      // Regola del gioco: il passeggero sale sul veicolo dello stesso colore
      // parcheggiato da più tempo che ha ancora posti liberi (first-fit).
      const color = parked[Math.floor(rnd() * parked.length)].v.color;
      const total = parked.filter((e) => e.v.color === color).reduce((s, e) => s + e.remaining, 0);
      const k = rnd() < 0.45 ? total : 1 + Math.floor(rnd() * total);
      for (let i = 0; i < k; i++) {
        const e = parked.find((x) => x.v.color === color);
        belt.push(color);
        e.remaining--;
        if (e.remaining === 0) parked.splice(parked.indexOf(e), 1);
      }
    }
  }

  return { n, seed, cols, rows, vehicles: placed, order, belt, designSlots: cfg.designSlots, targetVehicles: cfg.vehicles };
}

export function generateLevel(n) {
  let best = null;
  for (let i = 0; i < 60; i++) {
    const lvl = tryGenerate(n, n * 7919 + i * 104729 + 17);
    if (!simulateDesignSolution(lvl, lvl.designSlots)) continue;
    if (!best || lvl.vehicles.length > best.vehicles.length) best = lvl;
    if (lvl.vehicles.length >= lvl.targetVehicles) break;
  }
  return best;
}

// Verifica "istantanea" (senza animazioni) che l'ordine di progetto vinca con `slots` slot.
export function simulateDesignSolution(level, slots = SLOT_COUNT) {
  const belt = level.belt.slice();
  const parked = [];
  let head = 0;
  const board = () => {
    for (;;) {
      if (head >= belt.length) return;
      const c = belt[head];
      const p = parked.find((e) => e.v.color === c && e.remaining > 0);
      if (!p) return;
      p.remaining--;
      head++;
      if (p.remaining === 0) parked.splice(parked.indexOf(p), 1);
    }
  };
  for (const id of level.order) {
    if (parked.length >= slots) return false;
    const v = level.vehicles[id];
    parked.push({ v, remaining: v.cap });
    board();
  }
  return head === belt.length && parked.length === 0;
}
