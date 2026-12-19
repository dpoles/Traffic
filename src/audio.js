// Audio sintetizzato con WebAudio: nessun file esterno.
// Effetti sonori + musica di sottofondo (due temi: "sakura" morbido e "rock" originale).
// Il contesto audio nasce al primo gesto dell'utente (politica autoplay dei browser).

const SCALE = [0, 2, 4, 7, 9]; // pentatonica maggiore
const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

export function createAudio(opts = {}) {
  const store = opts.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  let ctx = opts.ctx || null;
  let master, sfxBus, musBus, noiseBuf, gtrIn;
  let muted = store ? store.getItem('trafficMute') === '1' : false;
  let theme = 'sakura';
  let paused = false;
  let unlocked = false;
  let timer = null;
  let nextT = 0, step = 0;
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

  // ---------------- strumenti per la musica rock ----------------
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
  function snare(t) {
    noise({ t, dur: 0.16, vol: 0.6, type: 'highpass', f0: 1800, q: 0.6, dest: musBus });
    tone({ type: 'triangle', f0: 210, f1: 150, t, dur: 0.1, vol: 0.5, dest: musBus });
  }
  function hat(t, open = false) {
    noise({ t, dur: open ? 0.22 : 0.045, vol: 0.2, type: 'highpass', f0: 7500, q: 0.5, dest: musBus });
  }
  function crash(t, dur = 1.2) {
    noise({ t, dur, vol: 0.28, type: 'highpass', f0: 5200, q: 0.4, dest: musBus, attack: 0.002 });
  }
  function bassNote(f, t, dur) {
    tone({ type: 'triangle', f0: f, t, dur, vol: 0.7, dest: musBus, attack: 0.006 });
    tone({ type: 'square', f0: f, t, dur, vol: 0.12, dest: musBus, attack: 0.006 });
  }

  // Riff originale in Mi (E5): 4 battute da 16 sedicesimi.
  // numero = semitoni sopra il Mi basso; L = nota lunga (suonata aperta), '.' = pausa
  const E2 = 40;
  const RIFF = [
    ['0L', '.', 0, 0, '.', '.', 0, '.', '0L', '.', 0, 0, '.', '.', 3, 5],
    ['0L', '.', 0, 0, '.', '.', 0, '.', '0L', '.', 0, '.', '7L', '.', '.', '.'],
    ['5L', '.', 5, 5, '.', '.', 5, '.', '5L', '.', 5, 5, '.', '.', 5, '.'],
    ['7L', '.', 7, 7, '.', '.', 7, '.', '5L', '.', '.', '.', '0L', '.', '.', '.'],
  ];
  const ROCK_BPM = 126;

  function rockStep(i, t) {
    const sp = 60 / ROCK_BPM / 4;
    const bar = Math.floor(i / 16) % 4, s = i % 16;
    const cell = RIFF[bar][s];
    if (cell !== '.') {
      const long = typeof cell === 'string';
      const semi = parseInt(cell, 10);
      const f = hz(E2 + semi);
      powerChord(f, t, long ? sp * 3.6 : sp * 0.9, long ? 1 : 0.8);
      if (s % 2 === 0) bassNote(f, t, long ? sp * 3.4 : sp * 0.9);
    }
    // batteria
    if (s === 0 || s === 8 || s === 10) kick(t);
    if (s === 4 || s === 12) snare(t);
    if (s % 2 === 0) hat(t, s === 14);
    if (i % 64 === 0) crash(t, 1.4);
  }

  // Sakura: pizzico pentatonico leggero (gradi della scala, 5 = ottava sopra)
  const PLUCK = [0, -1, 2, -1, 4, -1, 2, 3, 0, -1, 2, -1, 5, 4, 2, -1];
  const ROOTS = [50, 55, 57, 55];
  function sakuraStep(i, t) {
    const sp = 60 / 100 / 2;
    const s = i % 16;
    const d = PLUCK[s];
    if (d >= 0) {
      const m = 62 + SCALE[d % 5] + 12 * Math.floor(d / 5);
      tone({ type: 'triangle', f0: hz(m), t, dur: sp * 1.8, vol: 0.5, dest: musBus, attack: 0.006 });
    }
    if (s === 0) tone({ type: 'sine', f0: hz(ROOTS[Math.floor(i / 16) % 4]), t, dur: sp * 7, vol: 0.45, dest: musBus, attack: 0.08 });
  }

  function stepDur() {
    return theme === 'rock' ? 60 / ROCK_BPM / 4 : 60 / 100 / 2;
  }
  function schedule() {
    if (!ctx || !live() || paused) return;
    while (nextT < ctx.currentTime + 0.25) {
      if (nextT < ctx.currentTime - 0.1) nextT = ctx.currentTime + 0.02;
      if (theme === 'rock') rockStep(step, nextT);
      else sakuraStep(step, nextT);
      nextT += stepDur();
      step++;
    }
  }
  function startLoop() {
    if (timer || !ctx) return;
    nextT = ctx.currentTime + 0.1;
    step = 0;
    timer = setInterval(schedule, 40);
  }
  function stopLoop() {
    if (timer) clearInterval(timer);
    timer = null;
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
      startLoop();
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
      step = 0;
      if (ctx) nextT = ctx.currentTime + 0.1;
    },
    // in pausa si ferma anche la musica
    setPaused(p) {
      paused = !!p;
      if (!ctx || !unlocked) return;
      call(paused ? 'suspend' : 'resume');
    },
    get context() { return ctx; },
    // solo per i test: pianifica la musica su un contesto offline
    _renderMusic(seconds) {
      if (!ctx) { build(); unlocked = true; }
      nextT = 0;
      step = 0;
      const sp = stepDur();
      for (let i = 0; nextT < seconds; i++) {
        if (theme === 'rock') rockStep(i, nextT); else sakuraStep(i, nextT);
        nextT += sp;
      }
    },
    _tone: () => ({ tone, noise }),
  };
}
