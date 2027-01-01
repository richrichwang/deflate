/* Known-demand price experiment.

   Demand is the 14 visible days of a frozen board, so nothing about demand is
   being forecast here. Only the HNT price is uncertain. A plan is chosen once,
   then replayed unchanged at every price in a scenario set. This is kept apart
   from the forward-looking demand benchmark in walkforward.js on purpose. */
'use strict';
const L = require('./lib.js');
const {S, P} = L;

// Written down before any result was computed. Equal weights inside each set.
// BASE is the price the app plans at by default.
const BASE = 2;
const SETS = Object.freeze([
  {id: 'A', label: 'Mild drop', prices: [2, 1.75]},
  {id: 'B', label: 'Larger drop', prices: [2, 1.5]},
  {id: 'C', label: 'Three steps down', prices: [2, 1.75, 1.5]},
  {id: 'D', label: 'Up or down', prices: [2.5, 2, 1.5]},
  {id: 'E', label: 'Halving', prices: [2, 1]},
]);
// `nominal` plans for $2.00 only. `lowest` plans for the lowest price in the
// set only. `average` picks one plan for the best equal-weight average.
const METHODS = ['none', 'equal', 'nominal', 'nominal+topup', 'lowest', 'average'];
const LABELS = Object.freeze({none: 'No grants', equal: 'Equal shares', nominal: 'Best plan at $2.00', 'nominal+topup': 'Best plan at $2.00, leftovers spread',
  lowest: 'Best plan at the lowest price', average: 'Best plan for the average'});

function experiment(rows, prices, budget = L.DEFAULTS.budget) {
  const sites = L.board(rows), ids = sites.map(s => s.id);
  const tables = prices.map(p => L.table(sites, L.settings(p)));
  const base = L.table(sites, L.settings(BASE));
  const low = tables[prices.indexOf(Math.min(...prices))];
  const nominal = L.solve(base, budget);
  const plans = {
    none: ids.map(() => 0),
    equal: L.wholeShares(ids, ids.map(() => 1), budget),
    nominal, 'nominal+topup': L.topUp(ids, nominal, budget),
    lowest: L.solve(low, budget),
    average: L.solve(L.blend(tables), budget),
  };
  const demandBytes = L.sum(sites.map(s => S.sum(s.bytes)));
  const methods = {};
  for (const m of METHODS) {
    L.checkPlan(plans[m], sites.length, budget);
    const at = tables.map((t, k) => {
      const r = P.evaluate(t, plans[m]);
      return {price: prices[k], servedBytes: r.servedBytes, share: r.share, live: r.live, paid: r.paid};
    });
    methods[m] = {grants: plans[m], scheduled: L.sum(plans[m]), at,
      meanBytes: L.mean(at.map(a => a.servedBytes)), meanShare: L.mean(at.map(a => a.share)),
      worstShare: Math.min(...at.map(a => a.share)), meanLive: L.mean(at.map(a => a.live)), worstLive: Math.min(...at.map(a => a.live)),
      meanPaid: L.mean(at.map(a => a.paid))};
  }
  // The best plan for each price taken alone. No single plan can reach all of
  // these at once: it is what you could do if you saw the price first.
  const bound = tables.map((t, k) => { const r = P.evaluate(t, L.solve(t, budget)); return {price: prices[k], servedBytes: r.servedBytes, share: r.share, live: r.live}; });
  const boundMean = L.mean(bound.map(b => b.share));
  for (const m of METHODS) {
    const x = methods[m], e = methods.equal;
    x.vsEqual = {meanPoints: x.meanShare - e.meanShare, worstPoints: x.worstShare - e.worstShare,
      meanGb: (x.meanBytes - e.meanBytes) / 1e9, meanLive: x.meanLive - e.meanLive};
    x.regretPoints = boundMean - x.meanShare;
  }
  return {prices, budget, demandBytes, methods, bound, boundMeanShare: boundMean};
}

// Why a frozen plan loses sites when the price moves from `from` to `to`.
// Each row is one site whose traffic or day-14 survival changes.
function crossings(rows, grants, from, to) {
  const sites = L.board(rows), a = L.settings(from), b = L.settings(to);
  const ladder = L.table(sites, b);
  return sites.map((s, i) => {
    const g = grants[i], was = S.runSite(s.bytes, g * L.BONES, a.cost, a.price, a.cut), now = S.runSite(s.bytes, g * L.BONES, b.cost, b.price, b.cut);
    if (was.served === now.served && was.closed === now.closed) return null;
    const last = now.ledger[now.ledger.length - 1];
    const need = ladder[i].at.findIndex(o => o.alive);
    return {id: s.id, name: s.name, hnt: g, installmentFrom: g * from / L.DAYS, installmentTo: g * to / L.DAYS,
      feesPerDay: S.model.fee * S.sum(s.bytes) / 1e9 / L.DAYS,
      slackFrom: Math.min(...was.ledger.map(l => l.ready - a.cost)),       // tightest morning at the old price, in dollars
      closedDay: now.closed === null ? null : now.closed + 1, cashThatMorning: now.closed === null ? null : last.ready,
      short: now.closed === null ? null : b.cost - last.ready, lostBytes: was.served - now.served,
      needsAtNewPrice: need < 0 ? null : need};
  }).filter(Boolean);
}

function run(rounds) {
  return {kind: 'price', base: BASE, sets: SETS, methods: METHODS, labels: LABELS,
    boards: rounds.map(b => ({name: b.name, sets: SETS.map(set => ({id: set.id, ...experiment(b.sites.map(s => ({...s, bytes: s.bytes.slice(0, L.DAYS)})), set.prices)}))}))};
}
// How often each method beats equal shares, per scenario set and overall.
function tally(result) {
  const rows = [];
  for (const set of [...SETS.map(s => s.id), 'all']) for (const m of METHODS.filter(x => x !== 'equal')) {
    const cells = result.boards.flatMap(b => b.sets.filter(s => set === 'all' || s.id === set).map(s => s.methods[m].vsEqual));
    const count = key => ({ahead: cells.filter(c => c[key] > 1e-9).length, behind: cells.filter(c => c[key] < -1e-9).length,
      level: cells.filter(c => Math.abs(c[key]) <= 1e-9).length});
    rows.push({set, method: m, cases: cells.length, mean: count('meanPoints'), worst: count('worstPoints'),
      meanPoints: L.spread(cells.map(c => c.meanPoints)), worstPoints: L.spread(cells.map(c => c.worstPoints)), meanLive: L.mean(cells.map(c => c.meanLive))});
  }
  return rows;
}

module.exports = {BASE, SETS, METHODS, LABELS, experiment, crossings, run, tally};
