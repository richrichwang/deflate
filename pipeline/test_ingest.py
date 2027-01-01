"""Run from the repository root with python pipeline/test_ingest.py."""
import unittest

from ingest import combine, reduce_usage, reduce_rewards


class DailyDataTests(unittest.TestCase):
    def test_keep_latest_even_when_unsorted(self):
        rows = [("A", 1, 2, 4, 0), ("A", 1, 2, 3, 87),
                ("B", 1, 2, 3, 0), ("B", 1, 2, 5, 11)]
        self.assertEqual(reduce_usage(rows), ({"A": 0, "B": 11}, 2))

    def test_equal_times_must_agree(self):
        with self.assertRaises(ValueError):
            reduce_usage([("A", 1, 2, 3, 4), ("A", 1, 2, 3, 5)])

    def test_duplicate_payout_stops_the_build(self):
        row = ("A", 1, 2, 3, 4, 5)
        with self.assertRaises(ValueError):
            reduce_rewards([row, row])

    def test_missing_does_not_mean_zero(self):
        rows = combine("2026-09-14", {"A": 0, "B": 5}, {"B": (3, 4, 6), "C": (7, 8, 6)})
        self.assertEqual([r["key"] for r in rows], ["A", "B", "C"])
        self.assertEqual([r["bytes"] for r in rows], [0, 5, None])
        self.assertEqual([r["bones"] for r in rows], [None, 3, 7])
        self.assertEqual([r["rewardable_bytes"] for r in rows], [None, 4, 8])


if __name__ == "__main__":
    unittest.main()
