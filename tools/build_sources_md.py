#!/usr/bin/env python3
"""Собирает skills/ru-de/references/sources.md из data/sources.json."""
import json
from pathlib import Path

ROOT = Path(__file__).parent.parent
LEVELS = {"law": "Закон", "authority": "Ведомство", "consulate": "Консульство"}
GROUPS = [("Туризм", "tourism"), ("Голубая карта", "blue-card")]

data = json.loads((ROOT / "data/sources.json").read_text())
lines = ["# Источники", "", f"Проверены {data['checked_at']}. Файл собран из data/sources.json, вручную не править.", ""]
for title, topic in GROUPS:
    lines += [f"## {title}", ""]
    for s in data["sources"]:
        # Общие страницы консульства относятся и к туризму, и к работе.
        if topic in s["topics"] or (topic == "blue-card" and "work" in s["topics"]):
            where = f", подача в {s['filing_country']}" if s["filing_country"] else ""
            edition = f", редакция {s['edition']}" if s["edition"] else ""
            manual = " Автоматически может не открыться: дай ссылку пользователю." if s["access_mode"] == "manual" else ""
            lines += [f"- **{s['title']}** ({LEVELS[s['level']]}{where}{edition})", f"  {s['url']}", f"  {s['note']}{manual}"]
    lines.append("")
(ROOT / "skills/ru-de/references/sources.md").write_text("\n".join(lines))
