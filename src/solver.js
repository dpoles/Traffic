// Risolutore per i suggerimenti (e per verificare Disporre): dato lo stato REALE della partita (griglia, anello, rami, slot),
// cerca con il modello dell'anello (ringmodel.js) una sequenza di mosse che porta alla vittoria e restituisce la prima mossa.
// Non usa il "piano di progetto" del livello: vale da qualunque situazione in cui il giocatore si sia messo.
import { RING_CAP, boardStep } from './ringmodel.js';
import { pathCells, vehicleCells, WILD } from './levelgen.js';

// stato: {
//   cols, rows,
//   vehicles: [{id,type,cap,color,wild,special,x,y,horiz,dir,len}]  veicoli ancora in griglia
//   ring: [colori]                                                 passeggeri sull'anello
//   queue: [colori]                                                passeggeri nei rami, nell'ordine in cui rientrano
//   parked: [{color,wild,left}]                                    veicoli parcheggiati (left = posti ancora da riempire)
//   slots: numero di slot attivi
// }

function prepare(st) {
  const vs = st.vehicles;
  const bit = vs.map((_, i) => 1n << BigInt(i));
  const cellOwner = new Map();
  vs.forEach((v, i) => { for (const [x, y] of vehicleCells(v)) cellOwner.set(x + ',' + y, i); });
  const vMask = vs.map(() => 0n); // veicoli da togliere prima che questo possa uscire
  const hMask = vs.map(() => 0n); // quelli che non sono auto (l'ambulanza scavalca le auto)
  const bMask = vs.map(() => 0n); // veicoli sulla strada in retromarcia (taxi)
  vs.forEach((v, i) => {
    for (const [x, y] of pathCells(v, st.cols, st.rows)) {
      const w = cellOwner.get(x + ',' + y);
      if (w !== undefined && w !== i) { vMask[i] |= bit[w]; if (vs[w].type !== 'car') hMask[i] |= bit[w]; }
    }
    if (v.special === 'taxi') {
      for (const [x, y] of pathCells({ ...v, dir: -v.dir }, st.cols, st.rows)) {
        const w = cellOwner.get(x + ',' + y);
        if (w !== undefined && w !== i) bMask[i] |= bit[w];
      }
    }
  });
  return { vs, bit, vMask, hMask, bMask };
}

// veicolo libero dato lo stato (gone = veicoli già usciti); la polizia salta il traffico
function isFree(P, i, gone) {
  const m = P.vMask[i];
  if ((m & gone) === m) return true;
  switch (P.vs[i].special) {
    case 'police': return true;
    case 'ambulance': return (P.hMask[i] & gone) === P.hMask[i];
    case 'fire': { const rest = m & ~gone; return (rest & (rest - 1n)) === 0n; }
    case 'taxi': return (P.bMask[i] & gone) === P.bMask[i];
    default: return false;
  }
}

function boardAll(s) {
  // come settle() ma con i rami come coda `queue` (indice s.next)
  for (let guard = 0; guard < 100000; guard++) {
    const m = boardStep(s);
    let filled = 0;
    while (s.ringTotal < RING_CAP && s.next < s.belt.length) {
      const c = s.belt[s.next++];
      s.ring[c] = (s.ring[c] || 0) + 1;
      s.ringTotal++;
      filled++;
    }
    if (!m && !filled) break;
  }
}

function cloneS(s) {
  return { belt: s.belt, next: s.next, ring: { ...s.ring }, ringTotal: s.ringTotal, avail: { ...s.avail }, need: { ...s.need }, parked: s.parked.map((e) => ({ ...e })), slots: s.slots };
}

function startState(st) {
  const ring = {};
  let ringTotal = 0;
  const avail = {};
  for (const c of st.ring) { ring[c] = (ring[c] || 0) + 1; ringTotal++; avail[c] = (avail[c] || 0) + 1; }
  for (const c of st.queue) avail[c] = (avail[c] || 0) + 1;
  const need = {};
  for (const e of st.parked) if (!e.wild) need[e.color] = (need[e.color] || 0) + e.left;
  for (const v of st.vehicles) if (!v.wild) need[v.color] = (need[v.color] || 0) + v.cap;
  return { belt: st.queue, next: 0, ring, ringTotal, avail, need, parked: st.parked.map((e) => ({ color: e.wild ? WILD : e.color, wild: !!e.wild, left: e.left })), slots: st.slots };
}

function park(s, v) {
  s.parked.push({ color: v.wild ? WILD : v.color, wild: !!v.wild, left: v.cap });
  if (!v.wild) { /* need già conta questo veicolo */ }
}

function keyOf(gone, s) {
  const r = Object.keys(s.ring).sort().map((c) => c + ':' + s.ring[c]).join(',');
  const p = s.parked.map((e) => e.color + ':' + e.left).sort().join(',');
  return gone.toString(36) + '|' + s.next + '|' + r + '|' + p;
}

// Cerca una sequenza vincente. Restituisce { status: 'win' | 'lost' | 'unknown', line: [id...], first, ... }
//  - 'win': trovata una sequenza di mosse che vince (line = id dei veicoli da toccare, in ordine)
//  - 'lost': esplorato tutto: da qui non si può più vincere
//  - 'unknown': budget di tempo/nodi finito senza una risposta; `first` è la mossa che sembra migliore
export function solve(st, opts = {}) {
  const maxNodes = opts.maxNodes ?? 60000;
  const deadline = Date.now() + (opts.ms ?? 350);
  const P = prepare(st);
  const n = P.vs.length;
  const s0 = startState(st);
  boardAll(s0);
  const goneAll = (1n << BigInt(n)) - 1n;
  const dead = new Set();
  let nodes = 0, aborted = false;
  const line = [];

  const rec = (s, gone) => {
    if (gone === goneAll) return s.parked.length === 0 || (boardAll(s), s.parked.length === 0);
    if (s.parked.length >= s.slots) return false;
    if (++nodes > maxNodes || ((nodes & 255) === 0 && Date.now() > deadline)) { aborted = true; return false; }
    const key = keyOf(gone, s);
    if (dead.has(key)) return false;
    // candidati: veicoli liberi, ordinati per convenienza (chi carica subito, chi libera veicoli con passeggeri già sull'anello)
    const cands = [];
    for (let i = 0; i < n; i++) {
      if (gone & P.bit[i] || !isFree(P, i, gone)) continue;
      const v = P.vs[i];
      const imm = v.wild ? 0 : Math.min(v.cap, s.ring[v.color] || 0);
      const g2 = gone | P.bit[i];
      let gain = 0;
      for (let j = 0; j < n; j++) {
        if (j === i || g2 & P.bit[j] || P.vs[j].wild) continue;
        if (!isFree(P, j, gone) && isFree(P, j, g2)) gain += Math.min(P.vs[j].cap, s.ring[P.vs[j].color] || 0);
      }
      cands.push({ i, k: imm * 1.0 + gain * 0.9 + (v.wild ? 0.3 : 0) });
    }
    if (!cands.length) { dead.add(key); return false; }
    cands.sort((a, b) => b.k - a.k);
    for (const { i } of cands) {
      const v = P.vs[i];
      const s2 = cloneS(s);
      park(s2, v);
      boardAll(s2);
      line.push(i);
      if (rec(s2, gone | P.bit[i])) return true;
      line.pop();
      if (aborted) return false;
    }
    dead.add(key);
    return false;
  };

  if (n === 0) return { status: 'win', line: [], first: null, nodes: 0 };
  const ok = rec(s0, 0n);
  if (ok) return { status: 'win', line: line.map((i) => P.vs[i].id), first: P.vs[line[0]].id, nodes };
  if (aborted) {
    // nessuna risposta sicura: mossa "migliore" per euristica
    let best = null, bk = -Infinity;
    for (let i = 0; i < n; i++) {
      if (!isFree(P, i, 0n)) continue;
      const v = P.vs[i];
      const k = v.wild ? 0.3 : Math.min(v.cap, s0.ring[v.color] || 0);
      if (k > bk) { bk = k; best = i; }
    }
    return { status: 'unknown', line: [], first: best === null ? null : P.vs[best].id, nodes };
  }
  return { status: 'lost', line: [], first: null, nodes };
}

// Spiega una mossa con parole semplici (usato dal suggerimento): quanti passeggeri salgono subito, cosa si libera.
export function explainMove(st, id) {
  const P = prepare(st);
  const i = P.vs.findIndex((v) => v.id === id);
  if (i < 0) return { imm: 0, unlocks: [] };
  const v = P.vs[i];
  const ringCount = {};
  for (const c of st.ring) ringCount[c] = (ringCount[c] || 0) + 1;
  const imm = v.wild ? 0 : Math.min(v.cap, ringCount[v.color] || 0);
  const unlocks = [];
  for (let j = 0; j < P.vs.length; j++) {
    if (j === i) continue;
    if (!isFree(P, j, 0n) && isFree(P, j, P.bit[i])) unlocks.push({ id: P.vs[j].id, color: P.vs[j].color, wild: !!P.vs[j].wild, onRing: P.vs[j].wild ? 0 : Math.min(P.vs[j].cap, ringCount[P.vs[j].color] || 0) });
  }
  return { imm, full: imm >= v.cap, unlocks, special: v.special };
}
