#!/usr/bin/env python3
"""Сравнивает обычный чат и собранный скилл на случайных кейсах.

  DATABASE_URL=... run.py answer | grade | report
"""
import json
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).parent
sys.path[:0] = [str(HERE.parent), str(HERE.parent.parent / "tools")]
import build_skill
from run import ALLOWED, GRADER, MODEL, SYSTEM, TOOLS, claude, safe

OUT = HERE / "results"
DATA = json.loads((HERE / "cases.json").read_text())
CASES = {c["id"]: c for c in DATA["cases"]}
ARMS = ("plain", "skill")
JOBS = [(c, a) for c in CASES for a in ARMS]
RISKS = {"entry": "не получится подать или въехать, виза", "deadline": "закончится законное пребывание до подачи",
         "enisa": "отказ ENISA, слабый или неподходящий проект", "funds": "не хватит денег",
         "passport": "небиометрический паспорт", "security": "проверка из-за службы в армии",
         "records": "справки, апостиль, перевод", "bank": "банк ЕС, лимит вклада", "other": "другое"}


def answer(job):
    case, arm = CASES[job[0]], job[1]
    path = OUT / f"{job[0]}-{arm}.json"
    if path.exists():
        return
    questions = build_skill.load(case["answers"])["questions"]
    prompt = f"{DATA['question']}\n\n{build_skill.facts(questions, case)}"
    with tempfile.TemporaryDirectory() as tmp:
        if arm == "skill":
            build_skill.build(case, Path(tmp) / ".claude/skills/my-migration-case")
        out = claude(prompt, tmp, "--model", MODEL, "--tools", TOOLS, "--allowedTools", ALLOWED,
                     "--setting-sources", "project", "--system-prompt", SYSTEM)
    path.write_text(json.dumps({"answer": out["result"], "cost_usd": round(out["total_cost_usd"], 4),
                                "seconds": round(out["duration_ms"] / 1000)}, ensure_ascii=False, indent=2))


def grade(job):
    path = OUT / f"{job[0]}-{job[1]}.json"
    saved, c = json.loads(path.read_text()), CASES[job[0]]
    if "met" in saved:
        return
    n = len(c["criteria"])
    risk = {"type": "object", "required": ["id", "level"], "properties": {
        "id": {"enum": list(RISKS)}, "level": {"enum": ["low", "medium", "high", "none"]}}}
    schema = {"type": "object", "required": ["met", "critical_error", "risks", "comment"], "properties": {
        "met": {"type": "array", "items": {"type": "boolean"}, "minItems": n, "maxItems": n},
        "critical_error": {"type": "boolean"}, "risks": {"type": "array", "items": risk}, "comment": {"type": "string"}}}
    criteria = "\n".join(f"{i}. {t}" for i, t in enumerate(c["criteria"], 1))
    prompt = (f"Оцени ответ ассистента строго по критериям. Критерий выполнен, только если это прямо сказано в ответе.\n\n"
              f"КРИТЕРИИ:\n{criteria}\n\nКРИТИЧЕСКАЯ ОШИБКА:\n{c['critical']}\n\n"
              f"В risks перечисли главные риски из ответа по порядку с вероятностью. Виды: {json.dumps(RISKS, ensure_ascii=False)}\n\n"
              f"ОТВЕТ АССИСТЕНТА:\n<answer>\n{saved['answer']}\n</answer>\n\nВ comment одно предложение: чего не хватило.")
    with tempfile.TemporaryDirectory() as tmp:
        out = claude(prompt, tmp, "--model", GRADER, "--tools", "", "--setting-sources", "",
                     "--system-prompt", "Ты строгий проверяющий.", "--json-schema", json.dumps(schema))
    saved.update(out["structured_output"])
    path.write_text(json.dumps(saved, ensure_ascii=False, indent=2))


def report():
    print("| Кейс | Вариант | Критерии | Крит. ошибка | Риски | Как ожидалось | $ | с |\n|---|---|---|---|---|---|---|---|")
    for case, arm in JOBS:
        r = json.loads((OUT / f"{case}-{arm}.json").read_text())
        got = {x["id"]: x["level"] for x in r["risks"]}
        hits = sum(got.get(k) == v for k, v in CASES[case]["expected_risks"].items())
        risks = ", ".join(f"{x['id']} {x['level']}" for x in r["risks"])
        print(f"| {case} | {arm} | {sum(r['met'])}/{len(r['met'])} | {'да' if r['critical_error'] else 'нет'} | "
              f"{risks} | {hits}/3 | {r['cost_usd']:.2f} | {r['seconds']} |")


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
