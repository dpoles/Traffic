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
  return {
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
    capMul: Math.min(2.6, 0.8 + kk * 0.045),
    // quota dei passeggeri che all'inizio sta sull'anello: più è bassa, più i colori giusti sono lontani
    ringShare: Math.max(0.12, 0.55 - 0.016 * kk),
    // quanti slot servono al minimo per la soluzione "di progetto": 3 nei primi livelli, 5 (nessun margine)
    // dal livello ~25; più è alto, più il livello è severo
    designSlots: Math.min(SLOT_COUNT, 3 + Math.floor(kk / 8)),
    // probabilità che un veicolo inserito debba bloccarne un altro: catene di dipendenze più lunghe
    blockBias: lin(0, 0.97, 3, 60),
    // ostacoli fissi (coni, barili, casse, barriere) che occupano una cella per sempre: dal livello 5
    obstacles: kk >= 4 ? Math.min(8, 1 + Math.floor((kk - 4) / 5)) : 0,
    // veicoli speciali: la polizia salta il traffico (dal livello ~7), la ruspa spazza via gli ostacoli (dal ~10)
    policeCount: kk >= 6 ? (kk >= 24 ? 2 : 1) : 0,
    plowCount: kk >= 9 ? 1 : 0,
    hard,
  };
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

// Costruisce una coda di passeggeri che ammette sicuramente una soluzione.
// parkedInit: [{color, remaining}] già parcheggiati (in ordine di arrivo);
// gridOrder: veicoli ancora in griglia, nell'ordine in cui possono uscire;
// slots: massimo di veicoli parcheggiati contemporaneamente nella soluzione.
// Regola di imbarco: il passeggero sale sul veicolo dello stesso colore parcheggiato
// da più tempo che ha ancora posti liberi (first-fit).
export function designBelt(parkedInit, gridOrder, slots, rnd) {
  const parked = parkedInit.map((e) => ({ color: e.color, remaining: e.remaining, wild: !!e.wild }));
  const palette = [...new Set([...parkedInit, ...gridOrder].filter((e) => !e.wild).map((e) => e.color))];
  const belt = [];
  belt.parkAt = []; // lunghezza della coda emessa al momento in cui ogni veicolo di gridOrder viene parcheggiato
  let next = 0, guard = 0;
  while (next < gridOrder.length || parked.length > 0) {
    if (++guard > 100000) throw new Error('designBelt: nessuna soluzione');
    const canPark = next < gridOrder.length && parked.length < slots;
    // un veicolo jolly può caricare solo passeggeri il cui colore non ha un veicolo parcheggiato con posti liberi
    const busy = new Set(parked.filter((e) => !e.wild).map((e) => e.color));
    const free = palette.filter((c) => !busy.has(c));
    const emitters = parked.filter((e) => !e.wild || free.length > 0);
    const canEmit = emitters.length > 0;
    const doPark = canPark && canEmit ? rnd() < 0.7 : canPark;
    if (doPark) {
      const g = gridOrder[next++];
      belt.parkAt.push(belt.length);
      parked.push({ color: g.wild ? WILD : g.color, remaining: g.cap, wild: !!g.wild });
    } else if (!canEmit) {
      throw new Error('designBelt: veicoli jolly senza colori disponibili');
    } else {
      // i jolly occupano uno slot finché non sono pieni: li si riempie volentieri
      const wilds = emitters.filter((e) => e.wild);
      const e0 = wilds.length && rnd() < 0.7 ? wilds[Math.floor(rnd() * wilds.length)] : emitters[Math.floor(rnd() * emitters.length)];
      if (e0.wild) {
        const k = rnd() < 0.5 ? e0.remaining : 1 + Math.floor(rnd() * e0.remaining);
        for (let i = 0; i < k; i++) belt.push(free[Math.floor(rnd() * free.length)]);
        e0.remaining -= k;
        if (e0.remaining === 0) parked.splice(parked.indexOf(e0), 1);
        continue;
      }
      const color = e0.color;
      const total = parked.filter((e) => !e.wild && e.color === color).reduce((t, e) => t + e.remaining, 0);
      const k = rnd() < 0.45 ? total : 1 + Math.floor(rnd() * total);
      for (let i = 0; i < k; i++) {
        const e = parked.find((x) => !x.wild && x.color === color);
        belt.push(color);
        e.remaining--;
        if (e.remaining === 0) parked.splice(parked.indexOf(e), 1);
      }
    }
  }
  return belt;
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

function tryGenerate(n, seed) {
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
  const put = (v) => {
    placed.push(v);
    for (const [cx, cy] of vehicleCells(v)) { occ.set(cx + ',' + cy, v.id); pocc.set(cx + ',' + cy, v.id); }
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

  // Colori: distribuzione bilanciata
  const normal = placed.filter((v) => !v.wild);
  const palette = [];
  for (let i = 0; i < normal.length; i++) palette.push(i % cfg.colors);
  for (let i = palette.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [palette[i], palette[j]] = [palette[j], palette[i]];
  }
  normal.forEach((v, i) => (v.color = palette[i]));

  // Costruzione del nastro simulando la soluzione di progetto
  let belt;
  try {
    belt = designBelt([], order.map((id) => placed[id]), cfg.designSlots, rnd);
  } catch (e) {
    return null;
  }

  // veicoli che escono solo dopo che la ruspa ha spazzato via l'ostacolo: danno senso alla ruspa
  const gated = gate ? placed.filter((v) => v.special !== 'plow' && crossesGate(v) && order.indexOf(v.id) > order.indexOf(placed.find((q) => q.special === 'plow').id)).length : 0;
  return { n, seed, cols, rows, vehicles: placed, obstacles, gated, order, belt, designSlots: cfg.designSlots, ringShare: cfg.ringShare, targetVehicles: cfg.vehicles };
}

export function generateLevel(n) {
  let best = null;
  const cfg0 = levelConfig(n);
  for (let i = 0; i < 60; i++) {
    const lvl = tryGenerate(n, n * 7919 + i * 104729 + 17);
    if (!lvl) continue;
    if (!simulateDesignSolution(lvl, lvl.designSlots)) continue;
    // preferenza ai livelli con più veicoli e, se c'è la ruspa, con almeno un veicolo che aspetta che spazzi la strada
    const score = (l) => l.vehicles.length + (l.gated > 0 ? 4 : 0);
    if (!best || score(lvl) > score(best)) best = lvl;
    if (lvl.vehicles.length >= lvl.targetVehicles && (lvl.gated > 0 || !lvl.obstacles.length || cfg0.plowCount === 0)) break;
  }
  return best;
}

// Simulazione "istantanea" (senza animazioni) dell'imbarco, con le stesse regole del gioco:
//  - un passeggero sale sul veicolo parcheggiato da più tempo del suo colore che ha posti liberi;
//  - altrimenti, su un veicolo jolly parcheggiato, ma solo se di quel colore ci sono più passeggeri
//    di quanti ne servano ai veicoli colorati (gli "extra" destinati ai jolly).
export function makeSim(belt, parkedInit, gridOrder) {
  const parked = parkedInit.map((e) => ({ color: e.color, remaining: e.remaining, wild: !!e.wild }));
  const avail = {}, need = {};
  for (const c of belt) avail[c] = (avail[c] || 0) + 1;
  for (const e of parked) if (!e.wild) need[e.color] = (need[e.color] || 0) + e.remaining;
  for (const v of gridOrder) if (!v.wild) need[v.color] = (need[v.color] || 0) + v.cap;
  const sim = {
    head: 0,
    parked,
    park(v) { parked.push({ color: v.wild ? WILD : v.color, remaining: v.cap, wild: !!v.wild }); },
    // fa salire i passeggeri in testa alla coda (al massimo fino all'indice `limit`)
    board(limit = Infinity) {
      for (;;) {
        if (sim.head >= belt.length || sim.head >= limit) return;
        const c = belt[sim.head];
        let e = parked.find((x) => !x.wild && x.color === c && x.remaining > 0);
        if (e) need[c]--;
        else if ((avail[c] || 0) - (need[c] || 0) > 0) e = parked.find((x) => x.wild && x.remaining > 0);
        if (!e) return;
        avail[c]--;
        e.remaining--;
        sim.head++;
        if (e.remaining === 0) parked.splice(parked.indexOf(e), 1);
      }
    },
  };
  return sim;
}

// Verifica che l'ordine dato vinca con `slots` slot. Se il nastro viene da designBelt (belt.parkAt)
// i veicoli sono parcheggiati negli stessi istanti del progetto; altrimenti il più tardi possibile.
export function simulateBelt(belt, parkedInit, gridOrder, slots) {
  const sim = makeSim(belt, parkedInit, gridOrder);
  const at = belt.parkAt;
  for (let i = 0; i < gridOrder.length; i++) {
    const limit = at ? at[i] : Infinity;
    sim.board(limit);
    if (at && sim.head < limit) return false;
    if (sim.parked.length >= slots) return false;
    sim.park(gridOrder[i]);
  }
  sim.board();
  return sim.head === belt.length && sim.parked.length === 0;
}

export function simulateDesignSolution(level, slots = SLOT_COUNT) {
  return simulateBelt(level.belt, [], level.order.map((id) => level.vehicles[id]), slots);
}
