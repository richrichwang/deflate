'use strict';
// Checks for the study design: corrected reports, the decision cache, a
// decision locked in advance, missing days, the reporting-gap rules and the
// evaluation calendar. All data here is made up.
const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../research/lib.js'), W = require('../research/walkforward.js'), F = require('../research/fixtures.js');
const G = require('../research/gaps.js'), C = require('../research/calendar.js');

const SMALL = {...W.PROTOCOL, boardsPerDecision: 2, draws: 30, lookbackWeeks: 4, finalWindows: 2};
const raw = (seed = 7) => F.makePanel(seed, {sites: 70, weeks: 16, gapDay: -1});
// A hand-made panel: every site reports 2 GB a day unless `edit` says otherwise.
function flat(sites, days, edit = () => undefined, extra = {}) {
  const first = Date.parse('2031-03-03T00:00:00Z');
  return {format: W.FORMAT, kind: 'fixture', days: Array.from({length: days}, (_, d) => new Date(first + d * 864e5).toISOString().slice(0, 10)),
    sites: Array.from({length: sites}, (_, i) => ({id: 's' + String(i).padStart(3, '0'),
      bytes: Array.from({length: days}, (_, d) => { const v = edit(i, d); return v === undefined ? 2e9 + i * 1e7 : v; })})), ...extra};
}

// ------------------------------------------------------------ corrections

test('a correction that arrives after a decision is not shown to it', () => {
  // Site 0, day 40: first reported as 5 GB the next morning, corrected to 50 GB on day 46.
  const make = (fixed, when = 46) => {
    const p = flat(20, 100);                                       // exactly one board, so site 0 is always on it
    p.sites.forEach(s => { s.arrived = s.bytes.map((_, d) => d + 1); });
    p.sites[0].bytes[40] = fixed; p.sites[0].arrived[40] = when; p.sites[0].earlier = [{day: 40, bytes: 5e9, arrived: 41}];
    return W.loadPanel({...p, availability: 'published', revisionsKept: true});
  };
  const panel = make(50e9);
  assert.equal(W.asOf(panel, 44).sites[0].bytes[40], 5e9);        // before the correction: the first value
  assert.equal(W.asOf(panel, 45).sites[0].bytes[40], 5e9);
  assert.equal(W.asOf(panel, 46).sites[0].bytes[40], 50e9);       // from the morning it arrived: the corrected one
  assert.equal(W.asOf(panel, 41).sites[0].bytes[40], 5e9);
  assert.equal(W.asOf(panel, 40).sites[0].bytes.length, 40);      // day 40 itself is not in the copy yet
  assert.deepEqual([W.asOf(panel, 44).stale, W.asOf(panel, 46).stale], [1, 0]);

  // Change the correction, move it, or delete it: the day-44 decision is the same record.
  // Day 40 is inside that decision's last 14 days, so it does read the value.
  const before = W.decide(panel, 44, SMALL);
  for (const other of [make(999e9), make(1, 45), make(50e9, 99)]) {
    const d = W.decide(other, 44, SMALL);
    assert.equal(d.hash, before.hash);
    assert.deepEqual(d.boards, before.boards);
    assert.equal(W.cacheKey(W.asOf(other, 44), SMALL), W.cacheKey(W.asOf(panel, 44), SMALL));
  }
  const never = flat(20, 100); never.sites[0].bytes[40] = 5e9;
  assert.equal(W.decide(W.loadPanel(never), 44, SMALL).hash, before.hash);
  // The correction is kept for later decisions, and they do use it.
  const later = W.decide(panel, 49, SMALL), laterOther = W.decide(make(999e9), 49, SMALL), uncorrected = W.decide(W.loadPanel(never), 49, SMALL);
  const total = d => d.boards.reduce((n, b) => n + b.features.trailingBytes, 0);
  assert.equal(total(later) - total(uncorrected), 45e9);          // 50 GB where 5 GB had been
  assert.notEqual(later.hash, laterOther.hash);
  assert.notEqual(later.hash, uncorrected.hash);
  assert.equal(before.unseen.stale, 1);
  assert.equal(later.unseen.stale, 0);
});

test('a saved decision is filed by what was known, so a later correction cannot reach it', () => {
  const panel = W.loadPanel(F.withCorrections(raw(), 3, {rate: 0.03})), plan = W.schedule(panel, SMALL);
  assert.ok(W.basis(panel).corrections > 100);
  const cache = new Map(), cached = {...SMALL, cache};
  for (const t of plan.development) {
    const fresh = W.decide(panel, t, SMALL), first = W.decide(panel, t, cached), again = W.decide(panel, t, cached);
    assert.equal(first.hash, fresh.hash);
    assert.equal(again, first);                                   // the very same saved record
    // Rewrite the future, corrections included. The saved decision is found under the same key and is still right.
    const other = W.scramble(panel, t), size = cache.size;
    assert.equal(W.decide(other, t, cached), first);
    assert.equal(cache.size, size);
    assert.equal(W.decide(other, t, SMALL).hash, fresh.hash);     // and deciding afresh agrees with it
  }
  // A correction that had already arrived does change the key.
  const t = plan.development[1], site = panel.sites.findIndex(s => s.earlier.some(e => s.arrived[e.day] <= t));
  const edited = JSON.parse(JSON.stringify(panel)); edited.sites[site].bytes[edited.sites[site].earlier.find(e => edited.sites[site].arrived[e.day] <= t).day] += 1e9;
  assert.notEqual(W.cacheKey(W.asOf(W.loadPanel(edited), t), SMALL), W.cacheKey(W.asOf(panel, t), SMALL));
  assert.deepEqual(W.leakCheck(panel, cached).leaks, []);
});

test('reading only the newest value of each report is caught as a leak', () => {
  const panel = W.loadPanel(F.withCorrections(raw(), 3, {rate: 0.03}));
  assert.deepEqual(W.leakCheck(panel, SMALL).leaks, []);
  // Deliberately broken: the usual "keep the latest record" shortcut. It hides
  // days after t correctly but shows corrections that had not been made yet.
  const latestOnly = (p, t) => ({t, days: p.days.slice(0, t), source: p.source.slice(0, t), late: 0, stale: 0,
    sites: p.sites.map(s => ({id: s.id, bytes: s.bytes.slice(0, t)}))});
  const broken = W.leakCheck(panel, {...SMALL, asOf: latestOnly});
  assert.ok(broken.leaks.length > 0);
  assert.ok(broken.leaks.some(l => l.part === 'cohort' || l.part === 'features' || l.part === 'flex'));
});

test('a decision locked from a day-t file has the same hash when replayed from the full history', () => {
  const panel = W.loadPanel(F.withCorrections(raw(), 5, {rate: 0.03}));
  for (const t of W.schedule(panel, SMALL).development) {
    const file = W.snapshot(panel, t);
    assert.equal(file.days.length, t);                             // nothing after day t is in the file
    assert.deepEqual(W.asOf(file, t).sites, W.asOf(panel, t).sites);
    const locked = W.decide(file, t, SMALL), replayed = W.decide(panel, t, SMALL);
    assert.equal(locked.hash, replayed.hash);
    assert.deepEqual(locked.unseen, {late: 0, stale: 0, notYetVisible: 0});          // the file holds nothing unseen
    assert.ok(replayed.unseen.late + replayed.unseen.stale > 0);   // the full history does, outside the hash
    assert.equal(W.score(panel, locked, SMALL).state, 'scored');   // a locked decision can be scored later
  }
});

test('a panel says what its arrival times are, and is labelled a replay unless it earns more', () => {
  const plain = W.loadPanel(raw()), old = W.loadPanel({...raw(), format: 'signal-panel-1'});
  assert.deepEqual([plain.availability, W.basis(plain).label], ['received', 'revised-history replay']);
  assert.deepEqual(old.sites.map(s => s.bytes), plain.sites.map(s => s.bytes));              // panel-1 files still load
  assert.equal(W.basis(W.loadPanel(flat(3, 20))).availability, 'assumed');
  assert.equal(W.basis(W.loadPanel({...raw(), availability: 'published'})).label, 'revised-history replay');   // times alone are not enough
  assert.equal(W.basis(W.loadPanel(F.withCorrections(raw(), 1))).label, 'as-of study');
  assert.throws(() => W.loadPanel({...raw(), availability: 'guessed'}), /Availability is one of/);
  const bad = flat(3, 20); bad.sites[0].earlier = [{day: 4, bytes: 1, arrived: 9}];
  assert.throws(() => W.loadPanel(bad), /arrive before the newest one/);                    // an earlier version cannot arrive last
  const gone = flat(3, 20, (i, d) => i === 0 && d === 4 ? null : undefined); gone.sites[0].earlier = [{day: 4, bytes: 1, arrived: 5}];
  assert.throws(() => W.loadPanel(gone), /withdrawn is not supported/);
});

// ------------------------------------------------------------ missing days

test('a zero, a missing report, a day with no usage and a day with no rewards are counted apart', () => {
  const p = flat(40, 60, (i, d) => d === 50 ? null : i === 3 && d === 45 ? 0 : i === 5 && d >= 44 && d <= 46 ? null : undefined,
    {source: Array.from({length: 60}, (_, d) => d !== 50), rewards: Array.from({length: 60}, (_, d) => d !== 50 && d !== 47)});
  const panel = W.loadPanel(p), cfg = {...SMALL, boardsPerDecision: 2}, d = W.decide(panel, 42, cfg), a = W.accounting(panel, d, cfg);
  const on = id => d.boards.some(b => b.ids.includes(id));
  assert.equal(a.sites, 40); assert.equal(a.siteDays, 40 * 14);
  assert.deepEqual([a.daysWithoutUsageSource, a.daysWithoutRewardsSource, a.noUsageSource], [1, 2, 40]);
  assert.deepEqual([a.recordedZero, a.noReport, a.sitesWithGap], [on('s003') ? 1 : 0, on('s005') ? 3 : 0, on('s005') ? 1 : 0]);
  assert.equal(a.reported, 40 * 14 - 40 - a.noReport);
  assert.equal(W.score(panel, d, cfg).state, 'unscoreable');      // a day with no usage source is never scored as zeros
});

test('each rule for missing days is applied as written, and the population never changes', () => {
  // Site 2 misses three scored days. Everything else is complete.
  const p = flat(20, 56, (i, d) => i === 2 && d >= 45 && d <= 47 ? null : undefined), panel = W.loadPanel(p), cfg = {...SMALL, boardsPerDecision: 1};
  const d = W.decide(panel, 42, cfg);
  assert.equal(d.boards[0].ids.length, 20);                       // the site is in the population whatever happens later
  const by = rule => W.score(panel, d, {...cfg, missing: rule}).boards[0];
  const zero = by('zero'), carry = by('carry'), drop = by('drop'), site = 2e9 + 2 * 1e7;
  assert.deepEqual([zero.missing, carry.missing, drop.missing], [3, 3, 3]);
  assert.equal(carry.results.none.demandBytes - zero.results.none.demandBytes, 3 * site);      // filled with last week's same weekday
  assert.equal(zero.results.none.demandBytes - drop.results.none.demandBytes, 11 * site);      // the whole site left out
  assert.equal(drop.results.equal.scheduled, 95);                 // and its grant with it
  assert.equal(W.score(panel, d, cfg).boards[0].results.none.demandBytes, zero.results.none.demandBytes);   // zero is the default
  assert.throws(() => W.score(panel, d, {...cfg, missing: 'guess'}), /scored as one of/);
  const s = W.sensitivity(panel, [{decision: d, outcome: W.score(panel, d, cfg)}], cfg);
  assert.deepEqual(Object.keys(s), ['zero', 'carry', 'drop']);
  assert.equal(s.zero.policies.equal.vsEqualGb, 0);
  assert.equal(s.zero.missingSiteDays, 3);
  assert.deepEqual([s.zero.boards, s.carry.boards, s.drop.boards], [1, 1, 1]);
  assert.ok(s.carry.policies.equal.vsNoneGb > s.zero.policies.equal.vsNoneGb);               // the filled days are traffic a funded site can serve
});

// ------------------------------------------------------------ reporting gaps

const silent = (from, to) => (i, d) => i === 0 && d >= from && d <= to ? null : undefined;
const gapsOf = (p, threshold = 14) => G.find(W.loadPanel(p), threshold);

test('a reporting gap is declared on the day the silent streak reaches the threshold', () => {
  assert.deepEqual(gapsOf(flat(3, 120, silent(40, 52))), []);                                 // 13 days: not a gap
  const [e] = gapsOf(flat(3, 120, silent(40, 53)));                                           // 14 days: a gap, declared on the 14th
  assert.deepEqual([e.id, e.start, e.declared, e.back, e.outcome, e.daysToReturn], ['s000', 40, 53, 54, 'returned', 1]);
  assert.equal(e.preBytes, 28 * 2e9);
  assert.deepEqual(gapsOf(flat(3, 120, silent(40, 53)), 7).map(x => x.declared), [46]);        // the 7-day rule declares it earlier, once
  assert.deepEqual(gapsOf(flat(3, 120, silent(40, 53)), 28), []);
  assert.equal(gapsOf(flat(3, 200, silent(40, 99)))[0].outcome, 'not returned');              // silent for all 28 follow-up days
  assert.equal(gapsOf(flat(3, 200, silent(40, 80)))[0].daysToReturn, 28);                     // back on the last follow-up day
  assert.equal(gapsOf(flat(3, 200, silent(40, 81)))[0].outcome, 'not returned');              // one day too late
});

test('a recorded zero is a report, and an unverified day breaks the run of verified silent days', () => {
  assert.deepEqual(gapsOf(flat(3, 120, (i, d) => i === 0 && d >= 40 && d <= 60 ? 0 : undefined)), []);             // three weeks of zeros: reporting
  assert.deepEqual(gapsOf(flat(3, 120, (i, d) => i === 0 && d >= 40 && d <= 60 ? (d === 47 ? 0 : null) : undefined)), []);   // a zero in the middle ends the silence
  const noSource = extra => ({source: Array.from({length: 160}, (_, d) => !extra.includes(d))});
  const quiet = (to, dark) => flat(3, 160, (i, d) => dark.includes(d) || (i === 0 && d >= 40 && d <= to) ? null : undefined, noSource(dark));
  // Silent from day 40, but day 45 could not be verified. Fourteen verified days in a row are days 46-59.
  assert.deepEqual(gapsOf(quiet(59, [45])).map(e => [e.start, e.runFrom, e.declared]), [[40, 46, 59]]);
  assert.equal(gapsOf(quiet(59, [45]))[0].preBytes, 28 * 2e9);       // earlier usage is measured before the silence began, not before the run
  // Nineteen silent days with a hole in the middle hold no run of fourteen.
  assert.deepEqual(gapsOf(quiet(58, [45])), []);
  // One long silence is one gap, even if a second run of fourteen follows a later hole.
  assert.deepEqual(gapsOf(quiet(120, [70])).map(e => e.declared), [53]);
  // A whole fortnight with no source creates no gaps for anyone.
  assert.deepEqual(gapsOf(quiet(39, Array.from({length: 21}, (_, k) => 40 + k))), []);
  // A site never seen before its silence has not stopped reporting.
  assert.deepEqual(gapsOf(flat(3, 120, (i, d) => i === 0 && d < 30 ? null : undefined)), []);
});

test('an unfinished or unverifiable follow-up is unknown, and left out of the return rate', () => {
  const cut = flat(4, 70, (i, d) => (i === 0 && d >= 40) || (i === 1 && d >= 20 && d <= 34) ? null : undefined);       // site 0: data ends 16 days after the gap qualifies
  const r = G.summarize(W.loadPanel(cut), 14);
  // Changed after the review of 2026-12-29: the rate is over gaps that could be followed to the end, and says how many those are.
  assert.deepEqual([r.gaps, r.fullyFollowed, r.returned, r.notReturned, r.partlyFollowed, r.returnRate], [2, 1, 1, 0, {gaps: 1, returnedSoFar: 0}, 1]);
  // Day 60 cannot be verified. The gap qualifies on day 53, so day 60 is inside its 28 calendar days (54-81).
  const hole = to => W.loadPanel(flat(3, 140, (i, d) => d === 60 || (i === 0 && d >= 40 && d <= to) ? null : undefined, {source: Array.from({length: 140}, (_, d) => d !== 60)}));
  const covered = {...G.DEFINITION, followUp: 'covered'};
  const both = to => [G.find(hole(to), 14)[0], G.find(hole(to), 14, covered)[0]].map(e => [e.outcome, e.daysToReturn]);
  assert.deepEqual(both(70), [['returned', 18], ['returned', 18]]);          // a return seen in time counts under both rules
  assert.deepEqual(both(80), [['returned', 28], ['returned', 28]]);          // back on calendar day 28
  // Back on calendar day 29. The approved rule saw 27 verified days and one unknown one: it cannot say "not returned".
  // The sensitivity rule counts 28 verified days, which takes it to calendar day 29, and sees the return.
  assert.deepEqual(both(81), [['incomplete', null], ['returned', 29]]);
  assert.deepEqual(both(139), [['incomplete', null], ['not returned', null]]);
  const d = G.compareFollowUps(hole(139), 14);
  assert.deepEqual([d.gaps, d.windowsRunLonger, d.mostExtraDays, d.outcomesChanged], [1, 1, 1, {'incomplete -> not returned': 1}]);
  assert.deepEqual(G.compareFollowUps(hole(81), 14).outcomesChanged, {'incomplete -> returned': 1});
  assert.throws(() => G.find(hole(81), 14, {...G.DEFINITION, followUp: 'guess'}), /calendar.*covered/);
});

test('gaps are grouped by earlier traffic, with the share of traffic that went silent', () => {
  // Sites 0-3 go silent from day 60. Before that they carried 0, 0.5, 5 and 20 GB a day. Six others carry 2 GB.
  const level = [0, 0.5e9, 5e9, 20e9];
  const p = flat(10, 150, (i, d) => i < 4 ? (d >= 60 && d <= 80 ? null : level[i]) : 2e9), r = G.summarize(W.loadPanel(p), 14);
  assert.deepEqual(r.groups.map(g => [g.name, g.gaps]), [['no traffic', 1], ['under 1 GB a day', 1], ['1 to 12.5 GB a day', 1], ['12.5 GB a day or more', 1], ['pre-period not known', 0]]);
  // Changed after the review of 2026-12-29: one cohort fixed before the month, each site once, one 28-day baseline for both halves of the share.
  const march = r.months.find(m => m.gapsStarting === 4), total = 0.5 + 5 + 20 + 6 * 2;
  assert.ok(Math.abs(march.shareOfBaselineTraffic - 25.5 / total) < 1e-12);    // 25.5 of 37.5 GB a day went silent
  assert.ok(Math.abs(march.groups[3].incidentBaselineGb - 28 * 20) < 1e-9);
  assert.deepEqual([r.returned, r.returnRate], [4, 1]);
  assert.deepEqual([march.cohort, march.atRisk, march.incidentSites, march.incidentRisk, march.repeatGaps, march.gapsOutsideAtRisk], [10, 10, 4, 0.4, 0, 0]);
  assert.deepEqual(march.groups.map(g => [g.atRisk, g.incidentSites]), [[1, 1], [1, 1], [7, 1], [1, 1]]);
  // A gap that starts in the first 28 days has no full pre-period, and says so.
  const early = G.summarize(W.loadPanel(flat(4, 100, silent(10, 30))), 14);
  assert.equal(early.groups.find(g => g.name === 'pre-period not known').gaps, 1);
});

test('late reports can make a gap that later disappears, and the two counts are kept apart', () => {
  // Site 0 reported every day, but days 40-53 all arrived on day 60.
  const p = flat(3, 120); p.sites.forEach(s => { s.arrived = s.bytes.map((_, d) => d + 1); });
  for (let d = 40; d <= 53; d++) p.sites[0].arrived[d] = 60;
  const panel = W.loadPanel(p);
  assert.deepEqual(G.find(panel, 14), []);                        // in the final data there is no gap
  // 2026-12-30, second review: seenAtTheTime returns labelled counts. The alert existed, and a late report filled it.
  const seen = G.seenAtTheTime(panel, 14);
  assert.deepEqual([seen.alertsAtTheTime, seen.laterConfirmed, seen.vanishedLater], [1, 0, 1]);                    // on the morning of day 54 there was
  assert.deepEqual(G.summarize(panel, 14).seenAtTheTime, seen);
  const real = G.seenAtTheTime(W.loadPanel(flat(3, 120, silent(40, 53))), 14);
  assert.deepEqual([real.alertsAtTheTime, real.laterConfirmed, real.vanishedLater], [1, 1, 0]);
});

test('the definition is approved, and the study still will not run on real history until that is approved too', () => {
  const p = flat(5, 120, silent(40, 60)), real = W.loadPanel({...p, kind: 'history'});
  assert.deepEqual([G.DEFINITION.approved, G.DEFINITION.approvedOn, G.DEFINITION.threshold, [...G.DEFINITION.compare], G.DEFINITION.returnWithin, G.DEFINITION.followUp],
    [true, '2026-12-29', 14, [7, 28], 28, 'calendar']);
  assert.throws(() => G.study(real), /running it on real history has not been approved/);
  assert.throws(() => G.study(real, {...G.DEFINITION, threshold: 10, approved: false}, {runOnHistory: true}), /not the approved one/);
  assert.equal(G.study(real, G.DEFINITION, {runOnHistory: true}).measured, true);
  const s = G.study(W.loadPanel(p));
  assert.deepEqual([s.measured, s.results.map(r => r.threshold), s.sensitivity.followUp, s.sensitivity.results.map(r => r.threshold)], [false, [7, 14, 28], 'covered', [7, 14, 28]]);
  assert.deepEqual(s.results.map(r => r.gaps), [1, 1, 0]);
  assert.ok(s.rules.length >= 6 && s.rules.every(r => !/shut ?down|clos|quit|churn/i.test(r)));
  const big = W.loadPanel(F.withGaps(F.makePanel(1), 1));
  assert.deepEqual(G.study(big), G.study(big));
  assert.ok(!JSON.stringify(G.study(big)).includes('f0001'));     // totals only, no site IDs
});

// ------------------------------------------------------------ the calendar

test('the 17th window of the proposed pull is September 7-20, which has already been seen', () => {
  const c = C.calendar(), last = c.windows[16];
  assert.equal(c.windows.length, 17);
  assert.deepEqual([c.windows[0].decision, c.windows[0].lookback], ['2026-01-26', ['2025-12-01', '2026-01-25']]);
  assert.deepEqual([last.score, last.harness], [['2026-09-07', '2026-09-20'], 'already seen']);
  for (let i = 1; i < 17; i++) assert.equal(c.windows[i].score[0], C.add(c.windows[i - 1].score[1], 1));      // back to back, never overlapping
  assert.equal(c.windows[15].continuationSeen, true);              // window 16's third week is September 7-13
});

test('a missing May 2 costs one scoring window and reaches four later lookbacks', () => {
  const c = C.calendar(), hit = key => c.windows.filter(w => w[key].length).map(w => w.n);
  assert.deepEqual(hit('scoreMissing'), [7]);
  assert.deepEqual(hit('lookbackMissing'), [8, 9, 10, 11]);
  assert.deepEqual(hit('recentMissing'), [8]);
  assert.deepEqual(c.windows.map(w => w.harness).slice(6, 11), ['not scoreable', 'no decision', 'usable', 'usable', 'usable']);
  assert.deepEqual(c.windows.map(w => w.strict).slice(6, 11), ['not scoreable', 'no decision', 'lookback incomplete', 'lookback incomplete', 'lookback incomplete']);
  assert.deepEqual([c.counts.usableHarness, c.counts.shortLookback, c.counts.usableStrict], [14, 3, 11]);
  // With no missing day it is 16, never 17.
  const clean = C.calendar({...C.PLAN, missing: []});
  assert.deepEqual([clean.counts.usableHarness, clean.counts.usableStrict, clean.counts.alreadySeen], [16, 16, 1]);
});

test('each decision trains on the scored days of earlier windows, and 21-day periods get their own steps', () => {
  const c = C.calendar();
  assert.deepEqual(c.windows[9].trainsOn, [6, 7, 8, 9]);
  assert.deepEqual(c.windows[0].trainsOn, []);
  for (const w of c.windows) assert.ok(w.lookback[1] < w.score[0] && w.readFrom > w.score[1]);
  c.long.forEach((p, i) => { if (i) assert.equal(p.span[0], C.add(c.long[i - 1].span[1], 1)); });
  assert.deepEqual([c.counts.longPeriods, c.counts.longUsable], [11, 9]);
});

test('the proposed untouched block starts after every day already seen', () => {
  const block = C.untouched(C.PLAN, '2026-12-29', 6);
  assert.deepEqual(block[0].score, ['2026-10-05', '2026-10-18']);
  assert.ok(block.every(b => b.score[0] > '2026-09-27'));
  assert.deepEqual(block.map(b => b.finished), [true, true, true, true, true, false]);
  assert.equal(block[4].continuationTo, '2026-12-20');
  assert.throws(() => C.calendar({...C.PLAN, first: 'May 1'}), /YYYY-MM-DD/);
});

test('the measured calendar starts where the pilot found usage, and ends the day before the reserved block', () => {
  const m = C.MEASURED, c = C.calendar(m);
  assert.deepEqual([m.usageFrom, m.first, m.last, [...m.missing]], ['2025-12-05', '2025-12-15', '2026-10-04', []]);
  assert.ok(m.first >= m.usageFrom);                                             // every lookback day is inside the table
  assert.equal(C.add(c.windows[c.windows.length - 1].score[1], 1), C.RESERVED.decisions[0]);   // development ends where the reserved block begins
  assert.deepEqual([c.windows.length, c.counts.alreadySeen, c.counts.usableHarness, c.counts.usableStrict], [17, 2, 15, 15]);
  assert.deepEqual(c.windows.filter(w => w.harness === 'already seen').map(w => w.score[0]), ['2026-09-07', '2026-09-21']);
  // No reserved outcome day is a development scoring day.
  assert.ok(c.windows.every(w => w.score[1] < C.RESERVED.decisions[0]));
  // One missing day can cost two windows as the harness runs and five if the lookback must be complete.
  const fr = C.fragility(m);
  assert.deepEqual([fr.usableWithNoneMissing, fr.mostLostToOneMissingDay], [15, {harness: 2, strict: 5}]);
  assert.deepEqual([C.calendar({...m, missing: ['2026-05-02']}).counts.usableHarness, C.calendar({...m, missing: ['2026-05-02']}).counts.usableStrict], [13, 10]);
});

test('the measured calendar agrees with the day-by-day listing of the pinned snapshots', () => {
  const cover = require('../pipeline/coverage.json'), pins = require('../pipeline/snapshots.json'), m = C.MEASURED;
  assert.deepEqual(cover.snapshots, {'hotspots.usage_stats': pins['hotspots.usage_stats'].id, 'rewards.data_transfer': pins['rewards.data_transfer'].id});
  assert.deepEqual([cover.start, cover.end], [m.usageFrom, C.RESERVED.persistenceThrough]);
  // Every calendar day is listed once, and every one has exactly one usage file. So no usage day is missing.
  const days = []; for (let d = cover.start; d <= cover.end; d = C.add(d, 1)) days.push(d);
  assert.deepEqual(Object.keys(cover.per_day), days);
  assert.ok(days.every(d => cover.per_day[d].usage.files === 1));
  assert.deepEqual([...m.missing], []);
  // One day has usage and no payments file. It is a gap in payments only.
  assert.deepEqual(cover.gaps, {'2026-03-29': ['rewards']});
  assert.deepEqual(days.filter(d => cover.per_day[d].rewards.files !== 1), ['2026-03-29']);
  // File sizes are not kept for the reserved days.
  assert.ok(days.every(d => ('bytes' in cover.per_day[d].usage) === (d < C.RESERVED.decisions[0])));
});

test('the development build covers every measured day, matches the audit, and stops before the reserved block', () => {
  const hist = require('../pipeline/history.json'), audit = require('../pipeline/audit.json'), sealed = require('../pipeline/sealed.json'), cover = require('../pipeline/coverage.json');
  const m = C.MEASURED, res = C.RESERVED, built = new Map(hist.days.map(d => [d.day, d]));
  assert.deepEqual([hist.start, hist.end, m.confirmed], [m.usageFrom, m.last, true]);
  assert.ok(hist.end < res.decisions[0] && hist.days.every(d => d.day < res.decisions[0]) && hist.partial.every(d => d.day < res.decisions[0]));
  // Usage was checked on every day. One day has usage and no payments: its payment totals are unknown, not zero.
  const usageOk = new Set([...hist.days.map(d => d.day), ...hist.partial.filter(p => p.coverage.usage).map(p => p.day)]);
  for (let d = hist.start; d <= hist.end; d = C.add(d, 1)) assert.ok(usageOk.has(d), d);
  assert.deepEqual(Object.keys(hist.skipped), ['2026-03-29']);
  const march = hist.partial[0];
  assert.deepEqual([march.day, march.coverage, march.rewarded, march.total_bones, march.total_rewardable_bytes], ['2026-03-29', {usage: true, rewards: false}, null, null, null]);
  assert.ok(march.reported > 0 && march.total_bytes > 0);
  // Same snapshots as the game, and every audit day agrees on every total both files carry.
  assert.deepEqual(hist.snapshots, audit.snapshots);
  const fields = ['reported', 'rewarded', 'both', 'usage_only', 'rewards_only', 'duplicate_reports', 'recorded_zero', 'different_byte_counts', 'total_bytes', 'total_bones', 'total_rewardable_bytes'];
  assert.equal(audit.days.length, 21);
  for (const day of audit.days) for (const f of fields) assert.equal(built.get(day.day)[f], day[f], day.day + ' ' + f);
  // The reserved days are held sealed: the whole block, every file, unopened.
  assert.deepEqual([sealed.start, sealed.end, sealed.days, sealed.files, sealed.missing, sealed.contents_opened], [res.decisions[0], res.persistenceThrough, 77, 154, {}, false]);
  assert.equal(sealed.bytes, cover.ranges.reserved_outcomes.usage_bytes + cover.ranges.reserved_outcomes.rewards_bytes);
  assert.deepEqual(sealed.snapshots, cover.snapshots);
});
