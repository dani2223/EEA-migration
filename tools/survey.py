#!/usr/bin/env python3
"""Опрос в терминале. Первый вопрос выбирает туризм или миграцию, дальше только вопросы этого опроса.

  DATABASE_URL=... survey.py ПАПКА               задать вопросы и собрать скилл
  DATABASE_URL=... survey.py --list tourism      показать опрос
"""
import sys

from build_skill import NotCovered, build, load, render


def next_question(answers, skipped=()):
    """Следующий вопрос опроса или None. Сначала всегда выбор опроса."""
    parts = load(answers)
    for q in parts["questions"]:
        if q["id"] in parts["asked"] and q["id"] not in answers and q["id"] not in skipped:
            return q
    return None


def ask(q):
    """Ответ пользователя или None, если он не знает."""
    options = list((q["options"] or {}).items())
    print(f"\n{q['text']}" + (" (можно несколько, через запятую)" if q["multiple"] else ""))
    for n, (_, label) in enumerate(options, 1):
        print(f"  {n}. {label}")
    while True:
        raw = input("> ").strip()
        if not raw and q["id"] != "purpose":
            return None
        if q["multiple"]:
            picked = {n.strip() for n in raw.split(",")}
            if picked <= {str(n) for n in range(1, len(options) + 1)}:
                return [key for n, (key, _) in enumerate(options, 1) if str(n) in picked]
        elif raw.isdecimal() and (not options or 1 <= int(raw) <= len(options)):
            return options[int(raw) - 1][0] if options else int(raw)
        print("Введите номер варианта." if options else "Введите целое число.")


def main(target):
    print("Не знаете ответ: нажмите Enter.")
    answers, skipped = {}, set()
    while q := next_question(answers, skipped):
        value = ask(q)
        if value is None:
            skipped.add(q["id"])
        else:
            answers[q["id"]] = value
            if "destination" in answers:
                render(answers)  # непокрытый кейс останавливаем сразу, а не в конце опроса
    build(answers, target)
    print(f"\nСкилл собран: {target}")


def show(purpose):
    parts = load({"purpose": purpose})
    for q in parts["questions"]:
        if q["id"] in parts["asked"]:
            note = " (по ситуации)" if set(q["applies_to"]) - {"purpose"} else ""
            note += " (можно несколько)" if q["multiple"] else ""
            print(f"- {q['text']}{note}: {' / '.join(q['options'].values()) if q['options'] else 'число'}")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--list" and sys.argv[2] in ("tourism", "migration"):
        show(sys.argv[2])
    elif len(sys.argv) == 2 and not sys.argv[1].startswith("-"):
        try:
            main(sys.argv[1])
        except NotCovered as err:
            sys.exit(f"Этот кейс пока не покрываем: {err}")
    else:
        sys.exit(__doc__)
