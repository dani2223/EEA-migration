"""Нужна запущенная БД: db/dev.sh, затем DATABASE_URL."""
import json
import os
import subprocess
import unittest

from build_skill import NotCovered, load, render

SPAIN = {"citizenship": "RU", "filing_country": "AM", "destination": "ES", "purpose": "migration", "path": "startup",
         "status": "permit", "location": "home", "family": "alone", "military": "no"}
GERMANY = {"citizenship": "RU", "filing_country": "RU", "destination": "DE", "purpose": "migration", "path": "blue_card"}
TOURISM = {"citizenship": "RU", "filing_country": "RU", "destination": "DE", "purpose": "tourism"}


def sources(answers):
    return {s["id"] for t in load(answers)["topics"] for s in t["sources"]}


def topics(answers):
    return {t["id"] for t in load(answers)["topics"]}


class Assembly(unittest.TestCase):
    def test_same_answers_same_skill(self):
        self.assertEqual(render(SPAIN), render(dict(reversed(SPAIN.items()))))

    def test_no_foreign_sources(self):
        for answers, other in ((SPAIN, "de-"), (GERMANY, "es-"), (TOURISM, "es-")):
            self.assertFalse([s for s in sources(answers) if s.startswith(other)])

    def test_each_country_uses_its_own_law(self):
        self.assertIn("es-ley-14-2013", sources(SPAIN))
        self.assertIn("de-bluecard-law", sources(GERMANY))
        self.assertNotIn("de-bluecard-law", sources(TOURISM))

    def test_answers_change_topics(self):
        self.assertIn("entry", topics(SPAIN))
        self.assertNotIn("entry", topics({**SPAIN, "location": "destination"}))
        self.assertIn("stay", topics({**SPAIN, "location": "destination"}))
        self.assertNotIn("family", topics(SPAIN))
        self.assertIn("family", topics({**SPAIN, "family": "family"}))

    def test_unknown_answer_keeps_topic(self):
        self.assertIn("family", topics({k: v for k, v in SPAIN.items() if k != "family"}))

    def test_topic_without_source_is_marked(self):
        self.assertIn("## Справки о несудимости\n\nИсточника нет", render(GERMANY)["references/sources.md"])

    def test_uncovered_case_is_refused(self):
        with self.assertRaises(NotCovered):
            render({**SPAIN, "path": "blue_card"})

    def test_filing_country_changes_sources(self):
        serbia = sources({**TOURISM, "filing_country": "RS"})
        self.assertIn("eu-rs-list", serbia)
        self.assertNotIn("eu-ru-list", serbia)
        render({**TOURISM, "filing_country": "RS"})

    def test_answer_format(self):
        skill = render(TOURISM)["SKILL.md"]
        titles = [line for line in skill.splitlines() if line.startswith("### ")]
        self.assertEqual(len(titles), 6)
        self.assertEqual(titles[0], "### 1. Реален ли путь")
        self.assertEqual(titles[-1], "### 6. Три главных риска")

    def test_surveys_do_not_mix(self):
        asked = {p: set(load({"purpose": p})["asked"]) for p in ("tourism", "migration")}
        self.assertFalse(asked["tourism"] & {"path", "project", "job", "savings_eur", "location", "lived"})
        self.assertFalse(asked["migration"] & {"visa", "trip_in_days", "trip_length", "occupation", "budget_eur"})
        for answers, foreign in ((TOURISM, {"path": "startup"}), (SPAIN, {"trip_length": 10})):
            with self.assertRaises(ValueError):
                render({**answers, **foreign})

    def test_sex_and_age_only_where_they_matter(self):
        for purpose in ("tourism", "migration"):
            self.assertLessEqual({"sex", "age"}, set(load({"purpose": purpose, "citizenship": "RU"})["asked"]))
            self.assertFalse({"sex", "age"} & set(load({"purpose": purpose, "citizenship": "другое"})["asked"]))

    def test_family_members(self):
        def skill(members):
            return render({**SPAIN, "family": "family", "members": members})["SKILL.md"]
        self.assertIn("Кто из семьи едет с вами: Супруг или супруга, Ребёнок до 18 лет", skill(["child", "spouse"]))
        self.assertEqual(skill(["child", "spouse"]), skill(["spouse", "child"]))
        for bad in ("spouse", [], ["cat"], ["child", "child"], [["child"]]):
            with self.assertRaises(ValueError):
                skill(bad)
        with self.assertRaises(ValueError):
            render({**SPAIN, "members": ["spouse"]})

    def test_condition_on_multiple_choice(self):
        def fits(members):
            query = f"""SELECT fits('{{"members": ["child", "parent"]}}', '{json.dumps({"members": members})}')"""
            return subprocess.run(["psql", os.environ["DATABASE_URL"], "-X", "-qAtc", query],
                                  capture_output=True, text=True, check=True).stdout.strip()
        self.assertEqual([fits(["spouse", "child"]), fits(["spouse"]), fits(None)], ["t", "f", "f"])

    def test_purpose_comes_first(self):
        self.assertEqual(load({})["questions"][0]["id"], "purpose")
        with self.assertRaises(ValueError):
            render({k: v for k, v in TOURISM.items() if k != "purpose"})

    def test_question_depends_only_on_earlier_ones(self):
        seen = set()
        for q in load({})["questions"]:
            self.assertLessEqual(set(q["applies_to"]), seen)
            seen.add(q["id"])

    def test_bad_answers_are_refused(self):
        for bad in ({"typo": "x"}, {"destination": "XX"}, {"age": "сорок"}):
            with self.assertRaises(ValueError):
                render({**SPAIN, **bad})

    def test_conditions_use_real_questions_and_options(self):
        query = """SELECT coalesce(json_agg(applies_to), '[]') FROM (SELECT applies_to FROM questions UNION ALL
            SELECT applies_to FROM topics UNION ALL SELECT applies_to FROM sources UNION ALL SELECT applies_to FROM rules) t"""
        out = subprocess.run(["psql", os.environ["DATABASE_URL"], "-X", "-qAtc", query], capture_output=True, text=True, check=True)
        options = {q["id"]: q["options"] for q in load({})["questions"]}
        for condition in json.loads(out.stdout):
            for question, values in condition.items():
                self.assertLessEqual(set(values), set(options[question]))


if __name__ == "__main__":
    unittest.main()
