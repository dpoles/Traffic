import assert from 'node:assert/strict';
import { generateLevel, simulateDesignSolution, buildOccupancy, isPathClear, vehicleCells, SLOT_COUNT } from '../src/levelgen.js';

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
  for (const id of lvl.order) {
    const occ = buildOccupancy([...remaining.values()]);
    assert.ok(isPathClear(remaining.get(id), occ, lvl.cols, lvl.rows), `L${n}: ordine non valido`);
    remaining.delete(id);
  }
  assert.ok(simulateDesignSolution(lvl, lvl.designSlots), `L${n}: non vincibile con ${lvl.designSlots} slot`);
  assert.ok(lvl.designSlots <= SLOT_COUNT);
  // quanti veicoli sono liberi subito (indicatore di difficoltà)
  const occ = buildOccupancy(lvl.vehicles);
  const free = lvl.vehicles.filter((v) => isPathClear(v, occ, lvl.cols, lvl.rows)).length;
  if (n <= 12 || n % 10 === 0) console.log(`L${n}: ${lvl.cols}x${lvl.rows} veicoli ${lvl.vehicles.length}/${lvl.targetVehicles} liberi ${free} passeggeri ${lvl.belt.length}`);
  totalPass++;
}
const wildLevels = [];
for (let n = 1; n <= 60; n++) if (generateLevel(n).vehicles.some((v) => v.wild)) wildLevels.push(n);
assert.ok(wildLevels.length > 20, 'jolly presenti nei livelli alti');
assert.equal(Math.min(...wildLevels) >= 8, true, 'i jolly iniziano dal livello 8');
const types = new Set();
for (let n = 1; n <= 60; n++) generateLevel(n).vehicles.forEach((v) => types.add(v.type));
assert.deepEqual([...types].sort(), ['car', 'coach', 'moto', 'truck', 'van']);
console.log(`OK: ${totalPass} livelli verificati (jolly in ${wildLevels.length} livelli)`);

// ---- Booster: Mescola (designBelt da stato parziale) e Disporre (rearrange) ----
import { designBelt, computeRemovalOrder, rearrange, simulateBelt, makeSim, mulberry32, WILD } from '../src/levelgen.js';

let boosterChecks = 0;
for (let n = 1; n <= 40; n++) {
  const lvl = generateLevel(n);
  const rnd = mulberry32(n * 31 + 5);
  // stato a metà partita: parcheggia i primi k veicoli dell'ordine di progetto e consuma il nastro (first-fit)
  const k = Math.min(lvl.order.length - 1, 1 + Math.floor(rnd() * 4));
  const sim = makeSim(lvl.belt, [], lvl.order.map((id) => lvl.vehicles[id]));
  for (let i = 0; i < k; i++) { sim.board(lvl.belt.parkAt[i]); sim.park(lvl.vehicles[lvl.order[i]]); }
  sim.board(lvl.belt.parkAt[k]);
  const parked = sim.parked, head = sim.head;
  const grid = lvl.order.slice(k).map((id) => lvl.vehicles[id]);
  const rest = lvl.belt.slice(head);
  const remainingSeats = parked.reduce((s, e) => s + e.remaining, 0) + grid.reduce((s, v) => s + v.cap, 0);
  assert.equal(rest.length, remainingSeats, `L${n}: conteggio passeggeri residui`);

  // Mescola: nuovo nastro garantito risolvibile con l'ordine di uscita calcolato
  const order = computeRemovalOrder(grid, lvl.cols, lvl.rows, rnd);
  assert.ok(order, `L${n}: ordine di uscita per i veicoli residui`);
  const slots = Math.max(parked.length, SLOT_COUNT - 1);
  const nb = designBelt(parked, order, slots, rnd);
  assert.equal(nb.length, rest.length, `L${n}: Mescola cambia il numero di passeggeri`);
  assert.ok(simulateBelt(nb, parked, order, slots), `L${n}: Mescola non risolvibile`);
  const count = (a) => a.slice().sort().join(',');
  if (!lvl.vehicles.some((v) => v.wild)) assert.equal(count(nb), count(rest), `L${n}: Mescola cambia la composizione dei colori`);

  // Disporre: configurazione valida, stessi veicoli, ordine esistente
  const pr = {};
  parked.forEach((e) => { if (!e.wild) pr[e.color] = (pr[e.color] || 0) + e.remaining; });
  const res = rearrange(grid, lvl.cols, lvl.rows, rest, pr, rnd);
  assert.ok(res, `L${n}: Disporre non trova una disposizione`);
  const moved = grid.map((v) => ({ ...v, ...res.find((r) => r.id === v.id) }));
  const seen = new Set();
  for (const v of moved) for (const [x, y] of vehicleCells(v)) {
    assert.ok(x >= 0 && y >= 0 && x < lvl.cols && y < lvl.rows, `L${n}: Disporre fuori griglia`);
    assert.ok(!seen.has(x + ',' + y), `L${n}: Disporre sovrappone`); seen.add(x + ',' + y);
  }
  assert.ok(computeRemovalOrder(moved, lvl.cols, lvl.rows, rnd), `L${n}: Disporre senza ordine di uscita`);
  boosterChecks++;
}
console.log(`OK: booster verificati su ${boosterChecks} livelli`);
