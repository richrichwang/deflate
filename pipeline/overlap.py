"""Compare a history build with the game's original audit, day by day.

    python pipeline/overlap.py

Both files hold totals only, so this is safe to run and to share. It reads
pipeline/history.json and pipeline/audit.json. It downloads nothing.

Use it after a history build that covers September 7 to 27, 2026. The command
is strict: it passes only if both files name exactly the same snapshots, all
21 audit days are in the build, none was skipped, and all 11 totals agree on
every one of them (231 comparisons). Anything less prints FAILED and exits
with an error. Until 2026-12-30 it also exited cleanly when the two files
shared no day at all, which proved nothing.

compare() is the gentler function underneath: it lists differences for
whatever days two files happen to share. The two-day pilot uses it.
"""
from pathlib import Path
import json
import sys

HERE = Path(__file__).parent
# Every total the two files both carry.
FIELDS = ("reported", "rewarded", "both", "usage_only", "rewards_only", "duplicate_reports", "recorded_zero",
          "different_byte_counts", "total_bytes", "total_bones", "total_rewardable_bytes")


def compare(history, audit):
    """Returns the shared days and every field that differs. Days the history
    build skipped are listed separately: an unknown is not a mismatch."""
    built = {day["day"]: day for day in history["days"]}
    shared, skipped, differences = [], [], []
    for old in audit["days"]:
        day = old["day"]
        if day in history.get("skipped", {}):
            skipped.append(day)
        elif day in built:
            shared.append(day)
            differences += [{"day": day, "field": f, "audit": old[f], "history": built[day][f]}
                            for f in FIELDS if old[f] != built[day][f]]
    return {"same_snapshots": history["snapshots"] == audit["snapshots"], "shared": shared,
            "skipped": skipped, "outside": len(audit["days"]) - len(shared) - len(skipped),
            "differences": differences}


def describe(result):
    lines = [f"{len(result['shared'])} days are in both files. {len(result['skipped'])} were skipped by the "
             f"history build. {result['outside']} audit days are outside its range."]
    lines.append("Both were built from the same Helium snapshots." if result["same_snapshots"] else
                 "They were built from different Helium snapshots, so Helium may have revised some days in between.")
    if not result["shared"]:
        lines.append("Nothing to compare yet.")
    elif not result["differences"]:
        lines.append("Every shared day matches on " + ", ".join(FIELDS) + ".")
    for d in result["differences"]:
        lines.append(f"  {d['day']} {d['field']}: audit {d['audit']:,} vs history {d['history']:,}")
    return "\n".join(lines)


AUDIT_DAYS = 21      # September 7 to 27, 2026: the days the six teaching boards were cut from


def strict(history, audit):
    """The check that has to pass before a history build is trusted. Returns
    the number of days and totals compared and every reason it failed. An
    empty list of problems is the only pass."""
    problems = []
    if history.get("snapshots") != audit.get("snapshots"):
        problems.append("The two files were not built from the same snapshots.")
    if len(audit["days"]) != AUDIT_DAYS:
        problems.append(f"The audit holds {len(audit['days'])} days. It should hold {AUDIT_DAYS}.")
    built, compared = {day["day"]: day for day in history.get("days", [])}, 0
    for old in audit["days"]:
        day = old["day"]
        if day in history.get("skipped", {}):
            problems.append(f"{day} was skipped by the history build.")
        elif day not in built:
            problems.append(f"{day} is not in the history build.")
        else:
            for field in FIELDS:
                if field not in old or field not in built[day]:
                    problems.append(f"{day} {field}: missing from {'the audit' if field not in old else 'the history build'}.")
                elif old[field] != built[day][field]:
                    problems.append(f"{day} {field}: audit {old[field]:,} vs history {built[day][field]:,}")
                else:
                    compared += 1
    days = sum(1 for old in audit["days"] if old["day"] in built and old["day"] not in history.get("skipped", {}))
    if not problems and compared != AUDIT_DAYS * len(FIELDS):
        problems.append(f"{compared} totals were compared. It should be {AUDIT_DAYS * len(FIELDS)}.")
    return {"days": days, "comparisons": compared, "problems": problems}


def main(history, audit):
    """Prints the result and returns the exit code: 0 only for a complete, exact match."""
    result = strict(history, audit)
    if result["problems"]:
        print(f"FAILED. {result['days']} of {AUDIT_DAYS} days and {result['comparisons']} of {AUDIT_DAYS * len(FIELDS)} totals matched.")
        for line in result["problems"][:40]:
            print("  " + line)
        if len(result["problems"]) > 40:
            print(f"  ... and {len(result['problems']) - 40} more.")
        return 1
    print(f"OK. Same snapshots, {result['days']} days, {result['comparisons']} totals, every one equal.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(json.loads((HERE / "history.json").read_text()), json.loads((HERE / "audit.json").read_text())))
    except FileNotFoundError:
        sys.exit("FAILED. pipeline/history.json is not there yet. Run a history build first.")
