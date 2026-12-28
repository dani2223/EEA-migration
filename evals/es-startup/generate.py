#!/usr/bin/env python3
"""Печатает 5 случайных вымышленных кейсов. Seed фиксирован, поэтому список повторяется."""
import json
import random

rnd = random.Random(20261228)
cases = []
for n in range(1, 6):
    a = {"citizenship": "RU", "filing_country": "AM", "destination": "ES", "purpose": "migration", "path": "startup",
         "status": rnd.choice(["permit", "permit", "none"]),
         "location": rnd.choice(["home", "home_visa", "spain"]),
         "project": rnd.choice(["ordinary", "idea", "prototype", "revenue"]),
         "family": rnd.choice(["alone", "spouse", "spouse_child"]),
         "passport": rnd.choice(["biometric", "old"]),
         "military": rnd.choice(["no", "no", "served"]),
         "lived": rnd.choice(["one", "two"])}
    numbers = {"age": rnd.randint(24, 55), "savings_eur": rnd.randrange(5, 131) * 1000}
    if a["location"] != "home":
        numbers["days_left"] = rnd.randint(4, 80)
    cases.append({"id": f"E{n}", "answers": a, "numbers": numbers})
print(json.dumps(cases, ensure_ascii=False, indent=1))
