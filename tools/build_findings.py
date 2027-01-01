"""Build dist/findings.html: the Network and the Results-and-evidence screen.

    python3 tools/build_findings.py            check that dist/findings.html is current
    python3 tools/build_findings.py --write    rebuild it

The page is tools/findings.template.html with every figure filled in from
dist/evidence.json, plus a copy of that aggregate for the charts. The check
exits non-zero, and says why, when any of these is true:

  - dist/evidence.json is not what tools/build_evidence.py produces today;
  - the aggregate contradicts itself (a total is not the sum of its dates);
  - the template names a field that is not in the aggregate;
  - the template has a figure typed in by hand instead of a {{field|format}};
  - a figure shown in dist/findings.html differs from its field;
  - dist/findings.html differs in any byte from a fresh build.

It reads tools/, dist/evidence.json and, through build_evidence, the dated
reports. It never opens a private panel or the network.
"""
from datetime import date
import html
import json
from pathlib import Path
import re
from statistics import median
import sys

sys.dont_write_bytecode = True  # importing the evidence builder must not leave files in the repository
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_evidence  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE = Path(__file__).with_name("findings.template.html")
EVIDENCE = ROOT / "dist" / "evidence.json"
SCRIPT = ROOT / "dist" / "findings.js"
OUTPUT = ROOT / "dist" / "findings.html"
SCHEMA = "deflate-evidence-1"
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
MINUS = "\u2212"
TOKEN = re.compile(r"\{\{(=?)([A-Za-z0-9_.]+)\|([a-z0-9]+)\}\}")
SHOWN = re.compile(r'<span class="f" data-field="([^"]+)" data-fmt="([^"]+)">([^<]*)</span>')
# Digits that may be typed in the template. Each is a label or a command, never a measurement.
TYPED = [r"Evidence [123] of 3", r"python3"]
# Nothing private may reach the public page, and the page may not name browser storage.
BANNED = ("/Users/", "/home/", "." + "cache", "panel.salt", "site_", "hotspot_key", "file://", "localStorage", "sessionStorage", "research/", "pipeline/")


def public(e):
    """The copy of the aggregate the page carries. Source reports and the scripts that wrote them go by name:
    no folder of the repository is named in the shipped page. Everything else is the aggregate, unchanged."""
    out = json.loads(json.dumps(e))
    for source in out["sources"]:
        source["file"] = source["file"].split("/")[-1]
        source["madeBy"] = " ".join(part.split("/")[-1] for part in source["madeBy"].split(" "))
    return out


class Stale(Exception):
    pass


def need(ok, what):
    if not ok:
        raise Stale(what)


# ---------- formats: the same names and results as dist/findings.js ----------

def grouped(value, places):
    return format(abs(value), ",.%df" % places)


def signed(value, places):
    body = grouped(value, places)
    if not re.search("[1-9]", body):
        return body
    return (MINUS if value < 0 else "+") + body


def plain(value, places):
    body = grouped(value, places)
    return (MINUS if value < 0 and re.search("[1-9]", body) else "") + body


def day(text):
    return date.fromisoformat(text)


def short_day(text):
    d = day(text)
    return "%s %d" % (MONTHS[d.month - 1][:3], d.day)


FORMATS = {
    "int": lambda v: plain(v, 0), "n1": lambda v: plain(v, 1), "n2": lambda v: plain(v, 2), "n3": lambda v: plain(v, 3),
    "s1": lambda v: signed(v, 1), "s2": lambda v: signed(v, 2),
    "usd": lambda v: "$" + (grouped(v, 0) if round(v) == v else grouped(v, 2)), "usd2": lambda v: "$" + grouped(v, 2), "usd4": lambda v: "$" + grouped(v, 4),
    "pct1": lambda v: plain(v, 1) + "%", "pct2": lambda v: plain(v, 2) + "%",
    "date": lambda v: "%s %d, %d" % (MONTHS[day(v).month - 1], day(v).day, day(v).year),
    "md": lambda v: "%s %d" % (MONTHS[day(v).month - 1], day(v).day),
    "smd": short_day, "smdy": lambda v: "%s, %s" % (short_day(v), v[:4]),
    "month": lambda v: "%s %s" % (MONTHS[int(v[5:7]) - 1], v[:4]), "monthname": lambda v: MONTHS[int(v[5:7]) - 1],
    "count": lambda v: plain(len(v), 0), "smdlist": lambda v: ", ".join(short_day(x) for x in v),
    "hash12": lambda v: str(v)[:12], "text": str,
}


def get(data, path):
    at = data
    for key in path.split("."):
        if isinstance(at, list):
            need(key.isdigit() and int(key) < len(at), "the template reads %s, which is not in dist/evidence.json" % path)
            at = at[int(key)]
        else:
            need(isinstance(at, dict) and key in at, "the template reads %s, which is not in dist/evidence.json" % path)
            at = at[key]
    return at


def fixed(value, places):
    return float(format(value, ".%df" % places))


def derive(e):
    """Figures worked out from fields. dist/findings.js works out the same ones and the test compares the two."""
    c = e["comparison"]
    d, t, groups, rows = c["design"], c["totals"], e["gaps"]["groups"], e["network"]["rows"]
    top = groups[-1]
    at_risk, incidents = sum(g["atRisk"] for g in groups), sum(g["incidentSites"] for g in groups)
    incident_gb, baseline_gb = 0, 0
    for g in groups:  # the same order of addition as the page script
        incident_gb += g["incidentBaselineGb"]
        baseline_gb += g["baselineGb"]
    left_out = [x["date"] for x in c["dates"] if x["recorded"]["state"] != "replayed"]
    by_month = {}
    for r in rows:
        by_month.setdefault(r[0][:7], []).append(r)
    length = lambda m: (date(int(m[:4]) + (m[5:7] == "12"), int(m[5:7]) % 12 + 1, 1) - date(int(m[:4]), int(m[5:7]), 1)).days
    was, now = [m for m in by_month if len(by_month[m]) == length(m)][-2:]
    was_tb, now_tb = median(r[1] for r in by_month[was]), median(r[1] for r in by_month[now])
    was_sites, now_sites = median(r[2] for r in by_month[was]), median(r[2] for r in by_month[now])
    pay, miss, episodes = t["payments"], t["missingReports"], e["gaps"]["episodes"]
    return {
        "windowDays": d["fundedDays"] + d["followUpDays"], "firstFollowUpDay": d["fundedDays"] + 1,
        "equalShareHnt": d["budgetHnt"] / d["sitesPerBoard"], "fundedCostUsd": d["dailyCostUsd"] * d["fundedDays"],
        "leftOut": left_out[0], "leftOutCount": len(left_out), "reportDate": e["sources"][0]["file"].split("/")[-1][:10],
        "firstDecision": c["dates"][0]["date"], "lastDecision": c["dates"][-1]["date"],
        "payments": {"candidateUnpaidHnt": fixed(pay["scheduledHnt"] - pay["candidatePaidHnt"], 2), "baselineUnpaidHnt": fixed(pay["scheduledHnt"] - pay["baselinePaidHnt"], 2),
                     "candidatePaidPct": fixed(100 * pay["candidatePaidHnt"] / pay["scheduledHnt"], 2), "baselinePaidPct": fixed(100 * pay["baselinePaidHnt"] / pay["scheduledHnt"], 2)},
        "missing": {"noReportPct": fixed(100 * miss["noReport"] / miss["siteDays"], 2), "recordedZeroPct": fixed(100 * miss["recordedZero"] / miss["siteDays"], 2)},
        "gaps": {"atRisk": at_risk, "incidentSites": incidents, "incidentBaselineGb": fixed(incident_gb, 1), "baselineGb": fixed(baseline_gb, 1),
                 "riskPct": fixed(100 * incidents / at_risk, 2), "topSharePct": fixed(100 * top["incidentSites"] / incidents, 2),
                 "topGbSharePct": fixed(100 * top["incidentBaselineGb"] / incident_gb, 2), "topBaselineSharePct": fixed(100 * top["baselineGb"] / baseline_gb, 2),
                 "topRiskPct": fixed(100 * top["incidentSites"] / top["atRisk"], 2), "allGbSharePct": fixed(100 * incident_gb / baseline_gb, 2),
                 "months": len(e["gaps"]["months"]), "firstMonth": e["gaps"]["months"][0], "lastMonth": e["gaps"]["months"][-1],
                 "notReturned": episodes["fullyFollowed"] - episodes["returned"]},
        "months": {"was": was, "now": now, "wasTb": fixed(was_tb, 2), "nowTb": fixed(now_tb, 2), "wasSites": was_sites, "nowSites": now_sites,
                   "tbFallPct": fixed(100 * (1 - now_tb / was_tb), 1), "sitesFallPct": fixed(100 * (1 - now_sites / was_sites), 1)},
    }


def lookup(e, path):
    return get(derive(e), path[8:]) if path.startswith("derived.") else get(e, path)


def consistent(e):
    """The aggregate must agree with itself before any figure is shown. This reads dist/evidence.json only."""
    need(e.get("schema") == SCHEMA, "dist/evidence.json has schema %r and the page reads %r" % (e.get("schema"), SCHEMA))
    c, rows, prices, gaps = e["comparison"], e["network"]["rows"], e["prices"], e["gaps"]
    t, dates = c["totals"], c["dates"]
    matched = [d for d in dates if d["recorded"]["state"] == "replayed"]
    near = lambda a, b, slack: abs(a - b) <= slack  # per-date figures are rounded to 0.001 GB
    need(len(dates) == t["allFixed"]["dates"] and sum(d["boards"] for d in dates) == t["allFixed"]["boards"], "the count of dates or boards differs from the all-dates total")
    need(len(matched) == t["matchedFixed"]["dates"] == t["matchedRecorded"]["dates"] and sum(d["boards"] for d in matched) == t["matchedFixed"]["boards"] == t["matchedRecorded"]["boards"],
         "the two matched columns do not hold the same dates and boards")
    need(near(sum(d["fixed"]["diffGb"] for d in dates), t["allFixed"]["diffGb"], 0.02), "the all-dates total is not the sum of its dates")
    need(near(sum(d["fixed"]["diffGb"] for d in matched), t["matchedFixed"]["diffGb"], 0.02), "the matched fixed-price total is not the sum of its dates")
    need(near(sum(d["recorded"]["diffGb"] for d in matched), t["matchedRecorded"]["diffGb"], 0.02), "the matched recorded-price total is not the sum of its dates")
    need(sum(d["fixed"]["diffGb"] > 0 for d in matched) == t["matchedFixed"]["datesAhead"] and sum(d["recorded"]["diffGb"] > 0 for d in matched) == t["matchedRecorded"]["datesAhead"],
         "the count of dates ahead differs from the per-date rows")
    need(t["matchedRecorded"]["datesAhead"] + t["matchedRecorded"]["datesBehind"] == t["matchedRecorded"]["dates"], "dates ahead and behind do not add up to the matched dates")
    clean = t["cleanDay21"]
    need(set(clean["dates"]) == {d["date"] for d in dates if d["cleanFollowUp"]} and len(clean["dates"]) * c["design"]["boardsPerDate"] == clean["boards"], "the clean follow-up dates differ from the per-date rows")
    need(near(sum(d["fixed"]["diffGb"] for d in dates if d["cleanFollowUp"]), clean["fundedDiffGb"], 0.02) and near(clean["fundedDiffGb"] + clean["weekThreeDiffGb"], clean["netDiffGb"], 0.011), "the day-21 figures do not add up")
    need(near(sum(d["fixed"]["candidatePaidHnt"] for d in dates), t["payments"]["candidatePaidHnt"], 0.1) and near(sum(d["fixed"]["equalPaidHnt"] for d in dates), t["payments"]["baselinePaidHnt"], 0.1)
         and t["allFixed"]["boards"] * c["design"]["budgetHnt"] == t["payments"]["scheduledHnt"], "the HNT paid or scheduled is not the sum over the dates")
    need(e["network"]["columns"] == ["day", "reportedTb", "sitesWithTraffic", "sitesReporting", "priceUsd", "hntPaid", "sitesPaid"], "the network columns changed")
    need([r[0] for r in rows] == sorted({r[0] for r in rows}) and (day(rows[-1][0]) - day(rows[0][0])).days == len(rows) - 1 and [rows[0][0], rows[-1][0]] == e["range"], "the network timeline is not one row per day over the stated range")
    known = [r[4] for r in rows if r[4] is not None]
    blank = [r[0] for r in rows if r[4] is None]
    need(len(known) == prices["days"] and sum(p < 1 for p in known) == prices["below1"] and sum(p < c["design"]["planningPrice"] for p in known) == prices["below2"]
         and min(known) == prices["min"] and max(known) == prices["max"], "the price summary differs from the daily prices")
    need(blank == prices["withoutPrice"] == [b["day"] for b in e["network"]["blank"]] and all(r[5] is None and r[6] is None for r in rows if r[4] is None), "the days without payment records differ between the timeline and the price summary")
    need(all(any(day(d["scored"][0]) <= day(b) <= day(d["scored"][1]) for b in blank) == (d["recorded"]["state"] != "replayed") for d in dates),
         "a date is left out of the matched set for a reason other than a day with no payment records in its window")
    need(sum(m["incidentSites"] for m in gaps["monthly"]) == sum(g["incidentSites"] for g in gaps["groups"]) and sum(m["atRisk"] for m in gaps["monthly"]) == sum(g["atRisk"] for g in gaps["groups"]),
         "the monthly gap counts differ from the group counts")
    need(gaps["episodes"]["returned"] <= gaps["episodes"]["fullyFollowed"] <= gaps["episodes"]["total"] and near(100 * gaps["episodes"]["returned"] / gaps["episodes"]["fullyFollowed"], gaps["episodes"]["returnRatePct"], 0.05)
         and gaps["episodes"]["sitesAffected"] <= gaps["sitesSeen"], "the gap episode counts do not reconcile")


def typed_figures(template):
    """Digits in the words a reader sees that did not come from a field."""
    text = TOKEN.sub(" ", template)
    text = re.sub(r"<(style|script)\b.*?</\1>", " ", text, flags=re.S)
    spoken = " ".join(re.findall(r'\b(?:aria-label|title|alt|placeholder)="([^"]*)"', text) + re.findall(r'<meta name="description" content="([^"]*)"', text))
    text = html.unescape(re.sub(r"<[^>]*>", " ", text) + " " + spoken)
    for ok in TYPED:
        text = re.sub(ok, " ", text)
    return sorted(set(re.findall(r"\S*\d\S*", text)))


def fill(template, e):
    def one(match):
        bare, path, name = match.groups()
        need(name in FORMATS, "the template uses the unknown format %r for %s" % (name, path))
        text = html.escape(FORMATS[name](lookup(e, path)), quote=True)
        return text if bare else '<span class="f" data-field="%s" data-fmt="%s">%s</span>' % (path, name, text)
    return TOKEN.sub(one, template)


def shown_figures(page, e):
    """Every figure in a built page, checked against its field. Returns the ones that disagree."""
    wrong = []
    for path, name, text in SHOWN.findall(page):
        want = html.escape(FORMATS[name](lookup(e, path)), quote=True)
        if text != want:
            wrong.append("%s shows %s, the field gives %s" % (path, html.unescape(text), html.unescape(want)))
    return wrong


def generate():
    need(EVIDENCE.exists(), "dist/evidence.json is missing. Run python3 tools/build_evidence.py --write")
    text = EVIDENCE.read_text()
    need(text == build_evidence.render(), "dist/evidence.json is out of date with the dated reports. Run python3 tools/build_evidence.py --write, check the figures, then rebuild this page")
    e = json.loads(text)
    consistent(e)
    need(SCRIPT.exists(), "dist/findings.js is missing. The page cannot draw its charts without it")
    template = TEMPLATE.read_text()
    typed = typed_figures(template)
    need(not typed, "the template has figures typed in by hand: %s. Write each as {{field|format}} so it is read from dist/evidence.json" % ", ".join(typed[:12]))
    need(template.count("/*EVIDENCE*/") == 1, "the template must hold the /*EVIDENCE*/ marker exactly once")
    page = fill(template, e)
    need("{{" not in page, "the template has a {{...}} that is not a field|format pair")
    need(len(SHOWN.findall(page)) >= 40 and not shown_figures(page, e), "a figure and its field disagree")
    payload = json.dumps(public(e), separators=(",", ":"), allow_nan=False).replace("<", "\\u003c")
    page = page.replace("/*EVIDENCE*/", payload)
    for banned in BANNED:
        need(banned not in page, "private-looking text (%s) would reach the public page" % banned)
    return page, e


if __name__ == "__main__":
    args = sys.argv[1:]
    try:
        need(args in ([], ["--write"]), "usage: python3 tools/build_findings.py [--write]")
        page, evidence = generate()
        if args:
            OUTPUT.write_text(page)
        else:
            need(OUTPUT.exists(), "dist/findings.html is missing. Run python3 tools/build_findings.py --write")
            on_disk = OUTPUT.read_text()
            wrong = shown_figures(on_disk, evidence)
            need(not wrong, "dist/findings.html shows a figure that differs from dist/evidence.json: " + "; ".join(wrong[:5]) + ". Run python3 tools/build_findings.py --write")
            need(on_disk == page, "dist/findings.html is not what the current template and aggregates produce. Run python3 tools/build_findings.py --write after checking the figures")
    except Stale as problem:
        raise SystemExit("Stale or inconsistent Findings page: %s. Nothing was written." % problem)
    print("dist/findings.html matches the template and dist/evidence.json (%d figures checked against their fields)." % len(SHOWN.findall(page)))
