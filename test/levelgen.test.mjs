import assert from 'node:assert/strict';
import { difficultyOf, generateLevel as generateLevelRaw, buildOccupancy, isPathClear, pathCells, vehicleCells, SLOT_COUNT, freeVehicles } from '../src/levelgen.js';
import { playPlan, measure, makeRingState, settle, parkVehicle } from '../src/ringsim.js';
import { solve } from '../src/solver.js';

const cache = new Map();
const generateLevel = (n) => { if (!cache.has(n)) cache.set(n, generateLevelRaw(n)); return cache.get(n); };

let totalPass = 0;
for (let n = 1; n <= 60; n++) {
  const lvl = generateLevel(n);
  const total = lvl.vehicles.reduce((s, v) => s + v.cap, 0);
  assert.equal(lvl.belt.length, total, `L${n}: passeggeri != posti`);
  // nessuna sovrapposizione
  const seen = new Set();
  for (const v of lvl.vehicles) for (const [x, y] of vehicleCells(v)) {
    assert.ok(x >= 0 && y >= 0 && x < lvl.cols && y < lvl.rows, `L${n}: fuori griglia`);
    const k = x + ',' + y; assert.ok(!seen.has(k), `L${n}: sovrapposizione`); seen.add(k);
  }
  // l'ordine di progetto è realmente eseguibile sulla griglia
  const remaining = new Map(lvl.vehicles.map((v) => [v.id, v]));
  // gli ostacoli non stanno sotto i veicoli; l'ordine di progetto è eseguibile con le regole del gioco:
  // la ruspa passa sopra agli ostacoli (spazzandoli via) ma non sopra ai veicoli
  const vcells = new Set();
  for (const v of lvl.vehicles) for (const [x, y] of vehicleCells(v)) vcells.add(x + ',' + y);
  for (const o of lvl.obstacles) assert.ok(!vcells.has(o.x + ',' + o.y), `L${n}: ostacolo sotto un veicolo`);
  let obs = lvl.obstacles.slice();
  for (const id of lvl.order) {
    const v = remaining.get(id);
    const occ = buildOccupancy([...remaining.values()], obs);
    const vOcc = buildOccupancy([...remaining.values()]);
    assert.ok(isPathClear(v, v.special === 'plow' ? vOcc : occ, lvl.cols, lvl.rows), `L${n}: ordine non valido`);
    if (v.special === 'plow') {
      const gone = new Set(pathCells(v, lvl.cols, lvl.rows).map(([x, y]) => x + ',' + y));
      assert.ok(obs.some((o) => gone.has(o.x + ',' + o.y)), `L${n}: la ruspa non incontra ostacoli`);
      obs = obs.filter((o) => !gone.has(o.x + ',' + o.y));
    }
    remaining.delete(id);
  }
  // il piano di progetto vince con le regole reali (anello da 90 posti rifornito dai rami, 5 slot)
  assert.ok(playPlan(lvl), `L${n}: il piano di progetto non vince nel modello reale`);
  // quanti veicoli sono liberi subito (indicatore di difficoltà)
  const occ = buildOccupancy(lvl.vehicles, lvl.obstacles);
  const free = lvl.vehicles.filter((v) => isPathClear(v, occ, lvl.cols, lvl.rows)).length;
  if (n <= 12 || n % 10 === 0) console.log(`L${n}: ${lvl.cols}x${lvl.rows} veicoli ${lvl.vehicles.length}/${lvl.targetVehicles} ostacoli ${lvl.obstacles.length} liberi ${free} passeggeri ${lvl.belt.length}`);
  totalPass++;
}
const wildLevels = [];
for (let n = 1; n <= 60; n++) if (generateLevel(n).vehicles.some((v) => v.wild)) wildLevels.push(n);
assert.ok(wildLevels.length > 20, 'jolly presenti nei livelli alti');
assert.equal(Math.min(...wildLevels) >= 8, true, 'i jolly iniziano dal livello 8');
const types = new Set();
for (let n = 1; n <= 60; n++) generateLevel(n).vehicles.forEach((v) => types.add(v.type));
assert.deepEqual([...types].sort(), ['car', 'coach', 'truck', 'van']);
// ostacoli e veicoli speciali: compaiono dai livelli previsti e solo su veicoli adatti
let obsLevels = 0, policeLevels = 0, plowLevels = 0;
for (let n = 1; n <= 60; n++) {
  const lvl = generateLevel(n);
  if (n < 5) assert.equal(lvl.obstacles.length, 0, `L${n}: ostacoli troppo presto`);
  if (lvl.obstacles.length) obsLevels++;
  if (lvl.vehicles.some((v) => v.special === 'police')) policeLevels++;
  if (lvl.vehicles.some((v) => v.special === 'plow')) { plowLevels++; assert.ok(lvl.gated >= 1, `L${n}: la ruspa non libera nessun veicolo`); }
  for (const v of lvl.vehicles) {
    if (v.special === 'police') assert.equal(v.type, 'car'); 
    if (v.special === 'plow') assert.equal(v.type, 'van');
    if (v.special) assert.ok(!v.wild, `L${n}: speciale e jolly insieme`);
  }
}
assert.ok(obsLevels > 40 && policeLevels > 40 && plowLevels > 40, `speciali/ostacoli rari: ${obsLevels}/${policeLevels}/${plowLevels}`);
console.log(`OK: ostacoli in ${obsLevels} livelli, polizia in ${policeLevels}, ruspa in ${plowLevels}`);
console.log(`OK: ${totalPass} livelli verificati (jolly in ${wildLevels.length} livelli)`);

// ---- Booster: Mescola (designRingBelt da stato parziale) e Disporre (rearrange), suggerimento (solve) ----
import { designRingBelt, computeRemovalOrder, rearrange, mulberry32, WILD } from '../src/levelgen.js';

// stato di solver (src/solver.js) a partire dal modello dell'anello
const toSolverState = (lvl, s, left, obs) => {
  const ring = [];
  for (const c in s.ring) for (let k = 0; k < s.ring[c]; k++) ring.push(+c);
  return { cols: lvl.cols, rows: lvl.rows, vehicles: left, obstacles: obs, ring, queue: s.belt.slice(s.next), parked: s.parked.map((e) => ({ color: e.color, wild: e.wild, left: e.left })), slots: s.slots };
};
// gioca una sequenza di id dal modello e dice se vince
const replay = (lvl, line, s0, left0, obs0) => {
  const s = s0, left = left0.slice();
  let obs = obs0.slice();
  for (const id of line) {
    const v = freeVehicles(left, obs, lvl.cols, lvl.rows).find((q) => q.id === id);
    if (!v) return false;
    left.splice(left.indexOf(v), 1);
    if (v.special === 'plow') { const gone = new Set(pathCells(v, lvl.cols, lvl.rows).map(([x, y]) => x + ',' + y)); obs = obs.filter((o) => !gone.has(o.x + ',' + o.y)); }
    if (s.parked.length >= s.slots) return false;
    parkVehicle(s, v);
    settle(s);
  }
  return left.length === 0 && s.parked.length === 0 && s.ringTotal === 0;
};

let boosterChecks = 0, hintChecks = 0;
for (let n = 1; n <= 40; n++) {
  const lvl = generateLevel(n);
  const rnd = mulberry32(n * 31 + 5);
  // stato a metà partita: si eseguono i primi k veicoli del piano nel modello reale
  const k = Math.min(lvl.order.length - 1, 1 + Math.floor(rnd() * 4));
  const s = makeRingState(lvl);
  settle(s);
  let left = lvl.vehicles.slice();
  for (let i = 0; i < k; i++) {
    const v = lvl.vehicles[lvl.order[i]];
    left = left.filter((q) => q !== v);
    parkVehicle(s, v);
    settle(s);
  }
  // (nei livelli con la ruspa il piano può spazzare ostacoli: si tolgono quelli sul suo percorso)
  let obs = lvl.obstacles.slice();
  for (let i = 0; i < k; i++) {
    const v = lvl.vehicles[lvl.order[i]];
    if (v.special === 'plow') { const gone = new Set(pathCells(v, lvl.cols, lvl.rows).map(([x, y]) => x + ',' + y)); obs = obs.filter((o) => !gone.has(o.x + ',' + o.y)); }
  }
  const grid = left;
  const parkedInit = s.parked.map((e) => ({ color: e.color, wild: e.wild, left: e.left }));
  const restCount = s.ringTotal + (s.belt.length - s.next);
  const remainingSeats = parkedInit.reduce((t, e) => t + e.left, 0) + grid.reduce((t, v) => t + v.cap, 0);
  assert.equal(restCount, remainingSeats, `L${n}: conteggio passeggeri residui`);

  // suggerimento: dallo stato attuale esiste una sequenza vincente, e la prima mossa della sequenza è davvero libera
  const st0 = toSolverState(lvl, s, grid, obs);
  const sol = solve(st0, { ms: 500 });
  assert.equal(sol.status, 'win', `L${n}: il risolutore non trova la vittoria`);
  assert.ok(freeVehicles(grid, obs, lvl.cols, lvl.rows).some((v) => v.id === sol.first), `L${n}: suggerimento non libero`);
  const s1 = makeRingState(lvl); settle(s1);
  { let l1 = lvl.vehicles.slice(), o1 = lvl.obstacles.slice(); const lineAll = [...lvl.order.slice(0, k), ...sol.line]; assert.ok(replay(lvl, lineAll, s1, l1, o1), `L${n}: la sequenza del risolutore non vince`); }
  hintChecks++;

  // Mescola: nuovo nastro garantito risolvibile con l'ordine di uscita calcolato, a partire dall'anello attuale
  const order = computeRemovalOrder(grid, lvl.cols, lvl.rows, rnd, obs);
  assert.ok(order, `L${n}: ordine di uscita per i veicoli residui`);
  const slots = Math.max(parkedInit.length + 1, SLOT_COUNT - 1);
  let nb = null;
  for (let t = 0; t < 12 && !nb; t++) {
    const o = computeRemovalOrder(grid, lvl.cols, lvl.rows, rnd, obs);
    nb = designRingBelt(o, lvl.cols, lvl.rows, obs, slots, rnd, { parked: parkedInit, ringStart: s.ringTotal, trap: 0, reserve: 8 });
  }
  assert.ok(nb, `L${n}: Mescola non trova un nastro`);
  assert.equal(nb.length, restCount, `L${n}: Mescola cambia il numero di passeggeri`);
  const count = (a) => a.slice().sort().join(',');
  const restColors = []; for (const c in s.ring) for (let q = 0; q < s.ring[c]; q++) restColors.push(+c);
  restColors.push(...s.belt.slice(s.next));
  if (!lvl.vehicles.some((v) => v.wild)) assert.equal(count(nb), count(restColors), `L${n}: Mescola cambia la composizione dei colori`);
  // il nastro nuovo dev'essere vincibile con la sequenza di risolutore (stato di partenza = nuovo anello)
  {
    const ring = {}; let rt = 0;
    for (let q = 0; q < s.ringTotal; q++) { ring[nb[q]] = (ring[nb[q]] || 0) + 1; rt++; }
    const avail = {}; for (const c of nb) avail[c] = (avail[c] || 0) + 1;
    const need = {}; for (const e of parkedInit) if (!e.wild) need[e.color] = (need[e.color] || 0) + e.left;
    for (const v of grid) if (!v.wild) need[v.color] = (need[v.color] || 0) + v.cap;
    const s2 = { belt: nb, next: s.ringTotal, ring, ringTotal: rt, avail, need, parked: parkedInit.map((e) => ({ ...e })), slots: SLOT_COUNT };
    settle(s2);
    const st2 = toSolverState(lvl, s2, grid, obs);
    assert.equal(solve(st2, { ms: 500 }).status, 'win', `L${n}: dopo Mescola non si vince`);
  }

  // Disporre: configurazione valida, stessi veicoli, ordine esistente
  const pr = {};
  parkedInit.forEach((e) => { if (!e.wild) pr[e.color] = (pr[e.color] || 0) + e.left; });
  const res = rearrange(grid, lvl.cols, lvl.rows, restColors, pr, rnd, obs);
  assert.ok(res, `L${n}: Disporre non trova una disposizione`);
  const moved = grid.map((v) => ({ ...v, ...res.find((r) => r.id === v.id) }));
  const seen = new Set();
  for (const v of moved) for (const [x, y] of vehicleCells(v)) {
    assert.ok(x >= 0 && y >= 0 && x < lvl.cols && y < lvl.rows, `L${n}: Disporre fuori griglia`);
    assert.ok(!seen.has(x + ',' + y), `L${n}: Disporre sovrappone`); seen.add(x + ',' + y);
  }
  assert.ok(computeRemovalOrder(moved, lvl.cols, lvl.rows, rnd, obs), `L${n}: Disporre senza ordine di uscita`);
  boosterChecks++;
}
console.log(`OK: booster verificati su ${boosterChecks} livelli, suggerimenti su ${hintChecks}`);

// il risolutore riconosce le situazioni perse (slot pieni di veicoli che non possono riempirsi) e quelle ancora vincibili
{
  let lost = 0, win = 0;
  for (const n of [20, 30, 40, 50, 70]) {
    const lvl = generateLevel(n);
    const rnd = mulberry32(n + 1);
    for (let trial = 0; trial < 10; trial++) {
      const s = makeRingState(lvl); settle(s);
      let left = lvl.vehicles.slice(), obs = lvl.obstacles.slice();
      for (let j = 0, m = 2 + Math.floor(rnd() * 7); j < m && left.length && s.parked.length < s.slots; j++) {
        const free = freeVehicles(left, obs, lvl.cols, lvl.rows);
        if (!free.length) break;
        const v = free[Math.floor(rnd() * free.length)];
        left = left.filter((q) => q !== v);
        if (v.special === 'plow') { const gone = new Set(pathCells(v, lvl.cols, lvl.rows).map(([x, y]) => x + ',' + y)); obs = obs.filter((o) => !gone.has(o.x + ',' + o.y)); }
        parkVehicle(s, v); settle(s);
      }
      if (!left.length) continue;
      const r = solve(toSolverState(lvl, s, left, obs), { ms: 400 });
      assert.notEqual(r.status, 'unknown', `L${n}: risolutore senza risposta`);
      if (r.status === 'win') {
        win++;
        // la sequenza trovata, giocata dallo stato attuale, vince davvero
        assert.ok(replay(lvl, r.line, s, left, obs), `L${n}: sequenza del risolutore non vince da uno stato intermedio`);
      } else lost++;
    }
  }
  assert.ok(win > 10 && lost > 3, `risolutore: vinte ${win}, perse ${lost}`);
  console.log(`OK: risolutore da stati intermedi (vincibili ${win}, perse ${lost})`);
}

// difficoltà: non decresce mai quando si sale di livello (a parte i livelli "duri" ogni 5, che pesano di più)
{
  let prev = 0, maxStars = 0;
  for (let n = 1; n <= 80; n++) {
    const d = difficultyOf(n);
    assert.ok(d.stars >= 1 && d.stars <= 5, `L${n}: stelle fuori intervallo`);
    assert.ok(d.mult >= 1, `L${n}: moltiplicatore < 1`);
    // il livello "duro" può superare il successivo, ma mai di più di una stella
    assert.ok(d.stars >= prev - 1, `L${n}: la difficoltà cala troppo`);
    prev = d.stars; maxStars = Math.max(maxStars, d.stars);
  }
  assert.equal(difficultyOf(1).name, 'Facile');
  assert.equal(difficultyOf(80).stars, 5);
  assert.equal(difficultyOf(80).name, 'Estremo');
  assert.ok(difficultyOf(30).name === 'Molto difficile' && difficultyOf(30).stars === 4, 'L30 deve essere molto difficile');
  assert.ok(difficultyOf(10).mult > difficultyOf(9).mult, 'i livelli duri valgono di più');
  // la difficoltà "media" di blocchi di 10 livelli è strettamente crescente fino al massimo
  const avg = (a) => { let t = 0; for (let n = a; n < a + 10; n++) t += difficultyOf(n).mult; return t / 10; };
  assert.ok(avg(1) < avg(11) && avg(11) < avg(21) && avg(21) < avg(31) && avg(31) < avg(41) && avg(41) <= avg(51), 'difficoltà non crescente');
  console.log('OK: difficoltà crescente (da ' + difficultyOf(1).name + ' a ' + difficultyOf(80).name + ')');
}

// difficoltà MISURATA (modello dell'anello): più si sale, meno chi gioca "d'istinto" riesce a vincere, ma chi ragiona sì
{
  const tiers = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  for (let n = 1; n <= 90; n += 3) tiers[difficultyOf(n).stars].push(n);
  const avg = {};
  for (const [stars, list] of Object.entries(tiers)) {
    let r = 0, g = 0, m = 0;
    for (const n of list) {
      const x = measure(generateLevel(n), mulberry32, 30, 4242 + n);
      r += x.random; g += x.greedy; m += x.smart;
    }
    avg[stars] = { random: r / list.length, greedy: g / list.length, smart: m / list.length };
    console.log(`  ${difficultyOf(list[0]).name.padEnd(16)} livelli ${list.length}: a caso ${(avg[stars].random * 100).toFixed(0)}%  d'istinto ${(avg[stars].greedy * 100).toFixed(0)}%  ragionando ${(avg[stars].smart * 100).toFixed(0)}%`);
  }
  assert.ok(avg[1].greedy >= 0.95 && avg[1].random >= 0.9, 'Facile: deve essere facile');
  for (let st = 2; st <= 5; st++) assert.ok(avg[st].greedy <= avg[st - 1].greedy + 0.05, `la difficoltà d'istinto non cresce (${st})`);
  assert.ok(avg[3].random < avg[2].random + 0.02 && avg[4].random < avg[3].random + 0.05, 'a caso: non cresce la difficoltà');
  assert.ok(avg[3].random <= 0.9 && avg[4].greedy <= 0.55 && avg[5].greedy <= 0.5, `d'istinto troppo facile ai livelli alti (${avg[3].greedy}, ${avg[4].greedy}, ${avg[5].greedy})`);
  assert.ok(avg[4].random <= 0.4 && avg[5].random <= 0.2, 'Molto difficile/Estremo: a caso quasi mai');
  assert.ok(avg[5].smart >= 0.6 && avg[4].smart >= 0.6, 'Molto difficile/Estremo: deve restare risolvibile ragionando');
  console.log('OK: difficoltà reale crescente (misurata con giocatori simulati)');
}
