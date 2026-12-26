import { store as safeStore } from './storage.js';
// Audio sintetizzato con WebAudio: nessun file esterno. Solo effetti sonori (niente musica di sottofondo);
// il tema "rock" cambia soltanto i jingle di vittoria e sconfitta.
// Il contesto audio nasce al primo gesto dell'utente (politica autoplay dei browser).

const SCALE = [0, 2, 4, 7, 9]; // pentatonica maggiore
const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

export function createAudio(opts = {}) {
  const store = opts.storage || safeStore;
  let ctx = opts.ctx || null;
  let master, sfxBus, musBus, noiseBuf, gtrIn;
  let muted = store ? store.getItem('trafficMute') === '1' : false;
  let theme = 'sakura';
  let paused = false;
  let unlocked = false;
  let lastBoard = -1, chain = 0, lastPop = 0, lastShot = 0;

  function build() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
    }
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(comp);
    comp.connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.8;
    sfxBus.connect(master);
    musBus = ctx.createGain();
    musBus.gain.value = 0.32;
    musBus.connect(master);
    // rumore bianco riutilizzabile
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < d.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      d[i] = (seed / 4294967296) * 2 - 1;
    }
    // catena della chitarra distorta
    gtrIn = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 9) * 0.7;
    }
    shaper.curve = curve;
    shaper.oversample = '2x';
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    lp.Q.value = 0.7;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 90;
    gtrIn.connect(shaper);
    shaper.connect(lp);
    lp.connect(hp);
    hp.connect(musBus);
    return true;
  }

  // la musica rock (chitarre distorte) ha più energia: va tenuta più bassa
  function busLevel() {
    if (musBus) musBus.gain.value = theme === 'rock' ? 0.2 : 0.45;
  }
  // resume/suspend possono rifiutare (contesto offline nei test): errore ignorato
  function call(m) {
    try { const r = ctx[m](); if (r && r.catch) r.catch(() => {}); } catch (e) { /* ignorato */ }
  }
  const now = () => ctx.currentTime;
  const live = () => ctx && unlocked && !muted && ctx.state !== 'closed';

  // oscillatore con inviluppo percussivo
  function tone({ type = 'sine', f0, f1 = f0, t = now(), dur = 0.15, vol = 0.3, attack = 0.004, dest = sfxBus, detune = 0 }) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.detune.value = detune;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }
  function noise({ t = now(), dur = 0.2, vol = 0.2, type = 'bandpass', f0 = 1000, f1 = f0, q = 1, dest = sfxBus, attack = 0.004 }) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  // ---------------- effetti ----------------
  const sfx = {
    tap() {
      if (!live()) return;
      const t = now();
      tone({ type: 'sine', f0: 620, f1: 880, t, dur: 0.07, vol: 0.18 });
    },
    // veicolo bloccato
    bad() {
      if (!live()) return;
      const t = now();
      tone({ type: 'square', f0: 150, f1: 95, t, dur: 0.2, vol: 0.16 });
      tone({ type: 'square', f0: 158, f1: 100, t: t + 0.09, dur: 0.16, vol: 0.12 });
    },
    // il veicolo parte dalla griglia: rombo del motore
    drive() {
      if (!live()) return;
      const t = now();
      const base = 62 + Math.random() * 10;
      tone({ type: 'sawtooth', f0: base, f1: base * 2.6, t, dur: 0.55, vol: 0.13, attack: 0.03 });
      tone({ type: 'square', f0: base * 0.5, f1: base * 1.3, t, dur: 0.55, vol: 0.09, attack: 0.03 });
      noise({ t, dur: 0.45, vol: 0.07, type: 'lowpass', f0: 500, f1: 1400, q: 0.5, attack: 0.03 });
    },
    // il veicolo si ferma nello slot
    park() {
      if (!live()) return;
      const t = now();
      tone({ type: 'sine', f0: 150, f1: 48, t, dur: 0.2, vol: 0.45 });
      noise({ t, dur: 0.07, vol: 0.12, type: 'lowpass', f0: 900, f1: 300 });
    },
    // un passeggero sale: "pop" sempre più acuto se arrivano in sequenza
    board() {
      if (!live()) return;
      const t = now();
      if (t - lastPop < 0.035) return; // limita la densità
      lastPop = t;
      chain = t - lastBoard < 0.45 ? chain + 1 : 0;
      lastBoard = t;
      const k = chain % 15;
      const semi = SCALE[k % 5] + 12 * Math.floor(k / 5);
      const f = hz(72 + semi);
      tone({ type: 'triangle', f0: f, f1: f * 1.5, t, dur: 0.09, vol: 0.13 });
      tone({ type: 'sine', f0: f * 2, f1: f * 2, t, dur: 0.05, vol: 0.05 });
    },
    // il veicolo pieno parte di lato sgommando
    depart() {
      if (!live()) return;
      const t = now();
      noise({ t, dur: 0.5, vol: 0.2, type: 'bandpass', f0: 2600, f1: 1500, q: 3, attack: 0.02 });
      tone({ type: 'sawtooth', f0: 90, f1: 380, t, dur: 0.7, vol: 0.12, attack: 0.04 });
      tone({ type: 'square', f0: 45, f1: 190, t, dur: 0.7, vol: 0.07, attack: 0.04 });
      noise({ t: t + 0.25, dur: 0.5, vol: 0.06, type: 'highpass', f0: 3000, q: 0.5 });
    },
    vip() {
      if (!live()) return;
      const t = now();
      [76, 79, 83, 88, 91].forEach((m, i) => tone({ type: 'triangle', f0: hz(m), t: t + i * 0.06, dur: 0.35, vol: 0.14 }));
    },
    arrange() {
      if (!live()) return;
      const t = now();
      noise({ t, dur: 0.5, vol: 0.18, type: 'bandpass', f0: 400, f1: 3200, q: 1.2, attack: 0.1 });
      tone({ type: 'sine', f0: 300, f1: 900, t, dur: 0.45, vol: 0.08, attack: 0.1 });
    },
    shuffle() {
      if (!live()) return;
      const t = now();
      for (let i = 0; i < 7; i++) {
        tone({ type: 'square', f0: 700 + Math.random() * 900, t: t + i * 0.055, dur: 0.04, vol: 0.07 });
        noise({ t: t + i * 0.055, dur: 0.03, vol: 0.06, type: 'highpass', f0: 4000 });
      }
      tone({ type: 'triangle', f0: hz(84), t: t + 0.42, dur: 0.25, vol: 0.12 });
    },
    // sirena della polizia
    siren() {
      if (!live()) return;
      const t = now();
      tone({ type: 'sawtooth', f0: 700, f1: 1000, t, dur: 0.22, vol: 0.08 });
      tone({ type: 'sawtooth', f0: 1000, f1: 700, t: t + 0.22, dur: 0.22, vol: 0.08 });
      tone({ type: 'sawtooth', f0: 700, f1: 1000, t: t + 0.44, dur: 0.22, vol: 0.07 });
    },
    // combo: arpeggio che sale con la serie
    combo(n = 2) {
      if (!live()) return;
      const t = now();
      const base = 72 + Math.min(n, 8) * 2;
      [0, 4, 7, 12].forEach((m, i) => tone({ type: 'triangle', f0: hz(base + m), t: t + i * 0.05, dur: 0.22, vol: 0.12 }));
    },
    // passeggero speciale / sfida superata
    special() {
      if (!live()) return;
      const t = now();
      [79, 83, 86, 91, 95].forEach((m, i) => tone({ type: 'square', f0: hz(m), t: t + i * 0.07, dur: 0.18, vol: 0.07 }));
      tone({ type: 'sine', f0: hz(103), t: t + 0.35, dur: 0.4, vol: 0.08 });
    },
    // si scopre il colore di un veicolo "?"
    reveal() {
      if (!live()) return;
      const t = now();
      tone({ type: 'sine', f0: hz(84), f1: hz(96), t, dur: 0.16, vol: 0.12 });
      tone({ type: 'triangle', f0: hz(103), t: t + 0.1, dur: 0.18, vol: 0.07 });
    },
    // ruota della fortuna: ticchettio che rallenta insieme al disco
    wheel(dur = 3.2) {
      if (!live()) return;
      const t = now();
      for (let k = 0; k < 26; k++) tone({ type: 'square', f0: 1500, f1: 900, t: t + dur * Math.pow(k / 26, 1.9), dur: 0.025, vol: 0.06 });
    },
    // nuova sfida a tempo
    challenge() {
      if (!live()) return;
      const t = now();
      tone({ type: 'sawtooth', f0: hz(76), t, dur: 0.1, vol: 0.08 });
      tone({ type: 'sawtooth', f0: hz(83), t: t + 0.11, dur: 0.18, vol: 0.08 });
    },
    // suggerimento
    hint() {
      if (!live()) return;
      const t = now();
      tone({ type: 'sine', f0: hz(88), t, dur: 0.14, vol: 0.12 });
      tone({ type: 'sine', f0: hz(95), t: t + 0.1, dur: 0.28, vol: 0.12 });
    },
    // moneta guadagnata / acquisto nel negozio
    coin() {
      if (!live()) return;
      const t = now();
      tone({ type: 'square', f0: hz(83), t, dur: 0.08, vol: 0.09 });
      tone({ type: 'square', f0: hz(88), t: t + 0.07, dur: 0.22, vol: 0.09 });
      tone({ type: 'sine', f0: hz(95), t: t + 0.07, dur: 0.3, vol: 0.05 });
    },
    // la torretta si apre
    turretOn() {
      if (!live()) return;
      const t = now();
      tone({ type: 'sawtooth', f0: 120, f1: 520, t, dur: 0.3, vol: 0.12, attack: 0.02 });
      noise({ t, dur: 0.25, vol: 0.08, type: 'bandpass', f0: 600, f1: 2400, q: 1.5 });
    },
    // colpo della torretta (molto ravvicinati: limitati a uno ogni 30 ms)
    shot() {
      if (!live()) return;
      const t = now();
      if (t - lastShot < 0.03) return;
      lastShot = t;
      tone({ type: 'square', f0: 900 + Math.random() * 300, f1: 260, t, dur: 0.07, vol: 0.08 });
      noise({ t, dur: 0.05, vol: 0.09, type: 'highpass', f0: 2500 });
    },
    win() {
      if (!live()) return;
      const t = now();
      if (theme === 'rock') {
        for (const [i, m] of [[0, 40], [1, 45], [2, 47]]) powerChord(hz(m), t + i * 0.2, 0.28, 1);
        powerChord(hz(52), t + 0.62, 1.1, 1);
        crash(t + 0.62, 1.4);
        kick(t + 0.62);
      } else {
        [72, 76, 79, 84, 88, 91].forEach((m, i) => {
          tone({ type: 'triangle', f0: hz(m), t: t + i * 0.1, dur: 0.5, vol: 0.16 });
          tone({ type: 'sine', f0: hz(m + 12), t: t + i * 0.1, dur: 0.3, vol: 0.05 });
        });
      }
    },
    lose() {
      if (!live()) return;
      const t = now();
      if (theme === 'rock') {
        powerChord(hz(40), t, 0.5, 0.8);
        powerChord(hz(39), t + 0.35, 0.9, 0.8);
      } else {
        [67, 63, 60, 55].forEach((m, i) => tone({ type: 'triangle', f0: hz(m), t: t + i * 0.18, dur: 0.45, vol: 0.15 }));
      }
    },
  };

  // ---------------- accordi e colpi per i jingle di vittoria/sconfitta del tema rock ----------------
  function powerChord(f, t, dur, vol = 1) {
    for (const [mul, det] of [[1, -6], [1, 7], [1.5, 0], [2, 4]]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.value = f * mul;
      o.detune.value = det;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.5 * vol, t + 0.004);
      g.gain.setValueAtTime(0.5 * vol, t + Math.max(0.01, dur * 0.55));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(gtrIn);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }
  function kick(t) {
    tone({ type: 'sine', f0: 135, f1: 42, t, dur: 0.22, vol: 0.95, dest: musBus });
    noise({ t, dur: 0.02, vol: 0.2, type: 'lowpass', f0: 2500, dest: musBus });
  }
  function crash(t, dur = 1.2) {
    noise({ t, dur, vol: 0.28, type: 'highpass', f0: 5200, q: 0.4, dest: musBus, attack: 0.002 });
  }
  return {
    sfx,
    // da chiamare al primo gesto dell'utente
    unlock() {
      if (unlocked) {
        if (ctx && ctx.state === 'suspended' && !paused) call('resume');
        return;
      }
      if (!build()) return;
      unlocked = true;
      if (ctx.state === 'suspended') call('resume');
      busLevel();
    },
    isMuted: () => muted,
    setMuted(m) {
      muted = !!m;
      if (store) store.setItem('trafficMute', muted ? '1' : '0');
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.03);
    },
    setTheme(t) {
      if (theme === t) return;
      theme = t;
      busLevel();
    },
    // in pausa i suoni si fermano
    setPaused(p) {
      paused = !!p;
      if (!ctx || !unlocked) return;
      call(paused ? 'suspend' : 'resume');
    },
    get context() { return ctx; },
    _tone: () => ({ tone, noise }),
  };
}
