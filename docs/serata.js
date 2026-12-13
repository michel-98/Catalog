import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js";
import { getDatabase, ref, set, onValue } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";

const $ = (id) => document.getElementById(id);
const configReady = ["apiKey", "authDomain", "databaseURL", "projectId", "appId", "recaptchaSiteKey"]
  .every((key) => String(firebaseConfig[key] || "").trim());

const el = {
  setupPanel: $("setupPanel"),
  configHelp: $("configHelp"),
  setupStatus: $("setupStatus"),
  createRoom: $("createRoom"),
  roomOptions: $("roomOptions"),
  contentType: $("contentType"),
  contentLanguage: $("contentLanguage"),
  joinForm: $("joinForm"),
  roomInput: $("roomInput"),
  roomPanel: $("roomPanel"),
  roomCode: $("roomCode"),
  roomPreferences: $("roomPreferences"),
  copyRoom: $("copyRoom"),
  leaveRoom: $("leaveRoom"),
  roomStatus: $("roomStatus"),
  matchesSection: $("matchesSection"),
  matchesList: $("matchesList"),
  matchCount: $("matchCount"),
  swipeStage: $("swipeStage"),
  swipePoster: $("swipePoster"),
  typeBadge: $("typeBadge"),
  ratingBadge: $("ratingBadge"),
  title: $("title"),
  meta: $("meta"),
  genre: $("genre"),
  description: $("description"),
  dislike: $("dislike"),
  like: $("like"),
  deckProgress: $("deckProgress"),
  deckEmpty: $("deckEmpty"),
};

const state = {
  auth: null,
  db: null,
  uid: "",
  code: "",
  room: null,
  movies: [],
  series: [],
  items: [],
  itemsByKey: new Map(),
  deck: [],
  deckKey: "",
  current: null,
  busy: false,
  unsubscribers: [],
};

function status(target, message, isError = false) {
  target.textContent = message;
  target.classList.toggle("error", isError);
}

function safeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function makeRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

function itemKey(item) {
  return `${item.t}_${item.id}`;
}

function stableHash(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

async function loadCatalog() {
  if (state.items.length) return;
  status(el.roomStatus, "Caricamento film e serie…");
  const [movieResponse, seriesResponse] = await Promise.all([
    fetch("data/movies.json"),
    fetch("data/series.json"),
  ]);
  if (!movieResponse.ok || !seriesResponse.ok) {
    throw new Error("Non riesco a caricare il catalogo.");
  }
  const [movies, series] = await Promise.all([movieResponse.json(), seriesResponse.json()]);
  state.movies = movies;
  state.series = series;
  state.items = movies.concat(series).filter((item) => item.id);
  state.itemsByKey = new Map(state.items.map((item) => [itemKey(item), item]));
}

function featureKey(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function itemGenres(item) {
  const raw = String(item.genre || item.cat || "")
    .replace(/^\s*\|\s*[A-Za-z]{2,3}\s*\|\s*/, "");
  const result = new Map();
  for (const label of raw.split(/[,|/]/).map((part) => part.trim()).filter(Boolean)) {
    const key = featureKey(label);
    if (key) result.set(key, label);
  }
  return [...result.entries()].map(([key, label]) => ({ key, label }));
}

function itemDecade(item) {
  const year = Number.parseInt(item.year, 10);
  return Number.isFinite(year) && year > 0 ? `${Math.floor(year / 10) * 10}s` : "";
}

function buildPreferenceProfile(votes) {
  const keys = Object.keys(votes || {}).sort();
  const profile = {
    votes: keys.length,
    revision: stableHash(keys.map((key) => `${key}:${votes[key] === true ? 1 : 0}`).join("|")),
    genres: {},
    decades: {},
  };
  const addSignal = (table, key, label, liked) => {
    if (!key) return;
    const signal = table[key] || { label, likes: 0, dislikes: 0 };
    if (liked) signal.likes += 1;
    else signal.dislikes += 1;
    table[key] = signal;
  };

  for (const key of keys) {
    const item = state.itemsByKey.get(key);
    if (!item) continue;
    const liked = votes[key] === true;
    for (const genre of itemGenres(item)) {
      addSignal(profile.genres, genre.key, genre.label, liked);
    }
    const decade = itemDecade(item);
    addSignal(profile.decades, decade, decade, liked);
  }
  return profile;
}

function preferenceSignal(signal) {
  if (!signal) return 0;
  const likes = Number(signal.likes) || 0;
  const dislikes = Number(signal.dislikes) || 0;
  return (likes - 0.8 * dislikes) / (likes + dislikes + 2);
}

function profileAffinity(profile, item) {
  if (!profile || !profile.votes) return 0;
  const genreSignals = itemGenres(item)
    .map(({ key }) => preferenceSignal(profile.genres?.[key]));
  const genreScore = genreSignals.length
    ? genreSignals.reduce((sum, score) => sum + score, 0) / genreSignals.length
    : 0;
  const decade = itemDecade(item);
  const decadeScore = decade ? preferenceSignal(profile.decades?.[decade]) : 0;
  if (genreSignals.length && decade) return genreScore * 0.85 + decadeScore * 0.15;
  return genreSignals.length ? genreScore : decadeScore;
}

function orderedItems() {
  const preferences = state.room?.preferences || {};
  const type = preferences.type || "all";
  const language = preferences.language || "all";
  const members = state.room?.members || {};
  const profiles = state.room?.profiles || {};
  const profileStamp = [members.owner, members.guest]
    .filter(Boolean)
    .sort()
    .map((uid) => `${uid}:${profiles[uid]?.revision || 0}`)
    .join(",");
  const deckKey = `${state.code}:${type}:${language}:${profileStamp}`;
  if (state.deckKey !== deckKey) {
    const ownerProfile = profiles[members.owner];
    const guestProfile = profiles[members.guest];
    state.deck = state.items
      .filter((item) => (type === "all" || item.t === type)
        && (language === "all" || item.country === language))
      .map((item) => {
        const key = itemKey(item);
        const ownerScore = profileAffinity(ownerProfile, item);
        const guestScore = profileAffinity(guestProfile, item);
        const sharedStyle = Math.min(ownerScore, guestScore) * 0.7
          + ((ownerScore + guestScore) / 2) * 0.3;
        const rating = Math.min(10, Math.max(0, Number.parseFloat(item.r || item.tmdbRating) || 0));
        return {
          ...item,
          _key: key,
          _rank: stableHash(`${state.code}:${key}`) / 0xffffffff,
          _score: sharedStyle + rating * 0.0005,
        };
      })
      .sort((a, b) => (b._score - a._score) || (a._rank - b._rank));
    state.deckKey = deckKey;
  }
  return state.deck;
}

function roomPath(...parts) {
  return ["rooms", state.code, ...parts].join("/");
}

function matchesForRoom() {
  const members = state.room?.members || {};
  const guest = members.guest;
  const owner = members.owner;
  return Object.keys(state.room?.matches || {})
    .filter((key) => state.room.matches[key] === true)
    .map((key) => state.items.find((item) => itemKey(item) === key))
    .filter(Boolean);
}

function renderMatches() {
  const matches = matchesForRoom();
  el.matchesSection.hidden = matches.length === 0;
  el.matchCount.textContent = String(matches.length);
  el.matchesList.innerHTML = matches.map((item) => {
    const cover = String(item.cover || "").trim();
    const media = cover
      ? `<img src="${safeText(cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="${safeText(item.cn || item.name)}">`
      : `<div class="match-placeholder">${safeText(item.cn || item.name)}</div>`;
    const details = [item.year, item.t === "m" ? "Film" : "Serie TV"].filter(Boolean).join(" · ");
    return `<article class="match-item">${media}<div class="match-item-copy"><strong>${safeText(item.cn || item.name)}</strong><span>${safeText(details)}</span></div></article>`;
  }).join("");
  installPosterFallbacks(el.matchesList);
}

function installPosterFallbacks(container) {
  container.querySelectorAll("img[data-fallback]").forEach((image) => {
    image.addEventListener("error", () => {
      const fallback = document.createElement("div");
      fallback.className = "match-placeholder";
      fallback.textContent = image.dataset.fallback || "Copertina non disponibile";
      image.replaceWith(fallback);
    }, { once: true });
  });
}

function renderCurrent() {
  if (!state.room || !state.uid) return;
  if (!state.room.preferencesLoaded) {
    el.swipeStage.hidden = true;
    el.deckEmpty.hidden = true;
    renderMatches();
    status(el.roomStatus, "Caricamento delle preferenze della stanza…");
    return;
  }
  if (!state.room.preferences) {
    el.swipeStage.hidden = true;
    el.deckEmpty.hidden = true;
    renderMatches();
    status(el.roomStatus, "Questa è una stanza precedente senza preferenze. Esci e crea una nuova stanza.", true);
    return;
  }
  const ownVotes = state.room.userVotes?.[state.uid] || {};
  const deck = orderedItems();
  const selected = deck.find((item) => !Object.prototype.hasOwnProperty.call(ownVotes, item._key));
  state.current = selected || null;
  el.swipeStage.hidden = !selected;
  el.deckEmpty.hidden = Boolean(selected);
  renderMatches();

  const guestPresent = Boolean(state.room.members?.guest);
  const preferences = state.room.preferences || { type: "all", language: "all" };
  const typeLabel = { all: "Film e serie TV", m: "Solo film", s: "Solo serie TV" }[preferences.type] || "Film e serie TV";
  const languageLabel = {
    all: "Tutte le lingue",
    IT: "Italiano (IT)",
    FR: "Francese (FR)",
    EN: "Inglese (EN)",
    AR: "Arabo (AR)",
  }[preferences.language] || "Tutte le lingue";
  el.roomPreferences.textContent = `${typeLabel} · ${languageLabel}`;
  status(
    el.roomStatus,
    guestPresent
      ? "I consigli si adattano ai gusti di entrambi man mano che fate swipe."
      : "Condividi il link: i consigli si adatteranno ai gusti di entrambi.",
  );
  if (!selected) return;

  const cover = String(selected.cover || "").trim();
  el.swipePoster.innerHTML = cover
    ? `<img src="${safeText(cover)}" alt="" fetchpriority="high" referrerpolicy="no-referrer" data-fallback="${safeText(selected.cn || selected.name)}">`
    : `<div class="poster-placeholder">${safeText(selected.cn || selected.name)}</div>`;
  const poster = el.swipePoster.querySelector("img[data-fallback]");
  if (poster) {
    poster.addEventListener("error", () => {
      const fallback = document.createElement("div");
      fallback.className = "poster-placeholder";
      fallback.textContent = poster.dataset.fallback || "Copertina non disponibile";
      poster.replaceWith(fallback);
    }, { once: true });
  }
  el.typeBadge.textContent = selected.t === "m" ? "Film" : "Serie TV";
  el.ratingBadge.textContent = selected.r || selected.tmdbRating || "";
  el.title.textContent = selected.cn || selected.name || "Titolo";
  el.meta.textContent = [selected.year, selected.country].filter(Boolean).join(" · ");
  el.genre.textContent = selected.genre || selected.cat || "";
  el.description.textContent = selected.overview || "";
  el.description.hidden = !selected.overview;
  el.deckProgress.textContent = `${Object.keys(ownVotes).length.toLocaleString("it-IT")} votati da te`;
}

function stopRoomListeners() {
  for (const unsubscribe of state.unsubscribers) unsubscribe();
  state.unsubscribers = [];
}

function listenToRoom() {
  stopRoomListeners();
  state.room = {
    members: {},
    matches: {},
    userVotes: {},
    profiles: {},
    preferences: null,
    preferencesLoaded: false,
  };

  const listen = (path, key, fallback = {}) => {
    state.unsubscribers.push(onValue(ref(state.db, roomPath(...path)), (snapshot) => {
      state.room[key] = snapshot.val() || fallback;
      renderCurrent();
    }, (error) => status(el.roomStatus, error.message || "Errore nel leggere la stanza.", true)));
  };
  listen(["members"], "members");
  state.unsubscribers.push(onValue(ref(state.db, roomPath("preferences")), (snapshot) => {
    state.room.preferences = snapshot.val();
    state.room.preferencesLoaded = true;
    renderCurrent();
  }, (error) => {
    state.room.preferences = null;
    state.room.preferencesLoaded = true;
    status(el.roomStatus, error.message || "Non riesco a leggere le preferenze della stanza.", true);
  }));
  state.unsubscribers.push(onValue(ref(state.db, roomPath("userVotes", state.uid)), (snapshot) => {
    const votes = snapshot.val() || {};
    state.room.userVotes = { [state.uid]: votes };
    renderCurrent();
    syncPreferenceProfile(votes);
  }, (error) => status(el.roomStatus, error.message || "Errore nel leggere i tuoi voti.", true)));
  listen(["matches"], "matches");
  listen(["profiles"], "profiles");
}

async function syncPreferenceProfile(votes) {
  if (!state.uid || !state.db || !state.room) return;
  const profile = buildPreferenceProfile(votes);
  const current = state.room.profiles?.[state.uid];
  if (current?.revision === profile.revision && current?.votes === profile.votes) return;
  try {
    await set(ref(state.db, roomPath("profiles", state.uid)), profile);
  } catch (error) {
    status(
      el.roomStatus,
      `Non riesco a salvare il profilo di gusti condiviso: ${error.message || "controlla le regole Firebase"}`,
      true,
    );
  }
}

async function openRoom(code, create = false, preferences = null) {
  const cleanCode = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleanCode.length < 8 || cleanCode.length > 10) {
    throw new Error("Il codice stanza non è valido.");
  }

  state.code = cleanCode;
  await loadCatalog();
  if (create) {
    await set(ref(state.db, roomPath()), {
      createdAt: Date.now(),
      members: { owner: state.uid },
      preferences: preferences || { type: "all", language: "all" },
    });
  } else {
    await set(ref(state.db, roomPath("members", "guest")), state.uid);
  }

  el.roomCode.textContent = state.code;
  el.roomInput.value = state.code;
  el.setupPanel.hidden = true;
  el.roomOptions.hidden = true;
  el.roomPanel.hidden = false;
  el.matchesSection.hidden = true;
  el.swipeStage.hidden = true;
  el.deckEmpty.hidden = true;
  const url = new URL(location.href);
  url.searchParams.set("room", state.code);
  history.replaceState(null, "", url);
  listenToRoom();
}

async function vote(liked) {
  if (!state.current || state.busy) return;
  state.busy = true;
  el.like.disabled = true;
  el.dislike.disabled = true;
  const current = state.current;
  try {
    await set(ref(state.db, roomPath("userVotes", state.uid, current._key)), Boolean(liked));
    if (liked) {
      try {
        await set(ref(state.db, roomPath("matches", current._key)), true);
      } catch {
        // The match write is denied until the other participant also likes it.
      }
    }
  } catch (error) {
    status(el.roomStatus, error.message || "Non sono riuscito a salvare il voto.", true);
  } finally {
    state.busy = false;
    el.like.disabled = false;
    el.dislike.disabled = false;
  }
}

function leaveRoom() {
  stopRoomListeners();
  state.code = "";
  state.room = null;
  state.current = null;
  const url = new URL(location.href);
  url.searchParams.delete("room");
  history.replaceState(null, "", url);
  el.roomPanel.hidden = true;
  el.setupPanel.hidden = false;
  el.roomOptions.hidden = false;
  status(el.setupStatus, "Puoi creare una stanza o entrare con un codice.");
}

async function start() {
  el.createRoom.disabled = true;
  el.roomInput.disabled = true;
  el.joinForm.querySelector("button").disabled = true;
  if (!configReady) {
    el.configHelp.hidden = false;
    el.createRoom.disabled = true;
    el.roomInput.disabled = true;
    el.joinForm.querySelector("button").disabled = true;
    status(el.setupStatus, "Firebase non è ancora configurato.");
    return;
  }

  try {
    const app = initializeApp(firebaseConfig);
    const appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(firebaseConfig.recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
    await getToken(appCheck, true);
    const auth = getAuth(app);
    state.db = getDatabase(app);
    const credential = await signInAnonymously(auth);
    state.uid = credential.user.uid;
    el.createRoom.disabled = false;
    el.roomInput.disabled = false;
    el.joinForm.querySelector("button").disabled = false;
    status(el.setupStatus, "Pronto. Crea una stanza o inserisci il codice ricevuto.");
    const roomFromUrl = new URLSearchParams(location.search).get("room");
    if (roomFromUrl) await openRoom(roomFromUrl, false);
  } catch (error) {
    status(el.setupStatus, error.message || "Connessione Firebase non riuscita.", true);
  }
}

el.createRoom.addEventListener("click", async () => {
  try {
    status(el.setupStatus, "Creo la stanza…");
    await openRoom(makeRoomCode(), true, {
      type: el.contentType.value,
      language: el.contentLanguage.value,
    });
  } catch (error) {
    status(el.setupStatus, error.message || "Non sono riuscito a creare la stanza.", true);
  }
});

el.joinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    status(el.setupStatus, "Entro nella stanza…");
    await openRoom(el.roomInput.value, false);
  } catch (error) {
    status(el.setupStatus, error.message || "Non sono riuscito a entrare nella stanza.", true);
  }
});

el.copyRoom.addEventListener("click", async () => {
  const link = new URL(location.href);
  link.searchParams.set("room", state.code);
  try {
    await navigator.clipboard.writeText(link.toString());
    status(el.roomStatus, "Link copiato. Invialo all’altra persona.");
  } catch {
    status(el.roomStatus, link.toString());
  }
});

el.leaveRoom.addEventListener("click", leaveRoom);
el.like.addEventListener("click", () => vote(true));
el.dislike.addEventListener("click", () => vote(false));
const swipeCard = $("swipeCard");
let swipeStart = null;
swipeCard.addEventListener("pointerdown", (event) => {
  if (state.busy || event.target.closest("button")) return;
  swipeStart = { x: event.clientX, y: event.clientY, id: event.pointerId };
  swipeCard.setPointerCapture(event.pointerId);
});
swipeCard.addEventListener("pointermove", (event) => {
  if (!swipeStart || event.pointerId !== swipeStart.id) return;
  const dx = event.clientX - swipeStart.x;
  const dy = event.clientY - swipeStart.y;
  if (Math.abs(dx) > Math.abs(dy)) {
    swipeCard.style.transform = `translateX(${dx}px) rotate(${Math.max(-12, Math.min(12, dx / 20))}deg)`;
  }
});
swipeCard.addEventListener("pointerup", (event) => {
  if (!swipeStart || event.pointerId !== swipeStart.id) return;
  const dx = event.clientX - swipeStart.x;
  const dy = event.clientY - swipeStart.y;
  swipeStart = null;
  swipeCard.style.transform = "";
  if (Math.abs(dx) > 85 && Math.abs(dx) > Math.abs(dy)) vote(dx > 0);
});
swipeCard.addEventListener("pointercancel", () => {
  swipeStart = null;
  swipeCard.style.transform = "";
});
document.addEventListener("keydown", (event) => {
  if (el.roomPanel.hidden || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "ArrowLeft") vote(false);
  if (event.key === "ArrowRight") vote(true);
});

start();
