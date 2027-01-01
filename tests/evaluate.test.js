'use strict';
// Checks for the frozen protocol, the lock and the approved measures. All data here is made up.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const L = require('../research/lib.js'), W = require('../research/walkforward.js'), F = require('../research/fixtures.js');
const G = require('../research/gaps.js'), C = require('../research/calendar.js'), E = require('../research/evaluate.js');

const CFG = {...W.PROTOCOL, boardsPerDecision: 2, draws: 20, lookbackWeeks: 4, policies: ['none', 'equal', 'flex', 'flex+topup', 'robust+topup']};
const panel = W.loadPanel(F.makePanel(3, {sites: 70, weeks: 20, gapDay: -1}));
const DATES = [56, 70, 84, 98, 112].map(t => panel.days[t]);
const locked = E.lock(panel, DATES, CFG), periods = E.measure(panel, locked, CFG), sum = E.summarize(periods);

// Any edit to protocol.json fails this test on purpose. Change the protocol
// only with a dated note in PROTOCOL.md, a new version, and this checksum.
const PROTOCOL_SHA = 'c5784579e0a5ddb432170a346220217d5164a1166bdd21b892755ea436b55efd';

test('the protocol is frozen, versioned, and says what the code does', () => {
  const p = E.FROZEN;
  assert.equal(E.protocolSha(), PROTOCOL_SHA);
  assert.deepEqual([p.version, p.frozenOn, p.default, p.status.finalOutcomesOpened, p.status.reportingGapStudyRunOnHistory], ['1.0', '2026-12-29', 'equal', false, false]);
  // The five reserved dates are the ones the calendar proposes, and nothing already seen is in them.
  const block = C.untouched(C.PLAN, null, 5);
  assert.deepEqual(p.evaluation.decisions, block.map(b => b.decision));
  assert.deepEqual([block[4].score[1], block[4].continuationTo], [p.evaluation.scoredThrough, p.evaluation.persistenceThrough]);
  assert.deepEqual([p.evaluation.scoredThrough, p.evaluation.persistenceThrough], ['2026-12-13', '2026-12-20']);
  // Adjacent 21-day windows share exactly seven days. The independent set shares none.
  const end = d => C.add(d, 20), dates = p.evaluation.decisions;
  for (let i = 1; i < dates.length; i++) assert.equal(C.add(end(dates[i - 1]), 1), C.add(dates[i], p.evaluation.persistenceOverlapDays));
  p.evaluation.persistenceIndependent.forEach((d, i, list) => { assert.ok(dates.includes(d)); if (i) assert.ok(d > end(list[i - 1])); });
  // The gap rules in the protocol are the ones the code applies.
  const g = G.DEFINITION, r = p.reportingGap;
  assert.deepEqual([r.threshold, r.returnWithin, r.followUp, r.sensitivityThresholds], [g.threshold, g.returnWithin, g.followUp, [...g.compare]]);
  assert.deepEqual([p.missing.primary, [p.missing.primary, ...p.missing.sensitivity]], ['zero', [...W.MISSING]]);
  assert.equal(p.planningPrice, W.PROTOCOL.price);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'research', 'PROTOCOL.md'), 'utf8'), /Version 1\.0, frozen 2026-12-29/);
});

test('a lock holds decisions made without the outcomes, and breaks if anything is edited', () => {
  assert.deepEqual(locked.dates, DATES);
  assert.equal(locked.protocolSha, E.protocolSha());
  // The same decisions come out of the full panel, so nothing later leaked in.
  locked.made.forEach((d, i) => assert.equal(d.hash, W.decide(panel, 56 + 14 * i, CFG).hash));
  // Rewriting every outcome leaves the lock exactly as it was.
  const rewritten = F.makePanel(3, {sites: 70, weeks: 20, gapDay: -1});
  rewritten.sites.forEach(s => { for (let d = 98; d < s.bytes.length; d++) s.bytes[d] = 0; });       // day 98 is the fourth decision's first scored day
  const other = W.loadPanel(rewritten);
  assert.equal(E.lock(other, DATES.slice(0, 4), CFG).hash, E.lock(panel, DATES.slice(0, 4), CFG).hash);
  assert.throws(() => E.measure(panel, {...locked, dates: [...DATES].reverse()}, CFG), /changed after it was made/);
  assert.throws(() => E.measure(panel, {...locked, protocolSha: 'x', hash: L.digest({protocol: locked.protocol, protocolSha: 'x', model: locked.model, dates: locked.dates, decisions: locked.decisions, settings: locked.settings, source: locked.source})}, CFG), /protocol changed/);
  const edited = {...locked, made: [{...locked.made[0], eligible: 1}, ...locked.made.slice(1)]};
  assert.throws(() => E.measure(panel, edited, CFG), /changed after it was frozen/);
  assert.throws(() => E.lock(panel, ['1999-01-01'], CFG), /not in the panel/);
});

test('real history stays closed: no flag opens it, and no specification is approved', () => {
  const real = W.loadPanel({...F.makePanel(3, {sites: 70, weeks: 20, gapDay: -1}), kind: 'history'});
  const l = E.lock(real, DATES, CFG);                               // locking reads no outcome, so it is allowed
  assert.throws(() => E.measure(real, l, CFG), /stay closed/);
  // Changed after the review of 2026-12-29: there used to be an openFinal flag here. It was a second door, and it is gone.
  assert.throws(() => E.measure(real, l, CFG, {openFinal: true}), /stay closed/);
  const spec = E.specFor(CFG, {candidate: 'robust+topup', dates: DATES});
  // 2026-12-30, second review: the approval list moved out of evaluate.js into research/approvals.json, so recording an approval cannot change the checksum being approved.
  assert.deepEqual([E.approvals().approvals.length, E.approvalOf(spec, E.approvals())], [0, null]);
  // An approval handed in by the caller counts for nothing on real history.
  const own = {approvals: {format: 'signal-approvals-1', approvals: [{spec: spec.sha, actor: 'made-up', date: '2026-12-30'}]}, authorization: {spec: spec.sha, phrase: 'open the reserved outcomes once'}};
  assert.throws(() => E.sequence(real, spec, own), /stay closed: this specification has not been approved/);
  // Saying the words is not enough. The specification has to be on the approved list.
  assert.throws(() => E.sequence(real, spec, {authorization: {spec: spec.sha, phrase: 'open the reserved outcomes once'}}), /stay closed: this specification has not been approved/);
});

test('the primary measure is pooled GB against equal shares, only with the same HNT scheduled', () => {
  assert.equal(sum.periods, 5);
  const cells = name => periods.flatMap(p => p.boards.map(b => ({r: b[name], e: b.equal})));
  for (const name of ['flex', 'flex+topup', 'robust+topup']) {
    const s = sum.policies[name], by = cells(name), total = L.sum(by.map(c => c.r.servedBytes - c.e.servedBytes)) / 1e9;
    assert.ok(Math.abs(s.pooledVsEqualGb - total) < 1e-9);
    assert.ok(Math.abs(L.sum(s.periods.map(p => p.vsEqualGb)) - total) < 1e-9);
    assert.equal(s.sameScheduledAsEqual, by.every(c => c.r.scheduled === c.e.scheduled));
    assert.equal(s.primaryPooledVsEqualGb, s.sameScheduledAsEqual ? s.pooledVsEqualGb : null);
    assert.equal(s.worstPeriod.vsEqualGb, Math.min(...s.periods.map(p => p.vsEqualGb)));
    assert.equal(s.periodsAhead + s.periodsBehind <= 5, true);
  }
  assert.equal(sum.policies['flex+topup'].sameScheduledAsEqual, true);       // leftovers spread: 100 HNT a board, like equal shares
  assert.equal(sum.policies.flex.primaryPooledVsEqualGb, null);              // it scheduled less, so it has no primary result
  assert.deepEqual([sum.policies.equal.pooledVsEqualGb, sum.policies.none.paidHnt, sum.policies.none.servedGbPerPaidHnt], [0, 0, null]);
  assert.equal(sum.default, 'equal');
  assert.ok(sum.limits.some(x => /Five evaluation periods cannot establish/.test(x)));
});

test('everything reported beside the primary measure can be rebuilt from the cells', () => {
  const s = sum.policies['flex+topup'], by = periods.flatMap(p => p.boards.map(b => ({r: b['flex+topup'], e: b.equal, h: b.hindsight})));
  assert.ok(Math.abs(s.meanBoardShare - L.mean(by.map(c => c.r.share))) < 1e-12);
  assert.ok(Math.abs(s.paidHnt - L.sum(by.map(c => c.r.paid))) < 1e-9 && s.paidHnt <= s.scheduledHnt + 1e-9);
  assert.ok(Math.abs(s.servedGbPerPaidHnt - s.pooledServedGb / s.paidHnt) < 1e-12);
  assert.ok(s.hindsightRegretGb >= -1e-9);                                    // nothing beats the plan that saw the days
  assert.ok(Math.abs(s.hindsightRegretGb - L.sum(by.map(c => c.h.servedBytes - c.r.servedBytes)) / 1e9) < 1e-9);
  assert.equal(s.siteDays, L.sum(by.map(c => c.r.siteDays)));
  assert.ok(by.every(c => c.r.siteDays >= 14 * c.r.live && c.r.siteDays <= 14 * 20));
  // The lowest price is a fixed scenario for the same frozen grants. A lower price cannot keep more sites online.
  assert.equal(s.lowestPrice.price, 1);
  assert.ok(by.every(c => c.r.lowLive <= c.r.live && c.r.lowServedBytes <= c.r.servedBytes));
  // Leaving out each date in turn.
  assert.deepEqual(s.leaveOneOut.map(x => x.without), DATES);
  s.leaveOneOut.forEach((x, i) => assert.ok(Math.abs(x.pooledVsEqualGb - (s.pooledVsEqualGb - s.periods[i].vsEqualGb)) < 1e-9));
  const signs = s.leaveOneOut.map(x => Math.sign(Math.round(x.pooledVsEqualGb * 1e6)));
  assert.equal(s.signHoldsWithoutAnyOneDate, signs.every(v => v !== 0 && v === Math.sign(s.pooledVsEqualGb)));
});

test('survival after funding ends is reported with its overlap, and separately on periods that share no days', () => {
  const s = sum.policies['flex+topup'].afterFunding;
  assert.deepEqual([s.all.periods, s.overlapDays, s.independent.periods, s.independentDates], [5, 7, 3, [DATES[0], DATES[2], DATES[4]]]);
  assert.ok(s.all.onlineDay21 <= s.all.onlineDay14);                          // no grant after day 14, and a closed site stays closed
  const none = sum.policies.none.afterFunding.all;
  assert.ok(none.onlineDay21 <= none.onlineDay14);
  // A panel that ends before the last follow-up week still scores 14 days, and says the follow-up is missing.
  const short = W.loadPanel(F.makePanel(3, {sites: 70, weeks: 18, gapDay: -1}));            // 126 days: the last decision's day 21 would be day 133
  const p = E.measure(short, E.lock(short, DATES, CFG), CFG);
  assert.deepEqual(p.map(x => x.followed), [true, true, true, true, false]);
  assert.equal(E.summarize(p).policies.equal.afterFunding.all.periods, 4);
  // A day in the scored window with no verified source is not scored and is listed.
  const dark = W.loadPanel(F.makePanel(3, {sites: 70, weeks: 20, gapDay: 75}));
  const d = E.summarize(E.measure(dark, E.lock(dark, DATES, CFG), CFG));
  assert.ok(d.notScored.length >= 1 && d.periods + d.notScored.length === 5);
});

test('a development run and the gap study both refuse a real panel that reaches the reserved days', () => {
  const made = (start, weeks = 16) => W.loadPanel({...F.makePanel(3, {sites: 70, weeks, gapDay: -1, start}), kind: 'history'});
  const before = made('2026-06-15'), into = made('2026-06-22');          // 112 days: the first ends 2026-10-04, the second 2026-10-11
  assert.deepEqual([before.days[before.days.length - 1], into.days[into.days.length - 1]], ['2026-10-04', '2026-10-11']);
  assert.throws(() => W.walk(into, CFG), /reserved evaluation days \(from 2026-10-05\)/);
  assert.throws(() => G.study(into, G.DEFINITION, {runOnHistory: true}), /reserved evaluation days/);
  // Changed after the review of 2026-12-29: real history now needs its decision dates written out.
  assert.throws(() => W.walk(before, CFG), /explicit calendar/);
  assert.equal(W.walk(before, {...CFG, calendar: [28, 42, 56, 70, 84].map(t => before.days[t])}).development.length, 5);
  assert.equal(G.study(before, G.DEFINITION, {runOnHistory: true}).measured, true);
  // A definition that merely claims to be approved is not the approved one.
  assert.throws(() => G.study(before, {...G.DEFINITION, threshold: 10}, {runOnHistory: true}), /not the approved one/);
  // Made-up panels are not held back, whatever their dates.
  assert.equal(W.walk(W.loadPanel(F.makePanel(3, {sites: 70, weeks: 16, gapDay: -1, start: '2026-06-22'})), CFG).development.length > 0, true);
});
