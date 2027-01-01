"""Explore Deflate's local rounds. Run without flags before using --grade."""
import argparse
import json
import math
from pathlib import Path

from my_strategy import rank

BOARD_FILE = Path(__file__).resolve().parents[1] / "dist" / "rounds.json"
GB = 1_000_000_000


def pick(sites, strategy):
    """Only the first 14 days go to either strategy. Ties go to the lower ID."""
    scores = {}
    for site in sites:
        score = strategy(site["bytes"][:14])
        if not isinstance(score, (float, int)) or not math.isfinite(score):
            raise ValueError("Your rank function must return one finite number.")
        scores[site["id"]] = score
    return sorted(sites, key=lambda s: (-scores[s["id"]], s["id"]))[:5]


def last_week(days):
    return sum(days[-7:])


def outcome(sites):
    return sum(sum(s["bytes"][14:21]) for s in sites)


def share(picks, sites):
    total = outcome(sites)
    if not total:
        raise ValueError("This board has zero recorded traffic in its final week.")
    return 100 * outcome(picks) / total


def inspect(site):
    days = site["bytes"][:14]
    print(f"Trace one hotspot · {site['name']}")
    print("Days 1–7 in bytes ", days[:7])
    print("Days 8–14 in bytes", days[7:])
    print(f"Day 14 carried {days[-1]:,} bytes or {days[-1] / GB:.6f} GB.")
    print("Add the last three readings by hand. Compare your answer in Python.")


def play(board, grade, verbose):
    sites = board["sites"]
    if len(sites) != 20 or len({s["id"] for s in sites}) != 20:
        raise ValueError("Expected 20 distinct sites.")
    for site in sites:
        readings = site["bytes"]
        if len(readings) != 21 or any(x is None or x < 0 for x in readings):
            raise ValueError("A site is missing a valid daily reading.")
    mine = pick(sites, rank)
    baseline = pick(sites, last_week)
    print(f"\n{board['name']}")
    if verbose:
        inspect(sites[0])
        print("Your picks      ", ", ".join(s["name"] for s in mine))
        print("Prior-week picks", ", ".join(s["name"] for s in baseline))
    if not grade:
        print("Predict the winner and why. Then rerun with --grade.")
        return
    mine_pct = share(mine, sites)
    base_pct = share(baseline, sites)
    print(f"Days 15–21 · Your share {mine_pct:.2f}% · Prior week {base_pct:.2f}%")
    if verbose:
        print(f"Your five carried {outcome(mine) / GB:.3f} of {outcome(sites) / GB:.3f} GB.")
    gap = mine_pct - base_pct
    print(f"Difference {gap:+.2f} percentage points")
    return gap


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--grade", action="store_true", help="Reveal the next week's score.")
    parser.add_argument("--all", action="store_true", help="Grade every board. Spoilers!")
    parser.add_argument("--export", action="store_true", help="Add your rule to the local app.")
    args = parser.parse_args()
    if args.all and not args.grade:
        parser.error("Use --all with --grade when ready to reveal every score.")
    boards = json.loads(BOARD_FILE.read_text(encoding="utf-8"))["rounds"]
    if args.export:
        # Only five anonymous IDs per board go to your browser.
        choices = [[s["id"] for s in pick(b["sites"], rank)] for b in boards]
        target = BOARD_FILE.with_name("my-rule.js")
        target.write_text("window.myPicks = " + json.dumps(choices) + ";\n", encoding="utf-8")
        print("Exported. Refresh your local app and click My Python rule under Quick pick.")
    if args.all:
        gaps = [play(board, True, False) for board in boards]
        print(f"\nMean difference across {len(boards)} boards "
              f"{sum(gaps) / len(gaps):+.2f} percentage points")
    else:
        play(boards[0], args.grade, True)


if __name__ == "__main__":
    main()
