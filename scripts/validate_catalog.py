#!/usr/bin/env python3
"""Validate the pinned PokÃ©mon Champions Regulation M-D catalogue snapshot."""
from __future__ import annotations
import collections
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = json.loads((ROOT / "src/data/champions-md-catalog.json").read_text(encoding="utf-8"))
MIGRATION = ROOT / "supabase/migrations/0003_champions_md_catalog.sql"
EXPECTED = {
    "species": 254, "forms": 384, "moves": 522, "abilities": 228,
    "items": 178, "natures": 25, "learnset_edges": 23693, "mega_stones": 87,
}
COUNTS = CATALOG["metadata"]["counts"]
assert COUNTS == EXPECTED, f"Catalogue counts changed unexpectedly: {COUNTS!r}"
assert len(CATALOG["species"]) == EXPECTED["species"]
assert len(CATALOG["forms"]) == EXPECTED["forms"]
assert len(CATALOG["moves"]) == EXPECTED["moves"]
assert len(CATALOG["abilities"]) == EXPECTED["abilities"]
assert len(CATALOG["items"]) == EXPECTED["items"]
assert len(CATALOG["natures"]) == EXPECTED["natures"]

forms = {row["source_slug"] for row in CATALOG["forms"]}
moves = {row["slug"] for row in CATALOG["moves"]}
abilities = {row["slug"] for row in CATALOG["abilities"]}
items = {row["slug"] for row in CATALOG["items"]}
assert len(forms) == EXPECTED["forms"], "Duplicate form slug"
assert len(moves) == EXPECTED["moves"], "Duplicate move slug"
assert len(abilities) == EXPECTED["abilities"], "Duplicate ability slug"
assert len(items) == EXPECTED["items"], "Duplicate item slug"
assert all(set(row["base_st¶»§q«^