// localStorage può mancare o lanciare un errore (riquadri isolati, navigazione privata): il gioco deve partire lo stesso, senza salvataggio.
export const store = {
  getItem(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  setItem(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage pieno o bloccato */ } },
};
