// Festa di coriandoli a fine livello: canvas 2D a tutto schermo sopra il gioco (non intercetta i tocchi).
// Due cannoni negli angoli in basso sparano a raffiche verso l'alto, poi una pioggia di coriandoli e strisce dall'alto;
// ogni pezzo ruota e "si gira" (si schiaccia in verticale) mentre cade, e svanisce alla fine.

const DURATION = 4.2; // secondi in cui si emette; poi si aspetta che i pezzi cadano / svaniscano
const MAX_PARTS = 520;

export function createConfetti(canvas) {
  const ctx = canvas.getContext('2d');
  let parts = [];
  let raf = 0;
  let last = 0;
  let t = 0;
  let W = 0, H = 0, dpr = 1;
  let palette = ['#ff4d6d', '#ffd24a', '#35d07f', '#3aa7ff', '#b06bff', '#ffffff'];
  let power = 1;
  let volleys = [];
  let rainRate = 0;
  let rainAcc = 0;

  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = () => palette[Math.floor(Math.random() * palette.length)];

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth || window.innerWidth;
    H = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function add(x, y, vx, vy, extra = {}) {
    if (parts.length >= MAX_PARTS) return;
    const kind = Math.random() < 0.18 ? 'streamer' : Math.random() < 0.2 ? 'dot' : 'rect';
    const s = Math.max(0.8, Math.min(W, H) / 420); // scala sui telefoni e sugli schermi grandi
    parts.push({
      x, y, vx, vy,
      w: (kind === 'streamer' ? rnd(4, 6) : rnd(7, 13)) * s,
      h: (kind === 'streamer' ? rnd(18, 30) : kind === 'dot' ? rnd(6, 9) : rnd(4, 8)) * s,
      kind,
      rot: rnd(0, Math.PI * 2),
      vr: rnd(-9, 9),
      flip: rnd(0, Math.PI * 2),
      vf: rnd(5, 13),
      sway: rnd(0, Math.PI * 2),
      color: pick(),
      age: 0,
      ttl: rnd(2.6, 4.6) * (extra.ttl || 1),
    });
  }

  function cannon(side) {
    // side: -1 = angolo in basso a sinistra (spara verso destra), +1 = angolo in basso a destra
    const n = Math.round(46 * power);
    const x = side < 0 ? -6 : W + 6;
    const y = H + 6;
    for (let i = 0; i < n; i++) {
      const a = (-Math.PI / 2) + (side < 0 ? 1 : -1) * rnd(0.12, 0.85); // verso l'alto e verso il centro
      const sp = rnd(0.62, 1.18) * Math.min(H * 1.25, 1250);
      add(x, y, Math.cos(a) * sp, Math.sin(a) * sp);
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    t += dt;
    // raffiche
    while (volleys.length && volleys[0] <= t) {
      volleys.shift();
      cannon(-1);
      cannon(1);
    }
    // pioggia
    if (t > 0.5 && t < DURATION - 1) {
      rainAcc += rainRate * dt;
      while (rainAcc >= 1) {
        rainAcc -= 1;
        add(rnd(0, W), -14, rnd(-40, 40), rnd(40, 160));
      }
    }
    ctx.clearRect(0, 0, W, H);
    const next = [];
    for (const p of parts) {
      p.age += dt;
      if (p.age >= p.ttl || p.y > H + 40) continue;
      // resistenza dell'aria: i pezzi rallentano e poi scendono lenti, ondeggiando
      const k = Math.exp(-2.1 * dt);
      p.vx *= k;
      p.vy = p.vy * k + 640 * dt;
      p.sway += dt * 3.2;
      p.x += (p.vx + Math.sin(p.sway) * 38) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.flip += p.vf * dt;
      const left = p.ttl - p.age;
      ctx.globalAlpha = left < 0.6 ? Math.max(0, left / 0.6) : 1;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, Math.cos(p.flip));
      ctx.fillStyle = p.color;
      if (p.kind === 'dot') {
        ctx.beginPath();
        ctx.arc(0, 0, p.h / 2, 0, Math.PI * 2);
        ctx.fill();
      } else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
      next.push(p);
    }
    ctx.globalAlpha = 1;
    parts = next;
    if (t < DURATION || parts.length || volleys.length) raf = requestAnimationFrame(frame);
    else stop();
  }

  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    parts = [];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.style.display = 'none';
  }

  // colori: elenco di colori css; intensity: 1 normale, fino a 2 per i livelli perfetti o record
  function start(colors, intensity = 1) {
    stop();
    if (colors && colors.length) palette = colors;
    power = Math.max(0.6, Math.min(2, intensity));
    canvas.style.display = 'block';
    resize();
    t = 0;
    rainAcc = 0;
    rainRate = 70 * power;
    volleys = power > 1.4 ? [0, 0.3, 0.65, 1.1, 1.6] : [0, 0.35, 0.8];
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  return { start, stop, get active() { return !!raf; }, get count() { return parts.length; } };
}
