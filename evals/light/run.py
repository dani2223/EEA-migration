#!/usr/bin/env python3
"""По одному ответу каждой лёгкой заготовки из skills/light. Нужен установленный Claude Code. Готовые ответы не перезаписываются."""
import json
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).parent
ROOT = HERE.parents[1]
LIGHT = ROOT / "skills/light"
sys.path.insert(0, str(HERE.parent))
from run import MODEL, SYSTEM, TOOLS, claude

ALLOWED = "WebSearch,WebFetch,Read,Skill,Bash(grep *),Bash(head *),Bash(cut *)"
CARD = "Гражданин России, живу в Ереване по ВНЖ Армении. Есть предложение работы в Германии: ИТ, 60 000 евро в год, выход в феврале 2027. Высшее есть, признание не проверял. Получу Голубую карту и где подавать?"
TRIP = "У меня паспорт Индии. Нужна ли виза в Грузию на неделю и на сколько пустят?"
WHERE = "У меня паспорт Казахстана. Назови пять стран Азии, куда можно без визы на 30 дней и дольше."
JOBS = [("1-one-file", "card", CARD), ("2-country-cards", "card", CARD), ("4-personal", "card", "Получу ли я Голубую карту и где подавать?"),
        ("1-one-file", "trip", TRIP), ("3-map-rules", "trip", TRIP), ("3-map-rules", "where", WHERE)]


def run(job):
    arm, case, question = job
    path = HERE / f"results/{arm}-{case}.json"
    if path.exists():
        return
    with tempfile.TemporaryDirectory() as tmp:
        skill = Path(tmp) / ".claude/skills/case"
        if arm == "4-personal":
            skill.mkdir(parents=True)
            answers = LIGHT / arm / "example.json"
            (skill / "SKILL.md").write_text(subprocess.run(["node", LIGHT / arm / "build.mjs", answers], capture_output=True, text=True, check=True).stdout)
        else:
            shutil.copytree(LIGHT / arm, skill)
        out = claude(f"/case {question}", tmp, "--model", MODEL, "--tools", TOOLS, "--allowedTools", ALLOWED, "--setting-sources", "project", "--system-prompt", SYSTEM)
    path.write_text(json.dumps({"question": question, "answer": out["result"], "cost_usd": round(out["total_cost_usd"], 3), "seconds": round(out["duration_ms"] / 1000), "turns": out["num_turns"]}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(run, JOBS))
