'use strict';
// 2026-12-30 review 2: checks for the reporting-gap repair.
// A month gets a risk only when the whole month, the days before it and the
// days after it could all be watched. Otherwise it is marked incomplete. It is
// never shown as zero. All data here is made up.
const test = require('node:test'), assert = require('node:assert/strict');
const W = require('../research/walkforward.js'), G = require('../research/gaps.js'), F = require('../research/fixtures.js'), L = require('../research/lib.js');

const DAY = 864e5, at = iso => Date.parse(iso + 'T00:00:00Z');
const span = (start, end) => Array.from({length: (at(end) - at(start)) / DAY + 1}, (_, i) => new Date(at(start) + i * DAY).toISOString().slice(0, 10));
// A made-up panel. `sites` maps an ID to a rule: does this site report on this date?
// `bad` lists days whose source could not be verified. Nobody reports on those.
function panel(start, end, sites, bad = []) {
  const days = span(start, end);
  return W.loadPanel({format: 'signal-panel-2', kind: 'fixture', days, source: days.map(d => !bad.includes(d)),
    sites: Object.entries(sites).map(([id, reports]) => ({id, bytes: days.map(d => !bad.includes(d) && reports(d) ? 1e9 : null)}))});
}
const always = () => true;
const of = (p, key, threshold = 14) => G.monthly(p, threshold).months.find(m => m.month === key);
const names = list => list.map(m => m.month);
const FEB_TO_AUG = ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08'];
// The real development span, with made-up reports: every site reports every day.
const fullSpan = (end = '2026-10-04', sites = {A: always}) => panel('2025-12-05', end, sites);

test('the reviewer\'s case: the same silence gives no September risk until its follow-up is in the data', () => {
  const stops = {A: d => d < '2026-09-25'};
  // Data ends October 4. A silence that began on September 25 is 10 days old. Nobody can know yet if it reaches 14.
  const short = of(panel('2026-08-01', '2026-10-04', stops), '2026-09');
  assert.equal(short.observable, false);
  assert.match(short.incomplete, /follow-up runs past the end of the data/);
  assert.match(short.incomplete, /2026-10-13/);                       // the day the data would have to reach
  assert.equal(short.incidentRisk, null);                             // not 0
  assert.equal(short.shareOfBaselineTraffic, null);                   // not 0
  assert.equal(short.incidentSites, null);                            // not a finished count
  assert.equal(short.atRisk, 1);                                      // the site was at risk either way
  assert.deepEqual([short.soFar.incidentSites, short.soFar.gapsStarting], [0, 0]);
  assert.match(short.soFar.note, /not an estimate/i);
  // Data ends October 8. The gap now exists, but a silence that began on September 30 could still not be judged.
  const middle = of(panel('2026-08-01', '2026-10-08', stops), '2026-09');
  assert.deepEqual([middle.observable, middle.incidentRisk, middle.incidentSites, middle.soFar.incidentSites], [false, null, null, 1]);
  // Data ends October 13. Same site, same silence. Now the month is complete.
  const long = of(panel('2026-08-01', '2026-10-13', stops), '2026-09');
  assert.deepEqual([long.observable, long.incomplete, long.atRisk, long.incidentSites, long.incidentRisk, long.shareOfBaselineTraffic], [true, null, 1, 1, 1, 1]);
  assert.equal(long.soFar, undefined);
  // One day short is still incomplete.
  assert.equal(of(panel('2026-08-01', '2026-10-12', stops), '2026-09').observable, false);
});

test('a month that could not be watched never shows a risk of 0', () => {
  const quiet = fullSpan('2026-10-04', {A: always, B: always, C: d => d < '2026-09-28'});
  const busy = W.loadPanel(F.withGaps(F.makePanel(1), 1)), long = W.loadPanel(F.makePanel(2, {sites: 60, weeks: 40, gapDay: -1}));
  let hidden = 0;
  for (const p of [quiet, busy, long]) for (const t of [7, 14, 28]) for (const m of G.monthly(p, t).months) {
    assert.equal(typeof m.observable, 'boolean');
    if (m.observable) { assert.equal(m.incomplete, null); continue; }
    hidden++;
    assert.equal(typeof m.incomplete, 'string', m.month);
    assert.ok(m.incomplete.length > 10, m.month);
    assert.equal(m.incidentRisk, null, m.month);
    assert.equal(m.shareOfBaselineTraffic, null, m.month);
    assert.equal(m.incidentSites, null, m.month);
    for (const g of m.groups) { assert.equal(g.incidentRisk, null, m.month + ' ' + g.name); assert.equal(g.incidentSites, null, m.month + ' ' + g.name); }
    // Counts that may still grow are only ever under the labelled diagnostic.
    if (m.soFar) { assert.match(m.soFar.note, /not an estimate/i); assert.deepEqual([m.gapsStarting, m.gapsOutsideAtRisk, m.repeatGaps], [null, null, null]); }
  }
  assert.ok(hidden > 10);
  // September in the quiet panel: three sites at risk, one silent since September 28, data ends October 4.
  const sep = of(quiet, '2026-09');
  assert.deepEqual([sep.cohort, sep.atRisk, sep.incidentRisk, sep.shareOfBaselineTraffic], [3, 3, null, null]);
  assert.deepEqual(sep.groups.map(g => g.incidentRisk), [null, null, null, null]);
});

test('calendar check: with data from 2025-12-05 to 2026-10-04, risk can be reported for February to August only', () => {
  const p = fullSpan();
  for (const t of [7, 14, 28]) {
    assert.deepEqual(names(G.availability(p, t).filter(m => m.risk)), FEB_TO_AUG, 'threshold ' + t);
    assert.deepEqual(names(G.monthly(p, t).months.filter(m => m.observable)), FEB_TO_AUG, 'threshold ' + t);       // the two agree
    assert.deepEqual(names(G.availability(p, t)), ['2025-12', '2026-01', ...FEB_TO_AUG, '2026-09', '2026-10']);
  }
  const why = (t, key) => G.availability(p, t).find(m => m.month === key).why.risk;
  assert.match(why(14, '2025-12'), /month starts before the data/);              // December is cut off: the data starts on the 5th
  assert.match(why(14, '2026-01'), /baseline starts before the data.*2025-12-04/);   // January's 28 days before start on December 4
  assert.match(why(14, '2026-10'), /month runs past the end of the data/);       // October is cut off: the data ends on the 4th
  // A silence that starts on September 30 reaches the threshold this many days later.
  assert.match(why(7, '2026-09'), /follow-up runs past the end of the data.*2026-10-06/);
  assert.match(why(14, '2026-09'), /follow-up runs past the end of the data.*2026-10-13/);
  assert.match(why(28, '2026-09'), /follow-up runs past the end of the data.*2026-10-27/);
  // August at 28 days needs September 27, which is in the data.
  assert.equal(why(28, '2026-08'), null);
  for (const t of [7, 14, 28]) for (const m of G.availability(p, t)) assert.equal(m.why.risk === null, m.risk);
  // The edge, one day either side: September needs October 13 at 14 days.
  assert.equal(G.availability(fullSpan('2026-10-13'), 14).find(m => m.month === '2026-09').risk, true);
  assert.equal(G.availability(fullSpan('2026-10-12'), 14).find(m => m.month === '2026-09').risk, false);
});

test('calendar check: a month\'s return rate needs every start in it followed for the full 28 days', () => {
  const p = fullSpan(), last = t => names(G.availability(p, t).filter(m => m.returns)).pop();
  const why = (q, t, key) => G.availability(q, t).find(m => m.month === key).why.returns;
  // Needed through: last day of the month + (threshold - 1) + 28.
  // 14 days: August 31 + 13 + 28 = October 11. Past October 4, so July is the last month.
  assert.equal(last(14), '2026-07');
  assert.match(why(p, 14, '2026-08'), /return follow-up runs past the end of the data.*2026-10-11/);
  // 28 days: August 31 + 27 + 28 = October 25. July is the last month.
  assert.equal(last(28), '2026-07');
  assert.match(why(p, 28, '2026-08'), /2026-10-25/);
  // 7 days: August 31 + 6 + 28 = October 4, the last day of the data. So August is just inside.
  assert.equal(last(7), '2026-08');
  assert.match(why(fullSpan('2026-10-03'), 7, '2026-08'), /2026-10-04/);         // one day less of data and August drops out
  // The same arithmetic, from the event side: a silence from August 31 qualifies on September 6 and is watched through October 4.
  const lateStart = end => G.find(fullSpan(end, {A: d => d < '2026-08-31'}), 7)[0];
  assert.deepEqual([lateStart('2026-10-04').observable, lateStart('2026-10-03').observable], [true, false]);
  // A return cohort needs the month and its follow-up. It does not need the 28 days before the month.
  assert.deepEqual(names(G.availability(p, 14).filter(m => m.returns)), ['2026-01', ...FEB_TO_AUG.slice(0, -1)]);
});

test('the month\'s return rate counts gaps that began in the month, and is withheld when the follow-up is cut short', () => {
  // A: silent March 10 to April 5, then back. B: silent from March 20 for good. D: silent August 30 to September 19, then back.
  const p = fullSpan('2026-10-04', {A: d => d < '2026-03-10' || d > '2026-04-05', B: d => d < '2026-03-20', C: always, D: d => d < '2026-08-30' || d > '2026-09-19'});
  const march = of(p, '2026-03').returns;
  assert.deepEqual(march, {observable: true, incomplete: null, gaps: 2, returned: 1, notReturned: 1, returnRate: 0.5});
  // A complete month with no gaps has no rate. That is "no gaps", not "incomplete".
  assert.deepEqual(of(p, '2026-05').returns, {observable: true, incomplete: null, gaps: 0, returned: 0, notReturned: 0, returnRate: null});
  // August: D came back early, but a slower site could not have been seen yet. No rate.
  const aug = of(p, '2026-08');
  assert.equal(aug.observable, true);                                // the risk is fine: it only needs September 13
  assert.deepEqual([aug.incidentSites, aug.incidentRisk], [1, 1 / 3]);    // A, C and D are at risk. B has been silent since March.
  assert.deepEqual([aug.returns.observable, aug.returns.returnRate, aug.returns.gaps, aug.returns.returned], [false, null, null, null]);
  assert.match(aug.returns.incomplete, /return follow-up runs past the end of the data/);
  assert.deepEqual([aug.returns.soFar.gaps, aug.returns.soFar.returned], [1, 1]);
  assert.match(aug.returns.soFar.note, /not an estimate/i);
  // The event-level rate is still there, on its own, with its own exclusions.
  const all = G.summarize(p, 14);
  assert.deepEqual([all.gaps, all.fullyFollowed, all.returned, all.notReturned, all.returnRate, all.partlyFollowed], [3, 2, 1, 1, 0.5, {gaps: 1, returnedSoFar: 1}]);
});

test('a day that could not be verified, inside the month or inside its follow-up, makes the month incomplete', () => {
  const sites = {A: always, B: always}, from = '2026-01-01', to = '2026-06-30';
  const clean = G.availability(panel(from, to, sites), 14);
  assert.deepEqual(names(clean.filter(m => m.risk)), ['2026-02', '2026-03', '2026-04', '2026-05']);
  // March 10 could not be verified.
  const p = panel(from, to, sites, ['2026-03-10']), a = G.availability(p, 14), why = key => a.find(m => m.month === key).why;
  assert.deepEqual(names(a.filter(m => m.risk)), ['2026-05']);
  assert.match(why('2026-03').risk, /day in the month could not be verified \(2026-03-10\)/);     // inside the month
  assert.match(why('2026-02').risk, /day in the follow-up could not be verified \(2026-03-10\)/);  // inside February's 13 days after
  assert.match(why('2026-04').risk, /day in the 28-day baseline could not be verified \(2026-03-10\)/);
  const march = of(p, '2026-03'), feb = of(p, '2026-02');
  assert.deepEqual([march.observable, march.incidentRisk, march.shareOfBaselineTraffic, feb.observable, feb.incidentRisk], [false, null, null, false, null]);
  assert.equal(march.baseline, 'verified');                          // the cohort could be formed. It is the month that could not be watched
  assert.equal(march.cohort, 2);
  // The return follow-up is longer, so the same day reaches further back.
  assert.deepEqual(names(a.filter(m => m.returns)), ['2026-04']);
  assert.match(why('2026-01').returns, /day in the return follow-up could not be verified \(2026-03-10\)/);
  // A bad day in the follow-up only: April 5 spoils March (April 1-13) and nothing about March's own days.
  const q = panel(from, to, sites, ['2026-04-05']);
  assert.match(of(q, '2026-03').incomplete, /day in the follow-up could not be verified \(2026-04-05\)/);
  assert.equal(of(q, '2026-03').incidentRisk, null);
  assert.equal(of(q, '2026-02').observable, true);
});

test('an alert seen at the time is split into still-a-gap and filled-by-a-late-report', () => {
  // The reviewer's third case. One report, 13 silent days, then daily reports. Every report arrives one morning late.
  const days = span('2026-08-01', '2026-09-19');
  const late = W.loadPanel({format: 'signal-panel-2', kind: 'fixture', days, sites: [{id: 'A', bytes: days.map((_, i) => i === 0 || i >= 14 ? 1e9 : null), arrived: days.map((_, i) => i + 2)}]});
  assert.equal(G.find(late, 14).length, 0);                           // 13 days is not a gap
  const seen = G.seenAtTheTime(late, 14);
  assert.deepEqual([seen.alertsAtTheTime, seen.laterConfirmed, seen.vanishedLater], [1, 0, 1]);
  for (const k of ['alertsAtTheTime', 'laterConfirmed', 'vanishedLater']) assert.ok(seen.meaning[k].length > 20, k);     // each number says what it is
  assert.deepEqual(G.summarize(late, 14).seenAtTheTime, seen);
  // A real 14-day silence, reports on time: the alert is also a gap in the final data.
  const real = W.loadPanel({format: 'signal-panel-2', kind: 'fixture', days, sites: [{id: 'A', bytes: days.map((_, i) => i < 10 || i >= 24 ? 1e9 : null)}, {id: 'B', bytes: days.map(() => 1e9)}]});
  const kept = G.seenAtTheTime(real, 14);
  assert.deepEqual([G.find(real, 14).length, kept.alertsAtTheTime, kept.laterConfirmed, kept.vanishedLater], [1, 1, 1, 0]);
  // The parts always add up.
  const busy = W.loadPanel(F.withGaps(F.makePanel(3, {sites: 40, weeks: 12}), 3));
  for (const t of [7, 14, 28]) {
    const s = G.seenAtTheTime(busy, t);
    assert.equal(s.alertsAtTheTime, s.laterConfirmed + s.vanishedLater);
    assert.ok(s.laterConfirmed <= G.find(busy, t).length);
  }
});

test('in a month that could be watched, every gap is still accounted for', () => {
  let checked = 0;
  for (const p of [W.loadPanel(F.makePanel(1)), W.loadPanel(F.withGaps(F.makePanel(2, {sites: 80, weeks: 40, gapDay: -1}), 2))]) for (const t of [7, 14, 28]) {
    for (const m of G.monthly(p, t).months.filter(x => x.observable)) {
      checked++;
      assert.equal(m.baseline, 'verified');
      assert.equal(m.gapsStarting, m.incidentSites + m.repeatGaps + m.gapsOutsideAtRisk, m.month);
      assert.ok(m.shareOfBaselineTraffic === null || (m.shareOfBaselineTraffic >= 0 && m.shareOfBaselineTraffic <= 1), m.month);
      assert.ok(m.incidentRisk === null || (m.incidentRisk >= 0 && m.incidentRisk <= 1), m.month);
      assert.equal(L.sum(m.groups.map(g => g.incidentSites)), m.incidentSites);
      assert.ok(m.incidentSites <= m.atRisk && m.atRisk <= m.cohort);
      assert.equal(m.soFar, undefined);
    }
  }
  assert.ok(checked >= 10);
});

test('the study lists which months can be reported, says so in its rules, and still refuses what it refused', () => {
  const p = fullSpan('2026-10-04', {A: always, B: d => d < '2026-03-20'}), s = G.study(p);
  assert.deepEqual(s.availability.map(a => a.threshold), [7, 14, 28]);
  for (const a of s.availability) assert.deepEqual(a.months, G.availability(p, a.threshold));
  assert.deepEqual(s.results.map(r => r.threshold), [7, 14, 28]);     // nothing that was there has gone
  assert.equal(typeof s.results[1].seenAtTheTime.alertsAtTheTime, 'number');
  const rules = s.rules.join('\n');
  assert.match(rules, /incomplete/);
  assert.match(rules, /never shown as zero/i);
  assert.match(rules, /return rate.*began in that month/i);
  assert.match(rules, /switched off/);                               // silence is not called anything more than silence
  // The approved definition is untouched.
  assert.deepEqual([G.DEFINITION.threshold, [...G.DEFINITION.compare], G.DEFINITION.returnWithin, G.DEFINITION.pre, G.DEFINITION.followUp, G.DEFINITION.approved], [14, [7, 28], 28, 28, 'calendar', true]);
  // The gates are untouched. (A made-up panel, labelled as history only to reach them.)
  const labelled = W.loadPanel({format: 'signal-panel-2', kind: 'history', days: p.days, sites: [{id: 'A', bytes: p.days.map(() => 1e9)}]});
  assert.throws(() => G.study(labelled), /running it on real history has not been approved/);
  assert.throws(() => G.study(labelled, {...G.DEFINITION, threshold: 10}, {runOnHistory: true}), /not the approved one/);
  const into = W.loadPanel({format: 'signal-panel-2', kind: 'history', days: span('2026-09-01', '2026-10-05'), sites: [{id: 'A', bytes: span('2026-09-01', '2026-10-05').map(() => 1e9)}]});
  assert.throws(() => G.study(into, G.DEFINITION, {runOnHistory: true}), /reserved evaluation days/);
});

test('the written report prints "incomplete" for a month it could not watch, never a rate', () => {
  const S = require('../research/study.js');
  const p = fullSpan('2026-10-04', {A: always, B: always, C: d => d < '2026-09-20', D: d => d < '2026-03-20'});
  const text = S.markdown({generated: '2026-12-30', model: {version: 'test'}, frozenBoards: {version: 'test', dates: ['a', 'b']}, gaps: G.study(p)});
  const rowOf = key => text.split('\n').find(l => l.startsWith('| ' + key + ' |'));
  // September: C went silent on the 20th and is a gap by October 3. The month is still incomplete.
  assert.match(rowOf('2026-09'), /incomplete/);
  assert.match(rowOf('2026-09'), /so far, not an estimate/);
  assert.match(rowOf('2026-09'), /follow-up runs past the end of the data/);
  assert.doesNotMatch(rowOf('2026-09'), /%/);                         // no rate of any kind
  assert.match(rowOf('2026-03'), /25\.00%/);                          // March is complete: one of four sites
  assert.doesNotMatch(rowOf('2026-03'), /incomplete/);
  // Which months can be reported, per threshold.
  assert.match(text, /2026-02 to 2026-08/);
  assert.match(text, /Alerts on the morning/);
  assert.doesNotMatch(text, /\| Seen at the time \|/);                // the bare count is gone
});
