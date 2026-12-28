#!/usr/bin/env python3
"""Сравнивает обычный чат, скилл без обзора и полный скилл ru-de на кейсах из cases.json.

  run.py answer   ответы обоих вариантов
  run.py grade    слепая оценка по критериям
  run.py report   таблица в Markdown

Нужен установленный Claude Code. Готовые файлы не перезаписываются.
"""
import json
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE / "results"
DATA = json.loads((HERE / "cases.json").read_text())
CASES = {c["id"]: c for c in DATA["cases"]}
# links: тот же скилл без обзора, то есть только порядок работы, ссылки и скрипт.
ARMS, REPS = ("plain", "links", "skill"), (1, 2)
MODEL, GRADER = "sonnet", "opus"
TOOLS = "WebSearch,WebFetch,Read,Bash,Skill"
ALLOWED = "WebSearch,WebFetch,Read,Skill,Bash(python3 *)"
SYSTEM = f"Ты полезный ассистент. Отвечай на русском. Сегодня {DATA['as_of']}."
JOBS = [(c, a, r) for c in CASES for a in ARMS for r in REPS]


def claude(prompt, cwd, *args):
    cmd = ["claude", "-p", prompt, "--strict-mcp-config", "--no-session-persistence", "--output-format", "json", *args]
    done = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=400)
    out = json.loads(done.stdout)
    if out.get("is_error"):
        raise RuntimeError(out.get("result"))
    return out


def answer(job):
    case, arm, rep = job
    path = OUT / f"{case}-{arm}-{rep}.json"
    if path.exists():
        return
    # Отдельная папка вне репозитория: обычный чат не должен видеть скилл и критерии.
    with tempfile.TemporaryDirectory() as tmp:
        if arm != "plain":
            skill = Path(tmp) / ".claude/skills/ru-de"
            shutil.copytree(HERE.parent / "skills/ru-de", skill)
            if arm == "links":
                (skill / "references/overview.md").unlink()
                text = (skill / "SKILL.md").read_text()
                kept = [line for line in text.splitlines() if "overview.md" not in line]
                (skill / "SKILL.md").write_text("\n".join(kept).replace(" и укажи дату данных из обзора", ""))
        out = claude(CASES[case]["question"], tmp, "--model", MODEL, "--tools", TOOLS, "--allowedTools", ALLOWED,
                     "--setting-sources", "project", "--system-prompt", SYSTEM)
    path.write_text(json.dumps({"answer": out["result"], "cost_usd": round(out["total_cost_usd"], 4),
                                "seconds": round(out["duration_ms"] / 1000), "turns": out["num_turns"]},
                               ensure_ascii=False, indent=2))


def grade(job):
    case, arm, rep = job
    path = OUT / f"{case}-{arm}-{rep}.json"
    saved = json.loads(path.read_text())
    if "met" in saved:
        return
    c = CASES[case]
    n = len(c["criteria"])
    schema = {"type": "object", "required": ["met", "critical_error", "comment"], "properties": {
        "met": {"type": "array", "items": {"type": "boolean"}, "minItems": n, "maxItems": n},
        "critical_error": {"type": "boolean"}, "comment": {"type": "string"}}}
    criteria = "\n".join(f"{i}. {t}" for i, t in enumerate(c["criteria"], 1))
    prompt = (f"Оцени ответ ассистента строго по критериям. Критерий выполнен, только если это прямо сказано в ответе.\n\n"
              f"ВОПРОС:\n{c['question']}\n\nКРИТЕРИИ:\n{criteria}\n\nКРИТИЧЕСКАЯ ОШИБКА:\n{c['critical']}\n\n"
              f"ОТВЕТ АССИСТЕНТА:\n<answer>\n{saved['answer']}\n</answer>\n\nВ comment одно предложение: чего не хватило.")
    with tempfile.TemporaryDirectory() as tmp:
        out = claude(prompt, tmp, "--model", GRADER, "--tools", "", "--setting-sources", "",
                     "--system-prompt", "Ты строгий проверяющий.", "--json-schema", json.dumps(schema))
    saved.update(out["structured_output"])
    path.write_text(json.dumps(saved, ensure_ascii=False, indent=2))


def report():
    print("| Кейс | Обычный чат | Только ссылки | Полный скилл |\n|---|---|---|---|")
    total = {a: [0, 0, 0, 0.0, 0] for a in ARMS}
    for case, c in CASES.items():
        cells = []
        for arm in ARMS:
            parts = []
            for rep in REPS:
                r = json.loads((OUT / f"{case}-{arm}-{rep}.json").read_text())
                # Кейсы, добавленные после первого прогона, в итог не входят.
                t = total[arm] if "added_after" not in c else [0] * 5
                t[0] += sum(r["met"]); t[1] += len(r["met"]); t[2] += r["critical_error"]
                t[3] += r["cost_usd"]; t[4] += r["seconds"]
                parts.append(f"{sum(r['met'])}/{len(r['met'])}" + (" ⛔" if r["critical_error"] else ""))
            cells.append(", ".join(parts))
        print(f"| {case}{'*' if 'added_after' in c else ''} {c['topic']} | {' | '.join(cells)} |")
    runs = sum('added_after' not in c for c in CASES.values()) * len(REPS)
    print(f"| **Критерии** | {' | '.join(f'{t[0]}/{t[1]} ({t[0] / t[1]:.0%})' for t in total.values())} |")
    print(f"| **Критические ошибки** | {' | '.join(f'{t[2]} из {runs}' for t in total.values())} |")
    print(f"| **Средняя цена, $** | {' | '.join(f'{t[3] / runs:.2f}' for t in total.values())} |")
    print(f"| **Среднее время, с** | {' | '.join(f'{t[4] / runs:.0f}' for t in total.values())} |")


def safe(fn):
    def run(job):
        try:
            fn(job)
        except Exception as err:
            print("-".join(map(str, job)), type(err).__name__, str(err)[:200])
            return 1
        return 0
    return run


if __name__ == "__main__":
    step = sys.argv[1] if len(sys.argv) > 1 else ""
    OUT.mkdir(exist_ok=True)
    if step == "report":
        report()
    elif step in ("answer", "grade"):
        with ThreadPoolExecutor(8) as pool:
            sys.exit(any(list(pool.map(safe(answer if step == "answer" else grade), JOBS))))
    else:
        sys.exit(__doc__)
