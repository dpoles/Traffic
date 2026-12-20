// Collezione: vernici per i veicoli, cappelli per i passeggeri e album dei passeggeri speciali. Modulo puro sul profilo.
//   profile.coll = { own: { id: true }, skin: 'standard', hat: 'none', specials: { vip: n, kid: n, rock: n }, album: { skins, hats, specials } }
export const SKINS = [
  { id: 'standard', name: 'Standard', desc: 'Vernice normale', price: 0, swatch: 'linear-gradient(135deg,#5db4ff,#2f86f0)' },
  { id: 'lucida', name: 'Lucida', desc: 'Riflessi brillanti', price: 150, swatch: 'linear-gradient(135deg,#fff,#5db4ff 40%,#1b5cb3)' },
  { id: 'opaca', name: 'Opaca', desc: 'Satinata, senza riflessi', price: 120, swatch: 'linear-gradient(135deg,#8aa3bd,#5d7691)' },
  { id: 'neon', name: 'Neon', desc: 'I colori si accendono', price: 250, swatch: 'linear-gradient(135deg,#7dfff0,#ff4ad8)' },
  { id: 'caramella', name: 'Caramella', desc: 'Smalto con vernice trasparente', price: 300, swatch: 'linear-gradient(135deg,#ffd1f0,#ff6fb5 50%,#a01c78)' },
];
export const HATS = [
  { id: 'none', name: 'Nessuno', desc: 'A testa nuda', price: 0, ico: '🙂' },
  { id: 'cone', name: 'Festa', desc: 'Cappellino a cono', price: 80, ico: '🎉' },
  { id: 'cap', name: 'Berretto', desc: 'Con la visiera', price: 100, ico: '🧢' },
  { id: 'flower', name: 'Fiore', desc: 'Un fiore sulla testa', price: 100, ico: '🌼' },
  { id: 'tophat', name: 'Cilindro', desc: 'Molto elegante', price: 140, ico: '🎩' },
  { id: 'santa', name: 'Babbo', desc: 'Cappello rosso con pon-pon', price: 160, ico: '🎅' },
];
// passeggeri speciali: sulla folla ne compare qualcuno ogni tanto; salendo danno un premio
export const SPECIALS = [
  { id: 'vip', name: 'VIP', ico: '👑', desc: '+8 monete', reward: { coins: 8 }, weight: 0.5 },
  { id: 'kid', name: 'Bimbo col palloncino', ico: '🎈', desc: '+150 punti', reward: { points: 150 }, weight: 0.35 },
  { id: 'rock', name: 'Rockstar', ico: '🎸', desc: '+1 Aiuto', reward: { inv: { hint: 1 } }, weight: 0.15 },
];
// premio per aver completato una sezione dell'album
export const ALBUM_REWARDS = { skins: { coins: 120 }, hats: { coins: 150 }, specials: { coins: 100, inv: { shuffle: 1 } } };
export const ALBUM_NAMES = { skins: 'Vernici', hats: 'Cappelli', specials: 'Passeggeri speciali' };

const ITEMS = { skin: SKINS, hat: HATS };
export function ensureColl(profile) {
  const c = profile.coll && typeof profile.coll === 'object' ? profile.coll : {};
  c.own = c.own && typeof c.own === 'object' ? c.own : {};
  c.own.standard = true; c.own.none = true;
  if (!SKINS.some((s) => s.id === c.skin && c.own[s.id])) c.skin = 'standard';
  if (!HATS.some((s) => s.id === c.hat && c.own[s.id])) c.hat = 'none';
  c.specials = c.specials && typeof c.specials === 'object' ? c.specials : {};
  c.album = c.album && typeof c.album === 'object' ? c.album : {};
  profile.coll = c;
  return c;
}
const find = (kind, id) => ITEMS[kind]?.find((x) => x.id === id);

export function buyItem(profile, kind, id) {
  const c = ensureColl(profile);
  const it = find(kind, id);
  if (!it || c.own[id] || (profile.coins || 0) < it.price) return false;
  profile.coins -= it.price;
  c.own[id] = true;
  return true;
}
export function equipItem(profile, kind, id) {
  const c = ensureColl(profile);
  if (!find(kind, id) || !c.own[id]) return false;
  c[kind] = id;
  return true;
}

export function albumProgress(profile) {
  const c = ensureColl(profile);
  return {
    skins: { have: SKINS.filter((s) => c.own[s.id]).length, total: SKINS.length },
    hats: { have: HATS.filter((s) => c.own[s.id]).length, total: HATS.length },
    specials: { have: SPECIALS.filter((s) => c.specials[s.id] > 0).length, total: SPECIALS.length },
  };
}
// Assegna i premi delle sezioni appena completate (una volta sola). Restituisce l'elenco delle sezioni.
export function checkAlbum(profile) {
  const c = ensureColl(profile);
  const prog = albumProgress(profile);
  const done = [];
  for (const k of Object.keys(prog)) {
    if (prog[k].have >= prog[k].total && !c.album[k]) {
      c.album[k] = true;
      const rw = ALBUM_REWARDS[k];
      if (rw.coins) profile.coins = (profile.coins || 0) + rw.coins;
      for (const [b, n] of Object.entries(rw.inv || {})) { profile.inv = profile.inv || {}; profile.inv[b] = (profile.inv[b] || 0) + n; }
      done.push(k);
    }
  }
  return done;
}

// un passeggero speciale è salito: registra la scoperta
export function recordSpecial(profile, type) {
  const c = ensureColl(profile);
  const first = !(c.specials[type] > 0);
  c.specials[type] = (c.specials[type] || 0) + 1;
  return first;
}

// Passeggeri speciali di un livello: indice nel nastro -> tipo. Pochi (circa uno ogni 70), dal livello 2.
export function pickSpecials(n, total, rnd) {
  const out = new Map();
  if (n < 2 || total < 20) return out;
  const count = Math.max(1, Math.min(8, Math.round(total / 70)));
  let guard = 0;
  while (out.size < count && guard++ < 200) {
    const i = Math.floor(rnd() * total);
    if (out.has(i)) continue;
    let r = rnd(), t = SPECIALS[SPECIALS.length - 1].id;
    for (const s of SPECIALS) { if ((r -= s.weight) < 0) { t = s.id; break; } }
    out.set(i, t);
  }
  return out;
}
