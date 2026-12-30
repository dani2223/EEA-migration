#!/usr/bin/env python3
"""Печатает случайные вымышленные кейсы по всем вопросам базы. Непокрытые базой комбинации попадают в refused.

  DATABASE_URL=... generate.py > cases.json
"""
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2] / "tools"))
from build_skill import NotCovered, load, render

COUNT, PER_ROUTE = 8, 3
NUMBERS = {"salary_eur": (38, 90, 1000), "age": (22, 58, 1), "savings_eur": (3, 130, 1000), "days_left": (5, 85, 1),
           "visa_year": (2024, 2026, 1), "visa_days": (5, 300, 1), "trip_in_days": (10, 150, 1), "trip_length": (4, 30, 1),
           "budget_eur": (1, 15, 1000)}
rnd = random.Random(2027)
# Исходный кейс заказчика: въезд по шенгену и подача на месте. Не случайный.
BASE = {"citizenship": "RU", "filing_country": "AM", "destination": "ES", "purpose": "migration", "path": "startup", "status": "permit", "location": "home", "project": "idea", "family": "family", "members": ["spouse"], "passport": "biometric", "military": "no", "lived": "one", "sex": "male", "age": 41, "savings_eur": 91000, "background": "degree", "money_place": "filing"}


def random_answers():
    answers = {}
    for q in load({})["questions"]:
        if q["id"] not in load(answers)["asked"]:
            continue
        if q["options"] is None:
            low, high, step = NUMBERS[q["id"]]
            answers[q["id"]] = rnd.randint(low, high) * step
        elif q["multiple"]:
            answers[q["id"]] = rnd.sample(list(q["options"]), rnd.randint(1, 3))
        else:
            answers[q["id"]] = rnd.choice(sorted(q["options"]))
    return answers


cases, refused, routes = [], [], {}
while len(cases) < COUNT:
    a = random_answers()
    route = (a["destination"], a.get("path"))
    if routes.get(route, 0) >= PER_ROUTE:
        continue
    try:
        render(a)
    except NotCovered:
        refused.append(" ".join(filter(None, (a["filing_country"], *route, a["purpose"]))))
        continue
    routes[route] = routes.get(route, 0) + 1
    cases.append({"id": f"R{len(cases) + 1}", "answers": a})
cases.insert(0, {"id": "R0", "answers": BASE})
print(json.dumps({"as_of": "2026-12-28", "question": "Разбери мой кейс.", "refused": sorted(set(refused)), "cases": cases},
                 ensure_ascii=False, indent=1))
