// Mondi: ogni 20 livelli cambia lo scenario (colori, decorazioni). Il palco rock può essere forzato col pulsante 🎸.
export const WORLD_SIZE = 20;
export const WORLDS = [
  { theme: 'sakura', name: 'Giardino', ico: '🌸' },
  { theme: 'spiaggia', name: 'Spiaggia', ico: '🏖️' },
  { theme: 'neve', name: 'Neve', ico: '⛄' },
  { theme: 'notte', name: 'Città di notte', ico: '🌃' },
  { theme: 'rock', name: 'Palco rock', ico: '🎸' },
];
export const worldIndex = (n) => Math.floor((Math.max(1, n) - 1) / WORLD_SIZE) % WORLDS.length;
export const worldOf = (n) => WORLDS[worldIndex(n)];
// primo livello di un mondo (per annunciare il cambio di scenario)
export const isWorldStart = (n) => n > 1 && (n - 1) % WORLD_SIZE === 0;
