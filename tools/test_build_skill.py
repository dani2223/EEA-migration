"""Нужна запущенная БД: db/dev.sh, затем DATABASE_URL."""
import json
import unittest
from pathlib import Path

from build_skill import facts, load

CASES = json.loads((Path(__file__).parent.parent / "evals/es-startup/cases.json").read_text())["cases"]
BASE = CASES[1]["answers"]  # Есть ВНЖ, визы нет


def titles(**changes):
    answers = {k: v for k, v in {**BASE, **changes}.items() if v}
    return {b["title"] for b in load(answers)["blocks"] or []}


class Assembly(unittest.TestCase):
    def test_answers_change_blocks(self):
        self.assertNotIn("Нет ВНЖ Армении", titles())
        self.assertIn("Нет ВНЖ Армении", titles(status="none"))
        self.assertIn("Человек уже в Испании", titles(location="spain"))
        self.assertNotIn("Нужна шенгенская виза, чтобы попасть в Испанию", titles(location="spain"))

    def test_unknown_answer_keeps_block(self):
        self.assertIn("Небиометрический паспорт", titles(passport=None))

    def test_uncovered_path_gives_nothing(self):
        self.assertEqual(titles(path="study"), set())

    def test_unknown_question_is_an_error(self):
        with self.assertRaises(ValueError):
            facts(load(BASE)["questions"], {"answers": {"typo": "x"}})

    def test_every_case_has_three_risks_and_sources(self):
        for case in CASES:
            data = load(case["answers"])
            self.assertGreaterEqual(len(data["risks"]), 3)
            self.assertTrue(all(b["sources"] for b in data["blocks"]))


if __name__ == "__main__":
    unittest.main()
