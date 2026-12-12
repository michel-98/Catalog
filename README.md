# Catalog

Catalogo web statico e mobile-first per cercare film e serie TV. Non include canali live né collegamenti di riproduzione.

## Funzioni

- Ricerca per titolo e filtri per tipo, paese, categoria, genere, anno, voto, qualità e lingua.
- Vista griglia/lista e caricamento progressivo durante lo scorrimento.
- Aggiornamento automatico mensile dei dati.
- Arricchimento TMDB dei **nuovi** film e delle **nuove** serie che hanno un TMDB ID: generi, anno, voto TMDB, durata e descrizione.

Le informazioni TMDB vengono richieste solo quando un titolo compare per la prima volta nel catalogo. I titoli già presenti conservano i dati di arricchimento precedenti; i titoli storici non arricchiti non vengono recuperati in blocco.

## Pubblicazione su GitHub Pages

In **Settings → Pages**, selezionare **Deploy from a branch**, il branch `main` e la cartella `/docs`.

## Aggiornamento automatico

La workflow `.github/workflows/refresh-catalog.yml` parte il giorno 1 di ogni mese alle 06:00 UTC. Si può avviare anche da **Actions → Refresh catalogue → Run workflow**.

Creare il repository secret `CREDENTIALS_JSON` in **Settings → Secrets and variables → Actions**. Il valore deve essere un JSON con URL base del server, credenziali e chiave TMDB:

```json
{
  "url": "https://server.example:8080",
  "code": "CODICE_ACCOUNT",
  "psw": "PASSWORD_ACCOUNT",
  "tmdb_key": "CHIAVE_TMDB"
}
```

Il secret viene letto in memoria dal runner e non è scritto nei file della repository. Abilitare **Read and write permissions** in **Settings → Actions → General → Workflow permissions** affinché la workflow possa aggiornare i dati. La workflow committa solo `docs/data/*.json`; export grezzi, credenziali e cache non vengono pubblicati.

## Aggiornamento locale

Impostare la variabile d'ambiente `CREDENTIALS_JSON` con la stessa struttura JSON ed eseguire:

```sh
python tools/refresh_catalog.py
```

Per provare il sito localmente:

```sh
python -m http.server 8000 -d docs
```

Aprire `http://localhost:8000`.

## Attribuzione

Questo prodotto utilizza l'API di TMDB, ma non è approvato né certificato da TMDB.
