#!/usr/bin/env python3
"""Собирает скилл под ответы пользователя из норм поведения и источников в БД.

  DATABASE_URL=... build_skill.py answers.json ПАПКА

answers.json: {"citizenship": "RU", "destination": "ES", ..., "savings_eur": 50000}

1. Проверить ответы: чужие вопросы (миграция у туриста и наоборот) не принимаются.
2. Отобрать нормы, темы и источники, у которых applies_to совпадает с ответами.
3. Остановиться, если по обязательной теме источника нет.
4. Записать SKILL.md и references/sources.md. Темы без источника помечаются.

Нейросеть не участвует: одинаковые ответы дают одинаковый скилл.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

LEVELS = {"law": "закон", "authority": "ведомство", "consulate": "консульство", "secondary": "вторичный"}

SKILL = """---
name: my-migration-case
description: "Личный кейс пользователя: {summary}. Использовать при любом вопросе об этой поездке или переезде."
---

# {summary}

Помоги пользователю разобраться в его кейсе. Готовых выводов здесь нет: в скилле факты, источники и правила работы с ними.

## Факты кейса

{facts}

## Порядок работы

{work}

## Формат ответа

Ответ состоит ровно из этих разделов, в этом порядке, с этими заголовками. Первые символы ответа: «### 1.». Ни фразы до них, в том числе о ходе работы, ни других разделов, ни таблиц. Лимит слов не превышай: лишнее убирай, а не переноси в другой раздел.

{sections}

## Правила ответа

{answer}

## Вероятность риска

{risk}

## Перед отправкой

После последнего открытого источника сразу пиши ответ. Фраза вроде «Источники собраны, оформляю ответ» запрещена: первая строка сообщения целиком такая: `### 1. {first}`.
"""


class NotCovered(ValueError):
    """Для таких ответов в базе нет источников."""


def load(answers):
    cmd = ["psql", os.environ["DATABASE_URL"], "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", f"answers={json.dumps(answers)}"]
    query = "SELECT skill_parts(:'answers'::jsonb)"
    parts = json.loads(subprocess.run(cmd, input=query, capture_output=True, text=True, check=True).stdout)
    for q in parts["questions"]:
        q["options"] = q["options"] and dict(q["options"])
    return parts


def check(questions, asked, answers):
    if "purpose" not in answers:
        raise ValueError("сначала выберите туризм или миграцию")
    known = {q["id"]: q for q in questions}
    for key, value in answers.items():
        if key not in known:
            raise ValueError(f"нет вопроса {key}")
        if key not in asked:
            raise ValueError(f"{key}: вопрос не из этого опроса")
        options = known[key]["options"]
        if options is None and (isinstance(value, bool) or not isinstance(value, int)):
            raise ValueError(f"{key}: нужно целое число")
        if known[key]["multiple"] and (not isinstance(value, list) or not value or len(set(map(str, value))) != len(value)):
            raise ValueError(f"{key}: нужен непустой список без повторов")
        for choice in value if known[key]["multiple"] else [value]:
            if options is not None and (not isinstance(choice, str) or choice not in options):
                raise ValueError(f"{key}: нет варианта {choice}")


def facts(parts, answers):
    lines = []
    for q in parts["questions"]:
        if q["id"] not in parts["asked"]:
            continue
        value = answers.get(q["id"])
        if value is None:
            label = "не знаю"
        elif q["multiple"]:
            label = ", ".join(text for key, text in q["options"].items() if key in value)
        else:
            label = q["options"][value] if q["options"] else value
        lines.append(f"- {q['text']}: {label}")
    return "\n".join(lines)


def summary(parts, answers):
    labels = {q["id"]: (q["options"] or {}).get(answers.get(q["id"]), "не указано") for q in parts["questions"] if not q["multiple"]}
    goal = labels["path"] if "path" in answers else labels["purpose"]
    return f"{goal}, {labels['citizenship']} → {labels['destination']}, подача: {labels['filing_country']}"


def sources_md(topics):
    out = ["# Источники по темам\n", "У каждого источника вопрос, с которым к нему идти."]
    for t in topics:
        out.append(f"\n## {t['title']}\n")
        if not t["sources"]:
            out.append("Источника нет. Найди официальный сам.")
        for s in t["sources"]:
            out.append(f"- [{s['title']}]({s['url']}) · {LEVELS[s['level']]} · {s['language']}")
            out.append(f"  - Вопрос: {s['ask']}.")
            if s["caveat"]:
                out.append(f"  - Осторожно: {s['caveat']}")
            if not s["readable"]:
                out.append("  - Может не открыться автоматически. Тогда попроси пользователя посмотреть самому.")
    dates = [s["checked_at"] for t in topics for s in t["sources"]]
    return "\n".join(out) + f"\n\nСсылки проверены: {min(dates)}.\n"


def render(answers):
    """Файлы скилла: {путь: текст}."""
    parts = load(answers)
    check(parts["questions"], parts["asked"], answers)
    missing = [t["title"] for t in parts["topics"] if t["required"] and not t["sources"]]
    if missing:
        raise NotCovered(f"нет источников по обязательной теме: {', '.join(missing)}")
    rules = {k: [r["text"] for r in parts["rules"] if r["kind"] == k] for k in ("work", "answer", "risk")}
    skill = SKILL.format(summary=summary(parts, answers), facts=facts(parts, answers),
                         work="\n".join(f"{n}. {t}" for n, t in enumerate(rules["work"], 1)),
                         first=parts["sections"][0]["title"],
                         sections="\n\n".join(f"### {s['position']}. {s['title']}\n\nДо {s['max_words']} слов. {s['text']}"
                                              for s in parts["sections"]),
                         answer="\n".join(f"- {t}" for t in rules["answer"]),
                         risk="\n".join(f"- {t}" for t in rules["risk"]))
    return {"SKILL.md": skill, "references/sources.md": sources_md(parts["topics"])}


def build(answers, target):
    for name, text in render(answers).items():
        path = Path(target) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    try:
        build(json.loads(Path(sys.argv[1]).read_text()), sys.argv[2])
    except ValueError as err:
        sys.exit(f"Скилл не собран: {err}")
