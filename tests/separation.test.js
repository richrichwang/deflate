'use strict';
// Checks for research/separation.js: the same days planned with and without
// knowing them, what a 14-day plan leaves behind, and the grant-size rules.
// The figures a reviewer supplied are in CLAIMS. They are compared with what
// the code computes. Nothing in research/ reads them.
const test = require('node:test'), assert = require('node:assert/strict');
const L = require('../research/lib.js'), X = require('../research/separation.js'), Price = require('../research/price.js');
const {S, P} = L, ROUNDS = require('../dist/rounds.json').rounds;
const two = v => Number(v.toFixed(2));
const first14 = b => b.sites.map(s => ({id: s.id, name: s.name, bytes: s.bytes.slice(0, 14)}));
const board = name => ROUNDS.find(b => b.name === name);

const info = X.information(ROUNDS), keep = X.persistence(ROUNDS), sizes = X.assumptions(ROUNDS);

// ------------------------------------------------------------ the three extensions against production

test('a table in whole-HNT steps is the production table', () => {
  for (const b of ROUNDS) for (const price of [2, 1.5]) {
    const rows = L.board(first14(b)), set = L.settings(price);
    assert.deepEqual(L.tableUnits(rows, set, L.BONES, 100), P.payoffs(rows, set));
  }
});

test('the research solver gives the production plan wherever both can run', () => {
  let cases = 0;
  for (const b of ROUNDS) for (const price of [2.5, 2, 1.75, 1.5, 1]) for (const budget of [20, 60, 100]) {
    const t = L.table(L.board(first14(b)), L.settings(price)), mine = L.solveUnits(t, budget), theirs = P.solve(t, budget), plan = theirs.plan(0);
    assert.deepEqual([mine.grants, mine.bytes, mine.spent, mine.live, mine.maxLive], [plan.grants, plan.bytes, plan.spent, plan.live, theirs.maxLive]);
    cases++;
  }
  const blended = L.blend([2, 1.75, 1.5].map(p => L.table(L.board(first14(board('Underdogs'))), L.settings(p))));
  assert.deepEqual(L.solveUnits(blended, 100).grants, L.solve(blended, 100));
  assert.equal(cases, 90);
});

test('the carry-on ledger is the production ledger over the days they share', () => {
  let cells = 0;
  for (const b of ROUNDS) for (const price of [2, 1.75]) for (const s of first14(b)) for (let g = 0; g <= 100; g += 1) {
    const a = S.runSite(s.bytes, g * L.BONES, 1.25, price, false), c = L.carryOn({cash: S.model.reserve, closed: null, offset: 0}, s.bytes, 1.25, g * price / 14);
    assert.deepEqual([c.served, c.closed, c.cash, c.days, c.paidDays], [a.served, a.closed, a.cash, a.days, a.paidDays]);
    cells++;
  }
  assert.equal(cells, 6 * 2 * 20 * 101);
  // Split anywhere: 14 days in one go equal 5 days, then 9 more from the cash held.
  const s = first14(board('Middle mile'))[3], pay = 6 * 2 / 14;
  const whole = L.carryOn({cash: 5, closed: null, offset: 0}, s.bytes, 1.25, pay), head = L.carryOn({cash: 5, closed: null, offset: 0}, s.bytes.slice(0, 5), 1.25, pay);
  const tail = L.carryOn({cash: head.cash, closed: head.closed, offset: 5}, s.bytes.slice(5), 1.25, pay);
  assert.deepEqual([head.served + tail.served, tail.closed, tail.cash], [whole.served, whole.closed, whole.cash]);
});

// ------------------------------------------------------------ 1. information

const CLAIMS = {
  'equal': [86.49, 78.35, 7.40, null],
  'hindsight multi': [93.54, 91.23, 12.87, [25, 5, 0]],
  'forecast multi': [84.03, 80.09, 8.63, [7, 0, 23]],
  'forecast multi+topup': [85.94, 82.50, 10.47, [7, 9, 14]],
  'forecast lowest+topup': [85.18, 83.17, 11.30, [7, 9, 14]],
};

test('test 1 reproduces the reviewer table from the model as it stands', () => {
  assert.equal(info.cases, 30);
  for (const [m, [mean, low, live, wtl]] of Object.entries(CLAIMS)) {
    const s = info.summary[m];
    assert.deepEqual([two(s.meanShare), two(s.lowShare), two(s.lowLive)], [mean, low, live], m);
    if (wtl) assert.deepEqual([s.vsEqual.mean.ahead, s.vsEqual.mean.level, s.vsEqual.mean.behind], wtl, m);
  }
});

test('each case has one frozen plan per method, in budget, scored on September 14-27 only', () => {
  for (const b of info.boards) for (const set of b.sets) for (const m of info.methods) {
    const v = set.methods[m];
    assert.equal(v.grants.length, 20);
    assert.ok(v.scheduled <= 100 && v.grants.every(g => Number.isInteger(g) && g >= 0));
    assert.equal(v.at.length, set.prices.length);
    if (m.endsWith('+topup')) assert.equal(v.scheduled, 100);
    for (const a of v.at) { assert.ok(a.paid <= v.scheduled + 1e-9); assert.ok(a.servedBytes <= set.demandBytes); }
    assert.equal(v.sumBytes, L.sum(v.at.map(a => a.servedBytes)));
  }
  const b = ROUNDS[1], scored = L.sum(b.sites.map(s => S.sum(s.bytes.slice(7, 21))));
  assert.equal(info.boards[1].sets[0].demandBytes, scored);
});

test('forecast plans cannot see the scored days; hindsight plans can', () => {
  const changed = ROUNDS.map(b => ({...b, sites: b.sites.map((s, i) => ({...s, bytes: s.bytes.map((v, d) => d < 7 ? v : v * 3 + 1e9 * ((d + i) % 4))}))}));
  const again = X.information(changed);
  let moved = 0;
  info.boards.forEach((b, i) => b.sets.forEach((set, k) => {
    for (const m of info.methods.filter(x => x.startsWith('forecast') || x === 'equal' || x === 'none'))
      assert.deepEqual(again.boards[i].sets[k].methods[m].grants, set.methods[m].grants, b.name + ' ' + set.id + ' ' + m);
    if (JSON.stringify(again.boards[i].sets[k].methods['hindsight multi'].grants) !== JSON.stringify(set.methods['hindsight multi'].grants)) moved++;
    assert.notEqual(again.boards[i].sets[k].methods.equal.sumBytes, set.methods.equal.sumBytes);
  }));
  assert.ok(moved > 20);
  // And the forecast really is the first week twice: changing week one moves it.
  const early = ROUNDS.map(b => ({...b, sites: b.sites.map((s, i) => ({...s, bytes: s.bytes.map((v, d) => d < 7 ? (i % 2 ? v * 5 : 0) : v)}))}));
  assert.notDeepEqual(X.information(early).boards[1].sets[0].methods['forecast multi'].grants, info.boards[1].sets[0].methods['forecast multi'].grants);
});

test('with the scored days known, the average-price plan cannot lose to any whole-HNT plan on average', () => {
  // Equal shares is one of the plans the optimizer could have picked, so it can tie but never win.
  for (const b of info.boards) for (const set of b.sets) for (const m of info.methods)
    assert.ok(set.methods['hindsight multi'].sumBytes >= set.methods[m].sumBytes, b.name + ' ' + set.id + ' ' + m);
  // The same holds for the earlier known-demand experiment on September 7-20: 26 ahead, 4 level, 0 behind.
  const tally = Price.tally(Price.run(ROUNDS)).find(t => t.set === 'all' && t.method === 'average');
  assert.deepEqual(tally.mean, {ahead: 26, behind: 0, level: 4});
  // With only a forecast the guarantee is gone.
  assert.ok(info.summary['forecast multi'].vsEqual.mean.behind > 0);
});

test('best on average is not best at the worst price', () => {
  // Same information, two aims. The lowest-price plan is never beaten at the
  // lowest price, and the average plan is never beaten on average.
  assert.deepEqual(info.duel.hindsight.mean, {ahead: 18, level: 12, behind: 0});
  assert.deepEqual(info.duel.hindsight.low, {ahead: 0, level: 12, behind: 18});
  const flips = X.reversals(info.boards, 'hindsight multi', 'hindsight lowest');
  assert.equal(flips.length, 18);
  // One worked example on the earlier September 7-20 data: Middle mile, set C.
  const known = Price.run(ROUNDS), mm = X.reversals(known.boards, 'average', 'lowest').find(r => r.board === 'Middle mile' && r.set === 'C');
  assert.deepEqual(mm.prices.map(p => [p.price, two(p.a), two(p.b)]), [[2, 87.5, 82.6], [1.75, 85.5, 82.55], [1.5, 77.24, 81.69]]);
  assert.ok(mm.meanA > mm.meanB);
});

test('the seven forecast wins are one board five times, plus two single cases', () => {
  const by = Object.fromEntries(info.byBoard['forecast multi'].map(b => [b.board, [b.ahead, b.level, b.behind]]));
  assert.deepEqual(by, {'Open field': [1, 0, 4], 'Middle mile': [0, 0, 5], 'Heavy hitters': [0, 0, 5], 'Underdogs': [5, 0, 0], 'Close call': [0, 0, 5], 'Photo finish': [1, 0, 4]});
});

test('pooled traffic is taken from added bytes, and differences keep full precision', () => {
  const cases = info.boards.flatMap(b => b.sets), m = 'forecast multi+topup';
  const served = L.sum(cases.map(c => c.methods[m].sumBytes)), asked = L.sum(cases.map(c => c.prices.length * c.demandBytes));
  assert.equal(info.summary[m].pooledShare, 100 * served / asked);
  const gaps = cases.map(c => c.methods[m].meanShare - c.methods.equal.meanShare);
  assert.equal(info.summary[m].vsEqual.meanPoints.mean, L.mean(gaps));
  assert.ok(Math.abs(info.summary[m].vsEqual.meanPoints.mean - (info.summary[m].meanShare - info.summary.equal.meanShare)) < 1e-9);
  assert.equal(info.summary[m].vsEqual.mean.level, cases.filter(c => c.methods[m].sumBytes === c.methods.equal.sumBytes).length);
});

// ------------------------------------------------------------ 2. persistence

const KEEP = {none: [0, 0, 16, 13, 42.51, 6877.17], equal: [600, 554.64, 70, 29, 74.87, 10496.75],
  flex: [467, 463.07, 108, 17, 55.43, 9958.88], 'flex+topup': [600, 594.57, 108, 28, 72.97, 10633.75]};

test('test 2 reproduces the reviewer table from the model as it stands', () => {
  for (const [rule, want] of Object.entries(KEEP)) {
    const p = keep.pooled[rule];
    assert.deepEqual([p.scheduled, two(p.paid), p.daily[13], p.daily[20], two(p.lateShare), two(p.servedGb)], want, rule);
  }
});

test('day 14 is the production engine, and nothing is paid from day 15', () => {
  for (const b of keep.boards) {
    const rows = L.board(first14(board(b.name))), t = L.table(rows, L.settings(2));
    for (const rule of keep.rules) {
      const r = b.rules[rule], engine = S.replay(rows, r.grants.map(g => g * L.BONES), 1.25, 2, false), lookup = P.evaluate(t, r.grants);
      assert.deepEqual([r.daily[13], r.engineDay14, r.daily.slice(0, 14)], [engine.live, lookup.live, engine.daily]);
      assert.equal(r.firstServed, engine.servedBytes);
      assert.equal(r.paid, engine.paid);
      assert.equal(r.grantsAfter, 0);
      assert.equal(r.reopened, 0);
      assert.ok(r.paid <= r.scheduled + 1e-9 && r.scheduled <= 100);
      for (let d = 1; d < 21; d++) assert.ok(r.daily[d] <= r.daily[d - 1], 'a closed site stays closed');
    }
  }
});

test('week three follows from cash held on day 14: no reset, no new money', () => {
  const b = board('Open field'), plans = X.plan14(first14(b));
  const run = X.continueBoard(b.sites, plans.equal);
  run.rows.forEach((r, i) => {
    // One uninterrupted 21-day ledger with 14 installments gives the same ending.
    const pay = plans.equal[i] * 2 / 14;
    const head = L.carryOn({cash: 5, closed: null, offset: 0}, b.sites[i].bytes.slice(0, 14), 1.25, pay);
    const tail = L.carryOn({cash: head.cash, closed: head.closed, offset: 14}, b.sites[i].bytes.slice(14), 1.25, 0);
    assert.deepEqual([r.closed, r.cash21, r.served], [tail.closed, tail.cash, head.served + tail.served]);
    if (r.closed !== null && r.closed < 14) assert.equal(r.cash21, r.cash14);
  });
  // No grants at all: 21 days straight from $5 is the same as 14 then 7.
  const none = X.continueBoard(b.sites, plans.none);
  none.rows.forEach((r, i) => assert.equal(r.served, L.carryOn({cash: 5, closed: null, offset: 0}, b.sites[i].bytes, 1.25, 0).served));
});

test('the 14-day plan cannot be moved by anything after day 14', () => {
  const later = ROUNDS.map(b => ({...b, sites: b.sites.map((s, i) => ({...s, bytes: s.bytes.map((v, d) => d < 14 ? v : (d + i) % 3 ? v * 7 + 5e9 : 0)}))}));
  const again = X.persistence(later);
  keep.boards.forEach((b, i) => { for (const rule of keep.rules) {
    assert.deepEqual(again.boards[i].rules[rule].grants, b.rules[rule].grants);
    assert.deepEqual(again.boards[i].rules[rule].daily.slice(0, 14), b.rules[rule].daily.slice(0, 14));
  } });
  assert.notEqual(again.pooled.equal.lateShare, keep.pooled.equal.lateShare);
  assert.throws(() => X.plan14(ROUNDS[0].sites), /exactly 14 days/);
});

test('Underdogs at $2.00: 16 online on day 14, one on day 15, none on day 21', () => {
  const u = keep.boards.find(b => b.name === 'Underdogs').rules.flex;
  assert.deepEqual([u.scheduled, u.daily[13], u.daily[14], u.daily[20]], [100, 16, 1, 0]);
  // The plan leaves almost nothing in hand: under a dollar per open site.
  assert.ok(u.cashLeftDay14 / 16 < 1.25);
  // A different experiment gave a similar picture: the same plan with the price cut to $1.75 inside the 14 days.
  const rows = L.board(first14(board('Underdogs'))), shock = P.evaluate(L.table(rows, L.settings(1.75)), u.grants);
  assert.deepEqual([two(shock.share), shock.live], [64.15, 1]);
});

// ------------------------------------------------------------ 3. assumptions

test('the formula threshold agrees with the ledger for every site, price and step', () => {
  let checked = 0;
  for (const b of ROUNDS) for (const price of [2.5, 2, 1.75, 1.5, 1, 0.5]) {
    const c = X.assumptionsCase(first14(b), L.settings(price));
    assert.deepEqual(c.mismatches, [], b.name + ' at ' + price);
    assert.equal(c.whole.formulaMaxLive, c.whole.maxLive);       // counted two independent ways
    assert.equal(c.tenths.formulaMaxLive, c.tenths.maxLive);
    assert.ok(c.tenths.servedBytes >= c.whole.servedBytes);      // every whole-HNT plan is also a tenths plan
    assert.ok(c.tenths.maxLive >= c.whole.maxLive);
    checked += 40;
  }
  assert.equal(checked, 6 * 6 * 40);
});

test('a price of zero is handled apart: no grant helps', () => {
  const rows = L.board(first14(board('Heavy hitters')));
  for (const r of rows) {
    const t = X.threshold(r.bytes, 1.25, 0), alone = S.runSite(r.bytes, 0, 1.25, 0, false).closed === null;
    assert.equal(t, alone ? 0 : Infinity);
    assert.equal(S.runSite(r.bytes, 100 * L.BONES, 1.25, 0, false).closed === null, alone);
    assert.equal(X.stepsUp(t, 10), alone ? 0 : Infinity);
  }
  assert.equal(X.threshold(Array(14).fill(0), 1.25, 2), 14 * (14 * 1.25 - 5) / (2 * 14));     // no fees: 6.25 HNT
  assert.equal(X.stepsUp(6.25, 1), 7);
  assert.equal(X.stepsUp(6.25, 10), 63);
  assert.equal(X.stepsUp(0, 10), 0);
});

test('whole tokens are a rule of the game: tenths keep more sites online', () => {
  const at2 = name => sizes.boards.find(b => b.name === name).prices.find(p => p.price === 2);
  const mm = at2('Middle mile'), of = at2('Open field');
  assert.deepEqual([mm.whole.maxLive, mm.whole.ladder[17].feasible, mm.whole.ladder[17].hnt], [17, false, 105]);
  assert.deepEqual([mm.tenths.maxLive, mm.tenths.ladder[17].feasible, mm.tenths.ladder[17].hnt], [18, true, 95.5]);
  assert.deepEqual([of.whole.maxLive, of.tenths.maxLive, of.tenths.ladder[19].hnt], [19, 20, 92.3]);
  // Most sites online and most traffic are different aims.
  const ud = at2('Underdogs');
  assert.ok(ud.tenths.live < ud.tenths.maxLive && ud.tenths.servedBytes > ud.whole.servedBytes);
});

test('promising dollars moves the price risk to the funder', () => {
  const at = sizes.fixedDollars.at, base = at[0];
  assert.deepEqual([two(base.share), base.live, base.hntScheduled], [91.64, 16, 100]);
  for (const a of at) {
    assert.deepEqual([a.servedBytes, a.live], [base.servedBytes, base.live]);
    assert.ok(Math.abs(a.dollars - 200) < 1e-6);
    assert.ok(Math.abs(a.hntScheduled - 200 / a.price) < 1e-6);
  }
});

// ------------------------------------------------------------ costs and reserves that differ

test('with no spread the cost-and-reserve test is the ordinary result', () => {
  const flat = X.heterogeneity(ROUNDS, 2, {seeds: 1, cost: [1.25, 1.25], start: [5, 5], seed: 'x'});
  flat.boards.forEach((b, i) => { for (const rule of keep.rules) {
    assert.equal(b.rules[rule].servedBytes, keep.boards[i].rules[rule].firstServed);
    assert.equal(b.rules[rule].live, keep.boards[i].rules[rule].daily[13]);
  } assert.equal(b.rules.informed.servedBytes, b.rules.flex.servedBytes); });
});

test('the cost-and-reserve test repeats exactly and the told planner is a ceiling', () => {
  const a = X.heterogeneity(ROUNDS), b = X.heterogeneity(ROUNDS);
  assert.deepEqual(a, b);
  for (const board of a.boards) for (const rule of keep.rules) assert.ok(board.rules.informed.servedBytes >= board.rules[rule].servedBytes - 1e-6);
  assert.deepEqual(a.settings, {seeds: 20, cost: [1, 1.5], start: [2.5, 7.5], seed: 'signal-hetero-1'});
});

// ------------------------------------------------------------ attribution (exploratory)

test('the forecast plan\'s loss against equal shares is traced to sites, with equal weights across and inside price sets', () => {
  const a = X.attribution(ROUNDS), near = (v, want, tol = 0.005) => assert.ok(Math.abs(v - want) <= tol, v + ' is not ' + want);
  // Reviewer figures, checked here and not used by the code.
  near(a.total.equal.servedGb, 7307.87); near(a.total.equal.paidHnt, 516.20); near(a.total.plan.servedGb, 7259.92); near(a.total.plan.paidHnt, 578.25);
  assert.deepEqual([a.total.equal.scheduledHnt, a.total.plan.scheduledHnt, a.sites], [600, 600, 120]);
  const [birch, ember] = a.worst;
  assert.deepEqual([birch.board, birch.name, birch.hnt, birch.kind], ['Middle mile', 'Birch', 0, 'traffic underestimated']);
  near(birch.predictedGb, 1.09); near(birch.actualGb, 52.02); near(birch.vsEqualGb, -42.32);
  assert.deepEqual([ember.board, ember.name, ember.hnt, ember.kind], ['Open field', 'Ember', 1, 'traffic overestimated']);
  near(ember.predictedGb, 136.09); near(ember.actualGb, 108.39); near(ember.vsEqualGb, -42.10);
  near(a.everyOtherSiteGb, 36.47); assert.equal(a.otherSites, 118);
  // The parts add up to the whole, and the whole agrees with the summary table computed another way.
  near(a.worstTwoGb + a.everyOtherSiteGb, a.total.vsEqualGb, 1e-9);
  near(Object.values(a.kinds).reduce((t, k) => t + k.vsEqualGb, 0), a.total.vsEqualGb, 1e-9);
  const info = X.information(ROUNDS), cells = info.boards.flatMap(b => b.sets);
  const pooled = m => cells.reduce((t, c) => t + c.methods[m].sumBytes / c.prices.length, 0) / 5 / 1e9;
  near(pooled('forecast multi+topup'), a.total.plan.servedGb, 1e-6); near(pooled('equal'), a.total.equal.servedGb, 1e-6);
  // Corrected after the review of 2026-12-29. Ember's forecast was 9.72 GB a day: BELOW the 12.5 at which fees cover
  // the cost, not above it. The plan relied on the reserve and 1 HNT to bridge the rest. Actual traffic was lower still.
  near(ember.predictedGb / 14, 9.72); near(ember.actualGb / 14, 7.74);
  assert.ok(ember.predictedGb / 14 < 12.5 && ember.closedCases === ember.cases && ember.equalClosedCases === 0);
});
