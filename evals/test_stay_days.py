import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "skills/ru-de/scripts"))
from stay_days import check, parse  # noqa: E402


class StayDays(unittest.TestCase):
    def run_check(self, *args):
        return check([parse(a) for a in args])

    def test_exactly_90_days_is_allowed(self):
        self.assertEqual(self.run_check("2026-01-01:2026-03-31"), (90, None))

    def test_day_91_is_overstay(self):
        self.assertEqual(self.run_check("2026-01-01:2026-04-01"), (91, date(2026, 4, 1)))

    def test_day_leaves_window_after_180_days(self):
        # 1 января выпадает из окна 30 июня: 180-й день это 29 июня.
        self.assertEqual(self.run_check("2026-01-01:2026-03-31", "2026-06-29:2026-06-29"), (91, date(2026, 6, 29)))
        self.assertEqual(self.run_check("2026-01-01:2026-03-31", "2026-06-30:2026-06-30"), (90, None))

    def test_same_day_exit_and_entry_counts_once(self):
        self.assertEqual(self.run_check("2026-01-01:2026-01-10", "2026-01-10:2026-01-20"), (20, None))

    def test_case_t4(self):
        self.assertEqual(
            self.run_check("2026-09-10:2026-10-20", "2026-12-01:2026-12-20", "2027-02-01:2027-03-07"),
            (96, date(2027, 3, 2)),
        )

    def test_reversed_dates_rejected(self):
        with self.assertRaises(ValueError):
            parse("2026-02-01:2026-01-01")


if __name__ == "__main__":
    unittest.main()
