/* Regression tests for the independent review of 2026-12-29.

   Each test was written to FAIL against the reviewed code and was run red
   before the fix. Every panel here is made up. Real 2026 dates are used only
   so the made-up panels follow the same calendar as the real study. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const W = require('../research/walkforward.js'), E = require('../research/evaluate.js'), C = require('../research/calendar.js');
const G = require('../research/gaps.js'), L = require('../research/lib.js');

// A made-up panel on real calendar dates. `lag` is the morning a report
// becomes visible: 1 is the next morning, 2 is the morning after that.
function make({start = '2026-08-10', end = '2026-12-20', lag = 1, sites = 40, kind = 'rehearsal', value = (i, j) => (((i + 1) * (j + 1)) % 150 + 1) * 1e8} = {}) {
  const days = []; for (let d = start; d <= end; d = C.add(d, 1)) days.push(d);
  return {format: 'signal-panel-2', kind, availability: 'received', revisionsKept: false,
    provenance: {label: 'MADE-UP PANEL', identity: 'made-up-salt-1', generation: 'made-up-generation-1'}, days,
    sites: Array.from({length: sites}, (_, i) => ({id: 'fake' + String(i).padStart(3, '0'), bytes: days.map((_, j) => value(i, j)), arrived: days.map((_, j) => j + lag)}))};
}
const small = {...W.PROTOCOL, boardsPerDecision: 2, draws: 20, policies: ['none', 'equal', 'flex+topup', 'robust+topup']};
const DATES = E.FROZEN.evaluation.decisions;
// 2026-12-30, second review: a run now needs a specification that names its
// source, and an approval with a go-ahead, even on a made-up panel. These two
// helpers supply invented ones. Nothing here touches the real approval record.
const gate = spec => ({approvals: {format: 'signal-approvals-1', approvals: [{spec: spec.sha, actor: 'made-up reviewer (not a person)', date: '2026-12-30'}]}, authorization: {spec: spec.sha, phrase: E.PHRASE}});
const specOf = (panel, more = {}, cfg = small) => E.specFor(cfg, {candidate: 'robust+topup', dates: DATES, source: E.expectedSource(panel), ...more});

// ------------------------------------------------------------ B. the decision clock

test('a batch that arrives 84 minutes after midnight does not empty the study', () => {
  // 2026-12-30, second review: decided on day 57, not 56. A buffer day needs 57 days behind it, and a decision one day short is now refused instead of quietly using seven weeks.
  const midnight = W.loadPanel(make({start: '2026-05-01', end: '2026-07-09', sites: 20, lag: 1}));
  const late = W.loadPanel(make({start: '2026-05-01', end: '2026-07-09', sites: 20, lag: 2}));   // received 01:24, visible the morning after
  // Protocol 1.0's clock needs yesterday's report at midnight. A midnight batch has it. A late batch never does.
  assert.equal(W.decide(midnight, 57, {...small, buffer: 0}).eligible, 20);
  const empty = W.decide(late, 57, {...small, buffer: 0});
  assert.match(empty.skipped, /Fewer than 20 eligible/);
  // The loss is explained, not silent: every site had all 14 reports, none of them visible in time.
  assert.deepEqual([empty.diagnostics.completeInWindow, empty.unseen.notYetVisible], [0, 20]);
  // One closed day of buffer: history ends at t-2 and everyone is eligible again.
  const buffered = W.decide(late, 57, {...small, buffer: 1});
  assert.equal(buffered.eligible, 20);
  assert.deepEqual([buffered.lastHistoryDay, buffered.diagnostics.completeInWindow], [late.days[55], 20]);
  assert.match(W.decide(late, 56, {...small, buffer: 1}).skipped, /Fewer than 57 days of history/);
});

test('with a buffer day the forecast still lines up weekday for weekday', () => {
  // Day j carries j GB, so any value says which day it came from.
  const p = W.loadPanel(make({start: '2026-05-01', end: '2026-07-09', sites: 20, lag: 2, value: (i, j) => (j + 1) * 1e9}));
  // 2026-12-30, second review: decided on day 57 (see the test above), so every day number below is one higher than before.
  const d = W.decide(p, 57, {...small, buffer: 1});
  // Target days 57..63. The newest visible day with the same weekday: 50..55 for the first six, and 49 for the seventh (56 is not closed yet).
  assert.deepEqual(d.boards[0].features.forecastDays, [50, 51, 52, 53, 54, 55, 49]);
  // With a midnight batch and no buffer it is simply last week.
  const prompt = W.loadPanel(make({start: '2026-05-01', end: '2026-07-09', sites: 20, lag: 1, value: (i, j) => (j + 1) * 1e9}));
  assert.deepEqual(W.decide(prompt, 57, {...small, buffer: 0}).boards[0].features.forecastDays, [50, 51, 52, 53, 54, 55, 56]);
  // Eight weekday-aligned weeks then need 57 days of history, not 56.
  assert.deepEqual([W.historyNeeded({...small, buffer: 0}), W.historyNeeded({...small, buffer: 1})], [56, 57]);
  assert.deepEqual([C.requiredFrom('2026-02-09', {buffer: 0}), C.requiredFrom('2026-02-09', {buffer: 1})], ['2025-12-15', '2025-12-14']);
  // Late data is never moved backward: the view at day 56 does not contain day 55.
  assert.equal(W.asOf(p, 57).sites[0].bytes[56], null);
});

test('a real run stops when a decision date has nothing to compare, and says which date', () => {
  const raw = make({start: '2025-12-05', end: '2026-10-04', lag: 2, kind: 'history'});
  const cfg = {...small, calendar: C.MANIFEST.development, exposed: C.MANIFEST.exposed};
  assert.throws(() => W.walk(W.loadPanel(raw), {...cfg, buffer: 0}), /No usable comparison.*2026-02-09/s);
  const ok = W.walk(W.loadPanel(raw), {...cfg, buffer: 1});
  assert.equal(ok.summary.development.counts.scored, 15);
  // Every decision prints what it had to work with.
  const first = ok.development[0].decision;
  // 2026-12-30, second review: two more counts, how many lookback days there are and how many of them were verified.
  assert.deepEqual(Object.keys(first.diagnostics).sort(), ['boards', 'completeInWindow', 'eligible', 'known', 'lookbackDays', 'lookbackVerifiedDays', 'lost', 'usableWeeks', 'verifiedDays']);
  assert.deepEqual([first.diagnostics.lookbackDays, first.diagnostics.lookbackVerifiedDays], [56, 56]);
  assert.deepEqual([first.diagnostics.verifiedDays, first.diagnostics.eligible, first.diagnostics.boards], [14, 40, 2]);
});

// ------------------------------------------------------------ D. one calendar

test('the code runs the dates the protocol names, and no others', () => {
  const m = C.MANIFEST;
  assert.equal(m.development.length, 17);
  assert.deepEqual([m.development[0], m.development[16]], ['2026-02-09', '2026-09-21']);
  assert.ok(m.development.every((d, i) => !i || C.add(m.development[i - 1], 14) === d));
  assert.deepEqual(m.exposed, ['2026-09-07', '2026-09-21']);
  assert.deepEqual(m.reserved, DATES);
  assert.deepEqual(m.independent, ['2026-10-05', '2026-11-02', '2026-11-30']);
  assert.deepEqual(C.calendar(C.MEASURED).windows.map(w => w.decision), m.development);
  // The harness uses exactly those dates on a panel covering the measured range.
  const panel = W.loadPanel(make({start: '2025-12-05', end: '2026-10-04', lag: 2, kind: 'history'}));
  const plan = W.schedule(panel, {...small, buffer: 1, calendar: m.development, exposed: m.exposed});
  assert.deepEqual(plan.development.map(t => panel.days[t]), m.development.filter(d => !m.exposed.includes(d)));
  assert.deepEqual(plan.exposed.map(t => panel.days[t]), m.exposed);
  assert.deepEqual(plan.final, []);                                     // no relative "last three windows" on real data
  // A real panel without the explicit calendar is refused, and so is a date the panel cannot support.
  assert.throws(() => W.schedule(panel, {...small, buffer: 1}), /explicit calendar/);
  assert.throws(() => W.schedule(panel, {...small, buffer: 1, calendar: ['2026-01-12']}), /2026-01-12.*history/s);
  assert.throws(() => W.schedule(panel, {...small, buffer: 1, calendar: ['2026-10-05']}), /2026-10-05.*not in the panel/s);
});

// ------------------------------------------------------------ C. what a lock binds

test('changed daily inputs change the lock even when every total stays the same', () => {
  const locks = [1, -1].map(sign => {
    const raw = make({sites: 20, value: (i, j) => 20e9 + (j === 54 ? 1 : j === 55 ? -1 : 0) * sign * 1e9});
    return E.lock(W.loadPanel(raw), DATES);
  });
  assert.notEqual(locks[0].hash, locks[1].hash);
  assert.notEqual(locks[0].made[0].boards[0].inputs, locks[1].made[0].boards[0].inputs);
});

test('a lock cannot be scored under different settings, a different source, or a changed past', () => {
  const full = W.loadPanel(make()), locked = E.lock(full, DATES, small);
  assert.throws(() => E.measure(full, locked, {...small, cost: 1.75}), /settings/);
  assert.throws(() => E.measure(full, locked, {...small, price: 1}), /settings/);
  const other = make(); other.provenance = {...other.provenance, generation: 'made-up-generation-2'};
  assert.throws(() => E.measure(W.loadPanel(other), locked, small), /source/);
  const salted = make(); salted.provenance = {...salted.provenance, identity: 'made-up-salt-2'};
  assert.throws(() => E.measure(W.loadPanel(salted), locked, small), /source/);
  const past = make(); past.sites.forEach(s => { s.bytes[55] = 0; });
  assert.throws(() => E.measure(W.loadPanel(past), locked, small), /history .* changed|inputs/);
  // A declared what-if is allowed, is labelled, and never becomes the primary result.
  const low = E.measure(full, locked, small);
  assert.equal(low[0].lowPrice, 1);
});

test('an incomplete block gets diagnostics and no verdict', () => {
  const short = W.loadPanel(make({end: '2026-12-05'})), s = E.summarize(E.measure(short, E.lock(short, DATES, small), small));
  assert.equal(s.policies['robust+topup'].primaryPooledVsEqualGb, null);
  assert.equal(s.verdict.complete, false);
  assert.match(s.verdict.withheld.join(' | '), /2026-11-30/);
  assert.deepEqual(s.verdict.datesScored, DATES.slice(0, 4));
  // A plan that fails on some boards is not compared on the boards that are left.
  const full = W.loadPanel(make());
  const faulty = {...small, extra: {unreliable: c => { if (c.ids.includes('fake000')) throw Error('made-up fault'); return c.ids.map(() => 5); }}};
  const part = E.summarize(E.measure(full, E.lock(full, DATES, faulty), faulty));
  assert.equal(part.policies.unreliable.primaryPooledVsEqualGb, null);
  assert.deepEqual([part.policies.unreliable.boards, part.policies.unreliable.boardsExpected], [5, 10]);
  assert.match(part.policies.unreliable.withheld.join(' | '), /failed on 5 of 10 boards/);
  // The complete case still has its number.
  const whole = E.summarize(E.measure(full, E.lock(full, DATES, small), small));
  assert.equal(typeof whole.policies['robust+topup'].primaryPooledVsEqualGb, 'number');
  assert.equal(whole.verdict.complete, true);
});

test('a date that cannot fill every declared board has no verdict', () => {
  // 30 sites fill one board of 20, not the two the settings declare. (Found by the rehearsal on 2026-12-30: 42 of 50 boards had passed as complete.)
  const thin = W.loadPanel(make({sites: 30})), s = E.summarize(E.measure(thin, E.lock(thin, DATES, small), small));
  assert.equal(s.verdict.complete, false);
  assert.match(s.verdict.withheld.join(' | '), /2026-10-05 made 1 of 2 boards/);
  assert.equal(s.policies['robust+topup'].primaryPooledVsEqualGb, null);
  const ts = specOf(thin), run = E.sequence(thin, ts, gate(ts));
  assert.equal(run.released, null);
  // The rehearsal of the proposed run fills all 50.
  const r = E.rehearse(1);
  // 2026-12-30, second review: the proposed candidate is now exact+topup (Richard's decision 4).
  assert.deepEqual([r.run.released.verdict.complete, r.run.released.policies['exact+topup'].boards, r.run.released.policies['exact+topup'].boardsExpected], [true, 50, 50]);
  assert.deepEqual(r.opened.map(o => o.lastDay), ['2026-10-04', '2026-10-18', '2026-11-01', '2026-11-15', '2026-11-29']);
  assert.deepEqual(r.run.journal.filter(e => e.type === 'decision').map(e => e.lastHistoryDay), ['2026-10-03', '2026-10-17', '2026-10-31', '2026-11-14', '2026-11-28']);
  assert.equal(r.refused.length, 0);
});

test('the three day-21 dates are named in advance and a missing one is shown as missing', () => {
  const raw = make(); raw.source = raw.days.map((_, i) => i !== 56); raw.sites.forEach(s => { s.bytes[56] = null; });   // October 5 cannot be verified
  const panel = W.loadPanel(raw), s = E.summarize(E.measure(panel, E.lock(panel, DATES, small), small));
  const after = s.policies.equal.afterFunding;
  assert.deepEqual(after.independentDates, ['2026-10-05', '2026-11-02', '2026-11-30']);
  assert.deepEqual(after.independentMissing, ['2026-10-05']);
  assert.equal(s.verdict.complete, false);
});

// ------------------------------------------------------------ A. a run that can actually be carried out

test('the confirmatory run is closed by default, decides in date order, and holds results to the end', () => {
  const raw = make(), panel = W.loadPanel(raw), spec = specOf(panel);
  // Real history: refused unless authorised on purpose, and the attempt is written down.
  const real = W.loadPanel({...make(), kind: 'history'}), log = [];
  assert.throws(() => E.sequence(real, spec, {journal: log}), /closed/);
  assert.deepEqual(log.map(x => [x.type, x.why.includes('closed')]), [['refused', true]]);
  // A rehearsal on a made-up panel runs the same code.
  const run = E.sequence(panel, spec, gate(spec));
  assert.deepEqual(run.journal.filter(x => x.type === 'decision').map(x => x.date), DATES);
  // Each decision is frozen before its own outcome is read, and each entry is chained to the one before.
  const order = run.journal.map(x => x.type + ' ' + (x.date || ''));
  DATES.forEach(d => assert.ok(order.indexOf('decision ' + d) < order.indexOf('outcome ' + d)));
  run.journal.forEach((x, i) => assert.equal(x.previous, i ? run.journal[i - 1].hash : null));
  assert.equal(run.journal[0].spec, spec.sha);
  assert.equal(run.released.verdict.complete, true);
  // Later decisions may use earlier outcomes as history. The first decision cannot see its own.
  const changed = make(); changed.sites.forEach(s => { for (let j = 56; j < 70; j++) s.bytes[j] = 0; });
  const again = E.sequence(W.loadPanel(changed), spec, gate(spec)), hashes = r => r.journal.filter(x => x.type === 'decision').map(x => x.decision);
  assert.equal(hashes(again)[0], hashes(run)[0]);
  assert.notEqual(hashes(again)[1], hashes(run)[1]);
  // A truncated run releases no comparison at all, only dates and counts.
  const cut = E.sequence(W.loadPanel(make({end: '2026-12-05'})), spec, gate(spec));
  assert.equal(cut.released, null);
  assert.match(cut.withheld.join(' | '), /2026-11-30/);
  assert.deepEqual(Object.keys(cut.diagnostics[0]).sort(), ['boards', 'date', 'eligible', 'state']);
});

test('nothing a plan is handed reaches past its decision day', () => {
  const panel = W.loadPanel(make()), seen = [];
  const spy = {...small, extra: {spy: c => { seen.push(JSON.stringify(c)); return c.ids.map(() => 5); }}};
  const spec = specOf(panel, {candidate: 'spy', dates: DATES.slice(0, 1)}, spy);
  const reader = E.reader(panel);
  E.sequence(reader, spec, gate(spec));
  // The prefix handed over ends the day before the decision.
  assert.equal(reader.opened[0].lastDay, '2026-10-04');
  // Asking for a later prefix out of order, or for an outcome before its decision is frozen, is refused and logged.
  const strict = E.reader(panel);
  assert.throws(() => strict.outcome('2026-10-05'), /before its decision/);
  strict.prefix('2026-10-19');
  assert.throws(() => strict.prefix('2026-10-05'), /date order/);
  assert.deepEqual(strict.refused.length, 2);
});

test('a run refuses a panel that was named and sampled with a different private salt', () => {
  const spec = specOf(W.loadPanel(make()), {identity: 'made-up-salt-1'});
  assert.equal(E.sequence(W.loadPanel(make()), spec, gate(spec)).released.verdict.complete, true);
  // A different salt renames every site, and the boards are drawn by name: it is a different sample.
  const other = make(); other.provenance = {...other.provenance, identity: 'made-up-salt-2'};
  other.sites.forEach((site, i) => { site.id = 'other' + String(997 * (i + 1) % 1000).padStart(3, '0'); });
  const log = [];
  assert.throws(() => E.sequence(W.loadPanel(other), spec, {...gate(spec), journal: log}), /different private salt/);
  assert.deepEqual(log.map(x => x.type), ['refused']);
  // The identity is part of what gets approved: the same rule with another identity is another specification.
  assert.notEqual(E.specFor(small, {candidate: 'robust+topup', dates: DATES, identity: 'made-up-salt-2'}).sha, spec.sha);
  // Real history cannot be specified without one.
  const real = W.loadPanel({...make(), kind: 'history'}), loose = E.specFor(small, {candidate: 'robust+topup', dates: DATES});
  assert.equal(loose.identity, null);
  assert.throws(() => E.sequence(real, loose), /closed/);
});

test('the development counts make no plan, name no site and refuse a panel that reaches the reserved days', () => {
  const Q = require('../research/qa.js');
  // Reports arrive the morning after their day ends, as on the real development days.
  const r = Q.run(W.loadPanel(make({start: '2025-12-05', end: '2026-10-04', sites: 30, lag: 2})));
  assert.equal(r.dates.length, 17);
  assert.deepEqual(r.dates.filter(d => d.exposed).map(d => d.date), ['2026-09-07', '2026-09-21']);
  assert.ok(r.dates.every(d => d.buffer0.eligible === 0 && d.buffer0.skipped && d.buffer1.eligible === 30 && d.buffer0.reportedInTheEndButNotInTime === 30));
  assert.deepEqual([r.arrival.sameMorning, r.arrival.oneMorningLate], [0, 304 * 30]);
  assert.deepEqual(r.dates[0].firstDayNeeded, {buffer0: '2025-12-15', buffer1: '2025-12-14'});
  const text = JSON.stringify(r) + Q.markdown(r);
  assert.doesNotMatch(text, /fake\d|"bytes"|"plans?"|"gb"/i);
  assert.throws(() => Q.run(W.loadPanel(make({start: '2025-12-05', end: '2026-10-05', sites: 30}))), /reserved days/);
});

// ------------------------------------------------------------ 4. reporting-gap denominators

const gapPanel = (n, sites) => W.loadPanel({format: 'signal-panel-2', kind: 'fixture', days: Array.from({length: n}, (_, j) => new Date(Date.UTC(2026, 0, j + 1)).toISOString().slice(0, 10)), sites});
const traffic = (n, ...reported) => Array.from({length: n}, (_, j) => reported.includes(j) ? 1e9 : null);

test('a share of earlier traffic is a share: one site counted once, never above 100%', () => {
  // One site, a report on January 31 and one on February 15. Two silences begin in February.
  const p = gapPanel(90, [{id: 'A', bytes: traffic(90, 30, 45)}]);
  const feb = G.monthly(p).months.find(m => m.month === '2026-02');
  assert.deepEqual([feb.cohort, feb.incidentSites, feb.repeatGaps], [1, 1, 1]);
  assert.ok(feb.shareOfBaselineTraffic >= 0 && feb.shareOfBaselineTraffic <= 1);
  assert.equal(feb.shareOfBaselineTraffic, 1);                          // the only site in the cohort went silent
  assert.equal(feb.incidentRisk, 1);
  // Every month, on a busier made-up panel: shares stay inside 0 to 1 and groups add up to the cohort.
  const F = require('../research/fixtures.js'), big = G.monthly(W.loadPanel(F.makePanel(1)));
  // 2026-12-30 review 2: this loop used to check every month with a cohort. A month that could not be watched
  // to the end now has no result (its counts are null, not 0), so the counts are checked where the month is
  // observable. The cohort itself is still checked for every month that has one.
  for (const m of big.months.filter(x => x.cohort)) assert.equal(L.sum(m.groups.map(g => g.cohort)), m.cohort);
  for (const m of big.months.filter(x => x.cohort && !x.observable)) assert.deepEqual([m.incidentRisk, m.shareOfBaselineTraffic, m.incidentSites], [null, null, null], m.month);
  assert.ok(big.months.some(x => x.observable));
  for (const m of big.months.filter(x => x.observable)) {
    assert.ok(m.shareOfBaselineTraffic === null || (m.shareOfBaselineTraffic >= 0 && m.shareOfBaselineTraffic <= 1), m.month);
    assert.equal(L.sum(m.groups.map(g => g.incidentSites)), m.incidentSites);
    assert.ok(m.incidentSites <= m.atRisk && m.atRisk <= m.cohort);
    assert.equal(m.gapsStarting, m.incidentSites + m.repeatGaps + m.gapsOutsideAtRisk, m.month);      // the month's gaps are all accounted for
  }
  // No baseline traffic at all: the share is undefined, not zero.
  const idle = G.monthly(gapPanel(90, [{id: 'A', bytes: Array.from({length: 90}, (_, j) => j < 31 ? 0 : null)}])).months.find(m => m.month === '2026-02');
  assert.equal(idle.shareOfBaselineTraffic, null);
});

test('a return rate needs a follow-up that everyone could finish', () => {
  // Two sites go silent together. One day of follow-up exists. One returns on it.
  const p = gapPanel(16, [{id: 'A', bytes: traffic(16, 0, 15)}, {id: 'B', bytes: traffic(16, 0)}]);
  const r = G.summarize(p, 14);
  assert.deepEqual([r.gaps, r.fullyFollowed, r.returnRate], [2, 0, null]);
  assert.deepEqual(r.partlyFollowed, {gaps: 2, returnedSoFar: 1});
  // With the whole 28 days observable for both, the early returner and the other count the same way.
  // (A reports again from day 15 on. In the first draft of this test A went silent a second time, which is a third gap.)
  const q = gapPanel(60, [{id: 'A', bytes: Array.from({length: 60}, (_, j) => j === 0 || j >= 15 ? 1e9 : null)}, {id: 'B', bytes: traffic(60, 0)}]), s = G.summarize(q, 14);
  assert.deepEqual([s.gaps, s.fullyFollowed, s.returned, s.returnRate], [2, 2, 1, 0.5]);
});

test('a report that was visible that morning is not a gap, even if it was corrected later', () => {
  const report = {id: 'A', bytes: traffic(16, 0, 7), arrived: Array.from({length: 16}, (_, i) => i === 7 ? 30 : i + 1), earlier: [{day: 7, arrived: 8, bytes: 0}]};
  const p = gapPanel(16, [report]);
  assert.equal(W.asOf(p, 15).sites[0].bytes[7], 0);
  // 2026-12-30 review 2: seenAtTheTime now returns labelled counts, not one bare number. The expectation is the same: no alert.
  assert.equal(G.seenAtTheTime(p, 14).alertsAtTheTime, 0);
});

test('a baseline with unverified days is not used to size a site', () => {
  const raw = {format: 'signal-panel-2', kind: 'fixture', days: Array.from({length: 90}, (_, j) => new Date(Date.UTC(2026, 0, j + 1)).toISOString().slice(0, 10)),
    sites: [{id: 'A', bytes: Array.from({length: 90}, (_, j) => j < 31 && j !== 10 ? 1e9 : null)}, {id: 'B', bytes: Array.from({length: 90}, (_, j) => j === 10 ? null : 2e9)}]};
  raw.source = raw.days.map((_, j) => j !== 10);
  const feb = G.monthly(W.loadPanel(raw)).months.find(m => m.month === '2026-02');
  assert.equal(feb.cohort, 0);
  assert.deepEqual(feb.notInCohort, {baselineNotVerified: 2});
});

// ------------------------------------------------------------ 5. the report

const X = require('../research/separation.js'), ROUNDS = require('../dist/rounds.json').rounds;
const near = (v, want, tol = 0.005) => assert.ok(Math.abs(v - want) <= tol, v + ' is not ' + want);

test('with the day-7 cutoff the threshold formula counts only the installments a site receives', () => {
  const under = ROUNDS.find(b => b.name === 'Underdogs'), sites = under.sites.map(s => ({id: s.id, name: s.name, bytes: s.bytes.slice(0, 14)}));
  for (const cut of [false, true]) {
    const c = X.assumptionsCase(sites, {...L.settings(2), cut});
    assert.deepEqual(c.mismatches, [], 'cut ' + cut);                  // every threshold agrees with the ledger, one step either side
    assert.equal(c.whole.formulaMaxLive, c.whole.maxLive, 'cut ' + cut);
    assert.equal(c.tenths.formulaMaxLive, c.tenths.maxLive, 'cut ' + cut);
  }
});

test('both pooled shares are reported, each under its own name', () => {
  const s = X.information(ROUNDS).summary, plan = 'forecast multi+topup';
  // Every price case counted once: a three-price set weighs more than a two-price set.
  near(s.equal.pooledShare, 95.37); near(s[plan].pooledShare, 94.71);
  // Every price set counted once, as the attribution does.
  near(s.equal.pooledShareEqualSets, 95.19); near(s[plan].pooledShareEqualSets, 94.56);
  const a = X.attribution(ROUNDS);
  near(100 * a.total.plan.servedGb / a.total.demandGb, s[plan].pooledShareEqualSets, 1e-9);
  near(100 * a.total.equal.servedGb / a.total.demandGb, s.equal.pooledShareEqualSets, 1e-9);
});

test('the worked example of an overestimated site is read from the ledger, not written by hand', () => {
  const e = X.attribution(ROUNDS).example;
  assert.deepEqual([e.board, e.name, e.kind], ['Open field', 'Ember', 'traffic overestimated']);
  near(e.forecastGbPerDay, 9.72); near(e.actualGbPerDay, 7.74); near(e.breakEvenGbPerDay, 12.5);
  near(e.forecastFees, 13.61); near(e.costs, 17.5); near(e.reserve, 5);
  assert.equal(e.forecastAboveBreakEven, false);                        // the old sentence said it was above
  assert.equal(e.forecastFees + e.reserve + e.grantAtPlanningPrice >= e.costs, true);      // the forecast only works with the reserve and the grant
  assert.equal(e.closedCases, e.cases);
  const text = require('../research/study.js').explain(e);
  assert.match(text, /9\.72 GB a day, below the 12\.50 GB a day/);
  assert.match(text, /\$13\.61 of the \$17\.50/);
  assert.doesNotMatch(text, /above the 12\.5/);
});
