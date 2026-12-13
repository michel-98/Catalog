# Catalog

Catalogo web statico e mobile-first per cercare film e serie TV. Non include canali live né collegamenti di riproduzione.

## Funzioni

- Ricerca per titolo e filtri per tipo, paese, categoria, genere, anno, voto, qualità e lingua.
- Vista griglia/lista e caricamento progressivo durante lo scorrimento.
- Aggiornamento automatico mensile dei dati.
- Arricchimento TMDB dei **nuovi** film e delle **nuove** serie, più una quota limitata di titoli storici senza genere: generi, anno, voto TMDB, durata e descrizione.

Le informazioni TMDB vengono richieste per i nuovi titoli e per quelli senza genere che non sono già stati verificati. Il task mensile limita il recupero dei titoli storici incompleti a 1.000 per tipo; tutte le nuove aggiunte e i tentativi falliti restano prioritari. In questo modo non viene interrogato l'intero catalogo a ogni esecuzione.

## Pubblicazione su GitHub Pages

In **Settings → Pages**, selezionare **Deploy from a branch**, il branch `main` e la cartella `/docs`.

## Aggiornamento automatico

Su Windows, registra l'attività pianificata eseguendo una volta PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File tools/register_windows_task.ps1
```

L'attività parte il giorno 1 di ogni mese alle 06:00 e anche all'accesso Windows. All'accesso, lo script salta l'aggiornamento se l'ultimo completamento riuscito è avvenuto negli ultimi 30 giorni. Le credenziali sono conservate in `%LOCALAPPDATA%\CatalogRefresh\credentials.json`, fuori dalla repository; la cartella è esclusa dal versionamento. Il PC deve essere acceso e connesso a Internet.

Prima di registrare le attività, crea `%LOCALAPPDATA%\CatalogRefresh\credentials.json` con questo formato:

```json
{
  "url": "http://server.example/",
  "code": "CODICE_ACCOUNT",
  "psw": "PASSWORD_ACCOUNT",
  "tmdb_key": "CHIAVE_TMDB"
}
```

Il file deve restare locale e non va caricato su GitHub.

L'attività recupera tutti i nuovi titoli e fino a 1.000 titoli storici incompleti per tipo a ogni esecuzione. Per avviare manualmente una prova con un batch piccolo:

```powershell
powershell -ExecutionPolicy Bypass -File tools/scheduled_refresh.ps1 -Force -TmdbLimit 10
```

I dati vengono inviati al branch `main` tramite `git push`; Git deve essere autenticato con l'account GitHub che ha accesso alla repository.

## Aggiornamento locale

Per eseguire un aggiornamento locale manualmente, impostare `CREDENTIALS_JSON` con un JSON contenente `url`, `code`, `psw` e `tmdb_key`, poi eseguire:

```sh
python tools/refresh_catalog.py
```

Per importare CSV già arricchiti, il convertitore usa solo `vod.csv` e `series.csv` e ignora eventuali dati live:

```sh
python tools/import_enriched_catalog.py --input-dir "percorso/della/cartella/catalog_export"
```

Per provare il sito localmente:

```sh
python -m http.server 8000 -d docs
```

Aprire `http://localhost:8000`.

## Serata insieme (solo piano gratuito)

La pagina `docs/serata.html` usa **Firebase Realtime Database sul piano Spark** per le stanze e i voti. Chi crea la stanza sceglie film/serie e lingua del catalogo; la scelta viene condivisa con il secondo partecipante. Non usa SQL Connect, Cloud SQL, Cloud Functions o il piano Blaze. I voti per titolo restano privati; ogni partecipante aggiorna un profilo aggregato di generi e decenni che viene condiviso per ordinare i suggerimenti più affini a entrambi. Il match viene creato solo quando entrambi hanno votato sì sullo stesso titolo.

Per attivarla:

1. Crea un progetto Firebase scegliendo il piano **Spark** e non collegare un account di fatturazione.
2. Abilita **Authentication → Anonymous**.
3. In **Authentication → Settings → Authorized domains**, aggiungi `michel-98.github.io`.
4. Crea un **Realtime Database** nella regione europea; apri **Rules** e pubblica il contenuto aggiornato di `firebase/database.rules.json`.
5. In **App Check**, registra la Web App con reCAPTCHA Enterprise e registra il dominio `michel-98.github.io`. Tieni la secret key reCAPTCHA nella console, mai nel repository.
6. Copia la **site key pubblica** reCAPTCHA in `recaptchaSiteKey` dentro `docs/firebase-config.js`; non è la secret key.
7. Registra una Web App Firebase e verifica che `apiKey`, `authDomain`, `databaseURL`, `projectId` e `appId` siano corretti in `docs/firebase-config.js`.
8. In App Check, osserva prima le richieste e poi applica l'enforcement a Realtime Database (e Authentication se disponibile nel progetto). Senza la site key l'app resta disabilitata.
9. Fai commit e push: la pagina `serata.html` sarà pubblicata insieme al catalogo.

Per pubblicare le regole del database da Google Cloud Shell:

```sh
git clone https://github.com/michel-98/Catalog.git
cd Catalog
firebase deploy --only database --project catalog-michel98
```

La configurazione web Firebase e la site key reCAPTCHA sono visibili nel sito e non sono password: la protezione dipende dalle regole del database e da App Check. Non inserire mai chiavi service-account, la secret key reCAPTCHA o altre credenziali private nel frontend. reCAPTCHA ha una quota no-cost; non collegare un account di fatturazione né passare al piano Blaze. Se la quota gratuita termina, le verifiche possono essere limitate invece di generare addebiti.

## Attribuzione

Questo prodotto utilizza l'API di TMDB, ma non è approvato né certificato da TMDB.
