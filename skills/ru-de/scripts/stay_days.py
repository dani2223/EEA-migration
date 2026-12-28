#!/usr/bin/env python3
"""Правило 90/180 для Шенгена. День въезда и день выезда считаются полностью.

Прошлые и планируемые поездки передаются как ВЪЕЗД:ВЫЕЗД, планируемая последней:
  stay_days.py 2026-09-10:2026-10-20 2027-02-01:2027-03-07

Дни по ВНЖ или национальной визе D не передавать: они не считаются.
"""
import sys
from datetime import date, timedelta

LIMIT, WINDOW = 90, 180


def parse(arg):
    start, end = (date.fromisoformat(p) for p in arg.split(":"))
    if end < start:
        raise ValueError(f"выезд раньше въезда: {arg}")
    return start, end


def days_of(stays):
    return {s + timedelta(n) for s, e in stays for n in range((e - s).days + 1)}


def used_on(days, day):
    """Сколько дней занято в окне из 180 дней, которое кончается в day."""
    first = day - timedelta(WINDOW - 1)
    return sum(first <= d <= day for d in days)


def check(stays):
    """Проверяет последнюю поездку: (дней занято на выезде, первый день нарушения или None)."""
    days = days_of(stays)
    start, end = stays[-1]
    for n in range((end - start).days + 1):
        day = start + timedelta(n)
        if used_on(days, day) > LIMIT:
            return used_on(days, end), day
    return used_on(days, end), None


def main(argv):
    if not argv:
        print(__doc__)
        return 2
    try:
        stays = [parse(a) for a in argv]
    except ValueError as err:
        print(f"Ошибка: {err}. Формат: ГГГГ-ММ-ДД:ГГГГ-ММ-ДД")
        return 2
    used, bad = check(stays)
    start, end = stays[-1]
    print(f"Поездка {start} - {end}: на день выезда занято {used} из {LIMIT} дней.")
    if bad is None:
        print("Лимит соблюдён.")
    elif bad == start:
        print("Лимит превышен уже в день въезда.")
    else:
        print(f"Лимит превышен с {bad}. Последний допустимый день: {bad - timedelta(1)}.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
