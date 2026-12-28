#!/usr/bin/env python3
"""Прогоняет собранный скилл на случайных кейсах и проверяет формат ответа.

  DATABASE_URL=... run.py answer | check
"""
import json
import re
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).parent
sys.path[:0] = [str(HERE.parent), str(HERE.parents[1] / "tools")]
import build_skill
from run import ALLOWED, MODEL, SYSTEM, TOOLS, claude, safe

OUT = HERE / "results"
DATA = json.loads((HERE / "cases.json").read_text())


def answer(case_id):
    case = next(c for c in DATA["cases"] if c["id"] == case_id)
    path = OUT / f"{case_id}.md"
    if path.exists():
        return
    with tempfile.TemporaryDirectory() as tmp:
        build_skill.build(case["answers"], Path(tmp) / ".claude/skills/my-migration-case")
        out = claude(f"/my-migration-case {DATA['question']}", tmp, "--model", MODEL, "--tools", TOOLS,
                     "--allowedTools", ALLOWED, "--setting-sources", "project", "--system-prompt", SYSTEM)
    path.write_text(out["result"] + "\n")


def words(text):
    return len(re.findall(r"\w+(?:[-.,]\w+)*", re.sub(r"\]\([^)]*\)", "]", text)))


def problems(text, sections):
    """Чем ответ отличается от заданного формата."""
    found = []
    parts = re.split(r"(?m)^#{1,4} +(?:\d\. *)?(.+?) *$", text)
    if parts[0].strip():
        found.append("есть вступление")
    titles, bodies = parts[1::2], parts[2::2]
    if titles != [s["title"] for s in sections]:
        return found + [f"разделы: {titles}"]
    for s, body in zip(sections, bodies):
        body = body.replace("Это справка, а не юридическая консультация.", "")
        if words(body) > s["max_words"]:
            found.append(f"{s['title']}: {words(body)} слов вместо {s['max_words']}")
    if not re.match(r"\W*(Да|Нет)\b", bodies[0]):
        found.append("вывод не начинается с да или нет")
    if len(re.findall(r"(?i)вероятность: \**(?:низкая|средняя|высокая)", bodies[-1])) != 3:
        found.append("не три вероятности")
    if len(re.findall(r"(?i)как избежать", bodies[-1])) != 3:
        found.append("не три способа избежать")
    tail = re.split(r"(?i)как избежать[^\n]*", bodies[-1])[-1]
    if tail.replace("Это справка, а не юридическая консультация.", "").strip():
        found.append("лишний текст после рисков")
    if re.search(r"(?i)проверенн\w+ (?:списк|тем)|скилл", text):
        found.append("рассказывает об устройстве скилла")
    return found


def check():
    sections = build_skill.load({})["sections"]
    failed = 0
    for c in DATA["cases"]:
        text = (OUT / f"{c['id']}.md").read_text()
        bad = problems(text, sections)
        failed += bool(bad)
        print(c["id"], f"{words(text)} слов", "; ".join(bad) or "формат соблюдён")
    return failed


if __name__ == "__main__":
    step = sys.argv[1] if len(sys.argv) > 1 else ""
    if step == "check":
        sys.exit(bool(check()))
    if step != "answer":
        sys.exit(__doc__)
    OUT.mkdir(exist_ok=True)
    with ThreadPoolExecutor(9) as pool:
        sys.exit(any(list(pool.map(safe(lambda job: answer(*job)), [(c["id"],) for c in DATA["cases"]]))))
