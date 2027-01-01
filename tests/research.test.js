/* Offline research: the price experiment, the teaching diagnostic and the
   walk-forward harness. Run with `node --test tests/*.test.js`. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const L = require('../research/lib.js'), Price = require('../research/price.js'), Diagnostic = require('../research/diagnostic.js');
const W = require('../research/walkforward.js'), Fixtures = require('../research/fixtures.js'), Run = require('../research/run.js');
const {S, P} = L;
const ROUNDS = require('../dist/rounds.json').rounds;
const visible = b => b.sites.map(s => ({...s, bytes: s.bytes.slice(0, 14)}));
const near = (a, b, tol = 0.005) => assert.ok(Math.abs(a - b) <= tol, a + ' is not within ' + tol + ' of ' + b);
const clone = v => JSON.parse(JSON.stringify(v));

// A small made-up board: traffic in GB per day, cheap to enumerate.
const toy = (seed, n = 3) => Array.from({length: n}, (_, i) => ({id: 't' + i,
  bytes: Array.from({length: 14}, (_, d) => ((i * 7 + d * seed + 3 * seed) % 17) * 3e8)}));
function everyPlan(n, budget, visit, plan = []) {
  if (plan.length === n) return visit(plan);
  for (let g = 0; g <= budget - L.sum(plan); g++) everyPlan(n, budget, visit, [...plan, g]);
}

// ------------------------------------------------------------ shared helpers

test('a blended table holds exact weighted sums and a strict survival flag', () => {
  const sites = L.board(toy(3)), a = L.table(sites, L.settings(2)), b = L.table(sites, L.settings(1));
  const mix = L.blend([a, b], [3, 1]);
  mix.forEach((s, i) => s.at.forEach((o, g) => {
    assert.equal(o.served, 3 * a[i].at[g].served + b[i].at[g].served);
    assert.equal(o.alive, a[i].at[g].alive && b[i].at[g].alive ? 1 : 0);
    assert.ok(Number.isSafeInteger(o.served));
  }));
  assert.equal(mix[0].demand, 4 * a[0].demand);
  assert.throws(() => L.blend([a, b], [1, 0.5]), /whole, positive weight/);
  assert.throws(() => L.blend([a, L.table(L.board(toy(3, 2)), L.settings(2))]), /same sites/);
  assert.throws(() => L.board([{id: 'x', bytes: Array(21).fill(1)}]), /exactly 14 days/);
});

test('the scenario-average plan matches a search over every whole-HNT plan', () => {
  let cases = 0;
  for (let seed = 1; seed <= 12; seed++) for (const prices of [[2, 1.75], [2, 1], [2.5, 2, 1.5]]) for (const budget of [0, 7, 13]) {
    const sites = L.board(toy(seed)), tables = prices.map(p => L.table(sites, L.settings(p)));
    const plan = L.solve(L.blend(tables), budget);
    // Independent scoring: replay each plan through the engine at each price.
    const total = g => L.sum(prices.map(p => L.realized(sites, g, L.settings(p)).servedBytes));
    let best = -1, least = Infinity;
    everyPlan(sites.length, budget, g => { const v = total(g); if (v > best || (v === best && L.sum(g) < least)) { best = v; least = L.sum(g); } });
    assert.equal(total(plan), best);
    assert.equal(L.sum(plan), least);      // ties go to the cheaper plan
    cases++;
  }
  assert.equal(cases, 108);
});

test('whole-HNT versions of the traffic rules stay within one HNT of the app rule', () => {
  for (const b of ROUNDS) {
    const sites = visible(b), ids = sites.map(s => s.id), w = sites.map(s => S.sum(s.bytes));
    for (const cap of [100, 15]) {
      const whole = L.wholeShares(ids, w, 100, cap), bones = S.allocate(w, 100, cap);
      assert.equal(L.sum(whole), 100);
      whole.forEach((g, i) => { assert.ok(Number.isSafeInteger(g) && g <= cap); assert.ok(Math.abs(g - bones[i] / 1e8) < 1); });
    }
  }
  assert.deepEqual(L.wholeShares(['a', 'b', 'c'], [0, 0, 0], 10), [4, 3, 3]);      // no traffic: equal, leftovers by ID
  assert.deepEqual(L.wholeShares(['c', 'a', 'b'], [1, 1, 1], 10), [3, 4, 3]);      // the ID decides, not the row order
  assert.deepEqual(L.wholeShares(['a', 'b'], [1, 1], 7, 4), [4, 3]);
});

test('leftover tokens go one at a time to the least-funded site', () => {
  assert.deepEqual(L.topUp(['a', 'b', 'c'], [5, 0, 1], 9), [5, 2, 2]);
  assert.deepEqual(L.topUp(['b', 'a', 'c'], [0, 0, 0], 4), [1, 2, 1]);      // ties by ID
  assert.deepEqual(L.topUp(['a', 'b'], [3, 4], 7), [3, 4]);                // nothing left: unchanged
  const g = [6, 6, 0, 1];
  L.topUp(['a', 'b', 'c', 'd'], g, 20);
  assert.deepEqual(g, [6, 6, 0, 1]);                                       // the input is not edited
});

test('seeded numbers repeat exactly, and stable text ignores key order', () => {
  const a = L.rng('x'), b = L.rng('x'), c = L.rng('y');
  const one = Array.from({length: 5}, a);
  assert.deepEqual(one, Array.from({length: 5}, b));
  assert.notDeepEqual(one, Array.from({length: 5}, c));
  assert.ok(one.every(v => v >= 0 && v < 1));
  assert.equal(L.digest({b: 1, a: [2, {d: 3, c: 4}]}), L.digest({a: [2, {c: 4, d: 3}], b: 1}));
});

// ------------------------------------------------------------ price experiment

test('Underdogs: the $2.00 plan loses fifteen sites at $1.75', () => {
  const sites = visible(ROUNDS[3]), r = Price.experiment(sites, [2, 1.75]), n = r.methods.nominal;
  near(n.at[0].share, 91.64); assert.equal(n.at[0].live, 16);
  near(n.at[1].share, 64.15); assert.equal(n.at[1].live, 1);
  // The same grants, checked through the engine's own replay rather than the table.
  for (const [k, price] of [2, 1.75].entries()) {
    const replay = S.replay(sites, n.grants.map(g => g * 1e8), 1.25, price, false);
    assert.equal(replay.servedBytes, n.at[k].servedBytes);
    assert.equal(replay.live, n.at[k].live);
  }
  const rows = Price.crossings(sites, n.grants, 2, 1.75);
  assert.equal(rows.length, 15);
  for (const c of rows) {
    assert.equal(c.hnt, 6);                      // 6 HNT is the smallest grant that lasts at $2.00 ...
    assert.equal(c.needsAtNewPrice, 7);          // ... and 7 is the smallest at $1.75
    assert.ok(c.closedDay === 11 || c.closedDay === 12);
    assert.ok(c.short > 0 && c.short < 1.25 && c.lostBytes > 0);
    // Fourteen installments shrink by 6 x $0.25 = $1.50 in all, more than any site's spare cash.
    assert.ok(c.slackFrom >= 0 && c.slackFrom < 1.5);
    near(c.installmentFrom - c.installmentTo, 6 * 0.25 / 14, 1e-12);
  }
});

test('Underdogs: one plan for both prices keeps 87.35% and 84.01%', () => {
  const sites = visible(ROUNDS[3]), r = Price.experiment(sites, [2, 1.75]), a = r.methods.average, low = r.methods.lowest;
  near(a.at[0].share, 87.35); assert.equal(a.at[0].live, 15);
  near(a.at[1].share, 84.01); assert.equal(a.at[1].live, 10);
  assert.equal(a.scheduled, 100);
  near(low.at[0].share, 85.45); near(low.at[1].share, 85.45);
  // Independent check of the objective: no plan found by a different route does better on the average.
  const total = g => L.sum([2, 1.75].map(p => L.realized(sites, g, L.settings(p)).servedBytes));
  const best = total(a.grants);
  for (const m of Price.METHODS) assert.ok(total(r.methods[m].grants) <= best, m);
  // Moving one HNT between any two sites never improves it.
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) {
    if (i === j || !a.grants[i]) continue;
    const g = a.grants.slice(); g[i]--; g[j]++;
    assert.ok(total(g) <= best);
  }
});

test('every price method keeps one plan, stays in budget and respects the bounds', () => {
  const result = Price.run(ROUNDS);
  assert.equal(result.boards.length, 6);
  for (const b of result.boards) for (const s of b.sets) {
    for (const m of Price.METHODS) {
      const v = s.methods[m];
      assert.equal(v.grants.length, 20);
      assert.ok(v.scheduled <= 100 && v.at.length === s.prices.length);
      assert.ok(v.worstShare <= v.meanShare + 1e-9);
      assert.ok(v.meanShare <= s.boundMeanShare + 1e-9, 'no single plan beats seeing the price first');
      v.at.forEach((a, k) => assert.ok(a.servedBytes <= s.bound[k].servedBytes));
      assert.ok(v.meanBytes <= s.methods.average.meanBytes + 1e-6, m + ' cannot beat the average-optimal plan on the average');
    }
    assert.equal(s.methods['nominal+topup'].scheduled, 100);
    assert.equal(s.methods.equal.vsEqual.meanPoints, 0);
  }
  const rows = Price.tally(result), all = rows.find(r => r.set === 'all' && r.method === 'average');
  assert.equal(all.cases, 30);
  assert.equal(all.mean.ahead + all.mean.level + all.mean.behind, 30);
  assert.equal(rows.length, (Price.SETS.length + 1) * (Price.METHODS.length - 1));
});

test('the price experiment never reads the held-out week', () => {
  const changed = ROUNDS.map(b => ({...b, sites: b.sites.map(s => ({...s, bytes: s.bytes.map((v, d) => d < 14 ? v : v * 5 + 123 + d)}))}));
  assert.deepEqual(Price.run(changed), Price.run(ROUNDS));
});

// ------------------------------------------------------------ teaching diagnostic

test('diagnostic: equal shares beats the forecast plan on five of six boards', () => {
  const r = Diagnostic.run(ROUNDS), at2 = name => r.boards.find(b => b.name === name).prices.find(p => p.price === 2).results;
  near(at2('Middle mile').flex.share, 80.41); near(at2('Middle mile').equal.share, 92.08);
  near(at2('Underdogs').flex.share, 85.79); near(at2('Underdogs').equal.share, 70.55);
  assert.equal(at2('Middle mile').flex.scheduled, 100);
  assert.equal(at2('Underdogs').flex.scheduled, 100);
  const wins = r.boards.filter(b => { const x = b.prices.find(p => p.price === 2).results; return x.equal.servedBytes > x.flex.servedBytes; });
  assert.equal(wins.length, 5);
  assert.deepEqual(r.boards.map(b => b.name).filter(n => !wins.some(w => w.name === n)), ['Underdogs']);
  for (const b of r.boards) for (const p of b.prices) {
    const x = p.results;
    assert.equal(x['flex+topup'].scheduled, 100);
    assert.ok(x['flex+topup'].scheduled >= x.flex.scheduled);
    // Every policy is in whole HNT within 100, so hindsight bounds them all.
    for (const m of Diagnostic.METHODS) { assert.ok(x[m].servedBytes <= x.hindsight.servedBytes, b.name + ' ' + m); assert.ok(x[m].scheduled <= 100); }
    assert.ok(x.none.scheduled === 0 && x.equal.vsEqualGb === 0);
  }
});

test('diagnostic: rewriting everything after September 13 moves no plan', () => {
  for (const b of ROUNDS) for (const price of Diagnostic.PRICES) {
    const later = b.sites.map((s, i) => ({...s, bytes: s.bytes.map((v, d) => d < 7 ? v : (v * 3 + 1e6 * (i + d)) % 9e9)}));
    assert.deepEqual(Diagnostic.decide(later, price), Diagnostic.decide(b.sites, price));
    assert.notDeepEqual(Diagnostic.evaluate(later, price).equal.servedBytes, Diagnostic.evaluate(b.sites, price).equal.servedBytes);
  }
  // A planner cannot be handed the scored days by accident.
  assert.throws(() => Diagnostic.context(ROUNDS[0].sites, 2).scenarios(), /cannot be resampled/);
});

// ------------------------------------------------------------ walk-forward harness

const SMALL = {...W.PROTOCOL, boardsPerDecision: 2, draws: 30, lookbackWeeks: 4, finalWindows: 2};
const smallPanel = (seed = 7, extra = {}) => W.loadPanel(Fixtures.makePanel(seed, {sites: 70, weeks: 16, gapDay: -1, ...extra}));

// A hand-made panel: every site reports `level` bytes a day unless `edit` says otherwise.
function flat(sites, days, edit = () => undefined, source = () => true) {
  const first = Date.parse('2031-03-03T00:00:00Z');
  return {format: W.FORMAT, kind: 'fixture', days: Array.from({length: days}, (_, d) => new Date(first + d * 864e5).toISOString().slice(0, 10)),
    source: Array.from({length: days}, (_, d) => source(d)),
    sites: Array.from({length: sites}, (_, i) => {
      const bytes = [], arrived = [];
      for (let d = 0; d < days; d++) {
        const e = source(d) ? edit(i, d) : {v: null};
        bytes.push(e && 'v' in e ? e.v : (2 + i % 9) * 1e9 + d * 1e7);
        arrived.push(e && e.arrived ? e.arrived : d + 1);
      }
      return {id: 's' + String(i).padStart(3, '0'), bytes, arrived};
    })};
}

test('a panel with a date gap, a repeated row or an impossible value is refused', () => {
  const good = flat(3, 20);
  assert.equal(W.loadPanel(good).sites.length, 3);
  const bad = change => { const p = clone(good); change(p); return () => W.loadPanel(p); };
  assert.throws(bad(p => p.days.splice(5, 1) && p.sites.forEach(s => { s.bytes.splice(5, 1); s.arrived.splice(5, 1); }) || p.source.splice(5, 1)), /consecutive/);
  assert.throws(bad(p => { p.days[4] = p.days[3]; }), /consecutive/);                       // the same day twice
  assert.throws(bad(p => { p.sites[1].id = p.sites[0].id; }), /one row and its own ID/);     // the same site twice
  assert.throws(bad(p => { p.sites[0].bytes[2] = -5; }), /whole number of bytes or null/);
  assert.throws(bad(p => { p.sites[0].bytes[2] = 1.5; }), /whole number of bytes or null/);
  assert.throws(bad(p => { p.source[6] = false; }), /without a verified source/);
  assert.throws(bad(p => { p.sites[0].arrived[2] = 2; }), /arrives after its own day/);
  assert.throws(bad(p => { p.sites[0].bytes.pop(); }), /One value per day/);
  assert.throws(() => W.loadPanel({format: 'other', days: [], sites: []}), /Not a signal-panel-2/);
});

test('the as-of copy ends at the decision day and hides late reports', () => {
  const panel = W.loadPanel(flat(4, 40, (i, d) => i === 1 && d === 27 ? {arrived: 31} : undefined));
  const view = W.asOf(panel, 28);
  assert.equal(view.days.length, 28);
  assert.ok(view.sites.every(s => s.bytes.length === 28));
  assert.equal(view.sites[1].bytes[27], null);          // sent on day 27, arrived day 31: unknown on day 28
  assert.equal(view.late, 1);
  assert.equal(W.asOf(panel, 31).sites[1].bytes[27], panel.sites[1].bytes[27]);
  assert.throws(() => W.asOf(panel, 41), RangeError);
});

test('cohorts use the past only: late, missing and quiet histories are out, later silence is not', () => {
  const t = 28, panel = W.loadPanel(flat(26, 60, (i, d) =>
    i === 0 && d === 20 ? {v: null}                       // a missing report inside the history
    : i === 1 && d === 27 ? {arrived: 31}                 // a report that had not arrived yet
    : i === 2 && d < t ? {v: 0}                           // fourteen recorded zeros: no trailing traffic
    : i === 3 && d >= t ? {v: null}                       // stops reporting AFTER the decision
    : i === 4 && d >= t ? {v: 0} : undefined));           // goes quiet AFTER the decision
  const d = W.decide(panel, t, {...SMALL, boardsPerDecision: 1});
  const cohort = new Set(d.boards.flatMap(b => b.ids));
  assert.equal(d.eligible, 23);
  for (const out of ['s000', 's001', 's002']) assert.ok(!cohort.has(out), out);
  // 23 eligible, one board of 20. The two sites with a bad future are eligible like any other.
  const all = W.decide(panel, t, {...SMALL, boardSize: 23, boardsPerDecision: 1, budget: 92});
  assert.ok(all.boards[0].ids.includes('s003') && all.boards[0].ids.includes('s004'));
  // Missing site-days are scored as no recorded traffic and counted.
  const outcome = W.score(panel, all, {...SMALL, boardSize: 23, budget: 92});
  assert.equal(outcome.boards[0].missing, 14);
  // The late reporter becomes eligible once its report is in.
  // Two weeks on, the first three are back (their last 14 days are complete, on time and not empty).
  // The two that fell silent or quiet are now out, on what is by then past evidence.
  assert.equal(W.decide(panel, 42, SMALL).eligible, 24);
});

test('decisions repeat exactly and do not depend on the order of rows', () => {
  const raw = Fixtures.makePanel(7, {sites: 70, weeks: 16, gapDay: -1});
  const a = W.walk(W.loadPanel(raw), SMALL), b = W.walk(W.loadPanel({...raw, sites: raw.sites.slice().reverse()}), SMALL);
  assert.deepEqual(a, b);
  assert.deepEqual(a, W.walk(W.loadPanel(raw), SMALL));
  const other = W.walk(W.loadPanel(raw), {...SMALL, seed: 'another seed'});
  assert.notEqual(other.development[0].decision.hash, a.development[0].decision.hash);
  assert.ok(a.development.every(s => s.decision.boards.every(x => x.ids.length === 20 && x.features.weeks.includes(0) && x.features.weeks.includes(1))));
  assert.ok(a.development.every(s => s.decision.boards.every(x => L.sum(Object.values(x.features.pairs)) === SMALL.draws)));
});

test('rewriting every later record changes outcomes and no decision', () => {
  const panel = smallPanel(), check = W.leakCheck(panel, SMALL);
  assert.ok(check.decisions >= 4);
  assert.deepEqual(check.leaks, []);
  const t = W.schedule(panel, SMALL).development[1], other = W.scramble(panel, t);
  // The rewrite really does touch every record from day t on.
  for (const [i, s] of panel.sites.entries()) for (let d = t; d < panel.days.length; d++) assert.notEqual(other.sites[i].bytes[d], s.bytes[d]);
  // Before day t the rewrite plants corrections that arrive later. The newest
  // values differ, but what was known on day t is exactly the same.
  assert.ok(other.sites.some((x, i) => x.bytes.slice(0, t).some((v, d) => v !== panel.sites[i].bytes[d] && panel.sites[i].arrived[d] <= t)));
  assert.ok(W.basis(other).corrections > 20);
  assert.deepEqual(W.asOf(other, t).sites, W.asOf(panel, t).sites);
  const a = W.decide(panel, t, SMALL), b = W.decide(other, t, SMALL);
  assert.equal(a.hash, b.hash);
  assert.deepEqual({...a, unseen: null}, {...b, unseen: null});     // cohort, features and every plan
  // The only difference is the count of things that had not arrived, which sits outside the hash.
  assert.ok(b.unseen.stale > a.unseen.stale);
  assert.notDeepEqual(W.score(other, b, SMALL).boards, W.score(panel, a, SMALL).boards);
});

test('a policy that peeks at the future is caught and named', () => {
  const panel = smallPanel(), plan = W.schedule(panel, SMALL), found = new Set();
  // Deliberately broken: it reaches around the as-of copy and optimizes on
  // the very days it is about to be scored on.
  const cheat = (p, t) => c => L.solve(L.table(L.board(c.ids.map(id => ({id,
    bytes: p.sites.find(s => s.id === id).bytes.slice(t, t + 14).map(v => v || 0)}))), c.set), c.budget);
  for (const t of [...plan.development, ...plan.final]) {
    const other = W.scramble(panel, t);
    const a = W.decide(panel, t, {...SMALL, extra: {peek: cheat(panel, t)}}), b = W.decide(other, t, {...SMALL, extra: {peek: cheat(other, t)}});
    a.boards.forEach((x, i) => { for (const name of Object.keys(x.plans)) if (L.digest(x.plans[name]) !== L.digest(b.boards[i].plans[name])) found.add(name); });
  }
  assert.deepEqual([...found], ['peek']);       // the cheat moves, every honest policy holds still
});

test('a broken as-of cut makes the leak check fail', () => {
  const panel = smallPanel();
  // One day too many: the copy includes the first scored day.
  const offByOne = W.leakCheck(panel, {...SMALL, asOf: (p, t) => W.asOf(p, Math.min(p.days.length, t + 1))});
  assert.ok(offByOne.leaks.length > 0);
  assert.ok(offByOne.leaks.some(l => l.part === 'features' || l.part === 'cohort'));
  // Late reports shown before they arrived.
  const early = W.leakCheck(panel, {...SMALL, asOf: (p, t) => ({...W.asOf(p, t), sites: p.sites.map(s => ({id: s.id, bytes: s.bytes.slice(0, t)}))})});
  assert.ok(early.leaks.length > 0);
  // The real cut, same panel, same settings: clean.
  assert.deepEqual(W.leakCheck(panel, SMALL).leaks, []);
});

test('a frozen decision cannot be edited, and an edited copy is refused', () => {
  const panel = smallPanel(), t = W.schedule(panel, SMALL).development[0], d = W.decide(panel, t, SMALL);
  assert.throws(() => { d.boards[0].plans.equal[0] = 99; }, TypeError);
  assert.throws(() => { d.boards[0].ids.push('x'); }, TypeError);
  const copy = clone(d);
  copy.boards[0].plans.flex[0] += 1;
  assert.throws(() => W.score(panel, copy, SMALL), /changed after it was frozen/);
  assert.equal(W.score(panel, clone(d), SMALL).state, 'scored');
});

test('the final block stays unscored until it is opened, and opening it changes nothing earlier', () => {
  const panel = smallPanel(), shut = W.walk(panel, SMALL), open = W.walk(panel, {...SMALL, openFinal: true});
  assert.equal(shut.final.length, 2);
  assert.ok(shut.final.every(s => s.outcome === null && s.decision.hash));     // decided and frozen, not scored
  assert.equal(shut.summary.final, null);
  assert.ok(open.final.every(s => s.outcome.state === 'scored'));
  assert.deepEqual(open.development, shut.development);
  assert.deepEqual(open.summary.development, shut.summary.development);
  assert.deepEqual(open.final.map(s => s.decision), shut.final.map(s => s.decision));
  // Too few windows: nothing is held back, and the schedule says so.
  assert.deepEqual(W.schedule(W.loadPanel(flat(25, 28 + 14 * 3)), SMALL), {development: [28, 42, 56], exposed: [], final: []});
  assert.deepEqual(W.schedule(W.loadPanel(flat(25, 28 + 14 * 4)), SMALL), {development: [28, 42], exposed: [], final: [56, 70]});
});

test('windows never overlap, and every plan is scored against the same realized days', () => {
  const panel = smallPanel(), r = W.walk(panel, {...SMALL, openFinal: true});
  const steps = [...r.development, ...r.final];
  steps.forEach((s, i) => { if (i) assert.equal(s.decision.t - steps[i - 1].decision.t, 14); });
  for (const s of steps) for (const b of s.outcome.boards) {
    const demand = new Set(Object.values(b.results).map(x => x.demandBytes));
    assert.equal(demand.size, 1);
    for (const [name, x] of Object.entries(b.results)) {
      assert.ok(x.servedBytes <= b.results.hindsight.servedBytes, name);      // one feasible set: whole HNT within the budget
      assert.ok(x.scheduled <= 100 && x.paid <= x.scheduled + 1e-9 && x.servedBytes >= b.results.none.servedBytes);
    }
    assert.equal(b.results.equal.scheduled, 100);
    assert.equal(b.results['flex+topup'].scheduled, 100);
  }
});

test('missing source days skip the decision or the scoring, and are counted', () => {
  const gap = 45, panel = W.loadPanel(flat(30, 100, () => undefined, d => d !== gap));
  const r = W.walk(panel, {...SMALL, finalWindows: 1});
  const states = r.development.map(s => [s.decision.t, s.decision.skipped ? 'skipped' : s.outcome.state]);
  assert.deepEqual(states, [[28, 'scored'], [42, 'unscoreable'], [56, 'skipped'], [70, 'scored']]);
  const c = r.summary.development.counts;
  assert.equal(c.scored, 2); assert.equal(c.skipped.length, 1); assert.equal(c.unscoreable.length, 1);
  assert.match(c.skipped[0].why, /no verified source/);
  // A week containing the gap is never used as a scenario.
  const later = W.decide(panel, 70, SMALL);
  assert.ok(later.boards.every(b => !b.features.weeks.includes(3)));     // days 42-48 hold the gap
  assert.ok(later.boards.every(b => b.features.weeks.includes(2)));
});

test('no traffic, a price of zero and too few sites are all handled without a crash', () => {
  // Traffic in the history, none afterwards: every share is 0, not NaN.
  const dry = W.loadPanel(flat(22, 56, (i, d) => d >= 28 ? {v: 0} : undefined));
  const d = W.decide(dry, 28, SMALL), o = W.score(dry, d, SMALL);
  for (const b of o.boards) for (const x of Object.values(b.results)) { assert.equal(x.share, 0); assert.equal(x.servedBytes, 0); assert.ok(Number.isFinite(x.paid)); }
  // A whole panel of zeros has nobody eligible.
  assert.match(W.decide(W.loadPanel(flat(22, 56, () => ({v: 0}))), 28, SMALL).skipped, /Fewer than 20 eligible/);
  assert.match(W.decide(W.loadPanel(flat(5, 56)), 28, SMALL).skipped, /Fewer than 20 eligible/);
  // 2026-12-30, second review: the message now names the whole lookback a decision needs, not only the newest 14 days.
  assert.match(W.decide(W.loadPanel(flat(22, 56)), 7, SMALL).skipped, /Fewer than \d+ days of history/);
  // At a price of zero a grant buys nothing: every policy lands on the no-grant result.
  const panel = smallPanel(), free = {...SMALL, price: 0}, t = W.schedule(panel, free).development[0];
  for (const b of W.score(panel, W.decide(panel, t, free), free).boards)
    for (const x of Object.values(b.results)) { assert.equal(x.servedBytes, b.results.none.servedBytes); assert.equal(x.live, b.results.none.live); }
  const s = W.summarize([{decision: W.decide(dry, 28, SMALL), outcome: o}], SMALL);
  assert.equal(s.policies.flex.vsEqualPoints.mean, 0);
  assert.equal(s.policies.flex.interval95, null);                         // one period: no range is claimed
});

test('a policy that throws is recorded as a failed run and the rest carry on', () => {
  const panel = smallPanel(), cfg = {...SMALL, extra: {broken: () => { throw Error('boom'); }, greedy: c => c.ids.map(() => 100)}};
  const t = W.schedule(panel, cfg).development[0], d = W.decide(panel, t, cfg), o = W.score(panel, d, cfg);
  assert.equal(d.boards[0].failed.broken, 'boom');
  assert.match(d.boards[0].failed.greedy, /within the budget/);
  assert.ok(d.boards[0].plans.flex && !d.boards[0].plans.broken);
  assert.deepEqual(o.boards[0].failed.sort(), ['broken', 'greedy']);
  assert.equal(W.summarize([{decision: d, outcome: o}], cfg).counts.failedPolicyRuns, 2 * d.boards.length);
});

test('the summary is paired, period by period', () => {
  const cell = (served, live = 10, scheduled = 100) => ({servedBytes: served * 1e9, demandBytes: 100e9, share: served, live, scheduled, paid: scheduled, closures: 20 - live, firstMorning: 0});
  const period = (from, boards) => ({decision: {asOfDay: from, unseen: {late: 1, stale: 0}}, outcome: {state: 'scored', from, boards: boards.map(([none, equal, flex, hind]) => (
    {missing: 2, failed: [], results: {none: cell(none, 0, 0), equal: cell(equal), flex: cell(flex, 12, 80), hindsight: cell(hind, 15, 90)}}))}});
  const steps = [period('a', [[10, 50, 60, 70], [20, 60, 50, 80]]), period('b', [[10, 40, 46, 60]]),
    {decision: {asOfDay: 'c', skipped: 'no source'}, outcome: {state: 'skipped'}}];
  const s = W.summarize(steps, SMALL), f = s.policies.flex;
  assert.deepEqual(s.counts.skipped, [{asOfDay: 'c', why: 'no source'}]);
  assert.equal(s.counts.boards, 3); assert.equal(s.counts.missingSiteDays, 6); assert.equal(s.counts.lateReportsHidden, 2);
  assert.deepEqual(f.periods.map(p => p.vsEqualPoints), [0, 6]);     // period a: (+10 and -10) / 2
  assert.equal(f.vsEqualPoints.mean, 3);
  assert.equal(f.periodsAhead, 1); assert.equal(f.periodsBehind, 0);
  assert.equal(f.boardsAhead, 2); assert.equal(f.boardsBehind, 1);
  assert.deepEqual(f.worstPeriod, {from: 'a', vsEqualPoints: 0});
  assert.equal(f.regretPoints, (20 + 14) / 2);
  near(f.gbPerPaidHnt, (50 + 30 + 36) / (3 * 80), 1e-12);            // extra GB over no grants, per HNT paid
  assert.ok(f.interval95[0] >= 0 && f.interval95[1] <= 6);
  assert.equal(s.policies.equal.vsEqualPoints.mean, 0);
});

// ------------------------------------------------------------ the report and packaging

test('the report repeats exactly, labels fixtures as simulated and carries no site rows', () => {
  const opt = Run.args(['walkforward', '--date', '2026-12-29', '--boards', '2', '--no-write']);
  const a = Run.build(opt), text = JSON.stringify(a);
  assert.deepEqual(Run.build(opt), a);
  assert.equal(a.walkforward.measured, false);
  assert.equal(a.walkforward.runs.length, Run.FIXTURE_SEEDS.length);
  assert.ok(!/"f\d{4}"/.test(text) && !/"ids"/.test(text) && !/"grants"/.test(text));
  for (const run of a.walkforward.runs) {
    assert.equal(run.finalOpened, false);
    assert.equal(run.summary.final, null);
    assert.ok(run.final.every(s => s.scored === 'held back' && /^[0-9a-f]{64}$/.test(s.decisionHash)));
    assert.deepEqual(run.leakCheck.leaks, []);
    assert.equal(run.provenance.generator, Fixtures.GENERATOR);
  }
  const md = Run.markdown(a);
  assert.match(md, /\*\*SIMULATED\.\*\*/);
  assert.doesNotMatch(md, /MEASURED/);
  assert.equal(a.model.version, L.VERSION);
  assert.match(a.model.files['dist/rounds.json'], /^[0-9a-f]{64}$/);
  assert.throws(() => Run.args(['--date', 'today']), /YYYY-MM-DD/);
  assert.throws(() => Run.args(['--publish']), /Unknown option/);
});

test('the research folder stays out of the shipped app', () => {
  const dist = path.join(__dirname, '..', 'dist');
  for (const file of fs.readdirSync(dist).filter(f => /\.(js|html|css)$/.test(f)))
    assert.doesNotMatch(fs.readFileSync(path.join(dist, file), 'utf8'), /research\/|walkforward|diagnostic\.js|fixtures\.js/, file);
  const research = path.join(__dirname, '..', 'research');
  for (const file of fs.readdirSync(research).filter(f => f.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(research, file), 'utf8');
    // One named exception, added 2026-12-31: rehearsal.js has to start the Python decoder, so it may load
    // child_process. It still may not reach the network, and tests/custody.test.js holds it to two programs,
    // no shell, and a temporary copy of the project. No other research file may start a program.
    const mayStartPrograms = file === 'rehearsal.js';
    assert.doesNotMatch(text, mayStartPrograms ? /https?:\/\/|require\('node:(http|https|net|dgram|tls)'\)|fetch\(/ : /https?:\/\/|require\('node:(http|https|net|dgram|tls|child_process)'\)|fetch\(/, file + ' must stay offline');
    assert.doesNotMatch(text, /writeFileSync\([^)]*dist/, file + ' must not write into dist');
    assert.doesNotMatch(text, /Signal-Next|Signal-Solver/, file);
  }
});
