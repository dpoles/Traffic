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

La scala segue il gioco originale: griglia che occupa tutta la larghezza (5×6 all'inizio, fino a 11×11 ai livelli alti: le celle si rimpiccioliscono un poco), passeggeri grandi e fitti (anello a 3 colonne, rami da 3 colonne che escono dallo schermo). I passeggeri sono disegnati con una sola `InstancedMesh`, quindi la folla costa pochissimo.

## Booster (si accumulano nell'inventario, vedi «Punteggio, monete e negozio»)

- 👑 **VIP**: sblocca lo slot extra a sinistra (il sesto). Viene usato solo quando i 5 normali sono pieni.
- 🔀 **Disporre**: riorganizza con un'animazione i veicoli ancora in griglia, in modo che escano più facilmente per primi quelli i cui colori servono prima nel nastro. La nuova disposizione è sempre valida (esiste un ordine di uscita).
- 🎲 **Mescola**: rimescola i colori dei passeggeri rimasti (anello e rami). Il nuovo ordine è calcolato a partire dallo stato attuale, quindi il livello torna sicuramente risolvibile.

Quando si perde per slot pieni, la schermata propone di usare Mescola o VIP (se ne hai) e continuare la partita, oppure di aprire il negozio.

## Usare il gioco

Apri `index.html` nel browser (file singolo, nessun server). Parametro utile: `?level=12`.

**Velocità**: il pulsante sotto «Prossimo» passa tra 1×, 2×, 4× e 8× (la scelta è ricordata). Accelera veicoli, passeggeri e anello. Le sfide a tempo, la combo e il bonus tempo seguono il gioco accelerato solo mentre qualcosa si muove; quando il gioco aspetta una mossa contano il tempo reale, così la velocità non accorcia il tempo per pensare.

## Sviluppo

```
npm install
npm run build   # genera index.html da src/
npm test        # missioni/premi giornalieri, mondi/sfide/collezione + ogni livello generato è risolvibile, difficoltà misurata
```

- `src/levelgen.js` – logica pura: veicoli, griglia, generazione dei livelli. I livelli sono **sempre risolvibili**: la griglia è costruita al contrario (ogni veicolo inserito ha la via libera rispetto a quelli già presenti) e il nastro (`designRingBelt`) è generato simulando la soluzione di progetto con le regole reali dell'anello.
- `src/ringmodel.js`, `src/ringsim.js` – modello astratto (senza animazioni) del gioco reale: anello da 90 posti rifornito dai rami, slot, jolly. Servono a verificare i livelli, a stimarne la durata e a **misurarne la difficoltà** con giocatori simulati (a caso, d'istinto, ragionato).
- `src/solver.js` – risolutore: dallo stato reale della partita cerca una sequenza di mosse che vince. Alimenta **Aiuto**, la verifica di **Disporre** e i test.
- `src/missions.js` – premio giornaliero (serie di 7 giorni) e missioni del giorno: modulo puro, testato da `test/missions.test.mjs`.
- `src/worlds.js`, `src/challenges.js`, `src/collection.js` – moduli puri per mondi (ogni 20 livelli), sfide a tempo e collezione (vernici, cappelli, album, passeggeri speciali): testati da `test/extras.test.mjs`.
- `src/surprises.js` – modulo puro per veicoli «?», regali volanti e ruota della fortuna.
- `src/accessories.js` – geometrie dei cappelli e dei cimieri dei passeggeri speciali (istanziate dall'anello in `belt.js`).
- `src/confetti.js` – festa di coriandoli a fine livello (canvas 2D a tutto schermo).
- `src/belt.js` – anello rotante, rami di alimentazione, vuoti, imbarco al cancello.
- `src/main.js` – scena 3D, animazioni, input, regole di imbarco, vittoria/sconfitta.
- `src/index.template.html` – HUD e stile.

## Da fare

Slot extra sbloccabili con monete/pubblicità, classifica.

## Livelli e difficoltà

- I livelli sono illimitati e si scelgono toccando il titolo "Livello N" (sbloccati man mano; ogni 5 livelli ce n'è uno "duro", segnato con 🔥).
- **Sempre più veicoli**: il numero di veicoli da usare cresce con i livelli (8 al livello 1, ~20 al 12, ~30 al 20, 34-38 dal 30 in poi: è il massimo che entra in una griglia 11×11 lasciando pochi veicoli liberi all'inizio) e la griglia cresce con loro (5×6 → 11×11). `npm test` controlla che la media per blocchi di 10 livelli non cali mai. I livelli alti si generano a piccoli passi in background (`generateLevelAsync`) mentre si gioca, così «Avanti» parte subito.
- La difficoltà cresce a lungo ed è **misurata, non solo dichiarata**: griglia fino a 11×11, 3→9 colori, capienze maggiori, catene di veicoli bloccati sempre più profonde (pochi veicoli liberi all'inizio) e, soprattutto, un anello che si riempie dei colori dei veicoli ancora bloccati. Chi tocca il veicolo che carica più passeggeri vince quasi sempre nei livelli bassi e raramente in quelli alti, mentre chi ragiona sulle dipendenze (e sui colori già sull'anello) ce la fa: ai livelli Molto difficile ed Estremo bisogna trovare la sequenza giusta, perché i veicoli subito liberi non hanno quasi passeggeri sull'anello e quelli giusti vanno sbloccati prima, senza riempire tutti gli slot.
- Il generatore (`generateLevel`) prova molti candidati e tiene quello che rispetta la difficoltà richiesta (`difficultyTarget`): vittorie massime di un giocatore «d'istinto» e minime di uno che ragiona. `npm test` stampa la tabella per fascia (circa, giocatore «d'istinto»: Facile 100%, Medio 100%, Difficile ~93%, Molto difficile ~46%, Estremo ~32%; a caso 100% → 65% → ~5%; ragionando ~88-100%). Polizia, ambulanza, taxi e autopompa compaiono al massimo una volta per livello perché rendono i livelli più facili per chi gioca d'istinto. Con 35 veicoli l'istinto vince più spesso che con 20, perciò i livelli alti puntano più sul numero di cose da pianificare che sul vincolo più stretto.
- **Colori a blocchi**: salendo di livello il nastro mette sull'anello file sempre più lunghe dello stesso colore (`blocky` in `designRingBelt`): l'anello si riempie di blocchi e il veicolo giusto va tenuto pronto al momento giusto, quindi trovare la combinazione esatta è molto più difficile. Questo, insieme a soglie di selezione più severe, ha abbassato la vittoria d'istinto ai livelli Molto difficile/Estremo.
- Veicoli: auto (2 celle: berlina, utilitaria, sportiva), furgone (3), corriera (4, dal livello 6) e camion (4, dal livello 10), questi ultimi molto capienti. I modelli sono in `src/vehicles.js`.

## Fine livello

Quando l'ultimo passeggero sale compare una **festa di coriandoli** (cannoni dagli angoli + pioggia dall'alto, colori dei passeggeri e oro), più ricca se il livello è perfetto (3 stelle) o è un record, e dopo circa un secondo la scheda con il riepilogo.

## Punteggio, monete e negozio

- **Difficoltà**: ogni livello mostra nome e stelle (Facile ★ → Medio ★★ → Difficile ★★★ → Molto difficile ★★★★ → Estremo ★★★★★ (livello ~38 in poi)) in un riquadro sotto il titolo, in un banner a inizio livello e nella lista livelli (puntini). `difficultyOf(n)` in `src/levelgen.js`; cresce con il livello e i livelli 🔥 (ogni 5) valgono di più. Ogni stella vale +35% di punti, i livelli 🔥 +25%.
- **Punteggio**: 10 punti a passeggero salito, 40 a veicolo partito, più a fine livello bonus tempo, «nessun errore» (+150: nessun tocco su veicoli bloccati) e «nessun bonus usato» (+150), tutto × il moltiplicatore di difficoltà. Si vedono il punteggio in corso (⭐), quello finale con il dettaglio e il record per livello.
- **Stelle prestazione** (1–3): completato, senza errori, senza bonus.
- **Monete** 🪙: a livello superato `10 + 6×stelle difficoltà + 5×stelle prestazione (+15 se 🔥)`; metà se il livello era già stato superato; nulla se si perde. Si parte con 100 monete.
- **Bonus accumulabili**: i booster non si rigenerano più a ogni livello ma sono un inventario (1 di ciascuno all'inizio, +1 in regalo ogni 3 livelli superati per la prima volta). Il numero è nel badge del pulsante; a zero compare «+» e il tocco apre il **negozio** (anche toccando le monete in alto): VIP 40, Disporre 30, Mescola 30, Torretta 60.
- **Veicoli speciali** (non possono essere jolly, mantengono il loro colore; aggiungono solo opzioni, quindi i livelli restano risolvibili; la regola è in `exitPlan` di `src/levelgen.js`, replicata nel solutore):
  - 🚓 **Polizia** (auto, dal livello ~5): con la sirena salta qualunque traffico.
  - 🚑 **Ambulanza** (furgone, dal ~10): croce rossa e lampeggianti; passa sopra le sole **auto** (non furgoni, corriere o camion).
  - 🚕 **Taxi** (auto, dal ~15): insegna sul tetto, scacchi sulle fiancate e **freccia doppia**: se davanti è bloccato esce in retromarcia.
  - 🚒 **Autopompa** (camion, dal ~20): scala sul cassone e lampeggianti; scavalca **un solo** veicolo.
  Gli ostacoli e la ruspa sono stati tolti.
- 💡 **Aiuto** (5° bonus, 15 monete, 3 all'inizio): **cerca davvero una sequenza vincente** dallo stato attuale (griglia, anello, rami, slot occupati) con `src/solver.js`, evidenzia il primo veicolo e spiega perché («carica subito 14 passeggeri», «muovilo: libera il veicolo blu, 14 passeggeri già sull'anello»). Se da lì non si può più vincere lo dice e non consuma il bonus.
- Nessuna lastra sotto la griglia: i veicoli stanno sul piazzale con un'ombra morbida. Dettagli sui veicoli (targhe, maniglie, specchietti, prese d'aria, antenne, nervature del container, luci ambra, paraspruzzi): in `src/vehicles.js`.
- Icone dei booster: modelli 3D (corona, frecce, dado, torretta) disegnati con three.js in `src/icons.js` e convertiti in immagini all'avvio.
- Profilo (monete, punteggio, record, inventario) salvato nel browser (`localStorage`, chiave `trafficProfile`). Debug: `__game.profile`, `__game.refill(n)`.

## Premi giornalieri e missioni

Il pulsante 🎁 (sotto 🔊 e 🎸) apre il pannello **Premi e missioni**; il pallino verde mostra quanti premi aspettano di essere ritirati. All'avvio il pannello si apre da solo se il premio di oggi non è stato ancora ritirato, e a fine livello compare il tasto «Premi e missioni» se c'è qualcosa da ritirare. Il «giorno» è la data locale del dispositivo (si rinnova a mezzanotte).

- **Premio giornaliero** (una volta al giorno, ciclo di 7 giorni): 30 · 40 monete · 2 Aiuto · 60 · Disporre + 20 monete · 90 · **giorno 7: 150 monete + VIP + Torretta**. Ritirare giorni consecutivi fa avanzare la serie; un giorno saltato la riporta al primo premio. Spostare l'orologio indietro non permette di ritirare due volte.
- **Missioni del giorno** (3, uguali per tutto il giorno e diverse da un giorno all'altro): «Fai salire N passeggeri», «Fai partire N veicoli», «Completa N livelli», «Totalizza N punti», «Vinci un livello senza usare bonus / senza errori / con 3 stelle / Difficile o più», «Usa N bonus», «Fai saltare la polizia». Obiettivi e premi (monete, a volte un bonus) crescono con il livello raggiunto (3 fasce) e sono scelte solo tra quelle fattibili (es. la polizia appare dal livello 7). Il progresso si vede con una barra; a missione completata compare un avviso e il premio si ritira dal pannello. Completando tutte e 3 c'è un **bonus finale** (80 monete + Mescola).
- Salvataggio nel profilo (`trafficProfile.daily` e `.missions`): i profili salvati prima di questa funzione continuano a funzionare. Debug: `__game.openDaily()`, `__game.mission('passengers', 50)`.

## Combo, sfide a tempo, mondi e collezione

- **Combo**: ogni veicolo che parte entro 22 s dal precedente, senza toccare veicoli bloccati, alza la serie. Dalla seconda in poi compare «COMBO ×N» con un bonus di punti (20 × (N−1), massimo 100 per veicolo; poi moltiplicato dalla fascia di difficoltà) e un suono che sale di tono. Un errore azzera la serie. A fine livello il riepilogo mostra la combo massima.
- **Passeggeri speciali** (dal livello 2, 1-8 per livello a seconda del numero di passeggeri): più grandi del 30% e con un cimiero. 👑 **VIP** (corona dorata): +8 monete · 🎈 **bimbo col palloncino**: +150 punti · 🎸 **rockstar** (cresta rosa-rossa): +1 Aiuto. Il tipo resta legato alla persona anche con Mescola (cambia i colori, non chi è speciale); se la Torretta la elimina, il premio salta. La prima volta che ne sale uno di un tipo si scopre nell'album.
- **Sfide a tempo** (dal livello 3): dopo 25 s di gioco compare una sfida in alto («Fai salire N passeggeri», «Fai partire 2 veicoli», «Fai partire 2 veicoli senza errori», 25-40 s). Le richieste sono tarate sul ritmo reale misurato giocando col risolutore (~1 passeggero/s, un veicolo ogni 8-16 s): servono circa il 60% di quel ritmo. Premio: 15-35 monete, a volte un Aiuto. Al massimo 3 per livello, con almeno 35 s di pausa tra una e l'altra.
- **Mondi**: ogni 20 livelli cambia ambiente: 🌸 Giardino (1-20), 🏖️ Spiaggia (21-40), ⛄ Neve (41-60), 🌃 Città di notte (61-80), 🎸 Palco rock (81-100), poi si ricomincia. All'ingresso di un mondo nuovo compare una nota nel banner. Il pulsante 🎸 forza il palco rock su ogni livello (e torna ai mondi alla pressione successiva); si può anche provare un mondo con `?theme=spiaggia|neve|notte|rock`.
- **Collezione** (pulsante 🎨): *vernici* per i veicoli (Standard, Lucida 150, Opaca 120, Neon 250, Caramella 300 monete) e *cappelli* per tutti i passeggeri (Nessuno, Festa 80, Berretto 100, Fiore 100, Cilindro 140, Babbo 160). Si comprano con le monete e si equipaggiano subito; la scelta è salvata nel profilo (`trafficProfile.coll`). Tre sezioni d'album danno un premio una tantum: tutte le vernici (120 monete), tutti i cappelli (150), tutti e tre i passeggeri speciali scoperti (100 monete + Mescola).

## Sorprese

- **Livelli bonus** (6, 11, 16, …: quello dopo ogni livello «duro»): griglia 6×7, 10-15 veicoli, grandi file dello stesso colore, facili. Monete ×3, passeggeri speciali in abbondanza e pioggia di regali.
- **Veicoli «?»** (dal livello 4): alcuni veicoli bloccati nascondono il colore, che si scopre quando hanno la strada libera. Le regole e la risolvibilità non cambiano.
- **Regali volanti**: palloncini con un regalo attraversano lo schermo mentre si gioca (al massimo 4 per livello, 7 nei bonus). Toccandoli si vincono monete o un bonus. I tempi sono in secondi reali, quindi la velocità 8× non ne fa comparire di più.
- **Ruota della fortuna**: la prima volta che si supera un livello, otto spicchi di uguale probabilità: monete del livello ×2, ×3 o ×5, +20/+40/+60 monete, +1 Aiuto o +1 Mescola.

## Suoni e tema "Rock"

- **Suoni**: tutti sintetizzati con WebAudio (nessun file audio), in `src/audio.js`. Effetti per tocco, veicolo bloccato, motore alla partenza, frenata nello slot, passeggeri che salgono (note di scala pentatonica che salgono a catena), veicolo che parte sgommando, booster, vittoria e sconfitta. L'audio parte al primo tocco (regola dei browser). Il pulsante 🔊 in alto a sinistra silenzia tutto (scelta ricordata); la pausa ferma i suoni. Non c'è musica di sottofondo.
- **Temi**: l'ambiente segue il mondo del livello (vedi «Combo, sfide a tempo, mondi e collezione»); il pulsante 🎸 forza il palco **Rock** (amplificatori, fulmini al neon, riflettori) e ricomincia il livello corrente. Si può forzare con `?theme=rock`.
- Il tema Rock è ispirato a uno stile generico hard rock: non usa nome, logo né brani di gruppi esistenti.

## Veicoli jolly e Torretta

- **Jolly** (dal livello 8): veicolo bianco con strisce arcobaleno e stella. Carica passeggeri di *qualunque* colore, ma solo quelli che non hanno un veicolo del loro colore a cui salire e solo se di quel colore ce ne sono più di quanti ne servano ai veicoli colorati: così nessun colore resta mai a corto di passeggeri. Il generatore (`designRingBelt`) prevede già i passeggeri "extra" destinati ai jolly e la soluzione di progetto resta verificata.
- **Torretta** (quarto booster, un uso per livello): scegli un colore e la torretta, che spunta sull'isola al centro dell'anello, elimina tutti i passeggeri di quel colore ancora in coda. I posti che servivano a quel colore spariscono dai veicoli: quelli già parcheggiati ripartono, quelli ancora in griglia vanno comunque tolti (partono subito dallo slot). Se avanzano passeggeri destinati ai jolly, si riduce la capienza dei jolly.

