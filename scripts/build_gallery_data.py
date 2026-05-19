#!/usr/bin/env python3

from __future__ import annotations

import json
import os
import re
import time
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen


BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
SITE_DIR = BASE_DIR / "site"
CACHE_DIR = BASE_DIR / ".cache"
INPUT_PATH = DATA_DIR / "oscars_international_submissions_enriched.json"
OUTPUT_PATH = DATA_DIR / "oscars_international_submissions_gallery.json"
CACHE_PATH = CACHE_DIR / "tmdb_cache.json"
COUNTRY_CACHE_PATH = CACHE_DIR / "country_cache.json"

TMDB_API = "https://api.themoviedb.org/3"
TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p"
RESTCOUNTRIES_API = "https://restcountries.com/v3.1/all"
USER_AGENT = "oscarnomundo-gallery/1.0"
REQUEST_DELAY_SECONDS = 0.05

COUNTRY_ALIASES = {
    "Macedonia": "North Macedonia",
    "Ivory Coast": "Cote d'Ivoire",
    "Palestine": "Palestine, State of",
    "Russia": "Russian Federation",
    "Syria": "Syrian Arab Republic",
    "Tanzania": "Tanzania, United Republic of",
    "Venezuela": "Venezuela, Bolivarian Republic of",
    "Vietnam": "Viet Nam",
    "Laos": "Lao People's Democratic Republic",
    "Moldova": "Moldova, Republic of",
    "Bolivia": "Bolivia, Plurinational State of",
    "Iran": "Iran, Islamic Republic of",
    "Taiwan": "Taiwan",
    "South Korea": "Korea, Republic of",
    "North Korea": "Korea, Democratic People's Republic of",
    "Hong Kong": "Hong Kong",
}


def load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip("\"'")
        os.environ.setdefault(key, value)


def fetch_json(url: str, params: dict[str, Any] | None = None) -> Any:
    query = f"?{urlencode(params)}" if params else ""
    request = Request(f"{url}{query}", headers={"User-Agent": USER_AGENT})
    for attempt in range(7):
        try:
            with urlopen(request, timeout=60) as response:
                payload = json.load(response)
            time.sleep(REQUEST_DELAY_SECONDS)
            return payload
        except HTTPError as error:
            if error.code not in {429, 500, 502, 503, 504} or attempt == 6:
                raise
            retry_after = error.headers.get("Retry-After")
            if retry_after and retry_after.isdigit():
                time.sleep(int(retry_after) + REQUEST_DELAY_SECONDS)
            else:
                time.sleep((attempt + 1) * 2)
        except URLError:
            if attempt == 6:
                raise
            time.sleep((attempt + 1) * 2)


def normalize_text(value: str) -> str:
    text = re.sub(r"[^a-z0-9]+", " ", value.lower())
    return re.sub(r"\s+", " ", text).strip()


def title_score(candidate: dict[str, Any], title_en: str, title_original: str, release_year: int | None) -> float:
    score = 0.0
    normalized_titles = {normalize_text(title_en), normalize_text(title_original)} - {""}
    candidate_title = normalize_text(candidate.get("title", ""))
    candidate_original = normalize_text(candidate.get("original_title", ""))
    if candidate_title in normalized_titles:
        score += 3.0
    if candidate_original in normalized_titles:
        score += 3.0
    if any(title and title in candidate_title for title in normalized_titles):
        score += 1.0
    if any(title and title in candidate_original for title in normalized_titles):
        score += 1.0

    candidate_date = candidate.get("release_date") or ""
    candidate_year = int(candidate_date[:4]) if candidate_date[:4].isdigit() else None
    if release_year and candidate_year:
        diff = abs(release_year - candidate_year)
        if diff == 0:
            score += 2.0
        elif diff == 1:
            score += 1.0

    score += min((candidate.get("popularity") or 0) / 50, 1.5)
    return score


def image_url(size: str, path: str | None) -> str | None:
    if not path:
        return None
    return f"{TMDB_IMAGE_BASE}/{size}{path}"


def youtube_url(key: str | None) -> str | None:
    if not key:
        return None
    return f"https://www.youtube.com/watch?v={quote(key)}"


def load_cache() -> dict[str, Any]:
    if not CACHE_PATH.exists():
        return {}
    return json.loads(CACHE_PATH.read_text(encoding="utf-8"))


def load_country_cache() -> dict[str, Any]:
    if not COUNTRY_CACHE_PATH.exists():
        return {}
    return json.loads(COUNTRY_CACHE_PATH.read_text(encoding="utf-8"))


def save_cache(cache: dict[str, Any]) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def save_country_cache(cache: dict[str, Any]) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    COUNTRY_CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def fetch_country_records(cache: dict[str, Any]) -> list[dict[str, Any]]:
    if "records" not in cache:
        cache["records"] = fetch_json(
            RESTCOUNTRIES_API,
            {
                "fields": "name,altSpellings,cca2,latlng,flag,flags",
            },
        )
        save_country_cache(cache)
    return cache["records"]


def country_name_candidates(name: str) -> list[str]:
    candidates = [name]
    alias = COUNTRY_ALIASES.get(name)
    if alias:
        candidates.append(alias)
    return candidates


def build_country_index(records: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    index: dict[str, dict[str, Any]] = {}
    for record in records:
        names = [record.get("name", {}).get("common", ""), record.get("name", {}).get("official", "")]
        names.extend(record.get("altSpellings", []))
        for raw_name in names:
            normalized = normalize_text(raw_name)
            if normalized:
                index[normalized] = record
    return index


def country_metadata(name: str, index: dict[str, dict[str, Any]]) -> dict[str, Any]:
    for candidate in country_name_candidates(name):
        record = index.get(normalize_text(candidate))
        if not record:
            continue
        latlng = record.get("latlng") or []
        return {
            "name": name,
            "country_code": record.get("cca2"),
            "flag_emoji": record.get("flag"),
            "flag_svg": record.get("flags", {}).get("svg"),
            "lat": latlng[0] if len(latlng) > 0 else None,
            "lng": latlng[1] if len(latlng) > 1 else None,
        }
    return {
        "name": name,
        "country_code": None,
        "flag_emoji": None,
        "flag_svg": None,
        "lat": None,
        "lng": None,
    }


def tmdb_find_by_imdb(imdb_id: str, api_key: str, cache: dict[str, Any]) -> dict[str, Any] | None:
    cache_key = f"find:{imdb_id}"
    if cache_key not in cache:
        cache[cache_key] = fetch_json(
            f"{TMDB_API}/find/{imdb_id}",
            {
                "api_key": api_key,
                "external_source": "imdb_id",
                "language": "en-US",
            },
        )
    results = cache[cache_key].get("movie_results", [])
    return results[0] if results else None


def tmdb_search_movie(query: str, release_year: int | None, api_key: str, cache: dict[str, Any]) -> list[dict[str, Any]]:
    cache_key = f"search:{query}:{release_year or ''}"
    if cache_key not in cache:
        cache[cache_key] = fetch_json(
            f"{TMDB_API}/search/movie",
            {
                "api_key": api_key,
                "query": query,
                "year": release_year or "",
                "include_adult": "false",
                "language": "en-US",
            },
        )
    return cache[cache_key].get("results", [])


def tmdb_genre_index(api_key: str, cache: dict[str, Any]) -> dict[int, str]:
    cache_key = "genres:movie"
    if cache_key not in cache:
        cache[cache_key] = fetch_json(
            f"{TMDB_API}/genre/movie/list",
            {
                "api_key": api_key,
                "language": "en-US",
            },
        )
    return {genre["id"]: genre["name"] for genre in cache[cache_key].get("genres", []) if genre.get("id") and genre.get("name")}


def pick_tmdb_movie(film: dict[str, Any], api_key: str, cache: dict[str, Any]) -> tuple[dict[str, Any] | None, str | None, str]:
    imdb_id = film.get("imdb_id")
    release_year = film.get("release_year")
    if imdb_id:
        result = tmdb_find_by_imdb(imdb_id, api_key, cache)
        if result:
            return result, "imdb", "high"

    candidates: list[tuple[float, dict[str, Any], str]] = []
    for query, source in ((film.get("title_original"), "original_title"), (film.get("title_en"), "title_en")):
        if not query:
            continue
        for candidate in tmdb_search_movie(query, release_year, api_key, cache)[:8]:
            candidates.append((title_score(candidate, film.get("title_en", ""), film.get("title_original", ""), release_year), candidate, source))

    if not candidates:
        return None, None, "low"

    candidates.sort(key=lambda item: item[0], reverse=True)
    top_score, top_candidate, source = candidates[0]
    confidence = "high" if top_score >= 6 else "medium" if top_score >= 4 else "low"
    return top_candidate, source, confidence


def trailer_search_url(title_en: str, title_original: str, release_year: int | None) -> str:
    query = " ".join(part for part in [title_original or title_en, str(release_year or ""), "official trailer"] if part)
    return f"https://www.youtube.com/results?search_query={quote(query)}"


def build_curation_tags(submission: dict[str, Any]) -> list[str]:
    tags: list[str] = []
    status = submission["race_status"]["result_label"]
    if status == "submitted":
        tags.append("national pick")
        tags.append("hidden gem")
    elif status == "shortlisted":
        tags.append("academy shortlist")
    elif status == "nominated":
        tags.append("academy nominee")
    elif status == "winner":
        tags.append("academy winner")
    elif status == "disqualified":
        tags.append("disqualified")
    elif status == "withdrawn":
        tags.append("withdrawn")
    return tags


def build_gallery_dataset(base_dataset: dict[str, Any], api_key: str | None) -> dict[str, Any]:
    cache = load_cache()
    country_cache = load_country_cache()
    country_index = build_country_index(fetch_country_records(country_cache))
    genre_index = tmdb_genre_index(api_key, cache) if api_key else {}
    gallery_dataset = deepcopy(base_dataset)
    gallery_dataset["generated_at"] = datetime.now(timezone.utc).isoformat()
    all_submissions: list[dict[str, Any]] = []
    posters = 0
    trailers = 0
    overviews = 0

    for year in gallery_dataset["years"]:
        for submission in year["submissions"]:
            film = submission["film"]
            submission["country"] = {
                **submission["country"],
                **country_metadata(submission["country"]["name"], country_index),
            }
            gallery = {
                "poster_url": None,
                "poster_large_url": None,
                "backdrop_url": None,
                "overview": None,
                "trailer_name": None,
                "trailer_url": None,
                "genres": [],
                "runtime_minutes": None,
                "vote_average": None,
                "release_date": None,
                "tmdb_url": None,
                "tmdb_match_source": None,
                "tmdb_match_confidence": "low",
                "has_poster": False,
                "has_trailer": False,
                "has_overview": False,
                "curation_tags": build_curation_tags(submission),
            }

            if api_key:
                candidate, source, confidence = pick_tmdb_movie(film, api_key, cache)
                if candidate:
                    movie_id = candidate.get("id")
                    gallery.update(
                        {
                            "poster_url": image_url("w500", candidate.get("poster_path")),
                            "poster_large_url": image_url("w780", candidate.get("poster_path")),
                            "backdrop_url": image_url("w1280", candidate.get("backdrop_path")),
                            "overview": candidate.get("overview"),
                            "genres": [genre_index[genre_id] for genre_id in candidate.get("genre_ids", []) if genre_id in genre_index],
                            "runtime_minutes": None,
                            "vote_average": candidate.get("vote_average"),
                            "release_date": candidate.get("release_date"),
                            "tmdb_url": f"https://www.themoviedb.org/movie/{movie_id}",
                            "tmdb_match_source": source,
                            "tmdb_match_confidence": confidence,
                            "trailer_name": "YouTube search",
                            "trailer_url": trailer_search_url(film.get("title_en", ""), film.get("title_original", ""), film.get("release_year")),
                            "has_poster": bool(candidate.get("poster_path")),
                            "has_trailer": True,
                            "has_overview": bool(candidate.get("overview")),
                        }
                    )
                    film["tmdb_id"] = movie_id

            submission["gallery"] = gallery
            submission["data_quality"]["needs_manual_review"] = submission["data_quality"]["needs_manual_review"] or not gallery["has_poster"]
            posters += int(gallery["has_poster"])
            trailers += int(gallery["has_trailer"])
            overviews += int(gallery["has_overview"])
            all_submissions.append(submission)
        save_cache(cache)

    gallery_dataset["summary"]["posters"] = posters
    gallery_dataset["summary"]["trailers"] = trailers
    gallery_dataset["summary"]["overviews"] = overviews
    gallery_dataset["summary"]["tmdb_enabled"] = bool(api_key)
    gallery_dataset["summary"]["default_view"] = "all submissions, visually marked by Oscar outcome"
    gallery_dataset["summary"]["genres"] = sorted({genre for submission in all_submissions for genre in submission["gallery"].get("genres", [])})
    save_cache(cache)
    save_country_cache(country_cache)
    return gallery_dataset


def write_json(path: Path, payload: dict[str, Any]) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def write_site_data(path: Path, payload: dict[str, Any]) -> None:
    path.write_text("window.OSCAR_DATA = " + json.dumps(payload, ensure_ascii=False, indent=2) + ";\n", encoding="utf-8")


def main() -> int:
    load_dotenv(BASE_DIR / ".env")
    api_key = os.getenv("TMDB_API_KEY")
    base_dataset = json.loads(INPUT_PATH.read_text(encoding="utf-8"))
    gallery_dataset = build_gallery_dataset(base_dataset, api_key)
    write_json(OUTPUT_PATH, gallery_dataset)
    write_site_data(SITE_DIR / "data.js", gallery_dataset)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
