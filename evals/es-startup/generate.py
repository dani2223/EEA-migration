#!/usr/bin/env python3
"""Печатает 5 случайных вымышленных кейсов. Seed фиксирован, поэтому список повторяется."""
import json
import random

rnd = random.Random(20261228)
cases = []
for n in range(1, 6):
    a = {"citizenship": "RU", "filing_country": "AM", "destination": "ES", "purpose": "migration", "path": "startup",
         "status": rnd.choice(["permit", "permit", "none"]),
         "location": rnd.choice(["home", "home_visa", "destination"]),
         "project": rnd.choice(["ordinary", "idea", "prototype", "revenue"]),
         **rnd.choice([{"family": "alone"}, {"family": "family", "members": ["spouse"]},
                       {"family": "family", "members": ["spouse", "child"]}]),
         "passport": rnd.choice(["biometric", "old"]),
         "military": rnd.choice(["no", "no", "served"]),
         "lived": rnd.choice(["one", "two"])}
    a["age"], a["savings_eur"] = rnd.randint(24, 55), rnd.randrange(5, 131) * 1000
    if a["location"] != "home":
        a["days_left"] = rnd.randint(4, 80)
    cases.append({"id": f"E{n}", "answers": a})
print(json.dumps(cases, ensure_ascii=False, indent=1))
