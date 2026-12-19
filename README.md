# Traffic

Prototipo 3D (HTML + three.js) di un puzzle in stile "parking jam" con passeggeri.

## Come si gioca

- In basso c'è un parcheggio pieno di veicoli (auto e bus). Ogni veicolo ha una **freccia**: tocca un veicolo e, se la strada davanti è libera, esce in quella direzione.
- Il veicolo percorre la strada attorno alla griglia e si ferma in uno dei **5 slot**.
- In alto una folla di passeggeri avanza su un binario a spirale. Il passeggero **in testa** (il colore è anche mostrato in alto a destra) sale sul veicolo parcheggiato dello stesso colore; se ce n'è più di uno, sale su quello parcheggiato da più tempo.
- Quando un veicolo è pieno (auto 4 posti, bus 6) riparte e libera lo slot.
- **Vinci** quando tutti i passeggeri sono a bordo. **Perdi** quando tutti gli slot sono occupati e nessun veicolo parcheggiato può caricare il passeggero in testa.

Il nastro avanza solo quando il passeggero in testa può salire: scegli quali veicoli far uscire in base ai colori in arrivo.

## Usare il gioco

Apri `index.html` nel browser (file singolo, nessun server). Parametro utile: `?level=12`.

## Sviluppo

```
npm install
npm run build   # genera index.html da src/
npm test        # verifica che ogni livello generato sia risolvibile
```

- `src/levelgen.js` – logica pura: veicoli, griglia, generazione dei livelli. I livelli sono **sempre risolvibili**: la griglia è costruita al contrario (ogni veicolo inserito ha la via libera rispetto a quelli già presenti) e il nastro è generato simulando una soluzione con al massimo 3–4 slot.
- `src/main.js` – scena 3D, animazioni, input, regole di imbarco, vittoria/sconfitta.
- `src/index.template.html` – HUD e stile.

## Da fare

Booster (VIP, Disporre, Mescola), slot sbloccabili, monete/meta-gioco, suoni, taratura della difficoltà.
