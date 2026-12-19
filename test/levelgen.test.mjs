import assert from 'node:assert/strict';
import { difficultyOf, generateLevel, simulateDesignSolution, buildOccupancy, isPathClear, pathCells, vehicleCells, SLOT_COUNT } from '../src/levelgen.js';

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
  assert.ok(simulateDesignSolution(lvl, lvl.designSlots), `L${n}: non vincibile con ${lvl.designSlots} slot`);
  assert.ok(lvl.designSlots <= SLOT_COUNT);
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
  const order = computeRemovalOrder(grid, lvl.cols, lvl.rows, rnd, lvl.obstacles);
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
  const res = rearrange(grid, lvl.cols, lvl.rows, rest, pr, rnd, lvl.obstacles);
  assert.ok(res, `L${n}: Disporre non trova una disposizione`);
  const moved = grid.map((v) => ({ ...v, ...res.find((r) => r.id === v.id) }));
  const seen = new Set();
  for (const v of moved) for (const [x, y] of vehicleCells(v)) {
    assert.ok(x >= 0 && y >= 0 && x < lvl.cols && y < lvl.rows, `L${n}: Disporre fuori griglia`);
    assert.ok(!seen.has(x + ',' + y), `L${n}: Disporre sovrappone`); seen.add(x + ',' + y);
  }
  assert.ok(computeRemovalOrder(moved, lvl.cols, lvl.rows, rnd, lvl.obstacles), `L${n}: Disporre senza ordine di uscita`);
  boosterChecks++;
}
console.log(`OK: booster verificati su ${boosterChecks} livelli`);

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
