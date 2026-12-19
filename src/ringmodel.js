// Modello astratto (senza animazioni) del gioco reale: anello + rami.
// L'anello contiene al massimo RING_CAP passeggeri; ogni volta che qualcuno sale, i rami (prima il sinistro, poi il destro:
// in pratica il resto del nastro in ordine) riempiono i vuoti. Un passeggero dell'anello sale su un veicolo parcheggiato
// del suo colore (il parcheggiato da più tempo con posti liberi); i jolly prendono solo gli "extra" (vedi tryBoard in main.js).
export const RING_CAP = 90;

// stato: { belt, next, ring{color:n}, ringTotal, avail{color:n}, need{color:n}, parked[{color,wild,left}], slots }
//  - belt/next: nastro e indice del prossimo passeggero ancora nei rami
//  - avail: passeggeri ancora in gioco per colore (anello + rami); need: posti ancora da riempire sui veicoli colorati (anche in griglia)

// fa salire dall'anello tutto il possibile (senza rifornire dai rami); restituisce quanti sono saliti
export function boardStep(s) {
  let moved = 0;
  for (let again = true; again;) {
    again = false;
    for (const e of s.parked) {
      if (e.wild || e.left <= 0) continue;
      const t = Math.min(e.left, s.ring[e.color] || 0);
      if (t > 0) { s.ring[e.color] -= t; s.ringTotal -= t; s.avail[e.color] -= t; s.need[e.color] -= t; e.left -= t; moved += t; again = true; }
    }
    for (const e of s.parked) {
      if (!e.wild || e.left <= 0) continue;
      for (const c in s.ring) {
        const extra = (s.avail[c] || 0) - (s.need[c] || 0);
        const t = Math.min(e.left, s.ring[c] || 0, extra);
        if (t > 0) { s.ring[c] -= t; s.ringTotal -= t; s.avail[c] -= t; e.left -= t; moved += t; again = true; }
        if (e.left <= 0) break;
      }
    }
  }
  if (moved) s.parked = s.parked.filter((e) => e.left > 0);
  return moved;
}

// punto fisso: sale chi può salire, i rami riempiono i vuoti, e così via
export function settle(s) {
  let moved = 0;
  for (let guard = 0; guard < 100000; guard++) {
    const m = boardStep(s);
    moved += m;
    if (m) s.laps = (s.laps || 0) + 1; // un "giro" dell'anello: serve per stimare la durata (vedi planSeconds)
    let filled = 0;
    while (s.ringTotal < RING_CAP && s.next < s.belt.length) {
      const c = s.belt[s.next++];
      s.ring[c] = (s.ring[c] || 0) + 1;
      s.ringTotal++;
      filled++;
    }
    if (!m && !filled) break;
  }
  return moved;
}
