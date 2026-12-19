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

// len = celle occupate sulla griglia. La capienza (cap) varia da veicolo a veicolo
// e cresce col livello (vedi capacityFor).
export const VEHICLE_TYPES = {
  car: { len: 2 }, // auto
  bus: { len: 3 }, // bus
  coach: { len: 4 }, // pullman snodato (dal livello 6): molto capiente
  truck: { len: 4 }, // camion con cassone (dal livello 10): il più capiente
};

// Capienza: a pieno regime le auto portano 12-16 passeggeri e i bus 26-34 (nel gioco originale
// i contatori arrivano a quasi 40); nei primi livelli molti meno.
export function capacityFor(type, capMul, rnd) {
  switch (type) {
    case 'truck': return 2 * Math.round(11 * capMul) + 4 * Math.floor(rnd() * 3);
    case 'coach': return 2 * Math.round(9 * capMul) + 4 * Math.floor(rnd() * 3);
    case 'bus': return 2 * Math.round(8 * capMul) + 4 * Math.floor(rnd() * 3);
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
  return {
    cols: Math.min(11, 5 + Math.floor(kk / 2)),
    rows: Math.min(12, 6 + Math.floor(kk / 2)),
    vehicles: Math.min(50, 8 + kk * 3),
    colors: Math.min(COLORS.length, 3 + Math.floor(kk / 2)),
    busRatio: Math.min(0.4, 0.2 + kk * 0.02),
    coachRatio: kk >= 5 ? lin(0.04, 0.16, 5, 40) : 0,
    truckRatio: kk >= 9 ? lin(0.03, 0.14, 9, 50) : 0,
    capMul: Math.min(2, 0.8 + kk * 0.05),
    // quota dei passeggeri che all'inizio sta sull'anello: più è bassa, più i colori giusti sono lontani
    ringShare: Math.max(0.22, 0.55 - 0.02 * kk),
    // quanti slot servono al minimo per la soluzione "di progetto": 3 nei primi livelli, 5 (nessun margine)
    // dal livello ~25; più è alto, più il livello è severo
    designSlots: Math.min(SLOT_COUNT, 3 + Math.floor(kk / 8)),
    // probabilità che un veicolo inserito debba bloccarne un altro: catene di dipendenze più lunghe
    blockBias: lin(0, 0.85, 3, 40),
    hard,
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

// Costruisce una coda di passeggeri che ammette sicuramente una soluzione.
// parkedInit: [{color, remaining}] già parcheggiati (in ordine di arrivo);
// gridOrder: veicoli ancora in griglia, nell'ordine in cui possono uscire;
// slots: massimo di veicoli parcheggiati contemporaneamente nella soluzione.
// Regola di imbarco: il passeggero sale sul veicolo dello stesso colore parcheggiato
// da più tempo che ha ancora posti liberi (first-fit).
export function designBelt(parkedInit, gridOrder, slots, rnd) {
  const parked = parkedInit.map((e) => ({ color: e.color, remaining: e.remaining }));
  const belt = [];
  let next = 0;
  while (next < gridOrder.length || parked.length > 0) {
    const canPark = next < gridOrder.length && parked.length < slots;
    const canEmit = parked.length > 0;
    const doPark = canPark && canEmit ? rnd() < 0.7 : canPark;
    if (doPark) {
      const g = gridOrder[next++];
      parked.push({ color: g.color, remaining: g.cap });
    } else {
      const color = parked[Math.floor(rnd() * parked.length)].color;
      const total = parked.filter((e) => e.color === color).reduce((t, e) => t + e.remaining, 0);
      const k = rnd() < 0.45 ? total : 1 + Math.floor(rnd() * total);
      for (let i = 0; i < k; i++) {
        const e = parked.find((x) => x.color === color);
        belt.push(color);
        e.remaining--;
        if (e.remaining === 0) parked.splice(parked.indexOf(e), 1);
      }
    }
  }
  return belt;
}

// Un ordine di uscita valido per i veicoli rimasti (scelta casuale tra quelli liberi).
export function computeRemovalOrder(vehicles, cols, rows, rnd = Math.random) {
  const left = vehicles.slice();
  const order = [];
  while (left.length) {
    const occ = buildOccupancy(left);
    const free = left.filter((v) => isPathClear(v, occ, cols, rows));
    if (!free.length) return null;
    const v = free[Math.floor(rnd() * free.length)];
    order.push(v);
    left.splice(left.indexOf(v), 1);
  }
  return order;
}

// Disporre: riposiziona i veicoli dati in una nuova configurazione valida in cui escono
// per primi quelli i cui colori servono prima nel nastro.
// parkedRemaining: {colore: posti ancora da riempire sui veicoli già parcheggiati}.
// Restituisce [{id, x, y, horiz, dir}] oppure null.
export function rearrange(vehicles, cols, rows, belt, parkedRemaining, rnd = Math.random) {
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

  for (let attempt = 0; attempt < 300; attempt++) {
    // dopo i primi tentativi si rilassa l'ordine: qualche scambio casuale tra veicoli vicini
    const order = removal.slice();
    const swaps = attempt < 40 ? 0 : Math.min(order.length, Math.floor((attempt - 40) / 10) + 1);
    for (let i = 0; i < swaps; i++) {
      const j = Math.floor(rnd() * (order.length - 1));
      [order[j], order[j + 1]] = [order[j + 1], order[j]];
    }
    const insertion = order.reverse();
    const occ = new Map();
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

function tryGenerate(n, seed) {
  const cfg = levelConfig(n);
  const rnd = mulberry32(seed);
  const { cols, rows } = cfg;
  const placed = []; // in ordine di inserimento: l'ultimo inserito è il primo a poter uscire
  const occ = new Map();

  for (let attempt = 0; attempt < 4000 && placed.length < cfg.vehicles; attempt++) {
    const r = rnd();
    const type = r < cfg.truckRatio ? 'truck' : r < cfg.truckRatio + cfg.coachRatio ? 'coach' : r < cfg.truckRatio + cfg.coachRatio + cfg.busRatio ? 'bus' : 'car';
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
    if (!isPathClear(v, occ, cols, rows)) continue;
    // più il livello è alto, più si preferiscono veicoli che bloccano l'uscita di altri già inseriti
    if (cfg.blockBias > 0 && placed.length > 3 && rnd() < cfg.blockBias) {
      const mine = new Set(vehicleCells(v).map(([cx, cy]) => cx + ',' + cy));
      const blocks = placed.some((o) => pathCells(o, cols, rows).some(([cx, cy]) => mine.has(cx + ',' + cy)));
      if (!blocks) continue;
    }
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

  // Costruzione del nastro simulando la soluzione di progetto
  const belt = designBelt([], order.map((id) => placed[id]), cfg.designSlots, rnd);

  return { n, seed, cols, rows, vehicles: placed, order, belt, designSlots: cfg.designSlots, ringShare: cfg.ringShare, targetVehicles: cfg.vehicles };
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

// Verifica "istantanea" (senza animazioni) che l'ordine dato vinca con `slots` slot.
export function simulateBelt(belt, parkedInit, gridOrder, slots) {
  const parked = parkedInit.map((e) => ({ color: e.color, remaining: e.remaining }));
  let head = 0;
  const board = () => {
    for (;;) {
      if (head >= belt.length) return;
      const p = parked.find((e) => e.color === belt[head] && e.remaining > 0);
      if (!p) return;
      p.remaining--;
      head++;
      if (p.remaining === 0) parked.splice(parked.indexOf(p), 1);
    }
  };
  board();
  for (const v of gridOrder) {
    if (parked.length >= slots) return false;
    parked.push({ color: v.color, remaining: v.cap });
    board();
  }
  return head === belt.length && parked.length === 0;
}

export function simulateDesignSolution(level, slots = SLOT_COUNT) {
  return simulateBelt(level.belt, [], level.order.map((id) => level.vehicles[id]), slots);
}
