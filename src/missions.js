// Premi giornalieri e missioni. Modulo puro (nessun accesso a DOM o a localStorage): lavora su un oggetto `profile`
// che il gioco salva nel browser. Il "giorno" è la data locale del dispositivo.
//
// profile.daily    = { last: 'AAAA-MM-GG' (ultimo giorno ritirato), streak: giorni consecutivi ritirati }
// profile.missions = { day: 'AAAA-MM-GG', list: [{ id, goal, progress, claimed, rw }], chestClaimed }
//   rw = premio { coins?, inv?: { bonus: quantità } }

// ---- premio giornaliero: ciclo di 7 giorni, il settimo è il premio grosso ----
export const DAILY_REWARDS = [
  { coins: 30 },
  { coins: 40 },
  { inv: { hint: 2 } },
  { coins: 60 },
  { inv: { arrange: 1 }, coins: 20 },
  { coins: 90 },
  { coins: 150, inv: { vip: 1, turret: 1 } },
];

// bonus extra per chi completa tutte e tre le missioni del giorno
export const CHEST_REWARD = { coins: 80, inv: { shuffle: 1 } };

// ---- modelli di missione ----
// ev: evento che la fa avanzare; goals/coins: obiettivo e monete per fascia del giocatore (0 principiante, 1 esperto, 2 veterano)
// minLevel: livello massimo sbloccato richiesto perché la missione sia fattibile
export const MISSION_TEMPLATES = [
  { id: 'levels', ev: 'levels', goals: [2, 3, 4], coins: [40, 60, 80], text: (n) => (n === 1 ? 'Completa un livello' : `Completa ${n} livelli`) },
  { id: 'passengers', ev: 'passengers', goals: [150, 300, 500], coins: [30, 45, 60], text: (n) => `Fai salire ${n} passeggeri` },
  { id: 'vehicles', ev: 'vehicles', goals: [12, 25, 40], coins: [30, 45, 60], text: (n) => `Fai partire ${n} veicoli` },
  { id: 'points', ev: 'points', goals: [1500, 4000, 12000], coins: [40, 60, 80], text: (n) => `Totalizza ${n} punti` },
  { id: 'noboost', ev: 'noboost', goals: [1, 1, 2], coins: [50, 60, 80], minLevel: 2, text: (n) => (n === 1 ? 'Vinci un livello senza usare bonus' : `Vinci ${n} livelli senza usare bonus`) },
  { id: 'clean', ev: 'clean', goals: [1, 2, 2], coins: [40, 55, 70], minLevel: 2, text: (n) => (n === 1 ? 'Vinci un livello senza errori' : `Vinci ${n} livelli senza errori`) },
  { id: 'perfect', ev: 'perfect', goals: [1, 1, 2], coins: [60, 80, 100], boost: 'hint', minLevel: 3, text: (n) => (n === 1 ? 'Ottieni 3 stelle in un livello' : `Ottieni 3 stelle in ${n} livelli`) },
  { id: 'hard', ev: 'hard', goals: [1, 1, 2], coins: [70, 90, 120], boost: 'shuffle', minLevel: 13, text: (n) => (n === 1 ? 'Vinci un livello Difficile o più' : `Vinci ${n} livelli Difficile o più`) },
  { id: 'booster', ev: 'booster', goals: [1, 2, 3], coins: [30, 40, 50], text: (n) => (n === 1 ? 'Usa un bonus' : `Usa ${n} bonus`) },
  { id: 'police', ev: 'police', goals: [1, 2, 3], coins: [40, 55, 70], minLevel: 8, text: (n) => (n === 1 ? 'Fai saltare la polizia una volta' : `Fai saltare la polizia ${n} volte`) },
];
export const MISSIONS_PER_DAY = 3;
const byId = new Map(MISSION_TEMPLATES.map((t) => [t.id, t]));

// ---- date ----
const pad = (n) => String(n).padStart(2, '0');
export function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function prevDayKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d - 1));
}
// millisecondi alla mezzanotte locale (quando arrivano premio e missioni nuovi)
export function msUntilReset(now = new Date()) {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next - now;
}

function rng(seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) { h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function give(profile, reward) {
  if (!reward) return;
  if (reward.coins) profile.coins = (profile.coins || 0) + reward.coins;
  if (reward.inv) {
    profile.inv = profile.inv || {};
    for (const [k, n] of Object.entries(reward.inv)) profile.inv[k] = (profile.inv[k] || 0) + n;
  }
}

// ---- premio giornaliero ----
function ensureDaily(profile) {
  const d = profile.daily && typeof profile.daily === 'object' ? profile.daily : {};
  profile.daily = { last: typeof d.last === 'string' ? d.last : '', streak: Number.isFinite(d.streak) ? Math.max(0, d.streak) : 0 };
  return profile.daily;
}

// Stato del premio di oggi. index = posizione nel ciclo (0..6) del premio che si ritira ora (o già ritirato oggi).
export function dailyStatus(profile, now = new Date()) {
  const d = ensureDaily(profile);
  const today = dayKey(now);
  // data di sistema indietro rispetto all'ultimo ritiro: non si può ritirare di nuovo
  const claimed = d.last >= today && d.last !== '';
  let streak = d.streak;
  if (!claimed && d.last !== prevDayKey(today)) streak = 0; // un giorno saltato azzera la serie
  const index = claimed ? (d.streak - 1 + 7) % 7 : streak % 7;
  return { today, claimed, streak: claimed ? d.streak : streak, index, reward: DAILY_REWARDS[index], rewards: DAILY_REWARDS };
}

export function claimDaily(profile, now = new Date()) {
  const st = dailyStatus(profile, now);
  if (st.claimed) return null;
  give(profile, st.reward);
  profile.daily = { last: st.today, streak: st.streak + 1 };
  return st.reward;
}

// ---- missioni ----
// fascia del giocatore dal livello più avanzato sbloccato
export const tierOf = (maxLevel) => (maxLevel < 6 ? 0 : maxLevel < 20 ? 1 : 2);

function makeMissions(today, maxLevel) {
  const r = rng('missioni-' + today);
  const tier = tierOf(maxLevel);
  const pool = MISSION_TEMPLATES.filter((t) => !t.minLevel || maxLevel >= t.minLevel);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, MISSIONS_PER_DAY).map((t) => {
    const rw = { coins: t.coins[tier] };
    if (t.boost) rw.inv = { [t.boost]: 1 };
    return { id: t.id, goal: t.goals[tier], progress: 0, claimed: false, rw };
  });
}

// Garantisce che le missioni siano quelle di oggi (le rigenera a mezzanotte). Restituisce profile.missions.
export function ensureMissions(profile, now = new Date(), maxLevel = 1) {
  const today = dayKey(now);
  const m = profile.missions;
  const valid = m && typeof m === 'object' && Array.isArray(m.list) && m.list.length && m.list.every((x) => byId.has(x.id) && Number.isFinite(x.goal));
  if (!valid || (m.day < today)) {
    profile.missions = { day: today, list: makeMissions(today, maxLevel), chestClaimed: false };
  }
  return profile.missions;
}

export const missionText = (m) => byId.get(m.id).text(m.goal);
export const missionDone = (m) => m.progress >= m.goal;
export const allMissionsDone = (profile) => !!profile.missions && profile.missions.list.every(missionDone);

// Un evento di gioco fa avanzare le missioni di quel tipo. Restituisce le missioni appena completate.
export function recordEvent(profile, ev, amount = 1, now = new Date(), maxLevel = 1) {
  const ms = ensureMissions(profile, now, maxLevel);
  const done = [];
  for (const m of ms.list) {
    if (byId.get(m.id).ev !== ev || missionDone(m)) continue;
    m.progress = Math.min(m.goal, m.progress + amount);
    if (missionDone(m)) done.push(m);
  }
  return done;
}

// Livello vinto: info = { stars (difficoltà 1-5), perf (1-3), clean, noBoost, points }
export function recordWin(profile, info, now = new Date(), maxLevel = 1) {
  const done = [];
  const add = (ev, n = 1) => done.push(...recordEvent(profile, ev, n, now, maxLevel));
  add('levels');
  add('points', Math.max(0, Math.round(info.points || 0)));
  if (info.noBoost) add('noboost');
  if (info.clean) add('clean');
  if (info.perf >= 3) add('perfect');
  if (info.stars >= 3) add('hard');
  return done;
}

export function claimMission(profile, index, now = new Date(), maxLevel = 1) {
  const ms = ensureMissions(profile, now, maxLevel);
  const m = ms.list[index];
  if (!m || !missionDone(m) || m.claimed) return null;
  m.claimed = true;
  give(profile, m.rw);
  return m.rw;
}

export function claimChest(profile, now = new Date(), maxLevel = 1) {
  const ms = ensureMissions(profile, now, maxLevel);
  if (ms.chestClaimed || !allMissionsDone(profile)) return null;
  ms.chestClaimed = true;
  give(profile, CHEST_REWARD);
  return CHEST_REWARD;
}

// quanti premi aspettano di essere ritirati (per il pallino sul pulsante)
export function claimable(profile, now = new Date(), maxLevel = 1) {
  let n = dailyStatus(profile, now).claimed ? 0 : 1;
  const ms = ensureMissions(profile, now, maxLevel);
  n += ms.list.filter((m) => missionDone(m) && !m.claimed).length;
  if (allMissionsDone(profile) && !ms.chestClaimed) n++;
  return n;
}
