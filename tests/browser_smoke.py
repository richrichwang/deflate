"""Optional smoke test. Install playwright and its Chromium, or set CHROMIUM_PATH.

It drives the real page: forecast, reveal, funding draft, funding results, the
experiments and flexible grants, at two desktop, one tablet and two phone sizes. Set SHOTS
to a folder outside the repo to also save screenshots. Set REPLAY_SHOTS to a
folder outside the repo to save the week-three replay screenshots on their own.

Every page is opened in a new, empty browser profile that this script starts
itself, so it can never see or change a real saved game.
"""
import json
import os
import re
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

DIST = Path(__file__).resolve().parents[1] / "dist"
SHOTS = os.getenv("SHOTS")
REPLAY_SHOTS = os.getenv("REPLAY_SHOTS")
REPLAY = "What happens after day 14?"
SIZES = [(1440, 900), (1280, 800), (768, 850), (390, 844), (320, 680)]
EDITOR, RESULTS, EXPLORER = "Who needs the 100 HNT?", "Your grants, replayed", "Share 100 HNT across 20 sites"
FLEX = "Flexible grants"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Session:
    """One page at one size, with the helpers every scenario needs."""

    def __init__(self, browser, url, width, height):
        # `phone` is the layout with the bottom bar in place of the side panels
        # (880px and under). `touch` is a phone-sized touch screen (under 700px):
        # 44px targets and sheets that rise from the bottom. A 768px tablet has
        # the first without the second.
        self.width, self.height, self.phone, self.touch = width, height, width <= 880, width < 700
        self.page = browser.new_page(viewport={"width": width, "height": height},
                                     is_mobile=self.touch, has_touch=self.touch)
        self.page.set_default_timeout(5000)
        self.errors = []
        self.page.on("pageerror", lambda err: self.errors.append(str(err)))
        self.find = self.page.locator
        self.url = url

    def js(self, code):
        return self.page.evaluate(code)

    def layout(self):
        assert not self.errors, self.errors
        # A phone browser widens its viewport to fit content that is too wide,
        # so the viewport itself must also still be the size that was asked for.
        wide = self.js("Math.max(document.documentElement.scrollWidth, innerWidth)")
        assert wide <= self.width, f"Horizontal overflow at {self.width}px on {self.page.url}: {wide}px"

    def touch_targets(self):
        """On a phone every visible control is at least 44 by 44 pixels.
        A checkbox counts through the label wrapped around it."""
        if not self.touch:
            return
        small = self.js("""[...document.querySelectorAll('button,a,select,input,summary')].filter(e => {
            const scope = document.querySelector('dialog[open]');
            if (scope && !scope.contains(e)) return false;
            const box = (e.type === 'checkbox' ? e.closest('label') : e).getBoundingClientRect();
            return box.width && box.height && e.tabIndex >= 0 && !e.disabled && (box.width < 43.5 || box.height < 43.5);
        }).map(e => (e.dataset.action || e.id || e.tagName) + ' ' + e.innerText.slice(0, 20))""")
        assert not small, f"Touch targets under 44px at {self.width}px: {small}"

    def shot(self, name):
        if SHOTS:
            self.page.screenshot(path=str(Path(SHOTS) / f"{name}-{self.width}x{self.height}.png"))

    def site(self, name):
        return self.js(f"board.sites.find(s => s.name === '{name}').id")

    def title(self, text):
        expect(self.find("main h1")).to_have_text(text)

    def round(self, index):
        self.find("#round").select_option(index=index)
        expect(self.find("#round")).to_have_value(str(index))

    def forecast(self, ids):
        """Pick five on the Challenge board and reveal the week."""
        self.find('nav a[href="#draft"]').click()
        for site in ids:
            self.find(f'#board .pick[data-id="{site}"]').click()
        expect(self.find('#board .pick[aria-pressed="true"]')).to_have_count(5)
        self.find('[data-action="lock"]:visible').first.click()
        expect(self.report()).to_contain_text("Who should get the 100 HNT?")

    def report(self):
        """The forecast result: a side panel on desktop, a sheet on a phone."""
        if self.phone and not self.find("#sheet").is_visible():
            self.find('#dock [data-action="results"]').click()
        return self.find("#sheet:visible, #sidebar:visible").filter(has_text=re.compile(r"15,?504")).first

    def grants(self):
        return self.find('#fundboard .pick.grant[aria-pressed="true"]').evaluate_all(
            "els => els.map(e => e.dataset.id).sort()")

    def draft(self):
        return self.js("[...fund.draft]")

    def count(self, text):
        """The grant counter. The phone footer splits it over two lines."""
        if self.phone:
            a, b = text.split(" · ")
            expect(self.find("#dock .count")).to_contain_text(a)
            expect(self.find("#dock .count")).to_contain_text(b)
        else:
            expect(self.find("#grantslip .counter")).to_have_text(text)

    def slip(self, selector=""):
        """The grants panel: beside the table on desktop, a bottom sheet on a phone."""
        if not self.phone:
            return self.find(f"#grantslip {selector}")
        if not self.find("#sheet .fundreview").is_visible():
            self.find("#dock .count").click()
        return self.find(f"#sheet .fundreview {selector}")

    def close_sheet(self):
        if self.find("#sheet").is_visible():
            self.find('#sheet .modalhead [data-action="close"]').click()
        expect(self.find("#sheet")).to_be_hidden()

    def run(self):
        self.close_sheet()
        self.find(f'{"#dock" if self.phone else "#grantslip"} [data-action="fundrun"]').click()
        self.title(RESULTS)

    def swap(self, out, into):
        self.find(f'#fundboard .pick.grant[data-id="{into}"]').click()
        expect(self.find("#sheetTitle")).to_contain_text("replace?")
        self.find(f'#sheet .swaplist button[data-id="{out}"]').click()
        expect(self.find("#sheet")).to_be_hidden()

    def lead(self):
        return self.find("#sim .outcome .lead b").inner_text()

    # Flexible grants.

    def enter_flex(self):
        """From funding results: the strip under the outcome, or the phone footer."""
        self.close_sheet()
        self.find('#dock [data-action="flex"]' if self.phone else '#sim .flexcta [data-action="flex"]').click()
        self.title(FLEX)

    def plan(self):
        """The plan in memory, as {site name: HNT}. Sites with no grant are left out."""
        return self.js("""Object.fromEntries(Object.entries(flex.grants).map(
            ([id, g]) => [board.sites.find(x => x.id === id).name, g]))""")

    def budget(self, text):
        expect(self.find("#flexout .budget dd")).to_have_text(text)

    def undo(self):
        self.find('#dock [data-action="flexundo"]' if self.phone else "#flexundo").click()

    def slide(self, selector, value):
        """Move a range input the way a drag does: an input event, then a change."""
        self.page.eval_on_selector(selector, """(el, v) => {
            el.value = v;
            el.dispatchEvent(new Event('input', {bubbles: true}));
            el.dispatchEvent(new Event('change', {bubbles: true}));
        }""", str(value))

    def inspect(self, site):
        """One site's detail: beside the table on desktop, a bottom sheet on a phone."""
        self.find(f'#flextable .row[data-site="{site}"] .inspect').click()
        return self.find("#sheet .flexsheet" if self.phone else "#flexsite")

    def saved_funding(self):
        """This board's forecast and funding exactly as stored. Flexible grants must never change it."""
        return self.js("JSON.stringify(JSON.parse(localStorage.getItem('signal-' + data.version))[index])")


def funding_flow(s):
    """Forecast, draft, edit, submit, experiment, restore, switch rounds, replay."""
    page, find = s.page, s.find
    page.goto(s.url + "#draft")
    buttons, selected = find("#board .pick[data-id]"), find('#board .pick[aria-pressed="true"]')
    expect(buttons).to_have_count(20)
    s.title("Predict the five busiest hotspots")
    s.layout()
    s.touch_targets()

    # The Funding lab works on its own before any forecast is locked.
    find('nav a[href="#lab"]').click()
    s.title(EXPLORER)
    s.page.goto(s.url + "#lab/rules")  # the fixed-rule comparison, one link from the lab's assumptions
    expect(find("#policy")).to_have_value("capped")
    expect(find("#sim .frank")).to_have_count(0)
    expect(find("#reference")).to_have_count(0)
    expect(find("#sim .rulestable tbody tr")).to_have_count(4)
    before = find("#sim").inner_text()
    find("#price").press("Home")
    find("#cost").press("End")
    expect(find("#sim")).not_to_have_text(before)
    find('.simbar [data-action="defaults"]').click()
    expect(find("#price")).to_have_value("2")
    find('#sim .rname[data-id="equal"]').click()
    expect(find("#policy")).to_have_value("equal")
    s.layout()
    s.touch_targets()
    find('main a[href="#draft"]').first.click()
    expect(buttons).to_have_count(20)

    # Forecast five, with a reload part way through.
    ids = [buttons.nth(i).get_attribute("data-id") for i in (0, 2, 4, 6, 8)]
    for count, site in enumerate(ids, 1):
        find(f'#board .pick[data-id="{site}"]').click()
        expect(selected).to_have_count(count)
        if count == 3:
            page.reload()
            expect(selected).to_have_count(3)
            assert set(selected.evaluate_all("els => els.map(e => e.dataset.id)")) == set(ids[:3])
    find('[data-action="lock"]:visible').first.click()
    expect(s.report()).to_contain_text("Who should get the 100 HNT?")
    score = find("#sheet:visible .big, #sidebar:visible .big").first.inner_text()
    s.layout()

    # Screen B. The draft starts as a copy of the forecast.
    find('.handoff [data-action="fund"]:visible').first.click()
    s.title(EDITOR)
    expect(find("#fundboard .pick.grant")).to_have_count(20)
    assert s.grants() == sorted(ids)
    s.count("5 of 5 · 100 of 100 HNT")
    expect(find(".tags")).to_contain_text("Recorded forecast")
    s.layout()
    s.touch_targets()
    s.shot("draft")
    if s.width == 1440:
        # Every width between the tested sizes too: one line for each site, and no heading over another.
        for width in (1150, 1100, 1041, 1040, 960, 900, 881, 880, 820, 768, 701, 700, 620, 541, 540):
            s.page.set_viewport_size({"width": width, "height": 850})
            wrong = s.js("""[...document.querySelectorAll('#fundboard .fundgrid')].flatMap(g => {
                const grid = g.getBoundingClientRect(), seen = [...g.children].filter(e => e.offsetWidth && (e.textContent.trim() || e.querySelector('svg')));
                const ink = seen.map(e => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return [e.textContent.trim().slice(0, 14) || e.className, b.width ? b : e.getBoundingClientRect()]; });
                const middle = b => (b.top + b.bottom) / 2, out = [];
                for (const [name, b] of ink) if (Math.abs(middle(b) - middle(grid)) > 6 || b.right > grid.right + 1) out.push(name + ' is off its line');
                for (let i = 1; i < ink.length; i++) if (ink[i][1].left < ink[i - 1][1].right) out.push(ink[i - 1][0] + ' touches ' + ink[i][0]);
                return out; })""")
            assert not wrong, f"The funding table at {width}px: {wrong[:6]}"
        s.page.set_viewport_size({"width": s.width, "height": s.height})
    if not s.phone:
        rows = s.js("[...document.querySelectorAll('#fundboard .row')].filter(r => r.getBoundingClientRect().bottom <= innerHeight).length")
        action = s.js("document.querySelector('#grantslip [data-action=fundrun]').getBoundingClientRect().bottom <= innerHeight")
        assert rows >= 8 and action, f"{rows} rows and action visible={action} at {s.width}×{s.height}"
        expect(find("#grantslip .slots li")).to_have_count(5)

    # A sixth site never evicts anyone silently. Escape cancels and focus returns.
    extra = [buttons_id for buttons_id in find("#fundboard .pick.grant").evaluate_all(
        "els => els.map(e => e.dataset.id)") if buttons_id not in ids]
    newcomer, other = extra[0], extra[1]
    find(f'#fundboard .pick.grant[data-id="{newcomer}"]').focus()
    page.keyboard.press("Enter")
    expect(find("#sheetTitle")).to_contain_text("replace?")
    expect(find("#sheet .swaplist button")).to_have_count(5)
    s.layout()
    s.touch_targets()
    if s.touch:
        box = find("#sheet").bounding_box()
        assert round(box["y"] + box["height"]) == s.height and round(box["width"]) == s.width, box
    else:
        assert round(find("#sheet").bounding_box()["width"]) == 420
    page.keyboard.press("Escape")
    expect(find("#sheet")).to_be_hidden()
    assert s.grants() == sorted(ids)
    assert s.js("document.activeElement.dataset.id") == newcomer

    # Keyboard swap: Enter opens the question, Enter on the first row answers it.
    page.keyboard.press("Enter")
    expect(find("#sheet .swaplist button").first).to_be_focused()
    page.keyboard.press("Enter")
    expect(find("#sheet")).to_be_hidden()
    assert s.draft() == [newcomer] + ids[1:], "the newcomer takes the same slot"
    assert s.js("[...chosen]") == ids, "the forecast is untouched"
    expect(s.slip(".swapnote")).to_contain_text("→")
    s.slip('[data-action="fundundo"]').click()
    assert s.draft() == ids
    s.close_sheet()

    # Four of five cannot be submitted, and a reload keeps the half-made draft.
    find(f'#fundboard .pick.grant[data-id="{ids[4]}"]').click()
    s.count("4 of 5 · 80 of 100 HNT")
    if s.phone:
        expect(find("#dock .primary")).to_have_text(re.compile("Review grants"))
        expect(find('#dock [data-action="fundrun"]')).to_have_count(0)
    else:
        expect(find('#grantslip [data-action="fundrun"]')).to_be_disabled()
        expect(find("#fundwhy")).to_contain_text("Add one more site")
    page.reload()
    s.title(EDITOR)
    assert s.draft() == ids[:4]
    s.count("4 of 5 · 80 of 100 HNT")

    # Clear, then load the forecast five again.
    s.slip('[data-action="fundclear"]').click()
    s.close_sheet()
    s.count("0 of 5 · 0 of 100 HNT")
    s.slip('[data-action="fundforecast"]').click()
    s.close_sheet()
    assert s.draft() == ids

    # First attempt: the same five as the forecast is one row, not two.
    s.run()
    expect(find("#attempt")).to_have_text("First attempt")
    expect(find("#sim .rulestable tbody tr")).to_have_count(5)
    expect(find("#sim .rulestable .same")).to_have_text("Same as forecast")
    expect(find("#sim .frank")).to_contain_text(re.compile(r"15,504|All tied"))
    expect(find(".tags")).to_contain_text(score.strip())
    expect(find("#reference")).to_have_value("equal")
    s.layout()
    s.touch_targets()
    first = s.lead()

    # Second attempt with one change. The first one is kept.
    find(f'{"#dock" if s.phone else ".fundhead"} [data-action="fundedit"]').click()
    s.title(EDITOR)
    s.swap(ids[0], newcomer)
    s.run()
    expect(find("#attempt")).to_contain_text("Retry · attempt 2")
    expect(find("#sim .rulestable tbody tr")).to_have_count(6)
    expect(find("#sim .firstline")).to_contain_text("First attempt")
    expect(find("#sim .change")).to_contain_text("→")
    s.shot("results")
    second = s.lead()

    # Cancel leaves the last submission exactly as it was.
    find(f'{"#dock" if s.phone else ".fundhead"} [data-action="fundedit"]').click()
    s.slip('[data-action="fundclear"]').click()
    s.close_sheet()
    s.slip('[data-action="fundcancel"]').click()
    s.title(RESULTS)
    assert s.lead() == second and s.js("[...fund.last.ids]") == [newcomer] + ids[1:]

    # Assumptions: the page does not jump, focus stays, and the label says "What if".
    find(".simbar").scroll_into_view_if_needed()
    y = s.js("scrollY")
    find("#price").press("Home")
    expect(find("#whatif")).to_contain_text("What if")
    expect(find("#sim .frank")).to_contain_text("All tied")
    expect(find("#sim .frank")).to_contain_text("Every lineup serves the same traffic at these settings")
    expect(find("#price")).to_be_focused()
    assert s.js("scrollY") == y, "moving a slider must not move the page"
    assert s.js("fund.first.set.price") == 2, "the first attempt keeps its own settings"
    s.layout()
    find('.simbar [data-action="defaults"]').click()
    expect(find("#whatif")).to_be_empty()
    assert s.lead() == second
    find("#cut").check()
    expect(find("#whatif")).to_contain_text("What if")
    find('.simbar [data-action="defaults"]').click()
    expect(find("#cut")).not_to_be_checked()

    # Compare with another rule, follow one site, open a ledger.
    verdict = find("#sim .verdict").inner_text()
    find("#reference").select_option("none")
    expect(find("#sim .verdict")).not_to_have_text(verdict)
    find('#sim .rname[data-id="equal"]').click()
    expect(find("#reference")).to_have_value("equal")
    expect(find("#sim .verdict")).to_have_text(verdict)
    find("#grants > summary").click()
    find('#grants [data-action="ledger"]').first.click()
    expect(find("#sheet .cash svg")).to_be_visible()
    expect(find("#sheet .story")).to_contain_text("Without a grant")
    s.layout()
    s.close_sheet()
    expect(find("#grants")).to_have_attribute("open", "")

    # Asking for the answer marks the next attempt, and never the first one.
    find('#sim [data-action="reveal"][data-id="swap"]').click()
    expect(find("#sim .answer")).to_be_visible()
    if find('#sim [data-action="tryswap"]').count():
        find('#sim [data-action="tryswap"]').click()
        s.title(EDITOR)
        s.run()
        expect(find("#attempt")).to_contain_text("Retry after seeing the answer · attempt 3")
    find('#sim .endbar [data-action="restorefirst"]').click()
    expect(find("#attempt")).to_have_text("First attempt")
    assert s.lead() == first and s.js("[...fund.last.ids]") == ids
    s.layout()

    # Reload, leave for another round and the Workshop, then come back.
    page.reload()
    s.title(RESULTS)
    assert s.lead() == first
    s.round(1)
    s.title(EXPLORER)
    assert s.js("fund.last === null && fund.draft === null"), "funding must not leak into another board"
    find('nav a[href="#learn"]').click()
    find('nav a[href="#lab"]').click()
    s.round(0)
    s.title(RESULTS)
    assert s.lead() == first
    page.go_back()
    page.go_forward()
    assert s.js("[...fund.last.ids]") == ids

    # The forecast result did not move, and replaying it asks first.
    find('nav a[href="#draft"]').click()
    expect(s.report()).to_contain_text(score.strip())
    expect(s.report().locator('[data-action="fundview"]')).to_be_visible()
    s.report().locator('[data-action="reset"]').click()
    expect(find("#sheetTitle")).to_have_text("Replay this forecast?")
    find('#sheet .quiet[data-action="close"]').click()
    assert s.js("locked && fund.last !== null")
    s.report().locator('[data-action="reset"]').click()
    find('#sheet [data-action="resetok"]').click()
    expect(selected).to_have_count(0)
    assert s.js("fund.last === null && fund.first === null && !locked")
    find('nav a[href="#lab"]').click()
    s.title(EXPLORER)

    # Workshop still hands its rule to the Challenge.
    find('nav a[href="#learn"]').click()
    find("#span").press("End")
    find('[data-action="stat"][data-id="peak"]').click()
    expect(find("#snippet")).to_contain_text("max(days[-14:])")
    s.layout()
    s.touch_targets()
    find('[data-action="use"]').click()
    expect(selected).to_have_count(5)
    s.layout()


def old_and_damaged_saves(s):
    """Saves from the earlier version still load. Broken ones are dropped safely."""
    page, find = s.page, s.find
    page.goto(s.url + "#draft")
    expect(find("#board .pick[data-id]")).to_have_count(20)
    key = s.js("'signal-' + data.version")
    ids = s.js("board.sites.slice(0, 5).map(x => x.id)")

    def load(state):
        page.evaluate("([k, v]) => localStorage.setItem(k, v)",
                      [key, state if isinstance(state, str) else json.dumps(state)])
        page.goto(s.url + "#draft")
        page.reload()
        expect(find("#board .pick[data-id]")).to_have_count(20)

    load({"0": {"chosen": ids, "locked": True}, "last": 0})                  # the old shape
    expect(find("main h1")).to_have_text("Week three, revealed")
    assert s.js("locked && [...chosen].length === 5 && fund.last === null && fund.draft === null")
    find('nav a[href="#lab"]').click()
    s.title(EDITOR)
    assert s.draft() == ids

    stranger = s.js("data.rounds[1].sites[0].id")
    for funding in ({"draft": [ids[0], ids[0], "nope"], "open": True},      # duplicates and unknown IDs
                    {"last": {"ids": ids[:4], "set": {"cost": 1.25, "price": 2, "cut": False}}},   # four, not five
                    {"last": {"ids": ids[:4] + [stranger], "set": {}}, "first": "x"},              # another board's site
                    "garbage", 7, None):
        load({"0": {"chosen": ids, "locked": True, "name": s.js("data.rounds[0].name"), "funding": funding}, "last": 0})
        assert s.js("locked && [...chosen].length === 5"), "a valid forecast survives bad funding data"
        assert s.js("fund.last === null && fund.first === null"), funding
        find('nav a[href="#lab"]').click()
        s.title(EDITOR)
        assert len(set(s.draft())) == len(s.draft()) <= 5 and set(s.draft()) <= set(s.js("board.sites.map(x => x.id)"))

    # Funding saved under one board's name is not read into another board.
    load({"0": {"chosen": ids, "locked": True, "name": "Some other board",
                "funding": {"last": {"ids": ids, "set": {"cost": 1.25, "price": 2, "cut": False}}}}, "last": 0})
    assert s.js("fund.last === null")

    for broken in ("{nope", "[]", "null", '{"0":{"chosen":"x","locked":true}}'):
        load(broken)
        expect(find('#board .pick[aria-pressed="true"]')).to_have_count(0)
        assert s.js("!locked")
    s.layout()


def stated_examples(s):
    """The numbers and sentences from the brief, read off the rendered page."""
    page, find = s.page, s.find
    page.goto(s.url + "#draft")
    page.evaluate("localStorage.clear()")
    page.reload()
    expect(find("#board .pick[data-id]")).to_have_count(20)

    # Heavy hitters: fund last week's leaders, then swap Aster for Neon.
    s.round(2)
    s.forecast(s.js("S.pick(board.sites, 'volume')"))
    expect(s.report()).to_contain_text("Your forecast ranked 19th. All five would have stayed online without a grant in this simulation.")
    find('.handoff [data-action="fund"]:visible').first.click()
    s.title(EDITOR)
    expect(find("#fundboard")).not_to_contain_text(re.compile("cannot open|closed|shortfall"))
    s.run()
    expect(find("#sim .outcome")).to_contain_text("0.00 GB")
    expect(find("#sim .outcome")).to_contain_text("92.24%")
    expect(find("#sim .outcome")).to_contain_text("15 of 20")
    expect(find("#sim .frank")).to_contain_text("Tied for #12,502")
    expect(find("#sim .tablenote")).to_contain_text(
        "15 of 20 sites stayed online through day 14 without grants. Six drew down their starting cash.")
    expect(find("#sim")).not_to_contain_text("cover their own costs")
    find("#grants > summary").click()
    find(f'#grants [data-action="ledger"][data-id="{s.site("Aspen")}"]').click()
    expect(find("#sheet .story")).to_contain_text(
        "Aspen stayed online for 14 days without a grant. Traffic fees fell $3.34 short of costs, so it used its starting cash.")
    expect(find("#sheet")).not_to_contain_text("covers its own costs")
    s.close_sheet()

    find(f'{"#dock" if s.phone else ".fundhead"} [data-action="fundedit"]').click()
    s.swap(s.site("Aster"), s.site("Neon"))
    expect(s.slip(".swapnote")).to_contain_text("Aster → Neon")
    s.run()
    for text in ("+97.88 GB", "Additional traffic served vs no grants", "94.78%", "16 of 20", "+1 vs no grants", "+10"):
        expect(find("#sim .outcome")).to_contain_text(text)
    expect(find("#sim .frank")).to_contain_text("Tied for #4,312")
    expect(find("#sim .frank")).to_contain_text("15,504")
    expect(find(".tags")).to_contain_text("44.53% · #19")
    expect(find("#sim .verdict")).to_have_text("Equal shares serves 107.33 GB more than your grants (+2.79 percentage points).")
    movers = find("#sim .mover")
    expect(movers.nth(0)).to_contain_text(re.compile(r"Grove\s*\+94\.22 GB"))
    expect(movers.nth(1)).to_contain_text(re.compile(r"Neon\s*−93\.33 GB"))
    if s.width == 390:
        top = s.js("document.querySelector('#dock').getBoundingClientRect().top")
        seen = s.js("""['.lead', '#price', '#cost', '.rulestable tbody tr:nth-child(2)'].map(q =>
            document.querySelector(q).getBoundingClientRect().bottom)""")
        assert all(0 < b <= top for b in seen), f"first phone screen must show outcome, controls and two rows: {seen} vs {top}"
    s.shot("heavy-hitters-results")

    find('#sim [data-action="reveal"][data-id="five"]').click()
    expect(find("#sim .answer")).to_contain_text("298.55 GB")
    find('#sim [data-action="tryfive"]').click()
    s.title(EDITOR)
    s.shot("heavy-hitters-draft")
    s.run()
    for text in ("+298.55 GB", "100%", "20 of 20", "+30"):
        expect(find("#sim .outcome")).to_contain_text(text)
    expect(find("#sim .frank dd")).to_have_text("#1")
    expect(find("#attempt")).to_contain_text("Retry after seeing the answer")
    expect(find(".tags")).to_contain_text("44.53% · #19")
    find('nav a[href="#draft"]').click()
    expect(s.report()).to_contain_text("44.53%")
    s.close_sheet()

    # Middle mile: the gap is explained with signed gains and losses, not one pivot site.
    s.round(1)
    s.forecast(s.js("S.pick(board.sites, 'volume')"))
    find('.handoff [data-action="fund"]:visible').first.click()
    s.run()
    expect(find("#sim .verdict")).to_contain_text("Equal shares serves 138.72 GB more than your grants")
    expect(find("#sim .verdictbox")).to_contain_text("It gains 176.95 GB across 15 sites and gives up 38.23 GB across 3.")
    movers = find("#sim .mover")
    expect(movers.nth(0)).to_contain_text(re.compile(r"Biggest gain · Equal shares\s*River\s*\+18\.33 GB"))
    expect(movers.nth(1)).to_contain_text(re.compile(r"Largest sacrifice · Equal shares\s*Birch\s*−22\.49 GB"))
    expect(find("#sim .tablenote")).to_contain_text("No site stayed online through day 14 without grants.")

    # Every board opens, drafts and scores without an error.
    for index in range(6):
        s.round(index)
        if not s.js("locked"):
            s.forecast(s.js("S.pick(board.sites, 'growth')"))
            find('.handoff [data-action="fund"]:visible').first.click()
            s.run()
        else:
            s.close_sheet()
            find('nav a[href="#lab"]').click()
        s.title(RESULTS)
        expect(find("#sim .frank")).to_contain_text("15,504")
        expect(find("#sim .rulestable tbody tr").last).to_contain_text("No grants")
        s.layout()


def flexible_grants(s):
    """Flexible grants: when it opens, editing, undo, budgets, both walkthroughs and saved state."""
    page, find = s.page, s.find
    page.goto(s.url + "#draft")
    page.evaluate("localStorage.clear()")
    page.reload()
    expect(find("#board .pick[data-id]")).to_have_count(20)
    out, note, preview = find("#flexout"), find("#flexnote"), find("#flexpreview")
    served = find("#flexout .facts2 > div").first.locator("dd")

    # Closed until a funding draft is submitted. A typed link gets no further.
    page.goto(s.url + "#lab/flex")
    s.title(EXPLORER)
    assert page.url.endswith("#lab"), page.url
    expect(find('[data-action="flex"], #flexgoal, #flextable')).to_have_count(0)
    s.round(2)
    s.forecast(s.js("S.pick(board.sites, 'volume')"))
    s.close_sheet()
    page.goto(s.url + "#lab/flex")
    s.title(EDITOR)
    assert page.url.endswith("#lab"), page.url
    expect(find('[data-action="flex"], #flexgoal, #flextable')).to_have_count(0)
    s.run()

    # The results say what the rank leaves out, and offer the way in.
    expect(find("#sim .frank dt")).to_have_text("Five-grant rank")
    strip = find("#sim .flexcta")
    for text in ("205.22 GB behind equal shares.", "Equal shares is not one of them", "Both scores stay as they are."):
        expect(strip).to_contain_text(text)
    expect(strip.locator('[data-action="flex"]')).to_contain_text("Try flexible grants")
    s.layout()
    s.touch_targets()
    s.shot("results-with-flexible-entry")
    find("#price").press("ArrowRight")                  # the settings in use come along on first entry
    expect(find("#price")).to_have_value("2.25")
    heavy_funding = s.saved_funding()
    five = {"Jade": 20, "Terra": 20, "Lake": 20, "Mars": 20, "Aster": 20}
    optimum = {"Fern": 1, "Grove": 3, "Neon": 6, "Kestrel": 2, "Sage": 1}

    # First entry: the submitted five at 20 HNT each, labelled as unranked exploration.
    s.enter_flex()
    assert page.url.endswith("#lab/flex")
    expect(find('output[for="fprice"]')).to_have_text("$2.25")
    if s.width == 390:                                  # as the screen first opens, before any action
        top = s.js("document.querySelector('#dock').getBoundingClientRect().top")
        seen = s.js("""['.budgetpick', '#flexout .lead', '#flexout .vsequal dd', '#flextable .row .stepper'].map(q =>
            document.querySelector(q).getBoundingClientRect().bottom)""")
        assert all(0 < b <= top for b in seen), f"first phone screen: budget, result, equal gap and a grant control: {seen} vs {top}"
    find('.flexbar [data-action="flexdefaults"]').click()
    expect(find('output[for="fprice"]')).to_have_text("$2.00")
    for text in ("Simulation · Sep 7–20", "Exploration · No rank", "Recorded forecast", "44.53% · #19", "Five-grant rank · tied #12,502"):
        expect(find(".flexhead .tags")).to_contain_text(text)
    expect(find("#flextable .row")).to_have_count(20)
    expect(find("#flextable .row.selected")).to_have_count(5)
    assert s.plan() == five
    for text in ("0.00 GB", "92.24%", "15 of 20", "205.22 GB behind"):
        expect(out).to_contain_text(text)
    s.budget("100 scheduled · 0 left to allocate")
    expect(find('.budgetpick [aria-pressed="true"]')).to_have_text("100")
    expect(find(".flexrules tbody tr")).to_have_count(8)
    s.layout()
    s.touch_targets()
    if s.phone:
        fixed = s.js("""[...document.querySelectorAll('body *')].filter(e => {
            const css = getComputedStyle(e);
            return css.position === 'fixed' && css.opacity !== '0' && e.getBoundingClientRect().height > 0;
        }).map(e => e.id)""")
        assert fixed == ["dock"], f"one fixed bar on a phone, found {fixed}"

    # The suggestion is only a preview until it is applied.
    for text in ("20 of 20 online", "13 of 100 HNT scheduled", "+298.55 GB vs your plan", "Applying changes 10 sites"):
        expect(preview).to_contain_text(text)
    expect(find("#flexpreview .score")).to_have_text("100%")
    expect(find("#flextable .hint span")).to_have_count(10)
    assert s.plan() == five
    find("#flexapply").click()
    assert s.plan() == optimum
    for text in ("+298.55 GB", "20 of 20", "13.00 actually paid", "0.00 scheduled but unpaid"):
        expect(out).to_contain_text(text)
    expect(served).to_have_text("100%")
    s.budget("13 scheduled · 87 left to allocate")
    expect(note).to_contain_text("Applied the suggested plan. 10 sites changed.")
    expect(note.locator('[data-action="flexundo"]')).to_be_visible()
    expect(preview).to_contain_text("Last applied · 10 sites changed")
    expect(find("#flexapply")).to_be_disabled()
    names = find("#flextable .row .inspect b").all_inner_texts()
    assert set(names[:5]) == set(optimum), f"funded rows lead after a whole-plan change: {names[:6]}"

    # Walkthrough A. A price shock replays the same grants. Nothing is optimized again.
    find("#fprice").press("ArrowLeft")
    expect(find('output[for="fprice"]')).to_have_text("$1.75")
    for text in ("+206.02 GB", "97.59%", "19 of 20", "12.14 actually paid", "0.86 scheduled but unpaid", "2.17 GB ahead"):
        expect(out).to_contain_text(text)
    s.budget("13 scheduled · 87 left to allocate")
    assert s.plan() == optimum
    assert find("#flextable .row .inspect b").all_inner_texts() == names, "rows hold their order while assumptions change"
    expect(preview).to_contain_text("Applying changes 1 site")
    expect(preview).to_contain_text("Neon 6 → 7")
    neon = s.site("Neon")
    panel = s.inspect(neon)
    for text in ("11 of 14 days open · closed day 12",
                 "On the morning of day 12 Neon held $0.98 after its $0.75 installment, $0.27 short of the $1.25 daily cost. It closed and missed 92.53 GB.",
                 "5.14 of 6 HNT paid ($9.00). 0.86 HNT stayed unpaid.",
                 "+92.53 GB · +3 days open · online on day 14", "7 HNT (1 more)", "−2.17 GB · −3 days open"):
        expect(panel).to_contain_text(text)
    s.layout()
    s.touch_targets()
    s.shot("flexible-price-shock-neon")
    if s.phone:
        sheetbox = find("#sheet .amt")
        sheetbox.fill("2.5")
        sheetbox.press("Enter")
        expect(find("#sheetnote")).to_contain_text("is not a whole number of HNT. Neon stays at 6.")
        expect(sheetbox).to_have_value("6")
        sheetbox.fill("5")
        find('#sheet .bigstep [data-d="1"]').click()        # leaving the box commits 5, then the tap adds one
        expect(sheetbox).to_have_value("6")
        expect(find("#sheetnote")).to_have_text("87 of 100 HNT left to allocate")
        find('#sheet .bigstep [data-d="1"]').click()
        expect(sheetbox).to_have_value("7")
        expect(find("#sheet .flexsheet")).to_contain_text("Neon opened all 14 days.")
        s.close_sheet()
        assert s.js("document.activeElement.dataset.action") == "flexsite", "focus returns to the row that opened the sheet"
    else:
        find(f'#flextable .row[data-site="{neon}"] [data-d="1"]').click()
    for text in ("+298.55 GB", "20 of 20", "14.00 actually paid"):
        expect(out).to_contain_text(text)
    expect(served).to_have_text("100%")
    s.budget("14 scheduled · 86 left to allocate")
    expect(find("#flexsite")).to_contain_text("Neon opened all 14 days. Its tightest morning was day 12, with $2.48 against the $1.25 cost.")
    expect(find("#flexapply")).to_be_disabled()

    # Typing an amount. Enter commits, Escape cancels, and a bad value changes nothing.
    box = find(f'#flextable .row[data-site="{neon}"] .amt')
    for bad in ("6.5", "-3", "abc", "1e1", " "):
        box.fill(bad)
        box.press("Enter")
        expect(box).to_have_value("7")
        expect(box).to_have_attribute("aria-invalid", "true")
        expect(note).to_contain_text("Neon stays at 7.")
        assert s.plan() == {**optimum, "Neon": 7}, bad
    box.fill("95")
    box.press("Enter")
    expect(note).to_have_text("95 HNT for Neon would schedule 102 of 100 HNT. It can take at most 93.")
    expect(box).to_have_value("7")
    box.fill("9")
    box.press("Escape")
    expect(box).to_have_value("7")
    assert s.plan()["Neon"] == 7
    scroll = s.js("scrollY")
    box.fill("8")
    box.press("Enter")
    s.budget("15 scheduled · 85 left to allocate")
    assert s.js("document.activeElement.classList.contains('amt') && document.activeElement.dataset.id") == neon
    assert abs(s.js("scrollY") - scroll) < 2, "an edit must not move the page"
    box.fill("7")
    box.press("Tab")
    s.budget("14 scheduled · 86 left to allocate")
    box.press("ArrowUp")
    expect(box).to_have_value("8")
    box.press("ArrowDown")
    expect(box).to_have_value("7")
    s.undo()
    expect(box).to_have_value("8")
    expect(note).to_contain_text("Undid: Neon 8 → 7")
    s.undo()
    expect(box).to_have_value("7")

    # Whole-plan actions are one undo step each.
    find('#flextable [data-action="flexequal"]').click()
    assert s.plan() == {x: 5 for x in s.js("board.sites.map(x => x.name)")}
    s.budget("100 scheduled · 0 left to allocate")
    expect(find("#flexout .vsequal dd")).to_have_text("Tied")
    expect(find('#flextable .row [data-d="1"][aria-disabled="true"]')).to_have_count(20)
    # Playwright will not press a control marked aria-disabled. A person still can, and gets a reason.
    find(f'#flextable .row[data-site="{neon}"] [data-d="1"]').click(force=True)
    expect(note).to_contain_text("All 100 HNT are scheduled.")
    assert s.plan()["Neon"] == 5
    expect(find("#flexsite .marg")).to_contain_text("Hypothetical")
    s.undo()
    assert s.plan() == {**optimum, "Neon": 7}
    find('#flextable [data-action="flexclear"]').click()
    assert s.plan() == {}
    s.budget("0 scheduled · 100 left to allocate")
    expect(find('#flextable .row [data-d="-1"][aria-disabled="true"]')).to_have_count(20)
    expect(out).to_contain_text("0.00 GB")
    find('#flextable [data-action="flexfive"]').click()
    assert s.plan() == five

    # Assumptions: the grants stay, and Undo brings the old settings back.
    find("#fcut").check()
    expect(out).to_contain_text("50.00 actually paid")
    expect(out).to_contain_text("50.00 scheduled but unpaid")
    assert s.plan() == five
    find("#fcut").uncheck()
    find('.flexbar [data-action="flexdefaults"]').click()
    expect(find('output[for="fprice"]')).to_have_text("$2.00")
    expect(note).to_contain_text("Your grants are unchanged.")
    assert s.plan() == five
    s.undo()
    expect(find('output[for="fprice"]')).to_have_text("$1.75")
    expect(find("#fprice")).to_have_value("1.75")

    # A smaller budget never rescales the plan. It says what to remove and offers a clean start.
    find('.budgetpick [data-id="40"]').click()
    expect(find("#sheetTitle")).to_have_text("This plan does not fit 40 HNT")
    expect(find("#sheet")).to_contain_text("Your plan schedules 100 HNT. Remove 60 HNT to fit a 40 HNT budget")
    s.layout()
    s.touch_targets()
    find('#sheet .wide[data-action="close"]').click()
    expect(find('.budgetpick [aria-pressed="true"]')).to_have_text("100")
    assert s.plan() == five
    find('.budgetpick [data-id="40"]').click()
    find('#sheet [data-action="flexbudgetnew"]').click()
    expect(find("#sheet")).to_be_hidden()
    s.budget("0 scheduled · 40 left to allocate")
    expect(find('.budgetpick [aria-pressed="true"]')).to_have_text("40")
    expect(find(".flexrules")).to_contain_text("2 to each of the 20 sites")
    expect(find(".flexrules")).to_contain_text("All 40 HNT · 8 each to")
    box.fill("41")
    box.press("Enter")
    expect(note).to_contain_text("would schedule 41 of 40 HNT")
    box.fill("40")
    box.press("Enter")
    s.budget("40 scheduled · 0 left to allocate")
    find('.budgetpick [data-id="60"]').click()          # a larger budget always fits
    expect(note).to_contain_text("Budget is now 60 HNT. Your grants are unchanged.")
    s.budget("40 scheduled · 20 left to allocate")
    s.undo()
    s.undo()
    s.undo()
    expect(find('.budgetpick [aria-pressed="true"]')).to_have_text("100")
    assert s.plan() == five
    assert s.saved_funding() == heavy_funding, "flexible grants must not touch the forecast or the funding results"

    # Walkthrough B, on Middle mile, starting from the best five.
    s.round(1)
    s.title(EXPLORER)
    assert page.url.endswith("#lab"), page.url
    s.forecast(s.js("P.bestFive(P.payoffs(P.visible(board.sites), F.defaults), 100)"))
    find('.handoff [data-action="fund"]:visible').first.click()
    s.run()
    expect(find("#sim .frank dd")).to_have_text("#1")
    for text in ("134.84 GB behind equal shares.", "so even first place can serve less."):
        expect(find("#sim .flexcta")).to_contain_text(text)
    s.enter_flex()
    for text in ("+102.16 GB", "49.92%", "5 of 20", "134.84 GB behind"):
        expect(out).to_contain_text(text)
    mine = s.plan()
    for minimum, share in {13: "94.12%", 14: "94.07%", 15: "93.60%", 16: "93.40%", 17: "93.08%"}.items():
        s.slide("#fmin", minimum)
        expect(find("#flexpreview .score")).to_have_text(share)
        expect(preview).to_contain_text(f"{minimum} of 20 online")
        expect(find("#flexapply")).to_be_enabled()
        assert s.plan() == mine, "moving the slider must not change the grants"
    for text in ("+182.68 GB vs your plan", "Keeping at least 17 online costs 4.44 GB, or 1.05 percentage points of traffic"):
        expect(preview).to_contain_text(text)
    for minimum in (18, 19, 20):
        s.slide("#fmin", minimum)
        expect(preview).to_contain_text("Out of reach at these settings.")
        expect(preview).to_contain_text(
            f"No plan within 100 HNT keeps {minimum} sites online on day 14. The most any plan can keep is 17. Your grants are unchanged.")
        expect(find("#flexapply")).to_be_disabled()
        expect(find(".flexrules")).to_contain_text(f"No plan keeps {minimum} online within 100 HNT")
        assert s.plan() == mine
    expect(find("#fcurve .curve")).to_have_attribute("aria-label", re.compile(r"17 93\.08%, 18 out of reach"))
    s.slide("#fmin", 17)
    find("#flexapply").click()
    for text in ("+284.84 GB", "93.08%", "17 of 20", "99.43 actually paid", "0.57 scheduled but unpaid", "47.84 GB ahead"):
        expect(out).to_contain_text(text)
    s.budget("100 scheduled · 0 left to allocate")
    expect(note).to_contain_text(re.compile(r"Applied the suggested plan\. \d+ sites changed\."))
    expect(find(".flexrules")).to_contain_text("Same allocation as by traffic")
    s.layout()
    s.touch_targets()
    s.shot("flexible-middle-mile-17-online")
    find("#flexmore").scroll_into_view_if_needed()
    for detail in find("#flexmore details").all():
        detail.locator("summary").click()
    expect(find("#flexpaid")).to_contain_text("0 of 100 HNT left to allocate.")
    expect(find("#flexpaid .sum")).to_contain_text("99.43")
    s.layout()
    s.shot("flexible-comparisons")

    # The plan survives a reload, and the way back shows the same submission.
    middle = s.plan()
    page.reload()
    s.title(FLEX)
    assert s.plan() == middle
    expect(find("#fmin")).to_have_value("17")
    expect(out).to_contain_text("+284.84 GB")
    find('.flexhead [data-action="flexback"]').click()
    s.title(RESULTS)
    assert page.url.endswith("#lab"), page.url
    expect(find("#sim .frank dd")).to_have_text("#1")
    expect(find('#sim .flexcta [data-action="flex"]')).to_contain_text("Continue flexible grants")

    # Each board keeps its own plan. Editing the five grants keeps the plan too.
    s.round(2)
    s.title(RESULTS)
    assert s.saved_funding() == heavy_funding
    find(f'{"#dock" if s.phone else ".fundhead"} [data-action="fundedit"]').click()
    s.swap(s.site("Aster"), s.site("Neon"))
    s.run()
    s.enter_flex()
    assert s.plan() == five
    expect(find('output[for="fprice"]')).to_have_text("$1.75")
    find('#flextable [data-action="flexfive"]').click()
    swapped = {k: v for k, v in {**five, "Neon": 20}.items() if k != "Aster"}
    assert s.plan() == swapped

    # A damaged or foreign flexible save is dropped. The forecast and funding are not.
    key = s.js("'signal-flex-' + data.version")
    good = s.js(f"localStorage.getItem('{key}')")
    assert set(json.loads(good)) == {"1", "2"}
    funding = s.saved_funding()
    for bad in ("garbage", "[]", "null", json.dumps({"2": {"v": 99}}), json.dumps({"2": "x"}),
                json.dumps({"2": json.loads(good)["1"]})):            # another board's plan
        page.evaluate("([k, v]) => localStorage.setItem(k, v)", [key, bad])
        page.reload()
        s.title(FLEX)
        assert s.js("locked && fund.last !== null && fund.first !== null"), bad
        assert s.saved_funding() == funding, bad
        assert s.plan() == swapped, bad
        s.budget("100 scheduled · 0 left to allocate")
    page.evaluate("([k, v]) => localStorage.setItem(k, v)", [key, good])
    page.reload()
    s.title(FLEX)

    # Replaying a forecast says that its flexible plan goes too, and clears only that one.
    s.round(1)
    s.title(FLEX)                       # the round picker keeps you in flexible grants when that board has it open
    assert s.plan() == middle
    find('nav a[href="#draft"]').click()
    s.report().locator('[data-action="reset"]').click()
    expect(find("#sheet")).to_contain_text("Your flexible grants plan for this board is linked to them and will be cleared too.")
    find('#sheet [data-action="resetok"]').click()
    expect(find('#board .pick[aria-pressed="true"]')).to_have_count(0)
    assert s.js("flex === null && !locked")
    assert set(json.loads(s.js(f"localStorage.getItem('{key}')"))) == {"2"}
    page.goto(s.url + "#lab/flex")
    s.title(EXPLORER)
    s.layout()


def damaged_save_roots(s):
    """A saved value that is not an object at all. The first pick used to throw.
    Now the page opens clean, a pick is saved, and it is still there after a reload."""
    page, find = s.page, s.find
    page.goto(s.url + "#draft")
    expect(find("#board .pick[data-id]")).to_have_count(20)
    key = s.js("'signal-' + data.version")
    first, second = s.js("board.sites.slice(0, 2).map(x => x.id)")

    def plant(text):
        page.evaluate("([k, v]) => localStorage.setItem(k, v)", [key, text])
        page.goto(s.url + "#draft")
        page.reload()
        expect(find("#board .pick[data-id]")).to_have_count(20)

    for raw in ("true", "7", '"oops"', "[]", "null", "{nope", '{"last":"x"}', '{"0":7}'):
        plant(raw)
        expect(find('#board .pick[aria-pressed="true"]')).to_have_count(0)
        find(f'#board .pick[data-id="{first}"]').click()
        expect(find('#board .pick[aria-pressed="true"]')).to_have_count(1)
        assert not s.errors, f"a pick after the saved value {raw}: {s.errors}"
        stored = json.loads(s.js(f"localStorage.getItem('{key}')"))
        assert isinstance(stored, dict) and stored["0"]["chosen"] == [first] and stored["last"] == 0, (raw, stored)
        page.reload()
        expect(find("#board .pick[data-id]")).to_have_count(20)
        expect(find(f'#board .pick[data-id="{first}"]')).to_have_attribute("aria-pressed", "true")
        expect(find('#board .pick[aria-pressed="true"]')).to_have_count(1)

    # One good board among bad entries: the good one is kept, the rest are dropped.
    name = s.js("data.rounds[1].name")
    theirs = s.js("data.rounds[1].sites.slice(0, 2).map(x => x.id)")
    plant(json.dumps({"0": True, "1": {"chosen": theirs, "locked": False, "name": name},
                      "2": {"chosen": "x"}, "3": "oops", "9": {"chosen": []}, "last": 1}))
    assert s.js("index") == 1 and s.js("[...chosen]") == theirs
    s.round(0)
    expect(find('#board .pick[aria-pressed="true"]')).to_have_count(0)
    find(f'#board .pick[data-id="{second}"]').click()
    stored = json.loads(s.js(f"localStorage.getItem('{key}')"))
    assert sorted(k for k in stored if k != "last") == ["0", "1"], stored
    assert stored["1"]["chosen"] == theirs and stored["0"]["chosen"] == [second]
    assert not s.errors, s.errors
    s.layout()


def shortfall_under_a_cent(s):
    """Copper with 5 HNT on Underdogs misses its day-10 cost by less than a cent.
    The sentence must not say it held $1.25 and was $0.00 short of $1.25."""
    page, find = s.page, s.find
    page.goto(s.url + "#lab")
    s.title(EXPLORER)
    s.round(3)
    assert s.js("board.name") == "Underdogs"
    s.forecast(s.js("S.pick(board.sites, 'volume')"))
    s.close_sheet()
    page.goto(s.url + "#lab/flex")
    s.title(EDITOR)
    s.run()
    s.enter_flex()
    find('#flextable [data-action="flexequal"]').click()
    assert s.plan()["Copper"] == 5
    panel = s.inspect(s.site("Copper"))
    expect(panel).to_contain_text("On the morning of day 10 Copper held just under $1.25 after its $0.71 installment, "
                                  "less than $0.01 short of the $1.25 daily cost. It closed and missed 3.38 GB.")
    expect(panel).not_to_contain_text("$0.00 short")
    s.layout()
    s.touch_targets()


def replay_shot(s, name):
    if REPLAY_SHOTS:
        Path(REPLAY_SHOTS).mkdir(parents=True, exist_ok=True)
        s.page.screenshot(path=str(Path(REPLAY_SHOTS) / f"{name}-{s.width}x{s.height}.png"), full_page=True)


def week_three_replay(s):
    """The optional replay. Three scenarios, each at this session's screen size.

      1. A fresh visitor. The notice, six boards added together, then the
         made-up practice board. No real hotspot is named and the named
         example cannot be reached, even by a click that should not exist.
      2. A player who has revealed Open field. The named example is offered,
         opens when asked for, and is gone again on every return to the page.
         Resetting the forecast takes the permission away.
      3. The page opened directly by its address, with and without a
         revealed board.

    WRITTEN 2026-12-30 AND NOT YET RUN. These three scenarios were rewritten
    for the permission and practice-board flow on a machine with no Chromium.
    Run this file in a real browser before trusting any of them.

    What is checked about the saved game: the replay never writes, removes or
    clears it. It is NOT checked that nothing is read, because the game does
    read its save: when it starts, and again each time this page opens, to see
    which boards the player has revealed.
    """
    page, find = s.page, s.find
    counts = find("#afternums dd:not(.aftergb)")
    spy_script = """() => {
        window.storageCalls = [];
        for (const name of ['getItem', 'setItem', 'removeItem', 'clear', 'key']) {
            const real = Storage.prototype[name];
            Storage.prototype[name] = function (...args) {
                window.storageCalls.push(name + ' ' + args[0]);
                return real.apply(this, args);
            };
        }
    }"""

    def stored():
        return s.js("JSON.stringify([Object.entries(localStorage).sort(), Object.entries(sessionStorage).sort()])")

    def spy():
        """From now on, write down every call the page makes to browser storage."""
        page.evaluate(spy_script)

    def only_reads(game, flexible):
        """Every storage call so far was a read of one of the game's own two keys.
        No write, no removal, no clear."""
        calls = s.js("window.storageCalls")
        assert all(c in ("getItem " + game, "getItem " + flexible) for c in calls), calls
        return calls

    def focused(what):
        """Keyboard focus is where it should be, and it can be seen."""
        assert s.js("document.activeElement.id || document.activeElement.dataset.value") == what, what
        assert s.js("document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle") == "solid", what

    def key(selector, name):
        find(selector).focus()
        page.keyboard.press(name)

    def nothing_real(real_names):
        """No real hotspot name and nothing from the named example is on the
        replay page: not in its text, and not in what a screen reader is told."""
        text = find("#after").inner_text()
        labels = " ".join(s.js("[...document.querySelectorAll('#after [aria-label]')].map(e => e.getAttribute('aria-label'))"))
        for name in real_names:
            assert not re.search(r"\b" + re.escape(name) + r"\b", text + " " + labels), name
        for secret in ("12.48 GB", "44.27", "272.38", "316.66", "$0.97", "$2.97", "$1.95", "$3.95", "GB: reported"):
            assert secret not in text, secret

    def forged_click():
        """A click on a button for the named example that the page never drew.
        The action itself must refuse it."""
        page.evaluate("""() => {
            const b = document.createElement('button');
            b.dataset.after = 'example';
            document.querySelector('#after').append(b);
            b.click();
            b.remove();
        }""")

    # ------------------------------------------------------------------
    # Scenario 1 of 3: a fresh visitor, nothing revealed.
    # (Written 2026-12-30, not yet run.)
    # ------------------------------------------------------------------

    # The way in is on the first screen, without scrolling.
    page.goto(s.url + "#draft")
    expect(find("#board .pick[data-id]")).to_have_count(20)
    real_names = s.js("data.rounds.flatMap(b => b.sites.map(x => x.name))")
    game, flexible = s.js("'signal-' + data.version"), s.js("'signal-flex-' + data.version")
    challenge = find("main").inner_text()
    entry = find('.afterentry a[href="#after"]')
    expect(entry).to_be_visible()
    expect(entry).to_contain_text(REPLAY)
    assert not re.search(r"\d", find(".afterentry").inner_text().replace(REPLAY, "")), "no figure beside the link"
    box = entry.bounding_box()
    assert box["y"] >= 0 and box["y"] + box["height"] <= s.height, f"the replay link is on the first screen at {s.width}px: {box}"
    s.layout()
    s.touch_targets()
    before = stored()
    spy()
    key('.afterentry a[href="#after"]', "Enter")
    assert page.url.endswith("#after"), page.url
    s.title(REPLAY)
    assert page.title() == "Deflate · After day 14"

    # Step 0: a notice. Nothing from week three is on the page yet.
    expect(find('[data-after="show"]')).to_be_visible()
    expect(find("#after svg, #afterday, #afternums, #afterstrip")).to_have_count(0)
    notice = find("main").inner_text()
    for text in ("Sep 21–27", "week the Challenge asks you to forecast", "Nothing here is saved",
                 "reported Helium Mobile usage", "is simulated",
                 "Only the fewest and most plans used week three to choose their grants",
                 "The original plan did not use week three", "The six boards were also picked with hindsight",
                 "made up, not Helium data", "only after you have revealed week three on that board"):
        assert text in notice, text
    for secret in ("2,808.29", "18, 28", "Flint", "Quartz", "Open field", "44.27", "Demo A", "Demo B"):
        assert secret not in notice, secret
    s.layout()
    s.touch_targets()
    replay_shot(s, "week-three-0-notice")

    # Step 1: six boards added together. Day 14 first, and no real hotspot is named.
    key('[data-after="show"]', "Enter")
    expect(find("#afterday")).to_have_value("14")
    assert s.js("document.activeElement.id") == "afterhead", "focus moves to the heading of the new step"
    expect(counts).to_have_text(["108", "108", "108"])
    expect(find("#afterplot polyline")).to_have_count(1)
    expect(find("#afterdayout")).to_have_text("Day 14 · Sep 20")
    expect(find("#afterread")).to_contain_text("594.57 HNT paid, 7,825.46 GB served and 108 of 120 hotspots online")
    for text in ("Traffic: reported", "Closures: simulated", "Fewest and most: picked with hindsight"):
        expect(find(".afterfig .tags")).to_contain_text(text)
    expect(find("#afternums")).to_have_attribute("aria-live", "polite")
    expect(find("#afterread")).to_have_attribute("aria-live", "polite")
    expect(find("#afterplot svg")).to_have_attribute("role", "img")
    expect(find("#afterplot svg")).to_have_attribute("aria-label", re.compile(r"through day 14\. .*110, 108\.$"))
    # Part 2 is the practice board, and there is no button for the named example.
    expect(find("#aftermovehead")).to_have_text("Move one HNT from Demo A to Demo B.")
    expect(find("#afterstrip li")).to_have_count(7)
    expect(find('[data-after="move"]')).to_have_count(2)
    expect(find('[data-after="example"]')).to_have_count(0)
    for text in ("Made up, not Helium data", "GB: made up", "Open or closed: simulated",
                 "Every number on this practice board is made up"):
        expect(find(".aftermove")).to_contain_text(text)
    expect(find(".aftergate")).to_contain_text("A real example from the Open field board opens after you reveal week three on that board")
    # Each of the three statements is on the page once, in the notes.
    for text in ("Each site starts with", "No one could have picked them in advance"):
        assert find("#after").inner_text().count(text) == 1, text
    nothing_real(real_names)
    s.layout()
    s.touch_targets()
    replay_shot(s, "week-three-1-day-14")

    # The slider from the keyboard. Focus stays on it, because it is never rebuilt.
    key("#afterday", "ArrowRight")
    expect(find("#afterday")).to_have_value("15")
    focused("afterday")
    expect(find("#afterdayout")).to_have_text("Day 15 · Sep 21")
    expect(find("#afterphase")).to_have_text("Grants ended 1 day ago")
    expect(find("#afterday")).to_have_attribute("aria-valuetext", "Day 15, Sep 21. Grants ended 1 day ago.")
    expect(counts).to_have_text(["72", "80", "74"])
    expect(find("#afterplot polyline")).to_have_count(4)
    expect(find('[data-after="day"][data-value="15"]')).to_have_attribute("aria-pressed", "true")
    expect(find('[data-after="day"][aria-pressed="true"]')).to_have_count(1)
    assert "2,808.29" not in find("main").inner_text(), "week-three totals wait for day 21"
    page.keyboard.press("End")
    expect(find("#afterday")).to_have_value("21")
    focused("afterday")
    expect(counts).to_have_text(["18", "28", "40"])
    for text in ("2,225.30 GB", "2,808.29 GB", "2,934.98 GB"):
        expect(find("#afternums")).to_contain_text(text)
    expect(find("#afterread")).to_contain_text("18, 28 or 40 hotspots are online, a gap of 22")
    expect(find("#afterread")).to_contain_text("Only the fewest and most plans were picked with hindsight")
    expect(find("#afterplot svg")).to_have_attribute("aria-label", re.compile(r"through day 21\. .*40, 40, 40\.$"))
    expect(find("#afterplot .dot")).to_have_count(3)
    s.layout()
    s.touch_targets()
    replay_shot(s, "week-three-2-day-21")
    page.keyboard.press("Home")
    expect(find("#afterday")).to_have_value("14")
    expect(counts).to_have_text(["108", "108", "108"])

    # The three buttons, with Space and with Enter. Focus stays on the button pressed.
    key('[data-after="day"][data-value="21"]', "Space")
    expect(find("#afterday")).to_have_value("21")
    expect(find('[data-after="day"][data-value="21"]')).to_have_attribute("aria-pressed", "true")
    focused("21")
    key('[data-after="day"][data-value="15"]', "Enter")
    expect(find("#afterday")).to_have_value("15")
    expect(find("#afterdayout")).to_have_text("Day 15 · Sep 21")
    focused("15")
    s.slide("#afterday", 21)                              # and a drag
    expect(counts).to_have_text(["18", "28", "40"])

    # The practice board, original plan first.
    expect(find("#aftergain")).to_have_text("+0.00 GB in days 15–21")
    expect(find("#afterstrip li.open")).to_have_count(1)
    expect(find("#afterstrip li.closed")).to_have_count(6)
    expect(find("#aftercash")).to_contain_text("$24.40 left after day 14")
    expect(find("#aftercash")).to_contain_text("$1.60 left after day 14")
    for text in ("Demo B has $0.75 on the morning of day 16", "less than the $1.25 daily cost", "227.00 GB"):
        expect(find("#aftersay")).to_contain_text(text)

    # Move one HNT on the practice board, from the keyboard.
    key('[data-after="move"][data-value="1"]', "Enter")
    expect(find('[data-after="move"][data-value="1"]')).to_have_attribute("aria-pressed", "true")
    expect(find('[data-after="move"][data-value="0"]')).to_have_attribute("aria-pressed", "false")
    focused("1")
    expect(find("#aftergain")).to_have_text("+33.00 GB in days 15–21")
    expect(find("#afterstrip li.gained")).to_have_count(4)
    expect(find("#afterstrip li.closed")).to_have_count(2)
    expect(find("#aftercash")).to_contain_text("$22.40 left after day 14")
    expect(find("#aftercash")).to_contain_text("$3.60 left after day 14")
    for text in ("Demo B has $2.75 on the morning of day 16", "4 more days, through day 19", "260.00 GB", "33.00 GB more",
                 "Both versions schedule 10 HNT, pay 9.36 HNT, serve 551.00 GB in days 1–14 and end with 2 sites online on day 21"):
        expect(find("#aftersay")).to_contain_text(text)
    expect(find("#afterday")).to_have_value("21")         # the first part is as it was left
    s.layout()
    s.touch_targets()
    replay_shot(s, "week-three-3-practice-move")
    key('[data-after="move"][data-value="0"]', "Space")
    expect(find("#aftergain")).to_have_text("+0.00 GB in days 15–21")
    expect(find("#afterstrip li.gained")).to_have_count(0)

    # The named example cannot be reached out of order: a click that the page
    # never offered is refused, and the practice board stays.
    forged_click()
    expect(find("#aftermovehead")).to_have_text("Move one HNT from Demo A to Demo B.")
    expect(find('[data-after="example"]')).to_have_count(0)
    nothing_real(real_names)

    # The save was read, never changed.
    only_reads(game, flexible)
    assert stored() == before
    find('#after .masthead a[href="#draft"]').click()
    expect(find("#board .pick[data-id]")).to_have_count(20)
    assert find("main").inner_text() == challenge, "the Challenge is unchanged by a visit to the replay"
    find('nav a[href="#lab"]').click()
    s.title(EXPLORER)
    find('nav a[href="#learn"]').click()
    expect(find("main h1")).to_be_visible()

    # ------------------------------------------------------------------
    # Scenario 2 of 3: the player has revealed Open field.
    # (Written 2026-12-30, not yet run.)
    # ------------------------------------------------------------------

    # Lock a forecast on Open field. That is the Challenge writing its own save.
    s.forecast(s.js("S.pick(board.sites, 'volume')"))
    s.close_sheet()
    assert s.js("board.name") == "Open field"
    page.emulate_media(reduced_motion="reduce")
    page.reload()
    expect(find("#board .pick[data-id]")).to_have_count(20)
    saved = json.loads(stored())[0]
    assert sorted(k for k, _ in saved) == sorted([flexible, game]), saved
    played = s.js("JSON.stringify([index, chosen, locked, fund])")
    before = stored()
    spy()
    page.goto(s.url + "#after")
    s.title(REPLAY)
    expect(find('[data-after="show"]')).to_be_visible()   # always the notice first
    expect(find("#afterday")).to_have_count(0)
    nothing_real(real_names)
    forged_click()                                        # not from the notice, even with permission
    expect(find('[data-after="show"]')).to_be_visible()

    # Step 1 still shows the practice board. The named example is offered, not shown.
    find('[data-after="show"]').click()
    expect(find("#aftermovehead")).to_have_text("Move one HNT from Demo A to Demo B.")
    expect(find('[data-after="example"]')).to_have_count(1)
    for text in ("You have revealed week three on Open field", "names two hotspots", "Sep 21–27"):
        expect(find(".aftergate")).to_contain_text(text)
    nothing_real(real_names)
    key("#afterday", "End")
    expect(counts).to_have_text(["18", "28", "40"])
    find('[data-after="move"][data-value="1"]').click()
    expect(find("#aftergain")).to_have_text("+33.00 GB in days 15–21")

    # Ask for it: two real hotspots, starting on the original plan.
    key('[data-after="example"]', "Enter")
    expect(find("#afterstrip li")).to_have_count(7)
    assert s.js("document.activeElement.id") == "aftermovehead"
    expect(find("#aftermovehead")).to_have_text("Move one HNT from Quartz to Flint.")
    expect(find("#aftergain")).to_have_text("+0.00 GB in days 15–21")
    expect(find('[data-after="move"][data-value="0"]')).to_have_attribute("aria-pressed", "true")
    expect(find("#afterstrip li.open")).to_have_count(1)
    expect(find("#afterstrip li.closed")).to_have_count(6)
    expect(find("#aftercash")).to_contain_text("$20.24 left after day 14")
    expect(find("#aftercash")).to_contain_text("$1.95 left after day 14")
    for text in ("Flint has $0.97 on the morning of day 16", "less than the $1.25 daily cost", "272.38 GB"):
        expect(find("#aftersay")).to_contain_text(text)
    expect(find("#afterday")).to_have_value("21")         # the first part is as it was left
    assert "Demo A" not in find("#after").inner_text(), "the named example takes the place of the practice board"
    expect(find('[data-after="example"]')).to_have_count(0)
    s.layout()
    s.touch_targets()

    key('[data-after="move"][data-value="1"]', "Enter")
    expect(find('[data-after="move"][data-value="1"]')).to_have_attribute("aria-pressed", "true")
    expect(find('[data-after="move"][data-value="0"]')).to_have_attribute("aria-pressed", "false")
    focused("1")
    expect(find("#aftergain")).to_have_text("+44.27 GB in days 15–21")
    expect(find("#afterstrip li.gained")).to_have_count(5)
    expect(find("#afterstrip li.closed")).to_have_count(1)
    expect(find("#aftercash")).to_contain_text("$18.24 left after day 14")
    expect(find("#aftercash")).to_contain_text("$3.95 left after day 14")
    for text in ("Flint has $2.97 on the morning of day 16", "5 more days, through day 20", "316.66 GB", "44.27 GB more",
                 "Both versions schedule 100 HNT, pay 98.50 HNT, serve 991.94 GB in days 1–14 and end with 2 sites online on day 21"):
        expect(find("#aftersay")).to_contain_text(text)
    for text in ("GB: reported", "Open or closed: simulated", "picked after looking at week three"):
        expect(find(".aftermove")).to_contain_text(text)
    s.layout()
    s.touch_targets()
    replay_shot(s, "week-three-4-named-example")
    key('[data-after="move"][data-value="0"]', "Space")
    expect(find("#aftergain")).to_have_text("+0.00 GB in days 15–21")
    expect(find("#afterstrip li.gained")).to_have_count(0)

    moving = s.js("document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.closest('#after')).length")
    assert moving == 0, "nothing in the replay moves when reduced motion is asked for"
    # The save was read to work out the permission, and never changed.
    assert ("getItem " + game) in only_reads(game, flexible)
    assert stored() == before
    assert s.js("JSON.stringify([index, chosen, locked, fund])") == played, "the game in memory is untouched"
    s.layout()

    # Leave and come back: the notice again, and nothing real on screen.
    find('#after .masthead a[href="#draft"]').click()
    expect(find("main h1")).to_have_text("Week three, revealed")
    find('.afterentry a[href="#after"]').click()
    s.title(REPLAY)
    expect(find('[data-after="show"]')).to_be_visible()
    expect(find("#afterday, #afterstrip")).to_have_count(0)
    nothing_real(real_names)

    # Reset that forecast in the Challenge. The permission goes with it.
    find('#after a[href="#draft"]').last.click()
    s.report().locator('[data-action="reset"]').click()
    expect(find('#board .pick[aria-pressed="true"]')).to_have_count(0)
    assert s.js("!locked")
    find('.afterentry a[href="#after"]').click()
    s.title(REPLAY)
    find('[data-after="show"]').click()
    expect(find("#aftermovehead")).to_have_text("Move one HNT from Demo A to Demo B.")
    expect(find('[data-after="example"]')).to_have_count(0)
    forged_click()
    expect(find("#aftermovehead")).to_have_text("Move one HNT from Demo A to Demo B.")
    expect(find(".aftergate")).to_contain_text("opens after you reveal week three on that board")
    nothing_real(real_names)
    s.layout()

    # ------------------------------------------------------------------
    # Scenario 3 of 3: the page opened directly by its address.
    # (Written 2026-12-30, not yet run.)
    # ------------------------------------------------------------------

    # From here on every page load is spied on from its very first script, so
    # the reads the game makes while it starts are seen too.
    page.add_init_script("(" + spy_script + ")()")

    # 3a. Nothing revealed. Opened by address: the notice, then the practice board only.
    before = stored()
    page.goto(s.url + "#after")
    page.reload()
    s.title(REPLAY)
    expect(find('[data-after="show"]')).to_be_visible()
    expect(find("#afterday, #afterstrip")).to_have_count(0)
    nothing_real(real_names)
    find('[data-after="show"]').click()
    expect(find("#aftermovehead")).to_have_text("Move one HNT from Demo A to Demo B.")
    expect(find('[data-after="example"]')).to_have_count(0)
    forged_click()
    nothing_real(real_names)
    # Starting the game reads the save. That is expected. Nothing was written.
    assert ("getItem " + game) in only_reads(game, flexible)
    assert stored() == before
    s.layout()

    # 3b. Open field revealed, then opened by address: the notice first, and the
    # named example only after it is asked for.
    s.forecast(s.js("S.pick(board.sites, 'volume')"))
    s.close_sheet()
    before = stored()
    page.goto(s.url + "#after")
    page.reload()
    s.title(REPLAY)
    expect(find('[data-after="show"]')).to_be_visible()
    expect(find("#afterday, #afterstrip")).to_have_count(0)
    nothing_real(real_names)
    assert ("getItem " + game) in only_reads(game, flexible)
    assert stored() == before
    find('[data-after="show"]').click()
    nothing_real(real_names)
    find('[data-after="example"]').click()
    expect(find("#aftermovehead")).to_have_text("Move one HNT from Quartz to Flint.")
    only_reads(game, flexible)
    assert stored() == before

    # 3c. Another round on screen, Open field still revealed in the save. The
    # permission is read from the save, so the named example is still offered.
    find('#after a[href="#draft"]').last.click()
    expect(find("main h1")).to_have_text("Week three, revealed")
    s.round(1)                                            # the Challenge saves which round is open
    before = stored()
    page.goto(s.url + "#after")
    page.reload()
    s.title(REPLAY)
    find('[data-after="show"]').click()
    expect(find('[data-after="example"]')).to_have_count(1)
    nothing_real(real_names)
    only_reads(game, flexible)
    assert stored() == before
    find('#after a[href="#draft"]').last.click()
    expect(find("main h1")).to_have_text("Predict the five busiest hotspots")
    assert stored() == before
    s.layout()


def held_out_week_is_not_read(browser, url):
    """Shuffle days 15 to 21 in the data the page receives. Nothing shown before
    the reveal may change, and neither may any simulation result."""
    def read(scramble):
        s = Session(browser, url, 1280, 800)

        def tamper(route):
            data = json.loads((DIST / "rounds.json").read_text())
            for board in data["rounds"]:
                sites = board["sites"]
                tails = [site["bytes"][14:][::-1] for site in sites][::-1]
                for site, tail in zip(sites, tails):
                    site["bytes"][14:] = tail
            route.fulfill(json=data)

        if scramble:
            s.page.route("**/rounds.json", tamper)
        s.page.goto(url + "#draft")
        expect(s.find("#board .pick[data-id]")).to_have_count(20)
        seen = {"board": s.find("main").inner_text()}
        s.find('nav a[href="#lab"]').click()
        s.title(EXPLORER)
        # The lab draws once before the recorded prices arrive and once after: the forecast plan's sizing option names the last known
        # price only then. Read the panel after that second drawing, so the two readings differ by the held-out week and by nothing else.
        s.page.wait_for_function("labRec && !labRec.loading")
        seen["explorer"] = s.find("#sim").inner_text()
        s.forecast(s.js("board.sites.slice(0, 5).map(x => x.id)"))
        s.find('.handoff [data-action="fund"]:visible').first.click()
        s.title(EDITOR)
        seen["draft"] = s.find("#fundboard").inner_text()
        s.run()
        seen["results"] = s.find("#sim").inner_text()
        seen["score"] = s.find(".tags .rec").inner_text()
        s.enter_flex()
        s.find("#flexmore").scroll_into_view_if_needed()
        seen["flexible"] = s.find("main").inner_text().replace(seen["score"], "")
        s.find("#flexapply").click()
        seen["flexible applied"] = s.find("#flextable").inner_text() + s.find("#flexout").inner_text()
        assert not s.errors, s.errors
        s.page.close()
        return seen

    real, shuffled = read(False), read(True)
    assert real["score"] != shuffled["score"], "the shuffle should have changed the recorded score"
    for part in ("board", "explorer", "draft", "results", "flexible", "flexible applied"):
        assert real[part] == shuffled[part], f"{part} changed when only the held-out week changed"
    print("Passed held-out week check")


if __name__ == "__main__":
    handler = partial(QuietHandler, directory=str(DIST))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/"
        try:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            for width, height in SIZES:
                for scenario in (funding_flow, old_and_damaged_saves, damaged_save_roots, stated_examples,
                                 flexible_grants, shortfall_under_a_cent, week_three_replay):
                    session = Session(browser, url, width, height)
                    scenario(session)
                    assert not session.errors, session.errors
                    session.page.close()
                print(f"Passed {width}×{height}")
            held_out_week_is_not_read(browser, url)
            browser.close()
        finally:
            server.shutdown()
