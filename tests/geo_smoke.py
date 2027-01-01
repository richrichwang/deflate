"""Check the Regions screen (the invented example region) in a throwaway browser on loopback.

    CHROMIUM_PATH=<chrome> python tests/geo_smoke.py            all five sizes
    CHROMIUM_PATH=<chrome> python tests/geo_smoke.py 390x844    one size

Serves dist/ on 127.0.0.1 on a free port. Every page is a new, empty profile.
It opens index.html#geo. If the app does not route that address yet, it calls
window.SignalGeo.render(#main) itself, so the test passes either way.

It covers: the invented-data label on the map, the table, the tooltip, the
sheet and the export; the layout at each size; a keyboard-only run of "find the
top-ranked region by gap rate and read its figures"; sorting by every column;
the metric and period controls; withheld cells (no figure anywhere); links with
good and bad parameters; repeated rendering; a missing, malformed or tampered
geo.json; browser storage; reduced motion; horizontal overflow; page errors.

Set SHOTS to a folder outside the repository to keep screenshots.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import sys
from threading import Thread

from playwright.sync_api import TimeoutError as PlaywrightTimeout, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
SIZES = [(1440, 900), (1280, 800), (768, 850), (390, 844), (320, 680)]
SHOTS = os.getenv("SHOTS")
LABEL = "Example region · invented data"
GEO = json.loads((DIST / "geo.json").read_text(encoding="utf-8"))
METRICS = [m["id"] for m in GEO["metrics"]]
CAPTURE = """() => { window.__blobs = []; window.__names = [];
  const make = URL.createObjectURL.bind(URL);
  URL.createObjectURL = blob => { window.__blobs.push(blob); return make(blob); };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download')) window.__names.push(this.download); else click.call(this); }; }"""


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def shot(page, name, full=False):
    if SHOTS:
        Path(SHOTS).mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(Path(SHOTS) / (name + ".png")), full_page=full)


# ---------------------------------------------------------------- what the page should say, worked out from geo.json

def value(cell, metric):
    if cell["state"] != "shown":
        return None
    if metric == "count":
        return cell["incidentSites"]
    if metric == "rate":
        return cell["incidentSites"] / cell["sites"]
    if metric == "gapGb":
        return cell["incidentBytes"] / 1e9
    if metric == "share":
        return cell["incidentBytes"] / cell["baselineBytes"] if cell["baselineBytes"] else None
    hb = cell["heartbeat"]
    return hb["silent"] / hb["determinate"] if hb["state"] == "shown" and hb["determinate"] else None


def fmt(metric, v):
    if v is None:
        return "Withheld"
    if metric in ("count", "sites"):
        return "{:,}".format(v)
    if metric == "gapGb":
        return "{:,.1f}".format(v) if v < 100 else "{:,.0f}".format(v)
    return "{:,.1f}%".format(100 * v)


def cell_key(cell_id):
    return (cell_id[0], int(cell_id[1:]))


def ranking(period, metric):
    rows = [(c["id"], value(c, metric)) for c in period["cells"] if value(c, metric) is not None]
    return sorted(rows, key=lambda r: (-r[1], cell_key(r[0])))


def period(pid="p1"):
    return next(p for p in GEO["periods"] if p["id"] == pid)


# ---------------------------------------------------------------- helpers

def open_geo(page, base, query=""):
    page.goto("about:blank")            # so a change of link is a fresh load, not a hash change on a drawn page
    page.goto(base + "index.html#geo" + ("?" + query if query else ""))
    page.wait_for_function("window.SignalGeo && typeof window.SignalGeo.render === 'function'")
    try:
        page.wait_for_selector("[data-geo-root]", timeout=4000)
    except PlaywrightTimeout:       # the route is not wired in this build: draw it directly
        page.evaluate("window.SignalGeo.render(document.querySelector('#main'))")
        page.wait_for_selector("[data-geo-root]")


def no_overflow(page, width, what):
    wide = page.evaluate("Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
    assert wide <= width, "%s: the page is %d px wide in a %d px window" % (what, wide, width)
    spill = page.evaluate("""w => [...document.querySelectorAll('[data-geo-root] *')].filter(e => {
        if (e.closest('.geoScroll') || e.closest('.sr') || e.closest('[hidden]') || e.closest('dialog:not([open])')) return false;
        const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > w + 1 || r.left < -1); })
        .slice(0, 5).map(e => e.tagName + '.' + e.className)""", width)
    assert not spill, "%s: elements run past the window edge: %s" % (what, spill)


def tab_to(page, selector, limit=140):
    """Press Tab until the focused element matches. Keyboard only."""
    for _ in range(limit):
        page.keyboard.press("Tab")
        if page.evaluate("s => !!document.activeElement && document.activeElement.matches(s)", selector):
            return
    raise AssertionError("Tab never reached " + selector)


def set_metric(page, metric, phone):
    if phone:
        page.select_option(".geoSelect", metric)
    else:
        page.click('.geoSeg [data-metric="%s"]' % metric)
    page.wait_for_function("m => location.hash.includes('metric=' + m)", arg=metric)


def digits_outside_id(text, cell_id):
    return re.findall(r"\d", text.replace(cell_id, ""))


def column(page, sort_id):
    """Ranked rows of the table in page order: (cell id, text of that column). The two closing rows for cells with no figure are not among them."""
    return page.evaluate("""id => [...document.querySelectorAll('.geoTable tbody tr[data-cell]')].map(tr => {
        const td = id === 'cell' ? tr.querySelector('.geoPick') : tr.querySelector('td.c-' + id);
        return [tr.dataset.cell, tr.matches('.hid,.none') ? null : td ? td.textContent.trim() : null]; })""", sort_id)


def number(text):
    if text is None or text in ("Withheld", "—", ""):
        return None
    return float(text.replace(",", "").replace("%", ""))


# ---------------------------------------------------------------- one size

def check(browser, base, width, height):
    phone, desktop = width < 700, width >= 900
    name = "%dx%d" % (width, height)
    page = browser.new_page(viewport={"width": width, "height": height})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.add_init_script("(" + CAPTURE + ")()")
    open_geo(page, base)
    assert page.get_attribute("[data-geo-root]", "data-geo-state") == "ready"
    before = page.evaluate("Object.keys(localStorage).sort()")
    p1 = period("p1")

    # The invented-data label: on the heading, the map (caption and inside the drawing) and the table (tag and caption).
    for where in (".geoHead .geoTag", ".geoMap figcaption .geoTag", ".geoTableBox .geoTag"):
        assert page.locator(where).first.is_visible() and page.locator(where).first.inner_text() == LABEL, where
    assert LABEL in page.locator(".geoStamp").text_content()
    assert page.locator(".geoTable caption").text_content().startswith(LABEL)
    assert page.locator(".geoMap .geoTag").first.evaluate("e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth && r.left >= 0; }")
    no_overflow(page, width, name + " first view")
    shot(page, "geo-%s-1-top" % name)
    shot(page, "geo-%s-2-full" % name, full=True)

    # Layout. Desktop: map beside table, detail panel in view of both. Phone and tablet: map, then list.
    boxes = page.evaluate("['.geoMap', '.geoTableBox', '.geoDetail', '.geoPicked', '.geoSeg', '.geoSelect', '.geoRight'].map(s => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return {w: r.width, l: r.left, r: r.right, t: r.top, b: r.bottom}; })")
    m, t, d, picked, seg, select, right = boxes
    if desktop:
        assert m["r"] <= t["l"] and abs(m["t"] - right["t"]) < 2, "the map sits beside the table"
        assert d["w"] > 0 and picked["w"] == 0 and seg["w"] > 0 and select["w"] == 0
        assert m["t"] < height and d["b"] < height and t["t"] < height, "the map, the detail panel and the top of the table are in the first view"
        assert d["b"] <= t["t"] and abs(d["l"] - t["l"]) < 2, "the detail panel sits on top of the table"
        assert "Whole region" in page.locator(".geoDetail").inner_text() and LABEL in page.locator(".geoDetail").inner_text()
    else:
        assert m["b"] <= t["t"] and d["w"] == 0 and picked["w"] > 0, "the map comes first, then the list"
        assert m["w"] >= width * 0.9 - 2, "the map panel is full width"
        assert (select["w"] > 0 and seg["w"] == 0) if phone else seg["w"] > 0
    # The primary drawing comes before the figures in reading order.
    assert page.evaluate("!!(document.querySelector('.geoMap').compareDocumentPosition(document.querySelector('.geoTable')) & Node.DOCUMENT_POSITION_FOLLOWING)")
    assert page.locator(".geoTable thead th[scope=col]").count() == 8 and page.locator(".geoTable tbody .geoPick").count() == len(GEO["grid"]["cells"])
    assert page.locator(".geoTable tbody th[scope=row]").count() == page.locator(".geoTable tbody tr[data-cell]").count(), "a row heading for each ranked cell"
    assert page.locator(".geoTable thead th[aria-sort=ascending]").count() == 1 and page.locator(".geoTable thead th[aria-sort]").count() == 8
    assert page.locator(".geoHex").count() == len(GEO["grid"]["cells"]) and page.locator(".geoHex[tabindex='0']").count() == 1

    # Keyboard only: find the top-ranked region by gap rate and read its figures.
    top, top_value = ranking(p1, "rate")[0]
    page.evaluate("document.activeElement && document.activeElement.blur()")
    if phone:
        tab_to(page, ".geoSelect")
        page.keyboard.type("Gap rate")           # type-ahead on a closed list: no pointer, no popup
        if page.input_value(".geoSelect") != "rate":
            page.keyboard.press("ArrowDown")
            page.keyboard.press("Enter")
        assert page.input_value(".geoSelect") == "rate", "the metric list can be set from the keyboard"
    else:
        tab_to(page, '.geoSeg [data-metric="rate"]')
        page.keyboard.press("Enter")
    page.wait_for_function("location.hash.includes('metric=rate')")
    assert "Gap rate" in page.locator("#geoMapTitle").inner_text()
    tab_to(page, ".geoTable tbody tr:first-child .geoPick")
    assert page.evaluate("document.activeElement.textContent") == top, "the first row is the top-ranked cell"
    assert page.locator(".geoTable tbody tr:first-child .c-rank").inner_text() == "1"
    assert page.locator(".geoTable tbody tr:first-child td.c-rate").inner_text() == fmt("rate", top_value)
    page.keyboard.press("Enter")
    live = page.locator(".geoLive").text_content()
    top_cell = next(c for c in p1["cells"] if c["id"] == top)
    said = "%s of %s eligible sites had a gap" % (fmt("count", top_cell["incidentSites"]), fmt("sites", top_cell["sites"]))
    assert "Cell " + top in live and fmt("rate", top_value) in live and "rank 1 of" in live and said in live and LABEL in live, live
    assert page.locator('.geoHex[data-cell="%s"]' % top).get_attribute("aria-pressed") == "true"
    assert page.locator('.geoTable tr[data-cell="%s"]' % top).get_attribute("class") == "selected"
    if desktop:
        panel = page.locator(".geoDetail")
        text = panel.inner_text()
        assert "Cell " + top in text and fmt("rate", top_value) in text and "rank 1 of" in text and LABEL in text
        assert panel.locator(".geoStats thead th[scope=col]").count() == 5 and panel.locator(".geoStats tbody th[scope=row]").count() == 2
        for i, metric in enumerate(METRICS):
            assert panel.locator(".geoStats tbody tr").first.locator("td").nth(i).inner_text() == fmt(metric, value(top_cell, metric)), metric
        assert panel.locator(".geoStats .geoRanks td").nth(1).inner_text().startswith("1 of ")
        assert page.evaluate("document.activeElement.dataset.k") == "row:" + top, "focus stays on the row that was chosen"
        assert not page.locator(".geoSheet").evaluate("d => d.open")
    else:
        sheet = page.locator("dialog.geoSheet")
        assert sheet.evaluate("d => d.open && d.matches(':modal')")
        text = sheet.inner_text()
        assert "Cell " + top in text and fmt("rate", top_value) in text and "rank 1 of" in text and LABEL in text
        assert page.evaluate("document.activeElement.id") == "geoSheetTitle"
        for _ in range(7):                      # focus is trapped
            page.keyboard.press("Tab")
            assert page.evaluate("!!document.activeElement.closest('dialog.geoSheet')"), "Tab left the sheet"
        page.keyboard.press("Shift+Tab")
        assert page.evaluate("!!document.activeElement.closest('dialog.geoSheet')")
        no_overflow(page, width, name + " sheet")
        shot(page, "geo-%s-4-sheet" % name)
        page.keyboard.press("Escape")
        page.wait_for_function("!document.querySelector('dialog.geoSheet').open")
        assert page.evaluate("document.activeElement.dataset.k") == "row:" + top, "focus returns to the row that opened the sheet"
        assert top in page.locator(".geoPicked").inner_text() and fmt("rate", top_value) in page.locator(".geoPicked").inner_text()
        page.locator(".geoPicked [data-open]").click()      # the Details button reopens it, and the close button closes it
        assert sheet.evaluate("d => d.open")
        sheet.locator("[data-close]").first.click()
        assert not sheet.evaluate("d => d.open") and page.evaluate("document.activeElement.dataset.k") == "open"
    shot(page, "geo-%s-3-selected" % name)

    # The map by keyboard: one Tab stop, arrows move, Enter selects, the tooltip carries the label.
    page.evaluate("document.activeElement.blur()")
    tab_to(page, ".geoHex")
    assert page.evaluate("document.activeElement.dataset.cell") == top
    tip = page.locator(".geoTip")
    assert tip.is_visible() and LABEL in tip.inner_text() and "Cell " + top in tip.inner_text()
    grid = {(c["col"], c["row"]): c["id"] for c in GEO["grid"]["cells"]}
    here = next(k for k, v in grid.items() if v == top)
    step, key = ((here[0] + 1, here[1]), "ArrowRight") if (here[0] + 1, here[1]) in grid else ((here[0] - 1, here[1]), "ArrowLeft")
    page.keyboard.press(key)
    assert page.evaluate("document.activeElement.dataset.cell") == grid[step]
    assert LABEL in tip.inner_text() and "Cell " + grid[step] in tip.inner_text()
    no_overflow(page, width, name + " tooltip")
    page.keyboard.press("Enter")
    assert page.locator('.geoHex[data-cell="%s"]' % grid[step]).get_attribute("aria-pressed") == "true"
    if not desktop:
        page.keyboard.press("Escape")
    if desktop:                                  # the pointer tooltip too
        page.hover('.geoHex[data-cell="%s"]' % top)
        assert tip.is_visible() and LABEL in tip.inner_text()
        shot(page, "geo-%s-5-tooltip" % name)
        page.mouse.move(2, 2)

    # Metric toggle: all five, each with the right value in the map, the table and the link.
    sample = next(c for c in p1["cells"] if c["state"] == "shown" and c["heartbeat"]["state"] == "shown")
    for metric in METRICS:
        set_metric(page, metric, phone)
        label = next(x["label"] for x in GEO["metrics"] if x["id"] == metric)
        assert label in page.locator("#geoMapTitle").inner_text()
        want = fmt(metric, value(sample, metric))
        assert page.locator('.geoHex[data-cell="%s"] .v' % sample["id"]).text_content() == want, (metric, want)
        assert page.locator('.geoTable tr[data-cell="%s"] td.c-%s' % (sample["id"], metric)).text_content() == want
        assert page.locator(".geoTable thead th.on").count() == 1 and page.locator(".geoTable thead th.c-%s.on" % metric).count() == 1
        first = ranking(p1, metric)[0][0]
        assert page.locator(".geoTable tbody tr:first-child").get_attribute("data-cell") == first, metric
        assert page.locator(".geoDenominator").inner_text() == next(x["denominator"] for x in GEO["metrics"] if x["id"] == metric)
        if phone:
            assert page.input_value(".geoSelect") == metric and page.locator(".geoTable thead th:visible").count() == 4
        else:
            assert page.locator('.geoSeg [aria-pressed="true"]').get_attribute("data-metric") == metric
        no_overflow(page, width, name + " metric " + metric)
    shot(page, "geo-%s-6-heartbeat" % name)

    # Cells with no figure do not take a row each: two closing rows, one for each reason, list them in cell order.
    states = {c["id"]: c["state"] for c in p1["cells"]}
    last = page.evaluate("[...document.querySelectorAll('.geoTable tbody tr')].map(tr => [tr.dataset.cell || null, tr.className.split(' ').filter(c => c !== 'selected').join(' '), tr.querySelector('.geoRestWhy') ? tr.querySelector('.geoRestWhy').textContent.trim() : null, [...tr.querySelectorAll('.geoIds .geoPick')].map(b => b.dataset.cell)])")
    kept = sorted((c for c in states if states[c] == "suppressed"), key=cell_key)
    bare = sorted((c for c in states if states[c] == "none"), key=cell_key)
    assert [r[0] for r in last[:-2]] and all(r[0] and states[r[0]] == "shown" for r in last[:-2]) and len(last) == sum(1 for v in states.values() if v == "shown") + 2, last
    assert last[-2][1:] == ["geoRest hid", "Withheld · %d cells, no figure shown" % len(kept), kept], last[-2]
    assert last[-1][1:] == ["geoRest none", "No eligible sites · %d cells, no figure shown" % len(bare), bare], last[-1]

    # Sort by each column, both ways. The two closing rows stay last and do not change.
    set_metric(page, "rate", phone)
    for sort_id in ["cell", "sites"] + METRICS + ["rank"]:
        head = page.locator(".geoTable thead th.c-%s button" % sort_id)
        if not head.is_visible():
            assert phone and sort_id in METRICS and sort_id != "rate"
            continue
        for turn in range(2):
            head.click()
            direction = page.locator(".geoTable thead th.c-%s" % sort_id).get_attribute("aria-sort")
            assert direction in ("ascending", "descending") and page.locator(".geoTable thead th[aria-sort=none]").count() == 7
            assert page.evaluate("document.activeElement.dataset.sort") == sort_id, "focus stays on the heading"
            rows = column(page, sort_id)
            if sort_id == "cell":
                keys = [cell_key(r[0]) for r in rows]
                assert keys == sorted(keys, reverse=direction == "descending")
                continue
            values = [number(r[1]) for r in rows]
            shown_values = [v for v in values if v is not None]
            assert values[:len(shown_values)] == shown_values, "rows with nothing to sort by come last (%s)" % sort_id
            assert shown_values == sorted(shown_values, reverse=direction == "descending"), (sort_id, direction)
            tail = [r[0] for r in rows[len(shown_values):]]
            assert all(states[c] == "shown" for c in tail), "what is left unranked is a shown cell with this metric withheld"
            assert page.evaluate("[...document.querySelectorAll('.geoTable tbody tr')].slice(-2).map(tr => [...tr.querySelectorAll('.geoIds .geoPick')].map(b => b.dataset.cell))") == [kept, bare]
        assert page.locator(".geoTable thead th.c-%s" % sort_id).get_attribute("aria-sort") == ("descending" if sort_id in ("rank", "cell") else "ascending"), "a second press reverses the order"
    page.locator(".geoTable thead th.c-rank button").click()
    assert page.locator(".geoTable thead th.c-rank").get_attribute("aria-sort") == "ascending"

    # Withheld cells: a pattern and a word, and no figure anywhere.
    hidden = [c["id"] for c in p1["cells"] if c["state"] == "suppressed"]
    empty = [c["id"] for c in p1["cells"] if c["state"] == "none"]
    assert hidden and empty
    for cell_id in hidden + empty:
        word = "Withheld" if cell_id in hidden else "No sites"
        for text in page.evaluate("""id => [...document.querySelectorAll('[data-cell="' + id + '"]')].flatMap(e => [e.textContent, e.getAttribute('aria-label') || ''])""", cell_id):
            assert not digits_outside_id(text, cell_id), (cell_id, text)
        assert page.locator('.geoHex[data-cell="%s"] .v' % cell_id).text_content() == word
        assert page.locator('.geoHex[data-cell="%s"]' % cell_id).get_attribute("class").split()[-1] in ("hid", "none")
        assert page.locator('.geoHex[data-cell="%s"] polygon' % cell_id).evaluate("e => getComputedStyle(e).fill").startswith("url("), "a pattern, not a colour alone"
        row = page.locator('.geoTable tr.geoRest', has=page.locator('.geoPick[data-cell="%s"]' % cell_id))
        assert row.count() == 1 and row.locator(".geoRestWhy").inner_text().strip().startswith("Withheld ·" if cell_id in hidden else "No eligible sites ·")
        assert row.locator("svg.geoSw").count() == 1, "a pattern beside the word, as on the map"
        assert page.locator('.geoTable .geoPick[data-cell="%s"]' % cell_id).get_attribute("aria-label") == cell_id + (", withheld" if cell_id in hidden else ", no eligible sites")
    for cell_id in (hidden[0], empty[0]):
        page.locator('.geoTable .geoPick[data-cell="%s"]' % cell_id).click()
        box = page.locator(".geoDetail" if desktop else "dialog.geoSheet")
        assert box.locator(".geoFacts, .geoStats").count() == 0 and box.locator(".geoBig").inner_text() == ("Withheld" if cell_id in hidden else "No sites")
        rest = box.evaluate("e => { const c = e.cloneNode(true); c.querySelectorAll('.geoRule, h2, .geoTag').forEach(x => x.remove()); return c.textContent; }").replace(p1["label"], "")
        assert not re.search(r"\d", rest), rest
        live = page.locator(".geoLive").text_content()
        assert not digits_outside_id(live.replace(p1["label"], ""), cell_id) and LABEL in live
        if desktop:
            page.hover('.geoHex[data-cell="%s"]' % cell_id)
            assert not digits_outside_id(page.locator(".geoTip").inner_text(), cell_id) and LABEL in page.locator(".geoTip").inner_text()
            page.mouse.move(2, 2)
        else:
            assert LABEL in box.inner_text()
            shot(page, "geo-%s-7-withheld-sheet" % name)
            page.keyboard.press("Escape")
    shot(page, "geo-%s-7-withheld" % name)

    # Export: the label is the first line and is in every row; withheld rows carry no figure.
    page.locator("[data-export=csv]").click()
    page.wait_for_function("window.__blobs.length === 1")
    csv = page.evaluate("window.__blobs[0].text()")
    assert "invented-data" in page.evaluate("window.__names[0]") and page.evaluate("window.__names[0]").endswith(".csv")
    lines = csv.strip().split("\n")
    assert lines[0] == "# " + LABEL
    rows = [l for l in lines if not l.startswith("#")][1:]
    assert len(rows) == len(GEO["grid"]["cells"]) and all(r.startswith(LABEL + ",p1,") for r in rows)
    for r in rows:
        parts = r.split(",")
        if parts[4] != "shown":
            assert parts[4] in ("withheld", "no eligible sites") and all(x == "" for x in parts[5:]), r
    assert "first line of the file says it is invented data" in page.locator(".geoCopied").inner_text()

    # Period control.
    page.locator('.geoPeriods [data-period="p2"]').click()
    p2 = period("p2")
    assert "days %d–%d" % (p2["firstDay"], p2["lastDay"]) in page.locator(".geoDays").inner_text()
    assert p2["label"] in page.locator(".geoTable caption").text_content() and "period=p2" in page.evaluate("location.hash")
    assert page.locator(".geoTable tbody tr:first-child").get_attribute("data-cell") == ranking(p2, "rate")[0][0]

    # The experimental comparison is labelled and reads from the file.
    x = GEO["experiment"]
    plan = page.locator(".geoPlan")
    assert "Experimental · invented data · presence is a proxy" in plan.locator(".geoTag").inner_text()
    assert plan.locator("tbody tr").count() == 3 and plan.locator("[role=columnheader]").count() == 4
    for i, row in enumerate(x["plans"]):
        text = plan.locator("tbody tr").nth(i).inner_text()
        assert row["label"] in text and "%d of %d" % (row["regionsOpen"], x["regions"]) in text and fmt("gapGb", row["servedBytes"] / 1e9) + " GB" in text
    page.evaluate("document.querySelectorAll('[data-geo-root] details').forEach(d => d.open = true)")
    no_overflow(page, width, name + " every disclosure open")
    assert page.locator(".geoMini").count() >= 3 and all(LABEL in c for c in page.locator(".geoMini caption").all_text_contents())
    shot(page, "geo-%s-8-notes-open" % name, full=True)

    # Nothing was stored, and nothing went wrong.
    after = page.evaluate("Object.keys(localStorage).sort()")
    assert [k for k in after if k not in before] == [] and not page.evaluate("Object.keys(sessionStorage).length"), "the screen stores nothing"
    assert not errors, errors
    page.close()
    print("Passed Regions at %s" % name)


# ---------------------------------------------------------------- links, repeats, failures

def reply(answer):
    return lambda route: route.fulfill(**answer)


def links(browser, base):
    context = browser.new_context(viewport={"width": 1280, "height": 800})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

    # A good link restores the whole view, and gives the same page every time.
    open_geo(page, base, "metric=share&period=p2&cell=B4&sort=sites&dir=desc")
    assert page.locator('.geoSeg [aria-pressed="true"]').get_attribute("data-metric") == "share"
    assert page.locator('.geoPeriods [aria-pressed="true"]').get_attribute("data-period") == "p2"
    assert page.locator(".geoTable tr.selected").get_attribute("data-cell") == "B4" and "Cell B4" in page.locator(".geoDetail").inner_text()
    assert page.locator(".geoTable thead th.c-sites").get_attribute("aria-sort") == "descending"
    assert page.locator(".geoNote").count() == 0
    assert page.evaluate("location.hash") == "#geo?metric=share&period=p2&cell=B4&sort=sites&dir=desc"
    first = page.inner_html(".geoBody")
    second_page = context.new_page()
    open_geo(second_page, base, "metric=share&period=p2&cell=B4&sort=sites&dir=desc")
    assert second_page.inner_html(".geoBody") == first, "the same link draws the same page"
    second_page.close()

    # A bad link falls back and says so.
    open_geo(page, base, "metric=bogus&period=p9&cell=ZZ9&sort=nope&dir=up&extra=1")
    page.wait_for_selector(".geoNote")
    note = page.locator(".geoNote").inner_text()
    assert "The link was adjusted" in note and "bogus" in note and "ZZ9" in note and "extra" in note and page.locator(".geoNote").is_visible()
    assert page.locator('.geoSeg [aria-pressed="true"]').get_attribute("data-metric") == "count"
    assert page.locator(".geoTable tr.selected").count() == 0 and page.evaluate("location.hash") == "#geo?metric=count&period=p1"
    shot(page, "geo-1280x800-9-bad-link")
    open_geo(page, base, "cell=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E")
    assert page.locator(".geoNote img").count() == 0 and "There is no cell" in page.locator(".geoNote").inner_text()

    # Calling render again and again leaves one screen.
    page.evaluate("for (let i = 0; i < 4; i++) window.SignalGeo.render(document.querySelector('#main'))")
    page.wait_for_selector("[data-geo-state=ready]")
    page.wait_for_timeout(200)
    assert page.locator("[data-geo-root]").count() == 1 and page.locator(".geoMap").count() == 1 and page.locator("dialog.geoSheet").count() == 1
    assert set(page.evaluate("Object.keys(window.SignalGeo).sort()")) == {"render", "title"} and isinstance(page.evaluate("window.SignalGeo.title"), str)
    assert not errors, errors
    page.close()

    # Reduced motion: nothing animates, and the screen is the same.
    calm = browser.new_page(viewport={"width": 1280, "height": 800}, reduced_motion="reduce")
    open_geo(calm, base, "metric=rate")
    assert calm.locator(".geoHex polygon").first.evaluate("e => getComputedStyle(e).transitionDuration") == "0s"
    assert calm.evaluate("[...document.querySelectorAll('[data-geo-root] *')].every(e => getComputedStyle(e).animationName === 'none')")
    assert calm.locator(".geoHex").count() == len(GEO["grid"]["cells"])
    calm.close()

    # geo.json missing, not JSON, wrong schema, or carrying a figure for a withheld cell: the screen says unavailable.
    tampered = json.loads(json.dumps(GEO))
    target = next(c for c in tampered["periods"][0]["cells"] if c["state"] == "suppressed")
    target["sites"] = 7
    wrong = dict(GEO, schema="deflate-geo-0")
    cases = [("missing", dict(status=404, body="not found")), ("not JSON", dict(status=200, body="<html>", content_type="application/json")),
             ("wrong schema", dict(status=200, body=json.dumps(wrong), content_type="application/json")),
             ("figure on a withheld cell", dict(status=200, body=json.dumps(tampered), content_type="application/json"))]
    for label, answer in cases:
        for width, height in ((1280, 800), (320, 680)):
            off = browser.new_page(viewport={"width": width, "height": height})
            page_errors = []
            off.on("pageerror", lambda e: page_errors.append(str(e)))
            off.route("**/geo.json", reply(answer))
            off.goto(base + "index.html#geo")
            off.wait_for_function("window.SignalGeo && typeof window.SignalGeo.render === 'function'")
            try:
                off.wait_for_selector("[data-geo-root]", timeout=4000)
            except PlaywrightTimeout:
                off.evaluate("window.SignalGeo.render(document.querySelector('#main'))")
                off.wait_for_selector("[data-geo-root]")
            assert off.get_attribute("[data-geo-root]", "data-geo-state") == "unavailable", label
            text = off.locator("[data-geo-root]").inner_text()
            assert "The example region is not available" in text and "Nothing is drawn" in text, label
            assert off.locator("[data-geo-root] svg, [data-geo-root] table, [data-geo-root] .geoHex").count() == 0, label
            assert off.locator("[data-geo-root] a[href='#draft']").is_visible()
            no_overflow(off, width, "unavailable (%s)" % label)
            assert not page_errors, page_errors
            if label == "missing":
                shot(off, "geo-%dx%d-10-unavailable" % (width, height))
            off.close()
    context.close()
    print("Passed Regions links, repeated rendering, reduced motion and unavailable states")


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
