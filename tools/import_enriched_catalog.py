#!/usr/bin/env python3
"""Import enriched movie and series CSV exports into the public web catalogue."""

import argparse
import csv
import json
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "docs" / "data"


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def read_previous(path):
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return {
        str(row.get("id")): row
        for row in rows
        if isinstance(row, dict) and row.get("id") is not None
    }


def text(value):
    return str(value or "").strip()


def map_row(row, kind, previous):
    item_id = text(row.get("series_id") if kind == "s" else row.get("vod_id"))
    old = previous.get(item_id, {})
    genre = text(row.get("genre")) or text(old.get("genre"))

    return {
        "t": kind,
        "id": item_id,
        "name": text(row.get("name")) or text(old.get("name")),
        "cn": text(row.get("clean_name")) or text(old.get("cn")) or text(row.get("name")),
        "country": text(row.get("country")) or text(old.get("country")),
        "year": text(row.get("year")) or text(old.get("year")),
        "q": text(row.get("quality")) or text(old.get("q")),
        "lang": text(row.get("languages")) or text(old.get("lang")),
        "sub": text(row.get("subs")) or text(old.get("sub")),
        "cat": text(row.get("category")) or text(old.get("cat")),
        "genre": genre,
        "r": text(row.get("rating")) or text(old.get("r")),
        "tmdbRating": text(old.get("tmdbRating")),
        "cover": text(row.get("cover")) or text(old.get("cover")),
        "tmdb": text(row.get("tmdb_id")) or text(old.get("tmdb")),
        "runtime": text(row.get("duration")) or text(row.get("episode_run_time")) or text(old.get("runtime")),
        "overview": text(row.get("plot")) or text(old.get("overview")),
        "director": text(row.get("director")) or text(old.get("director")),
        "cast": text(row.get("cast")) or text(old.get("cast")),
        "ext": text(row.get("container_extension")) or text(old.get("ext")),
        "added": text(row.get("added_date")) or text(old.get("added")),
        "tmdbChecked": bool(old.get("tmdbChecked") or genre),
        "tmdbPending": bool(old.get("tmdbPending") and not genre),
    }


def write_json(path, value):
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temp.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", required=True, type=Path, help="directory containing vod.csv and series.csv")
    args = parser.parse_args()

    movies_path = args.input_dir / "vod.csv"
    series_path = args.input_dir / "series.csv"
    if not movies_path.is_file() or not series_path.is_file():
        raise SystemExit("Required files not found: both vod.csv and series.csv must exist.")

    previous_movies = read_previous(DATA_DIR / "movies.json")
    previous_series = read_previous(DATA_DIR / "series.json")

    movies = [
        map_row(row, "m", previous_movies)
        for row in read_csv(movies_path)
        if text(row.get("vod_id"))
    ]
    series = [
        map_row(row, "s", previous_series)
        for row in read_csv(series_path)
        if text(row.get("series_id"))
    ]
    movies.sort(key=lambda item: (item["cn"] or item["name"]).casefold())
    series.sort(key=lambda item: (item["cn"] or item["name"]).casefold())

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    write_json(DATA_DIR / "movies.json", movies)
    write_json(DATA_DIR / "series.json", series)
    write_json(DATA_DIR / "meta.json", {
        "movies": len(movies),
        "series": len(series),
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    })

    def coverage(items, field):
        return sum(bool(text(item.get(field))) for item in items)

    print(f"Imported {len(movies):,} films and {len(series):,} series; live channels excluded.")
    for label, items in (("movies", movies), ("series", series)):
        print(
            f"{label}: genre {coverage(items, 'genre'):,}, year {coverage(items, 'year'):,}, "
            f"runtime {coverage(items, 'runtime'):,}, director {coverage(items, 'director'):,}, "
            f"cast {coverage(items, 'cast'):,}, overview {coverage(items, 'overview'):,}"
        )


if __name__ == "__main__":
    main()
