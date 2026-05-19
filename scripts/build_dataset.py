#!/usr/bin/env python3

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote, urlencode, urlparse
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
SITE_DIR = BASE_DIR / "site"

WIKIPEDIA_API = "https://en.wikipedia.org/w/api.php"
WIKIDATA_API = "https://www.wikidata.org/w/api.php"
TMDB_API = "https://api.themoviedb.org/3"
USER_AGENT = "oscarnomundo/1.0 (data visualization project)"
REQUEST_DELAY_SECONDS = 1.0


def academy_edition(oscar_year: int) -> int:
    return oscar_year - 1928


def ordinal(value: int) -> str:
    if 10 <= value % 100 <= 20:
        suffix = "th"
    else:
        suffix = {1: "st", 2: "nd", 3: "rd"}.get(value % 10, "th")
    return f"{value}{suffix}"


def category_label(oscar_year: int) -> str:
    if oscar_year <= 2019:
        return "Best Foreign Language Film"
    return "Best International Feature Film"


def page_title_for_year(oscar_year: int) -> str:
    return (
        f"List_of_submissions_to_the_{ordinal(academy_edition(oscar_year))}_Academy_Awards_"
        f"for_{category_label(oscar_year).replace(' ', '_')}"
    )


def fetch_json(url: str, params: dict[str, Any] | None = None) -> Any:
    query = f"?{urlencode(params)}" if params else ""
    request = Request(f"{url}{query}", headers={"User-Agent": USER_AGENT})
    for attempt in range(8):
        try:
            with urlopen(request, timeout=60) as response:
                payload = json.load(response)
            time.sleep(REQUEST_DELAY_SECONDS)
            return payload
        except HTTPError as error:
            if error.code not in {429, 500, 502, 503, 504} or attempt == 7:
                raise
            retry_after = error.headers.get("Retry-After")
            if retry_after and retry_after.isdigit():
                time.sleep(int(retry_after) + REQUEST_DELAY_SECONDS)
            else:
                time.sleep((5 * (attempt + 1)) + REQUEST_DELAY_SECONDS)
        except URLError:
            if attempt == 7:
                raise
            time.sleep((5 * (attempt + 1)) + REQUEST_DELAY_SECONDS)


def fetch_text(url: str, params: dict[str, Any] | None = None) -> str:
    query = f"?{urlencode(params)}" if params else ""
    request = Request(f"{url}{query}", headers={"User-Agent": USER_AGENT})
    for attempt in range(8):
        try:
            with urlopen(request, timeout=60) as response:
                payload = response.read().decode("utf-8")
            time.sleep(REQUEST_DELAY_SECONDS)
            return payload
        except HTTPError as error:
            if error.code not in {429, 500, 502, 503, 504} or attempt == 7:
                raise
            retry_after = error.headers.get("Retry-After")
            if retry_after and retry_after.isdigit():
                time.sleep(int(retry_after) + REQUEST_DELAY_SECONDS)
            else:
                time.sleep((5 * (attempt + 1)) + REQUEST_DELAY_SECONDS)
        except URLError:
            if attempt == 7:
                raise
            time.sleep((5 * (attempt + 1)) + REQUEST_DELAY_SECONDS)


def clean_text(value: str) -> str:
    value = re.sub(r"\[[^\]]+\]", "", value)
    value = value.replace("\xa0", " ")
    value = re.sub(r"\s+", " ", value)
    return value.strip(" \n\t-,:;")


def split_names(value: str) -> list[str]:
    text = clean_text(value)
    if not text:
        return []
    parts = re.split(r"\s*(?:,| and | & )\s*", text)
    return [part for part in (clean_text(part) for part in parts) if part]


def normalize_status(status: str) -> tuple[str, dict[str, bool]]:
    text = clean_text(status).lower()
    flags = {
        "submitted": True,
        "eligible": True,
        "shortlisted": False,
        "nominated": False,
        "winner": False,
        "disqualified": False,
        "withdrawn": False,
        "on_final_list": True,
    }
    label = "submitted"

    if "won academy award" in text or text == "winner":
        label = "winner"
        flags["shortlisted"] = True
        flags["nominated"] = True
        flags["winner"] = True
    elif "nominated" in text and "not nominated" not in text:
        label = "nominated"
        flags["shortlisted"] = True
        flags["nominated"] = True
    elif "shortlist" in text or "semi-final" in text:
        label = "shortlisted"
        flags["shortlisted"] = True
    elif "disqualified" in text:
        label = "disqualified"
        flags["eligible"] = False
        flags["disqualified"] = True
        flags["on_final_list"] = False
    elif "withdrawn" in text:
        label = "withdrawn"
        flags["eligible"] = False
        flags["withdrawn"] = True
    elif "not on the final list" in text or "not on final list" in text:
        label = "not_on_final_list"
        flags["eligible"] = False
        flags["on_final_list"] = False
    elif "not nominated" in text:
        label = "submitted"

    return label, flags


def wikipedia_url_from_title(title: str) -> str:
    return f"https://en.wikipedia.org/wiki/{quote(title.replace(' ', '_'))}"


def wikidata_url(entity_id: str) -> str:
    return f"https://www.wikidata.org/wiki/{entity_id}"


def imdb_url(imdb_id: str) -> str:
    return f"https://www.imdb.com/title/{imdb_id}/"


def extract_wiki_title(href: str | None) -> str | None:
    if not href:
        return None
    if href.startswith("/wiki/"):
        title = href.split("/wiki/", 1)[1]
    elif "wikipedia.org/wiki/" in href:
        title = href.split("/wiki/", 1)[1]
    else:
        return None
    title = title.split("#", 1)[0]
    title = title.split("?", 1)[0]
    if not title or title.startswith("Special:") or title.startswith("File:"):
        return None
    return unquote(title)


@dataclass
class Cell:
    text: str = ""
    links: list[str] = field(default_factory=list)


class TableParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.capture_table = False
        self.table_depth = 0
        self.in_row = False
        self.current_tag: str | None = None
        self.current_cell: Cell | None = None
        self.current_row: list[Cell] = []
        self.rows: list[list[Cell]] = []
        self.skip_text_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attrs_dict = dict(attrs)
        classes = attrs_dict.get("class", "") or ""
        if tag == "table" and "wikitable" in classes and not self.capture_table:
            self.capture_table = True
            self.table_depth = 1
            return
        if not self.capture_table:
            return

        if tag == "table":
            self.table_depth += 1
        elif tag == "tr":
            self.in_row = True
            self.current_row = []
        elif tag in {"td", "th"} and self.in_row:
            self.current_tag = tag
            self.current_cell = Cell()
        elif tag == "a" and self.current_cell is not None:
            href = attrs_dict.get("href")
            if href:
                self.current_cell.links.append(href)
        elif tag == "br" and self.current_cell is not None:
            self.current_cell.text += ", "
        elif tag == "sup":
            self.skip_text_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if not self.capture_table:
            return
        if tag == "sup" and self.skip_text_depth:
            self.skip_text_depth -= 1
        elif tag in {"td", "th"} and self.current_cell is not None:
            self.current_row.append(self.current_cell)
            self.current_cell = None
            self.current_tag = None
        elif tag == "tr" and self.in_row:
            if self.current_row:
                self.rows.append(self.current_row)
            self.current_row = []
            self.in_row = False
        elif tag == "table":
            self.table_depth -= 1
            if self.table_depth <= 0:
                self.capture_table = False

    def handle_data(self, data: str) -> None:
        if self.skip_text_depth or self.current_cell is None:
            return
        self.current_cell.text += data


def parse_submission_table(html: str) -> tuple[list[str], list[list[Cell]]]:
    parser = TableParser()
    parser.feed(html)
    if not parser.rows:
        raise RuntimeError("No wikitable found in submissions section")

    header_index = None
    for index, row in enumerate(parser.rows):
        header_text = [clean_text(cell.text).lower() for cell in row]
        if any("country" in cell for cell in header_text) and any("film title" in cell for cell in header_text):
            header_index = index
            break

    if header_index is None:
        raise RuntimeError("Could not locate submissions table header")

    headers = [clean_text(cell.text) for cell in parser.rows[header_index]]
    rows = parser.rows[header_index + 1 :]
    return headers, rows


def column_map(headers: list[str]) -> dict[str, int]:
    mapping: dict[str, int] = {}
    for index, header in enumerate(headers):
        normalized = clean_text(header).lower()
        if "country" in normalized:
            mapping["country"] = index
        elif "film title" in normalized:
            mapping["film_title"] = index
        elif "original" in normalized:
            mapping["original_title"] = index
        elif "language" in normalized:
            mapping["languages"] = index
        elif "director" in normalized:
            mapping["directors"] = index
        elif "result" in normalized:
            mapping["result"] = index
    required = {"country", "film_title", "languages", "directors", "result"}
    missing = required - set(mapping)
    if missing:
        raise RuntimeError(f"Missing required columns: {sorted(missing)}")
    return mapping


def get_cell(row: list[Cell], index: int | None) -> Cell:
    if index is None or index >= len(row):
        return Cell()
    return row[index]


def normalize_row_cells(row: list[Cell], header_count: int) -> list[Cell]:
    if len(row) == header_count:
        return row
    if header_count == 6 and len(row) == 5:
        return row[:2] + [Cell()] + row[2:]
    return row


def page_section_html(title: str, section_name: str) -> str:
    sections_response = fetch_json(
        WIKIPEDIA_API,
        {
            "action": "parse",
            "page": title,
            "prop": "sections",
            "format": "json",
        },
    )
    sections = sections_response["parse"]["sections"]
    section_number = None
    for section in sections:
        if clean_text(section.get("line", "")).lower() == section_name.lower():
            section_number = section["index"]
            break
    if section_number is None:
        raise RuntimeError(f"Could not find section '{section_name}' in {title}")
    section_response = fetch_json(
        WIKIPEDIA_API,
        {
            "action": "parse",
            "page": title,
            "prop": "text",
            "section": section_number,
            "format": "json",
        },
    )
    return section_response["parse"]["text"]["*"]


def batch_wikidata_ids_from_titles(titles: list[str]) -> dict[str, str]:
    resolved: dict[str, str] = {}
    for start in range(0, len(titles), 50):
        chunk = titles[start : start + 50]
        response = fetch_json(
            WIKIDATA_API,
            {
                "action": "wbgetentities",
                "sites": "enwiki",
                "titles": "|".join(chunk),
                "props": "sitelinks",
                "format": "json",
            },
        )
        for entity_id, entity in response.get("entities", {}).items():
            if entity_id == "-1":
                continue
            sitelink = entity.get("sitelinks", {}).get("enwiki", {})
            title = sitelink.get("title")
            if title:
                resolved[title.replace(" ", "_")] = entity_id
        time.sleep(0.05)
    return resolved


def batch_wikidata_entities(ids: list[str]) -> dict[str, Any]:
    entities: dict[str, Any] = {}
    for start in range(0, len(ids), 50):
        chunk = ids[start : start + 50]
        response = fetch_json(
            WIKIDATA_API,
            {
                "action": "wbgetentities",
                "ids": "|".join(chunk),
                "props": "claims|labels",
                "languages": "en",
                "format": "json",
            },
        )
        entities.update(response.get("entities", {}))
        time.sleep(0.05)
    return entities


def claim_value(entity: dict[str, Any], property_id: str) -> list[Any]:
    claims = entity.get("claims", {}).get(property_id, [])
    values = []
    for claim in claims:
        mainsnak = claim.get("mainsnak", {})
        datavalue = mainsnak.get("datavalue")
        if datavalue is not None:
            values.append(datavalue.get("value"))
    return values


def extract_release_year(entity: dict[str, Any]) -> int | None:
    values = claim_value(entity, "P577")
    for value in values:
        if isinstance(value, dict):
            time_value = value.get("time", "")
            match = re.match(r"^[+-](\d{4})", time_value)
            if match:
                return int(match.group(1))
    return None


def tmdb_imdb_lookup(title: str, original_title: str, release_year: int | None) -> tuple[str | None, int | None]:
    api_key = os.getenv("TMDB_API_KEY")
    if not api_key:
        return None, None

    candidates = [value for value in [original_title, title] if value]
    for query in candidates:
        response = fetch_json(
            f"{TMDB_API}/search/movie",
            {
                "api_key": api_key,
                "query": query,
                "year": release_year or "",
                "include_adult": "false",
            },
        )
        for result in response.get("results", [])[:5]:
            movie_id = result.get("id")
            if not movie_id:
                continue
            details = fetch_json(
                f"{TMDB_API}/movie/{movie_id}",
                {
                    "api_key": api_key,
                    "append_to_response": "external_ids",
                },
            )
            imdb_id = details.get("imdb_id") or details.get("external_ids", {}).get("imdb_id")
            if imdb_id:
                return imdb_id, movie_id
        time.sleep(0.1)
    return None, None


def infer_film_year(oscar_year: int, release_year: int | None) -> int:
    return release_year or (oscar_year - 1)


def serialize_cell(cell: Cell) -> dict[str, Any]:
    return {
        "text": clean_text(cell.text),
        "links": cell.links,
    }


def build_year(oscar_year: int) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    title = page_title_for_year(oscar_year)
    page_url = wikipedia_url_from_title(title)
    section_html = page_section_html(title, "Submissions")
    headers, rows = parse_submission_table(section_html)
    mapping = column_map(headers)

    raw_rows: list[dict[str, Any]] = []
    film_titles: list[str] = []

    for row in rows:
        row = normalize_row_cells(row, len(headers))
        country_cell = get_cell(row, mapping.get("country"))
        film_cell = get_cell(row, mapping.get("film_title"))
        original_cell = get_cell(row, mapping.get("original_title"))
        language_cell = get_cell(row, mapping.get("languages"))
        director_cell = get_cell(row, mapping.get("directors"))
        result_cell = get_cell(row, mapping.get("result"))

        film_page_title = None
        for link in film_cell.links:
            film_page_title = extract_wiki_title(link)
            if film_page_title:
                break

        country_page_title = None
        for link in country_cell.links:
            country_page_title = extract_wiki_title(link)
            if country_page_title:
                break

        if film_page_title:
            film_titles.append(film_page_title)

        raw_rows.append(
            {
                "country": clean_text(country_cell.text),
                "country_page_title": country_page_title,
                "film_title": clean_text(film_cell.text),
                "film_page_title": film_page_title,
                "original_title": clean_text(original_cell.text) or None,
                "languages_text": clean_text(language_cell.text),
                "directors_text": clean_text(director_cell.text),
                "result_text": clean_text(result_cell.text),
                "cells": {
                    "country": serialize_cell(country_cell),
                    "film_title": serialize_cell(film_cell),
                    "original_title": serialize_cell(original_cell),
                    "languages": serialize_cell(language_cell),
                    "directors": serialize_cell(director_cell),
                    "result": serialize_cell(result_cell),
                },
            }
        )

    title_to_wikidata = batch_wikidata_ids_from_titles(sorted(set(film_titles)))
    wikidata_ids = sorted(set(title_to_wikidata.values()))
    entities = batch_wikidata_entities(wikidata_ids)

    enriched_rows: list[dict[str, Any]] = []
    status_counts: dict[str, int] = {}
    eligible_total_inferred = 0

    for raw in raw_rows:
        label, flags = normalize_status(raw["result_text"])
        status_counts[label] = status_counts.get(label, 0) + 1
        if flags["eligible"]:
            eligible_total_inferred += 1

        film_title = raw["film_title"]
        original_title = raw["original_title"] or film_title
        directors = split_names(raw["directors_text"])
        languages = split_names(raw["languages_text"])

        wikipedia_film_title = raw["film_page_title"]
        wikidata_id = title_to_wikidata.get(wikipedia_film_title) if wikipedia_film_title else None
        entity = entities.get(wikidata_id) if wikidata_id else None

        imdb_id_value = None
        if entity:
            imdb_candidates = claim_value(entity, "P345")
            if imdb_candidates:
                imdb_id_value = imdb_candidates[0]
        release_year = extract_release_year(entity) if entity else None
        tmdb_id = None
        match_source = None
        match_confidence = "low"

        if imdb_id_value:
            match_source = "wikidata"
            match_confidence = "high"
        else:
            imdb_id_value, tmdb_id = tmdb_imdb_lookup(film_title, original_title, release_year)
            if imdb_id_value:
                match_source = "tmdb"
                match_confidence = "medium"

        sources = [
            {
                "type": "submission_index",
                "name": "Wikipedia submission list",
                "url": page_url,
            }
        ]
        if wikipedia_film_title:
            sources.append(
                {
                    "type": "film_wikipedia",
                    "name": "Wikipedia film page",
                    "url": wikipedia_url_from_title(wikipedia_film_title),
                }
            )
        if wikidata_id:
            sources.append(
                {
                    "type": "wikidata",
                    "name": "Wikidata entity",
                    "url": wikidata_url(wikidata_id),
                }
            )

        enriched_rows.append(
            {
                "oscar_year": oscar_year,
                "academy_edition": academy_edition(oscar_year),
                "category": category_label(oscar_year),
                "country": {
                    "name": raw["country"],
                    "wikipedia_title": raw["country_page_title"],
                },
                "film": {
                    "title_en": film_title,
                    "title_original": original_title,
                    "release_year": infer_film_year(oscar_year, release_year),
                    "languages": languages,
                    "director_names": directors,
                    "wikipedia_title": wikipedia_film_title,
                    "wikidata_id": wikidata_id,
                    "imdb_id": imdb_id_value,
                    "imdb_url": imdb_url(imdb_id_value) if imdb_id_value else None,
                    "tmdb_id": tmdb_id,
                },
                "race_status": {
                    **flags,
                    "result_label": label,
                    "result_text": raw["result_text"],
                },
                "sources": sources,
                "data_quality": {
                    "match_source": match_source,
                    "imdb_match_confidence": match_confidence,
                    "needs_manual_review": imdb_id_value is None or wikipedia_film_title is None,
                },
            }
        )

    raw_year = {
        "oscar_year": oscar_year,
        "academy_edition": academy_edition(oscar_year),
        "category": category_label(oscar_year),
        "page_title": title,
        "page_url": page_url,
        "headers": headers,
        "submissions": raw_rows,
    }
    enriched_year = {
        "oscar_year": oscar_year,
        "academy_edition": academy_edition(oscar_year),
        "film_year": oscar_year - 1,
        "category": category_label(oscar_year),
        "page_title": title,
        "page_url": page_url,
        "submissions_total_reported": len(enriched_rows),
        "eligible_total_reported": None,
        "eligible_total_inferred": eligible_total_inferred,
        "status_counts": status_counts,
        "submissions": enriched_rows,
    }
    return raw_year, enriched_year


def build_dataset(start_year: int, end_year: int) -> tuple[dict[str, Any], dict[str, Any]]:
    raw_years = []
    enriched_years = []
    for year in range(start_year, end_year + 1):
        print(f"Collecting {year}...", file=sys.stderr)
        raw_year, enriched_year = build_year(year)
        raw_years.append(raw_year)
        enriched_years.append(enriched_year)

    all_submissions = [submission for year in enriched_years for submission in year["submissions"]]
    unique_countries = sorted({submission["country"]["name"] for submission in all_submissions})

    raw_dataset = {
        "schema_version": "1.0",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "range": {"start_year": start_year, "end_year": end_year},
        "years": raw_years,
    }
    enriched_dataset = {
        "schema_version": "1.0",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "category": "Best International Feature Film",
        "range": {"start_year": start_year, "end_year": end_year},
        "summary": {
            "years": len(enriched_years),
            "submissions": len(all_submissions),
            "countries": len(unique_countries),
            "countries_list": unique_countries,
        },
        "years": enriched_years,
    }
    return raw_dataset, enriched_dataset


def write_json(path: Path, payload: dict[str, Any]) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def write_site_data(path: Path, payload: dict[str, Any]) -> None:
    path.write_text(
        "window.OSCAR_DATA = " + json.dumps(payload, ensure_ascii=False, indent=2) + ";\n",
        encoding="utf-8",
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--start-year", type=int, default=2010)
    parser.add_argument("--end-year", type=int, default=2026)
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    SITE_DIR.mkdir(parents=True, exist_ok=True)

    raw_dataset, enriched_dataset = build_dataset(args.start_year, args.end_year)
    write_json(DATA_DIR / "oscars_international_submissions_raw.json", raw_dataset)
    write_json(DATA_DIR / "oscars_international_submissions_enriched.json", enriched_dataset)
    write_site_data(SITE_DIR / "data.js", enriched_dataset)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
