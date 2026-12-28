#!/usr/bin/env python3
"""Собирает скилл из блоков БД под ответы пользователя.

  DATABASE_URL=... build_skill.py answers.json ПАПКА

answers.json: {"answers": {"citizenship": "RU", ...}, "numbers": {"savings_eur": 50000, ...}}
Нейросеть не участвует: одинаковые ответы дают одинаковый скилл.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

NUMBERS = {"age": "Возраст", "savings_eur": "Сбережения, евро",
           "days_left": "Осталось дней по визе или законному пребыванию"}
LEVELS = {"high": "высокая", "medium": "средняя", "low": "низкая"}
KINDS = {"law": "закон", "authority": "ведомство", "consulate": "консульство", "secondary": "вторичный источник"}

QUERY = """
WITH picked AS (SELECT * FROM select_blocks(:'answers'::jsonb))
SELECT json_build_object(
  'questions', (SELECT json_agg(json_build_object('id', q.id, 'text', q.text, 'options',
      (SELECT json_object_agg(value, label) FROM options WHERE question_id = q.id)) ORDER BY position) FROM questions q),
  'blocks', (SELECT json_agg(json_build_object('title', b.title, 'finding', b.finding, 'pitfall', b.pitfall,
      'checked_at', b.checked_at, 'sources', (SELECT json_agg(json_build_object('title', s.title, 'url', s.url,
          'level', s.level, 'readable', s.readable, 'look_for', bs.look_for) ORDER BY s.level, s.id)
          FROM block_sources bs JOIN sources s ON s.id = bs.source_id WHERE bs.block_id = b.id))
      ORDER BY b.position) FROM picked b),
  'risks', (SELECT json_agg(json_build_object('title', r.title, 'action', r.action, 'levels',
      (SELECT json_object_agg(level, applies_if) FROM risk_levels WHERE risk_id = r.id))
      ORDER BY r.position) FROM risks r JOIN picked b ON b.id = r.block_id))
"""

SKILL = """---
name: my-migration-case
description: Личный кейс пользователя. Переезд в Испанию по стартап-ВНЖ: путь подачи, документы, деньги, сроки и риски. Использовать при любом вопросе об этом переезде.
---

# Стартап-ВНЖ Испании: личный кейс

Помогаешь пользователю пройти его миграционный путь по проверенным источникам. Это справка, а не юридическая консультация.

## Факты кейса

{facts}

## Порядок работы

1. Прочитай `references/blocks.md`: правила, подобранные под эти ответы, и вопросы к каждому источнику.
2. Прочитай `references/risks.md` и оцени каждый риск по фактам кейса.
3. Суммы, сроки и списки документов, от которых зависит решение, сверь с источником по ссылке. Обычно хватает двух-трёх.
4. Если важного факта нет, спроси о нём. Если он в списке «не знаю», скажи, как он меняет ответ.

## Ответ

- Начни с вывода: какой путь выбрать и что сделать первым.
- Дай шаги по порядку, у каждого требования ссылка и уровень источника.
- Назови ровно три главных риска. У каждого вероятность (низкая, средняя или высокая), причина из фактов кейса и что сделать.
- Вероятность это наша оценка по правилам из `risks.md`, а не статистика. Скажи об этом и не называй проценты.
- Если источники расходятся, покажи обе версии.
- Если страница не открылась, скажи об этом и укажи дату проверки из блока.
- Если вопроса нет в блоках, скажи, что он не проверен.
- Не помогай скрыть или исказить сведения для визы. Имён и номеров документов не проси.
"""


def load(answers):
    cmd = ["psql", os.environ["DATABASE_URL"], "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", f"answers={json.dumps(answers)}"]
    return json.loads(subprocess.run(cmd, input=QUERY, capture_output=True, text=True, check=True).stdout)


def facts(questions, case):
    """Ответы опроса словами. Неизвестный вопрос или вариант считается ошибкой."""
    answers = case["answers"]
    unknown = set(answers) - {q["id"] for q in questions}
    if unknown:
        raise ValueError(f"нет таких вопросов: {sorted(unknown)}")
    lines = [f"- {q['text']}: {q['options'][answers[q['id']]] if q['id'] in answers else 'не знаю'}" for q in questions]
    return "\n".join(lines + [f"- {NUMBERS[k]}: {v}" for k, v in case.get("numbers", {}).items()])


def blocks_md(blocks):
    out = ["# Правила под этот кейс"]
    for b in blocks:
        out += [f"\n## {b['title']}\n", b["finding"]]
        if b["pitfall"]:
            out.append(f"\n**Осторожно:** {b['pitfall']}")
        out.append(f"\nПроверено {b['checked_at']}. Источники:\n")
        for s in b["sources"]:
            closed = "" if s["readable"] else " Автоматически не открывается, пользователь смотрит сам."
            out.append(f"- [{s['title']}]({s['url']}), {KINDS[s['level']]}. Искать: {s['look_for']}.{closed}")
    return "\n".join(out) + "\n"


def risks_md(risks):
    out = ["# Риски\n", "Определи вероятность каждого риска по таблице. Возьми три с самой высокой вероятностью.",
           "При равенстве важнее тот, что стоит выше в списке.\n"]
    for n, r in enumerate(risks, 1):
        out.append(f"## {n}. {r['title']}\n")
        out += [f"- {LEVELS[k]}: {r['levels'][k]}" for k in LEVELS if k in r["levels"]]
        out.append(f"- что делать: {r['action']}\n")
    return "\n".join(out)


def build(case, target):
    data = load(case["answers"])
    if not data["blocks"]:
        raise ValueError("для этих ответов нет проверенных блоков")
    refs = Path(target) / "references"
    refs.mkdir(parents=True, exist_ok=True)
    (Path(target) / "SKILL.md").write_text(SKILL.format(facts=facts(data["questions"], case)))
    (refs / "blocks.md").write_text(blocks_md(data["blocks"]))
    (refs / "risks.md").write_text(risks_md(data["risks"]))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    build(json.loads(Path(sys.argv[1]).read_text()), sys.argv[2])
