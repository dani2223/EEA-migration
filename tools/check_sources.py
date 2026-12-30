#!/usr/bin/env python3
"""Проверяет ссылки реестра и печатает Markdown-отчёт. Код выхода 1, если не открылся источник с access_mode auto."""
import hashlib
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).parent.parent
# Страницы, которые отвечают 200, но вместо текста отдают проверку браузера.
CHALLENGES = (b"enodia/challenge", b"Radware Page", b"Enodia Verification")


def fetch(source):
    cmd = ["curl", "-sSL", "--compressed", "-m", "25", "-w", "\n%{http_code}", source["url"]]
    out = subprocess.run(cmd, capture_output=True).stdout
    body, _, code = out.rpartition(b"\n")
    blocked = any(mark in body for mark in CHALLENGES)
    ok = code == b"200" and len(body) > 1000 and not blocked
    return source, ok, "проверка браузера" if blocked else code.decode() or "нет ответа", hashlib.sha256(body).hexdigest()[:12]


def main():
    sources = json.loads((ROOT / "data/sources.json").read_text())["sources"]
    ids = [s["id"] for s in sources]
    if len(ids) != len(set(ids)):
        sys.exit("Повторяющиеся id в реестре")
    with ThreadPoolExecutor(6) as pool:
        results = list(pool.map(fetch, sources))
    print("| Источник | Режим | Открылся | Ответ | Хеш |\n|---|---|---|---|---|")
    for source, ok, code, digest in results:
        print(f"| {source['id']} | {source['access_mode']} | {'да' if ok else 'нет'} | {code} | {digest if ok else ''} |")
    return any(not ok and s["access_mode"] == "auto" for s, ok, _, _ in results)


if __name__ == "__main__":
    sys.exit(main())
