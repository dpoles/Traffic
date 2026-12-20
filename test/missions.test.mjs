import assert from 'node:assert/strict';
import {
  DAILY_REWARDS, CHEST_REWARD, MISSION_TEMPLATES, MISSIONS_PER_DAY, dayKey, prevDayKey, msUntilReset, dailyStatus, claimDaily,
  ensureMissions, recordEvent, recordWin, claimMission, claimChest, claimable, missionText, missionDone, allMissionsDone, tierOf,
} from '../src/missions.js';

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h, 0, 0);
const fresh = () => ({ coins: 100, score: 0, best: {}, inv: { vip: 1, arrange: 1, shuffle: 1, turret: 1, hint: 3 } });

// ---- date ----
assert.equal(dayKey(at(2026, 3, 9)), '2026-03-09');
assert.equal(prevDayKey('2026-03-01'), '2026-02-28');
assert.equal(prevDayKey('2026-01-01'), '2025-12-31');
assert.equal(prevDayKey('2024-03-01'), '2024-02-29');
assert.equal(msUntilReset(at(2026, 5, 5, 23)) > 0 && msUntilReset(at(2026, 5, 5, 23)) <= 3600e3, true);
console.log('OK: date');

// ---- premio giornaliero ----
{
  const p = fresh();
  assert.equal(claimable(p, at(2026, 5, 1)) >= 1, true, 'il primo giorno il premio è da ritirare');
  let st = dailyStatus(p, at(2026, 5, 1));
  assert.deepEqual([st.claimed, st.index, st.streak], [false, 0, 0]);
  const r1 = claimDaily(p, at(2026, 5, 1));
  assert.deepEqual(r1, DAILY_REWARDS[0]);
  assert.equal(p.coins, 100 + DAILY_REWARDS[0].coins);
  assert.equal(claimDaily(p, at(2026, 5, 1, 20)), null, 'una sola volta al giorno');
  assert.equal(dailyStatus(p, at(2026, 5, 1, 20)).claimed, true);
  assert.equal(dailyStatus(p, at(2026, 5, 1, 20)).index, 0);
  // giorni consecutivi: la serie avanza e il settimo giorno dà il premio grosso
  const inv0 = { ...p.inv };
  for (let d = 2; d <= 7; d++) {
    const st2 = dailyStatus(p, at(2026, 5, d));
    assert.deepEqual([st2.claimed, st2.index, st2.streak], [false, d - 1, d - 1], `giorno ${d}`);
    assert.deepEqual(claimDaily(p, at(2026, 5, d)), DAILY_REWARDS[d - 1]);
  }
  assert.equal(p.inv.vip, inv0.vip + 1);
  assert.equal(p.inv.turret, inv0.turret + 1);
  assert.equal(p.daily.streak, 7);
  // dopo il settimo il ciclo ricomincia, ma la serie continua
  const st8 = dailyStatus(p, at(2026, 5, 8));
  assert.deepEqual([st8.index, st8.streak], [0, 7]);
  claimDaily(p, at(2026, 5, 8));
  assert.equal(p.daily.streak, 8);
  // un giorno saltato azzera la serie
  const stGap = dailyStatus(p, at(2026, 5, 10));
  assert.deepEqual([stGap.claimed, stGap.index, stGap.streak], [false, 0, 0]);
  claimDaily(p, at(2026, 5, 10));
  assert.equal(p.daily.streak, 1);
  // orologio riportato indietro: nessun secondo ritiro
  assert.equal(claimDaily(p, at(2026, 5, 9)), null);
  assert.equal(claimDaily(p, at(2026, 4, 1)), null);
  // cambio di mese e di anno
  const q = fresh();
  claimDaily(q, at(2025, 12, 31, 23));
  assert.equal(dailyStatus(q, at(2026, 1, 1, 0)).streak, 1, 'dal 31/12 al 1/1 la serie continua');
  // profilo vecchio, senza campi: nessun errore
  assert.equal(dailyStatus({ coins: 0 }, at(2026, 5, 1)).claimed, false);
  console.log('OK: premio giornaliero (serie, ciclo da 7, giorno saltato, orologio indietro)');
}

// ---- missioni ----
{
  // stesse missioni per lo stesso giorno, anche ricaricando il profilo
  const a = fresh(), b = fresh();
  const ma = ensureMissions(a, at(2026, 6, 1), 30), mb = ensureMissions(b, at(2026, 6, 1, 20), 30);
  assert.equal(ma.list.length, MISSIONS_PER_DAY);
  assert.deepEqual(ma.list.map((m) => m.id), mb.list.map((m) => m.id), 'missioni deterministiche per giorno');
  assert.equal(new Set(ma.list.map((m) => m.id)).size, MISSIONS_PER_DAY, 'missioni tutte diverse');
  // cambiano da un giorno all'altro (su 20 giorni si vedono almeno 6 combinazioni diverse)
  const combos = new Set();
  for (let d = 1; d <= 20; d++) { const p = fresh(); combos.add(ensureMissions(p, at(2026, 6, d), 30).list.map((m) => m.id).sort().join()); }
  assert.ok(combos.size >= 6, `poca varietà: ${combos.size}`);
  // le missioni richiedono solo cose fattibili al livello raggiunto
  for (let d = 1; d <= 40; d++) {
    const p = fresh();
    for (const m of ensureMissions(p, at(2026, 7, d), 3).list) {
      const t = MISSION_TEMPLATES.find((x) => x.id === m.id);
      assert.ok(!t.minLevel || 3 >= t.minLevel, `principiante con missione "${m.id}"`);
      assert.equal(m.goal, t.goals[0]);
    }
  }
  assert.equal(tierOf(1), 0); assert.equal(tierOf(10), 1); assert.equal(tierOf(50), 2);
  // obiettivi e premi crescono con la fascia
  for (const t of MISSION_TEMPLATES) {
    assert.ok(t.goals[0] <= t.goals[1] && t.goals[1] <= t.goals[2], `${t.id}: obiettivi`);
    assert.ok(t.coins[0] <= t.coins[1] && t.coins[1] <= t.coins[2], `${t.id}: premi`);
    assert.ok(t.text(t.goals[0]).length > 5);
  }

  // avanzamento, completamento una sola volta, premio ritirabile una sola volta
  const p = fresh();
  const day = at(2026, 8, 3);
  const ms = ensureMissions(p, day, 30);
  p.missions.list = [
    { id: 'passengers', goal: 100, progress: 0, claimed: false, rw: { coins: 30 } },
    { id: 'levels', goal: 2, progress: 0, claimed: false, rw: { coins: 40, inv: { hint: 1 } } },
    { id: 'booster', goal: 1, progress: 0, claimed: false, rw: { coins: 30 } },
  ];
  assert.deepEqual(recordEvent(p, 'passengers', 60, day, 30), []);
  assert.equal(p.missions.list[0].progress, 60);
  const d1 = recordEvent(p, 'passengers', 60, day, 30);
  assert.equal(d1.length, 1);
  assert.equal(p.missions.list[0].progress, 100, 'il progresso non supera l\'obiettivo');
  assert.deepEqual(recordEvent(p, 'passengers', 5, day, 30), [], 'completata una sola volta');
  assert.equal(claimable(p, day, 30), 2, 'premio giornaliero + una missione');
  const coins0 = p.coins;
  assert.deepEqual(claimMission(p, 0, day, 30), { coins: 30 });
  assert.equal(p.coins, coins0 + 30);
  assert.equal(claimMission(p, 0, day, 30), null, 'una sola volta');
  assert.equal(claimMission(p, 1, day, 30), null, 'non completata');
  // vittoria: fa avanzare livelli, punti e le missioni "senza bonus / senza errori / 3 stelle / difficile"
  p.missions.list.push({ id: 'noboost', goal: 1, progress: 0, claimed: false, rw: { coins: 50 } });
  p.missions.list.push({ id: 'hard', goal: 1, progress: 0, claimed: false, rw: { coins: 70 } });
  const wDone = recordWin(p, { stars: 4, perf: 3, clean: true, noBoost: true, points: 5000 }, day, 30);
  assert.deepEqual(wDone.map((m) => m.id).sort(), ['hard', 'noboost']);
  assert.equal(p.missions.list[1].progress, 1);
  recordWin(p, { stars: 1, perf: 1, clean: false, noBoost: false, points: 900 }, day, 30);
  assert.equal(p.missions.list[1].progress, 2);
  assert.equal(missionDone(p.missions.list[1]), true);
  assert.deepEqual(claimMission(p, 1, day, 30), { coins: 40, inv: { hint: 1 } });
  assert.equal(p.inv.hint, 4);
  // bonus finale: solo quando tutte le missioni del giorno sono completate
  const q = fresh();
  const day2 = at(2026, 8, 4);
  ensureMissions(q, day2, 30);
  assert.equal(claimChest(q, day2, 30), null);
  for (const m of q.missions.list) m.progress = m.goal;
  assert.equal(allMissionsDone(q), true);
  const c0 = q.coins;
  assert.deepEqual(claimChest(q, day2, 30), CHEST_REWARD);
  assert.equal(q.coins, c0 + CHEST_REWARD.coins);
  assert.equal(claimChest(q, day2, 30), null, 'bonus una sola volta');
  // a mezzanotte missioni e bonus si rinnovano; i progressi del giorno prima non si portano dietro
  const next = ensureMissions(q, at(2026, 8, 5, 0), 30);
  assert.equal(next.day, '2026-08-05');
  assert.ok(next.list.every((m) => m.progress === 0 && !m.claimed) && next.chestClaimed === false);
  // profilo corrotto/vecchio
  const old = { coins: 0, inv: {}, missions: { day: '2026-08-04', list: [{ id: 'inesistente', goal: 3 }] } };
  assert.equal(ensureMissions(old, at(2026, 8, 4), 1).list.length, MISSIONS_PER_DAY, 'missioni non valide rigenerate');
  assert.ok(missionText(ensureMissions(fresh(), day, 1).list[0]).length > 5);
  // un evento dopo mezzanotte conta per le missioni del giorno nuovo
  const z = fresh();
  ensureMissions(z, at(2026, 9, 1, 23), 30);
  recordEvent(z, 'levels', 1, at(2026, 9, 2, 0), 30);
  assert.equal(z.missions.day, '2026-09-02');
  console.log('OK: missioni (determinismo, fattibilità, progresso, premi, bonus finale, cambio giorno)');
}
