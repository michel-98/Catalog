#!/usr/bin/env python3
"""Refresh a film/series catalogue and enrich newly added entries with TMDB."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import json
import os
import re
import sys
import time
import unicodedata


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "docs" / "data"
YEAR_RE = re.compile(r"\b(19[2-9]\d|20[0-4]\d)\b")
COUNTRY_RE = re.compile(r"^\s*\|\s*([A-Za-z]{2,3})\s*\|\s*")
QUALITY_RE = re.compile(r"\b(4K|2160P|UHD|FHD|1080P?|720P?|SD|480P?|HEVC|H\.?265|H\.?264|X265|X264)\b", re.I)
DEFAULT_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                  "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
}
LANG_RE = re.compile(
    r"\b(MULTI|ITA|ENG|FRA|DEU|GER|ESP|SPA|RUS|POR|ARA|TUR|POL|NLD|SWE|HIN|JPN|KOR|CHI|VOSTFR|VOST|SUB)\b",
    re.I,
)


def request_json(url, *, headers=None, timeout=60, retries=4):
    last_error = None
    for attempt in range(retries):
        try:
            req = Request(url, headers=headers or DEFAULT_HEADERS)
            with urlopen(req, timeout=timeout) as response:
                return json.loads(response.read().decode("utf-8-sig"))
        except HTTPError as exc:
            last_error = exc
            if exc.code == 429 or 500 <= exc.code < 600:
                time.sleep(min(2 ** attempt, 20))
                continue
            raise
        except (URLError, TimeoutError, json.JSONDecodeError) as exc:
            last_error = exc
            time.sleep(min(2 ** attempt, 20))
    raise RuntimeError(f"request failed after retries: {last_error}")


def api_call(base_url, username, password, action=None):
    query = {"username": username, "password": password}
    if action:
        query["action"] = action
    url = base_url.rstrip("/") + "/player_api.php?" + urlencode(query)
    return request_json(url, timeout=90)


def clean_title(raw):
    value = COUNTRY_RE.sub("", str(raw or "")).strip()
    value = YEAR_RE.sub(" ", value)
    value = QUALITY_RE.sub(" ", value)
    value = LANG_RE.sub(" ", value)
    value = re.sub(r"[\[\](){}]", " ", value)
    value = re.sub(r"[\s\-_|:]+", " ", value).strip()
    return re.sub(r"\s{2,}", " ", value) or str(raw or "").strip()


def parsed_fields(raw, category=""):
    raw = str(raw or "")
    country_match = COUNTRY_RE.match(raw)
    country = country_match.group(1).upper() if country_match else ""
    years = YEAR_RE.findall(raw)
    quality = list(dict.fromkeys(m.group(1).upper() for m in QUALITY_RE.finditer(raw)))
    languages = list(dict.fromkeys(m.group(1).upper() for m in LANG_RE.finditer(raw)))
    subs = [lang for lang in languages if lang in ("VOST", "VOSTFR", "SUB")]
    languages = [lang for lang in languages if lang not in subs]
    cat = re.sub(r"^\s*\|\s*[A-Za-z]{2,3}\s*\|\s*", "", str(category or ""))
    return {
        "cn": clean_title(raw),
        "country": country,
        "year": years[-1] if years else "",
        "q": "+".join(quality),
        "lang": "+".join(languages),
        "sub": "+".join(subs),
        "cat": str(category or "").strip(),
        "categoryLabel": cat.strip(),
    }


def category_map(items):
    return {
        str(item.get("category_id", "")).strip(): str(item.get("category_name", "")).strip()
        for item in (items if isinstance(items, list) else [])
        if isinstance(item, dict) and item.get("category_id") is not None
    }


def compact_item(item, kind, categories, previous=None):
    previous = previous or {}
    is_series = kind == "s"
    item_id = item.get("series_id") if is_series else item.get("stream_id")
    category_id = str(item.get("category_id", "")).strip()
    category = categories.get(category_id, "")
    title = str(item.get("name", "") or "")
    meta = parsed_fields(title, category)
    tmdb_id = str(item.get("tmdb_id", "") or previous.get("tmdb", "")).strip()
    if tmdb_id in ("0", "None"):
        tmdb_id = ""
    release = str(item.get("releaseDate") or item.get("release_date") or "")
    year = meta["year"] or (YEAR_RE.search(release).group(1) if YEAR_RE.search(release) else "")
    genre = str(item.get("genre", "") or previous.get("genre", "")).strip()

    return {
        "t": kind,
        "id": str(item_id or ""),
        "name": title,
        "cn": str(previous.get("cn") or meta["cn"]),
        "country": meta["country"] or str(previous.get("country", "")),
        "year": year or str(previous.get("year", "")),
        "q": meta["q"] or str(previous.get("q", "")),
        "lang": meta["lang"] or str(previous.get("lang", "")),
        "sub": meta["sub"] or str(previous.get("sub", "")),
        "cat": category or str(previous.get("cat", "")),
        "genre": genre,
        "r": str(item.get("rating", "") or previous.get("r", "")),
        "cover": str(item.get("cover") or item.get("stream_icon") or previous.get("cover", "")),
        "tmdb": tmdb_id,
        "tmdbRating": str(previous.get("tmdbRating", "")),
        "runtime": str(item.get("duration") or item.get("episode_run_time") or previous.get("runtime", "")),
        "overview": str(item.get("plot") or item.get("overview") or previous.get("overview", "")),
        "director": str(item.get("director") or previous.get("director", "")),
        "cast": str(item.get("cast") or item.get("actors") or previous.get("cast", "")),
        "tmdbPending": bool(previous.get("tmdbPending", False)),
        "tmdbChecked": bool(previous.get("tmdbChecked", False)),
        "ext": str(item.get("container_extension", "") or previous.get("ext", "")),
        "added": str(item.get("added", "") or previous.get("added", "")),
    }


def tmdb_detail(kind, tmdb_id, key):
    resource = "tv" if kind == "s" else "movie"
    url = f"https://api.themoviedb.org/3/{resource}/{tmdb_id}?language=it-IT"
    if key.startswith("eyJ") or len(key) > 60:
        headers = {"Authorization": f"Bearer {key}", "Accept": "application/json"}
    else:
        url += "&" + urlencode({"api_key": key})
        headers = {"Accept": "application/json"}
    return request_json(url, headers=headers, timeout=45)


def tmdb_auth(url, key):
    if key.startswith("eyJ") or len(key) > 60:
        return url, {"Authorization": f"Bearer {key}", "Accept": "application/json"}
    separator = "&" if "?" in url else "?"
    return url + separator + urlencode({"api_key": key}), {"Accept": "application/json"}


def title_key(value):
    value = unicodedata.normalize("NFKD", str(value or ""))
    value = "".join(ch for ch in value if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", "", value.casefold())


def find_tmdb_id(item, key):
    resource = "tv" if item["t"] == "s" else "movie"
    query = item.get("cn") or item.get("name")
    url = f"https://api.themoviedb.org/3/search/{resource}?" + urlencode({
        "language": "it-IT",
        "query": query,
    })
    if item.get("year"):
        year_field = "first_air_date_year" if item["t"] == "s" else "year"
        url += "&" + urlencode({year_field: item["year"]})
    url, headers = tmdb_auth(url, key)
    data = request_json(url, headers=headers, timeout=45)
    wanted = title_key(query)
    for result in data.get("results", []):
        candidate = result.get("name") if item["t"] == "s" else result.get("title")
        if wanted and title_key(candidate) == wanted:
            return str(result.get("id") or "")
    return ""


def enrich_new_item(item, key):
    tmdb_id = item.get("tmdb") or find_tmdb_id(item, key)
    if not tmdb_id:
        item["tmdbPending"] = False
        item["tmdbChecked"] = True
        return False
    item["tmdb"] = str(tmdb_id)
    apply_tmdb(item, tmdb_detail(item["t"], tmdb_id, key))
    item["tmdbPending"] = False
    item["tmdbChecked"] = True
    return True


def apply_tmdb(item, detail):
    genres = detail.get("genres") or []
    genre = ", ".join(
        str(g.get("name", "")).strip()
        for g in genres
        if isinstance(g, dict) and g.get("name")
    )
    date_value = detail.get("release_date") or detail.get("first_air_date") or ""
    date_match = YEAR_RE.search(str(date_value))
    if genre:
        item["genre"] = genre
    if date_match:
        item["year"] = date_match.group(1)
    vote = detail.get("vote_average")
    if vote is not None:
        item["tmdbRating"] = str(vote)
    runtime = detail.get("runtime")
    if runtime is None:
        runtimes = detail.get("episode_run_time") or []
        runtime = runtimes[0] if runtimes else ""
    if runtime:
        item["runtime"] = str(runtime)
    if detail.get("overview"):
        item["overview"] = str(detail["overview"])


def load_previous(path):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return {str(item.get("id")): item for item in data if isinstance(item, dict)}
    except (FileNotFoundError, json.JSONDecodeError):
        return {}


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temp.replace(path)


def needs_tmdb_data(item):
    return not str(item.get("genre") or "").strip()


def select_tmdb_candidates(current, previous, limit):
    new_or_retry = []
    missing_existing = []
    for item in current:
        old = previous.get(str(item.get("id", "")))
        if old is None or old.get("tmdbPending"):
            new_or_retry.append(item)
        elif not old.get("tmdbChecked") and needs_tmdb_data(item):
            missing_existing.append(item)

    # Backfill the most recently added catalog items first, without querying
    # the whole historical catalogue in one workflow run.
    missing_existing.sort(key=lambda item: str(item.get("added") or ""), reverse=True)
    return new_or_retry + missing_existing[:max(0, limit)]


def refresh_kind(kind, cats_action, items_action, previous, key):
    try:
        categories = category_map(api_call(BASE_URL, USERNAME, PASSWORD, cats_action))
        source = api_call(BASE_URL, USERNAME, PASSWORD, items_action)
    except HTTPError as exc:
        raise SystemExit(f"Catalog API request failed (HTTP {exc.code}).") from None
    except Exception as exc:  # noqa: BLE001
        raise SystemExit(f"Catalog API request failed ({type(exc).__name__}).") from None
    source = source if isinstance(source, list) else []
    current = []
    seen = set()

    for raw in source:
        if not isinstance(raw, dict):
            continue
        item_id = str((raw.get("series_id") if kind == "s" else raw.get("stream_id")) or "").strip()
        if not item_id or item_id in seen:
            continue
        seen.add(item_id)
        old = previous.get(item_id)
        item = compact_item(raw, kind, categories, old)
        current.append(item)

    try:
        missing_limit = max(0, int(os.environ.get("TMDB_ENRICH_LIMIT", "100")))
    except ValueError:
        missing_limit = 100
    candidates = select_tmdb_candidates(current, previous, missing_limit)
    failures = []
    unmatched = 0
    if candidates:
        print(f"{'Serie TV' if kind == 's' else 'Film'} da arricchire (nuovi/tentativi + mancanti): {len(candidates)}")
        with ThreadPoolExecutor(max_workers=6) as pool:
            futures = {pool.submit(enrich_new_item, it, key): it for it in candidates}
            for future in as_completed(futures):
                item = futures[future]
                try:
                    if not future.result():
                        unmatched += 1
                except Exception as exc:  # noqa: BLE001
                    if isinstance(exc, HTTPError) and exc.code == 407:
                        raise SystemExit(
                            "Il runner GitHub riceve HTTP 407 (proxy authentication required) "
                            "durante la richiesta TMDB. Nessun aggiornamento è stato scritto."
                        ) from exc
                    item["tmdbPending"] = True
                    failures.append(f"{item['id']}: {type(exc).__name__}")
    else:
        print(f"{'Serie TV' if kind == 's' else 'Film'}: nessun dato TMDB mancante.")

    current.sort(key=lambda it: (it["cn"] or it["name"]).casefold())
    return current, failures, unmatched


def main():
    global BASE_URL, USERNAME, PASSWORD
    try:
        config = json.loads(os.environ["CREDENTIALS_JSON"])
    except (KeyError, json.JSONDecodeError) as exc:
        raise SystemExit("Secret CREDENTIALS_JSON mancante o non è un JSON valido.") from exc

    BASE_URL = str(config.get("url") or config.get("server") or "").strip()
    USERNAME = str(config.get("username") or config.get("code") or "").strip()
    PASSWORD = str(config.get("password") or config.get("psw") or "").strip()
    tmdb_key = str(config.get("tmdb_key") or config.get("tmdb") or "").strip()

    if not BASE_URL or not USERNAME or not PASSWORD:
        raise SystemExit("CREDENTIALS_JSON deve contenere url, code e psw (o username/password).")
    if not tmdb_key:
        raise SystemExit("CREDENTIALS_JSON deve contenere tmdb_key per arricchire i nuovi titoli.")
    if not BASE_URL.startswith(("http://", "https://")):
        BASE_URL = "http://" + BASE_URL
    BASE_URL = BASE_URL.rstrip("/") + "/"

    DATA.mkdir(parents=True, exist_ok=True)
    old_movies = load_previous(DATA / "movies.json")
    old_series = load_previous(DATA / "series.json")

    try:
        login = api_call(BASE_URL, USERNAME, PASSWORD)
    except HTTPError as exc:
        if exc.code == 407:
            challenge = str(exc.headers.get("Proxy-Authenticate", "") if exc.headers else "")
            scheme = challenge.split()[0] if challenge else "non indicato"
            raise SystemExit(
                f"Il runner GitHub riceve HTTP 407 (proxy authentication required; "
                f"challenge: {scheme}) dal server o dalla rete. "
                "Nessun aggiornamento è stato scritto."
            ) from exc
        raise SystemExit(f"Connessione al catalogo non riuscita (HTTP {exc.code}).") from exc
    if not isinstance(login, dict) or str((login.get("user_info") or {}).get("auth")) != "1":
        raise SystemExit("Accesso al catalogo rifiutato: controlla url e credenziali.")

    movies, movie_failures, movie_unmatched = refresh_kind(
        "m", "get_vod_categories", "get_vod_streams", old_movies, tmdb_key
    )
    series, series_failures, series_unmatched = refresh_kind(
        "s", "get_series_categories", "get_series", old_series, tmdb_key
    )

    write_json(DATA / "movies.json", movies)
    write_json(DATA / "series.json", series)
    write_json(DATA / "meta.json", {
        "movies": len(movies),
        "series": len(series),
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    })

    failures = movie_failures + series_failures
    unmatched = movie_unmatched + series_unmatched
    if unmatched:
        print(f"TMDB: nessuna corrispondenza esatta per {unmatched} nuovi titoli.")
    print(f"Catalogo aggiornato: {len(movies)} film, {len(series)} serie TV.")
    if failures:
        # Do not log request URLs, tokens, or credential values.
        print(f"Attenzione: arricchimento TMDB non riuscito per {len(failures)} nuovi titoli.")
        for failure in failures[:10]:
            print(f"  {failure}")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("Aggiornamento interrotto.")
