"""Check the Findings page in a throwaway browser on loopback.

    CHROMIUM_PATH=<chrome> python tests/findings_smoke.py

Serves dist/ on 127.0.0.1 on a free port, and drives the page with the keyboard
and the pointer at six sizes. It covers the route in from the app and back, the
six navigation links, the price view, date selection, the keyboard date range,
the exact-value table, the blank day, trace controls, the three downloads (the
text is read from the blob the page makes: no file is saved), deep links, a bad
link, the unavailable states, browser storage, reduced motion, 200% zoom and
horizontal overflow with every disclosure open.

Set SHOTS to a folder outside the repository to keep screenshots.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "tools"))
import build_findings as build  # noqa: E402  (the same formats the page was built with)

SIZES = [(1440, 900), (1280, 800), (768, 850), (390, 844), (320, 680), (881, 855)]
SHOTS = os.getenv("SHOTS")
EVIDENCE = json.loads((DIST / "evidence.json").read_text())
NAV = [["index.html#start", "Start"], ["index.html#draft", "Challenge"], ["index.html#lab", "Funding lab"], ["index.html#learn", "Workshop"], ["index.html#geo", "Regions"], ["findings.html", "Findings"]]
CAPTURE = """() => { window.__blobs = []; window.__names = [];
  const make = URL.createObjectURL.bind(URL);
  URL.createObjectURL = blob => { window.__blobs.push(blob); return make(blob); };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download')) window.__names.push(this.download); else click.call(this); }; }"""


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def shown(path, fmt):
    return build.FORMATS[fmt](build.lookup(EVIDENCE, path))


def shot(page, name, full=False):
    if SHOTS:
        Path(SHOTS).mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(Path(SHOTS) / (name + ".png")), full_page=full)


def storage(page):
    return page.evaluate("[Object.entries(localStorage).sort(), Object.entries(sessionStorage).sort()]")


def no_overflow(page, width, where):
    got = page.evaluate("[document.documentElement.scrollWidth, document.body.scrollWidth, innerWidth]")
    assert got[0] <= width and got[1] <= width and got[2] == width, (where, got, width)


def last_blob(page):
    return page.evaluate("async () => ({text: await window.__blobs[window.__blobs.length - 1].text(), type: window.__blobs[window.__blobs.length - 1].type, name: window.__names[window.__names.length - 1], kept: window.SignalFindings.lastExport})")


def watch(page, errors):
    page.on("pageerror", lambda error: errors.append("pageerror: " + str(error)))
    page.on("console", lambda message: errors.append("console: " + message.text) if message.type == "error" else None)


def check(browser, base, w, h):
    tag = "%dx%d" % (w, h)
    context = browser.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce")
    page = context.new_page()

    # In from the app. The app may write its own keys while it loads, so the snapshot is taken as we leave it.
    page.goto(base + "index.html")
    page.wait_for_selector("#main")
    page.evaluate("localStorage.setItem('isolation-check','kept'); sessionStorage.setItem('isolation-check','kept')")
    link = page.locator('nav a[href^="findings.html"]')
    assert link.count() == 1, "the app has no link to findings.html"
    before = storage(page)
    link.click()
    page.wait_for_selector("body.ready")
    errors = []
    watch(page, errors)
    page.evaluate(CAPTURE)

    # The six links, in order, one row, inside the window, with Findings current.
    nav = page.locator('nav[aria-label="Main"] a')
    assert nav.evaluate_all("as => as.map(a => [a.getAttribute('href'), a.textContent])") == NAV
    assert nav.evaluate_all("as => as.map(a => a.getAttribute('aria-current'))") == [None] * 5 + ["page"]
    assert nav.evaluate_all("""as => { const r = as.map(a => a.getBoundingClientRect()); return r.every((a, i) => a.left >= 0 && a.right <= innerWidth + .5 && a.width > 20 && a.height >= 30 &&
        r.every((b, j) => j <= i || b.left >= a.right - .5 || b.top >= a.bottom - .5)); }"""), "the navigation links overlap or leave the window"
    rows_used = len(set(nav.evaluate_all("as => as.map(a => Math.round(a.getBoundingClientRect().top))")))
    assert rows_used == (2 if w <= 374 else 1), (tag, rows_used)  # one row under the name, two on the narrowest phones
    no_overflow(page, w, "first view")

    # The first chart and its control are in the first screen, before any methodology.
    top = page.evaluate("""() => ({mode: document.getElementById('mode').getBoundingClientRect().bottom, first: document.querySelector('#rows .drow').getBoundingClientRect().bottom,
        rows: [...document.querySelectorAll('#rows .drow')].filter(r => r.getBoundingClientRect().bottom <= innerHeight).length, assume: document.getElementById('assumptions').getBoundingClientRect().top})""")
    assert top["mode"] <= h and top["first"] <= h and top["rows"] >= 2 and top["assume"] > top["first"], (tag, top)
    shot(page, "01-first-screen-fixed-" + tag)
    # The name, the links and the help button share the header. None may touch another.
    touching = page.evaluate("""(() => { const all = [...document.querySelectorAll('header .brand, header nav a, header #guide')].map(e => [e.innerText.trim() || e.id, e.getBoundingClientRect()]);
        return all.flatMap(([a, p], i) => all.slice(i + 1).filter(([, q]) => p.left < q.right - 0.5 && q.left < p.right - 0.5 && p.top < q.bottom - 0.5 && q.top < p.bottom - 0.5).map(([b]) => a + ' and ' + b)); })()""")
    assert not touching, f"these overlap in the header at {tag}: {touching}"

    # Price view. Fixed is the planning price: every comparable date ahead. Recorded: one ahead.
    rows = page.locator("#rows .drow")
    assert rows.count() == 15
    ahead, behind = EVIDENCE["comparison"]["totals"]["matchedRecorded"]["datesAhead"], EVIDENCE["comparison"]["totals"]["matchedRecorded"]["datesBehind"]
    assert [page.locator("#rows .drow.pos").count(), page.locator("#rows .drow.neg").count(), page.locator("#rows .drow.out").count()] == [14, 0, 1]
    assert "left out of both views" in page.locator("#rows .drow.out").inner_text() and "no result" in page.locator("#rows .drow.out").inner_text()
    assert page.locator("#rows .tick").count() == 14 and page.locator("#rows .amt").count() == 14
    page.locator('#mode [data-price="recorded"]').click()
    assert [page.locator("#rows .drow.pos").count(), page.locator("#rows .drow.neg").count(), page.locator("#rows .drow.out").count()] == [ahead, behind, 1] == [1, 13, 1]
    assert page.locator('#mode [aria-pressed="true"]').get_attribute("data-price") == "recorded"
    assert "recorded daily prices" in page.locator("#cmpTitle").inner_text()
    assert "price=recorded" in page.url
    shot(page, "02-first-screen-recorded-" + tag)
    # The switch works from the keyboard too.
    page.locator('#mode [data-price="fixed"]').focus()
    page.keyboard.press("Enter")
    assert page.locator("#rows .drow.neg").count() == 0 and "price=fixed" in page.url
    page.keyboard.press("Tab")                      # keyboard focus is visible
    focus = page.evaluate("(() => { const s = getComputedStyle(document.activeElement); return [document.activeElement.getAttribute('data-price'), s.outlineStyle, parseFloat(s.outlineWidth)]; })()")
    assert focus[0] == "recorded" and focus[1] == "solid" and focus[2] >= 2, focus
    page.keyboard.press("Space")
    assert page.locator("#rows .drow.neg").count() == 13

    # The two results have the same weight, and each names its set.
    pair = page.locator("#headline .big")
    assert pair.evaluate_all("els => els.map(e => getComputedStyle(e).fontSize + getComputedStyle(e).fontWeight)")[0] == pair.evaluate_all("els => els.map(e => getComputedStyle(e).fontSize + getComputedStyle(e).fontWeight)")[1]
    assert shown("comparison.totals.matchedFixed.diffGb", "s2") in pair.nth(0).inner_text() and shown("comparison.totals.matchedRecorded.diffGb", "s2") in pair.nth(1).inner_text()
    assert page.locator("#headline .res").evaluate_all("els => els.map(e => e.getBoundingClientRect().width)")[0] == page.locator("#headline .res").evaluate_all("els => els.map(e => e.getBoundingClientRect().width)")[1]
    assert "14 comparable dates, 140 boards" in page.locator("#headline").inner_text() and "the same 14 dates, the same 140 boards" in page.locator("#headline").inner_text()

    # Select a date: both price views, boards ahead and behind, the price range in its window.
    page.locator('#rows [data-date="2026-02-09"]').click()
    detail = page.locator("#detail").inner_text()
    first = EVIDENCE["comparison"]["dates"][0]
    for word in ["February 9, 2026", build.FORMATS["s2"](first["fixed"]["diffGb"]), build.FORMATS["s2"](first["recorded"]["diffGb"]), "10 boards ahead, 0 behind, 0 level", "8 boards ahead, 2 behind, 0 level",
                 build.FORMATS["usd4"](first["recorded"]["minPrice"]), build.FORMATS["usd4"](first["recorded"]["meanPrice"]), build.FORMATS["usd4"](first["recorded"]["maxPrice"]), "planning price $2.00"]:
        assert word in detail, (word, detail)
    assert page.locator('#rows [aria-pressed="true"]').get_attribute("data-date") == "2026-02-09" and "date=2026-02-09" in page.url
    # By keyboard, the date that is out of both matched columns.
    page.locator('#rows [data-date="2026-03-23"]').focus()
    page.keyboard.press("Enter")
    detail = page.locator("#detail").inner_text()
    for word in ["March 23, 2026", "No recorded-price result", "No recorded price for 2026-03-29", "left out of both matched columns", "counts only in the total over all 15 dates"]:
        assert word in detail, (word, detail)
    assert page.locator("#detail .strip").count() == 0
    shot(page, "03-date-left-out-" + tag)
    page.locator("#cmpTable summary").focus()
    page.keyboard.press("Enter")
    page.locator("#cmpTableWrap tbody tr").nth(14).wait_for()
    assert page.locator("#cmpTableWrap tbody tr").count() == 15 and page.locator("#cmpTableWrap td.na").count() == 3
    assert page.locator("#cmpTableWrap td.na").first.inner_text() == "no result"
    page.locator("#cmpCsv").click()
    got = last_blob(page)
    assert got["name"] == "deflate-comparison-by-date.csv" and got["type"] == "text/csv" and got["text"] == got["kept"]["text"]
    assert "\r\n2026-03-23,2026-03-23,2026-04-05,10," in got["text"] and ",,,,,,,,no,no,no recorded-price result: No recorded price for 2026-03-29." in got["text"]
    assert got["text"].count("\r\n2026-") == 15 and "Matched set: 14 dates, 140 boards" in got["text"]
    page.locator('[data-trace="compare"] summary').click()
    trace = page.locator('[data-trace="compare"] .tracebody').inner_text()
    for word in ["evidence.json", "deflate-evidence-1", "python3 tools/build_evidence.py --write", "comparison.dates[].fixed.diffGb", "comparison.dates[].recorded.diffGb", "comparison.totals.matchedRecorded.diffGb",
                 "2026-12-30-development.json", EVIDENCE["sources"][0]["sha256"][:12], "node development.js run", "2026-12-30-development-prices.json", EVIDENCE["sources"][1]["sha256"][:12], "node prices.js"]:
        assert word in trace, (word, trace)
    shot(page, "04-table-and-trace-" + tag)

    # One site's arithmetic, by keyboard.
    page.locator("#price").focus()
    page.keyboard.press("End")
    assert page.locator("#usd").inner_text() == "$2.00 per HNT" and page.locator("#gb").inner_text() == "25.0 GB"
    page.locator('#pricePresets [data-v="0.89"]').click()
    assert page.locator("#usd").inner_text() == "$0.89 per HNT" and page.locator("#gb").inner_text() == "80.5 GB"
    assert "$17.50" in page.locator("#bill").inner_text()

    # Network: the date range by keyboard only.
    page.locator("#network").scroll_into_view_if_needed()
    days = EVIDENCE["network"]["rows"]
    page.locator("#fromRange").focus()
    for _ in range(3):
        page.keyboard.press("ArrowRight")
    assert page.locator("#from").input_value() == days[3][0] and page.locator("#fromRange").get_attribute("aria-valuetext") == "From December 8, 2025"
    assert "December 8, 2025 to October 4, 2026" in page.locator("#rangeSay").inner_text() and "301 days of 304" in page.locator("#rangeSay").inner_text()
    page.keyboard.press("End")                      # the first day cannot pass the last day
    assert page.locator("#from").input_value() == days[-1][0] == page.locator("#to").input_value() and "1 day of 304" in page.locator("#rangeSay").inner_text()
    page.keyboard.press("Home")
    assert page.locator("#from").input_value() == days[0][0]
    page.locator("#toRange").focus()
    page.keyboard.press("ArrowLeft")
    assert page.locator("#to").input_value() == days[-2][0] and page.locator("#toRange").get_attribute("aria-valuetext") == "To October 3, 2026"
    page.keyboard.press("Home")                     # the last day cannot pass the first day
    assert page.locator("#to").input_value() == days[0][0]
    page.keyboard.press("End")
    assert page.locator("#to").input_value() == days[-1][0] and "304 days of 304" in page.locator("#rangeSay").inner_text()
    assert page.locator("#trend svg.plot").count() == 4 and page.locator("#trend .phead").count() == 4
    assert page.locator("#trend .ptitle b").all_inner_texts() == ["Reported traffic", "Sites with traffic", "HNT paid", "Daily reward price"]
    assert page.locator("#trend .unit").all_inner_texts() == ["TB per UTC day", "sites per UTC day with more than zero bytes", "HNT per UTC day on payment records", "US dollars per HNT, daily median", "dashed line: planning price $2.00, above every recorded price"]
    assert page.locator("#trend .blank").count() == 2 and "March 29, 2026: no payment records" in page.locator("#netNote").inner_text()
    shot(page, "05-network-all-days-" + tag)
    # The two typed dates.
    page.locator("#from").fill("2026-03-01")
    page.locator("#to").fill("2026-06-30")
    assert "March 1, 2026 to June 30, 2026" in page.locator("#rangeSay").inner_text() and "122 days of 304" in page.locator("#rangeSay").inner_text()
    assert page.locator("#fromRange").input_value() == "86" and "from=2026-03-01&to=2026-06-30" in page.url
    page.locator("#from").fill("2027-01-01")
    assert "outside" in page.locator("#rangeProblem").inner_text() and page.locator("#from").input_value() == "2026-03-01"
    page.locator("#from").fill("2026-03-01")
    assert page.locator("#rangeProblem").inner_text() == ""

    # The blank day is visible as text: in the note, on both payment scales, in the reading and in the table. It is never zero.
    note = page.locator("#netNote").inner_text()
    assert "March 29, 2026: no payment records" in note and "not zero" in note and "nothing is filled in" in note
    assert page.locator("#trend .blanklabel").all_text_contents() == ["Mar 29: no payment records"] * 2
    assert page.locator('#trend [data-key="reportedTb"] .blank, #trend [data-key="sitesWithTraffic"] .blank').count() == 0
    assert page.locator('#trend [data-key="hntPaid"] .blank').count() == 1 and page.locator('#trend [data-key="priceUsd"] .blank').count() == 1
    assert page.locator('#trend [data-key="priceUsd"] path.series').count() == 2 and page.locator('#trend [data-key="reportedTb"] path.series').count() == 1
    page.locator("#day").focus()
    page.keyboard.press("Home")
    assert page.locator("#observed").inner_text().startswith("March 1, 2026 (UTC).")
    page.keyboard.press("End")
    assert page.locator("#observed").inner_text().startswith("June 30, 2026 (UTC).")
    page.keyboard.press("Home")
    for _ in range(28):
        page.keyboard.press("ArrowRight")
    reading = page.locator("#observed").inner_text()
    for word in ["March 29, 2026 (UTC).", "Reported traffic: 99.78 TB", "Sites with traffic: 14,380 of 14,640 reporting", "HNT paid: no payment records", "Daily reward price: no payment records"]:
        assert word in reading, (word, reading)
    assert page.locator("#day").get_attribute("aria-valuetext") == reading
    assert page.locator("#trend .pval.na").all_inner_texts() == ["no payment records on Mar 29"] * 2
    assert "day=2026-03-29" in page.url
    shot(page, "06-network-range-blank-day-" + tag)

    # The exact-value table, one key press away.
    page.locator("#netTable summary").focus()
    assert "122 days" in page.locator("#netTableSummary").inner_text()
    page.keyboard.press("Enter")
    table = page.locator("#netTableWrap table")
    table.locator("tbody tr").nth(121).wait_for()
    assert table.locator("thead th[scope=col]").count() == 8 and table.locator("tbody tr").count() == 122 and table.locator("tbody th[scope=row]").count() == 122
    blank = table.locator("tbody tr", has_text="2026-03-29").locator("td").all_inner_texts()
    assert blank == ["99.782", "14,380", "14,640", "no record", "no record", "no record", "no payment records"], blank
    assert table.locator("td.na").count() == 3 and "0" not in blank
    full = table.locator("tbody tr", has_text="2026-03-30").locator("td").all_inner_texts()
    assert full[-1] == "recorded" and "no record" not in full
    page.locator("#netTableWrap").focus()
    shot(page, "07-network-table-" + tag)
    page.locator("#netCsv").focus()
    page.keyboard.press("Enter")
    got = last_blob(page)
    assert got["name"] == "deflate-network-2026-03-01_2026-06-30.csv" and got["type"] == "text/csv" and got["text"] == got["kept"]["text"]
    lines = got["text"].split("\r\n")
    assert lines[13] == "date_utc,reported_tb,sites_with_traffic,sites_reporting,price_usd_per_hnt,hnt_paid,sites_paid,status" and all(line.startswith('"# ') for line in lines[:13]), lines[:14]
    assert "2026-03-29,99.782,14380,14640,,,,no payment records" in lines and len([line for line in lines if line.startswith("2026-")]) == 122
    for word in ["Helium Mobile hotspots.usage_stats", "Helium Mobile rewards.data_transfer", "UTC days", "Unit of reported_tb", "Denominator:", "It is not zero"]:
        assert word in got["text"], word
    page.locator('[data-trace="network"] summary').focus()
    page.keyboard.press("Enter")
    trace = page.locator('[data-trace="network"] .tracebody').inner_text()
    for word in ["network.rows", "network.blank", "history.json", EVIDENCE["sources"][3]["sha256"][:12], "python history.py"]:
        assert word in trace, (word, trace)

    # Reporting gaps: three counts with three denominators, and what a gap is not.
    gaps = " ".join(page.locator("#gaps").inner_text().split())
    for word in ["A missing report is not a closure", shown("gaps.episodes.total", "int") + " gap episodes.", shown("derived.gaps.incidentSites", "int") + " hotspot-months with a new gap,", shown("gaps.episodes.sitesAffected", "int") + " distinct hotspots with at least one gap,",
                 "out of " + shown("derived.gaps.atRisk", "int") + " at-risk hotspot-months", "out of " + shown("gaps.sitesSeen", "int") + " seen", "Three counts, three denominators", "80.14%", "6.96%", "Evidence 3 of 3"]:
        assert word in gaps, (word, gaps)
    assert page.locator("#groups .gchart").count() == 3 and page.locator("#groups .grow").count() == 12
    page.locator("#gaps").scroll_into_view_if_needed()
    shot(page, "08-gaps-" + tag)

    # The case summary and the link.
    page.locator("#caseBtn").click()
    got = last_blob(page)
    summary = json.loads(got["text"])
    assert got["name"] == "deflate-case-recorded-2026-03-23.json" and got["type"] == "application/json" and got["text"] == got["kept"]["text"]
    assert summary["view"] == {"price": "recorded", "priceLabel": summary["view"]["priceLabel"], "date": "2026-03-23", "from": "2026-03-01", "to": "2026-06-30", "day": "2026-03-29"}
    assert sorted(summary) == sorted(["schema", "about", "clock", "link", "view", "evidence", "matchedSet", "totals", "selectedDate", "network", "sources", "limits"])
    assert "/" not in got["text"] and "\\" not in got["text"] and summary["selectedDate"]["recorded"]["state"] == "unavailable" and summary["network"]["selectedDay"]["priceUsd"] is None
    assert [s["file"] for s in summary["sources"]] == [s["file"].split("/")[-1] for s in EVIDENCE["sources"]]
    link = "findings.html?price=recorded&date=2026-03-23&from=2026-03-01&to=2026-06-30&day=2026-03-29#results"
    assert page.locator("#linkOut").input_value() == link == summary["link"]
    page.locator("#caseBox summary").click()
    page.wait_for_function("document.getElementById('casePreview').textContent.length > 100")
    assert json.loads(page.locator("#casePreview").text_content()) == summary
    page.locator("#copyLink").click()
    assert page.url.endswith(link.replace("#results", "")) or page.url.endswith(link)

    # Every disclosure open: still no sideways scroll, and no errors so far.
    page.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
    page.wait_for_function("document.querySelectorAll('#gapTableWrap tr').length > 4")
    no_overflow(page, w, "every disclosure open")
    assert page.locator("details").count() >= 13 and page.locator("details:not([open])").count() == 0
    wide = page.evaluate("""() => [...document.querySelectorAll('main *, header *, footer *')].filter(e => !e.closest('.tablewrap, pre, svg, .toc') && e.getBoundingClientRect().width > 0 &&
        (e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1)).map(e => e.tagName + '.' + e.className + '#' + e.id).slice(0, 5)""")
    assert wide == [], (tag, wide)
    shot(page, "09-everything-open-" + tag, full=True)

    # Reload the deep link: the same view.
    view = page.evaluate("SignalFindings.current()")
    reading = page.locator("#observed").inner_text()
    page.reload()
    page.wait_for_selector("body.ready")
    assert page.evaluate("SignalFindings.current()") == view == {"price": "recorded", "date": "2026-03-23", "from": "2026-03-01", "to": "2026-06-30", "day": "2026-03-29"}
    assert page.locator("#observed").inner_text() == reading and page.locator('#mode [aria-pressed="true"]').get_attribute("data-price") == "recorded"
    assert page.locator('#rows [aria-pressed="true"]').get_attribute("data-date") == "2026-03-23" and page.locator("#rows .drow.neg").count() == 13
    assert [page.locator("#from").input_value(), page.locator("#to").input_value(), page.locator("#fromRange").input_value(), page.locator("#toRange").input_value()] == ["2026-03-01", "2026-06-30", "86", "207"]
    assert page.locator("#linkNote").is_hidden() and page.locator("#linkOut").input_value() == link

    # The contents bar follows the reader: one line at the top of the window, the section being read marked, the page never scrolling sideways.
    page.evaluate("scrollTo(0, 0)")
    page.wait_for_function("document.querySelector('#toc [aria-current]') && document.querySelector('#toc [aria-current]').textContent === 'By date'")
    names = page.locator("#toc a").all_inner_texts()
    assert names == ["By date", "Every result", "Sizing follow-up", "After funding stops", "HNT paid", "Evidence", "Network", "Reporting gaps", "Limits"], names
    assert page.evaluate("[...document.querySelectorAll('#toc a')].map(a => a.getAttribute('href').slice(1))") == page.evaluate("[...document.querySelectorAll('main > section')].map(s => s.id)"), "one link for each section, in order"
    for part, name in [("sets", "Every result"), ("sizing", "Sizing follow-up"), ("day21", "After funding stops"), ("payments", "HNT paid"), ("evidence", "Evidence"), ("network", "Network"), ("gaps", "Reporting gaps"), ("limits", "Limits")]:
        page.locator(f'#toc a[href="#{part}"]').click()
        page.wait_for_function("name => { const c = document.querySelectorAll('#toc [aria-current]'); return c.length === 1 && c[0].textContent === name && c[0].getAttribute('aria-current') === 'location'; }", arg=name)
        at = page.evaluate("""id => { const bar = document.querySelector('#toc').getBoundingClientRect(), now = document.querySelector('#toc [aria-current]').getBoundingClientRect(), head = document.getElementById(id).querySelector('h2').getBoundingClientRect();
            return {stuck: bar.top >= -0.5 && bar.top < 12, oneLine: bar.height < 60, marked: now.left >= bar.left - 1 && now.right <= bar.right + 1, clear: head.top >= bar.bottom - 1, hash: location.hash,
                    target: Math.min(now.width, now.height), page: Math.max(document.documentElement.scrollWidth, innerWidth)}; }""", part)
        assert at["stuck"] and at["oneLine"] and at["marked"] and at["clear"] and at["hash"] == "#" + part and at["page"] <= w, (tag, part, at)
        assert at["target"] >= 43.5, (tag, part, "the contents links are touch-sized", at)
    shot(page, "10-contents-bar-" + tag)
    page.evaluate("scrollTo(0, 0)")
    page.wait_for_function("document.querySelector('#toc [aria-current]').textContent === 'By date'")

    # Reduced motion is honoured: nothing moves and anchors do not glide.
    moving = page.evaluate("""() => [getComputedStyle(document.documentElement).scrollBehavior].concat([...document.querySelectorAll('*')].filter(e => { const s = getComputedStyle(e);
        return s.transitionDuration.split(',').some(t => parseFloat(t) > 0) || s.animationName !== 'none'; }).map(e => e.tagName))""")
    assert moving == ["auto"], moving

    # Nothing was read from or written to browser storage, and the way back to the app works.
    assert storage(page) == before, "the Findings page changed browser storage"
    assert not errors, errors
    page.locator('nav[aria-label="Main"] a[href="index.html#draft"]').click()
    page.wait_for_url("**/index.html#draft")
    page.wait_for_selector("#main")
    assert page.evaluate("[localStorage.getItem('isolation-check'), sessionStorage.getItem('isolation-check')]") == ["kept", "kept"]
    context.close()
    print("Passed Findings", w, h)


def links(browser, base):
    """Deep links, a bad link, the unavailable states, ordinary motion and 200% zoom."""
    context = browser.new_context(viewport={"width": 1280, "height": 800})
    page = context.new_page()
    errors = []
    watch(page, errors)

    page.goto(base + "findings.html?price=recorded&date=2026-02-09&from=2026-03-01&to=2026-06-30#results")
    page.wait_for_selector("body.ready")
    assert page.evaluate("SignalFindings.current()") == {"price": "recorded", "date": "2026-02-09", "from": "2026-03-01", "to": "2026-06-30", "day": "2026-06-30"}
    assert page.locator("#linkNote").is_hidden() and page.locator("#rows .drow.neg").count() == 13 and "122 days of 304" in page.locator("#rangeSay").inner_text()
    assert page.url.endswith("?price=recorded&date=2026-02-09&from=2026-03-01&to=2026-06-30#results"), "a link is not rewritten until the view changes"
    assert page.evaluate("getComputedStyle(document.documentElement).scrollBehavior") == "smooth"
    shot(page, "10-deep-link-1280x800")

    page.goto(base + "findings.html?price=spot&date=2026-02-10&from=2026-09-01&to=2026-03-01&site=abc&day=%3Cb%3E#network")
    page.wait_for_selector("body.ready")
    note = page.locator("#linkNote")
    assert note.is_visible() and note.get_attribute("role") == "status"
    text = note.inner_text()
    for word in ["This link was adjusted.", '"site" is not a setting of this page', '"spot" is not a price view', '"2026-02-10" is not one of the 15 decision dates', "ends before it starts", '"<b>" is not a day inside the range']:
        assert word in text, (word, text)
    assert note.locator("b").count() == 0, "a link value was written as markup"
    assert page.evaluate("SignalFindings.current()") == {"price": "fixed", "date": "2026-02-09", "from": "2025-12-05", "to": "2026-10-04", "day": "2026-10-04"}
    page.evaluate("scrollTo(0, 0)")
    shot(page, "11-bad-link-note-1280x800")
    assert not errors, errors

    # Unavailable: a wrong schema string, a broken evidence block, and no script. No figure is shown in any of them.
    body = (DIST / "findings.html").read_text()
    broken = {"schema": body.replace('"schema":"deflate-evidence-1"', '"schema":"deflate-evidence-9"'),
              "json": body.replace('id="evidence-data">{', 'id="evidence-data">'),
              "block": body.replace('<script type="application/json" id="evidence-data">', '<script type="application/json" id="other">')}
    words = {"schema": 'schema "deflate-evidence-9". This page reads "deflate-evidence-1"', "json": "not valid JSON", "block": "carries no evidence block", "script": "did not load"}
    for kind in ["schema", "json", "block", "script"]:
        other = context.new_page()
        if kind == "script":
            other.route("**/findings.js", lambda route: route.fulfill(status=404, body="missing"))
        else:
            other.route("**/findings.html", lambda route, _request, page_body=broken[kind]: route.fulfill(status=200, content_type="text/html", body=page_body))
        other.goto(base + "findings.html")
        other.wait_for_selector("#unavailable:not([hidden])")
        assert words[kind] in other.locator("#unavailableWhy").inner_text(), (kind, other.locator("#unavailableWhy").inner_text())
        assert "The findings cannot be shown." in other.locator("#unavailable").inner_text() and "tools/build_findings.py --write" in other.locator("#unavailable").inner_text()
        assert other.locator("main").is_hidden() and other.locator(".foot").is_hidden() and not other.evaluate("document.body.classList.contains('ready')")
        assert other.locator("header").bounding_box()["y"] == 0, "the header is pushed down in the unavailable state"
        assert other.locator('nav[aria-label="Main"] a').count() == 6 and other.locator("#unavailable a").get_attribute("href") == "index.html#draft"
        if kind == "schema":
            shot(other, "12-unavailable-wrong-schema-1280x800")
        other.close()

    # 200% zoom on a 1280 by 800 window is a 640 by 400 layout.
    zoom = browser.new_context(viewport={"width": 640, "height": 400}, device_scale_factor=2, reduced_motion="reduce")
    z = zoom.new_page()
    zerrors = []
    watch(z, zerrors)
    z.goto(base + "findings.html")
    z.wait_for_selector("body.ready")
    no_overflow(z, 640, "200% zoom")
    z.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
    z.wait_for_function("document.querySelectorAll('#netTableWrap tr').length > 300")
    no_overflow(z, 640, "200% zoom, every disclosure open")
    assert z.locator("#trend svg.plot").count() == 4 and not zerrors, zerrors
    shot(z, "13-zoom-200-640x400")
    zoom.close()
    context.close()
    print("Passed Findings links, unavailable states and 200% zoom")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(DIST))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        base = "http://127.0.0.1:%d/" % server.server_port
        try:
            only = [tuple(int(n) for n in a.split("x")) for a in sys.argv[1:]]
            for width, height in only or SIZES:
                check(browser, base, width, height)
            if not only:
                links(browser, base)
        finally:
            browser.close()
            server.shutdown()
