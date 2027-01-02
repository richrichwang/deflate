/* The first minute (#start), checked without a browser.

   dist/start.js turns dist/evidence.json, the 14 visible days of one teaching
   board in dist/rounds.json and a small state (pick, price, size, day) into the
   markup on screen. It is plain functions, so Node can check what a visitor is
   shown in every state.

   What is checked here:
     - every figure that names a field of evidence.json shows that field;
     - the 15, 14 and 7 date sets are never added into one total, and each
       pooled number sits next to its own count of dates;
     - the visitor's choice changes words and never a number;
     - the third act (the plan sized for the last known price) shows the
       follow-up's own fields, with its cost, its assumption and what was not
       measured, and never a day-21 or fixed-price figure it does not have;
     - link parameters: valid, invalid, unknown, repeated;
     - the ledger is Signal.runSite's own output, and the site is chosen by a
       rule that gives the same answer every time;
     - no value of days 15 to 21 of any teaching board is read.

   Nothing here can check how the screen LOOKS or behaves in a browser. That is
   tests/start_smoke.py. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const T = require('../dist/start.js');
const S = require('../dist/engine.js');
const evidence = require('../dist/evidence.json');
const rounds = require('../dist/rounds.json');

const source = fs.readFileSync(path.join(__dirname, '..', 'dist', 'start.js'), 'utf8');
const clone = v => JSON.parse(JSON.stringify(v));
// The text a visitor reads. Tags become spaces, so the space a tag leaves before a full stop or bracket is closed up again.
const words = html => html.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').replace(/ ([.,)])/g, '$1').replace(/\( /g, '(').trim();
const f = T.facts(evidence);
const w = T.world(rounds, evidence, f);
const totals = evidence.comparison.totals;

// Every state a link can ask for.
const STATES = [];
for (const pick of [null, 'even', 'plan']) for (const price of ['fixed', 'recorded']) for (const size of ['two', 'last']) for (const day of [14, 21]) STATES.push({pick, price, size, day});
const name = s => 'pick=' + s.pick + ' price=' + s.price + ' size=' + s.size + ' day=' + s.day;
// The set of dates a state shows: day 21 wins, then the plan sized for the last known price, then the price view.
const shows = s => s.day === 21 ? 'late' : s.size === 'last' ? 'last' : s.price;
const st = (pick, price = 'fixed', day = 14, size = 'two') => ({pick, price, size, day});
const PICKED = STATES.filter(s => s.pick);

// The figures a page shows: [{field, text}] for every data-field span.
function figures(html) {
  const out = [];
  for (const m of html.matchAll(/<span data-field="([^"]+)">([^<]*)<\/span>/g)) out.push({field: m[1], text: m[2]});
  return out;
}
// The value a field path names in evidence.json. "a.b[3].c", "a.list.length" and one division.
function lookup(field) {
  if (field.includes(' ÷ ')) { const [a, b] = field.split(' ÷ ').map(lookup); return a / b; }
  let at = evidence;
  for (const key of field.replace(/\[(\d+)\]/g, '.$1').split('.')) {
    assert.ok(at !== null && typeof at === 'object' && key in at, 'evidence.json has no field ' + field);
    at = at[key];
  }
  assert.equal(typeof at, 'number', field + ' is not a number');
  return at;
}
// A shown figure agrees with a value when it is that value rounded to the
// places shown, with the right sign. "+1,967", "−1,412.79", "$1.98", "14".
// Rounded means within half a unit of the last place shown (124.85 may show as 124.9).
function agrees(text, value) {
  const m = /^([+−]?)(\$?)([\d,]+)(?:\.(\d+))?$/.exec(text);
  if (!m) return false;
  const places = m[4] ? m[4].length : 0;
  const shown = Number(m[3].replace(/,/g, '') + (m[4] ? '.' + m[4] : ''));
  if (Math.abs(shown - Math.abs(value)) > 0.5 * 10 ** -places + 1e-9) return false;
  if (m[1] === '+') return value > 0;
  if (m[1] === '−') return value < 0;
  return true;
}
// One part of a page: from an opening tag with this id to the text that ends it.
function part(html, id, end) {
  const from = html.indexOf('id="' + id + '"');
  assert.ok(from >= 0, 'the page has no #' + id);
  const to = html.indexOf(end, from);
  assert.ok(to > from, '#' + id + ' does not end with ' + end);
  return html.slice(from, to);
}

test('the helper that compares a shown figure with a value is strict', () => {
  assert.ok(agrees('+1,967', 1967.11) && agrees('−1,413', -1412.79) && agrees('$1.98', 1.9784) && agrees('14', 14) && agrees('−865', -865.28));
  assert.ok(!agrees('+1,968', 1967.11) && !agrees('1,967', -1967.4 + 3) && !agrees('+865', -865.28) && !agrees('−865', 865.28) && !agrees('13', 14));
});

test('every figure that names a field of evidence.json shows that field', () => {
  let seen = 0;
  for (const state of STATES) {
    const figs = figures(T.page(f, w, state, []));
    assert.ok(figs.length >= (state.pick ? 20 : 6), name(state) + ' shows too few tagged figures: ' + figs.length);
    for (const {field, text} of figs) {
      assert.ok(agrees(text, lookup(field)), name(state) + ': ' + field + ' is ' + lookup(field) + ' but the page shows "' + text + '"');
      seen++;
    }
  }
  assert.ok(seen > 1000, 'checked ' + seen + ' figures');
});

test('the headline results are the pooled totals in the file', () => {
  const fixed = words(T.page(f, w, st('plan', 'fixed', 14), []));
  assert.match(fixed, /At a fixed \$2 token, your plan is ahead of the even split on 14 of 14 dates\./);
  assert.equal(totals.matchedFixed.datesAhead, 14);
  assert.equal(totals.matchedFixed.dates, 14);
  const rec = words(T.page(f, w, st('plan', 'recorded', 14), []));
  assert.match(rec, /At recorded daily prices, your plan is ahead of the even split on 1 of 14 dates\./);
  assert.equal(totals.matchedRecorded.datesAhead, 1);
  assert.ok(totals.matchedRecorded.diffGb < 0, 'the pooled recorded-price result is negative');
  assert.ok(rec.includes(T.format.signed(totals.matchedRecorded.diffGb) + ' GB'), 'the negative pooled figure is shown');
  const late = words(T.page(f, w, st('plan', 'fixed', 21), []));
  assert.match(late, /Through day 21, your plan is behind the even split by 865 GB\./);
  assert.equal(Math.round(-totals.cleanDay21.netDiffGb), 865);
});

test('the verdict and the pooled line are made of tagged figures from one set', () => {
  for (const state of PICKED) {
    const html = T.page(f, w, state, []);
    const says = part(html, 'startverdict', '</p>');
    const set = {late: 'comparison.totals.cleanDay21.', last: 'sizing.', recorded: 'comparison.totals.matchedRecorded.', fixed: 'comparison.totals.matchedFixed.'}[shows(state)];
    const figs = figures(says);
    assert.ok(figs.length >= 3, name(state));
    for (const x of figs) assert.ok(x.field.startsWith(set), name(state) + ' mixes in ' + x.field);
    // Every pooled number carries its own count of dates.
    const count = shows(state) === 'late' ? set + 'dates.length' : shows(state) === 'last' ? 'sizing.contrasts.lastPriceVsEqual.dates' : set + 'dates';
    assert.ok(figs.some(x => x.field === count), name(state) + ' has no denominator');
    // No digit in the verdict is outside a tagged figure, apart from the two labels "$2" and "day 21".
    const bare = words(says.replace(/<span data-field="[^"]+">[^<]*<\/span>/g, '')).replace(/\$2 token|day 21|21 days/g, '');
    assert.doesNotMatch(bare, /\d/, name(state) + ' has an untagged number in: ' + bare);
  }
});

test('the 15, 14 and 7 date sets are never added into one total', () => {
  const matched = evidence.comparison.dates.filter(d => d.recorded.state === 'replayed').map(d => d.date);
  const left = evidence.comparison.dates.filter(d => d.recorded.state !== 'replayed').map(d => d.date);
  assert.equal(evidence.comparison.dates.length, 15);
  assert.equal(matched.length, 14);
  assert.deepEqual(left, ['2026-03-23']);
  assert.equal(totals.cleanDay21.dates.length, 7);
  for (const state of PICKED) {
    const html = T.page(f, w, state, []), v = T.view(f, state);
    const used = new Set(figures(html).map(x => x.field));
    // The 15-date total and its board count are never shown: only the count of dates may be named.
    for (const field of used) if (field.startsWith('comparison.totals.allFixed.')) assert.equal(field, 'comparison.totals.allFixed.dates');
    assert.ok(!words(html).includes(T.format.num(totals.allFixed.diffGb)), name(state) + ' shows the 15-date total');
    assert.ok(!words(html).includes(T.format.signed(totals.allFixed.diffGb)), name(state) + ' shows the 15-date total');
    // The chart: one mark per date of the set in view, and words for every other date.
    const marks = v.rows.filter(r => r.value !== undefined).map(r => r.date);
    assert.deepEqual(marks, state.day === 21 ? totals.cleanDay21.dates : matched, name(state));
    assert.equal(v.rows.length, 15);
    assert.equal(v.rows.find(r => r.date === '2026-03-23').kind, 'absent', 'Mar 23 has no mark in ' + name(state));
    // The marks add up to the pooled figure of the same set, and to no other.
    const sum = v.rows.reduce((a, r) => a + (r.value || 0), 0);
    const pooled = {late: totals.cleanDay21.fundedDiffGb, last: evidence.sizing.contrasts.lastPriceVsEqual.diffGb, recorded: totals.matchedRecorded.diffGb, fixed: totals.matchedFixed.diffGb}[shows(state)];
    assert.ok(Math.abs(sum - pooled) < 0.02, name(state) + ': marks add to ' + sum + ', pooled is ' + pooled);
    // Day 21 exists at the planning price only: no recorded-price figure may sit in the chart or the block under it.
    if (state.day === 21) {
      const chart = part(html, 'startchart', 'id="startnotes"');
      for (const x of figures(chart)) assert.ok(!/recorded|matchedRecorded|matchedFixed|sizing/.test(x.field), name(state) + ' puts ' + x.field + ' in the day-21 view');
      assert.match(words(html), /A subset\. 7 of the 14 dates/);
    }
  }
});

test('Mar 23 is absent from both price views, and the page says why', () => {
  for (const price of ['fixed', 'recorded']) {
    const html = T.page(f, w, st('plan', price), []);
    const chart = part(html, 'startchart', 'id="startnotes"');
    assert.ok(!figures(chart).some(x => x.field.startsWith('comparison.dates[3].')), 'no Mar 23 figure in the ' + price + ' chart');
    assert.equal(evidence.comparison.dates[3].date, '2026-03-23');
    assert.match(words(chart), /Mar 23 left out of both views: no price for Mar 29/);
    assert.match(words(part(html, 'startabsent', '</p>')), /Mar 23 is left out of both price views: its 14 days include Mar 29, a day with no payment records\./);
  }
  assert.deepEqual(evidence.prices.withoutPrice, ['2026-03-29']);
});

test('the choice changes the words and never a number', () => {
  for (const price of ['fixed', 'recorded']) for (const size of ['two', 'last']) for (const day of [14, 21]) {
    const pages = ['even', 'plan'].map(pick => T.page(f, w, {pick, price, size, day}, []));
    const result = pages.map(html => part(html, 'startresult', 'id="startledger"'));
    const key = html => JSON.stringify(figures(html).filter(x => !/dates(Ahead|Behind)$/.test(x.field)));
    assert.equal(key(result[0]), key(result[1]), 'price=' + price + ' size=' + size + ' day=' + day);
    // The chart, the table, the ledger: identical markup either way.
    for (const [id, end] of [['startchart', 'id="startnotes"'], ['starttable', '</details>'], ['startledger', 'id="startnext"']])
      assert.equal(part(pages[0], id, end), part(pages[1], id, end), id + ' at price=' + price + ' day=' + day);
    assert.notEqual(part(pages[0], 'startverdict', '</h2>'), part(pages[1], 'startverdict', '</h2>'));
  }
  // The same honest count either way round: 1 of 14 ahead is 13 of 14 behind.
  assert.match(words(T.page(f, w, st('even', 'recorded', 14), [])), /At recorded daily prices, your even split is ahead of the plan on 13 of 14 dates\./);
  assert.equal(totals.matchedRecorded.datesBehind, 13);
});

test('before a choice the screen shows the steps ahead and no result', () => {
  const html = T.page(f, w, st(null, 'recorded', 21, 'last'), []);
  const result = part(html, 'startresult', 'id="startnext"');
  assert.ok(!figures(result).some(x => /diffGb|datesAhead|datesBehind|Online|sizing|paidPct/.test(x.field)), 'no result is shown before a choice');
  assert.ok(!html.includes('id="startchart"') && !html.includes('class="srow'), 'no empty chart is drawn before a choice');
  // The steps are the controls that follow, in their order on the screen.
  assert.deepEqual([...part(html, 'startsteps', '</ol>').matchAll(/<li><b>([^<]+)<\/b>/g)].map(m => m[1]),
    ['Change what a token is worth', 'Size the plan for a price it could have known', 'Move time forward', 'Follow one site’s cash']);
  // The board's bars show traffic, on one scale, and no grant.
  const board = part(html, 'startboard', 'id="boardkey"');
  assert.match(html, /class="startboard panel traffic" id="startboard"/);
  assert.match(words(board), /Bars: traffic in 14 days, one scale/);
  const widths = [...board.matchAll(/<i style="width:([\d.]+)%"><\/i>/g)].map(m => Number(m[1])), gb = w.board.sites.map(x => x.bytes.reduce((a, b) => a + b, 0));
  assert.equal(widths.length, 20);
  widths.forEach((v, i) => assert.ok(Math.abs(v - 100 * gb[i] / Math.max(...gb)) < 0.001, 'tile ' + i + ' bar is its share of the largest site'));
  assert.ok(!/<span class="thnt">\d/.test(board), 'no grant is shown before a choice');
  assert.ok(!html.includes('id="startledger"'), 'no ledger before a choice');
  assert.match(words(html), /You have 100 HNT\. Can you beat an even split\?/);
  assert.match(words(html), /Split it evenly 5 HNT to each of 20 sites/);
  assert.match(words(html), /Plan it/);
});

test('link parameters: valid values', () => {
  assert.deepEqual(T.parse(''), {state: st(null, 'fixed', 14), bad: []});
  assert.deepEqual(T.parse('pick=plan&price=recorded&size=last'), {state: st('plan', 'recorded', 14, 'last'), bad: []});
  assert.equal(T.link(st('plan', 'recorded', 14, 'last')), '#start?pick=plan&price=recorded&size=last');
  assert.equal(T.link(st('plan', 'fixed', 14, 'two')), '#start?pick=plan');
  assert.deepEqual(T.parse(undefined), {state: st(null, 'fixed', 14), bad: []});
  assert.deepEqual(T.parse('pick=plan&price=recorded&day=21'), {state: st('plan', 'recorded', 21), bad: []});
  assert.deepEqual(T.parse('day=14&pick=even'), {state: st('even', 'fixed', 14), bad: []});
  for (const s of STATES) assert.deepEqual(T.parse(T.link(s).split('?')[1] || ''), {state: s, bad: []}, name(s));
  assert.equal(T.link(st(null, 'fixed', 14)), '#start');
  assert.equal(T.link(st('plan', 'recorded', 21)), '#start?pick=plan&price=recorded&day=21');
});

test('link parameters: an invalid value falls back to the default and is named', () => {
  for (const [query, state, bad] of [
    ['pick=both', st(null, 'fixed', 14), ['pick']],
    ['pick=plan&price=1.5', st('plan', 'fixed', 14), ['price']],
    ['pick=plan&day=22', st('plan', 'fixed', 14), ['day']],
    ['pick=plan&day=21.0', st('plan', 'fixed', 14), ['day']],
    ['pick=PLAN', st(null, 'fixed', 14), ['pick']],
    ['pick=plan&price', st('plan', 'fixed', 14), ['price']],
    ['pick=plan&price=', st('plan', 'fixed', 14), ['price']],
    ['pick=plan&pick=even', st(null, 'fixed', 14), ['pick']],
    ['pick=plan&size=recent', st('plan', 'fixed', 14), ['size']],
    ['pick=plan&size=last&size=two', st('plan', 'fixed', 14), ['size']],
    ['day=%32%31', st(null, 'fixed', 14), ['day']],
  ]) {
    const got = T.parse(query);
    assert.deepEqual(got.state, state, query);
    assert.deepEqual(got.bad, bad, query);
    const note = T.badNote(got.bad);
    assert.ok(note && !note.includes('\n') && note.length < 200, 'one short line for ' + query);
  }
  assert.equal(T.badNote([]), '');
  // The note never shows the raw text of the link back.
  const hostile = T.parse('pick=<img src=x onerror=alert(1)>&price="><script>');
  assert.deepEqual(hostile.state, st(null, 'fixed', 14));
  const shown = T.page(f, w, hostile.state, hostile.bad);
  assert.ok(!shown.includes('onerror') && !shown.includes('<script'), 'raw link text is not put on the page');
  assert.match(words(part(shown, 'startwarn', '</p>')), /link/i);
});

test('link parameters: unknown keys are ignored without a note', () => {
  assert.deepEqual(T.parse('pick=plan&utm=abc&x&=3&__proto__=1&constructor=2'), {state: st('plan', 'fixed', 14), bad: []});
  assert.deepEqual(T.parse('nothing=here'), {state: st(null, 'fixed', 14), bad: []});
  assert.ok(!T.page(f, w, st('plan', 'fixed', 14), []).includes('id="startwarn"'));
});

// The rule for the ledger's site, written a second time from the brief.
function ruleByHand() {
  const d = evidence.comparison.design, grant = d.budgetHnt / d.sitesPerBoard;
  const col = evidence.network.columns, byDay = new Map(evidence.network.rows.map(r => [r[col.indexOf('day')], r[col.indexOf('priceUsd')]]));
  const prices = rounds.dates.slice(0, 14).map(day => byDay.get(day));
  for (const [b, board] of rounds.rounds.entries()) for (const [i, site] of board.sites.entries()) {
    const bytes = site.bytes.slice(0, 14);
    if (S.runSite(bytes, grant * 1e8, d.dailyCostUsd, d.planningPrice, false).closed !== null) continue;
    if (S.runSite(bytes, grant * 1e8, d.dailyCostUsd, prices, false).closed !== null) return {b, i, bytes, prices, grant};
  }
  return null;
}

test('the site in the ledger is chosen by a rule that gives the same answer every time', () => {
  const mine = ruleByHand();
  assert.ok(mine, 'a teaching site fits the rule');
  assert.equal(w.ledger.invented, false);
  assert.equal(w.ledger.name, rounds.rounds[mine.b].sites[mine.i].name);
  assert.equal(w.ledger.board, rounds.rounds[mine.b].name);
  assert.equal(w.site, mine.i);
  assert.equal(w.ledger.grant, 5);
  assert.deepEqual(w.ledger.prices, mine.prices);
  assert.deepEqual(w.ledger.dates, rounds.dates.slice(0, 14));
  for (let n = 0; n < 3; n++) assert.deepEqual(T.world(clone(rounds), clone(evidence), T.facts(clone(evidence))), w);
  // The rule's two conditions hold for the site it chose.
  assert.equal(w.ledger.fixed.closed, null, 'open all 14 days at the planning price');
  assert.notEqual(w.ledger.run.closed, null, 'closes at recorded prices');
  assert.ok(w.ledger.usable);
});

test('the ledger is Signal.runSite’s own output, row for row', () => {
  const mine = ruleByHand(), d = evidence.comparison.design;
  const run = S.runSite(mine.bytes, mine.grant * 1e8, d.dailyCostUsd, mine.prices, false);
  assert.deepEqual(w.ledger.run, run);
  assert.deepEqual(w.ledger.fixed, S.runSite(mine.bytes, mine.grant * 1e8, d.dailyCostUsd, d.planningPrice, false));
  const html = part(T.page(f, w, st('plan', 'fixed', 14), []), 'startledger', 'id="startnext"');
  const rows = [...html.matchAll(/<tr role="row"( class="(\w+)")?[^>]*>(.*?)<\/tr>/g)].slice(1);
  assert.equal(rows.length, run.closed + 2, 'one row for each morning up to the closure, and one for all the mornings after it');
  const usd = T.format.usd;
  run.ledger.forEach((r, n) => {
    const text = words(rows[n][3]);
    assert.equal(r.day, n);
    assert.ok(text.includes(usd(r.price)), 'morning ' + (n + 1) + ' shows the price ' + usd(r.price));
    assert.ok(text.includes(usd(r.start)) && text.includes('+' + usd(r.grant)), 'morning ' + (n + 1) + ' shows cash at start and the instalment');
    if (r.open) {
      assert.equal(rows[n][2], undefined);
      for (const v of [usd(r.ready), usd(-r.cost), '+' + usd(r.income), usd(r.end), 'covers it']) assert.ok(text.includes(v), 'morning ' + (n + 1) + ' shows ' + v + ' in: ' + text);
    } else {
      assert.equal(rows[n][2], 'missed');
      assert.equal(n, run.closed);
      assert.match(text, /Could not pay\. \$[\d.]+ is \$[\d.]+ short of the \$1\.25 cost\. The site closes\./);
      assert.ok(text.includes(usd(r.ready)) && text.includes(usd(d.dailyCostUsd - r.ready)));
    }
  });
  // Runsite stops at the closure. One row covers every later morning: its first and last date and how many instalments were not paid.
  assert.equal(run.ledger.length, run.closed + 1);
  const rest = rows[run.closed + 1];
  const day = n => new Date(rounds.dates[n] + 'T00:00:00Z').toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'UTC'});
  assert.equal(rest[2], 'unpaid');
  assert.equal(words(rest[3]), day(run.closed + 1) + ' to ' + day(13) + ' Closed. ' + (13 - run.closed) + ' instalments not paid.');
  assert.equal((html.match(/class="missed"/g) || []).length, 1);
  const unpaid = (mine.grant * 1e8 - run.paidBones) / 1e8;
  assert.ok(Math.abs(w.ledger.unpaidHnt - unpaid) < 1e-12);
  assert.ok(words(html).includes(T.format.num(unpaid, 2) + ' of the 5 HNT'));
  assert.ok(words(html).includes('ends with ' + usd(w.ledger.fixed.cash)));
});

test('with no recorded price for the board’s days the ledger is a labelled invented example', () => {
  const bare = clone(evidence);
  delete bare.network;
  const made = T.world(rounds, bare, T.facts(bare));
  assert.equal(made.ledger.invented, true);
  assert.ok(made.ledger.usable, 'the invented example closes at its price and stays open at the planning price');
  const html = part(T.page(f, made, st('plan', 'fixed', 14), []), 'startledger', 'id="startnext"');
  assert.match(words(html), /Invented example · not a real site/);
  assert.match(words(html), /the site, its traffic and the prices below are invented/);
  assert.match(words(html), /Everything in this example is invented\./);
  assert.ok(!words(html).includes(w.ledger.name), 'no real alias is used for the invented site');
  assert.deepEqual(made.ledger.run, S.runSite(Array(14).fill(4e9), 5e8, 1.25, Array(14).fill(0.5), false));
  // One price missing is enough: the rule never runs on a partly priced board.
  const gap = clone(evidence);
  const at = gap.network.columns.indexOf('priceUsd');
  gap.network.rows.find(r => r[0] === rounds.dates[9])[at] = null;
  assert.equal(T.world(rounds, gap, T.facts(gap)).ledger.invented, true);
});

test('the board shares 100 whole HNT either way', () => {
  const sum = a => a.reduce((x, y) => x + y, 0);
  assert.deepEqual(w.shares.even, Array(20).fill(5));
  assert.equal(w.shares.plan.length, 20);
  assert.equal(sum(w.shares.plan), 100);
  assert.ok(w.shares.plan.every(g => Number.isInteger(g) && g >= 0 && g <= S.model.cap));
  assert.notDeepEqual(w.shares.plan, w.shares.even);
  assert.deepEqual(T.topUp(['b', 'a', 'c'], [1, 1, 3], 8), [2, 3, 3], 'left-over HNT goes to the site with least, ties by ID');
});

test('no value of days 15 to 21 of any teaching board is read', () => {
  const pages = r => STATES.map(s => { const f2 = T.facts(evidence); return T.page(f2, T.world(r, evidence, f2), s, []); }).join('\n') + T.status(r, f);
  const plain = pages(rounds);
  // 1. Poison: different hidden weeks, the same pages.
  for (const poison of [0, 7e15, 123456789]) {
    const other = clone(rounds);
    for (const b of other.rounds) for (const s of b.sites) for (let i = 14; i < s.bytes.length; i++) s.bytes[i] = poison;
    assert.equal(pages(other), plain, 'hidden days set to ' + poison + ' changed the page');
  }
  // 2. A trap: reading a hidden index throws. The pages still build, and are the same.
  let reads = 0;
  const trapped = clone(rounds);
  for (const b of trapped.rounds) for (const s of b.sites) s.bytes = new Proxy(s.bytes, {
    get(target, key, self) {
      if (typeof key === 'string' && /^\d+$/.test(key)) { reads++; if (Number(key) >= 14) throw Error('start.js read hidden day ' + (Number(key) + 1) + ' of ' + s.name); }
      return Reflect.get(target, key, self);
    },
  });
  assert.equal(pages(trapped), plain);
  assert.ok(reads >= 6 * 20 * 14, 'the trap saw the visible days being read: ' + reads);
  // 3. The trap does fire when a hidden day is read.
  assert.throws(() => trapped.rounds[0].sites[0].bytes[14], /hidden day 15/);
  // 4. Removing the hidden week altogether changes nothing either.
  const short = clone(rounds);
  for (const b of short.rounds) for (const s of b.sites) s.bytes.length = 14;
  short.dates = rounds.dates.slice();
  assert.equal(pages(short), plain);
  // 5. The visible days do matter: the test is not blind.
  const moved = clone(rounds);
  moved.rounds[0].sites[0].bytes[3] += 5e9;
  assert.notEqual(pages(moved), plain);
});

test('a file that is the wrong version, or disagrees with itself, is refused', () => {
  const code = e => { try { T.facts(e); return 'accepted'; } catch (err) { return err.code; } };
  assert.equal(code(clone(evidence)), 'accepted');
  assert.equal(code(null), 'parse');
  assert.equal(code([]), 'parse');
  assert.equal(code({...clone(evidence), schema: 'deflate-evidence-0'}), 'schema');
  assert.equal(code({schema: T.SCHEMA}), 'stale');
  const edits = {
    'a pooled total': e => { e.comparison.totals.matchedRecorded.diffGb += 1; },
    'a count of dates ahead': e => { e.comparison.totals.matchedFixed.datesAhead = 13; },
    'one date': e => { e.comparison.dates[5].fixed.diffGb += 2; },
    'the count of dates': e => { e.comparison.totals.allFixed.dates = 14; },
    'the day-21 dates': e => { e.comparison.totals.cleanDay21.dates.pop(); },
    'the day-21 net': e => { e.comparison.totals.cleanDay21.netDiffGb += 1; },
    'the budget': e => { e.comparison.design.budgetHnt = 120; },
    'a missing design number': e => { delete e.comparison.design.dailyCostUsd; },
    'dates out of order': e => { e.comparison.dates.reverse(); },
    'a missing limit list': e => { delete e.limits; },
    'the follow-up’s pooled total': e => { e.sizing.contrasts.lastPriceVsEqual.diffGb += 1; },
    'one date of the follow-up': e => { e.sizing.byDate[4].lastPriceVsEqualGb += 2; },
    'the follow-up’s count of dates ahead': e => { e.sizing.contrasts.lastPriceVsEqual.datesAhead = 13; },
    'a follow-up on other dates': e => { e.sizing.byDate.pop(); },
    'a follow-up whose $2 plan is not the one above it': e => { e.sizing.byDate[2].twoDollarVsEqualGb += 1; },
    'a planning price from the decision day itself': e => { e.sizing.byDate[0].planningDay = e.sizing.byDate[0].date; },
    'a follow-up with no stated assumption': e => { delete e.sizing.assumption; },
    'a follow-up with no paid share': e => { delete e.sizing.arms.lastPricePlan.paidPct; },
  };
  for (const [what, edit] of Object.entries(edits)) { const e = clone(evidence); edit(e); assert.equal(code(e), 'stale', what); }
});

test('the third act: sized for the last known price, with its cost, its assumption and what was not measured', () => {
  const z = evidence.sizing, c = z.contrasts.lastPriceVsEqual;
  const html = T.page(f, w, st('plan', 'recorded', 14, 'last'), []), text = words(html);
  assert.match(text, /Sized for the last known price, your plan is ahead of the even split on 14 of 14 dates\./);
  assert.equal(c.datesAhead, 14);
  assert.equal(c.dates, 14);
  assert.ok(text.includes(T.format.signed(c.diffGb) + ' GB plan minus even split at recorded daily prices, pooled over the same 14 dates (140 boards)'));
  assert.match(words(T.page(f, w, st('even', 'recorded', 14, 'last'), [])), /Against the plan sized for the last known price, your even split is ahead on 0 of 14 dates\./);
  assert.equal(c.datesBehind, 0);
  // The choice card names the price this plan is sized for, in this view and in the two before it.
  assert.match(words(part(html, 'starthead', 'id="startboard"')), /Plan it What each site needs at the last known price/);
  assert.match(words(part(T.page(f, w, st('plan', 'recorded'), []), 'starthead', 'id="startboard"')), /Plan it What each site needs at a \$2 token/);
  // The marks are the follow-up's own rows, and each keeps an outline of the $2 plan at recorded prices.
  const v = T.view(f, st('plan', 'recorded', 14, 'last'));
  const marks = v.rows.filter(r => r.value !== undefined);
  assert.deepEqual(marks.map(r => [r.date, r.value, r.field]), z.byDate.map((r, i) => [r.date, r.lastPriceVsEqualGb, 'sizing.byDate[' + i + '].lastPriceVsEqualGb']));
  assert.deepEqual(marks.map(r => r.ghost), evidence.comparison.dates.filter(d => d.recorded.state === 'replayed').map(d => d.recorded.diffGb));
  // Its own, wider scale holds every mark and every outline, and the page says the scale changed.
  for (const r of marks) for (const x of [r.value, r.ghost]) assert.ok(x >= v.scale.min && x <= v.scale.max, 'the scale holds ' + x);
  assert.notDeepEqual(v.scale, T.view(f, st('plan', 'recorded')).scale);
  assert.deepEqual(T.view(f, st('plan', 'recorded')).scale, T.view(f, st('plan', 'fixed')).scale, 'the first two views still share one scale');
  assert.match(text, /wider scale in this view/);
  assert.match(text, /Outline: same date, plan sized for \$2/);
  // What it cost, what was assumed and what was not measured sit under the chart, as tagged figures.
  const cost = part(html, 'startcost', '</p>');
  assert.deepEqual(figures(cost).map(x => x.field), ['sizing.arms.lastPricePlan.paidPct', 'sizing.arms.equal.paidPct', 'sizing.arms.lastPricePlan.fundedSites']);
  assert.match(words(cost), /What it cost: this plan paid out 91 % of its HNT\. The even split paid out 58 %\. On an average board it gave a grant to 8\.6 of the 20 sites\./);
  const limits = words(part(html, 'startlimits', '</p>'));
  assert.match(limits, /Not measured: day 21, so that step is switched off here\./);
  assert.match(limits, /Assumed: that the price from two days earlier was known when each plan was made\. No publication time has been verified\. One exploratory run, on dates that had already been studied\./);
  assert.ok(part(html, 'startlimits', '</p>').includes('href="findings.html#sizing"'));
  assert.match(words(part(html, 'startchanged', '</p>')), /What changed: the price each plan was sized for\. Not \$2, but the recorded price two days before each decision date: \$0\.19 to \$1\.53/);
  // The controls: recorded prices and day 14 are pressed, and the day-21 step is off because it was not measured.
  const ctl = part(html, 'pricelabel', 'class="scap"');
  assert.match(ctl, /data-start="price" data-value="recorded" aria-pressed="true"/);
  assert.match(ctl, /data-start="size" data-value="last" aria-pressed="true"/);
  assert.match(ctl, /data-start="day" data-value="21" aria-pressed="false" disabled/);
  assert.doesNotMatch(ctl, /data-start="price" data-value="fixed"[^>]*disabled/);
  // No day-21 figure and no fixed-price figure is anywhere in the result.
  for (const x of figures(part(html, 'startresult', 'id="starttable"'))) assert.ok(!/cleanDay21|matchedFixed\.(diffGb|datesAhead)|fixed\.diffGb/.test(x.field), 'the third act shows ' + x.field);
  // The measured-and-modeled sheet carries the follow-up's own status and assumption.
  const sheet = words(T.measuredHtml(f));
  assert.ok(sheet.includes(z.status) && sheet.includes('No publication time has been verified.'));
});

test('the third act: links that ask for an unmeasured view go to a measured one and say so', () => {
  // Sized for the last known price at the fixed price: not measured. The view uses recorded prices and says so.
  const fixed = T.view(f, st('plan', 'fixed', 14, 'last'));
  assert.equal(fixed.price, 'recorded');
  assert.equal(fixed.last, true);
  assert.match(words(T.page(f, w, st('plan', 'fixed', 14, 'last'), [])), /This plan was measured at recorded prices only, so this view uses them\./);
  // Sized for the last known price at day 21: not measured. The view goes back to the $2 plan and says so.
  const late = T.view(f, st('plan', 'recorded', 21, 'last'));
  assert.equal(late.last, false);
  assert.equal(late.price, 'fixed');
  const page = T.page(f, w, st('plan', 'recorded', 21, 'last'), []);
  assert.match(words(page), /There are no day-21 figures for the plan sized for the last known price, so this view goes back to the plan sized for \$2, at the fixed \$2 price, for the same 7 dates\./);
  assert.match(part(page, 'pricelabel', 'class="scap"'), /data-start="size" data-value="last" aria-pressed="false" disabled/);
  // The recorded-price view offers the next step in words, and the fixed-price view does not.
  assert.match(words(part(T.page(f, w, st('plan', 'recorded'), []), 'startact', '</p>')), /The plan was sized for a \$2 token\. No recorded price was that high\. Size the plan for the last known price/);
  assert.ok(!T.page(f, w, st('plan', 'fixed'), []).includes('id="startact"'));
  assert.ok(evidence.prices.max < evidence.comparison.design.planningPrice);
});

test('the third act: a file without the follow-up keeps the first two acts and offers no third', () => {
  const bare = clone(evidence);
  delete bare.sizing;
  const f2 = T.facts(bare), w2 = T.world(rounds, bare, f2);
  assert.equal(f2.sizing, null);
  for (const state of STATES) {
    const html = T.page(f2, w2, state, []);
    assert.ok(!html.includes('data-start="size"') && !html.includes('id="startact"'), name(state) + ' offers the third act');
    assert.ok(!figures(html).some(x => x.field.startsWith('sizing.')), name(state) + ' shows a follow-up figure');
    assert.ok(!words(html).includes('Size the plan'), name(state));
  }
  assert.equal(T.view(f2, st('plan', 'recorded', 14, 'last')).last, false);
  assert.match(words(T.page(f2, w2, st('plan', 'recorded', 14, 'last'), [])), /The sizing follow-up is not in this build, so this view shows the plan sized for \$2\./);
  assert.equal(part(T.page(f2, w2, st('plan', 'recorded'), []), 'startchart', 'id="startnotes"'), part(T.page(f, w, st('plan', 'recorded'), []), 'startchart', 'id="startnotes"'));
});

test('the third act on the teaching board: the same planner at the price of two days before day 1', () => {
  const sum = a => a.reduce((x, y) => x + y, 0), d = evidence.comparison.design;
  assert.equal(T.before('2026-09-07'), '2026-09-05');
  assert.equal(T.before('2026-03-01'), '2026-02-27');
  assert.equal(T.before('2026-01-01'), '2025-12-30');
  const col = evidence.network.columns, row = evidence.network.rows.find(r => r[col.indexOf('day')] === T.before(rounds.dates[0]));
  assert.deepEqual(w.last, {day: T.before(rounds.dates[0]), price: row[col.indexOf('priceUsd')]});
  assert.ok(w.last.day < rounds.dates[0], 'the price is from before the board’s first day');
  // The same planner and the same left-over rule as the $2 plan, at one other price.
  const P = require('../dist/planner.js'), sites = P.visible(w.board.sites);
  const solved = P.solve(P.payoffs(sites, {cost: d.dailyCostUsd, price: w.last.price, cut: false}), d.budgetHnt).plan(0).grants;
  assert.deepEqual(w.shares.last, T.topUp(sites.map(x => x.id), solved, d.budgetHnt));
  assert.equal(sum(w.shares.last), 100);
  assert.notDeepEqual(w.shares.last, w.shares.plan);
  // The board shows those grants in the third act for "Plan it", and says where the price came from.
  const html = T.page(f, w, st('plan', 'recorded', 14, 'last'), []), board = part(html, 'startboard', 'boardkey quieter');
  assert.deepEqual([...board.matchAll(/<span class="thnt">(\d+)</g)].map(m => Number(m[1])), w.shares.last);
  const funded = w.shares.last.filter(g => g > 0).length;
  assert.ok(words(board).includes('Plan, sized for a ' + T.format.usd(w.last.price) + ' token: the recorded price on Sep 5, two days before these 14 days.'));
  assert.ok(words(board).includes(funded + ' of the 20 sites get a grant and the largest is ' + Math.max(...w.shares.last) + ' HNT.'));
  // An even split is the same at any sizing price, and the board says so.
  const even = part(T.page(f, w, st('even', 'recorded', 14, 'last'), []), 'startboard', 'boardkey quieter');
  assert.deepEqual([...even.matchAll(/<span class="thnt">(\d+)</g)].map(m => Number(m[1])), Array(20).fill(5));
  assert.match(words(even), /Sizing the plan for another price does not change an even split\./);
  // With no price recorded for that day the board keeps the $2 plan and says why. No other price is used.
  const gap = clone(evidence);
  gap.network.rows.find(r => r[0] === w.last.day)[col.indexOf('priceUsd')] = null;
  const w2 = T.world(rounds, gap, T.facts(gap));
  assert.equal(w2.last, null);
  assert.equal(w2.shares.last, null);
  const kept = part(T.page(f, w2, st('plan', 'recorded', 14, 'last'), []), 'startboard', 'boardkey quieter');
  assert.deepEqual([...kept.matchAll(/<span class="thnt">(\d+)</g)].map(m => Number(m[1])), w.shares.plan);
  assert.match(words(kept), /No price was recorded for Sep 5, so this board still shows the plan sized for \$2\./);
});

test('the unavailable state shows no figure and keeps the way on', () => {
  for (const reason of Object.keys(T.REASONS).concat('unheard-of')) {
    const html = T.down(reason);
    assert.equal(figures(html).length, 0);
    assert.match(words(html), /The first minute is not available in this build/);
    assert.match(words(html), /Everything else still works\./);
    assert.doesNotMatch(words(html), /\d/, 'no number at all when the evidence is missing');
    for (const href of ['#draft', '#lab', 'findings.html']) assert.ok(html.includes('href="' + href + '"'), href);
  }
});

test('the status line gives the kind of data and its dates', () => {
  assert.equal(words(T.status(rounds, f)), 'Historical replay. Not live data. Teaching rounds: Sep 7 to 27, 2026 Development aggregates: 15 decision dates, Feb 9 to Aug 24, 2026');
  assert.equal(rounds.dates[0], '2026-09-07');
  assert.equal(rounds.dates[rounds.dates.length - 1], '2026-09-27');
  assert.equal(evidence.comparison.dates[0].date, '2026-02-09');
  assert.equal(evidence.comparison.dates[14].date, '2026-08-24');
  assert.equal(words(T.status(rounds, null)), 'Historical replay. Not live data. Teaching rounds: Sep 7 to 27, 2026 Development aggregates: not available in this build');
  assert.equal(words(T.status(null, null)), 'Historical replay. Not live data. Development aggregates: not available in this build');
});

test('measured, modeled and what cannot be concluded are one click away on every step', () => {
  for (const state of STATES) {
    const html = T.page(f, w, state, []);
    assert.ok(part(html, 'startresult', '</section>').includes('data-start="measured"'), name(state));
    if (state.pick) assert.ok(part(html, 'startledger', 'id="startnext"').includes('data-start="measured"'), name(state) + ' ledger');
  }
  const sheet = words(T.measuredHtml(f));
  assert.match(sheet, /Measured Daily traffic for each hotspot, the payment records and the daily HNT price are historical/);
  assert.match(sheet, /Modeled The grants, the decisions and every closure\. No real grant was paid\./);
  assert.match(sheet, /Cannot be concluded/);
  for (const limit of evidence.limits) assert.ok(sheet.includes(limit), 'the sheet carries the limit: ' + limit);
});

test('the way on: Challenge, Funding lab, Findings', () => {
  for (const state of STATES) {
    const html = part(T.page(f, w, state, []), 'startnext', '</section>');
    assert.deepEqual([...html.matchAll(/<li><a href="([^"]+)"/g)].map(m => m[1]), ['#draft', '#lab', 'findings.html'], name(state));
  }
});

test('start.js keeps nothing in the browser and retypes no result', () => {
  assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie|removeItem|setItem/);
  // The results are read from the file. None is typed into the code.
  const z = evidence.sizing;
  for (const v of [totals.matchedFixed.diffGb, totals.matchedRecorded.diffGb, totals.cleanDay21.netDiffGb, totals.cleanDay21.fundedDiffGb, totals.cleanDay21.weekThreeDiffGb, totals.allFixed.diffGb,
    z.contrasts.lastPriceVsEqual.diffGb, z.contrasts.sizing.diffGb]) {
    const whole = String(Math.trunc(Math.abs(v)));
    assert.ok(!new RegExp('\\b' + whole + '\\b').test(source) && !source.includes(T.format.num(Math.abs(v))), 'start.js contains the figure ' + whole);
  }
  assert.doesNotMatch(source, /\b1[34] of 14\b|Nimbus|Open field/);
  // rounds.json is touched in one function only.
  const uses = source.split('\n').filter(line => /\brounds\.rounds\b|\.bytes\.slice\(/.test(line) && !/^\s*\/\//.test(line));
  assert.equal(uses.length, 1, 'one line reads the teaching boards: ' + uses.join(' | '));
  assert.match(uses[0], /bytes\.slice\(0, n\)/);
});
