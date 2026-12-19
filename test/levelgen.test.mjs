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
console.log(`OK: ${totalPass} livelli verificati`);
