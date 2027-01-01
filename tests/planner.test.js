const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../dist/engine.js');
const F = require('../dist/funding.js');
const P = require('../dist/planner.js');
const data = require('../dist/rounds.json');

const D = F.defaults;
const raw = n => data.rounds.find(r => r.name === n).sites;
const board = n => P.visible(raw(n));
const at = (sites, name) => sites.findIndex(s => s.name === name);
const named = (table, grants) => Object.fromEntries(table.map((t, i) => [t.name, grants[i]]).filter(([, g]) => g));
const share = run => P.shareText(run.servedBytes, run.demandBytes);
// Feed a plan back through the production ledger, not the lookup table.
const replay = (sites, grants, set) => S.replay(sites, grants.map(g => g * 1e8), set.cost, set.price, set.cut);
const gb = n => Math.round(n * 1e9);

// Small made-up boards. IDs are deliberately out of row order.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function toyBoard(seed, n) {
  const r = rng(seed), ids = ['S-3', 'S-1', 'S-4', 'S-2', 'S-5'];
  return Array.from({length: n}, (_, i) => {
    const kind = Math.floor(r() * 4);
    const bytes = Array.from({length: 14}, (_, d) =>
      kind === 0 ? 0                                             // never any traffic
      : kind === 1 ? (d > 9 ? gb(20 + 60 * r()) : gb(2 * r()))     // quiet, then a late spike
      : kind === 2 ? gb(8 + 10 * r())                            // steady, near break-even
      : (r() < 0.4 ? gb(40 * r()) : 0));                         // patchy
    return {id: ids[i], name: 'Toy' + ids[i].slice(2), bytes};
  });
}
// Every whole-HNT plan that schedules `budget` or less, unspent HNT included.
function* everyPlan(n, budget, prefix = []) {
  if (prefix.length === n) { yield prefix; return; }
  for (let g = 0; g <= budget; g++) yield* everyPlan(n, budget - g, [...prefix, g]);
}
// The documented order: most bytes, least HNT, most sites online, then the
// plan giving the highest site ID the least, then the next highest, and so on.
function bruteForce(sites, table, budget, minimum) {
  const order = table.map((t, i) => i).sort((a, b) => table[a].id < table[b].id ? -1 : 1).reverse();
  let best = null, count = 0, maxLive = 0;
  for (const grants of everyPlan(table.length, budget)) {
    count++;
    const run = P.evaluate(table, grants);
    maxLive = Math.max(maxLive, run.live);
    if (run.live < minimum) continue;
    const c = {grants, bytes: run.servedBytes, spent: run.scheduled, live: run.live};
    const wins = !best || c.bytes > best.bytes || (c.bytes === best.bytes && (c.spent < best.spent || (c.spent === best.spent && (c.live > best.live ||
      (c.live === best.live && (() => { for (const i of order) if (c.grants[i] !== best.grants[i]) return c.grants[i] < best.grants[i]; return false; })())))));
    if (wins) best = c;
  }
  return {best, count, maxLive};
}

// ---------------------------------------------------------------- one engine

test('a fixed rule and a hand-made plan are scored by the same replay', () => {
  for (const r of data.rounds) for (const set of [D, {cost: 1.25, price: 1.75, cut: true}]) {
    const equal = S.simulate(r.sites, 'equal', set.cost, set.price, set.cut);
    const byHand = S.replay(r.sites, r.sites.map(() => 5e8), set.cost, set.price, set.cut);
    assert.deepEqual(byHand, equal);
    const c = S.compare(r.sites, 'equal', set.cost, set.price, set.cut);
    assert.deepEqual(S.versus(byHand, S.replay(r.sites, r.sites.map(() => 0), set.cost, set.price, set.cut)), c);
  }
  assert.throws(() => S.replay(raw('Open field'), [1, 2], 1.25, 2, false), /One whole grant per site/);
  assert.throws(() => S.replay(raw('Open field'), raw('Open field').map(() => 0.5), 1.25, 2, false), /One whole grant per site/);
});

test('the payoff table is the production ledger, cell by cell', () => {
  for (const set of [D, {cost: 2, price: 0.75, cut: true}]) {
    const sites = board('Heavy hitters'), table = P.payoffs(sites, set);
    sites.forEach((s, i) => { for (const g of [0, 1, 6, 7, 20, 100]) {
      const r = S.runSite(s.bytes, g * 1e8, set.cost, set.price, set.cut), o = table[i].at[g];
      assert.deepEqual(o, {served: r.served, days: r.days, alive: r.closed === null ? 1 : 0, paidDays: r.paidDays});
    } });
    assert.equal(table[0].at.length, 101);
  }
  assert.throws(() => P.payoffs(board('Open field'), {cost: 1.25, price: -1, cut: false}), /Check price/);
});

// ---------------------------------------------------------------- the optimizer

test('the main default replay on all six boards', () => {
  const want = {
    'Open field': ['86.89%', '97.91%', '>99.99%', 94, 19],
    'Middle mile': ['49.92%', '81.77%', '94.12%', 100, 13],
    'Heavy hitters': ['100%', '97.57%', '100%', 13, 20],
    'Underdogs': ['51.85%', '62.11%', '91.64%', 100, 16],
    'Close call': ['53.96%', '100%', '100%', 96, 20],
    'Photo finish': ['65.73%', '100%', '100%', 64, 20],
  };
  assert.equal(data.rounds.length, 6);
  let equalWins = 0;
  for (const r of data.rounds) {
    const sites = P.visible(r.sites), table = P.payoffs(sites, D), best = P.solve(table, 100).plan(0);
    const five = P.evaluate(table, P.fivePlan(table, 100, P.bestFive(table, 100))), equal = P.evaluate(table, P.equalPlan(table, 100));
    const flex = P.evaluate(table, best.grants);
    assert.deepEqual([share(five), share(equal), share(flex), best.spent, best.live], want[r.name], r.name);
    assert.deepEqual(P.bestFive(table, 100), F.bestFive(r.sites, F.gains(r.sites, D)), 'same best five as the fixed challenge');
    // The recovered plan, replayed through the cash ledger, gives the solver's own totals.
    const real = replay(sites, best.grants, D);
    assert.equal(real.servedBytes, best.bytes);
    assert.equal(real.live, best.live);
    assert.equal(real.scheduled, best.spent);
    assert.ok(Math.abs(real.paid - flex.paid) < 1e-9);
    assert.ok(flex.servedBytes >= five.servedBytes && flex.servedBytes >= equal.servedBytes);
    if (equal.servedBytes > five.servedBytes) equalWins++;
  }
  assert.equal(equalWins, 5, 'equal shares beat the best five on five boards at $2');
  // Open field is not 100%: exactly 8,154 bytes are missed.
  const open = P.payoffs(board('Open field'), D), run = P.evaluate(open, P.solve(open, 100).plan(0).grants);
  assert.equal(run.missedBytes, 8154);
  assert.equal((run.share).toFixed(2), '100.00', 'a plain two-decimal share would hide the shortfall');
  // At $0.50 the picture flips on every board.
  const cheap = {...D, price: 0.5};
  for (const r of data.rounds) {
    const table = P.payoffs(P.visible(r.sites), cheap);
    assert.ok(P.evaluate(table, P.fivePlan(table, 100, P.bestFive(table, 100))).servedBytes > P.evaluate(table, P.equalPlan(table, 100)).servedBytes, r.name);
  }
});

test('the solver matches exhaustive search, including unspent budgets and every tie rule', () => {
  let cases = 0, unspent = 0, infeasible = 0, survivalOnly = 0, plans = 0;
  for (let seed = 1; seed <= 36; seed++) {
    const n = 3 + seed % 2, sites = toyBoard(seed, n);
    for (const set of [D, {cost: 1.25, price: 1.75, cut: false}, {cost: 1.25, price: 2, cut: true}, {cost: 2.5, price: 0.5, cut: false}, {cost: 1.25, price: 0, cut: false}]) {
      const table = P.payoffs(sites, set);
      for (const budget of n === 3 ? [0, 5, 12] : [0, 9]) {
        const solution = P.solve(table, budget);
        for (let m = 0; m <= n; m++) {
          const got = solution.plan(m), want = bruteForce(sites, table, budget, m);
          plans = want.count; cases++;
          if (!want.best) {
            assert.deepEqual(got, {feasible: false, minimum: m, maxLive: want.maxLive});
            infeasible++;
            continue;
          }
          assert.equal(got.feasible, true);
          assert.deepEqual({grants: got.grants, bytes: got.bytes, spent: got.spent, live: got.live}, want.best,
            'seed ' + seed + ' budget ' + budget + ' min ' + m + ' ' + JSON.stringify(set));
          assert.ok(got.spent <= budget);
          const real = replay(sites, got.grants, set);
          assert.equal(real.servedBytes, got.bytes);
          assert.equal(real.live, got.live);
          if (got.spent < budget) unspent++;
          if (m && got.bytes === solution.plan(0).bytes && got.spent > solution.plan(0).spent) survivalOnly++;
        }
      }
    }
  }
  assert.ok(cases > 1500 && unspent > 200 && infeasible > 50 && survivalOnly > 20, JSON.stringify({cases, unspent, infeasible, survivalOnly, plans}));
});

test('a grant that buys survival but no traffic is kept for the constraint and skipped without it', () => {
  // No traffic at all: $5 covers four mornings at $1.25.
  const sites = [{id: 'Z-1', name: 'Quiet', bytes: Array(14).fill(0)}, {id: 'Z-2', name: 'Busy', bytes: Array(14).fill(gb(20))}];
  const table = P.payoffs(sites, D);
  assert.equal(table[0].at[0].days, 4);
  assert.equal(table[0].at[6].alive, 0);
  assert.deepEqual([table[0].at[7].days, table[0].at[7].alive], [14, 1]);
  assert.deepEqual(P.options(table[0], 20).map(o => o.g), [0, 7], 'zero, and the first grant that keeps it online');
  const solution = P.solve(table, 20);
  assert.deepEqual(solution.plan(0).grants, [0, 0], 'more funding buys no bytes, so none is scheduled');
  assert.equal(solution.plan(1).spent, 0, 'Busy is online by itself');
  assert.deepEqual(solution.plan(2).grants, [7, 0], 'the survival grant is allowed once the target needs it');
  assert.equal(solution.plan(2).bytes, solution.plan(0).bytes);
  assert.equal(P.solve(table, 6).plan(2).feasible, false);
  assert.equal(P.solve(table, 6).plan(2).maxLive, 1);
});

test('price zero, zero demand, empty and full budgets', () => {
  for (const r of data.rounds) {
    const table = P.payoffs(P.visible(r.sites), {...D, price: 0}), best = P.solve(table, 100).plan(0);
    assert.equal(best.spent, 0, 'no plan changes service, so the tie-break spends nothing');
    const run = P.evaluate(table, P.equalPlan(table, 100));
    assert.equal(run.extraBytes, 0);
    assert.ok(Number.isFinite(run.share) && Number.isFinite(run.paid));
    assert.deepEqual(P.solve(P.payoffs(P.visible(r.sites), D), 0).plan(0).grants, Array(20).fill(0));
  }
  // A board with no traffic anywhere.
  const dead = Array.from({length: 4}, (_, i) => ({id: 'D-' + i, name: 'Dead' + i, bytes: Array(14).fill(0)}));
  const table = P.payoffs(dead, D), solution = P.solve(table, 20), run = P.evaluate(table, solution.plan(0).grants);
  assert.equal(P.shareText(run.servedBytes, run.demandBytes), 'No traffic recorded');
  assert.equal(run.share, 0);
  assert.equal(solution.plan(0).spent, 0);
  assert.deepEqual(solution.plan(2).grants, [7, 7, 0, 0], 'lowest IDs first when nothing else separates them');
  assert.equal(solution.plan(3).feasible, false);
  assert.equal(solution.maxLive, 2);
  const curve = P.tradeoffs(table, solution);
  assert.deepEqual(curve.map(c => c.feasible), [true, true, true, false, false]);
  assert.ok(curve.every(c => !c.feasible || (c.lostPoints === 0 && c.share === 0)));
});

test('row order, repeated runs and the display sort never change the answer', () => {
  for (const name of ['Middle mile', 'Underdogs']) {
    const sites = board(name), table = P.payoffs(sites, D), first = P.solve(table, 100);
    const shuffled = sites.slice().reverse().sort((a, b) => a.name.localeCompare(b.name)), t2 = P.payoffs(shuffled, D), again = P.solve(t2, 100);
    for (const m of [0, 15, 17]) {
      const a = first.plan(m), b = again.plan(m);
      assert.equal(a.feasible, b.feasible);
      assert.equal(a.feasible, m <= first.maxLive);
      if (a.feasible) assert.deepEqual(Object.fromEntries(table.map((t, i) => [t.id, a.grants[i]])), Object.fromEntries(t2.map((t, i) => [t.id, b.grants[i]])));
      assert.deepEqual(P.solve(P.payoffs(sites, D), 100).plan(m), a, 'same input, same output');
    }
  }
});

test('equal traffic and equal HNT: the plan that keeps more sites online wins', () => {
  // One HNT buys 6 GB at either site. At Early it only delays closing. At Late it carries the site to day 14.
  const day = (d, v) => Array.from({length: 14}, (_, i) => i === d ? gb(v) : 0);
  const early = day(0, 6).map((v, i) => i === 4 ? gb(6) : v), late = day(0, 100).map((v, i) => i === 12 ? gb(6) : v);
  const sites = [{id: 'T-1', name: 'Early', bytes: early}, {id: 'T-2', name: 'Late', bytes: late}], table = P.payoffs(sites, D);
  assert.deepEqual([table[0].at[1].served - table[0].at[0].served, table[0].at[1].alive], [gb(6), 0]);
  assert.deepEqual([table[1].at[1].served - table[1].at[0].served, table[1].at[1].alive], [gb(6), 1]);
  const best = P.solve(table, 1).plan(0);
  assert.deepEqual([best.grants, best.live], [[0, 1], 1], 'ID order alone would have picked Early');
  assert.deepEqual(best, {feasible: true, minimum: 0, ...bruteForce(sites, table, 1, 0).best, maxLive: 1});
});

// ---------------------------------------------------------------- walkthrough A

test('A · Heavy hitters: the 13 HNT plan, the price shock and one more HNT for Neon', () => {
  const sites = board('Heavy hitters'), table = P.payoffs(sites, D), best = P.solve(table, 100).plan(0);
  assert.deepEqual(named(table, best.grants), {Fern: 1, Grove: 3, Neon: 6, Kestrel: 2, Sage: 1});
  const run = P.evaluate(table, best.grants);
  assert.deepEqual([run.scheduled, run.live, run.missedBytes, share(run)], [13, 20, 0, '100%']);
  assert.deepEqual(P.ledgerTotals(run, 100), {budget: 100, scheduled: 13, left: 87, paid: 13, unpaid: 0, ok: true});

  // Only the price changes. The same 13 HNT stay scheduled.
  const shock = {...D, price: 1.75}, t2 = P.payoffs(sites, shock), hit = P.evaluate(t2, best.grants), neon = at(sites, 'Neon');
  assert.equal(hit.scheduled, 13);
  assert.equal(share(hit), '97.59%');
  assert.equal(hit.live, 19);
  assert.equal(hit.missedBytes, 92530690343);
  const look = P.inspect(sites[neon], 6, shock);
  assert.equal(look.fail.day, 12);
  assert.equal(look.fail.ready.toFixed(2), '0.98');
  assert.equal(look.fail.short.toFixed(2), '0.27');
  assert.equal(look.fail.missedBytes, 92530690343);
  assert.equal(P.liquidity('Neon', look, shock),
    'On the morning of day 12 Neon held $0.98 after its $0.75 installment, $0.27 short of the $1.25 daily cost. It closed and missed 92.53 GB.');
  // Paid and unpaid: Neon was paid 12 of 14 installments of its 6 HNT.
  const money = P.ledgerTotals(hit, 100);
  assert.ok(money.ok);
  assert.equal(money.paid.toFixed(4), (13 - 6 * 2 / 14).toFixed(4));
  assert.equal(money.unpaid.toFixed(4), (6 * 2 / 14).toFixed(4));
  assert.equal(hit.rows[neon].paid.toFixed(4), (6 * 12 / 14).toFixed(4));

  // One more HNT for Neon, replayed from day one.
  const plan = {v: 1, budget: 100, scenario: shock, minimum: 0, grants: P.fromVector(t2, best.grants), undo: []};
  const m = P.marginal(t2, best.grants, neon, 100);
  assert.deepEqual(m.plus, {grant: 7, bytes: 92530690343, days: 3, alive: 1, hypothetical: false});
  assert.equal(m.threshold.grant, 7);
  const edit = P.setGrant(plan, t2, sites[neon].id, 7), next = P.commit(plan, edit.plan, 'Neon 6 → 7');
  const after = P.vector(next, t2), fixed = P.evaluate(t2, after);
  assert.deepEqual(P.changes(t2, best.grants, after), [{id: sites[neon].id, name: 'Neon', from: 6, to: 7}]);
  assert.deepEqual([fixed.scheduled, 100 - fixed.scheduled, fixed.live, fixed.missedBytes], [14, 86, 20, 0]);
  const look7 = P.inspect(sites[neon], 7, shock);
  assert.equal(look7.closed, false);
  assert.equal(look7.row.ledger[11].ready.toFixed(2), '2.48');
  // The extra token arrives from day one. It is never injected after a closure.
  assert.equal(look7.row.ledger[0].grant.toFixed(4), (7 * 1.75 / 14).toFixed(4));
  assert.ok(look.row.ledger.every((l, d) => d > 11 || Math.abs(look7.row.ledger[d].grant - l.grant - 1.75 / 14) < 1e-12));
  // Undo brings the shortfall back.
  const back = P.undo(next);
  assert.equal(back.label, 'Neon 6 → 7');
  assert.deepEqual(P.vector(back.plan, t2), best.grants);
  assert.equal(P.evaluate(t2, P.vector(back.plan, t2)).missedBytes, 92530690343);
  assert.equal(P.undo(back.plan), null);
});

// ---------------------------------------------------------------- walkthrough B

test('B · Middle mile: first among five-grant plans, behind equal shares, and the price of keeping sites online', () => {
  const sites = board('Middle mile'), full = raw('Middle mile'), table = P.payoffs(sites, D);
  const five = P.bestFive(table, 100), fixed = P.evaluate(table, P.fivePlan(table, 100, five)), equal = P.evaluate(table, P.equalPlan(table, 100));
  assert.equal(F.rank(full, F.gains(full, D), five).rank, 1);
  assert.equal(share(fixed), '49.92%');
  assert.equal(share(equal), '81.77%');
  const g = P.gap(fixed.servedBytes, equal.servedBytes);
  assert.equal(g.word, 'behind');
  assert.equal(g.text, '134.84 GB behind');

  const solution = P.solve(table, 100), curve = P.tradeoffs(table, solution);
  assert.deepEqual(curve.filter(c => c.minimum >= 13 && c.feasible).map(c => [c.minimum, c.share.toFixed(2), c.live]),
    [[13, '94.12', 13], [14, '94.07', 14], [15, '93.60', 15], [16, '93.40', 16], [17, '93.08', 17]]);
  for (let m = 0; m <= 13; m++) assert.deepEqual(solution.plan(m).grants, solution.plan(0).grants, 'a target the optimum already meets changes nothing');
  // The gap is taken on bytes, before either percentage is rounded.
  assert.equal(curve[17].lostPoints.toFixed(2), '1.05');
  assert.equal((curve[17].lostBytes / 1e9).toFixed(2), '4.44');
  assert.notEqual((Number(curve[13].share.toFixed(2)) - Number(curve[17].share.toFixed(2))).toFixed(2), '1.05', 'rounded shares would give 1.04');
  for (const m of [18, 19, 20]) assert.deepEqual(curve[m], {minimum: m, feasible: false, maxLive: 17, frontier: false}, 'not clamped down to 17');
  assert.deepEqual(curve.filter(c => c.frontier).map(c => c.minimum), [13, 14, 15, 16, 17]);
  // Applying the 17-site plan: the ledger agrees with the preview.
  const p17 = solution.plan(17), real = replay(sites, p17.grants, D);
  assert.deepEqual([real.live, real.servedBytes, real.scheduled], [17, p17.bytes, 100]);
  assert.equal(P.evaluate(table, p17.grants).paid.toFixed(2), '99.43');
});

// ---------------------------------------------------------------- edge cases

test('Heavy hitters with 5 HNT each: scheduled, paid and unpaid with and without the day-seven cutoff', () => {
  const sites = board('Heavy hitters'), neon = at(sites, 'Neon');
  for (const [cut, pct, paid, days] of [[false, '97.57387', 98.92857, 10], [true, '97.53822', 50, 8]]) {
    const set = {...D, cut}, table = P.payoffs(sites, set), run = P.evaluate(table, P.equalPlan(table, 100));
    assert.equal(run.share.toFixed(5), pct);
    assert.equal(run.paid.toFixed(5), paid.toFixed(5));
    assert.equal(run.rows[neon].days, days);
    const money = P.ledgerTotals(run, 100);
    assert.deepEqual([money.scheduled, money.left, money.ok], [100, 0, true]);
    assert.ok(Math.abs(money.paid + money.unpaid - 100) < 1e-9);
    // The table agrees with the full replay, site by site.
    const real = replay(sites, P.equalPlan(table, 100), set);
    assert.equal(real.servedBytes, run.servedBytes);
    assert.ok(Math.abs(real.paid - run.paid) < 1e-9);
    // With the cutoff, mornings 8 to 14 pay nothing and installments are not doubled.
    const ledger = P.inspect(sites[neon], 5, set).row.ledger;
    assert.ok(ledger.every(l => Math.abs(l.grant - (cut && l.day >= 7 ? 0 : 5 * 2 / 14)) < 1e-12));
  }
});

test('the optimizer respects the day-seven cutoff', () => {
  const sites = board('Heavy hitters'), set = {...D, cut: true}, table = P.payoffs(sites, set), best = P.solve(table, 100).plan(0);
  const run = P.evaluate(table, best.grants), real = replay(sites, best.grants, set);
  assert.equal(real.servedBytes, best.bytes);
  assert.equal(run.missedBytes, 0);
  assert.ok(best.spent > 13, 'only half of each grant arrives, so the same service needs more scheduled');
  assert.ok(Math.abs(run.paid - best.spent / 2) < 1e-9, 'every site stays open, so exactly seven of fourteen installments are paid');
  // Removing any one HNT from the plan loses traffic or was never needed.
  best.grants.forEach((g, i) => { if (g) assert.ok(table[i].at[g - 1].served < table[i].at[g].served || table[i].at[g - 1].alive < table[i].at[g].alive); });
});

test('one more token: a zero gain now can hide a larger gain at the next threshold', () => {
  const sites = board('Heavy hitters'), table = P.payoffs(sites, D), neon = at(sites, 'Neon');
  const empty = table.map(() => 0), m = P.marginal(table, empty, neon, 100);
  assert.equal(m.plus.bytes, 0, 'one HNT is not enough to reach the spike');
  assert.ok(m.threshold.grant > 1 && m.threshold.bytes > 0);
  assert.equal(m.minus, null);
  for (let g = 1; g < m.threshold.grant; g++) assert.equal(table[neon].at[g].served, table[neon].at[0].served);
  // At a full budget the increase is hypothetical until a token is freed.
  const fullPlan = P.equalPlan(table, 100), f = P.marginal(table, fullPlan, neon, 100);
  assert.equal(f.left, 0);
  assert.equal(f.plus.hypothetical, true);
  assert.deepEqual([f.threshold.grant, f.threshold.affordable, f.threshold.free], [6, false, 1]);
  assert.equal(f.minus.grant, 4);
  assert.ok(f.minus.bytes <= 0);
  // A site already serving everything has no threshold to report.
  const aster = at(sites, 'Aster');
  assert.equal(P.marginal(table, empty, aster, 100).threshold, null);
  // The threshold search stops at the budget.
  const cheap = P.payoffs(sites, {...D, price: 0.25}), far = P.marginal(cheap, empty, neon, 100).threshold.grant;
  assert.ok(far > 2);
  assert.equal(P.marginal(cheap, empty, neon, far - 1).threshold, null);
});

test('fractional rules are replayed as scheduled and an idle cap is named as such', () => {
  const mid = board('Middle mile'), open = board('Open field');
  const w = P.fractional(mid, 'weighted', 100, D), c = P.fractional(mid, 'capped', 100, D);
  assert.equal(P.sameBones(w.bones, c.bones), true, 'no site reaches 15 HNT, so the cap does nothing');
  assert.equal(P.sameBones(P.fractional(open, 'weighted', 100, D).bones, P.fractional(open, 'capped', 100, D).bones), false);
  const same = S.compare(raw('Middle mile'), 'weighted', D.cost, D.price, D.cut), pickOut = c => [c.funded.servedBytes, c.funded.live, c.funded.paid, c.funded.scheduled, c.extraBytes];
  assert.deepEqual(pickOut(w.c), pickOut(same), 'the same numbers as the existing By traffic rule');
  assert.ok(w.bones.some(b => b % 1e8), 'these grants are not whole HNT');
  assert.equal(S.sum(P.fractional(mid, 'weighted', 40, D).bones), 40e8);
});

// ---------------------------------------------------------------- editing

test('grant boxes accept whole numbers and refuse everything else without changing the plan', () => {
  for (const bad of ['', ' ', '1.5', '-1', 'abc', '1e2', '٣', 'NaN', 'Infinity', '12345', '+4', '0x10']) assert.equal(P.parseAmount(bad).ok, false, JSON.stringify(bad));
  assert.deepEqual(P.parseAmount(' 07 '), {ok: true, value: 7});
  assert.deepEqual(P.parseAmount('0'), {ok: true, value: 0});
  const sites = board('Heavy hitters'), table = P.payoffs(sites, D), ids = ['Aspen', 'Ruby', 'Fern', 'Vesper', 'Zinnia'].map(n => sites[at(sites, n)].id);
  const plan = P.fresh(table, ids, D), neon = sites[at(sites, 'Neon')].id, before = JSON.stringify(plan);
  assert.deepEqual(P.vector(plan, table).filter(Boolean), [20, 20, 20, 20, 20]);
  for (const bad of [1.5, -1, NaN, Infinity, '3', null]) assert.equal(P.setGrant(plan, table, neon, bad).ok, false);
  const over = P.setGrant(plan, table, neon, 1);
  assert.equal(over.ok, false);
  assert.equal(over.error, '1 HNT for Neon would schedule 101 of 100 HNT. It can take at most 0.');
  assert.equal(P.setGrant(plan, table, 'nobody', 1).ok, false);
  assert.equal(JSON.stringify(plan), before, 'refused edits leave the plan as it was');
  // Lowering Aspen frees room for Neon.
  const a = P.setGrant(plan, table, ids[0], 14), b = P.setGrant(a.plan, table, neon, 6);
  assert.deepEqual([P.total(a.plan), b.ok, P.total(b.plan)], [94, true, 100]);
  assert.equal(P.setGrant(b.plan, table, ids[0], 0).plan.grants[ids[0]], undefined, 'a zero grant is not stored');
});

test('a smaller budget never rescales the plan', () => {
  const sites = board('Photo finish'), table = P.payoffs(sites, D), plan = P.fresh(table, sites.slice(0, 5).map(s => s.id), D);
  const no = P.setBudget(plan, 40);
  assert.deepEqual([no.ok, no.over], [false, 60]);
  assert.equal(no.error, 'This plan schedules 100 HNT. Remove 60 HNT to fit a 40 HNT budget.');
  assert.equal(P.setBudget(plan, 50).ok, false, 'only budgets where equal and five-site grants are whole');
  assert.equal(plan.budget, 100);
  const lean = {...plan, grants: {[sites[0].id]: 8, [sites[7].id]: 30}};
  const yes = P.setBudget(lean, 40);
  assert.deepEqual([yes.ok, yes.plan.budget, yes.plan.grants], [true, 40, lean.grants]);
  for (const b of P.BUDGETS) { assert.equal(S.sum(P.equalPlan(table, b)), b); assert.equal(S.sum(P.fivePlan(table, b, sites.slice(0, 5).map(s => s.id))), b); }
  assert.throws(() => P.equalPlan(table, 30), /does not split/);
});

test('undo restores grants, budget and assumptions, one step per action', () => {
  const sites = board('Close call'), table = P.payoffs(sites, D), start = P.fresh(table, sites.slice(0, 5).map(s => s.id), D);
  const equal = P.commit(start, {...start, grants: P.fromVector(table, P.equalPlan(table, 100))}, 'Split equally');
  assert.equal(equal.undo.length, 1, 'twenty changed grants, one undo step');
  const priced = P.commit(equal, {...equal, scenario: {...D, price: 0.5, cut: true}}, 'Assumptions');
  const small = P.commit(priced, {...priced, budget: 20, grants: {}}, 'New 20 HNT plan');
  let back = P.undo(small);
  assert.deepEqual([back.plan.budget, P.total(back.plan), back.plan.scenario.price, back.label], [100, 100, 0.5, 'New 20 HNT plan']);
  back = P.undo(back.plan);
  assert.deepEqual([back.plan.scenario, back.label], [{...D}, 'Assumptions']);
  back = P.undo(back.plan);
  assert.deepEqual(back.plan.grants, start.grants);
  assert.equal(P.undo(back.plan), null);
  // The stack is bounded.
  let p = start;
  for (let i = 0; i < 60; i++) p = P.commit(p, p, 'step ' + i);
  assert.equal(p.undo.length, P.UNDO_LIMIT);
  assert.equal(p.undo.at(-1).label, 'step 59');
});

// ---------------------------------------------------------------- saved state

test('a saved flexible plan loads only for its own dataset, board and challenge', () => {
  const full = raw('Heavy hitters'), sites = P.visible(full), table = P.payoffs(sites, D), five = sites.slice(0, 5).map(s => s.id);
  const first = F.submission(five, D), ctx = {dataset: data.version, board: {name: 'Heavy hitters', sites: full}, link: P.link(five, first)};
  let plan = P.fresh(table, five, {cost: 1.5, price: 1.75, cut: true}, 100);
  plan = P.commit(plan, P.setGrant(plan, table, five[0], 3).plan, 'Aspen 20 → 3');
  plan = {...plan, minimum: 17};
  const stored = JSON.parse(JSON.stringify(P.record(plan, ctx)));
  assert.deepEqual(Object.keys(stored).sort(), ['board', 'budget', 'dataset', 'grants', 'link', 'minimum', 'scenario', 'undo', 'v']);
  assert.deepEqual(P.restore(stored, ctx), plan);

  const broken = change => { const copy = JSON.parse(JSON.stringify(stored)); change(copy); return P.restore(copy, ctx); };
  assert.equal(broken(c => { c.v = 2; }), null, 'schema version');
  assert.equal(broken(c => { c.dataset = 'other'; }), null, 'dataset version');
  assert.equal(broken(c => { c.board = 'Middle mile'; }), null, 'board identity');
  assert.equal(broken(c => { c.link.forecast.reverse(); }), null, 'a different forecast');
  assert.equal(broken(c => { c.link.first[0] = sites[9].id; }), null, 'a different funding challenge');
  assert.equal(broken(c => { delete c.link; }), null);
  assert.equal(broken(c => { c.grants['not-a-site'] = 1; }), null, 'membership');
  assert.equal(broken(c => { c.grants[five[1]] = 2.5; }), null, 'fractions');
  assert.equal(broken(c => { c.grants[five[1]] = -2; }), null, 'negative amounts');
  assert.equal(broken(c => { c.grants[five[1]] = null; }), null, 'non-finite numbers arrive as null in JSON');
  assert.equal(broken(c => { c.grants[five[1]] = '20'; }), null, 'text is not a number');
  assert.equal(broken(c => { c.grants[sites[9].id] = 40; }), null, 'total over budget');
  assert.equal(broken(c => { c.grants = [20, 20]; }), null);
  assert.equal(broken(c => { c.budget = 50; }), null, 'unsupported budget');
  assert.equal(broken(c => { c.scenario.price = 99; }), null, 'price out of range');
  assert.equal(broken(c => { c.scenario.cut = 'yes'; }), null);
  assert.equal(broken(c => { c.minimum = 21; }), null);
  assert.equal(broken(c => { c.minimum = 1.5; }), null);
  for (const junk of [null, undefined, 'x', 7, [], {}]) assert.equal(P.restore(junk, ctx), null);
  // A damaged undo entry is dropped with everything older. The plan survives.
  const kept = broken(c => { c.undo.push({grants: {zzz: 1}, budget: 100, scenario: D, label: 'bad'}, {grants: {}, budget: 20, scenario: D, label: 'good'}); });
  assert.deepEqual(kept.undo.map(u => u.label), ['good']);
  assert.deepEqual(kept.grants, plan.grants);
  // Another board with the same sites' IDs absent cannot receive these grants.
  const other = raw('Middle mile');
  assert.equal(P.restore({...stored, board: 'Middle mile'}, {dataset: data.version, board: {name: 'Middle mile', sites: other}, link: ctx.link}), null);
  // The forecast and funding save is a different record and reads as before.
  const entry = {chosen: five, locked: true, name: 'Heavy hitters', funding: {first, last: first, attempts: 1, scenario: D}};
  assert.equal(F.restore(entry, {name: 'Heavy hitters', sites: full}).funding.first.ids.length, 5);
});

// ---------------------------------------------------------------- no leakage

test('the planner sees 14 days: scrambling days 15 to 21 changes nothing', () => {
  for (const r of data.rounds) {
    const scrambled = r.sites.map((s, i) => ({...s, bytes: s.bytes.map((v, d) => d < 14 ? v : (i * 7919 + d * 104729) % 9e10)}));
    const a = P.visible(r.sites), b = P.visible(scrambled);
    assert.deepEqual(a, b);
    assert.ok(a.every(s => s.bytes.length === 14 && Object.keys(s).join() === 'id,name,bytes'));
    for (const set of [D, {cost: 1.25, price: 1.75, cut: true}]) {
      const ta = P.payoffs(a, set), tb = P.payoffs(b, set), sa = P.solve(ta, 100), sb = P.solve(tb, 100);
      assert.deepEqual(ta, tb);
      for (const m of [0, 10, 17, 20]) assert.deepEqual(sa.plan(m), sb.plan(m));
      assert.deepEqual(P.tradeoffs(ta, sa), P.tradeoffs(tb, sb));
      assert.deepEqual(P.fractional(a, 'capped', 60, set), P.fractional(b, 'capped', 60, set));
    }
  }
  // The table refuses a full 21-day record outright.
  assert.throws(() => P.payoffs(raw('Open field'), D), /exactly 14 days/);
  assert.throws(() => P.visible([{id: 'x', name: 'x', bytes: [1, 2, 3]}]), /14 complete days/);
});

// ---------------------------------------------------------------- statements

test('shares, gaps and accounting are stated from exact bytes', () => {
  assert.equal(P.shareText(100, 100), '100%');
  assert.equal(P.shareText(999_999_999_999, 1_000_000_000_000), '>99.99%');
  assert.equal(P.shareText(999_940_000_000, 1_000_000_000_000), '99.99%');
  assert.equal(P.shareText(1, 1_000_000_000_000), '<0.01%');
  assert.equal(P.shareText(0, 50), '0.00%');
  assert.equal(P.shareText(0, 0), 'No traffic recorded');
  assert.deepEqual(P.gap(5, 5), {bytes: 0, word: 'tied with', text: 'Tied with'});
  assert.equal(P.gap(2_000_000_001, 2_000_000_000).word, 'ahead of', 'one byte is not a tie');
  assert.equal(P.gap(2_000_000_001, 2_000_000_000).text, 'less than 0.01 GB ahead of');
  assert.equal(P.gap(0, 93_330_000_000).text, '93.33 GB behind');
  // Scheduled + left = budget and paid + unpaid = scheduled, on random plans.
  const r = rng(7);
  for (const round of data.rounds) for (const set of [D, {cost: 3, price: 0.75, cut: true}]) {
    const table = P.payoffs(P.visible(round.sites), set);
    for (const budget of P.BUDGETS) {
      const grants = table.map(() => 0);
      for (let left = Math.floor(r() * (budget + 1)); left > 0; left--) grants[Math.floor(r() * 20)]++;
      const run = P.evaluate(table, grants), money = P.ledgerTotals(run, budget);
      assert.ok(money.ok, round.name);
      assert.equal(money.scheduled + money.left, budget);
      assert.ok(run.rows.every(row => row.paid >= 0 && row.unpaid >= -1e-12 && Math.abs(row.paid + row.unpaid - row.hnt) < 1e-12));
    }
  }
  assert.equal(P.ledgerTotals({scheduled: 120, paid: 120, unpaid: 0}, 100).ok, false);
});

test('the shipped app loads the planner itself and needs nothing from the reference package', () => {
  const fs = require('node:fs'), path = require('node:path'), dist = path.join(__dirname, '..', 'dist');
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const order = ['engine.js', 'funding.js', 'planner.js', 'app.js', 'fundview.js', 'planview.js', 'modes.js'].map(f => html.indexOf('src="' + f + '"'));
  assert.ok(order.every(i => i > 0), 'every script is loaded');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'in dependency order');
  for (const file of fs.readdirSync(dist).filter(f => /\.(js|html|css)$/.test(f))) {
    const text = fs.readFileSync(path.join(dist, file), 'utf8');
    assert.doesNotMatch(text, /Signal-Next|Signal-Solver|Planner\.html|standalone\.cjs|<iframe/i, file);
  }
  // The optimizer never touches the page, so it can be tested and reused without one.
  assert.doesNotMatch(fs.readFileSync(path.join(dist, 'planner.js'), 'utf8'), /document\.|localStorage|querySelector|innerHTML/);
});
