"""Check the Funding lab in a throwaway browser on loopback.

    CHROMIUM_PATH=<chrome> python tests/lab_smoke.py

Serves dist/ on 127.0.0.1 on a free port and opens index.html#lab directly, at
five sizes. Every page gets a new, empty browser profile that this script
starts itself, so it can never see or change a real saved game. The saved game
used below is invented here and written into that empty profile.

It covers: allocating 100 HNT with the keyboard alone, the four plans against
the engine, the replay price leaving every grant where it was, re-planning as
its own confirmed and undoable step, a request that cannot be met, the ledger,
recorded prices that are missing, share links good and bad, an older challenge
save that must come through byte for byte, hidden days that must not leak,
console errors and horizontal overflow.

Set SHOTS to a folder outside the repository to keep screenshots.
"""
import json
import os
import sys
from datetime import date, timedelta
from functools import partial
from pathlib import Path
from threading import Thread

sys.dont_write_bytecode = True
from browser_smoke import DIST, QuietHandler, ThreadingHTTPServer, expect, sync_playwright  # noqa: E402

SIZES = [(1440, 900), (1280, 800), (768, 850), (390, 844), (320, 680)]
SHOTS = os.getenv("SHOTS")
TITLE = "Share 100 HNT across 20 sites"
FROZEN = "Same grants. Only what each morning’s payment was worth has changed."
ROUNDS = json.loads((DIST / "rounds.json").read_text())
EVIDENCE = json.loads((DIST / "evidence.json").read_text())
VERSION = ROUNDS["version"]
CHALLENGE, FLEX, LAB = f"signal-{VERSION}", f"signal-flex-{VERSION}", f"signal-lab-{VERSION}"
HAND = [9, 0, 0, 1, 0, 0, 0, 12, 0, 0, 0, 4, 0, 0, 0, 8, 0, 0, 0, 3]  # an invented plan: 37 HNT on 6 sites

# An invented older save: a half-made forecast on board 1 and, on board 2, a
# locked forecast with a first funding attempt and a later one.
SEED = """() => {
  const F = SignalFunding, a = data.rounds[0], b = data.rounds[1];
  const ids = b.sites.slice(0, 5).map(s => s.id), later = [...ids.slice(1), b.sites[9].id];
  const first = F.submission(ids, F.defaults, {informed: false, n: 1});
  const last = F.submission(later, {cost: 1.25, price: 1, cut: false}, {informed: true, n: 2});
  localStorage.setItem('signal-' + data.version, JSON.stringify({
    0: {chosen: a.sites.slice(2, 5).map(s => s.id), locked: false, name: a.name},
    1: {chosen: ids, locked: true, name: b.name, funding: {...F.blank(), first, last, attempts: 2, seen: true, draft: later, scenario: {...last.set}}},
    last: 0}));
  localStorage.setItem('signal-flex-' + data.version, JSON.stringify({1: {note: 'an invented older flexible plan'}}));
}"""


class Lab:
    """One page at one size in its own empty profile."""

    def __init__(self, browser, base, width, height, routes=None, allow=()):
        self.width, self.height, self.phone, self.base = width, height, width < 700, base
        self.context = browser.new_context(viewport={"width": width, "height": height}, is_mobile=self.phone,
                                           has_touch=self.phone, reduced_motion="reduce")
        for pattern, handler in (routes or {}).items():
            self.context.route(pattern, handler)
        self.page = self.context.new_page()
        self.page.set_default_timeout(15000)
        self.errors, self.allow = [], allow
        self.page.on("pageerror", lambda err: self.errors.append("page error: " + str(err)))
        self.page.on("console", lambda m: self.errors.append("console: " + m.text) if m.type == "error" else None)
        self.find = self.page.locator

    def js(self, code, arg=None):
        return self.page.evaluate(code, arg)

    def open(self, hash_="#lab"):
        self.page.goto(self.base + "index.html" + hash_)
        self.find("#labrows .labrow").first.wait_for()
        self.settled()

    def settled(self):
        """Recorded prices have either loaded or been refused."""
        self.page.wait_for_function("labRec && !labRec.loading")

    def clean(self):
        bad = [e for e in self.errors if not any(a in e for a in self.allow)]
        assert not bad, bad
        wide = self.js("Math.max(document.documentElement.scrollWidth, innerWidth)")
        assert wide <= self.width, f"Horizontal overflow at {self.width}px on {self.page.url}: {wide}px"

    def touch(self):
        """On a phone every visible control is at least 44 by 44 pixels."""
        if not self.phone:
            return
        small = self.js("""[...document.querySelectorAll('button,a,select,input,summary')].filter(e => {
            const scope = document.querySelector('dialog[open]');
            if (scope && !scope.contains(e)) return false;
            const box = (e.type === 'checkbox' ? e.closest('label') : e).getBoundingClientRect();
            return box.width && box.height && e.tabIndex >= 0 && !e.disabled && (box.width < 43.5 || box.height < 43.5);
        }).map(e => (e.dataset.action || e.id || e.tagName) + ' ' + e.innerText.slice(0, 20))""")
        assert not small, f"Touch targets under 44px at {self.width}px: {small}"

    def shot(self, name, full=False):
        if SHOTS:
            Path(SHOTS).mkdir(parents=True, exist_ok=True)
            self.page.screenshot(path=str(Path(SHOTS) / f"{name}-{self.width}x{self.height}.png"), full_page=full)

    def boxes(self):
        """The 20 grant boxes as the screen shows them."""
        return [int(v) for v in self.find(".labamt").evaluate_all("els => els.map(e => e.value)")]

    def plans(self):
        """Grants by site for all four plans, read from the table on screen."""
        self.js("document.querySelector('#labgrants').open = true")
        rows = self.find("#labgrants tbody tr:not(.labsum)").evaluate_all(
            "rows => rows.map(r => [...r.querySelectorAll('td')].map(td => td.textContent))")
        assert len(rows) == 20 and all(len(r) == 4 for r in rows), rows
        return [[int(r[k]) for r in rows] for k in range(4)]  # equal, yours, forecast, reference

    def left(self):
        left = int(self.find("#lableft b").inner_text())
        assert 0 <= left <= 100, left
        assert left == self.js("SignalLab.left(labState)") == 100 - sum(self.boxes())
        return left

    def figure(self, label):
        """One row of the figures table: the four cells as text."""
        row = self.find("#labmetrics tbody tr").filter(has_text=label).first
        return row.locator("td").evaluate_all("els => els.map(e => e.childNodes[e.childNodes.length - 1].textContent.trim())")

    def stores(self):
        return self.js("Object.fromEntries(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)]))")

    def tab_to_box(self, after=None):
        """Tab until a grant box has focus. With `after`, a different box from that one."""
        for _ in range(60):
            self.page.keyboard.press("Tab")
            at = self.js("document.activeElement.classList.contains('labamt') ? document.activeElement.dataset.id : null")
            if at and at != after:
                return at
        raise AssertionError("No grant box could be reached with the Tab key")

    def close(self):
        self.context.close()


# One plan's figures from the engine run straight on the page's own board, formatted as the screen formats them.
DIRECT = """([grants, price]) => { const sites = board.sites.map(s => s.bytes.slice(0, 14));
      const run = g => sites.map((b, i) => Signal.runSite(b, g[i] * 1e8, 1.25, price, false));
      const a = run(grants), z = run(grants.map(() => 0)), sum = Signal.sum;
      const fix = (v, n = 2) => v.toLocaleString('en-US', {minimumFractionDigits: n, maximumFractionDigits: n});
      let paid = sum(a.map(r => r.paidBones)) / 1e8;
      if (Math.abs(paid - Math.round(paid)) < 1e-9) paid = Math.round(paid);
      const extra = sum(a.map(r => r.served)) - sum(z.map(r => r.served));
      return {served: fix(sum(a.map(r => r.served)) / 1e9), extra: (extra > 0 ? '+' : '') + fix(extra / 1e9),
        paid: fix(paid, Number.isInteger(paid) ? 0 : 2), usd: '$' + fix(sum(a.map(r => sum(r.ledger.map(l => l.grant))))),
        days: String(sum(a.map(r => r.days))), open: String(a.filter(r => r.closed === null).length)}; }"""


def link_for(board, price, plan, ref=None):
    return f"#lab?board={board}&price={price}&plan=" + ",".join(map(str, plan)) + (f"&ref={ref}" if ref else "")


def keyboard_allocation(s):
    """All 100 HNT placed with the keyboard and nothing else."""
    s.open()
    expect(s.find("main h1")).to_have_text(TITLE)
    assert s.page.title() == "Deflate · Funding lab"
    expect(s.find("#labrows .labrow")).to_have_count(20)
    assert s.left() == 100
    # The thing being changed comes first: a grant box is on the first screen.
    top = s.js("document.querySelector('.labamt').getBoundingClientRect().bottom")
    assert top < s.height, f"The first grant box starts below the first screen at {s.width}px: {top}"
    # The picture comes before the figures.
    assert s.js("document.querySelector('#sim').compareDocumentPosition(document.querySelector('#labmetrics')) & 4")
    s.clean()
    s.touch()
    s.shot("01-empty")

    first = s.tab_to_box()
    s.page.keyboard.type("20")
    s.page.keyboard.press("Enter")
    assert s.left() == 80
    expect(s.find("#labnote")).to_contain_text("0 → 20 HNT. 80 of 100 HNT left.")
    done = [first]
    for amount in (20, 20, 17):
        done.append(s.tab_to_box(after=done[-1]))
        s.page.keyboard.type(str(amount))
        s.page.keyboard.press("Tab")  # leaving the box commits, exactly as Enter does
    assert s.left() == 23
    # Arrow keys step by one whole HNT.
    s.find(f'.labamt[data-id="{done[-1]}"]').focus()
    for _ in range(3):
        s.page.keyboard.press("ArrowUp")
    s.page.keyboard.press("ArrowDown")
    assert s.boxes()[3] == 19 and s.left() == 21
    fifth = s.tab_to_box(after=done[-1])
    s.page.keyboard.type("21")
    s.page.keyboard.press("Enter")
    assert s.left() == 0 and sum(s.boxes()) == 100
    assert s.js("document.activeElement.id") == "labamt-" + fifth, "Focus stays in the box after Enter"

    # Nothing can push the plan over 100 or under 0, and each refusal says why.
    s.page.keyboard.press("Tab")  # the + button of the same row
    assert s.js("document.activeElement.dataset.d") == "1"
    s.page.keyboard.press("Enter")
    expect(s.find("#labnote.bad")).to_contain_text("All 100 HNT are placed.")
    assert s.left() == 0
    box = s.find(f'.labamt[data-id="{first}"]')
    for typed, why in (("21", "would schedule 101 of 100 HNT"), ("7.5", "is not a whole number of HNT"), ("-3", "is not a whole number of HNT"),
                       ("", "is not a whole number of HNT"), ("1e2", "is not a whole number of HNT")):
        box.focus()
        s.page.keyboard.press("ControlOrMeta+a")
        s.page.keyboard.press("Delete")
        s.page.keyboard.type(typed)
        s.page.keyboard.press("Enter")
        expect(s.find("#labnote.bad")).to_contain_text(why)
        expect(s.find("#labnote.bad")).to_contain_text("stays at 20 HNT")
        expect(box).to_have_attribute("aria-invalid", "true")
        assert s.js("labState.grants[%s]" % json.dumps(first)) == 20, "A refused amount must not change the plan"
        if typed == "7.5":
            s.shot("02-refused")
        s.page.keyboard.press("Escape")
        expect(box).to_have_value("20")
        assert s.left() == 0
    # The minus button at zero is also a message, not a silent nothing.
    zero = s.js("board.sites.find(x => !labState.grants[x.id]).id")
    s.find(f'[data-action="labstep"][data-id="{zero}"][data-d="-1"]').focus()
    s.page.keyboard.press("Enter")
    expect(s.find("#labnote.bad")).to_contain_text("is already at 0 HNT")
    assert s.left() == 0
    # Undo, from the keyboard, takes back one step at a time.
    s.find('#labsites [data-action="labundo"]').focus()
    s.page.keyboard.press("Enter")
    expect(s.find("#labnote")).to_contain_text("Undone")
    assert s.left() == 21
    s.clean()
    s.shot("03-keyboard")


def compare_and_price(s):
    """Four plans against the engine. A price change moves no grant."""
    s.open(link_for(1, 2, HAND))
    expect(s.find(".labflash")).to_contain_text("Opened from a shared link as an experiment: 37 of 100 HNT placed")
    expect(s.find(".labflash")).to_contain_text("not a challenge submission")
    assert s.page.url.endswith("#lab/plan?board=1"), s.page.url
    assert s.boxes() == HAND and s.left() == 63
    expect(s.find("#sim .labbar")).to_have_count(4)
    assert s.find("#sim .labname").all_inner_texts() == ["Equal shares", "Your plan", "Historical forecast", "Perfect-information reference"]
    expect(s.find("#sim .labref")).to_contain_text("Reference only. No decision could have used it.")
    assert s.js("!document.querySelector('.labbars').contains(document.querySelector('.labbar.reference'))"), "The reference is not among the plans"
    expect(s.find("#labmetrics thead th")).to_have_count(5)
    uses = s.find(".labuses").inner_text()
    for words in ("It uses no traffic and no price.", "days 1 to 7 only (Sep 7–13)", "at the $2.00 planning price",
                  "all 14 replayed days (Sep 7–20) at a $2.00 token", "No decision could have used this."):
        assert words in uses, (words, uses)
    expect(s.find("#labmetrics")).to_contain_text("Hidden until this board’s forecast is locked.")
    expect(s.find("#labmetrics")).to_contain_text("Not available: these boards carry no location data.")

    # Every plan's figures equal the engine run straight on the page's own board.
    def against_engine(price):
        plans = s.plans()
        want = [s.js(DIRECT, [g, price]) for g in plans]
        for label, key in (("Traffic served", "served"), ("Added over no grants", "extra"), ("Paid", "paid"), ("Value paid out", "usd"),
                           ("Site-days open", "days"), ("Sites open on day 14", "open")):
            assert s.figure(label) == [w[key] for w in want], (label, s.figure(label), [w[key] for w in want])
        assert s.find("#sim .labbarhead b").all_inner_texts() == [w["extra"] + " GB" for w in want]
        return plans

    before = against_engine(2)
    assert before[0] == [5] * 20 and before[1] == HAND
    usd2 = s.figure("Value paid out")
    expect(s.find('[data-action="labreplan"]')).to_have_text("Re-plan using days 1 to 14 of traffic at a $2.00 token")
    expect(s.find("#labfrozen")).to_have_count(0)
    s.clean()
    s.shot("04-compare", full=True)

    # $1: the same four grant vectors, a different valuation, and the screen says so.
    s.find('[data-action="labprice"][data-id="usd1"]').click()
    expect(s.find('[data-action="labprice"][data-id="usd1"]')).to_have_attribute("aria-pressed", "true")
    expect(s.find("#labfrozen")).to_have_text(FROZEN)
    assert against_engine(1) == before, "A price change moved a grant"
    assert s.boxes() == HAND
    assert s.figure("Value paid out") != usd2
    expect(s.find('[data-action="labreplan"]')).to_have_text("Re-plan using days 1 to 14 of traffic at a $1.00 token")
    # The reference is still the one sized at $2, is marked, and has its own button.
    expect(s.find(".labstale")).to_contain_text("Sized for a $2.00 token")
    expect(s.find('[data-action="labrework"]')).to_have_text("Re-plan the reference using days 1 to 14 of traffic at a $1.00 token")
    s.touch()
    s.shot("05-price-frozen")

    # Recorded daily prices: one real price for each of the board's own dates.
    recorded = s.find('[data-action="labprice"][data-id="recorded"]')
    expect(recorded).to_be_enabled()
    recorded.click()
    expect(s.find("#labfrozen")).to_have_text(FROZEN)
    prices = dict((r[0], r[4]) for r in EVIDENCE["network"]["rows"])
    daily = [prices[d] for d in ROUNDS["dates"][:14]]
    assert s.js("labRec.prices") == daily
    assert against_engine(daily) == before, "Recorded prices moved a grant"
    assert s.js("document.querySelector('#lablinkbox').value").endswith(link_for(1, "recorded", HAND, 2))
    s.clean()
    s.shot("06-recorded")

    # Re-working the reference is deliberate, and leaves the plan alone.
    s.find('[data-action="labrework"]').click()
    expect(s.find(".labstale")).to_have_count(0)
    after = against_engine(daily)
    assert after[:3] == before[:3] and s.boxes() == HAND
    assert after[3] == s.js("""p => SignalPlanner.solve(SignalLab.payoffs(SignalLab.seen(board.sites), 1.25, p), 100).plan(0).grants""", daily)


def replan_and_refusals(s):
    """Re-planning asks first, can be undone, and says why when it cannot be done."""
    s.open(link_for(1, 1, HAND))
    button = s.find('[data-action="labreplan"]')
    expect(button).to_have_text("Re-plan using days 1 to 14 of traffic at a $1.00 token")
    best = s.plans()[3]
    assert best != HAND
    button.click()
    sheet = s.find("#sheet")
    expect(sheet).to_be_visible()
    expect(sheet).to_contain_text("Replace your plan?")
    expect(sheet).to_contain_text("Your plan has 37 HNT on 6 sites.")
    expect(sheet).to_contain_text("using days 1 to 14 of traffic at a $1.00 token")
    assert s.boxes() == HAND, "Asking is not replacing"
    s.touch()
    s.clean()
    s.shot("07-replan-ask")
    sheet.locator('[data-action="close"]', has_text="Keep my plan").click()
    expect(sheet).to_be_hidden()
    assert s.boxes() == HAND
    button.click()
    sheet.locator('[data-action="labok"]').click()
    expect(sheet).to_be_hidden()
    expect(s.find("#labnote")).to_contain_text("Re-planned using days 1 to 14 of traffic at a $1.00 token")
    assert s.boxes() == best and s.plans()[1] == best
    assert "Re-planned using days 1 to 14 of traffic at a $1.00 token." in s.find(".labuses").inner_text()
    s.find('#labsites [data-action="labundo"]').click()
    expect(s.find("#labnote")).to_contain_text("Undone: Re-planned")
    assert s.boxes() == HAND

    # Loading another plan asks in the same way.
    s.find("#labstart").select_option("equal")
    expect(sheet).to_contain_text("equal shares, 5 HNT at each site")
    s.page.keyboard.press("Escape")
    expect(sheet).to_be_hidden()
    # Focus goes back to the menu that opened the sheet, not to whatever was pressed before it. Here that was Undo, and one more
    # step of Undo empties this plan: a key meant for the next field must never be able to land there.
    expect(s.find("#labstart")).to_be_focused()
    assert s.boxes() == HAND

    # A cap that makes 100 HNT impossible to place: a reason, and no plan.
    s.js("document.querySelector('#lablimits').open = true")
    cap = s.find("#labcap")
    cap.fill("2.5")
    cap.press("Enter")
    cap.blur()
    expect(s.find("#labcapwhy")).to_contain_text("is not a cap. A cap is a whole number of HNT from 0 to 100. The cap stays off.")
    cap.fill("4")
    cap.blur()
    expect(s.find("#labcapwhy")).to_be_hidden()
    s.find("#laball").check()
    button.click()
    expect(s.find("#labwhy")).to_contain_text("No plan was made. A cap of 4 HNT on 20 sites can place at most 80 HNT, so 100 HNT cannot all be placed.")
    expect(sheet).to_be_hidden()
    after = s.boxes()
    assert after == HAND, "A refused re-plan must leave the plan alone. Changed boxes (site number, was, is): %r. Lab state: %s" % (
        [(i + 1, a, b) for i, (a, b) in enumerate(zip(HAND, after)) if a != b],
        s.js("""() => JSON.stringify({placed: Object.values(labState.grants).reduce((a, b) => a + b, 0), cap: labState.cap, all: labState.all, held: labState.held.length,
            undo: labState.undo.map(u => [u.label, Object.values(u.grants).reduce((a, b) => a + b, 0)]), note: labUI.note, why: labUI.why, pending: labUI.pending && labUI.pending.text,
            focus: document.activeElement && (document.activeElement.id || document.activeElement.dataset.action || document.activeElement.tagName), sheetOpen: document.querySelector('#sheet').open})"""))
    s.touch()
    s.clean()
    s.shot("08-infeasible")
    # A held site above the cap is said, not trimmed.
    s.find("#laball").uncheck()
    held = s.js("board.sites[7].id")
    s.find(f'[data-hold="{held}"]').check()
    button.click()
    expect(s.find("#labwhy")).to_contain_text("is held at 12 HNT, above the cap of 4 HNT")
    assert s.boxes() == HAND
    # With a cap that can be met the held site keeps its grant and the rest obey the cap.
    cap.fill("15")
    cap.blur()
    button.click()
    sheet.locator('[data-action="labok"]').click()
    now = s.boxes()
    assert now[7] == 12 and max(now) <= 15 and now != HAND
    expect(s.find("#labwhy")).to_have_count(0)
    s.clean()


def ledger(s):
    """One site's ledger: the engine's own rows, the morning it could not pay, the instalments not paid."""
    s.open(link_for(3, 1, [5] * 20))
    site = s.js("""() => { const i = board.sites.findIndex(x => Signal.runSite(x.bytes.slice(0, 14), 5e8, 1.25, 1, false).closed !== null);
      const r = Signal.runSite(board.sites[i].bytes.slice(0, 14), 5e8, 1.25, 1, false);
      return {id: board.sites[i].id, name: board.sites[i].name, closed: r.closed, paidDays: r.paidDays, rows: r.ledger.length,
        start: r.ledger.map(l => l.start.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}))}; }""")
    name = s.find(f'.labsite[data-id="{site["id"]}"]')
    assert name.evaluate("e => e.tabIndex") >= 0
    name.focus()
    s.page.keyboard.press("Enter")
    sheet = s.find("#sheet")
    expect(sheet.locator("h2")).to_have_text(site["name"])
    expect(sheet.locator("#labledgerplan")).to_have_value("mine")
    expect(sheet.locator("tbody tr")).to_have_count(14)
    expect(sheet.locator(".labclosing")).to_contain_text(f"On the morning of day {site['closed'] + 1} ")
    expect(sheet.locator(".labclosing")).to_contain_text("It could not pay, so it closed. That morning’s instalment counts as paid.")
    expect(sheet.locator("tbody tr.labshut:not(.later)")).to_have_count(1)
    expect(sheet.locator("tbody tr.labshut:not(.later)")).to_contain_text("Could not pay $1.25. Closed.")
    expect(sheet.locator("tbody tr.later")).to_have_count(14 - site["rows"])
    expect(sheet.locator("tbody tr.later").first).to_contain_text("Closed. Instalment of 0.36 HNT not paid.")
    shown = sheet.locator("tbody tr:not(.later) td:nth-child(2)").all_inner_texts()
    assert shown == site["start"], (shown, site["start"])
    assert sheet.locator(".labledger").evaluate("e => e.tabIndex") == 0, "The ledger can be reached and scrolled from the keyboard"
    s.touch()
    s.clean()
    s.shot("09-ledger")
    # The same site under no grant, from the same sheet.
    sheet.locator("#labledgerplan").select_option("none")
    expect(sheet.locator("#labledgerplan")).to_have_value("none")
    expect(sheet.locator("tbody tr")).to_have_count(14)
    expect(sheet.locator("tbody tr.later").first).to_contain_text("No instalment was due.")
    s.page.keyboard.press("Escape")
    expect(sheet).to_be_hidden()
    s.page.wait_for_function("id => document.activeElement.dataset.id === id", arg=site["id"])  # focus returns to the site that opened the ledger
    # Recorded prices put a price on every morning.
    s.find('[data-action="labprice"][data-id="recorded"]').click()
    name.click()
    expect(sheet.locator("thead th")).to_have_count(7)
    first = EVIDENCE["network"]["rows"][[r[0] for r in EVIDENCE["network"]["rows"]].index(ROUNDS["dates"][0])][4]
    expect(sheet.locator("tbody tr").first.locator("td").first).to_have_text(f"{first:.4f}")
    s.clean()
    s.shot("10-ledger-recorded")
    s.page.keyboard.press("Escape")


def saved_game_is_untouched(s):
    """An older challenge save comes through every lab experiment byte for byte."""
    s.open()
    s.js(SEED)
    s.page.reload()
    s.find("#labrows .labrow").first.wait_for()
    s.settled()
    before = s.stores()
    assert CHALLENGE in before and FLEX in before and LAB not in before, list(before)

    def unchanged(where):
        now = s.stores()
        assert now[CHALLENGE] == before[CHALLENGE], f"The challenge save changed after {where}"
        assert now[FLEX] == before[FLEX], f"The older flexible save changed after {where}"
        assert {k: v for k, v in now.items() if k != LAB} == before, f"A key other than the lab's own changed after {where}"

    # Board 1 holds an unlocked forecast with three picks. Experiment on it.
    s.find('[data-action="labstep"][data-d="1"]').first.click()
    s.find(".labamt").nth(3).fill("40")
    s.find(".labamt").nth(3).press("Enter")
    s.find('[data-action="labprice"][data-id="usd1"]').click()
    s.find('[data-action="labreplan"]').click()
    s.find('#sheet [data-action="labok"]').click()
    s.find('#labsites [data-action="labundo"]').click()
    s.find("#labstart").select_option("forecast")
    s.find('#sheet [data-action="labok"]').click()
    assert LAB in s.stores()
    unchanged("experiments on an unlocked board")

    # Board 2 holds a locked forecast and two funding attempts. A link opens it in the lab.
    s.page.goto(s.base + "index.html" + link_for(2, "recorded", HAND))
    expect(s.find(".labflash")).to_contain_text("Opened from a shared link as an experiment")
    expect(s.find("main .kicker")).to_contain_text("Round 2")
    assert s.boxes() == HAND
    unchanged("opening a link on a board with a scored result")
    s.find('[data-action="labreplan"]').click()
    s.find('#sheet [data-action="labok"]').click()
    s.find('[data-action="labstep"][data-d="-1"]:not([aria-disabled="true"])').first.click()
    s.find("#labstart").select_option("empty")
    s.find('#sheet [data-action="labok"]').click()
    assert s.left() == 100
    unchanged("experiments on a board with a scored result")
    # This board's forecast is locked, so the days after the grants may be shown here.
    expect(s.find("#labmetrics")).to_contain_text("Traffic after the grants, days 15 to 21")
    expect(s.find("#labmetrics")).not_to_contain_text("Hidden until this board’s forecast is locked.")
    s.clean()
    s.shot("11-locked-board", full=True)
    # The lab and the five challenge grants are separate screens, each a click from the other.
    s.find('.labhead a[href="#lab"]').click()
    expect(s.find("main h1")).to_have_text("Your grants, replayed")
    expect(s.find("#labsites")).to_have_count(0)
    game = s.js("JSON.parse(localStorage.getItem('signal-' + data.version))")
    was = json.loads(before[CHALLENGE])
    assert game["1"]["funding"]["first"] == was["1"]["funding"]["first"], "The first attempt changed"
    assert game["1"]["funding"]["last"] == was["1"]["funding"]["last"], "The submitted result changed"
    assert game["1"]["chosen"] == was["1"]["chosen"] and game["1"]["locked"] is True
    s.clean()
    s.touch()
    s.find('main a.labentry[href="#lab/plan"]').first.click()
    expect(s.find("main h1")).to_have_text(TITLE)
    assert s.left() == 100, "The experiment is still the one that was left"
    # The fixed-rule comparison is one click from the lab's assumptions, and one click back.
    s.page.goto(s.base + "index.html#lab?board=1")
    expect(s.find("main .kicker")).to_contain_text("Round 1")
    s.js("document.querySelector('#labassume').open = true")
    s.find('#labassume a[href="#lab/rules"]').click()
    expect(s.find("#sim .rulestable tbody tr")).to_have_count(4)
    s.find('main a.labentry[href="#lab"]').click()
    expect(s.find("#labrows .labrow")).to_have_count(20)
    s.clean()
    # The app's reset says it clears the Funding lab. It does: the lab's key holds nothing, and the screen is empty again.
    assert s.left() < 100, "Board 1 still holds the experiment made earlier"
    s.find("#labstart").select_option("empty")
    s.find('#sheet [data-action="labok"]').click()
    s.find(".labamt").first.fill("7")
    s.find(".labamt").first.press("Enter")
    assert s.left() == 93 and LAB in s.stores()
    s.js("() => localStorage.setItem('not-signals', 'an invented key from another page')")
    s.find('footer [data-action="wipe"]').click()
    s.find('#sheet [data-action="wipeok"]').click()
    expect(s.find("#sheet")).to_be_hidden()
    expect(s.find("#labrows .labrow")).to_have_count(20)
    assert s.stores()[LAB] == "{}", "The reset left the lab's experiments in storage"
    assert s.left() == 100 and sum(s.boxes()) == 0, "The reset left an experiment on screen"
    assert s.stores().get("not-signals") == "an invented key from another page", "The reset touched a key that is not Deflate's"
    s.page.reload()
    s.find("#labrows .labrow").first.wait_for()
    assert s.left() == 100 and s.stores()[LAB] == "{}"
    s.clean()


def links(browser, base, width, height):
    """A link loads as an experiment in an empty profile. A bad link loads nothing and says so."""
    s = Lab(browser, base, width, height)
    try:
        s.open(link_for(3, "recorded", HAND, 1))
        assert s.boxes() == HAND
        expect(s.find('[data-action="labprice"][data-id="recorded"]')).to_have_attribute("aria-pressed", "true")
        expect(s.find(".labstale")).to_contain_text("Sized for a $1.00 token")
        expect(s.find("main .kicker")).to_contain_text("Round 3")
        stores = s.stores()
        assert CHALLENGE not in stores, "Opening a link must not create a challenge save"
        assert LAB in stores and list(json.loads(stores[LAB])) == ["2"]
        assert not s.js("locked") and s.js("chosen.length") == 0
        shared = s.js("document.querySelector('#lablinkbox').value")
        assert shared == s.base + "index.html" + link_for(3, "recorded", HAND, 1), shared
        exported = json.loads(s.js("document.querySelector('#labjson').value"))
        assert exported["link"] == link_for(3, "recorded", HAND, 1)
        assert exported["board"] == {"number": 3, "name": ROUNDS["rounds"][2]["name"], "sites": [x["name"] for x in ROUNDS["rounds"][2]["sites"]]}
        assert exported["replay"]["dates"] == ROUNDS["dates"][:14] and exported["replay"]["price"]["setting"] == "recorded daily prices"
        assert [p["grantsHnt"] for p in exported["plans"]][:2] == [[5] * 20, HAND]
        text = json.dumps(exported)
        for word in ("signal-lab", "signal-flex", CHALLENGE, "localStorage", "127.0.0.1", "/Users", "undo", "held", ROUNDS["dates"][14], ROUNDS["rounds"][2]["sites"][0]["id"] + '"'):
            assert word not in text, word
        s.clean()
        s.touch()
        s.shot("12-link-opened")
        # A reload shows the same board and the same experiment, and does not open the plan a second time.
        s.page.reload()
        s.find("#labrows .labrow").first.wait_for()
        expect(s.find("main .kicker")).to_contain_text("Round 3")
        expect(s.find(".labflash")).to_have_count(0)
        assert s.boxes() == HAND and s.js("labState.undo.length") == 1
        assert CHALLENGE not in s.stores()
        # The link the page gives opens the same thing in another empty profile.
        other = Lab(browser, base, width, height)
        try:
            other.page.goto(shared)
            other.find("#labrows .labrow").first.wait_for()
            assert other.boxes() == HAND and other.js("labState.price") == "recorded" and other.js("labState.ref") == "usd1"
            other.clean()
        finally:
            other.close()

        # Bad links, arriving while the page is open. Each says why and loads nothing.
        kept = s.stores()
        for bad, why in ((f"#lab?board=9&plan={','.join(['5'] * 20)}", "board 9 does not exist"), ("#lab?board=3&plan=5,5,5", "lists 3 grants and this board has 20 sites"),
                         (f"#lab?board=3&price=4&plan={','.join(['5'] * 20)}", "price setting is not one of 2, 1 or recorded"),
                         (f"#lab?board=3&plan={','.join(['6'] * 20)}", "adds up to 120 HNT"), (f"#lab?board=3&plan=2.5,{','.join(['1'] * 19)}", "not a whole number of HNT"),
                         ("#lab?board=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E", "does not exist")):
            s.page.goto(s.base + "index.html" + bad)
            expect(s.find(".labflash.bad")).to_contain_text("That link could not be used")
            expect(s.find(".labflash.bad")).to_contain_text(why)
            expect(s.find(".labflash.bad")).to_contain_text("Nothing from it was loaded.")
            assert s.boxes() == HAND and s.stores() == kept
            assert s.js("document.querySelectorAll('main img').length") == 0
        s.clean()
        s.touch()
        s.shot("13-link-refused")
        s.find('[data-action="labflashoff"]').click()
        expect(s.find(".labflash")).to_have_count(0)
    finally:
        s.close()
    # A bad link as the very first address of an empty profile.
    s = Lab(browser, base, width, height)
    try:
        s.open("#lab?board=2&plan=1,2,3")
        expect(s.find(".labflash.bad")).to_contain_text("lists 3 grants and this board has 20 sites")
        assert s.left() == 100 and LAB not in s.stores() and CHALLENGE not in s.stores()
        s.clean()
    finally:
        s.close()


def forecast_sizing(s):
    """The historical-forecast plan sized for the last known price: one plan moves, by one named day's price, and the screen says so."""
    prices = dict((r[0], r[4]) for r in EVIDENCE["network"]["rows"])
    day = (date.fromisoformat(ROUNDS["dates"][0]) - timedelta(days=2)).isoformat()
    price = prices[day]
    assert day == "2026-09-05" and day not in ROUNDS["dates"] and 0 < price < 2, (day, price)
    s.open(link_for(1, "recorded", HAND))
    two = s.plans()
    usd2, last = s.find('[data-action="labsize"][data-id="usd2"]'), s.find('[data-action="labsize"][data-id="last"]')
    expect(usd2).to_have_attribute("aria-pressed", "true")
    expect(usd2).to_have_text("$2.00 planning price")
    expect(last).to_be_enabled()
    expect(last).to_have_text(f"Last known price, ${price:.2f}")
    expect(s.find(".labsizenote")).to_have_count(0)
    assert s.js("document.querySelector('.labbar.forecast').contains(document.querySelector('.labsize'))"), "The setting sits under the plan it moves"
    expect(s.find(".labbar.forecast")).to_contain_text("sized for $2.00")
    s.touch()

    last.click()
    expect(last).to_have_attribute("aria-pressed", "true")
    expect(usd2).to_have_attribute("aria-pressed", "false")
    expect(s.find("#labnote")).to_contain_text(f"The historical-forecast plan is now sized for ${price:.2f}, the recorded price of Sep 5, two days before day 1. Your plan did not change.")
    note = s.find(".labsizenote")
    expect(note).to_contain_text(f"${price:.2f} is the recorded price of Sep 5, two days before day 1.")
    expect(note).to_contain_text("This treats that price as known on the morning of day 1. No publication time has been verified.")
    assert note.locator("a").get_attribute("href") == "findings.html#sizing"
    expect(s.find(".labbar.forecast")).to_contain_text(f"sized for ${price:.2f}")
    sized = s.plans()
    assert sized[0] == two[0] == [5] * 20 and sized[1] == two[1] == HAND and sized[3] == two[3], "Sizing the forecast plan moved another plan"
    assert sized[2] != two[2] and s.boxes() == HAND
    # It is the planner's own answer for week one, forecast to repeat, at that one price. Days 8 to 14 are not read.
    solve = """p => { const twice = board.sites.map(s => ({id: s.id, name: s.name, bytes: [...s.bytes.slice(0, 7), ...s.bytes.slice(0, 7)]}));
      return SignalPlanner.solve(SignalPlanner.payoffs(SignalPlanner.visible(twice), {cost: 1.25, price: p, cut: false}), 100).plan(0).grants; }"""
    assert sized[2] == s.js(solve, price) and two[2] == s.js(solve, 2)
    # Its figures are the engine's, at the replay's own recorded prices.
    daily = [prices[d] for d in ROUNDS["dates"][:14]]
    want = s.js(DIRECT, [sized[2], daily])
    for label, key in (("Traffic served", "served"), ("Added over no grants", "extra"), ("Paid", "paid"), ("Value paid out", "usd"), ("Site-days open", "days"), ("Sites open on day 14", "open")):
        assert s.figure(label)[2] == want[key], (label, s.figure(label), want[key])
    assert s.find("#sim .labbar.forecast .labbarhead b").inner_text() == want["extra"] + " GB"
    uses = s.find(".labuses").inner_text()
    assert f"sized for ${price:.2f}, the recorded price of Sep 5, two days before day 1." in uses and "No publication time has been verified." in uses, uses
    assert "at the $2.00 planning price" not in uses
    # The link and the export carry the setting. The export holds nothing new but words.
    assert s.js("document.querySelector('#lablinkbox').value").endswith(link_for(1, "recorded", HAND) + "&size=last")
    case = json.loads(s.js("document.querySelector('#labjson').value"))
    assert case["plans"][2]["grantsHnt"] == sized[2] and f"sized for ${price:.2f}" in case["plans"][2]["uses"]
    assert case["link"].endswith("&size=last")
    s.clean()
    s.touch()
    s.shot("16-sized-last-price", full=True)

    # Copying the forecast plan copies the one on screen, and says which.
    s.find("#labstart").select_option("forecast")
    expect(s.find("#sheet")).to_contain_text(f"the historical-forecast plan, which uses days 1 to 7 and is sized for ${price:.2f}, the recorded price of Sep 5")
    s.find('#sheet [data-action="labok"]').click()
    assert s.boxes() == sized[2]
    expect(s.find("#labnote")).to_contain_text(f"Copied from the historical-forecast plan, sized for ${price:.2f}")
    s.find('#labsites [data-action="labundo"]').click()
    assert s.boxes() == HAND
    expect(last).to_have_attribute("aria-pressed", "true")  # undo brings back a plan, never a setting

    # The setting is saved with the experiment and survives a reload. The replay price does not move it.
    s.open("#lab/plan?board=1")
    expect(s.find('[data-action="labsize"][data-id="last"]')).to_have_attribute("aria-pressed", "true")
    assert s.plans()[2] == sized[2] and s.boxes() == HAND
    s.find('[data-action="labprice"][data-id="usd1"]').click()
    assert s.plans()[2] == sized[2]
    # Back to the planning price: the plan it had before, exactly.
    s.find('[data-action="labsize"][data-id="usd2"]').click()
    expect(s.find('[data-action="labsize"][data-id="usd2"]')).to_have_attribute("aria-pressed", "true")
    expect(s.find(".labsizenote")).to_have_count(0)
    assert s.plans() == two
    assert "size" not in s.js("document.querySelector('#lablinkbox').value")
    s.clean()


def missing_last_price(browser, base, width, height):
    """No recorded price two days before day 1: the option is off with its reason, and a link that asks for it gets no plan in its place."""
    day = (date.fromisoformat(ROUNDS["dates"][0]) - timedelta(days=2)).isoformat()
    holed = json.loads(json.dumps(EVIDENCE))
    for row in holed["network"]["rows"]:
        if row[0] == day:
            row[4] = None
    s = Lab(browser, base, width, height, routes={"**/evidence.json": lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(holed))})
    try:
        s.open(link_for(1, "recorded", HAND))
        last = s.find('[data-action="labsize"][data-id="last"]')
        expect(last).to_be_disabled()
        expect(last).to_have_text("Last known price")
        assert last.get_attribute("aria-describedby") == "labsizewhy"
        expect(s.find("#labsizewhy")).to_have_text("Last known price is switched off. No price was recorded for Sep 5, two days before day 1. No other day’s price is used in its place.")
        expect(s.find("#sim .labbar")).to_have_count(4)
        expect(s.find('[data-action="labprice"][data-id="recorded"]')).to_be_enabled()  # the 14 replay prices are all there
        two = s.plans()
        s.clean()
        # A link that asks for it: three plans, a reason where the fourth would be, and nothing sized at $2 in its place.
        s.page.goto(s.base + "index.html" + link_for(1, "recorded", HAND) + "&size=last")
        s.find("#labrows .labrow").first.wait_for()
        s.settled()
        bar = s.find("#sim .labbar.forecast")
        expect(bar).to_contain_text("No historical-forecast plan is shown. No price was recorded for Sep 5, two days before day 1. No other day’s price is used in its place.")
        expect(bar.locator(".labbarhead b")).to_have_count(0)
        expect(s.find("#labsizewhy")).to_have_count(0)  # the reason is said once
        s.js("document.querySelector('#labgrants').open = true")
        cells = s.find("#labgrants tbody tr:not(.labsum) td.forecast").all_inner_texts()
        assert cells == ["—"] * 20, cells
        assert s.boxes() == HAND
        case = json.loads(s.js("document.querySelector('#labjson').value"))
        assert case["plans"][2]["grantsHnt"] is None and case["plans"][2]["metrics"] is None and "No historical-forecast plan is shown." in case["plans"][2]["uses"]
        # Asking to copy it copies nothing.
        s.find("#labstart").select_option("forecast")
        expect(s.find("#labnote")).to_contain_text("No historical-forecast plan to copy.")
        assert s.boxes() == HAND
        s.clean()
        s.touch()
        s.shot("17-no-last-price")
        # The way back is one press.
        s.find('[data-action="labsize"][data-id="usd2"]').click()
        assert s.plans() == two
        expect(s.find('[data-action="labsize"][data-id="last"]')).to_be_disabled()
    finally:
        s.close()


def missing_prices(browser, base, width, height):
    """No evidence file, or a day with no price: the setting is off, the reason is shown, nothing is filled in."""
    s = Lab(browser, base, width, height, routes={"**/evidence.json": lambda route: route.fulfill(status=404, body="missing")},
            allow=("evidence.json", "Failed to load resource"))
    try:
        s.open(link_for(1, 2, HAND))
        recorded = s.find('[data-action="labprice"][data-id="recorded"]')
        expect(recorded).to_be_disabled()
        expect(recorded).to_contain_text("not available")
        expect(s.find("#labrecwhy")).to_contain_text("Recorded daily prices are switched off.")
        expect(s.find("#labrecwhy")).to_contain_text("did not load")
        expect(s.find("#labrecwhy")).to_contain_text("No price is filled in.")
        assert recorded.get_attribute("aria-describedby") == "labrecwhy"
        expect(s.find("#sim .labbar")).to_have_count(4)  # the fixed prices still work
        s.find('[data-action="labprice"][data-id="usd1"]').click()
        expect(s.find("#labfrozen")).to_have_text(FROZEN)
        assert s.boxes() == HAND
        s.clean()
        s.touch()
        s.shot("14-no-recorded-prices")
        # A link that asks for recorded prices gets nothing in their place, and the reason.
        s.page.goto(s.base + "index.html" + link_for(1, "recorded", HAND))
        expect(s.find("#sim")).to_contain_text("Nothing is replayed.")
        expect(s.find("#sim")).to_contain_text("No plan is replayed at some other price in its place.")
        expect(s.find("#sim .labbar")).to_have_count(0)
        expect(s.find("#labmetrics table")).to_have_count(0)
        expect(s.find('[data-action="labreplan"]')).to_be_disabled()
        assert s.boxes() == HAND and s.js("document.querySelector('#labjson').value") == ""
        s.clean()
        s.shot("15-nothing-replayed")
        s.find('[data-action="labprice"][data-id="usd2"]').click()
        expect(s.find("#sim .labbar")).to_have_count(4)
    finally:
        s.close()
    # One of the 14 days has no recorded price.
    holed = json.loads(json.dumps(EVIDENCE))
    for row in holed["network"]["rows"]:
        if row[0] == ROUNDS["dates"][5]:
            row[4] = None
    s = Lab(browser, base, width, height, routes={"**/evidence.json": lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(holed))})
    try:
        s.open()
        expect(s.find('[data-action="labprice"][data-id="recorded"]')).to_be_disabled()
        expect(s.find("#labrecwhy")).to_contain_text("No recorded price for Sep 12 (1 of the 14 days). No price is filled in")
        s.clean()
    finally:
        s.close()


def hidden_days_stay_hidden(browser, base, width, height):
    """Days 15 to 21 swapped for loud invented values: the lab's screen, link and export do not change at all."""
    def read(routes):
        s = Lab(browser, base, width, height, routes=routes)
        try:
            out = []
            for price in (2, 1, "recorded"):
                s.open(link_for(4, price, HAND))
                s.page.wait_for_function("key => labState.price === key && index === 3", arg={2: "usd2", 1: "usd1"}.get(price, "recorded"))
                s.js("document.querySelectorAll('main details').forEach(d => d.open = true)")
                s.find('[data-action="labledger"]').first.click()
                out.append([s.js("document.querySelector('main').innerText"), s.js("document.querySelector('#sheet').innerText"),
                            s.js("document.querySelector('#lablinkbox').value.split('#')[1]"), s.js("document.querySelector('#labjson').value"), s.stores()])
                s.page.keyboard.press("Escape")
                s.clean()
            return out
        finally:
            s.close()
    loud = json.loads(json.dumps(ROUNDS))
    for board in loud["rounds"]:
        for n, site in enumerate(board["sites"]):
            site["bytes"][14:] = [987654321987654 + n] * 7
    clean = read(None)
    poisoned = read({"**/rounds.json": lambda route: route.fulfill(status=200, content_type="application/json", body=json.dumps(loud))})
    assert poisoned == clean, "Hidden days changed something the lab shows, links or exports"
    assert "98765" not in json.dumps(poisoned)


def main():
    expect.set_options(timeout=15000)  # generous, so a busy machine does not fail the run
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(DIST))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        base = f"http://127.0.0.1:{server.server_port}/"
        try:
            for width, height in SIZES:
                for scenario in (keyboard_allocation, compare_and_price, forecast_sizing, replan_and_refusals, ledger, saved_game_is_untouched):
                    s = Lab(browser, base, width, height)
                    try:
                        scenario(s)
                    finally:
                        s.close()
                links(browser, base, width, height)
                missing_prices(browser, base, width, height)
                missing_last_price(browser, base, width, height)
                print(f"lab ok at {width}x{height}")
            hidden_days_stay_hidden(browser, base, 1280, 800)
            hidden_days_stay_hidden(browser, base, 390, 844)
            print("hidden days ok")
        finally:
            browser.close()
            server.shutdown()
    print(f"Funding lab smoke test passed at {len(SIZES)} sizes")


if __name__ == "__main__":
    main()
