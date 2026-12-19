// Simulatore "astratto" del gioco reale (anello + rami), senza animazioni, per misurare quanto è difficile un livello.
// L'anello contiene al massimo RING_CAP passeggeri (i primi del nastro); ogni volta che qualcuno sale, i rami
// (prima il sinistro, poi il destro: in pratica il resto del nastro in ordine) riempiono i vuoti.
// Un passeggero dell'anello sale su un veicolo parcheggiato del suo colore (il parcheggiato da più tempo con posti liberi);
// i jolly prendono solo gli "extra" (vedi tryBoard in main.js). Si perde se gli slot sono pieni e non sale più nessuno.
import { freeVehicles, pathCells, SLOT_COUNT, WILD } from './levelgen.js';
import { RING_CAP, settle } from './ringmodel.js';
export { RING_CAP, settle };

export function makeRingState(lvl) {
  const total = lvl.belt.length;
  const fill = Math.min(Math.max(Math.round(total * lvl.ringShare), 40), total, RING_CAP);
  const ring = {};
  let ringTotal = 0;
  for (let i = 0; i < fill; i++) { ring[lvl.belt[i]] = (ring[lvl.belt[i]] || 0) + 1; ringTotal++; }
  const avail = {};
  for (const c of lvl.belt) avail[c] = (avail[c] || 0) + 1;
  const need = {};
  for (const v of lvl.vehicles) if (!v.wild) need[v.color] = (need[v.color] || 0) + v.cap;
  return { belt: lvl.belt, next: fill, ring, ringTotal, avail, need, parked: [], slots: SLOT_COUNT };
}

export function parkVehicle(s, v) {
  s.parked.push({ color: v.wild ? WILD : v.color, wild: !!v.wild, left: v.cap });
}

// quanti passeggeri salirebbero subito se questo veicolo venisse parcheggiato ora
function immediate(s, v) {
  if (v.wild) return 0;
  return Math.min(v.cap, s.ring[v.color] || 0);
}

// Gioca una partita completa con una "strategia" e dice se si vince.
// policy: 'random' (tocca a caso tra i veicoli liberi) | 'greedy' (sceglie quello che fa salire più passeggeri subito)
export function playLevel(lvl, policy, rnd, noise = 0) {
  const s = makeRingState(lvl);
  const left = lvl.vehicles.slice();
  let obs = lvl.obstacles.slice();
  settle(s);
  while (left.length) {
    if (s.parked.length >= s.slots) return false; // slot pieni e nessuno può salire: sconfitta
    const free = freeVehicles(left, obs, lvl.cols, lvl.rows);
    if (!free.length) return false;
    let pick;
    if (policy === 'random') pick = free[Math.floor(rnd() * free.length)];
    else if (policy === 'smart') {
      // giocatore che ragiona: preferisce chi carica subito molti passeggeri o chi libera veicoli i cui colori sono già sull'anello
      const cur = new Set(free);
      let bs = -Infinity;
      for (const v of free) {
        const rest = left.filter((u) => u !== v);
        const after = freeVehicles(rest, v.special === 'plow' ? obs.filter((o) => !pathCells(v, lvl.cols, lvl.rows).some(([x, y]) => x === o.x && y === o.y)) : obs, lvl.cols, lvl.rows);
        let gain = 0;
        for (const u of after) if (!cur.has(u) && !u.wild) gain += Math.min(u.cap, s.ring[u.color] || 0);
        const k = immediate(s, v) + gain + rnd() * noise + (v.wild ? 0.5 : 0);
        if (k > bs) { bs = k; pick = v; }
      }
    } else {
      let bs = -Infinity;
      for (const v of free) {
        const k = immediate(s, v) + rnd() * noise + (v.wild ? 0.5 : 0);
        if (k > bs) { bs = k; pick = v; }
      }
    }
    left.splice(left.indexOf(pick), 1);
    if (pick.special === 'plow') {
      const gone = new Set(pathCells(pick, lvl.cols, lvl.rows).map(([x, y]) => x + ',' + y));
      obs = obs.filter((o) => !gone.has(o.x + ',' + o.y));
    }
    parkVehicle(s, pick);
    settle(s);
  }
  return s.parked.length === 0 && s.ringTotal === 0 && s.next >= s.belt.length;
}

// Esegue il piano di progetto (ordine di uscita del livello) e verifica che vinca nel modello reale
export function playPlan(lvl) {
  const s = makeRingState(lvl);
  settle(s);
  for (const id of lvl.order) {
    if (s.parked.length >= s.slots) return false;
    parkVehicle(s, lvl.vehicles[id]);
    settle(s);
  }
  return s.parked.length === 0 && s.ringTotal === 0 && s.next >= s.belt.length;
}

// Durata stimata (secondi) del piano di progetto: ogni giro dell'anello fa salire chi ha già un veicolo pronto
export const LAP_SECONDS = 9.1; // perimetro dell'anello / velocità (vedi belt.js)
export function planSeconds(lvl) {
  const s = makeRingState(lvl);
  settle(s);
  for (const id of lvl.order) {
    parkVehicle(s, lvl.vehicles[id]);
    settle(s);
  }
  return (s.laps || 0) * LAP_SECONDS + lvl.order.length * 1.2;
}

// Difficoltà misurata: percentuale di vittorie con le due strategie (più è bassa, più è difficile)
// Misura "a rate": prima solo chi gioca d'istinto, e solo se supera la soglia anche chi ragiona (più costoso). Se già
// dopo pochi tentativi l'istinto vince troppo, si ferma subito.
export function measureFast(lvl, mulberry32, trials, seed, maxGreedy) {
  const rnd = mulberry32(seed);
  let g = 0, done = 0;
  for (; done < trials; done++) {
    if (playLevel(lvl, 'greedy', rnd, 1.5)) g++;
    // anche vincendo tutte le partite restanti non si scenderebbe sotto la soglia: inutile continuare
    if (g / trials > maxGreedy + 0.2) return { greedy: g / Math.max(1, done + 1), smart: 0, skipped: true };
  }
  let m = 0;
  for (let i = 0; i < trials; i++) if (playLevel(lvl, 'smart', rnd, 1.5)) m++;
  return { greedy: g / trials, smart: m / trials };
}

export function measure(lvl, mulberry32, trials = 40, seed = 1) {
  const rnd = mulberry32(seed);
  let r = 0, g = 0, m = 0;
  for (let i = 0; i < trials; i++) {
    if (playLevel(lvl, 'random', rnd)) r++;
    if (playLevel(lvl, 'greedy', rnd, 1.5)) g++;
    if (playLevel(lvl, 'smart', rnd, 1.5)) m++;
  }
  return { random: r / trials, greedy: g / trials, smart: m / trials };
}
