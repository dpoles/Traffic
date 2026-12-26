// Sorprese che spezzano la monotonia: veicoli "?" a colore nascosto, regali volanti, ruota della fortuna. Modulo puro.

export const MYSTERY_FROM = 4; // primo livello con veicoli a sorpresa

// sceglie quali veicoli nascondono il colore: solo normali e non liberi all'inizio (i liberi si scoprirebbero subito)
export function pickHidden(n, vehicles, isFree, rnd) {
  if (n < MYSTERY_FROM) return [];
  const cand = vehicles.filter((v) => !v.wild && !v.special && !isFree(v)).map((v) => v.id);
  const want = Math.min(cand.length, 8, Math.max(2, Math.round(vehicles.length * 0.22)));
  const out = [];
  while (out.length < want) out.push(cand.splice(Math.floor(rnd() * cand.length), 1)[0]);
  return out;
}

// regali volanti: quando passano e quanti al massimo per livello (ai livelli bonus piovono)
export const giftPlan = (bonus) => (bonus ? { first: 5, min: 7, max: 11, count: 7 } : { first: 14, min: 22, max: 34, count: 4 });

export function giftReward(rnd) {
  const r = rnd();
  if (r < 0.55) return { coins: 10 + 5 * Math.floor(rnd() * 4) };
  if (r < 0.7) return { coins: 40 };
  const keys = ['hint', 'hint', 'shuffle', 'arrange', 'vip', 'turret'];
  return { inv: keys[Math.floor(rnd() * keys.length)] };
}

// ruota della fortuna: otto spicchi uguali, tutti con la stessa probabilità. `mult` moltiplica le monete del livello.
export const WHEEL = [
  { label: '×2', mult: 2, color: '#ff5d73' },
  { label: '+20', coins: 20, color: '#ffb02e' },
  { label: '+1 💡', inv: 'hint', color: '#3fbf6a' },
  { label: '×3', mult: 3, color: '#2f86f0' },
  { label: '+40', coins: 40, color: '#9b5de5' },
  { label: '+1 🎲', inv: 'shuffle', color: '#ff7ab6' },
  { label: '+60', coins: 60, color: '#12b5a5' },
  { label: '×5', mult: 5, color: '#e0192f' },
];

export const spinWheel = (rnd) => Math.floor(rnd() * WHEEL.length);

// cosa si guadagna in più: monete aggiuntive (oltre a quelle del livello) e/o un bonus
export function wheelGain(i, levelCoins) {
  const p = WHEEL[i];
  return { coins: p.mult ? levelCoins * (p.mult - 1) : p.coins || 0, inv: p.inv || null };
}

// angolo (gradi, senso orario) a cui fermare il disco perché lo spicchio i finisca sotto la freccia in alto
export function wheelAngle(i, turns = 5, jitter = 0) {
  const step = 360 / WHEEL.length;
  return 360 * turns + 360 - (i * step + step / 2 + jitter * step * 0.35);
}
