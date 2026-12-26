import assert from 'node:assert/strict';
import { WORLDS, worldOf, worldIndex, isWorldStart, WORLD_SIZE } from '../src/worlds.js';
import { pickHidden, giftReward, giftPlan, WHEEL, wheelGain, wheelAngle } from '../src/surprises.js';
import { makeChallenge, challengeEvent, challengeTick, challengeText, nextChallengeAt, MAX_PER_LEVEL, FIRST_AT } from '../src/challenges.js';
import { SKINS, HATS, SPECIALS, ensureColl, buyItem, equipItem, albumProgress, checkAlbum, recordSpecial, pickSpecials } from '../src/collection.js';
import { mulberry32 } from '../src/levelgen.js';

// ---- mondi ----
assert.equal(worldOf(1).theme, 'sakura');
assert.equal(worldOf(20).theme, 'sakura');
assert.equal(worldOf(21).theme, 'spiaggia');
assert.equal(worldOf(41).theme, 'neve');
assert.equal(worldOf(61).theme, 'notte');
assert.equal(worldOf(81).theme, 'rock');
assert.equal(worldOf(101).theme, 'sakura', 'i mondi ricominciano');
assert.ok(isWorldStart(21) && !isWorldStart(20) && !isWorldStart(1) && isWorldStart(41));
assert.equal(new Set(WORLDS.map((w) => w.theme)).size, WORLDS.length);
assert.ok(worldIndex(WORLD_SIZE * 50 + 3) < WORLDS.length);
console.log('OK: mondi');

// ---- sfide ----
{
  const rnd = mulberry32(5);
  for (let n = 3; n <= 100; n += 7) for (let i = 0; i < 20; i++) {
    const c = makeChallenge(n, rnd);
    assert.ok(c.goal >= 2 && c.time >= 25 && c.time <= 40, `L${n}: sfida ${JSON.stringify(c)}`);
    assert.ok(c.reward.coins > 0 || c.reward.inv?.hint === 1);
    assert.ok(challengeText(c).length > 8);
    if (n < 5) assert.notEqual(c.type, 'clean');
    // obiettivi realistici: mai più di 0,8 passeggeri al secondo di tempo concesso ai livelli alti (il ritmo reale è ~1)
    if (c.type === 'passengers' && n >= 20) assert.ok(c.goal / c.time <= 0.8, `L${n}: troppo difficile ${c.goal}/${c.time}`);
  }
  const p = { type: 'passengers', goal: 3, time: 10, progress: 0, left: 10, state: 'active', reward: { coins: 10 } };
  challengeEvent(p, 'board'); challengeEvent(p, 'depart'); challengeEvent(p, 'board');
  assert.equal(p.progress, 2); assert.equal(p.state, 'active');
  challengeEvent(p, 'board');
  assert.equal(p.state, 'done');
  challengeEvent(p, 'board'); assert.equal(p.progress, 3, 'finita: non avanza più');
  const cl = { type: 'clean', goal: 2, time: 30, progress: 0, left: 30, state: 'active' };
  challengeEvent(cl, 'depart'); challengeEvent(cl, 'mistake'); challengeEvent(cl, 'depart');
  assert.equal(cl.progress, 1, 'un errore azzera la sfida "senza errori"');
  challengeEvent(cl, 'depart'); assert.equal(cl.state, 'done');
  const t = { type: 'vehicles', goal: 2, time: 5, progress: 0, left: 5, state: 'active' };
  challengeTick(t, 3); assert.equal(t.state, 'active');
  challengeTick(t, 3); assert.equal(t.state, 'failed');
  challengeEvent(t, 'depart'); assert.equal(t.progress, 0, 'scaduta: non avanza');
  assert.equal(nextChallengeAt(2, 0, 0), null, 'prime sfide dal livello 3');
  assert.equal(nextChallengeAt(5, 0, 0), FIRST_AT);
  assert.ok(nextChallengeAt(5, 1, 60) > 60);
  assert.equal(nextChallengeAt(5, MAX_PER_LEVEL, 100), null);
  console.log('OK: sfide a tempo');
}

// ---- collezione ----
{
  const p = { coins: 1000, inv: { hint: 0, shuffle: 0 } };
  const c = ensureColl(p);
  assert.deepEqual([c.skin, c.hat], ['standard', 'none']);
  assert.equal(equipItem(p, 'skin', 'neon'), false, 'non posseduta');
  assert.equal(buyItem(p, 'skin', 'neon'), true);
  assert.equal(p.coins, 1000 - SKINS.find((s) => s.id === 'neon').price);
  assert.equal(buyItem(p, 'skin', 'neon'), false, 'già posseduta');
  assert.equal(equipItem(p, 'skin', 'neon'), true);
  assert.equal(p.coll.skin, 'neon');
  const poor = { coins: 10 };
  assert.equal(buyItem(poor, 'hat', 'santa'), false);
  assert.equal(poor.coins, 10);
  // album: premio una sola volta, quando la sezione è completa
  for (const s of SKINS) buyItem(p, 'skin', s.id);
  const c0 = p.coins;
  assert.deepEqual(checkAlbum(p), ['skins']);
  assert.equal(p.coins, c0 + 120);
  assert.deepEqual(checkAlbum(p), [], 'premio una volta sola');
  const q = { coins: 5000, inv: { hint: 0, shuffle: 0 } };
  for (const h of HATS) buyItem(q, 'hat', h.id);
  assert.ok(checkAlbum(q).includes('hats'));
  for (const s of SPECIALS) assert.equal(recordSpecial(q, s.id), true);
  assert.equal(recordSpecial(q, 'vip'), false, 'già scoperto');
  assert.ok(checkAlbum(q).includes('specials'));
  assert.equal(q.inv.shuffle, 1);
  assert.deepEqual(albumProgress(q).specials, { have: 3, total: 3 });
  // profilo vecchio/corrotto
  assert.equal(ensureColl({ coll: { skin: 'inesistente', own: 5 } }).skin, 'standard');
  // passeggeri speciali: pochi, deterministici, mai al livello 1
  assert.equal(pickSpecials(1, 100, mulberry32(1)).size, 0);
  for (const total of [100, 300, 560]) {
    const a = pickSpecials(9, total, mulberry32(9)), b = pickSpecials(9, total, mulberry32(9));
    assert.deepEqual([...a], [...b]);
    assert.ok(a.size >= 1 && a.size <= 8 && [...a.keys()].every((i) => i >= 0 && i < total));
  }
  console.log('OK: collezione e passeggeri speciali');
}

// ---- sorprese: veicoli "?", regali, ruota ----
{
  const rnd = mulberry32(9);
  const vs = Array.from({ length: 30 }, (_, i) => ({ id: i, wild: i < 3, special: i === 3 ? 'police' : undefined }));
  const isFree = (v) => v.id % 3 === 0;
  assert.deepEqual(pickHidden(2, vs, isFree, rnd), []);
  const h = pickHidden(20, vs, isFree, rnd);
  assert.ok(h.length >= 2 && h.length <= 8 && new Set(h).size === h.length);
  for (const id of h) assert.ok(!vs[id].wild && !vs[id].special && !isFree(vs[id]), 'veicolo sorpresa non adatto ' + id);
  for (let i = 0; i < 200; i++) {
    const r = giftReward(rnd);
    assert.ok((r.coins >= 10 && r.coins <= 40) || ['hint', 'shuffle', 'arrange', 'vip', 'turret'].includes(r.inv));
  }
  assert.ok(giftPlan(true).count > giftPlan(false).count);
  for (let i = 0; i < WHEEL.length; i++) {
    const g = wheelGain(i, 40);
    assert.ok(g.coins > 0 || g.inv);
    // lo spicchio scelto finisce davvero sotto la freccia (in alto), anche con lo scarto casuale
    for (const j of [-1, 0, 1]) {
      const under = Math.floor(((360 - (wheelAngle(i, 5, j) % 360)) % 360) / (360 / WHEEL.length));
      assert.equal(under, i, `ruota: spicchio ${i} → ${under}`);
    }
  }
  assert.equal(wheelGain(0, 40).coins, 40);
  assert.equal(wheelGain(7, 40).coins, 160);
  console.log('OK: sorprese (veicoli "?", regali, ruota)');
}
