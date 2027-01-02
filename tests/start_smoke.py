"""Check the shell and the first minute (#start) in a throwaway browser on loopback.

    CHROMIUM_PATH=<chrome> python tests/start_smoke.py

Serves dist/ on 127.0.0.1 on a free port. Every page opens in a new, empty
browser profile that this script starts itself, so it can never see or change
a real saved game. Nothing is fetched from outside this machine.

At five sizes it walks the first minute with the pointer: the first screen,
the choice, the 14 dates, the price switch and its reversal, day 21, the table,
the ledger, the notes sheet and the way on. Once, it also covers: a run by
keyboard alone, ordinary and reduced motion, 200% zoom, deep links and reload,
a bad link, a link to no screen, Regions with and without its module, the
evidence file missing, stale or unreadable, older saves left byte for byte, the
opening screen for a fresh and a saved profile, the reset, and a scrambled
hidden week.

Set SHOTS to a folder outside the repository to keep screenshots.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import random
import sys
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
SIZES = [(1440, 900), (1280, 800), (768, 850), (390, 844), (320, 680)]
SHOTS = os.getenv("SHOTS")
EVIDENCE = json.loads((DIST / "evidence.json").read_text())
ROUNDS = json.loads((DIST / "rounds.json").read_text())
TOTALS = EVIDENCE["comparison"]["totals"]
NAV = [["#start", "Start"], ["#draft", "Challenge"], ["#lab", "Funding lab"], ["#learn", "Workshop"], ["#geo", "Regions"], ["findings.html", "Findings"]]
FIXED = "At a fixed $2 token, your plan is ahead of the even split on 14 of 14 dates."
RECORDED = "At recorded daily prices, your plan is ahead of the even split on 1 of 14 dates."
LATE = "Through day 21, your plan is behind the even split by 865 GB."
SIZED = "Sized for the last known price, your plan is ahead of the even split on 14 of 14 dates."
SIZING = EVIDENCE["sizing"]
STATUS = "Historical replay. Not live data. Teaching rounds: Sep 7 to 27, 2026 Development aggregates: 15 decision dates, Feb 9 to Aug 24, 2026"
KEY = "signal-" + ROUNDS["version"]
FLEX = "signal-flex-" + ROUNDS["version"]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def signed(value, places=0):
    text = f"{abs(value):,.{places}f}"
    return ("" if float(text.replace(",", "")) == 0 else "+" if value > 0 else "−") + text


def shot(page, name, full=False):
    if SHOTS:
        Path(SHOTS).mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(Path(SHOTS) / (name + ".png")), full_page=full)


def storage(page):
    return page.evaluate("[Object.entries(localStorage).sort(), Object.entries(sessionStorage).sort()]")


def no_overflow(page, width, where):
    wide = page.evaluate("Math.max(document.documentElement.scrollWidth, innerWidth)")
    assert wide <= width, f"horizontal overflow at {width}px, {where}: {wide}px"


def watch(page, errors):
    page.on("pageerror", lambda err: errors.append("pageerror: " + str(err)))
    page.on("console", lambda msg: errors.append("console: " + msg.text) if msg.type == "error" else None)


def answer(**reply):
    """A route handler that answers every request with this reply, from this machine."""
    return lambda route: route.fulfill(**reply)


def text(page, selector):
    return " ".join(page.locator(selector).inner_text().split())


def nav(page, width, current, where):
    """Six destinations, the same order everywhere, one marked current, none overlapping or cut off."""
    links = page.evaluate("""[...document.querySelectorAll('header nav a')].map(a => { const b = a.getBoundingClientRect();
        return {href: a.getAttribute('href'), text: a.innerText.trim(), current: a.getAttribute('aria-current'), l: b.left, r: b.right, t: b.top, b: b.bottom,
                shown: b.width > 0 && b.height > 0 && getComputedStyle(a).visibility === 'visible', lines: Math.round(b.height / parseFloat(getComputedStyle(a).lineHeight || 20))}; })""")
    assert [[a["href"], a["text"]] for a in links] == NAV, f"{where}: {links}"
    assert [a["href"] for a in links if a["current"] == "page"] == ([current] if current else []), f"{where}: current page is {[a['href'] for a in links if a['current']]}"
    for a in links:
        assert a["shown"] and a["l"] >= 0 and a["r"] <= width + 0.5, f"{where}: {a['text']} is hidden or cut off at {width}px: {a}"
    for i, a in enumerate(links):
        for b in links[i + 1:]:
            apart = a["r"] <= b["l"] + 0.5 or b["r"] <= a["l"] + 0.5 or a["b"] <= b["t"] + 0.5 or b["b"] <= a["t"] + 0.5
            assert apart, f"{where}: {a['text']} and {b['text']} overlap at {width}px"
    wrapped = page.evaluate("[...document.querySelectorAll('header nav a')].filter(a => a.getClientRects().length > 1 || a.scrollWidth > a.clientWidth + 1).map(a => a.innerText)")
    assert not wrapped, f"{where}: labels wrap or clip at {width}px: {wrapped}"
    # The name, the links and the help button share the header. None may touch another.
    touching = page.evaluate("""(() => { const all = [...document.querySelectorAll('header .brand, header nav a, header #guide')].map(e => [e.innerText.trim() || e.id, e.getBoundingClientRect()]);
        return all.flatMap(([a, p], i) => all.slice(i + 1).filter(([, q]) => p.left < q.right - 0.5 && q.left < p.right - 0.5 && p.top < q.bottom - 0.5 && q.top < p.bottom - 0.5).map(([b]) => a + ' and ' + b)); })()""")
    assert not touching, f"{where}: these overlap in the header at {width}px: {touching}"
    assert page.locator("header .brand").get_attribute("href") == "#start"
    expect(page.locator("#guide")).to_be_visible()


def touch_targets(page, width, where):
    small = page.evaluate("""[...document.querySelectorAll('button,a,select,input,summary')].filter(e => {
        const scope = document.querySelector('dialog[open]');
        if (scope && !scope.contains(e)) return false;
        const box = e.getBoundingClientRect();
        return box.width && box.height && e.tabIndex >= 0 && !e.disabled && (box.width < 43.5 || box.height < 43.5);
    }).map(e => (e.dataset.start || e.dataset.action || e.id || e.tagName) + ' ' + e.innerText.slice(0, 24) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height))""")
    assert not small, f"touch targets under 44px at {width}px, {where}: {small}"


def chart(page):
    """What the signed chart draws: one entry per date row, in pixels from the zero line."""
    return page.evaluate("""(() => { const rows = [...document.querySelectorAll('#startchart .srow')];
        return rows.map(r => { const track = r.querySelector('.strack'), bar = r.querySelector('.sbar'), ghost = r.querySelector('.sghost');
            const zero = track ? track.getBoundingClientRect().left + track.getBoundingClientRect().width * parseFloat(getComputedStyle(r.closest('.schart')).getPropertyValue('--zero')) / 100 : null;
            const box = bar && bar.getBoundingClientRect();
            return {date: r.querySelector('.sdate').innerText.trim(), kind: ['ahead', 'behind', 'level', 'absent', 'outside', 'wait'].find(k => r.classList.contains(k)),
                    value: r.querySelector('.sval [data-field]') ? r.querySelector('.sval [data-field]').innerText : null,
                    left: box ? box.left - zero : null, right: box ? box.right - zero : null, width: track ? track.getBoundingClientRect().width : null,
                    pattern: bar ? getComputedStyle(bar).backgroundImage !== 'none' : null, ghost: !!ghost, words: r.querySelector('.soff') ? r.querySelector('.soff').innerText.trim() : null}; }); })()""")


def axis(page):
    return page.evaluate("[getComputedStyle(document.querySelector('#startchart')).getPropertyValue('--zero').trim(), [...document.querySelectorAll('#startchart .sticks i')].map(i => i.textContent)]")


def in_view(page, selector):
    return page.evaluate("s => { const b = document.querySelector(s).getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth; }", selector)


def check(browser, base, w, h):
    """The first minute with the pointer, at one size."""
    errors, phone = [], w < 700
    context = browser.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce", is_mobile=phone, has_touch=phone)
    page = context.new_page()
    page.set_default_timeout(5000)
    watch(page, errors)
    find = page.locator
    tag = f"{w}x{h}"

    # A fresh profile with an empty address opens Start.
    page.goto(base)
    expect(find("#starthead")).to_have_text("You have 100 HNT. Can you beat an even split?")
    assert page.title() == "Deflate · Start"
    nav(page, w, "#start", "Start")
    assert text(page, "#status") == STATUS
    expect(find("#startboard .tile")).to_have_count(20)
    # Before a choice there is no chart, empty or otherwise: the panel lists the four steps that follow, and no result.
    expect(find("#startchart")).to_have_count(0)
    assert find("#startsteps li b").all_inner_texts() == ["Change what a token is worth", "Size the plan for a price it could have known", "Move time forward", "Follow one site’s cash"]
    assert page.evaluate("document.querySelectorAll('#startresult [data-field*=diffGb], #startresult [data-field*=datesAhead], #startresult [data-field^=\"sizing.\"]').length") == 0, "no result is shown before a choice"
    # The board is not blank either: each tile's bar is that site's 14 days of traffic, on one scale.
    bars = page.evaluate("[...document.querySelectorAll('#startboard .tile')].map(t => [t.querySelector('.tbar i').getBoundingClientRect().width / t.querySelector('.tbar').getBoundingClientRect().width, parseFloat(t.querySelector('.tgb').textContent)])")
    top = max(gb for _, gb in bars)
    assert all(abs(share - gb / top) < 0.02 for share, gb in bars) and sum(1 for share, _ in bars if share > 0.2) >= 3, bars
    assert "Bars: traffic in 14 days, one scale" in text(page, "#startboard")
    expect(find("#startledger")).to_have_count(0)
    assert text(page, '.choice[data-value="even"]') == "Split it evenly 5 HNT to each of 20 sites"
    assert text(page, '.choice[data-value="plan"]').startswith("Plan it")
    no_overflow(page, w, "Start, first screen")
    if phone:
        # The headline, both choices and the board are on the first screen. No explanation comes before them.
        assert page.evaluate("scrollY") == 0
        assert in_view(page, "#starthead") and in_view(page, '.choice[data-value="even"]') and in_view(page, '.choice[data-value="plan"]'), f"{tag}: headline and choices on the first screen"
        tiles = page.evaluate("[...document.querySelectorAll('#startboard .tile')].filter(t => { const b = t.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }).length")
        assert tiles >= 12, f"{tag}: only {tiles} of 20 board tiles are on the first screen"
        before = page.evaluate("[...document.querySelectorAll('#start p')].filter(p => p.getBoundingClientRect().height > 0 && p.getBoundingClientRect().bottom <= document.querySelector('#startboard .tiles').getBoundingClientRect().top).length")
        assert before == 0, f"{tag}: {before} paragraphs of explanation sit above the board"
        touch_targets(page, w, "Start, first screen")
    assert page.evaluate("document.querySelectorAll('main [title]').length") == 0, "nothing on Start depends on a hover tooltip"
    shot(page, f"01-first-screen-{tag}")
    shot(page, f"01-first-screen-full-{tag}", True)

    # Interaction 1: the choice. Fourteen dates on one signed scale, all ahead at $2.
    find('.choice[data-value="plan"]').click()
    expect(find("#startverdict")).to_have_text(FIXED)
    assert page.url == base + "#start?pick=plan"
    assert find('.choice[data-value="plan"]').get_attribute("aria-pressed") == "true"
    assert in_view(page, "#startverdict"), f"{tag}: the answer to the choice is on screen"
    assert text(page, ".pooledline") == signed(TOTALS["matchedFixed"]["diffGb"]) + " GB plan minus even split, pooled over 14 dates (140 boards)"
    grants = page.evaluate("[...document.querySelectorAll('#startboard .thnt')].map(e => parseInt(e.textContent))")
    assert len(grants) == 20 and sum(grants) == 100 and grants != [5] * 20, grants
    scale = axis(page)
    assert "0" in scale[1] and any("GB" in t for t in scale[1]) and scale[1][0].startswith("−"), f"a zero, units and a negative side on the axis: {scale}"
    rows = chart(page)
    assert [r["date"] for r in rows] == ["Feb 9", "Feb 23", "Mar 9", "Mar 23", "Apr 6", "Apr 20", "May 4", "May 18", "Jun 1", "Jun 15", "Jun 29", "Jul 13", "Jul 27", "Aug 10", "Aug 24"]
    marks = [r for r in rows if r["value"] is not None]
    assert len(marks) == 14 and all(r["kind"] == "ahead" and r["left"] >= -0.6 and r["right"] > 1 and not r["pattern"] and r["value"].startswith("+") for r in marks), marks
    assert rows[3]["kind"] == "absent" and rows[3]["words"] == "left out of both views: no price for Mar 29", rows[3]
    assert text(page, "#startabsent") == "Mar 23 is left out of both price views: its 14 days include Mar 29, a day with no payment records. Both views use the same 14 dates."
    expect(find("#startledger")).to_be_visible()
    no_overflow(page, w, "after the choice")
    if phone:
        touch_targets(page, w, "after the choice")
    shot(page, f"02-plan-fixed-{tag}")
    shot(page, f"02-plan-fixed-full-{tag}", True)
    fixed_rows = rows
    weight = lambda: page.evaluate("['#startverdict', '.pooledline b', '#startchart .sval'].map(s => { const c = getComputedStyle(document.querySelector(s)); return [c.fontSize, c.fontWeight, c.fontFamily]; })")
    fixed_weight = weight()

    # Interaction 2: the same plan at recorded daily prices. Same scale, the result reverses.
    find('[data-start="price"][data-value="recorded"]').click()
    expect(find("#startverdict")).to_have_text(RECORDED)
    assert page.url == base + "#start?pick=plan&price=recorded"
    assert axis(page) == scale, "the scale does not change with the price view"
    assert text(page, ".pooledline") == signed(TOTALS["matchedRecorded"]["diffGb"]) + " GB plan minus even split, pooled over the same 14 dates (140 boards)"
    assert "neg" in find(".pooledline b").get_attribute("class")
    rows = chart(page)
    marks = [r for r in rows if r["value"] is not None]
    assert [r["kind"] for r in marks].count("behind") == 13 and [r["kind"] for r in marks].count("ahead") == 1, [r["kind"] for r in marks]
    for r in marks:
        if r["kind"] == "behind":
            # Left of zero, hatched, and a minus sign: three cues, none of them colour alone.
            assert r["right"] <= 0.6 and r["left"] < -0.5 and r["pattern"] and r["value"].startswith("−"), r
        else:
            assert r["left"] >= -0.6 and not r["pattern"] and r["value"].startswith("+"), r
        assert r["ghost"], "each date keeps an outline of its fixed-price mark"
        assert r["left"] >= -0.6 - r["width"] and r["right"] <= r["width"], "every mark stays on the track"
    assert [r["width"] for r in rows if r["width"]] == [r["width"] for r in fixed_rows if r["width"]], "the tracks are the same width in both views"
    assert rows[3]["kind"] == "absent" and rows[3]["words"] == fixed_rows[3]["words"], "Mar 23 is absent from both views"
    changed = text(page, "#startchanged")
    assert changed.startswith("What changed:") and "What did not change: the sites, the grants and the traffic." in changed, changed
    assert text(page, ".slegend") == "Plan served more Even split served more Outline: same date at the fixed price"
    assert weight() == fixed_weight, "the negative result is set in the same size and weight as the positive one"
    no_overflow(page, w, "recorded prices")
    shot(page, f"03-plan-recorded-{tag}")
    shot(page, f"03-plan-recorded-full-{tag}", True)
    if phone:
        find("#startchart").scroll_into_view_if_needed()
        shot(page, f"03-plan-recorded-chart-{tag}")

    # The real table is one tap away.
    find("#starttable summary").click()
    expect(find("#starttable table").first).to_be_visible()
    expect(find("#starttable table").first.locator("tbody tr")).to_have_count(15)
    assert "Left out of every column: no price was recorded for Mar 29" in text(page, "#starttable")
    assert signed(TOTALS["matchedFixed"]["diffGb"], 2) in text(page, "#starttable") and signed(TOTALS["matchedRecorded"]["diffGb"], 2) in text(page, "#starttable")
    no_overflow(page, w, "table open")
    find("#starttable").scroll_into_view_if_needed()
    shot(page, f"04-table-{tag}")

    # Interaction 3: the same planner, sized for the last known price. A follow-up, shown with its cost and its limits.
    act = find("#startact")
    assert text(page, "#startact").startswith("The plan was sized for a $2 token. No recorded price was that high."), text(page, "#startact")
    board_two = page.evaluate("[...document.querySelectorAll('#startboard .thnt')].map(e => parseInt(e.textContent))")
    assert board_two == grants, "the price view never moves a grant"
    act.locator('[data-start="size"]').click()
    expect(find("#startverdict")).to_have_text(SIZED)
    assert page.url == base + "#start?pick=plan&price=recorded&size=last"
    assert in_view(page, "#startverdict"), f"{tag}: the answer to the third step is on screen"
    assert page.evaluate("document.activeElement.dataset.start + '=' + document.activeElement.dataset.value") == "size=last", "the focus follows the step to the control that shows it"
    z = SIZING["contrasts"]["lastPriceVsEqual"]
    assert text(page, ".pooledline") == signed(z["diffGb"]) + " GB plan minus even split at recorded daily prices, pooled over the same 14 dates (140 boards)"
    assert "neg" not in (find(".pooledline b").get_attribute("class") or "")
    wide = axis(page)
    assert wide != scale and "0" in wide[1] and wide[1][0].startswith("−"), f"the third view has its own, wider scale with a zero and a negative side: {wide}"
    assert "wider scale in this view" in text(page, ".scap")
    rows = chart(page)
    marks = [r for r in rows if r["value"] is not None]
    assert len(marks) == 14 and all(r["kind"] == "ahead" and r["left"] >= -0.6 and r["right"] > 1 and r["value"].startswith("+") and r["ghost"] for r in marks), marks
    assert all(r["right"] <= r["width"] for r in marks), "every mark stays on the track"
    assert [r["value"] for r in marks] == [signed(d["lastPriceVsEqualGb"], 1) for d in SIZING["byDate"]], [r["value"] for r in marks]
    assert rows[3]["kind"] == "absent" and rows[3]["words"] == "left out of every view: no price for Mar 29", rows[3]
    assert text(page, ".slegend") == "Plan served more Even split served more Outline: same date, plan sized for $2"
    assert weight() == fixed_weight, "the follow-up is set in the same size and weight as the two results before it"
    # Its cost, what it assumed and what was not measured are on screen with it, not a click away.
    assert text(page, "#startcost") == "What it cost: this plan paid out 91% of its HNT. The even split paid out 58%. On an average board it gave a grant to 8.6 of the 20 sites.", text(page, "#startcost")
    limits = text(page, "#startlimits")
    assert "Not measured: day 21, so that step is switched off here." in limits and "No publication time has been verified." in limits and "One exploratory run, on dates that had already been studied." in limits, limits
    assert find("#startlimits a").get_attribute("href") == "findings.html#sizing"
    expect(find('[data-start="day"][data-value="21"]')).to_be_disabled()
    assert find('[data-start="price"][data-value="recorded"]').get_attribute("aria-pressed") == "true" and find('[data-start="size"][data-value="last"]').get_attribute("aria-pressed") == "true"
    # The teaching board is sized again at its own last known price: still 100 whole HNT, on fewer sites.
    sized = page.evaluate("[...document.querySelectorAll('#startboard .thnt')].map(e => parseInt(e.textContent))")
    assert len(sized) == 20 and sum(sized) == 100 and sized != grants and sum(1 for g in sized if g) < sum(1 for g in grants if g), sized
    assert "Plan, sized for a $0.60 token: the recorded price on Sep 5, two days before these 14 days." in text(page, "#startboard")
    assert "left out of every column" in text(page, "#starttable").lower()
    assert "Plan sized for the last known price, at recorded prices" in text(page, "#starttable thead")
    assert signed(z["diffGb"], 2) in text(page, "#starttable")
    no_overflow(page, w, "sized for the last known price")
    if phone:
        touch_targets(page, w, "sized for the last known price")
    find("#starthead").scroll_into_view_if_needed()
    shot(page, f"05-sized-last-{tag}")
    shot(page, f"05-sized-last-full-{tag}", True)
    # Back to the plan sized for $2: the second view again, on the scale it had.
    find('[data-start="size"][data-value="two"]').click()
    expect(find("#startverdict")).to_have_text(RECORDED)
    assert page.url == base + "#start?pick=plan&price=recorded" and axis(page) == scale
    assert page.evaluate("[...document.querySelectorAll('#startboard .thnt')].map(e => parseInt(e.textContent))") == grants

    # Day 21: a labelled subset of seven windows, at the fixed price.
    find('[data-start="day"][data-value="21"]').click()
    expect(find("#startverdict")).to_have_text(LATE)
    assert page.url == base + "#start?pick=plan&price=recorded&day=21"
    expect(find("#starttable table").first).to_be_visible()          # the open table stays open
    subset = text(page, "#startsubset")
    assert subset.startswith("A subset. 7 of the 14 dates: windows that do not overlap when each is followed for 21 days."), subset
    assert "no day-21 figures at recorded prices" in subset and "fixed $2" in subset, subset
    expect(find('[data-start="price"][data-value="recorded"]')).to_be_disabled()
    assert find('[data-start="price"][data-value="fixed"]').get_attribute("aria-pressed") == "true"
    assert text(page, ".pooledline") == signed(TOTALS["cleanDay21"]["netDiffGb"]) + " GB plan minus even split over 21 days, pooled over 7 dates (70 boards) at a fixed $2 token"
    rows = chart(page)
    assert [r["kind"] for r in rows].count("ahead") == 7 and [r["kind"] for r in rows].count("outside") == 7 and rows[3]["kind"] == "absent"
    assert all(r["words"] == "not in this subset" for r in rows if r["kind"] == "outside") and not any(r["ghost"] for r in rows)
    late = [" ".join(t.split()) for t in find("#startlate .srow").all_inner_texts()]
    k = TOTALS["cleanDay21"]
    assert late == [f"Days 1 to 14 grants paid {signed(k['fundedDiffGb'])} GB", f"Days 15 to 21 grants stopped {signed(k['weekThreeDiffGb'])} GB", f"All 21 days net {signed(k['netDiffGb'])} GB"], late
    assert text(page, "#startlate h3") == "The same 7 dates, added up"
    assert "Sites still open, out of 20 per board (mean of 70 boards)." in text(page, "#startlate")
    no_overflow(page, w, "day 21")
    if phone:
        touch_targets(page, w, "day 21")
    shot(page, f"05-day-21-{tag}")
    shot(page, f"05-day-21-full-{tag}", True)
    find("#startlate").scroll_into_view_if_needed()
    shot(page, f"05-day-21-added-up-{tag}")
    day21 = text(page, "main")

    # Back to day 14: the recorded-price view the link kept.
    find('[data-start="day"][data-value="14"]').click()
    expect(find("#startverdict")).to_have_text(RECORDED)
    expect(find("#startlate")).to_have_count(0)

    # The ledger: one site, 14 mornings, from Signal.runSite.
    want = page.evaluate("""(async () => { const e = await (await fetch('evidence.json')).json(), T = SignalStart, w = T.world(data, e, T.facts(e)), L = w.ledger;
        const again = Signal.runSite(data.rounds.find(b => b.name === L.board).sites[w.site].bytes.slice(0, 14), L.grant * 1e8, e.comparison.design.dailyCostUsd, L.prices, false);
        return {name: L.name, board: L.board, closed: L.run.closed, same: JSON.stringify(again) === JSON.stringify(L.run), rows: L.run.ledger.map(r => [r.start, r.grant, r.ready, r.end, r.open]), invented: L.invented}; })()""")
    assert want["same"] and not want["invented"] and want["closed"] is not None, want
    expect(find("#ledgerhead")).to_have_text(f"Why {want['name']} missed a morning payment")
    expect(find("#startledger tbody tr")).to_have_count(want["closed"] + 2)
    kinds = page.evaluate("[...document.querySelectorAll('#startledger tbody tr')].map(r => r.className)")
    assert kinds == [""] * want["closed"] + ["missed", "unpaid"], kinds
    usd = lambda v: ("−" if v < 0 else "") + f"${abs(v):,.2f}"
    lines = [" ".join(t.split()) for t in find("#startledger tbody tr").all_inner_texts()]
    for n, (start, grant, ready, end, opened) in enumerate(want["rows"]):
        assert usd(start) in lines[n] and "+" + usd(grant) in lines[n], lines[n]
        assert (usd(ready) in lines[n] and usd(end) in lines[n] and "covers it" in lines[n]) if opened else "Could not pay." in lines[n], lines[n]
    missed = text(page, "#startmissed")
    assert "Could not pay." in missed and "short of the $1.25 cost. The site closes." in missed, missed
    assert f"Closed. {13 - want['closed']} instalments not paid." in lines[want["closed"] + 1], lines[-1]
    marked = page.evaluate("(() => { const s = getComputedStyle(document.querySelector('#startmissed')); return [s.backgroundColor, getComputedStyle(document.querySelector('#startledger tbody tr')).backgroundColor]; })()")
    assert marked[0] != marked[1], "the missed morning is marked in colour as well as in words"
    find("#startledger").scroll_into_view_if_needed()
    no_overflow(page, w, "ledger")
    shot(page, f"06-ledger-{tag}")
    find("#startmissed").scroll_into_view_if_needed()
    shot(page, f"06-ledger-missed-morning-{tag}")

    # Measured, modeled, not concluded: one click away from the result and from the ledger.
    for where in ("#startresult", "#startledger"):
        find(where + ' [data-start="measured"]').click()
        expect(find("#sheet")).to_be_visible()
        sheet = text(page, "#sheet")
        assert "MEASURED Daily traffic" in sheet and "MODELED The grants" in sheet and "CANNOT BE CONCLUDED" in sheet and "No real grant was paid." in sheet, sheet
        for limit in EVIDENCE["limits"]:
            assert limit in sheet, limit
        no_overflow(page, w, "notes sheet")
        if where == "#startresult":
            if phone:
                touch_targets(page, w, "notes sheet")
            shot(page, f"07-measured-modeled-{tag}")
        page.keyboard.press("Escape")
        expect(find("#sheet")).to_be_hidden()

    # The way on, and the way back.
    assert page.evaluate("[...document.querySelectorAll('#startnext li a')].map(a => a.getAttribute('href'))") == ["#draft", "#lab", "findings.html"]
    find("#startnext").scroll_into_view_if_needed()
    shot(page, f"08-where-next-{tag}")
    find('#startnext a[href="#draft"]').click()
    expect(find("#board .pick[data-id]")).to_have_count(20)
    assert page.title() == "Deflate · Hotspot forecast"
    nav(page, w, "#draft", "Challenge")
    assert text(page, "#status") == STATUS
    no_overflow(page, w, "Challenge")
    find('header nav a[href="#lab"]').click()
    expect(find('header nav a[href="#lab"]')).to_have_attribute("aria-current", "page")
    expect(find("main h1").first).to_be_visible()
    nav(page, w, "#lab", "Funding lab")
    no_overflow(page, w, "Funding lab")
    find('header nav a[href="#learn"]').click()
    expect(find('header nav a[href="#learn"]')).to_have_attribute("aria-current", "page")
    expect(find("main h1").first).to_be_visible()
    nav(page, w, "#learn", "Workshop")
    find('header nav a[href="#geo"]').click()
    expect(find('header nav a[href="#geo"]')).to_have_attribute("aria-current", "page")
    expect(find("main h1, main h2").first).to_be_visible()
    nav(page, w, "#geo", "Regions")
    if find("#plainstate").count():                                   # the shell's own state. The geography module's layout is checked by its own tests.
        no_overflow(page, w, "Regions, plain state")
    shot(page, f"09-regions-as-built-{tag}")
    find('header nav a[href="#start"]').click()
    expect(find('header nav a[href="#start"]')).to_have_attribute("aria-current", "page")
    expect(find("#starthead")).to_be_visible()
    expect(find("#startverdict")).to_have_text("Choose one. Then see 14 past dates fill in.")     # a plain #start link starts over
    find("header .brand").click()
    expect(find("#starthead")).to_be_visible()

    # The other choice: the same numbers, other words.
    find('.choice[data-value="even"]').click()
    find('[data-start="price"][data-value="recorded"]').click()
    expect(find("#startverdict")).to_have_text("At recorded daily prices, your even split is ahead of the plan on 13 of 14 dates.")
    even_rows = chart(page)
    find('.choice[data-value="plan"]').click()
    assert [(r["value"], r["left"], r["right"]) for r in chart(page)] == [(r["value"], r["left"], r["right"]) for r in even_rows], "the choice moves no mark"
    shot(page, f"10-even-recorded-{tag}")

    # A link to no screen says so and gives the way back.
    page.goto(base + "#nowhere/at?all=1")
    expect(find("#plainstate h1")).to_have_text("That link does not match a screen")
    nav(page, w, None, "no such screen")
    no_overflow(page, w, "no such screen")
    if phone:
        touch_targets(page, w, "no such screen")
    shot(page, f"11-no-such-screen-{tag}")
    find('#plainstate a[href="#start"]').click()
    expect(find("#starthead")).to_be_visible()

    # Start kept nothing in the browser.
    assert storage(page) == [[], []], storage(page)
    assert not errors, errors
    context.close()
    print(f"Passed Start {w}×{h}")
    return day21


def keyboard(browser, base):
    """The whole first minute with the keyboard alone, with ordinary motion."""
    errors = []
    context = browser.new_context(viewport={"width": 1280, "height": 800})
    page = context.new_page()
    page.set_default_timeout(5000)
    watch(page, errors)
    find = page.locator
    page.goto(base)
    expect(find("#starthead")).to_be_visible()

    def tab_to(selector, limit=60, back=False):
        for _ in range(limit):
            page.keyboard.press("Shift+Tab" if back else "Tab")
            if page.evaluate("s => document.activeElement && document.activeElement.matches(s)", selector):
                ring = page.evaluate("(() => { const s = getComputedStyle(document.activeElement); return [s.outlineStyle, parseFloat(s.outlineWidth)]; })()")
                assert ring[0] != "none" and ring[1] >= 2, f"no visible focus ring on {selector}: {ring}"
                return
        raise AssertionError(f"Tab never reached {selector}")

    focused = lambda: page.evaluate("document.activeElement.dataset.start + '=' + document.activeElement.dataset.value")
    tab_to('.choice[data-value="plan"]')
    shot(page, "20-keyboard-focus-1280x800")
    page.keyboard.press("Enter")
    expect(find("#startverdict")).to_have_text(FIXED)
    assert focused() == "pick=plan", "focus stays on the control that was used"
    # Bars move, they do not jump: ordinary motion has a transition.
    assert page.evaluate("getComputedStyle(document.querySelector('#startchart .sbar')).transitionDuration") != "0s"
    tab_to('[data-start="price"][data-value="recorded"]')
    page.keyboard.press("Space")
    expect(find("#startverdict")).to_have_text(RECORDED)
    assert focused() == "price=recorded"
    assert page.url == base + "#start?pick=plan&price=recorded"
    page.wait_for_timeout(600)
    shot(page, "21-keyboard-recorded-1280x800")
    tab_to('[data-start="day"][data-value="21"]')
    page.keyboard.press("Enter")
    expect(find("#startverdict")).to_have_text(LATE)
    assert focused() == "day=21"
    tab_to("#starttable summary")
    page.keyboard.press("Enter")
    expect(find("#starttable table").first).to_be_visible()
    tab_to("#starttable .scroll")                                    # a wide table can be scrolled from the keyboard
    tab_to('[data-start="day"][data-value="14"]', back=True)
    page.keyboard.press("Enter")
    expect(find("#startverdict")).to_have_text(RECORDED)
    tab_to('#startledger [data-start="measured"]')
    page.keyboard.press("Enter")
    expect(find("#sheet")).to_be_visible()
    page.keyboard.press("Escape")
    expect(find("#sheet")).to_be_hidden()
    assert page.evaluate("document.activeElement.matches('#startledger [data-start=\"measured\"]')"), "focus returns to the control that opened the sheet"
    tab_to("#startledger .scroll")
    tab_to('#startnext a[href="#lab"]')
    tab_to('#startnext a[href="findings.html"]')
    tab_to('#startnext a[href="#draft"]', back=True)
    page.keyboard.press("Enter")
    expect(find("#board .pick[data-id]")).to_have_count(20)
    # The reset can be reached, read and declined by keyboard.
    tab_to('footer [data-action="wipe"]', limit=200)
    page.keyboard.press("Enter")
    expect(find("#sheet")).to_be_visible()
    assert "There is nothing to reset." in text(page, "#sheet")
    page.keyboard.press("Escape")
    expect(find("#sheet")).to_be_hidden()
    assert storage(page) == [[], []]
    assert not errors, errors
    context.close()

    # Reduced motion: nothing animates and nothing scrolls smoothly.
    calm = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce")
    page = calm.new_page()
    page.goto(base + "#start?pick=plan")
    expect(page.locator("#startverdict")).to_have_text(FIXED)
    moving = page.evaluate("[...document.querySelectorAll('#start *')].filter(e => { const s = getComputedStyle(e); return s.transitionDuration.split(',').some(d => parseFloat(d) > 0) || s.animationName !== 'none'; }).length")
    assert moving == 0, f"{moving} elements still animate with reduced motion"
    calm.close()
    print("Passed keyboard-only run, focus and motion")


def links(browser, base, by_clicks):
    """Deep links, reload, a bad link, and 200% zoom."""
    errors = []
    context = browser.new_context(viewport={"width": 1280, "height": 800}, reduced_motion="reduce")
    page = context.new_page()
    page.set_default_timeout(5000)
    watch(page, errors)
    find = page.locator

    # A deep link gives the view that clicks gave, and a reload gives it again.
    page.goto(base + "#start?pick=plan&price=recorded&day=21")
    expect(find("#startverdict")).to_have_text(LATE)
    expect(find("#startlate")).to_be_visible()
    first = text(page, "main")
    page.reload()
    expect(find("#startverdict")).to_have_text(LATE)
    assert text(page, "main") == first, "a reload changed the view"
    cut = "Show the dates as a table"
    assert cut in first and first.split(cut)[0] == by_clicks.split(cut)[0], "the link and the clicks disagree"
    assert page.url == base + "#start?pick=plan&price=recorded&day=21"
    for query, verdict in [("pick=plan", FIXED), ("pick=plan&price=recorded", RECORDED), ("day=21&pick=plan", LATE), ("price=recorded&pick=plan&day=14", RECORDED),
                           ("pick=even", "At a fixed $2 token, your even split is ahead of the plan on 0 of 14 dates."), ("price=recorded&day=21", "Choose one. Then see 14 past dates fill in.")]:
        page.goto(base + "#start?" + query)
        page.reload()
        expect(find("#startverdict")).to_have_text(verdict)
        expect(find("#startwarn")).to_have_count(0)
    # The third step by link: the view the clicks gave. Asked for at day 21 or at the fixed price, it lands on a measured view and says which.
    page.goto(base + "#start?pick=plan&price=recorded&size=last")
    page.reload()
    expect(find("#startverdict")).to_have_text(SIZED)
    expect(find("#startwarn")).to_have_count(0)
    page.goto(base + "#start?pick=plan&size=last")
    page.reload()
    expect(find("#startverdict")).to_have_text(SIZED)
    assert "This plan was measured at recorded prices only, so this view uses them." in text(page, "#startnotes")
    page.goto(base + "#start?pick=plan&price=recorded&size=last&day=21")
    page.reload()
    expect(find("#startverdict")).to_have_text(LATE)
    assert "There are no day-21 figures for the plan sized for the last known price" in text(page, "#startnotes")
    expect(find('[data-start="size"][data-value="last"]')).to_be_disabled()
    page.goto(base + "#start?pick=even&price=recorded&size=last")
    page.reload()
    expect(find("#startverdict")).to_have_text("Against the plan sized for the last known price, your even split is ahead on 0 of 14 dates.")
    page.goto(base + "#start?pick=plan&size=newest")
    page.reload()
    expect(find("#startverdict")).to_have_text(FIXED)
    expect(find("#startwarn")).to_contain_text("size")
    # Older links still open what they opened.
    for hash_, title in [("#draft", "Deflate · Hotspot forecast"), ("#learn", "Deflate · Workshop"), ("#after", "Deflate · After day 14"), ("#draft?x=1", "Deflate · Hotspot forecast")]:
        page.goto(base + hash_)
        page.reload()
        expect(find("main h1, main h2").first).to_be_visible()
        assert page.title() == title, (hash_, page.title())
    page.goto(base + "#lab")
    page.reload()
    expect(find("main h1").first).to_be_visible()
    assert page.evaluate("page") == "lab" and page.url == base + "#lab"
    page.goto(base + "#lab/flex")                                      # still shut before a funding submission
    page.reload()
    expect(find("main h1").first).to_be_visible()
    assert page.url == base + "#lab"

    # A bad value falls back to the default with one visible line. Unknown keys are ignored.
    page.goto(base + "#start?pick=plan&price=banana&utm_source=x&day=21")
    page.reload()
    expect(find("#startverdict")).to_have_text(LATE)
    warn = find("#startwarn")
    expect(warn).to_be_visible()
    assert "price" in warn.inner_text() and "banana" not in text(page, "body") and "utm" not in text(page, "main"), warn.inner_text()
    lines = page.evaluate("(() => { const p = document.querySelector('#startwarn'); return Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight)); })()")
    assert lines <= 2, f"the note is {lines} lines at 1280px"
    shot(page, "30-bad-link-1280x800")
    find('[data-start="day"][data-value="14"]').click()
    expect(find("#startverdict")).to_have_text(FIXED)
    expect(warn).to_have_count(0)
    assert page.url == base + "#start?pick=plan"
    for query in ["pick=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E", "pick=plan&pick=even", "day=21.5&price=&pick", "pick=plan&day=9999999999999999999999", "=&&&?&#", "pick=plan&price=recorded&price=recorded"]:
        page.goto(base + "#start?" + query)
        page.reload()
        expect(find("#starthead")).to_be_visible()
        assert find("#startwarn").count() <= 1 and page.evaluate("document.querySelectorAll('#start img, #start script').length") == 0
    small = browser.new_context(viewport={"width": 320, "height": 680}, reduced_motion="reduce", is_mobile=True, has_touch=True)
    sp = small.new_page()
    sp.goto(base + "#start?pick=nobody&price=recorded&day=3")
    expect(sp.locator("#startwarn")).to_be_visible()
    expect(sp.locator("#startverdict")).to_have_text("Choose one. Then see 14 past dates fill in.")
    no_overflow(sp, 320, "bad link on a phone")
    shot(sp, "30-bad-link-320x680")
    small.close()
    assert storage(page) == [[], []]
    assert not errors, errors
    context.close()

    # 200% zoom on a 1280 by 800 window is a 640 by 400 layout.
    zoom = browser.new_context(viewport={"width": 640, "height": 400}, device_scale_factor=2, reduced_motion="reduce")
    z = zoom.new_page()
    zerrors = []
    watch(z, zerrors)
    z.goto(base)
    expect(z.locator("#starthead")).to_be_visible()
    nav(z, 640, "#start", "200% zoom")
    no_overflow(z, 640, "200% zoom, first screen")
    shot(z, "31-zoom-200-first-screen-640x400")
    for query in ["pick=plan", "pick=plan&price=recorded", "pick=plan&day=21"]:
        z.goto(base + "#start?" + query)
        expect(z.locator("#startledger")).to_be_visible()
        z.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
        no_overflow(z, 640, "200% zoom, " + query)
    shot(z, "31-zoom-200-day-21-640x400", True)
    z.locator('[data-start="measured"]').first.click()
    expect(z.locator("#sheet")).to_be_visible()
    no_overflow(z, 640, "200% zoom, notes sheet")
    z.keyboard.press("Escape")
    for hash_ in ["#draft", "#lab", "#learn", "#geo", "#nowhere"]:
        z.goto(base + hash_)
        expect(z.locator("main h1, main h2").first).to_be_visible()
        nav(z, 640, hash_ if hash_ != "#nowhere" else None, "200% zoom " + hash_)
    assert not zerrors, zerrors
    zoom.close()
    print("Passed deep links, reload, bad links and 200% zoom")


def failures(browser, base):
    """The evidence file missing, stale or unreadable. Regions with a module, without one, and with one that fails."""
    stale = dict(EVIDENCE, schema="deflate-evidence-0")
    wrong = json.loads(json.dumps(EVIDENCE))
    wrong["comparison"]["totals"]["matchedRecorded"]["diffGb"] += 100
    cases = {"missing": dict(status=404, body="missing"), "unreadable": dict(status=200, content_type="application/json", body="{not json"),
             "wrong version": dict(status=200, content_type="application/json", body=json.dumps(stale)),
             "disagrees with itself": dict(status=200, content_type="application/json", body=json.dumps(wrong))}
    says = {"missing": "did not load", "unreadable": "could not be read", "wrong version": "is not the version this screen reads", "disagrees with itself": "does not agree with itself"}
    for kind, reply in cases.items():
        for w, h in ((1280, 800), (390, 844)):
            errors = []
            context = browser.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce", is_mobile=w < 700, has_touch=w < 700)
            page = context.new_page()
            page.set_default_timeout(5000)
            watch(page, errors)
            page.route("**/evidence.json", answer(**reply))
            page.goto(base)
            find = page.locator
            expect(find("#startdown h1")).to_have_text("The first minute is not available in this build")
            down = text(page, "#startdown")
            assert says[kind] in down and "Everything else still works." in down, down
            assert not any(c.isdigit() for c in text(page, "#start")), "no figure is shown without the evidence file"
            assert text(page, "#status") == "Historical replay. Not live data. Teaching rounds: Sep 7 to 27, 2026 Development aggregates: not available in this build"
            nav(page, w, "#start", "Start without evidence")
            no_overflow(page, w, "Start without evidence")
            if w < 700:
                touch_targets(page, w, "Start without evidence")
            shot(page, f"40-evidence-{kind.replace(' ', '-')}-{w}x{h}")
            # Every other screen still works.
            find('#startnext a[href="#draft"]').click()
            expect(find("#board .pick[data-id]")).to_have_count(20)
            find("#board .pick[data-id]").first.click()
            expect(find('#board .pick[aria-pressed="true"]')).to_have_count(1)
            for href in ("#lab", "#learn", "#geo"):
                find(f'header nav a[href="{href}"]').click()
                expect(find(f'header nav a[href="{href}"]')).to_have_attribute("aria-current", "page")
                expect(find("main h1, main h2").first).to_be_visible()
            page.goto(base + "#after")
            expect(find("main h1, main h2").first).to_be_visible()
            unexpected = [e for e in errors if not ("404" in e and kind == "missing")]
            assert not unexpected, unexpected
            context.close()

    # Regions.
    real = (DIST / "geoview.js").read_text() if (DIST / "geoview.js").exists() else ""
    stub = "window.SignalGeo = {title: 'Regions stub', render(main) { main.innerHTML = '<section class=\"panel\"><h1 id=\"geostub\">Stub regions</h1></section>'; }};"
    broken = "window.SignalGeo = {title: 'Regions', render() { throw new Error('stub failure'); }};"
    for kind, body in (("as built", None), ("stub module", stub), ("no module", "/* nothing */"), ("missing file", 404), ("failing module", broken)):
        errors = []
        context = browser.new_context(viewport={"width": 1280, "height": 800}, reduced_motion="reduce")
        page = context.new_page()
        page.set_default_timeout(5000)
        watch(page, errors)
        if body == 404:
            page.route("**/geoview.js", lambda route: route.fulfill(status=404, body="missing"))
        elif body is not None:
            page.route("**/geoview.js", answer(status=200, content_type="text/javascript", body=body))
        page.goto(base + "#geo")
        find = page.locator
        expect(find("main h1, main h2").first).to_be_visible()
        present = page.evaluate("!!(window.SignalGeo && typeof window.SignalGeo.render === 'function')")
        nav(page, 1280, "#geo", "Regions, " + kind)
        if kind == "as built":
            assert present == ("SignalGeo" in real), "the module on disk and the page disagree"
        if kind == "stub module":
            expect(find("#geostub")).to_have_text("Stub regions")
            assert page.title() == "Deflate · Regions stub"
        elif kind == "failing module":
            expect(find("#plainstate h1")).to_have_text("Regions could not be shown")
        elif not present:
            expect(find("#plainstate h1")).to_have_text("Regions is not available in this build")
            assert page.title() == "Deflate · Regions"
            find('#plainstate a[href="#draft"]').click()
            expect(find("#board .pick[data-id]")).to_have_count(20)
            page.go_back()
            expect(find("#plainstate h1")).to_be_visible()
            shot(page, f"41-regions-{kind.replace(' ', '-')}-1280x800")
        else:
            assert find("#plainstate").count() == 0 and len(text(page, "main")) > 40, "the geography module drew the screen"
            shot(page, "41-regions-as-built-1280x800")
        if kind != "as built":
            no_overflow(page, 1280, "Regions, " + kind)
        find('header nav a[href="#start"]').click()
        expect(find('header nav a[href="#start"]')).to_have_attribute("aria-current", "page")
        expect(find("#starthead")).to_be_visible()
        unexpected = [e for e in errors if not (kind == "missing file" and "404" in e) and not (kind == "failing module" and "stub failure" in e)]
        assert not unexpected, (kind, unexpected)
        context.close()
    print("Passed evidence unavailable states and Regions with and without its module")


def saves(browser, base):
    """Older saves stay byte for byte. Which screen opens first. The reset."""
    errors = []
    context = browser.new_context(viewport={"width": 1280, "height": 800}, reduced_motion="reduce")
    page = context.new_page()
    page.set_default_timeout(5000)
    watch(page, errors)
    find = page.locator

    # A fresh profile opens Start. Looking at Start, and at every other screen, saves nothing.
    page.goto(base)
    expect(find("#starthead")).to_be_visible()
    assert page.url == base, "the empty address is left as it was"
    for hash_ in ("#draft", "#lab", "#learn", "#after", "#geo", "#nowhere", "#start?pick=plan&day=21"):
        page.goto(base + hash_)
        expect(find("main h1, main h2").first).to_be_visible()
    assert storage(page) == [[], []], "visiting screens wrote to storage"

    # Make real progress in the Challenge and the Funding lab, the way a player does.
    page.goto(base + "#draft")
    for n in range(5):
        find("#board .pick[data-id]").nth(n).click()
    expect(find('#board .pick[aria-pressed="true"]')).to_have_count(5)
    game = page.evaluate("k => localStorage.getItem(k)", KEY)
    assert game and json.loads(game)["0"]["chosen"], game
    # Add what an older browser may hold: a save from another dataset, and things that are not Deflate's.
    planted = {"signal-2025-01-v0": '{"0":{"chosen":["a","b"],"locked":true},"last":0}', "signal": "an old value", "signalish-other-app": "{\"keep\":1}",
               "theme": "dark", "signal-start-old": "left by nobody"}
    page.evaluate("p => Object.entries(p).forEach(([k, v]) => localStorage.setItem(k, v))", planted)
    before = storage(page)

    # A saved profile with an empty address opens what it opened before: the Challenge.
    page.goto(base)
    page.reload()
    expect(find("#board .pick[data-id]")).to_have_count(20)
    expect(find('#board .pick[aria-pressed="true"]')).to_have_count(5)
    assert page.title() == "Deflate · Hotspot forecast" and page.url == base
    nav(page, 1280, "#draft", "saved profile")
    assert storage(page) == before, "opening the app rewrote a save"

    # Visit Start and use everything on it. Every stored byte is as it was.
    find('header nav a[href="#start"]').click()
    expect(find('header nav a[href="#start"]')).to_have_attribute("aria-current", "page")
    expect(find("#starthead")).to_be_visible()
    find('.choice[data-value="plan"]').click()
    find('[data-start="price"][data-value="recorded"]').click()
    find('[data-start="day"][data-value="21"]').click()
    find("#starttable summary").click()
    find('[data-start="measured"]').first.click()
    page.keyboard.press("Escape")
    find('[data-start="day"][data-value="14"]').click()
    find('.choice[data-value="even"]').click()
    find('[data-start="copy"]').click()
    page.wait_for_timeout(100)
    if find("#sheet").is_visible():
        page.keyboard.press("Escape")
    page.reload()
    expect(find("#startverdict")).to_be_visible()
    assert storage(page) == before, "Start changed browser storage"
    assert [k for k, _ in before[0] if k.startswith("signal-start-")] == ["signal-start-old"], "Start made no key of its own"

    # The reset asks first. "Keep it" keeps everything.
    find('footer [data-action="wipe"]').click()
    expect(find("#sheet")).to_be_visible()
    sheet = text(page, "#sheet")
    assert "Reset my progress?" in sheet and "It cannot be undone." in sheet and "Nothing else this browser has stored is touched." in sheet, sheet
    shot(page, "50-reset-confirm-1280x800")
    find('#sheet [data-action="close"]').last.click()
    expect(find("#sheet")).to_be_hidden()
    assert storage(page) == before, "declining the reset changed storage"
    page.keyboard.press("Escape")
    assert storage(page) == before

    # Confirmed: Deflate's progress is blank, and nothing that is not Deflate's own was touched.
    find('footer [data-action="wipe"]').click()
    find('#sheet [data-action="wipeok"]').click()
    expect(find("#sheet")).to_be_hidden()
    after = dict(storage(page)[0])
    for key, value in planted.items():
        assert after.get(key) == value, f"the reset touched {key}"
    assert set(after) - set(planted) <= {KEY, FLEX, "signal-lab-" + str(ROUNDS["version"])}, f"the reset made a new key: {sorted(after)}"   # the lab empties its own key and leaves it
    assert page.evaluate("hasProgress()") is False
    assert page.evaluate("data.rounds.map((b, n) => { const r = SignalFunding.restore(saved()[n], b); return r.chosen.length + (r.locked ? 1 : 0); })") == [0] * len(ROUNDS["rounds"])
    assert page.evaluate("Object.keys(savedFlex()).length") == 0
    assert storage(page)[1] == []
    # With nothing saved any more, an empty address opens Start again, and the Challenge is a clean board.
    page.goto(base)
    page.reload()
    expect(find("#starthead")).to_be_visible()
    page.goto(base + "#draft")
    expect(find("#board .pick[data-id]")).to_have_count(20)
    expect(find('#board .pick[aria-pressed="true"]')).to_have_count(0)
    find("#board .pick[data-id]").first.click()                        # and the game still saves afterwards
    expect(find('#board .pick[aria-pressed="true"]')).to_have_count(1)
    assert len(json.loads(page.evaluate("k => localStorage.getItem(k)", KEY))["0"]["chosen"]) == 1
    assert not errors, errors
    context.close()

    # A locked forecast with funding is progress too, and the reset clears it on every board.
    errors = []
    context = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce", is_mobile=True, has_touch=True)
    page = context.new_page()
    page.set_default_timeout(5000)
    watch(page, errors)
    find = page.locator
    page.goto(base + "#draft")
    expect(find("#board .pick[data-id]")).to_have_count(20)
    page.evaluate("""() => { data.rounds.forEach((b, n) => { if (n % 2) return; switchRound(n); chosen = b.sites.slice(0, 5).map(s => s.id); locked = true; save(); }); switchRound(0); }""")
    page.evaluate("localStorage.setItem('unrelated', 'stays')")
    page.goto(base)
    page.reload()
    expect(find("#board .pick[data-id]")).to_have_count(20)
    assert page.evaluate("hasProgress()") is True
    find('footer [data-action="wipe"]').scroll_into_view_if_needed()
    find('footer [data-action="wipe"]').click()
    expect(find("#sheet")).to_be_visible()
    touch_targets(page, 390, "reset sheet")
    no_overflow(page, 390, "reset sheet")
    shot(page, "50-reset-confirm-390x844")
    find('#sheet [data-action="wipeok"]').click()
    expect(find("#sheet")).to_be_hidden()
    assert page.evaluate("hasProgress()") is False and page.evaluate("localStorage.getItem('unrelated')") == "stays"
    page.reload()
    expect(find("#starthead")).to_be_visible()
    assert not errors, errors
    context.close()
    print("Passed saves untouched, first screen by profile, and the reset")


def hidden_week(browser, base):
    """Scramble days 15 to 21 of every teaching board. Start must not change by one character."""
    def read(scramble):
        context = browser.new_context(viewport={"width": 1280, "height": 800}, reduced_motion="reduce")
        page = context.new_page()
        page.set_default_timeout(5000)
        errors = []
        watch(page, errors)
        if scramble:
            rng = random.Random(15)
            data = json.loads(json.dumps(ROUNDS))
            for board in data["rounds"]:
                for site in board["sites"]:
                    site["bytes"][14:] = [rng.randrange(0, 9 * 10 ** 11) for _ in site["bytes"][14:]]
            page.route("**/rounds.json", lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(data)))
        seen = {}
        for query in ("", "pick=plan", "pick=plan&price=recorded", "pick=even&day=21"):
            page.goto(base + "#start?" + query)
            page.reload()
            expect(page.locator("#starthead")).to_be_visible()
            if query:
                expect(page.locator("#startledger")).to_be_visible()
            seen[query] = page.locator("main").inner_html()
        seen["hidden"] = page.evaluate("JSON.stringify(data.rounds.map(b => b.sites.map(s => s.bytes.slice(14))))")
        assert not errors, errors
        context.close()
        return seen
    real, shuffled = read(False), read(True)
    assert real.pop("hidden") != shuffled.pop("hidden"), "the scramble should have changed the hidden week"
    for query in real:
        assert real[query] == shuffled[query], f"Start changed when only days 15 to 21 changed ({query or 'first screen'})"
    print("Passed hidden-week check")


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(DIST))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        base = "http://127.0.0.1:%d/" % server.server_port
        try:
            only = [tuple(int(n) for n in a.split("x")) for a in sys.argv[1:]]
            by_clicks = None
            for width, height in only or SIZES:
                seen = check(browser, base, width, height)
                if (width, height) == (1280, 800):
                    by_clicks = seen
            if not only:
                keyboard(browser, base)
                links(browser, base, by_clicks)
                failures(browser, base)
                saves(browser, base)
                hidden_week(browser, base)
        finally:
            browser.close()
            server.shutdown()
