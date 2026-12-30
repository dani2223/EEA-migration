#!/usr/bin/env python3
"""Правила карты в виде строк для скилла skills/light/3-map-rules. Запускать после изменения data/visa."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA, OUT = ROOT / "data", ROOT / "skills/light/3-map-rules/rules"
read = lambda p: json.loads((DATA / p).read_text())


def table(passport, names, labels, countries):
    book = read("visa/" + passport.get("file", f"wiki/{passport['id']}.json"))
    base = book["_meta"].get("defaults", {})
    rows = [base | r for r in book["entries"]]
    main = passport.get("page", "Visa requirements for " + {"ru": "Russian", "is": "Icelandic"}.get(passport["id"], "") + " citizens")
    head = f"# Паспорт: {passport['name']}. Википедия, {max(r['checked'] for r in rows)}: https://en.wikipedia.org/wiki/{main.replace(' ', '_')}"
    cells = [[names[r["country"]], labels[r["category"]]["label"], r["requirement"], r.get("stay") or "", (r.get("explanation") or "") if r["country"] in countries else ""] for r in rows]
    return "\n".join([head, *("\t".join(" ".join(c.split()) for c in row) for row in sorted(cells))]) + "\n"


def main():
    names = {p["country"]: p["name"] for p in read("places.json")}
    # Пояснения только у стран: у территорий они длинные и одинаковые
    countries = {p["country"] for p in read("places.json") if p["kind"] == "country"}
    labels = read("categories.json")
    OUT.mkdir(exist_ok=True)
    for p in read("passports.json"):
        (OUT / f"{p['id']}.tsv").write_text(table(p, names, labels, countries))


if __name__ == "__main__":
    main()
