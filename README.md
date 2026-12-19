# Traffic

Prototipo 3D (HTML + three.js) di un puzzle in stile "parking jam" con passeggeri.

## Come si gioca

- In basso c'è un parcheggio pieno di veicoli (auto, furgoni, corriere e camion). Ogni veicolo ha una **freccia**: tocca un veicolo e, se la strada davanti è libera, esce in quella direzione.
- Il veicolo percorre la strada attorno alla griglia e si ferma in uno dei **5 slot**.
- In alto c'è un **anello che gira di continuo**, alimentato da **due rami** (sinistro e destro) pieni di passeggeri in attesa, a blocchi dello stesso colore.
- In basso l'anello ha il **cancello** (linea gialla): i passeggeri che ci passano davanti salgono, **correndo in fila indiana**, sul veicolo parcheggiato del loro colore (se più d'uno, quello parcheggiato da più tempo). Gli altri fanno un altro giro.
- Sotto ogni veicolo parcheggiato c'è un **contatore** con i passeggeri che mancano. Quando è pieno il veicolo riparte (con un po' di polvere) e libera lo slot. Le capienze crescono col livello: a pieno regime le auto portano 12-16 passeggeri e i bus 26-34.
- Quando un passeggero sale resta un **vuoto** che viaggia con l'anello: il **primo ramo che il vuoto incontra** (prima il sinistro, poi il destro) lo riempie col suo prossimo passeggero.
- **Vinci** quando tutti i passeggeri sono a bordo. **Perdi** quando tutti gli slot sono occupati e sull'anello non c'è nessun passeggero che possa salire sui veicoli parcheggiati (e i rami non hanno più modo di rifornirlo).

La scala segue il gioco originale: griglia fino a 9×9 con veicoli grandi che occupano tutta la larghezza, passeggeri grandi e fitti (anello a 3 colonne, rami da 3 colonne che escono dallo schermo). I passeggeri sono disegnati con una sola `InstancedMesh`, quindi la folla costa pochissimo.

## Booster (si accumulano nell'inventario, vedi «Punteggio, monete e negozio»)

- 👑 **VIP**: sblocca lo slot extra a sinistra (il sesto). Viene usato solo quando i 5 normali sono pieni.
- 🔀 **Disporre**: riorganizza con un'animazione i veicoli ancora in griglia, in modo che escano più facilmente per primi quelli i cui colori servono prima nel nastro. La nuova disposizione è sempre valida (esiste un ordine di uscita).
- 🎲 **Mescola**: rimescola i colori dei passeggeri rimasti (anello e rami). Il nuovo ordine è calcolato a partire dallo stato attuale, quindi il livello torna sicuramente risolvibile.

Quando si perde per slot pieni, la schermata propone di usare Mescola o VIP (se ne hai) e continuare la partita, oppure di aprire il negozio.

## Usare il gioco

Apri `index.html` nel browser (file singolo, nessun server). Parametro utile: `?level=12`.

## Sviluppo

```
npm install
npm run build   # genera index.html da src/
npm test        # verifica che ogni livello generato sia risolvibile
```

- `src/levelgen.js` – logica pura: veicoli, griglia, generazione dei livelli. I livelli sono **sempre risolvibili**: la griglia è costruita al contrario (ogni veicolo inserito ha la via libera rispetto a quelli già presenti) e il nastro è generato simulando una soluzione con al massimo 3–4 slot.
- `src/belt.js` – anello rotante, rami di alimentazione, vuoti, imbarco al cancello.
- `src/main.js` – scena 3D, animazioni, input, regole di imbarco, vittoria/sconfitta.
- `src/index.template.html` – HUD e stile.

## Da fare

Slot extra sbloccabili con monete/pubblicità, ricompense per ottenere più booster, meta-gioco, suoni, taratura della difficoltà.

## Livelli e difficoltà

- I livelli sono illimitati e si scelgono toccando il titolo "Livello N" (sbloccati man mano; ogni 5 livelli ce n'è uno "duro", segnato con 🔥).
- La difficoltà cresce a lungo: griglia fino a 9×9 (le celle restano grandi), fino a ~42 veicoli, 3→8 colori, capienze maggiori, più veicoli che si bloccano a vicenda e, dal livello ~25, una soluzione che usa tutti e 5 gli slot (nessun margine).
- Veicoli: auto (2 celle: berlina, utilitaria, sportiva), furgone (3), corriera (4, dal livello 6) e camion (4, dal livello 10), questi ultimi molto capienti. I modelli sono in `src/vehicles.js`.

## Punteggio, monete e negozio

- **Difficoltà**: ogni livello mostra nome e stelle (Facile ★ → Medio ★★ → Difficile ★★★ → Molto difficile ★★★★ → Estremo ★★★★★ (livello ~38 in poi)) in un riquadro sotto il titolo, in un banner a inizio livello e nella lista livelli (puntini). `difficultyOf(n)` in `src/levelgen.js`; cresce con il livello e i livelli 🔥 (ogni 5) valgono di più. Ogni stella vale +35% di punti, i livelli 🔥 +25%.
- **Punteggio**: 10 punti a passeggero salito, 40 a veicolo partito, più a fine livello bonus tempo, «nessun errore» (+150: nessun tocco su veicoli bloccati) e «nessun bonus usato» (+150), tutto × il moltiplicatore di difficoltà. Si vedono il punteggio in corso (⭐), quello finale con il dettaglio e il record per livello.
- **Stelle prestazione** (1–3): completato, senza errori, senza bonus.
- **Monete** 🪙: a livello superato `10 + 6×stelle difficoltà + 5×stelle prestazione (+15 se 🔥)`; metà se il livello era già stato superato; nulla se si perde. Si parte con 100 monete.
- **Bonus accumulabili**: i booster non si rigenerano più a ogni livello ma sono un inventario (1 di ciascuno all'inizio, +1 in regalo ogni 3 livelli superati per la prima volta). Il numero è nel badge del pulsante; a zero compare «+» e il tocco apre il **negozio** (anche toccando le monete in alto): VIP 40, Disporre 30, Mescola 30, Torretta 60.
- Dopo il livello ~16 i parametri "grossi" (griglia 9×9, 36 veicoli) sono al massimo, quindi la difficoltà continua a salire con più colori (fino a 9), catene di veicoli bloccati più lunghe, colori giusti più lontani sull'anello e capienze maggiori. Con un giocatore simulato che sceglie sempre il veicolo che carica più passeggeri, la vittoria passa da quasi sempre (livelli 1-4) a quasi mai (dal ~20).
- **Ostacoli** (dal livello 5, fino a 8): coni, barili, casse e barriere occupano una cella per sempre; nessun veicolo ha il percorso di uscita su di essi (tranne il caso della ruspa, sotto). `src/obstacles.js`.
- **Veicoli speciali** (non possono essere jolly):
  - 🚓 **Polizia** (auto, dal livello ~7; 2 dal ~24): con la sirena salta sopra al traffico, quindi si può toccare anche quando è bloccata da altri veicoli (non dagli ostacoli).
  - 🚜 **Ruspa** (furgone con lama gialla, dal livello ~10): passa sopra agli ostacoli e li spazza via. Il generatore sceglie un ostacolo "da ruspa" e almeno un veicolo che può uscire solo dopo che la ruspa l'ha tolto, e la soluzione di progetto lo prevede (`computeRemovalOrder` e i test conoscono la regola).
  - Disporre considera gli ostacoli sempre fissi (scelta prudente).
- 💡 **Aiuto** (5° bonus, 15 monete, 3 all'inizio): evidenzia per 6 secondi il prossimo veicolo da toccare secondo l'ordine di uscita del livello (valido anche dopo Mescola e Disporre).
- Nessuna lastra sotto la griglia: i veicoli stanno sul piazzale con un'ombra morbida. Dettagli sui veicoli (targhe, maniglie, specchietti, prese d'aria, antenne, nervature del container, luci ambra, paraspruzzi): in `src/vehicles.js`.
- Icone dei booster: modelli 3D (corona, frecce, dado, torretta) disegnati con three.js in `src/icons.js` e convertiti in immagini all'avvio.
- Profilo (monete, punteggio, record, inventario) salvato nel browser (`localStorage`, chiave `trafficProfile`). Debug: `__game.profile`, `__game.refill(n)`.

## Suoni e tema "Rock"

- **Suoni**: tutti sintetizzati con WebAudio (nessun file audio), in `src/audio.js`. Effetti per tocco, veicolo bloccato, motore alla partenza, frenata nello slot, passeggeri che salgono (note di scala pentatonica che salgono a catena), veicolo che parte sgommando, booster, vittoria e sconfitta. L'audio parte al primo tocco (regola dei browser). Il pulsante 🔊 in alto a sinistra silenzia tutto (scelta ricordata); la pausa ferma i suoni. Non c'è musica di sottofondo.
- **Temi**: il pulsante 🎸/🌸 cambia tra il giardino "sakura" (musica morbida a pizzico) e il palco **Rock** (amplificatori, fulmini al neon, riflettori (nessuna musica di sottofondo)). Si può forzare con `?theme=rock`. Il cambio di tema ricomincia il livello corrente.
- Il tema Rock è ispirato a uno stile generico hard rock: non usa nome, logo né brani di gruppi esistenti.

## Veicoli jolly e Torretta

- **Jolly** (dal livello 8): veicolo bianco con strisce arcobaleno e stella. Carica passeggeri di *qualunque* colore, ma solo quelli che non hanno un veicolo del loro colore a cui salire e solo se di quel colore ce ne sono più di quanti ne servano ai veicoli colorati: così nessun colore resta mai a corto di passeggeri. Il generatore (`designBelt`) prevede già i passeggeri "extra" destinati ai jolly e la soluzione di progetto resta verificata.
- **Torretta** (quarto booster, un uso per livello): scegli un colore e la torretta, che spunta sull'isola al centro dell'anello, elimina tutti i passeggeri di quel colore ancora in coda. I posti che servivano a quel colore spariscono dai veicoli: quelli già parcheggiati ripartono, quelli ancora in griglia vanno comunque tolti (partono subito dallo slot). Se avanzano passeggeri destinati ai jolly, si riduce la capienza dei jolly.

- **Orsetto viaggiatore**: una mascotte originale (cappello rosso, cappotto blu, valigia) viaggia sul tetto di circa un veicolo su cinque, solo come decorazione.
