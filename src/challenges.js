// Sfide a tempo dentro il livello: compaiono ogni tanto, hanno un obiettivo breve e un premio. Modulo puro (nessun DOM).
//  type: 'passengers' (fai salire N passeggeri) | 'vehicles' (fai partire N veicoli) | 'clean' (fai partire N veicoli senza errori)
export const FIRST_AT = 25; // secondi di gioco prima della prima sfida
export const GAP = 35; // secondi tra la fine di una sfida e la successiva
export const MAX_PER_LEVEL = 3;
export const MIN_LEVEL = 3;

export function makeChallenge(n, rnd) {
  const r = rnd();
  // ritmi misurati giocando con il risolutore: ~1.2 passeggeri/s ai primi livelli, ~0.9 ai livelli alti, un veicolo ogni 8-16 s.
  // Gli obiettivi chiedono circa il 60% di quel ritmo: si riesce solo se si è svelti e si lascia l'anello sempre ben servito.
  const rate = n < 8 ? 1.2 : n < 20 ? 1.05 : 0.9;
  let type = r < 0.45 ? 'passengers' : r < 0.8 ? 'vehicles' : 'clean';
  if (n < 5 && type === 'clean') type = 'vehicles';
  let goal, time;
  if (type === 'passengers') { time = 25 + Math.floor(rnd() * 3) * 5; goal = Math.max(10, Math.round((rate * time * 0.6) / 5) * 5); }
  else if (type === 'vehicles') { time = 30 + Math.floor(rnd() * 3) * 5; goal = 2; }
  else { time = 40; goal = 2; }
  const reward = rnd() < 0.25 ? { inv: { hint: 1 } } : { coins: 15 + 5 * Math.min(4, Math.floor(n / 15)) + (type === 'clean' ? 10 : 0) };
  return { type, goal, time, reward, progress: 0, left: time, state: 'active' };
}

export function challengeText(c) {
  if (c.type === 'passengers') return `Fai salire ${c.goal} passeggeri`;
  if (c.type === 'vehicles') return `Fai partire ${c.goal} veicoli`;
  return `Fai partire ${c.goal} veicoli senza errori`;
}

// eventi: 'board' (un passeggero sale), 'depart' (un veicolo parte), 'mistake' (tocco su veicolo bloccato)
export function challengeEvent(c, ev) {
  if (!c || c.state !== 'active') return c;
  if (ev === 'board' && c.type === 'passengers') c.progress++;
  else if (ev === 'depart' && (c.type === 'vehicles' || c.type === 'clean')) c.progress++;
  else if (ev === 'mistake' && c.type === 'clean') c.progress = 0;
  if (c.progress >= c.goal) c.state = 'done';
  return c;
}

export function challengeTick(c, dt) {
  if (!c || c.state !== 'active') return c;
  c.left -= dt;
  if (c.left <= 0) { c.left = 0; c.state = 'failed'; }
  return c;
}

// Pianifica le sfide di un livello: restituisce il tempo (s di gioco) in cui deve partire la prossima, o null se non ce ne sono più
export function nextChallengeAt(n, done, now) {
  if (n < MIN_LEVEL || done >= MAX_PER_LEVEL) return null;
  return done === 0 ? FIRST_AT : now + GAP;
}
