/* Time and revisions. Added 2026-12-31 for the master brief, gate 3.
   The decision clock is a function now (W.clock), the eligibility rule is
   tested as written, and a decision is shown not to move when anything it
   could not have seen is changed. The panel is made up, in the same schema
   the private exporter writes: a usage source mask, a rewards mask, a receipt
   time per report and earlier versions of corrected reports. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const W = require('../research/walkforward.js'), C = require('../research/calendar.js'), D = require('../research/development.js'), E = require('../research/evaluate.js');

const cfg = {...E.PROPOSED.cfg, boardsPerDecision: 1, policies: ['none', 'equal', 'exact+topup']};
const N = 90, T = 70, FIRST = '2026-01-01', days = Array.from({length: N}, (_, d) => C.add(FIRST, d));
const GB = 1e9, level = (i, d) => (3 + (i * 7 + d * 3) % 11) * GB;
// 21 ordinary sites and four special ones. Day indexes: T is the decision, T-2 the newest usable report, T-15 the start of the eligibility window.
function raw(change = () => {}) {
  const site = (id, i) => ({id, bytes: days.map((_, d) => level(i, d)), arrived: days.map((_, d) => d + 1), earlier: []});
  const sites = Array.from({length: 21}, (_, i) => site('made-up-' + String(i).padStart(2, '0'), i));
  const zero = site('special-all-zero', 30); for (let d = T - 15; d <= T - 2; d++) zero.bytes[d] = 0;
  const hole = site('special-one-missing', 31); hole.bytes[T - 9] = null;
  const late = site('special-late-report', 32); late.arrived[T - 3] = T + 2;                      // the report for T-3 exists but was received after the cutoff
  const revised = site('special-revised', 33);                                                     // day T-5 was corrected after the cutoff
  revised.earlier = [{day: T - 5, bytes: 4 * GB, arrived: T - 4}]; revised.bytes[T - 5] = 400 * GB; revised.arrived[T - 5] = T + 4;
  const panel = {format: 'signal-panel-2', kind: 'fixture', availability: 'received', revisionsKept: true, provenance: {identity: 'made-up'}, days,
    source: days.map(() => true), rewards: days.map(() => true), sites: [...sites, zero, hole, late, revised]};
  change(panel);
  return panel;
}
const decide = change => W.decide(W.loadPanel(raw(change)), T, cfg);

test('the clock: 00:00 UTC on day t, 57 elapsed days with the buffer, 56 verified usage days t-57 to t-2', () => {
  const panel = W.loadPanel(raw()), c = W.clock(panel, T, cfg), day = i => days[i];
  assert.deepEqual(c, {decisionDay: day(T), cutoff: day(T) + 'T00:00:00Z', bufferDays: 1, elapsedDays: 57, verifiedUsageDays: 56,
    lookback: [day(T - 57), day(T - 2)], eligibilityWindow: [day(T - 15), day(T - 2)], lastHistoryDay: day(T - 2), scored: [day(T), day(T + 13)], eligible: c.eligible});
  assert.match(c.eligible, /more than zero bytes/);
  // The decision itself agrees with the clock.
  const d = W.decide(panel, T, cfg);
  assert.equal(d.lastHistoryDay, c.lastHistoryDay);
  assert.deepEqual([d.diagnostics.lookbackDays, d.diagnostics.lookbackVerifiedDays], [56, 56]);
  // The real calendar: the first development decision, February 9, 2026.
  const real = {days: Array.from({length: 120}, (_, i) => C.add('2025-12-05', i))}, t = real.days.indexOf('2026-02-09'), r = W.clock(real, t, D.CONFIG.cfg);
  assert.deepEqual([r.cutoff, r.lookback, r.eligibilityWindow, r.scored], ['2026-02-09T00:00:00Z', ['2025-12-14', '2026-02-07'], ['2026-01-25', '2026-02-07'], ['2026-02-09', '2026-02-22']]);   // February 9 minus 15 days is January 25: fourteen days, January 25 to February 7
  // One day short of the lookback and no decision is made from a shorter one.
  assert.match(W.decide(panel, 56, cfg).skipped, /Fewer than 57 days/);
  assert.equal(W.decide(panel, 57, cfg).skipped, undefined);
});

test('eligible means every day of t-15 to t-2 visible at the cutoff AND positive bytes in total', () => {
  const d = decide(), x = d.diagnostics, on = new Set(d.boards.flatMap(b => b.ids));
  // 21 ordinary sites and the revised one are complete. So is the all-zero site, and it is not eligible.
  assert.deepEqual([x.known, x.completeInWindow, x.eligible], [25, 23, 22]);
  assert.deepEqual(x.lost, {missingDays: 2, onlyNewestDayMissing: 0, noTraffic: 1});
  for (const id of ['special-all-zero', 'special-one-missing', 'special-late-report']) assert.equal(on.has(id), false, id);
  assert.equal(d.unseen.notYetVisible, 1);                               // the late report existed, and was not visible in time
  // One byte on one day makes a complete site eligible: the rule is "positive in total", not "positive every day".
  assert.equal(decide(p => { p.sites.find(s => s.id === 'special-all-zero').bytes[T - 8] = 1; }).diagnostics.eligible, 23);
  // A report for the buffer day (t-1) cannot rescue or sink a site.
  assert.equal(decide(p => { p.sites.find(s => s.id === 'special-one-missing').bytes[T - 1] = 9 * GB; }).diagnostics.eligible, 22);
});

test('changing anything the decision could not have seen leaves the decision exactly as it was', () => {
  const base = decide().hash, same = change => assert.equal(decide(change).hash, base);
  same(p => p.sites.forEach(s => { for (let d = T; d < N; d++) s.bytes[d] = 123456789; }));                         // every future row
  same(p => p.sites.forEach(s => { for (let d = T; d < N; d++) s.bytes[d] = null; }));                              // the future missing altogether
  same(p => p.sites.forEach(s => { s.bytes[T - 1] = 7; }));                                                         // the buffer day
  same(p => { p.sites.find(s => s.id === 'special-revised').bytes[T - 5] = 1; });                                   // a correction received after the cutoff
  same(p => { p.sites.find(s => s.id === 'special-late-report').bytes[T - 3] = 999 * GB; });                        // a report received after the cutoff
  same(p => { const s = p.sites.find(s => s.id === 'special-late-report'); s.arrived[T - 3] = T + 30; });           // and when exactly it came
  same(p => { for (let d = T; d < N; d++) p.source[d] = d % 2 === 0; p.sites.forEach(s => { for (let d = T; d < N; d++) if (!p.source[d]) s.bytes[d] = null; }); });   // future source outages
  same(p => { for (let d = 0; d < N; d++) p.rewards[d] = false; });                                                 // payment evidence is not usage evidence
  // And the other way round: a change the decision COULD see always moves it.
  const moved = change => assert.notEqual(decide(change).hash, base);
  moved(p => p.sites.forEach(s => { if (s.id.startsWith('made-up')) s.bytes[T - 6] += 1; }));                        // one byte, visible in time
  moved(p => { p.sites.find(s => s.id === 'special-revised').earlier[0].bytes = 5 * GB; });                         // the version that WAS visible
  moved(p => { const s = p.sites.find(s => s.id === 'special-revised'); s.arrived[T - 5] = T; });                   // the correction arriving in time after all
  moved(p => { const s = p.sites.find(s => s.id === 'special-late-report'); s.arrived[T - 3] = T; });               // the late report arriving in time
});

test('a day with usage but no payment records keeps its usage, and a day with no usage source carries nothing', () => {
  // March 29, 2026 in the real records: usage verified, payments missing.
  const d = decide(p => { p.rewards[T - 10] = false; });
  assert.equal(d.skipped, undefined);
  assert.equal(d.diagnostics.eligible, 22);
  // No usage source inside the 14-day window: no decision is made from it.
  const out = decide(p => { p.source[T - 10] = false; p.sites.forEach(s => { s.bytes[T - 10] = null; }); });
  assert.match(out.skipped, /no verified source/);
  // A value on a day without a source is rejected when the panel is loaded: it cannot be read as zero or as traffic.
  assert.throws(() => W.loadPanel(raw(p => { p.source[T - 10] = false; })), /without a verified source cannot carry values/);
  // The comparison path refuses an unverified day anywhere in the 56-day lookback.
  const X = require('../research/compare.js'), early = W.loadPanel(raw(p => { p.source[T - 40] = false; p.sites.forEach(s => { s.bytes[T - 40] = null; }); }));
  assert.throws(() => X.frame(early, {...D.CONFIG, name: 'made-up', dates: [days[T]], cfg: {...cfg, calendar: [days[T]]}}), /no verified usage source in its lookback/);
});
