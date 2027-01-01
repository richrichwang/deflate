'use strict';
/* The Findings page: its figures, matched sets, downloads, links and build.

   node --test tests/findings.test.js

   The pure half of dist/findings.js is loaded here without a browser. The
   built page, the template and the aggregate are read from disk. Where a test
   needs a value the real data does not have (a recorded zero, a blank usage
   day), it changes a copy and says the value is invented. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const F = require('../dist/findings.js');
const data = JSON.parse(read('dist/evidence.json'));
const page = read('dist/findings.html');
const template = read('tools/findings.template.html');
const script = read('dist/findings.js');
const clone = x => JSON.parse(JSON.stringify(x));
const unescape = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&');
const shown = [...page.matchAll(/<span class="f" data-field="([^"]+)" data-fmt="([^"]+)">([^<]*)<\/span>/g)].map(m => ({path: m[1], fmt: m[2], text: unescape(m[3])}));
const M = F.MINUS;

// The figures the page must show, as the brief states them. Each is checked twice: the field gives this text, and the page shows it.
const HEADLINES = [
  ['comparison.totals.allFixed.diffGb', 's2', '+2,153.04'], ['comparison.totals.allFixed.dates', 'int', '15'], ['comparison.totals.allFixed.boards', 'int', '150'],
  ['comparison.totals.matchedFixed.diffGb', 's2', '+1,967.11'], ['comparison.totals.matchedRecorded.diffGb', 's2', M + '1,412.79'],
  ['comparison.totals.matchedFixed.dates', 'int', '14'], ['comparison.totals.matchedRecorded.dates', 'int', '14'], ['comparison.totals.matchedFixed.boards', 'int', '140'], ['comparison.totals.matchedRecorded.boards', 'int', '140'],
  ['comparison.totals.matchedFixed.datesAhead', 'int', '14'], ['comparison.totals.matchedRecorded.datesAhead', 'int', '1'], ['comparison.totals.matchedRecorded.datesBehind', 'int', '13'],
  ['derived.leftOut', 'md', 'March 23'], ['prices.withoutPrice.0', 'date', 'March 29, 2026'],
  ['prices.days', 'int', '303'], ['prices.below2', 'int', '303'], ['prices.below1', 'int', '176'],
  ['comparison.totals.fixedOneDollar.diffGb', 's2', M + '2,087.72'], ['comparison.totals.fixedOneDollar.price', 'usd', '$1'], ['comparison.design.planningPrice', 'usd', '$2'],
  ['comparison.totals.cleanDay21.dates', 'count', '7'], ['comparison.totals.cleanDay21.boards', 'int', '70'], ['derived.windowDays', 'int', '21'],
  ['comparison.totals.cleanDay21.fundedDiffGb', 's2', '+1,101.48'], ['comparison.totals.cleanDay21.weekThreeDiffGb', 's2', M + '1,966.76'], ['comparison.totals.cleanDay21.netDiffGb', 's2', M + '865.28'],
  ['comparison.totals.payments.scheduledHnt', 'int', '15,000'], ['comparison.totals.payments.candidatePaidHnt', 'n2', '14,906.43'], ['comparison.totals.payments.baselinePaidHnt', 'n2', '13,329.29'],
  ['comparison.totals.payments.candidateGbOverNoGrantsPerPaidHnt', 'n2', '2.97'], ['comparison.totals.payments.baselineGbOverNoGrantsPerPaidHnt', 'n2', '3.16'],
  ['comparison.totals.missingReports.siteDays', 'int', '42,000'], ['comparison.totals.missingReports.noReport', 'int', '846'], ['comparison.totals.missingReports.recordedZero', 'int', '196'],
  ['gaps.episodes.total', 'int', '34,750'], ['gaps.episodes.fullyFollowed', 'int', '32,109'], ['gaps.episodes.returnRatePct', 'pct1', '46.3%'],
  ['derived.gaps.incidentSites', 'int', '15,507'], ['derived.gaps.atRisk', 'int', '128,839'], ['gaps.episodes.sitesAffected', 'int', '17,314'], ['gaps.sitesSeen', 'int', '28,428'],
  ['derived.gaps.topSharePct', 'pct2', '4.95%'], ['derived.gaps.topGbSharePct', 'pct2', '80.14%'], ['derived.gaps.topBaselineSharePct', 'pct2', '69.92%'],
  ['network.rows', 'count', '304']
];

test('the aggregate is accepted, and a wrong or missing one is refused with a reason', () => {
  assert.deepEqual(F.validate(data), {ok: true});
  const wrong = [
    [null, /missing/], [[], /missing/], [{}, /schema/],
    [Object.assign(clone(data), {schema: 'deflate-evidence-0'}), /schema "deflate-evidence-0"/],
    [Object.assign(clone(data), {comparison: undefined}), /comparison/],
    [(d => { d.network.columns.reverse(); return d; })(clone(data)), /columns changed/],
    [(d => { d.network.rows.splice(40, 1); return d; })(clone(data)), /skips or repeats a day/],
    [(d => { d.network.rows[3].pop(); return d; })(clone(data)), /seven columns/],
    [(d => { delete d.gaps.episodes; return d; })(clone(data)), /reporting-gap/],
    [(d => { d.sources = []; return d; })(clone(data)), /source list/]
  ];
  for (const [value, why] of wrong) {
    const verdict = F.validate(value);
    assert.equal(verdict.ok, false);
    assert.match(verdict.why, why);
  }
});

test('every figure the page shows equals its evidence field', () => {
  assert.ok(shown.length >= 150, 'the page shows ' + shown.length + ' figures from fields');
  for (const f of shown) assert.equal(f.text, F.format(F.lookup(data, f.path), f.fmt), f.path + ' as ' + f.fmt);
  // The Python build and this script work out the derived figures separately. They must agree.
  assert.ok(shown.filter(f => f.path.startsWith('derived.')).length >= 25);
});

test('each headline figure is on the page and comes from the field the report names', () => {
  for (const [field, fmt, text] of HEADLINES) {
    assert.equal(F.format(F.lookup(data, field), fmt), text, field);
    assert.ok(shown.some(f => f.path === field && f.fmt === fmt && f.text === text), field + ' is not shown as ' + text);
  }
});

test('no figure is typed into the template or the script', () => {
  // The number-shaped parts of every headline, with and without separators.
  const digits = new Set();
  for (const [, , text] of HEADLINES) {
    const bare = text.replace(/[^0-9.,]/g, '');
    if (bare.replace(/[.,]/g, '').length >= 4) { digits.add(bare); digits.add(bare.replace(/,/g, '')); }
  }
  for (const extra of ['0.8883', '1.9784', '80.14', '69.92', '46.3', '40.2', '84.45', '50.53', '12.04', '99.38', '88.86', '2,279.99', '2279.99']) digits.add(extra);
  const visible = template.replace(/<style[\s\S]*?<\/style>/g, ' ');
  for (const d of digits) {
    assert.ok(!visible.includes(d), 'the template has ' + d + ' typed in');
    assert.ok(!script.includes(d), 'the script has ' + d + ' typed in');
  }
  // Every digit a reader sees in the template comes from a {{field|format}} or is one of the three evidence labels.
  const words = visible.replace(/\{\{=?[A-Za-z0-9_.]+\|[a-z0-9]+\}\}/g, ' ').replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]*>/g, ' ').replace(/Evidence [123] of 3/g, ' ').replace(/python3/g, ' ');
  assert.deepEqual(words.match(/\S*\d\S*/g) || [], []);
  assert.ok((template.match(/\{\{/g) || []).length >= 150);
});

test('the two matched columns hold the same fourteen dates and are never mixed with another set', () => {
  const fixed = F.comparisonRows(data, 'fixed'), recorded = F.comparisonRows(data, 'recorded'), t = data.comparison.totals;
  const dates = rows => rows.filter(r => r.comparable).map(r => r.date);
  assert.deepEqual(dates(fixed), dates(recorded));
  assert.equal(dates(fixed).length, 14);
  for (const rows of [fixed, recorded]) {
    const out = rows.filter(r => !r.comparable);
    assert.deepEqual(out.map(r => [r.date, r.value, r.other]), [['2026-03-23', null, null]]);   // out of BOTH views, blank, not zero
  }
  fixed.forEach((r, i) => { if (r.comparable) { assert.equal(r.value, recorded[i].other); assert.equal(r.other, recorded[i].value); } });
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.011, a + ' is not ' + b);
  near(F.pooled(data, 'fixed'), t.matchedFixed.diffGb);
  near(F.pooled(data, 'recorded'), t.matchedRecorded.diffGb);
  near(data.comparison.dates.reduce((a, d) => a + d.fixed.diffGb, 0), t.allFixed.diffGb);
  assert.ok(Math.abs(F.pooled(data, 'fixed') - t.allFixed.diffGb) > 100, 'the 14-date and the 15-date totals differ and must not be confused');
  assert.equal(fixed.filter(r => r.comparable && r.value > 0).length, t.matchedFixed.datesAhead);
  assert.equal(recorded.filter(r => r.comparable && r.value > 0).length, t.matchedRecorded.datesAhead);
  assert.equal(recorded.filter(r => r.comparable && r.value < 0).length, t.matchedRecorded.datesBehind);
  // The left-out date is left out because its window holds the day with no payment records.
  const left = F.dateView(data, '2026-03-23'), blank = data.prices.withoutPrice[0];
  assert.equal(blank, '2026-03-29');
  assert.ok(left.scored[0] <= blank && blank <= left.scored[1]);
  assert.equal(left.comparable, false);
  assert.equal(left.recorded.state, 'unavailable');
  assert.equal(left.recorded.diffGb, undefined);
  assert.equal(left.fixed.countedIn, 'the all-dates total only');
  assert.equal(F.dateView(data, '2026-02-09').fixed.countedIn, 'the matched set and the all-dates total');
  // One signed scale for both views.
  const scale = F.comparisonScale(data);
  for (const r of fixed.concat(recorded)) if (r.comparable) assert.ok(Math.abs(r.value) <= scale);
  // The clean follow-up subset is its own set.
  const clean = t.cleanDay21;
  assert.equal(clean.dates.length * data.comparison.design.boardsPerDate, clean.boards);
  assert.ok(clean.dates.every(d => F.dateView(data, d).cleanFollowUp));
  near(clean.fundedDiffGb + clean.weekThreeDiffGb, clean.netDiffGb);
});

test('on the page each result names its own set and the headline pair reads matched fields only', () => {
  const pair = page.slice(page.indexOf('id="headline"'), page.indexOf('<div class="three">'));
  const fields = [...pair.matchAll(/data-field="([^"]+)"/g)].map(m => m[1]);
  assert.ok(fields.length >= 12);
  for (const f of fields) assert.match(f, /^(comparison\.totals\.matched(Fixed|Recorded)\.|comparison\.design\.planningPrice$|derived\.leftOut$|prices\.withoutPrice\.0$)/, f + ' in the matched headline');
  const half = pair.split('<div class="res">');
  assert.equal(half.length, 3);
  assert.ok(half[1].includes('matchedFixed.diffGb') && !half[1].includes('matchedRecorded'));
  assert.ok(half[2].includes('matchedRecorded.diffGb') && !half[2].includes('matchedFixed'));
  // The same markup for the positive and the negative result: equal prominence.
  const shape = s => [...s.split('</div>')[0].matchAll(/<p class="([a-z ]+)">/g)].map(m => m[1].replace(/ (pos|neg)$/, ''));
  assert.deepEqual(shape(half[1]), ['lab', 'big', 'sub', 'set']);
  assert.deepEqual(shape(half[2]), shape(half[1]));
  assert.ok(half[1].includes('class="big pos"') && half[2].includes('class="big neg"'));
  // In the table of results every row carries its own count of dates.
  const rows = page.slice(page.indexOf('class="exact sets"'), page.indexOf('</table>', page.indexOf('class="exact sets"'))).split(/<tr[^>]*>/).slice(2);
  assert.equal(rows.length, 5);
  const set = [['allFixed.diffGb', 'allFixed.dates'], ['matchedFixed.diffGb', 'matchedFixed.dates'], ['matchedRecorded.diffGb', 'matchedRecorded.dates'], ['fixedOneDollar.diffGb', 'fixedOneDollar.dates'], ['cleanDay21.netDiffGb', 'cleanDay21.dates']];
  rows.forEach((row, i) => { for (const f of set[i]) assert.ok(row.includes('comparison.totals.' + f + '"'), 'row ' + (i + 1) + ' lacks ' + f); });
  // The three bodies of evidence are labelled wherever they appear.
  for (const id of ['results', 'sets', 'day21', 'payments', 'network']) assert.match(page.slice(page.indexOf('<section id="' + id + '"')).slice(0, 400), /Evidence 2 of 3/, id);
  assert.match(page.slice(page.indexOf('<section id="gaps"')).slice(0, 400), /Evidence 3 of 3<\/b>Observed reporting patterns/);
  for (const label of ['Evidence 1 of 3</b>Worked example', 'Evidence 2 of 3</b>Retrospective simulation', 'Evidence 3 of 3</b>Observed reporting patterns', 'picked with hindsight', 'measured demand, assumed behaviour']) assert.ok(page.includes(label), label);
  for (const claim of ['No causal claim', 'No commercial claim', 'No profitability claim', 'No investment claim', 'No national-coverage claim']) assert.ok(page.includes(claim), claim);
});

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += ch;
  }
  assert.equal(cell, '');
  assert.equal(row.length, 0);
  return rows;
}

test('the network download carries sources, UTC dates, units and denominators, and a blank cell plus a status for March 29', () => {
  const text = F.csvNetwork(data, '2026-03-01', '2026-06-30'), rows = parseCsv(text);
  const notes = rows.filter(r => r.length === 1 && r[0].startsWith('# ')).map(r => r[0]), head = rows[notes.length], body = rows.slice(notes.length + 1);
  assert.deepEqual(rows.slice(0, notes.length).map(r => r[0]), notes, 'the notes come first');
  assert.deepEqual(head, ['date_utc', 'reported_tb', 'sites_with_traffic', 'sites_reporting', 'price_usd_per_hnt', 'hnt_paid', 'sites_paid', 'status']);
  const all = notes.join('\n');
  for (const word of ['Helium Mobile hotspots.usage_stats', 'Helium Mobile rewards.data_transfer', 'history.json', data.sources[3].sha256, 'UTC days', '2026-03-01 to 2026-06-30', '122 of the 304 days',
    'Unit of reported_tb: TB per UTC day', 'Unit of sites_with_traffic:', 'Unit of sites_reporting:', 'Unit of price_usd_per_hnt: US dollars per HNT', 'Unit of hnt_paid: HNT', 'Unit of sites_paid:',
    'Denominator: sites_with_traffic is a count out of sites_reporting', 'an empty cell means no record. It is not zero', 'A recorded zero is written as 0', 'No record on 2026-03-29']) assert.ok(all.includes(word), 'the header rows lack: ' + word);
  assert.equal(body.length, 122);
  assert.equal(body[0][0], '2026-03-01');
  assert.equal(body[121][0], '2026-06-30');
  assert.ok(text.includes('\r\n2026-03-29,99.782,14380,14640,,,,no payment records\r\n'));
  const blank = body.filter(r => r[7] !== 'recorded');
  assert.deepEqual(blank, [['2026-03-29', '99.782', '14380', '14640', '', '', '', 'no payment records']]);
  for (const r of body) if (r[7] === 'recorded') assert.ok(r.every(c => c !== ''), r[0] + ' has an empty cell but says recorded');
  // The numbers are the aggregate's own, to the digit.
  const want = data.network.rows.filter(r => r[0] >= '2026-03-01' && r[0] <= '2026-06-30');
  body.forEach((r, i) => assert.deepEqual(r.slice(0, 7), want[i].map(v => v === null ? '' : String(v))));
  assert.ok(!/(^|,)0(,|$)/m.test(body.map(r => r.join(',')).join('\n')), 'no real day in this range has a recorded zero');
  assert.ok(!/\/Users|\/home|cache/.test(text));
});

test('a recorded zero and a missing value read differently in the rows, the status and the download', () => {
  // Invented values, for this test only: a day that recorded zero HNT paid, and a day with no usage records.
  const made = clone(data), zero = F.dayIndex(made, '2026-04-10'), none = F.dayIndex(made, '2026-04-11');
  made.network.rows[zero][5] = 0; made.network.rows[zero][6] = 0;
  made.network.rows[none][1] = null; made.network.rows[none][2] = null; made.network.rows[none][3] = null;
  const rows = F.networkRange(made, '2026-04-10', '2026-04-11');
  assert.equal(rows[0].hntPaid, 0);
  assert.equal(rows[0].status, 'recorded');
  assert.equal(rows[1].reportedTb, null);
  assert.equal(rows[1].status, 'no usage records');
  const lines = F.csvNetwork(made, '2026-04-10', '2026-04-11').trimEnd().split('\r\n').slice(-2);
  assert.match(lines[0], /^2026-04-10,[\d.]+,\d+,\d+,[\d.]+,0,0,recorded$/);
  assert.match(lines[1], /^2026-04-11,,,,[\d.]+,[\d.]+,\d+,no usage records$/);
  assert.equal(F.csvCell(0), '0');
  assert.equal(F.csvCell(null), '');
  assert.equal(F.csvCell(undefined), '');
  assert.equal(F.csvCell('a "quoted", cell'), '"a ""quoted"", cell"');
  const o = k => F.rowStatus(Object.assign({reportedTb: 1, sitesWithTraffic: 1, sitesReporting: 1, priceUsd: 1, hntPaid: 1, sitesPaid: 1}, k));
  assert.equal(o({}), 'recorded');
  assert.equal(o({priceUsd: 0, hntPaid: 0, sitesPaid: 0}), 'recorded');
  assert.equal(o({priceUsd: null, hntPaid: null, sitesPaid: null}), 'no payment records');
  assert.equal(o({priceUsd: null}), 'payment records incomplete');
  assert.equal(o({reportedTb: null, sitesWithTraffic: null, sitesReporting: null, priceUsd: null, hntPaid: null, sitesPaid: null}), 'no records');
  // The line is never drawn across a blank day: March 29 splits the price into two runs and leaves traffic whole.
  const days = F.networkRange(data, '2026-03-27', '2026-03-31');
  assert.deepEqual(F.runs(days, 'priceUsd').map(run => run.map(p => p.i)), [[0, 1], [3, 4]]);
  assert.deepEqual(F.runs(days, 'hntPaid').map(run => run.length), [2, 2]);
  assert.deepEqual(F.runs(days, 'reportedTb').map(run => run.length), [5]);
  assert.equal(F.linePath(F.runs(days, 'priceUsd')[0], i => i * 10, v => v).split('L').length, 2);
  assert.deepEqual(F.blankDays(days).map(d => [d.day, d.status]), [['2026-03-29', 'no payment records']]);
  assert.equal(F.missingWord('priceUsd'), 'no payment records');
  assert.equal(F.missingWord('reportedTb'), 'no usage records');
});

test('the comparison download keeps the left-out date blank with a status', () => {
  const rows = parseCsv(F.csvComparison(data)), notes = rows.filter(r => r.length === 1).map(r => r[0]).join('\n'), head = rows.find(r => r[0] === 'decision_date_utc'), body = rows.slice(rows.indexOf(head) + 1);
  for (const word of ['2026-12-30-development.json', '2026-12-30-development-prices.json', data.sources[0].sha256, data.sources[1].sha256, 'UTC days', '1 GB = 1,000,000,000 bytes', 'candidate minus equal shares',
    'All dates: 15 dates, 150 boards', 'Matched set: 14 dates, 140 boards', 'an empty cell means no result. It is not zero']) assert.ok(notes.includes(word), word);
  assert.equal(body.length, 15);
  const at = name => head.indexOf(name), left = body.find(r => r[0] === '2026-03-23');
  assert.equal(left[at('fixed_diff_gb')], '185.93');
  for (const name of ['recorded_equal_gb', 'recorded_candidate_gb', 'recorded_diff_gb', 'recorded_boards_ahead', 'recorded_boards_behind', 'price_min_usd_per_hnt', 'price_mean_usd_per_hnt', 'price_max_usd_per_hnt']) assert.equal(left[at(name)], '', name);
  assert.equal(left[at('in_matched_set')], 'no');
  assert.match(left[at('status')], /^no recorded-price result: No recorded price for 2026-03-29/);
  assert.equal(body.filter(r => r[at('in_matched_set')] === 'yes').length, 14);
  assert.equal(body.filter(r => r[at('in_clean_follow_up_set')] === 'yes').length, 7);
  for (const r of body) if (r[at('in_matched_set')] === 'yes') assert.ok(r.every(c => c !== ''));
});

test('a link is read from public parameters only, and a bad one falls back with a note', () => {
  const base = F.defaults(data);
  assert.deepEqual(base, {price: 'fixed', date: '2026-02-09', from: '2025-12-05', to: '2026-10-04', day: '2026-10-04'});
  assert.deepEqual(F.parseParams('', data), {state: base, notes: []});
  assert.deepEqual(F.parseParams('?price=recorded&date=2026-02-09&from=2026-03-01&to=2026-06-30', data),
    {state: {price: 'recorded', date: '2026-02-09', from: '2026-03-01', to: '2026-06-30', day: '2026-06-30'}, notes: []});
  assert.deepEqual(F.parseParams('?day=2026-03-29&from=2026-03-01&to=2026-04-30', data).state.day, '2026-03-29');
  const cases = [
    ['?price=spot', /not a price view/, 'price'],
    ['?date=2026-02-10', /not one of the 15 decision dates/, 'date'],
    ['?date=', /not one of the 15/, 'date'],
    ['?from=2026-13-01', /not a day between 2025-12-05 and 2026-10-04/, 'from'],
    ['?from=2026-02-30', /not a day between/, 'from'],
    ['?to=2026-10-05', /not a day between/, 'to'],          // the reserved days are not in the file, so they cannot be asked for
    ['?to=2026-12-20', /not a day between/, 'to'],
    ['?from=2026-06-30&to=2026-03-01', /ends before it starts/, 'from'],
    ['?from=2026-03-01&to=2026-03-10&day=2026-05-01', /not a day inside the range/, 'day'],
    ['?site=abc', /"site" is not a setting of this page/, 'price'],
    ['?price=fixed&price=recorded', /appears twice/, null],
    ['?price=%E0%A4%A', /could not be read/, 'price']
  ];
  for (const [query, why, key] of cases) {
    const got = F.parseParams(query, data);
    assert.equal(got.notes.length, 1, query);
    assert.match(got.notes[0], why);
    if (key === 'day') assert.equal(got.state.day, got.state.to);
    else if (key) assert.equal(got.state[key], base[key], query + ' falls back');
  }
  assert.equal(F.parseParams('?from=2026-06-30&to=2026-03-01', data).state.to, base.to);
  assert.equal(F.parseParams('?price=fixed&price=recorded', data).state.price, 'fixed');
  // A hostile value is clipped and only ever handed back as text.
  const note = F.parseParams('?price=' + encodeURIComponent('<img src=x onerror=alert(1)>' + 'x'.repeat(200)), data).notes[0];
  assert.ok(note.length < 90);
  // The link is deterministic: the same view gives the same query, and reading it back gives the same view.
  for (const query of ['?price=recorded&date=2026-03-23&from=2026-03-01&to=2026-06-30&day=2026-03-29', '?price=fixed&date=2026-08-24&from=2025-12-05&to=2025-12-05&day=2025-12-05']) {
    const view = F.parseParams(query, data);
    assert.deepEqual(view.notes, []);
    assert.equal(F.toQuery(view.state), query);
    assert.deepEqual(F.parseParams(F.toQuery(view.state), data), view);
  }
  assert.deepEqual(F.PARAMS, ['price', 'date', 'from', 'to', 'day']);
});

test('the case summary holds allowlisted public fields only: no paths, no identifiers', () => {
  const walk = (value, allow, where) => {
    if (Array.isArray(value)) return value.forEach((v, i) => walk(v, allow, where + '[' + i + ']'));
    if (value && typeof value === 'object') {
      assert.ok(allow && allow !== true || where.endsWith('.units'), where + ' is an object but the allowlist has a leaf there');
      for (const key of Object.keys(value)) {
        if (where.endsWith('.units')) assert.ok(F.COLUMNS.includes(key), where + '.' + key);
        else { assert.ok(Object.prototype.hasOwnProperty.call(allow, key), where + '.' + key + ' is not on the allowlist'); walk(value[key], allow[key], where + '.' + key); }
      }
      return;
    }
    if (typeof value === 'string') {
      assert.ok(!/[\\/]/.test(value), where + ' holds a path separator: ' + value);
      if (!/\.sha256$/.test(where.replace(/\[\d+\]/g, ''))) assert.ok(!/[0-9a-f]{16,}/.test(value), where + ' holds a long identifier');
    }
  };
  const views = ['?price=recorded&date=2026-02-09&from=2026-03-01&to=2026-06-30', '?price=fixed&date=2026-03-23&from=2026-03-20&to=2026-04-05&day=2026-03-29', ''];
  for (const query of views) {
    const state = F.parseParams(query, data).state, summary = F.caseSummary(data, state), text = F.caseText(data, state);
    walk(summary, F.CASE_ALLOW, 'summary');
    assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify(summary)));
    assert.equal(F.caseText(data, state), text, 'the same view gives the same bytes');
    assert.ok(!/Users|home|cache|salt|digest|identity|panel|research|pipeline|tools/.test(text.replace(/panels?\b/g, '')), 'a folder or an identifier word is in the export');
    assert.deepEqual(summary.sources.map(s => Object.keys(s)), data.sources.map(() => ['file', 'sha256']));
    assert.deepEqual(summary.sources.map(s => s.file), ['2026-12-30-development.json', '2026-12-30-development-prices.json', '2026-12-30-gap-study.json', 'history.json', '2026-12-31-sizing-1.json']);
    assert.deepEqual(summary.sources.map(s => s.sha256), data.sources.map(s => s.sha256));
    assert.deepEqual(summary.view, Object.assign({priceLabel: summary.view.priceLabel}, state));
    assert.equal(summary.link, 'findings.html' + F.toQuery(state) + '#results');
    assert.equal(summary.matchedSet.dates, 14);
    assert.deepEqual(summary.matchedSet.leftOut, ['2026-03-23']);
    assert.equal(summary.totals.fixed.diffGb, data.comparison.totals.matchedFixed.diffGb);
    assert.equal(summary.totals.recorded.diffGb, data.comparison.totals.matchedRecorded.diffGb);
    assert.ok(text.length < 6000, 'the summary is small');
  }
  // The left-out date and the blank day stay blank in the export: null and a status, never zero.
  const blank = F.caseSummary(data, F.parseParams(views[1], data).state);
  assert.deepEqual(blank.selectedDate.recorded, {state: 'unavailable', why: 'No recorded price for 2026-03-29. No price is filled in.'});
  assert.deepEqual([blank.network.selectedDay.priceUsd, blank.network.selectedDay.hntPaid, blank.network.selectedDay.sitesPaid, blank.network.selectedDay.status], [null, null, null, 'no payment records']);
  assert.ok(blank.network.selectedDay.reportedTb > 0);
  assert.deepEqual(blank.network.blankDays, [{day: '2026-03-29', status: 'no payment records'}]);
});

test('each chart has a trace that names its fields, its source reports with a hash, and the scripts', () => {
  const ids = Object.keys(F.TRACES);
  assert.deepEqual(ids, ['compare', 'day21', 'payments', 'cash', 'network', 'gaps']);
  for (const id of ids) {
    const t = F.trace(data, id);
    assert.equal(t.aggregate, 'evidence.json');
    assert.equal(t.schema, 'deflate-evidence-1');
    assert.equal(t.builtBy, 'python3 tools/build_evidence.py --write');
    assert.ok(t.fields.length >= 4);
    for (const f of t.fields) assert.equal(f.found, true, id + ' reads ' + f.path + ', which is not in the aggregate');
    assert.ok(t.sources.length >= 1);
    for (const s of t.sources) {
      const real = data.sources.find(x => F.fileName(x.file) === s.file);
      assert.ok(real, id + ' names ' + s.file);
      assert.equal(s.sha256, real.sha256.slice(0, 12));
      assert.match(s.madeBy, /^(node|python) [a-z]+\.(js|py)( |$)/);
      assert.ok(!s.madeBy.includes('/'), 'a trace names a folder: ' + s.madeBy);
    }
    assert.ok(page.includes('data-trace="' + id + '"'), 'the page has no trace control for ' + id);
  }
  assert.equal(F.trace(data, 'nothing'), null);
  const broken = clone(data);
  delete broken.comparison.totals.cleanDay21.netDiffGb;
  assert.equal(F.trace(broken, 'day21').fields.find(f => /netDiffGb/.test(f.path)).found, false);
});

test('formats, scales and the one-site arithmetic', () => {
  assert.equal(F.format(-1412.79, 's2'), M + '1,412.79');
  assert.equal(F.format(2153.04, 's2'), '+2,153.04');
  assert.equal(F.format(0, 's2'), '0.00');
  assert.equal(F.format(-0.001, 's2'), '0.00');
  assert.equal(F.format(-0.4, 'int'), '0');
  assert.equal(F.format(2, 'usd'), '$2');
  assert.equal(F.format(1.25, 'usd'), '$1.25');
  assert.equal(F.format(0.1, 'usd2'), '$0.10');
  assert.equal(F.format('2026-03-29', 'date'), 'March 29, 2026');
  assert.equal(F.format('2026-03-29', 'smdy'), 'Mar 29, 2026');
  assert.equal(F.format('2026-08', 'month'), 'August 2026');
  assert.throws(() => F.format(1, 'nope'), /Unknown format/);
  assert.equal(F.parseDay('2026-02-30'), null);
  assert.equal(F.parseDay('2026-2-3'), null);
  assert.equal(F.addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(F.get(data, 'nothing.here'), undefined);
  assert.equal(F.get(data, 'comparison.dates[].date').length, 15);
  assert.deepEqual([0.9, 1, 1.9, 2.4, 3, 7, 221.8, 1966.76].map(F.niceMax), [1, 1, 2, 2.5, 5, 10, 250, 2000]);
  assert.deepEqual(F.dayTicks('2025-12-05', '2026-10-04').map(t => t.label), ['Jan 2026', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct']);
  assert.deepEqual(F.dayTicks('2026-03-27', '2026-03-31').map(t => t.label), ['Mar 27', 'Mar 28', 'Mar 29', 'Mar 30', 'Mar 31']);
  assert.equal(F.dayTicks('2026-03-20', '2026-04-10').length, 4);
  const d = data.comparison.design, at = F.equalShareNeed(data, d.planningPrice);
  assert.equal(at.grantHnt, d.budgetHnt / d.sitesPerBoard);
  assert.equal(at.costUsd, d.dailyCostUsd * d.fundedDays);
  assert.equal(at.shortUsd, at.costUsd - d.reserveUsd - at.grantHnt * d.planningPrice);
  assert.ok(Math.abs(at.needGb - at.shortUsd / d.feePerGbUsd) < 1e-9);
  assert.ok(F.equalShareNeed(data, data.prices.median).needGb > at.needGb, 'a lower price leaves more for traffic to cover');
  assert.equal(F.equalShareNeed(data, 100).needGb, 0);
});

test('the page mirrors the app navigation and keeps private things and browser storage out', () => {
  const nav = page.slice(page.indexOf('<nav aria-label="Main">'), page.indexOf('</nav>'));
  assert.deepEqual([...nav.matchAll(/<a href="([^"]+)"( aria-current="page")?>([^<]+)<\/a>/g)].map(m => [m[1], m[3], !!m[2]]),
    [['index.html#start', 'Start', false], ['index.html#draft', 'Challenge', false], ['index.html#lab', 'Funding lab', false], ['index.html#learn', 'Workshop', false], ['index.html#geo', 'Regions', false], ['findings.html', 'Findings', true]]);
  const home = '/' + 'Users/', cache = '.' + 'cache';
  for (const [name, text] of [['page', page], ['script', script], ['template', template]]) {
    for (const word of [home, '/home/', cache, 'panel.salt', 'hotspot_key', 'localStorage', 'sessionStorage', 'indexedDB', 'document.cookie']) assert.ok(!text.includes(word), name + ' holds ' + word);
    assert.ok(!/(?<![A-Za-z0-9])1[1-9A-HJ-NP-Za-km-z]{48,54}(?![A-Za-z0-9])/.test(text), name + ' holds a key-shaped string');
  }
  // The copy of the aggregate inside the page is the aggregate, with each source report and script named without its folder.
  const inside = page.slice(page.indexOf('id="evidence-data">') + 19, page.indexOf('</script>', page.indexOf('id="evidence-data">')));
  assert.deepEqual(JSON.parse(inside), F.publicCopy(data));
  const carried = JSON.parse(inside), {sources: _a, ...rest} = carried, {sources: _b, ...whole} = data;
  assert.deepEqual(rest, whole);
  assert.deepEqual(carried.sources.map(s => [s.file, s.sha256, s.madeBy]), data.sources.map(s => [s.file.split('/').pop(), s.sha256, s.madeBy.split(' ').map(w => w.split('/').pop()).join(' ')]));
  // tests/research.test.js keeps the research folder out of the shipped app. The same rule, checked here for this page and its script.
  for (const [name, text] of [['page', page], ['script', script]]) assert.doesNotMatch(text, /research\/|pipeline\/|walkforward|diagnostic\.js|fixtures\.js/, name);
  assert.ok(!/<script[^>]+src="https?:|<link[^>]+href="https?:|@import|url\(https?:/.test(page), 'the page loads nothing from the network');
  assert.match(page, /withheld until a primary source and its date have been checked/);
  const ids = [...page.replace(/<script[\s\S]*?<\/script>/g, '').matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], 'an id is used twice');
  for (const id of script.match(/\$\('([A-Za-z0-9-]+)'\)/g).map(s => s.slice(3, -2))) assert.ok(ids.includes(id) || id === 'evidence-data', 'the script reads #' + id + ', which the page does not have');
});

test('the build fails on a stale or inconsistent page and two builds are byte-identical', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-findings-'));
  try {
    const needed = ['tools/build_findings.py', 'tools/build_evidence.py', 'tools/findings.template.html', 'dist/evidence.json', 'dist/findings.js', 'dist/findings.html', 'pipeline/history.json',
      'research/reports/2026-12-30-development.json', 'research/reports/2026-12-30-development-prices.json', 'research/reports/2026-12-30-gap-study.json',
      'research/reports/2026-12-31-sizing-1.json', 'research/SIZING-DESIGN.md'];   // the exploratory sizing report and the design it is checked against, added 2026-12-31
    const fresh = () => { for (const rel of needed) { fs.mkdirSync(path.dirname(path.join(dir, rel)), {recursive: true}); fs.copyFileSync(path.join(ROOT, rel), path.join(dir, rel)); } };
    const build = (...args) => spawnSync('python3', [path.join(dir, 'tools/build_findings.py'), ...args], {encoding: 'utf8', cwd: dir});
    const at = rel => path.join(dir, rel);
    fresh();
    let out = build();
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /matches the template and dist\/evidence\.json \(\d+ figures checked/);
    assert.equal(build('--write').status, 0);
    const first = fs.readFileSync(at('dist/findings.html'));
    assert.equal(build('--write').status, 0);
    assert.ok(first.equals(fs.readFileSync(at('dist/findings.html'))), 'two builds differ');
    assert.ok(first.equals(fs.readFileSync(path.join(ROOT, 'dist/findings.html'))), 'the page in dist is not what a clean build produces');

    const stale = (rel, change, why) => {
      fresh();
      const was = fs.readFileSync(at(rel), 'utf8'), now = change(was);
      assert.notEqual(now, was, 'this case did not change ' + rel);
      fs.writeFileSync(at(rel), now);
      const before = fs.readFileSync(at('dist/findings.html'));
      for (const args of [[], ['--write']]) {
        if (rel === 'dist/findings.html' && args.length) continue;          // --write repairs a stale page: that is its job
        out = build(...args);
        assert.notEqual(out.status, 0, rel + ' ' + args.join(' ') + ' should fail');
        assert.match(out.stderr, why);
        assert.ok(before.equals(fs.readFileSync(at('dist/findings.html'))), 'a failed build wrote the page');
      }
    };
    // A figure edited in the page by hand, a different figure in the aggregate, and a stray byte.
    stale('dist/findings.html', s => s.replace('>+1,967.11<', '>+1,967.12<'), /shows a figure that differs[\s\S]*matchedFixed\.diffGb shows \+1,967\.12, the field gives \+1,967\.11/);
    stale('dist/findings.html', s => s + '\n', /not what the current template and aggregates produce/);
    stale('dist/evidence.json', s => s.replace('"diffGb":1967.11', '"diffGb":1967.12'), /out of date with the dated reports/);
    stale('dist/evidence.json', s => s.replace('deflate-evidence-1', 'deflate-evidence-2'), /out of date/);
    // A report that moved since the aggregate was built.
    stale('research/reports/2026-12-30-development-prices.json', s => s.replace(/"below1":\s*176/, '"below1":175'), /Stale or inconsistent aggregate/);
    // A figure typed into the template, a field that does not exist, and an unknown format.
    stale('tools/findings.template.html', s => s.replace('<h3>What happened</h3><p>', '<h3>What happened</h3><p>The plan served 1,967.11 GB more. '), /figures typed in by hand: 1,967\.11/);
    stale('tools/findings.template.html', s => s.replace('{{prices.below1|int}}', '{{prices.below3|int}}'), /reads prices\.below3, which is not in dist\/evidence\.json/);
    stale('tools/findings.template.html', s => s.replace('{{prices.below1|int}}', '{{prices.below1|loud}}'), /unknown format 'loud'/);
    stale('tools/findings.template.html', s => s.replace('/*EVIDENCE*/', ''), /EVIDENCE/);
    fresh();
    out = build('--force');
    assert.notEqual(out.status, 0);
    assert.match(out.stderr, /usage/);
    fs.rmSync(at('dist/findings.html'));
    assert.match(build().stderr, /dist\/findings\.html is missing/);
    assert.ok(!fs.existsSync(at('tools/__pycache__')), 'the build left compiled files behind');
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
