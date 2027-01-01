"""Build dist/evidence.json: the one aggregate file the app's evidence screens read.

    python3 tools/build_evidence.py            check that dist/evidence.json is current
    python3 tools/build_evidence.py --write    rebuild it

It reads five dated aggregate reports and pipeline/history.json, all of which are
already in the repository. It never opens .cache, a private panel or the network.
Every headline figure is recomputed here from the per-date rows and compared with
the figure the reports state. A mismatch stops the build: the page cannot show a
number that the reports no longer support.
"""
from datetime import date, timedelta
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "dist" / "evidence.json"
REPORTS = {name: "research/reports/2026-12-30-" + name + ".json" for name in ("development", "development-prices", "gap-study")}
HISTORY = "pipeline/history.json"
# The exploratory price-sizing experiment (2026-12-31) and the design file it was run from.
SIZING, SIZING_DESIGN = "research/reports/2026-12-31-sizing-1.json", "research/SIZING-DESIGN.md"
# The command that wrote each source file, as its own report or README states it. The trace control on the Findings page names it.
MADE_BY = {REPORTS["development"]: "node research/development.js run", REPORTS["development-prices"]: "node research/prices.js",
           REPORTS["gap-study"]: "node research/study.js gaps --run-on-history", HISTORY: "python pipeline/history.py", SIZING: "node research/sizing-run.js"}
ALLOWED_TOP = {"schema", "kind", "clock", "range", "sources", "recipe", "population", "limits", "comparison", "prices", "network", "gaps", "sizing"}


def load(rel):
    return json.loads((ROOT / rel).read_text())


def sha(rel):
    return hashlib.sha256((ROOT / rel).read_bytes()).hexdigest()


def check(ok, what):
    if not ok:
        raise SystemExit("Stale or inconsistent aggregate: " + what + ". Nothing was written.")


def near(a, b, places=2):
    return round(a, places) == round(b, places)


def sizing(matched, m_rec):
    """The exploratory price-sizing experiment, on the same fourteen dates and boards as the recorded-price column."""
    z = load(SIZING)
    check(z["report"] == "signal-price-sizing" and z["experiment"] == "sizing-1" and z["measured"] is True, "the sizing report is not a measured run of sizing-1")
    check(z["design"] == sha(SIZING_DESIGN), "the sizing report was not made from the design file as it is now")
    check("REVISED-HISTORY ASSUMPTION" in z["assumption"] and z["reading"].startswith("Exploratory."), "the sizing report lost its assumption or its exploratory label")
    m, k, a = z["matched"], z["contrasts"], z["arms"]
    check(m["dates"] == [d["date"] for d in matched] and m["count"] == 14 and m["of"] == 15 and m["boards"] == 140 and [x["date"] for x in m["leftOut"]] == ["2026-03-23"],
          "the sizing experiment's matched set is not the fourteen comparable dates")
    # The $2 plan against equal shares is the SAME comparison as the recorded-price column, date by date.
    two = {x["date"]: x["gb"] for x in k["twoDollarVsEqual"]["byDate"]}
    check(near(k["twoDollarVsEqual"]["pooledGb"], m_rec, 6) and all(near(two[d["date"]], d["recorded"]["diffGb"], 3) for d in matched), "the sizing experiment's $2 arm is not the recorded-price comparison")
    check(near(a["equal"]["servedGb"], sum(d["recorded"]["equalGb"] for d in matched), 2) and near(a["twoDollarPlan"]["servedGb"], sum(d["recorded"]["candidateGb"] for d in matched), 2), "the sizing experiment's arms served other totals than the recorded-price column")
    check(near(k["lastPriceVsEqual"]["pooledGb"] - k["twoDollarVsEqual"]["pooledGb"], k["sizing"]["pooledGb"], 6), "the three sizing contrasts are not one consistent set")
    check(all(near(sum(x["gb"] for x in c["byDate"]), c["pooledGb"], 6) and c["dates"] == 14 and c["datesAhead"] + c["datesLevel"] + c["datesBehind"] == 14 for c in k.values()), "a sizing contrast is not the sum of its dates")
    check(near(k["sizing"]["pooledGb"], 12378.11) and near(k["lastPriceVsEqual"]["pooledGb"], 10965.32) and k["sizing"]["datesAhead"] == 14 and k["lastPriceVsEqual"]["datesAhead"] == 14, "the sizing figures moved")
    check(all(near(x["paidHnt"] + x["unpaidHnt"], 14000, 6) and x["scheduledHnt"] == 14000 for x in a.values()), "an arm's paid and unpaid HNT do not add up to the HNT scheduled")
    plan = {p["date"]: p for p in z["planningPrices"]}
    check(all(p["day"] == (date.fromisoformat(d) - timedelta(days=2)).isoformat() and (p["price"] is None or 0 < p["price"] < 2) for d, p in plan.items()) and all(plan[d]["price"] is not None for d in m["dates"]),
          "a planning price is not the recorded price of the second day before its decision")
    arm = lambda x: {"scheduledHnt": x["scheduledHnt"], "paidHnt": round(x["paidHnt"], 2), "unpaidHnt": round(x["unpaidHnt"], 2), "paidPct": round(100 * x["paidHnt"] / x["scheduledHnt"], 2), "usdDisbursed": round(x["usdDisbursed"], 2),
                     "servedGb": round(x["servedGb"], 2), "sharePct": round(100 * x["shareOfDemand"], 2), "gbOverNoGrants": round(x["gbOverNoGrants"], 2), "gbOverNoGrantsPerPaidHnt": round(x["gbOverNoGrantsPerPaidHnt"], 2),
                     "sitesOpenDay14": round(x["sitesOpenDay14PerBoard"], 2), "siteDaysOpen": x["siteDaysOpen"], "fundedSites": round(x["meanFundedSites"], 1), "largestGrantHnt": round(x["meanLargestGrantHnt"], 1)}
    con = lambda c: {"diffGb": round(c["pooledGb"], 2), "dates": c["dates"], "datesAhead": c["datesAhead"], "datesLevel": c["datesLevel"], "datesBehind": c["datesBehind"],
                     "leaveOneOutGb": [round(v, 2) for v in c["leaveOneDateOutGb"]], "signHolds": c["signHoldsWithoutAnyOneDate"],
                     "withoutTopTenthGb": round(c["withoutTopTenthByDemand"]["gb"], 2), "missingCarriedGb": round(c["withMissingReportsCarriedGb"], 2)}
    at = lambda key, d: next(round(x["gb"], 3) for x in k[key]["byDate"] if x["date"] == d)
    prices = [plan[d]["price"] for d in m["dates"]]
    return {
        "experiment": z["experiment"], "generated": z["generated"], "design": z["design"],
        "status": "Exploratory. One rule, run once, on development dates that had already been used to study this plan. It changes no default and adds no candidate for the reserved days.",
        "assumption": z["assumption"],
        "rule": "The same planner, sized at one constant price for the whole plan: the recorded price of the last day of the plan's own history.",
        "dates": m["count"], "of": m["of"], "boards": m["boards"], "leftOut": [x["date"] for x in m["leftOut"]],
        "planningPrice": {"min": round(min(prices), 4), "max": round(max(prices), 4)},
        "arms": {"equal": arm(a["equal"]), "twoDollarPlan": arm(a["twoDollarPlan"]), "lastPricePlan": arm(a["lastPricePlan"])},
        "contrasts": {"sizing": con(k["sizing"]), "lastPriceVsEqual": con(k["lastPriceVsEqual"]), "twoDollarVsEqual": con(k["twoDollarVsEqual"])},
        "byDate": [{"date": d, "planningDay": plan[d]["day"], "planningPrice": round(plan[d]["price"], 4), "sizingGb": at("sizing", d), "lastPriceVsEqualGb": at("lastPriceVsEqual", d), "twoDollarVsEqualGb": at("twoDollarVsEqual", d)} for d in m["dates"]],
        "byUsableWeeks": [{"usableWeeks": w["usableWeeks"], "boards": w["boards"], "sizingGb": round(w["gb"], 2)} for w in k["sizing"]["byUsableWeeks"]],
    }


def build():
    dev, prices, gaps, history = load(REPORTS["development"]), load(REPORTS["development-prices"]), load(REPORTS["gap-study"]), load(HISTORY)
    check(dev["report"] == "signal-development" and dev["measured"] and dev["primary"]["state"] == "complete", "the development report is not a complete measured run")
    cand, base = dev["plan"]["config"]["candidate"], dev["plan"]["config"]["baseline"]
    policy = dev["summary"]["policies"]
    clean = dev["cleanFollowUpDates"]
    settings = dev["plan"]["config"]["settings"]
    check(settings["window"] == 14 and settings["block"] == 7 and settings["missing"] == "zero", "the funded days, the follow-up week or the missing-report rule moved")
    check(dev["accounting"]["reported"] + dev["accounting"]["noReport"] + dev["accounting"]["noUsageSource"] == dev["accounting"]["siteDays"] and dev["missingRules"]["zero"]["missingSiteDays"] == dev["accounting"]["noReport"], "the missing-report counts do not add up")
    recorded = {d["date"]: d for d in prices["dates"]}
    exact = {d["date"]: int(d["bytes"]) for d in dev["primary"]["byDate"]}
    dates = []
    for row in dev["perDate"]:
        d, r = row["date"], recorded[row["date"]]
        check(row["state"] == "scored" and row["boards"] == 10, d + " is not a fully scored date")
        check(near((row["candidateGb"] - row["equalGb"]), exact[d] / 1e9, 6), d + " per-date and pooled figures disagree")
        entry = {"date": d, "scored": row["scored"], "boards": row["boards"], "demandGb": round(row["demandGb"], 3),
                 "fixed": {"equalGb": round(row["equalGb"], 3), "candidateGb": round(row["candidateGb"], 3), "diffGb": round(exact[d] / 1e9, 3),
                           "boardsAhead": row["boardsAhead"], "boardsBehind": row["boardsBehind"],
                           "equalPaidHnt": round(row["equalPaidHnt"], 2), "candidatePaidHnt": round(row["candidatePaidHnt"], 2)},
                 "cleanFollowUp": d in clean}
        if r["state"] == "replayed":
            check(r["boards"] == 10 and r["sameScheduled"] and near(r["demandGb"], row["demandGb"], 6), d + " daily-price replay is not on the same boards")
            entry["recorded"] = {"state": "replayed", "equalGb": round(r["equalGb"], 3), "candidateGb": round(r["candidateGb"], 3), "diffGb": round(int(r["bytes"]) / 1e9, 3),
                                 "boardsAhead": r["boardsAhead"], "boardsBehind": r["boardsBehind"], "minPrice": round(r["minPrice"], 4), "meanPrice": round(r["meanPrice"], 4), "maxPrice": round(r["maxPrice"], 4),
                                 "equalOnlineDay14": r["equalOnline"], "candidateOnlineDay14": r["candidateOnline"]}
        else:
            entry["recorded"] = {"state": "unavailable", "why": r["why"]}
        dates.append(entry)
    matched = [d for d in dates if d["recorded"]["state"] == "replayed"]
    tot = lambda rows, f: sum(f(d) for d in rows)
    all_fixed = sum(exact.values()) / 1e9
    m_fixed = sum(exact[d["date"]] for d in matched) / 1e9
    m_rec = sum(int(recorded[d["date"]]["bytes"]) for d in matched) / 1e9
    funded7 = sum(exact[d] for d in clean) / 1e9
    week3 = policy[cand]["afterFunding"]["independent"]["weekThreeVsEqualGb"]
    check(len(dates) == 15 and len(matched) == 14 and [d["date"] for d in dates if d not in matched] == ["2026-03-23"], "the matched set is not the fourteen dates with a full price window")
    check(near(all_fixed, 2153.04) and near(m_fixed, 1967.11) and near(m_rec, -1412.79), "the pooled differences moved")
    check(sum(d["fixed"]["diffGb"] > 0 for d in matched) == 14 and sum(d["recorded"]["diffGb"] > 0 for d in matched) == 1, "the count of dates ahead moved")
    check(len(clean) == 7 and policy[cand]["afterFunding"]["independent"]["boards"] == 70 and near(funded7, 1101.48) and near(week3, -1966.76) and near(funded7 + week3, -865.28), "the day-21 subset moved")
    check(policy[cand]["lowestPrice"]["price"] == 1 and policy[cand]["lowestPrice"]["pooledVsEqualGb"] < 0, "the fixed $1 sensitivity moved")
    check(near(policy[cand]["paidHnt"], 14906.43) and near(policy[base]["paidHnt"], 13329.29) and policy[cand]["scheduledHnt"] == 15000, "the HNT paid moved")
    comparison = {
        "candidate": {"key": cand, "label": dev["labels"][cand]}, "baseline": {"key": base, "label": dev["labels"][base]},
        "design": {"budgetHnt": 100, "sitesPerBoard": 20, "boardsPerDate": 10, "fundedDays": 14, "followUpDays": settings["block"], "planningPrice": prices["config"]["planningPrice"], "dailyCostUsd": 1.25, "feePerGbUsd": 0.10, "reserveUsd": 5},
        "dates": dates,
        "totals": {
            "allFixed": {"dates": 15, "boards": 150, "diffGb": round(all_fixed, 2), "demandGb": round(tot(dates, lambda d: d["demandGb"]), 2), "datesAhead": dev["primary"]["datesAhead"], "datesBehind": dev["primary"]["datesBehind"],
                         "candidateShare": round(policy[cand]["pooledShare"], 2), "baselineShare": round(policy[base]["pooledShare"], 2), "noGrantsShare": round(policy["none"]["pooledShare"], 2)},
            "matchedFixed": {"dates": 14, "boards": 140, "diffGb": round(m_fixed, 2), "datesAhead": 14, "datesBehind": 0},
            "matchedRecorded": {"dates": 14, "boards": 140, "diffGb": round(m_rec, 2), "datesAhead": prices["total"]["ahead"], "datesBehind": prices["total"]["behind"],
                                "candidateShare": round(100 * prices["total"]["candidateGb"] / prices["total"]["demandGb"], 2), "baselineShare": round(100 * prices["total"]["equalGb"] / prices["total"]["demandGb"], 2)},
            "fixedOneDollar": {"dates": 15, "price": policy[cand]["lowestPrice"]["price"], "diffGb": round(policy[cand]["lowestPrice"]["pooledVsEqualGb"], 2)},
            "cleanDay21": {"dates": clean, "boards": 70, "fundedDiffGb": round(funded7, 2), "weekThreeDiffGb": round(week3, 2), "netDiffGb": round(funded7 + week3, 2),
                           "candidateOnlineDay14": round(policy[cand]["afterFunding"]["independent"]["onlineDay14"], 2), "baselineOnlineDay14": round(policy[base]["afterFunding"]["independent"]["onlineDay14"], 2),
                           "candidateOnlineDay21": round(policy[cand]["afterFunding"]["independent"]["onlineDay21"], 2), "baselineOnlineDay21": round(policy[base]["afterFunding"]["independent"]["onlineDay21"], 2)},
            "payments": {"scheduledHnt": 15000, "candidatePaidHnt": round(policy[cand]["paidHnt"], 2), "baselinePaidHnt": round(policy[base]["paidHnt"], 2),
                         "candidateGbOverNoGrantsPerPaidHnt": round(policy[cand]["pooledVsNoneGb"] / policy[cand]["paidHnt"], 2), "baselineGbOverNoGrantsPerPaidHnt": round(policy[base]["pooledVsNoneGb"] / policy[base]["paidHnt"], 2),
                         "candidateOnlineDay14": round(policy[cand]["onlineDay14"], 2), "baselineOnlineDay14": round(policy[base]["onlineDay14"], 2)},
            "hindsight": {"candidateRegretGb": round(policy[cand]["hindsightRegretGb"], 2), "baselineRegretGb": round(policy[base]["hindsightRegretGb"], 2)},
            "missingReports": {"siteDays": dev["accounting"]["siteDays"], "noReport": dev["accounting"]["noReport"], "recordedZero": dev["accounting"]["recordedZero"],
                               "countedAs": "zero traffic on that day", "carryDiffGb": round(int(dev["primary"]["carryBytes"]) / 1e9, 2)},
        },
    }
    # The network timeline: one row per UTC day. A day with no payment records keeps null in the payment columns. Null is "not recorded", never zero.
    rows = sorted(history["days"] + history.get("partial", []), key=lambda r: r["day"])
    network, start = [], date.fromisoformat(history["start"])
    for i, r in enumerate(rows):
        want = (start + timedelta(days=i)).isoformat()
        check(r["day"] == want and want <= "2026-10-04", "the daily history is not one row per day up to October 4, 2026")
        price = r.get("median_price_raw")
        network.append([want, round(r["total_bytes"] / 1e12, 3), r["with_traffic"], r["reported"],
                        None if price is None else round(price / 1e8, 4), None if r.get("total_bones") is None else round(r["total_bones"] / 1e8, 1), r.get("rewarded")])
    check(len(network) == 304 and sum(1 for n in network if n[4] is None) == 1, "the count of days or of days without a price moved")
    # Why a payment column is blank, in the pipeline's own words. A blank is "no record": it is never zero and never filled in.
    blank = [{"day": n[0], "columns": ["priceUsd", "hntPaid", "sitesPaid"], "why": history["skipped"][n[0]]} for n in network if n[4] is None]
    check(all(n[5] is None and n[6] is None for n in network if n[4] is None) and all(None not in n for n in network if n[4] is not None) and [b["day"] for b in blank] == prices["prices"]["withoutPrice"] == sorted(history["skipped"]),
          "a blank payment day is not blank in all three payment columns, or is not the day the price report names")
    check(set(history["snapshots"]) == {"hotspots.usage_stats", "rewards.data_transfer"} and history["source"] == "Helium Mobile" and history["timezone"] == "UTC", "the history file names other source tables")
    known = sorted(n[4] for n in network if n[4] is not None)
    check(len(known) == prices["prices"]["days"] == 303 and sum(1 for p in known if p < 1) == prices["prices"]["below1"] == 176 and all(p < 2 for p in known), "the price summary moved")
    gap14 = next(t for t in gaps["gaps"]["results"] if t["threshold"] == 14)
    months = [m for m in gap14["months"] if m["observable"]]
    names = [g["name"] for g in months[0]["groups"]]
    groups = [{"name": n, "atRisk": sum(m["groups"][i]["atRisk"] for m in months), "incidentSites": sum(m["groups"][i]["incidentSites"] for m in months),
               "baselineGb": round(sum(m["groups"][i]["baselineGb"] for m in months), 1), "incidentBaselineGb": round(sum(m["groups"][i]["incidentBaselineGb"] for m in months), 1)} for i, n in enumerate(names)]
    inc, inc_gb, base_gb = sum(g["incidentSites"] for g in groups), sum(g["incidentBaselineGb"] for g in groups), sum(g["baselineGb"] for g in groups)
    check(inc == 15507 and sum(g["atRisk"] for g in groups) == 128839 and near(100 * groups[3]["incidentBaselineGb"] / inc_gb, 80.14) and near(100 * groups[3]["baselineGb"] / base_gb, 69.92), "the gap study totals moved")
    check(gap14["fullyFollowed"] == 32109 and near(100 * gap14["returnRate"], 46.3, 1), "the return rate moved")
    definition, seen = gaps["gaps"]["definition"], gaps["gaps"]["coverage"]["sites"]
    check(definition["threshold"] == 14 and gap14["gaps"] - gap14["repeatGaps"] == gap14["sitesAffected"] <= seen == dev["panel"]["sites"] and gap14["returned"] + gap14["notReturned"] == gap14["fullyFollowed"], "the three gap denominators do not reconcile")
    return {
        "schema": "deflate-evidence-1",
        "kind": "Development aggregates. The traffic, payments and prices are measured public records. The funding decisions and the closures are modeled.",
        "clock": "UTC days. A decision for day t is made at 00:00 UTC on day t from reports for days up to t-2.",
        "range": [history["start"], history["end"]],
        "sources": [{"file": rel, "sha256": sha(rel), "madeBy": MADE_BY[rel]} for rel in list(REPORTS.values()) + [HISTORY, SIZING]],
        "recipe": "python3 tools/build_evidence.py --write",
        "population": "Helium Mobile data-transfer and reward records from two pinned public snapshots. Comparison boards: 20 eligible sites drawn at random, 10 boards on each of 15 fortnightly decision dates, February 9 to August 24, 2026.",
        "limits": ["Fifteen dates from one network and one year. Not a forecast.", "Closures are modeled from a fixed daily cost. No real grant was paid and no causal claim is made.",
                   "A missing report is not a closure.", "The daily price is the median written on that day's payment records, known only after the day ends."],
        "comparison": comparison,
        "prices": {"days": 303, "withoutPrice": prices["prices"]["withoutPrice"], "min": round(known[0], 4), "median": round(prices["prices"]["median"], 4), "max": round(known[-1], 4), "below1": 176, "below2": 303,
                   "unit": "US dollars per HNT: the median of the price field on that day's payment records, divided by 100,000,000."},
        "network": {"columns": ["day", "reportedTb", "sitesWithTraffic", "sitesReporting", "priceUsd", "hntPaid", "sitesPaid"], "rows": network,
                    "tables": {"usage": "Helium Mobile hotspots.usage_stats", "payments": "Helium Mobile rewards.data_transfer"},
                    "units": {"day": "UTC day", "reportedTb": "TB per UTC day, where 1 TB is 1,000 GB", "sitesWithTraffic": "sites with more than zero reported bytes that day", "sitesReporting": "sites with a usage report that day, a report of zero included",
                              "priceUsd": "US dollars per HNT, the median on that day's payment records", "hntPaid": "HNT on that day's payment records", "sitesPaid": "sites with a payment record that day"},
                    "from": {"reportedTb": "usage", "sitesWithTraffic": "usage", "sitesReporting": "usage", "priceUsd": "payments", "hntPaid": "payments", "sitesPaid": "payments"},
                    "blank": blank},
        "gaps": {"thresholdDays": 14, "months": [m["month"] for m in months], "groups": groups,
                 "monthly": [{"month": m["month"], "atRisk": m["atRisk"], "incidentSites": m["incidentSites"], "risk": round(100 * m["incidentRisk"], 2)} for m in months],
                 "baselineDays": definition["pre"], "returnWithinDays": definition["returnWithin"], "sitesSeen": seen,
                 "episodes": {"total": gap14["gaps"], "sitesAffected": gap14["sitesAffected"], "fullyFollowed": gap14["fullyFollowed"], "returned": gap14["returned"], "returnRatePct": round(100 * gap14["returnRate"], 1), "medianDaysToReturn": gap14["medianDaysToReturn"]},
                 "note": "Three different denominators: gap episodes, hotspot-months with a new gap, and distinct hotspots. They are never added together."},
        "sizing": sizing(matched, m_rec),
    }


def render():
    body = build()
    check(set(body) == ALLOWED_TOP, "an unexpected top-level field")
    text = json.dumps(body, separators=(",", ":"), allow_nan=False, sort_keys=False) + "\n"
    for banned in ("/Users/", ".cache", "panel.salt", "site_", "hotspot_key"):
        check(banned not in text, "private-looking text (" + banned + ") in the public file")
    return text


if __name__ == "__main__":
    text = render()
    if sys.argv[1:] == ["--write"]:
        OUTPUT.write_text(text)
    elif sys.argv[1:] or not OUTPUT.exists() or OUTPUT.read_text() != text:
        raise SystemExit("dist/evidence.json is missing or out of date. Run python3 tools/build_evidence.py --write after checking the aggregates.")
    print("dist/evidence.json matches the dated aggregate reports.")
