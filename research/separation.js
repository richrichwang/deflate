/* Three tests that pull apart things the earlier results ran together:

     1. information   the same scoring days, planned with and without knowing them
     2. persistence   what a 14-day plan leaves behind when the grants stop
     3. assumptions   whole HNT against tenths, and the smallest grant that works

   All three use the six frozen teaching boards. Those boards were picked with
   knowledge of all 21 days, so they are neither independent trials nor an
   untouched holdout. Nothing here changes the earlier experiments. */
'use strict';
const L = require('./lib.js'), Price = require('./price.js');
const {S, P} = L;

const KNOWN = 7, ALL = 21, TENTH = L.BONES / 10;
const part = (sites, a, z) => sites.map(s => ({id: s.id, name: s.name, bytes: s.bytes.slice(a, z)}));
const need21 = rounds => { for (const b of rounds) if (b.sites.some(s => s.bytes.length !== ALL)) throw Error('These tests need all 21 frozen days'); };

// ------------------------------------------------------------ 1. information

// What a planner knows is the ONLY thing that differs between the two families:
//   hindsight  the 14 days being scored (September 14-27)
//   forecast   September 7-13, used twice
// Inside each family: `multi` is one plan for the equal-weight average of the
// set's prices, `base` plans for $2.00 only, `lowest` for the set's lowest
// price only. `+topup` spreads unscheduled HNT one at a time.
const FAMILIES = ['hindsight', 'forecast'], KINDS = ['multi', 'base', 'lowest'];
const METHODS = ['none', 'equal', ...FAMILIES.flatMap(f => KINDS.flatMap(k => [f + ' ' + k, f + ' ' + k + '+topup']))];
const LABELS = Object.freeze({none: 'No grants', equal: 'Equal shares',
  ...Object.fromEntries(FAMILIES.flatMap(f => KINDS.flatMap(k => {
    const name = (f === 'hindsight' ? 'Hindsight' : 'Forecast') + ' ' + {multi: 'multi-price', base: '$2.00 only', lowest: 'lowest price only'}[k];
    return [[f + ' ' + k, name], [f + ' ' + k + '+topup', name + ' plus leftovers']];
  })))});

// Every plan for one board and one price set. `known` is what the planner may
// read. The scoring days are not an argument, so they cannot leak in.
function plansFor(known, prices, budget = L.DEFAULTS.budget) {
  const rows = L.board(known), ids = rows.map(s => s.id);
  const tables = prices.map(p => L.table(rows, L.settings(p)));
  const multi = L.solve(L.blend(tables), budget), base = L.solve(L.table(rows, L.settings(Price.BASE)), budget);
  const lowest = L.solve(tables[prices.indexOf(Math.min(...prices))], budget);
  return {multi, 'multi+topup': L.topUp(ids, multi, budget), base, 'base+topup': L.topUp(ids, base, budget), lowest, 'lowest+topup': L.topUp(ids, lowest, budget)};
}

function informationCase(sites, prices, budget = L.DEFAULTS.budget) {
  const scored = L.board(part(sites, KNOWN, ALL)), ids = scored.map(s => s.id);
  const week = part(sites, 0, KNOWN), forecast = week.map(s => ({...s, bytes: [...s.bytes, ...s.bytes]}));
  const plans = {none: ids.map(() => 0), equal: L.wholeShares(ids, ids.map(() => 1), budget)};
  for (const [family, known] of [['hindsight', scored], ['forecast', forecast]])
    for (const [kind, grants] of Object.entries(plansFor(known, prices, budget))) plans[family + ' ' + kind] = grants;
  const tables = prices.map(p => L.table(scored, L.settings(p))), low = prices.indexOf(Math.min(...prices));
  const demandBytes = L.sum(scored.map(s => S.sum(s.bytes))), out = {};
  for (const m of METHODS) {
    L.checkPlan(plans[m], ids.length, budget);
    const at = tables.map((t, k) => { const r = P.evaluate(t, plans[m]); return {price: prices[k], servedBytes: r.servedBytes, share: r.share, live: r.live, paid: r.paid, siteDays: r.siteDays}; });
    // Bytes are kept as exact integers. Shares are taken from them at the end.
    const sumBytes = L.sum(at.map(a => a.servedBytes));
    out[m] = {grants: plans[m], scheduled: L.sum(plans[m]), at, sumBytes, meanShare: 100 * sumBytes / (prices.length * demandBytes),
      lowBytes: at[low].servedBytes, lowShare: at[low].share, lowLive: at[low].live, meanPaid: L.mean(at.map(a => a.paid)), lowPaid: at[low].paid};
  }
  return {prices, lowPrice: prices[low], demandBytes, methods: out};
}

const versus = (cells, a, b, key) => ({ahead: cells.filter(c => c[a][key] > c[b][key]).length, level: cells.filter(c => c[a][key] === c[b][key]).length,
  behind: cells.filter(c => c[a][key] < c[b][key]).length});

function information(rounds) {
  need21(rounds);
  const boards = rounds.map(b => ({name: b.name, sets: Price.SETS.map(set => ({id: set.id, ...informationCase(b.sites, set.prices)}))}));
  const cells = boards.flatMap(b => b.sets.map(s => s.methods)), all = boards.flatMap(b => b.sets);
  const summary = Object.fromEntries(METHODS.map(m => {
    const gap = cells.map(c => c[m].meanShare - c.equal.meanShare), lowGap = cells.map(c => c[m].lowShare - c.equal.lowShare);
    return [m, {
      meanShare: L.mean(cells.map(c => c[m].meanShare)), lowShare: L.mean(cells.map(c => c[m].lowShare)), lowLive: L.mean(cells.map(c => c[m].lowLive)),
      scheduled: L.mean(cells.map(c => c[m].scheduled)), meanPaid: L.mean(cells.map(c => c[m].meanPaid)), lowPaid: L.mean(cells.map(c => c[m].lowPaid)),
      // Pooled: add the bytes of every case first, then divide once. Two
      // weightings, both reported, each under its own name:
      //   pooledShare           every PRICE CASE counts once, so a set with three prices weighs more than a set with two
      //   pooledShareEqualSets  every PRICE SET counts once, and every price inside it equally. The attribution uses this one.
      pooledShare: 100 * L.sum(all.map(s => s.methods[m].sumBytes)) / L.sum(all.map(s => s.prices.length * s.demandBytes)),
      pooledShareEqualSets: 100 * L.sum(all.map(s => s.methods[m].sumBytes / s.prices.length)) / L.sum(all.map(s => s.demandBytes)),
      pooledLowShare: 100 * L.sum(all.map(s => s.methods[m].lowBytes)) / L.sum(all.map(s => s.demandBytes)),
      vsEqual: {mean: versus(cells, m, 'equal', 'sumBytes'), low: versus(cells, m, 'equal', 'lowBytes'), meanPoints: L.spread(gap), lowPoints: L.spread(lowGap),
        meanGb: L.mean(all.map(s => (s.methods[m].sumBytes - s.methods.equal.sumBytes) / s.prices.length / 1e9)),
        lowGb: L.mean(all.map(s => (s.methods[m].lowBytes - s.methods.equal.lowBytes) / 1e9))}}];
  }));
  // The average-price optimizer against the lowest-price optimizer, same information.
  const duel = Object.fromEntries(FAMILIES.flatMap(f => ['', '+topup'].map(t => [f + t,
    {mean: versus(cells, f + ' multi' + t, f + ' lowest' + t, 'sumBytes'), low: versus(cells, f + ' multi' + t, f + ' lowest' + t, 'lowBytes')}])));
  // The 30 cases are six boards seen five times each, so a tally by board
  // shows whether a count of wins is really one board counted repeatedly.
  const byBoard = Object.fromEntries(METHODS.map(m => [m, boards.map(b => ({board: b.name, ...versus(b.sets.map(s => s.methods), m, 'equal', 'sumBytes')}))]));
  return {kind: 'information', scored: 'September 14–27, 2026', planned: {hindsight: 'September 14–27 (the scored days)', forecast: 'September 7–13, used twice'},
    sets: Price.SETS, methods: METHODS, labels: LABELS, cases: cells.length, boards, summary, duel, byBoard};
}

// Places where the order of two plans flips from one price to another: the
// average-price plan is ahead at one price in the set and behind at another.
// Listed in board and set order, so "the first one" is not a chosen example.
function reversals(boards, a, b) {
  const out = [];
  for (const board of boards) for (const set of board.sets) {
    const x = set.methods[a], y = set.methods[b];
    const ahead = x.at.filter((v, k) => v.servedBytes > y.at[k].servedBytes), behind = x.at.filter((v, k) => v.servedBytes < y.at[k].servedBytes);
    if (ahead.length && behind.length) out.push({board: board.name, set: set.id,
      prices: x.at.map((v, k) => ({price: v.price, a: v.share, b: y.at[k].share, aLive: v.live, bLive: y.at[k].live})), meanA: x.meanShare, meanB: y.meanShare});
  }
  return out;
}

// Where a forecast plan's result against equal shares comes from, site by
// site. Every price set counts the same, and every price inside a set counts
// the same. Exploratory: these are the six teaching boards, and nothing in the
// model is changed because of what this shows.
function attribution(rounds, method = 'forecast multi+topup', cost = L.DEFAULTS.cost) {
  need21(rounds);
  const sites = [], total = {demandGb: 0, equal: {servedGb: 0, paidHnt: 0, scheduledHnt: 0}, plan: {servedGb: 0, paidHnt: 0, scheduledHnt: 0}};
  for (const round of rounds) {
    const scored = L.board(part(round.sites, KNOWN, ALL));
    const rows = round.sites.map(s => ({board: round.name, name: s.name, predictedGb: 2 * S.sum(s.bytes.slice(0, KNOWN)) / 1e9, actualGb: S.sum(s.bytes.slice(KNOWN, ALL)) / 1e9,
      hnt: 0, equalHnt: 0, servedGb: 0, equalServedGb: 0, vsEqualGb: 0, closedCases: 0, equalClosedCases: 0, cases: 0}));
    for (const set of Price.SETS) {
      const c = informationCase(round.sites, set.prices), plan = c.methods[method].grants, equal = c.methods.equal.grants;
      rows.forEach((r, i) => { r.hnt += plan[i] / Price.SETS.length; r.equalHnt += equal[i] / Price.SETS.length; });
      for (const price of set.prices) {
        const w = 1 / (Price.SETS.length * set.prices.length);
        const a = S.replay(scored, plan.map(g => g * L.BONES), cost, price, false), e = S.replay(scored, equal.map(g => g * L.BONES), cost, price, false);
        rows.forEach((r, i) => { r.servedGb += w * a.rows[i].served / 1e9; r.equalServedGb += w * e.rows[i].served / 1e9; r.cases++;
          if (a.rows[i].closed !== null) r.closedCases++; if (e.rows[i].closed !== null) r.equalClosedCases++; });
        for (const [k, x] of [['plan', a], ['equal', e]]) { total[k].servedGb += w * x.servedBytes / 1e9; total[k].paidHnt += w * x.paid; total[k].scheduledHnt += w * x.scheduled; }
      }
    }
    rows.forEach(r => { r.vsEqualGb = r.servedGb - r.equalServedGb; r.forecastError = r.actualGb > 0 ? r.predictedGb / r.actualGb : null; });
    total.demandGb += L.sum(rows.map(r => r.actualGb));
    sites.push(...rows);
  }
  const ranked = [...sites].sort((a, b) => a.vsEqualGb - b.vsEqualGb), worst = ranked.slice(0, 2), rest = ranked.slice(2);
  const sum = (list, k) => L.sum(list.map(x => x[k]));
  // Two different ways a forecast leaves a site short. Under: it expects far
  // less traffic than came. Over: it expects more fee income than arrives, so
  // it judges the site can nearly pay its own way.
  const kind = r => r.vsEqualGb >= -1e-9 ? 'not behind' : r.predictedGb < r.actualGb ? 'traffic underestimated' : 'traffic overestimated';
  const kinds = {};
  for (const r of sites) { const k = kind(r); kinds[k] = kinds[k] || {sites: 0, vsEqualGb: 0}; kinds[k].sites++; kinds[k].vsEqualGb += r.vsEqualGb; }
  // One worked example, with its arithmetic taken from the same numbers as the
  // table: the overestimated site that lost the most. The report's sentence
  // about it is built from this and from nothing else.
  const days = ALL - KNOWN, over = ranked.find(r => kind(r) === 'traffic overestimated');
  const example = !over ? null : {board: over.board, name: over.name, kind: kind(over), days,
    forecastGbPerDay: over.predictedGb / days, actualGbPerDay: over.actualGb / days, breakEvenGbPerDay: cost / S.model.fee,
    forecastFees: S.model.fee * over.predictedGb, actualFees: S.model.fee * over.actualGb, costs: cost * days, reserve: S.model.reserve,
    forecastAboveBreakEven: over.predictedGb / days >= cost / S.model.fee,
    hnt: over.hnt, planningPrice: L.DEFAULTS.price, grantAtPlanningPrice: over.hnt * L.DEFAULTS.price,
    closedCases: over.closedCases, cases: over.cases, equalHnt: over.equalHnt, equalClosedCases: over.equalClosedCases, vsEqualGb: over.vsEqualGb};
  return {kind: 'forecast failure attribution (exploratory)', method, scored: 'September 14-27, 2026', weights: 'equal across price sets, equal across prices inside a set', example,
    total: {...total, vsEqualGb: total.plan.servedGb - total.equal.servedGb}, sites: sites.length,
    worst: worst.map(r => ({...r, kind: kind(r)})), worstTwoGb: sum(worst, 'vsEqualGb'), everyOtherSiteGb: sum(rest, 'vsEqualGb'), otherSites: rest.length,
    behind: sites.filter(r => r.vsEqualGb < -1e-9).length, ahead: sites.filter(r => r.vsEqualGb > 1e-9).length, kinds,
    top: {behind: ranked.slice(0, 6).map(r => ({...r, kind: kind(r)})), ahead: ranked.slice(-6).reverse().map(r => ({...r, kind: kind(r)}))}};
}

// ------------------------------------------------------------ 2. persistence

const RULES = ['none', 'equal', 'flex', 'flex+topup'];
const RULE_LABELS = Object.freeze({none: 'No grants', equal: 'Equal', flex: 'Maximize first 14 days, minimize spend on ties', 'flex+topup': 'Same plan with leftover tokens spread'});

// Grants are chosen from days 1-14 only. `first` is all this function is given.
function plan14(first, price = Price.BASE, budget = L.DEFAULTS.budget) {
  const rows = L.board(first), ids = rows.map(s => s.id), flex = L.solve(L.table(rows, L.settings(price)), budget);
  return {none: ids.map(() => 0), equal: L.wholeShares(ids, ids.map(() => 1), budget), flex, 'flex+topup': L.topUp(ids, flex, budget)};
}
// One board, one frozen plan, 21 days. Days 1-14 are the production ledger.
// Days 15-21 carry on from the cash each site holds, with no installment.
function continueBoard(sites, grants, price = Price.BASE, cost = L.DEFAULTS.cost) {
  const first = L.board(part(sites, 0, L.DAYS));
  const base = S.replay(first, grants.map(g => g * L.BONES), cost, price, false);
  const daily = base.daily.concat(Array(ALL - L.DAYS).fill(0));
  let lateServed = 0, lateDemand = 0, grantsAfter = 0, reopened = 0;
  const rows = base.rows.map((r, i) => {
    const tail = sites[i].bytes.slice(L.DAYS, ALL), c = L.carryOn({cash: r.cash, closed: r.closed, offset: L.DAYS}, tail, cost, 0);
    c.open.forEach((o, d) => { if (o) daily[L.DAYS + d]++; });
    grantsAfter += L.sum(c.grant);
    const open = [...Array.from({length: L.DAYS}, (_, d) => r.closed === null || d < r.closed), ...c.open];
    if (open.some((o, d) => o && d > 0 && !open[d - 1])) reopened++;
    lateServed += c.served; lateDemand += S.sum(tail);
    return {id: r.id, hnt: grants[i], closed: c.closed, cash14: r.cash, cash21: c.cash, served: r.served + c.served};
  });
  return {scheduled: base.scheduled, paid: base.paid, daily, firstServed: base.servedBytes, firstDemand: base.demandBytes, lateServed, lateDemand,
    served: base.servedBytes + lateServed, demand: base.demandBytes + lateDemand, engineDay14: base.live, grantsAfter, reopened, rows};
}

function persistence(rounds, price = Price.BASE) {
  need21(rounds);
  const boards = rounds.map(b => {
    const plans = plan14(part(b.sites, 0, L.DAYS), price);
    return {name: b.name, rules: Object.fromEntries(RULES.map(r => { const {rows, ...x} = continueBoard(b.sites, plans[r], price); return [r, {grants: plans[r], ...x, cashLeftDay14: L.sum(rows.map(v => v.closed === null || v.closed >= L.DAYS ? v.cash14 : 0))}]; }))};
  });
  const pooled = Object.fromEntries(RULES.map(r => {
    const xs = boards.map(b => b.rules[r]), add = k => L.sum(xs.map(x => x[k]));
    return [r, {scheduled: add('scheduled'), paid: add('paid'), daily: xs[0].daily.map((_, d) => L.sum(xs.map(x => x.daily[d]))),
      firstShare: 100 * add('firstServed') / add('firstDemand'), lateShare: 100 * add('lateServed') / add('lateDemand'),
      share: 100 * add('served') / add('demand'), servedGb: add('served') / 1e9, firstGb: add('firstServed') / 1e9, lateGb: add('lateServed') / 1e9,
      grantsAfter: add('grantsAfter'), reopened: add('reopened')}];
  }));
  return {kind: 'persistence', price, rules: RULES, labels: RULE_LABELS, boards, pooled};
}

// ------------------------------------------------------------ 3. assumptions

// The smallest grant, in HNT, that covers the cost on every one of the 14
// mornings. Worked out from the definition, without running the ledger:
// on morning d a site holds  start + d installments - (d-1) costs + fees so far,
// and needs that to be at least one more cost. Solving for the grant:
//     grant >= 14 x (d x cost - start - fees through day d-1) / (price x d)
// The answer is the largest of the 14, or zero if the site never needs help.
// At a price of zero no grant is worth anything: 0 if it survives alone, else none.
// With the cutoff on, installments stop after day 7, so on morning d a site
// has received min(d, 7) of them and not d. (Until 2026-12-30 this formula
// counted all 14 either way, and with the cutoff it promised survivors the
// ledger then closed.)
const CUT_AFTER = 7;
function threshold(bytes, cost, price, start = S.model.reserve, cut = false) {
  let fees = 0, worst = 0;
  for (let d = 1; d <= L.DAYS; d++) {
    const gap = d * cost - start - fees, received = cut ? Math.min(d, CUT_AFTER) : d;
    if (gap > 0) { if (price <= 0) return Infinity; worst = Math.max(worst, L.DAYS * gap / (price * received)); }
    fees += S.model.fee * bytes[d - 1] / 1e9;
  }
  return worst;
}
// Round a threshold up to the grant step (`per` steps to one HNT). The tiny
// allowance matches the ledger's own, so a grant that is enough by the formula
// is not rounded up over a rounding error.
const stepsUp = (hnt, per) => hnt === Infinity ? Infinity : Math.max(0, Math.ceil(hnt * per - 1e-7));

// The most sites that can be online on day 14, and what it costs. Survival of
// one site does not depend on another, so the cheapest way to keep k sites is
// the k smallest thresholds.
function survivors(rows, set, per, budget = L.DEFAULTS.budget) {
  const need = rows.map(r => stepsUp(threshold(r.bytes, set.cost, set.price, S.model.reserve, set.cut), per)).sort((a, b) => a - b);
  const ladder = [];
  let spent = 0;
  for (let k = 1; k <= need.length; k++) { spent += need[k - 1]; ladder.push({sites: k, hnt: spent / per, feasible: spent <= budget * per}); }
  return {max: ladder.filter(x => x.feasible).length, ladder};
}

function assumptionsCase(sites, set, budget = L.DEFAULTS.budget) {
  const rows = L.board(sites), whole = L.table(rows, set), tenths = L.tableUnits(rows, set, TENTH, budget * 10);
  // Each formula threshold against the ledger: enough at the threshold, not enough one step below.
  const mismatches = [];
  for (const [per, unit] of [[1, L.BONES], [10, TENTH]]) rows.forEach(r => {
    const g = stepsUp(threshold(r.bytes, set.cost, set.price, S.model.reserve, set.cut), per), alive = x => S.runSite(r.bytes, x * unit, set.cost, set.price, set.cut).closed === null;
    if (g === Infinity ? alive(budget * per) : (!alive(g) || (g > 0 && alive(g - 1)))) mismatches.push({id: r.id, per, steps: g});
  });
  const w = P.solve(whole, budget), wp = w.plan(0), t = L.solveUnits(tenths, budget * 10), demand = L.sum(rows.map(r => S.sum(r.bytes)));
  const sw = survivors(rows, set, 1, budget), st = survivors(rows, set, 10, budget);
  return {demandBytes: demand, mismatches,
    whole: {servedBytes: wp.bytes, share: 100 * wp.bytes / demand, scheduled: wp.spent, live: wp.live, maxLive: w.maxLive, formulaMaxLive: sw.max, ladder: sw.ladder},
    tenths: {servedBytes: t.bytes, share: 100 * t.bytes / demand, scheduled: t.spent / 10, live: t.live, maxLive: t.maxLive, formulaMaxLive: st.max, ladder: st.ladder},
    gainPoints: 100 * (t.bytes - wp.bytes) / demand, gainGb: (t.bytes - wp.bytes) / 1e9};
}

// Dollars instead of tokens. If the funder promises dollars, a site's cash is
// the same at every price, so the result is the $2.00 result. The price risk
// does not vanish: the funder pays it, in HNT.
function fixedDollars(sites, grants, to, from = Price.BASE, cost = L.DEFAULTS.cost) {
  const rows = L.board(sites), bones = grants.map(g => Math.ceil(g * L.BONES * from / to));
  const r = S.replay(rows, bones, cost, to, false);
  return {price: to, share: r.share, live: r.live, servedBytes: r.servedBytes, hntScheduled: r.scheduled, hntPaid: r.paid, dollars: r.scheduled * to};
}

function assumptions(rounds, prices = [2, 1.75, 1.5]) {
  const first = b => part(b.sites, 0, L.DAYS);
  const boards = rounds.map(b => ({name: b.name, prices: prices.map(price => ({price, ...assumptionsCase(first(b), L.settings(price))}))}));
  const under = rounds.find(b => b.name === 'Underdogs');
  const nominal = under && L.solve(L.table(L.board(first(under)), L.settings(Price.BASE)));
  return {kind: 'assumptions', prices, boards,
    fixedDollars: under ? {board: 'Underdogs', plan: 'Best plan at $2.00', at: [2, 1.75, 1.5, 1].map(p => fixedDollars(first(under), nominal, p))} : null};
}

// ------------------------------------------------------------ costs and reserves that differ

// Every result so far gives each site the same $1.25 cost and $5.00 start.
// Here each site draws its own, and the planner is NOT told. The ranges were
// fixed before the first run: cost within 20% of $1.25, starting cash within
// 50% of $5.00, both uniform. They are assumptions for a stress test, not
// measurements of any real site.
const HETERO = Object.freeze({seeds: 20, cost: [1.00, 1.50], start: [2.50, 7.50], seed: 'signal-hetero-1'});
function heterogeneity(rounds, price = Price.BASE, cfg = HETERO) {
  const rules = ['none', 'equal', 'flex', 'flex+topup'], pay = g => g * price / L.DAYS;
  const boards = rounds.map(b => {
    const first = L.board(part(b.sites, 0, L.DAYS)), plans = plan14(first, price), demand = L.sum(first.map(s => S.sum(s.bytes)));
    const totals = Object.fromEntries([...rules, 'informed'].map(r => [r, {served: 0, live: 0, scheduled: 0}]));
    for (let k = 1; k <= cfg.seeds; k++) {
      const random = L.rng(cfg.seed + '|' + b.name + '|' + k);
      const truth = first.map(() => ({cost: cfg.cost[0] + random() * (cfg.cost[1] - cfg.cost[0]), start: cfg.start[0] + random() * (cfg.start[1] - cfg.start[0])}));
      const one = (i, g) => L.carryOn({cash: truth[i].start, closed: null, offset: 0}, first[i].bytes, truth[i].cost, pay(g));
      for (const r of rules) first.forEach((_, i) => { const x = one(i, plans[r][i]); totals[r].served += x.served; totals[r].live += x.closed === null ? 1 : 0; totals[r].scheduled += plans[r][i]; });
      // The same optimizer, told each site's true cost and start. A yardstick.
      const told = first.map((s, i) => ({id: s.id, name: s.name, demand: S.sum(s.bytes),
        at: Array.from({length: L.DEFAULTS.budget + 1}, (_, g) => { const x = one(i, g); return {served: x.served, days: x.days, alive: x.closed === null ? 1 : 0, paidDays: x.paidDays}; })}));
      const best = P.solve(told, L.DEFAULTS.budget).plan(0);
      totals.informed.served += best.bytes; totals.informed.live += best.live; totals.informed.scheduled += best.spent;
    }
    return {name: b.name, demandBytes: demand, rules: Object.fromEntries(Object.entries(totals).map(([r, t]) =>
      [r, {servedBytes: t.served / cfg.seeds, share: 100 * t.served / (cfg.seeds * demand), live: t.live / cfg.seeds, scheduled: t.scheduled / cfg.seeds}]))};
  });
  const pooled = Object.fromEntries([...rules, 'informed'].map(r => [r, {
    share: 100 * L.sum(boards.map(b => b.rules[r].servedBytes)) / L.sum(boards.map(b => b.demandBytes)), live: L.sum(boards.map(b => b.rules[r].live)),
    scheduled: L.sum(boards.map(b => b.rules[r].scheduled)), boardsAheadOfEqual: boards.filter(b => b.rules[r].servedBytes > b.rules.equal.servedBytes).length,
    boardsBehindEqual: boards.filter(b => b.rules[r].servedBytes < b.rules.equal.servedBytes).length}]));
  return {kind: 'heterogeneity', price, settings: cfg, rules: [...rules, 'informed'],
    labels: {...RULE_LABELS, flex: 'Best plan for days 1–14, assuming $1.25 and $5.00', 'flex+topup': 'Same plan with leftover tokens spread', informed: 'Best plan if told each site\'s cost and start (yardstick)'}, boards, pooled};
}

function run(rounds) {
  const info = information(rounds);
  return {information: {...info, reversals: {hindsight: reversals(info.boards, 'hindsight multi', 'hindsight lowest'), forecast: reversals(info.boards, 'forecast multi', 'forecast lowest')}},
    attribution: attribution(rounds), persistence: persistence(rounds), assumptions: assumptions(rounds), heterogeneity: heterogeneity(rounds)};
}

module.exports = {KNOWN, ALL, TENTH, FAMILIES, KINDS, METHODS, LABELS, RULES, RULE_LABELS, plansFor, informationCase, information, reversals, attribution,
  plan14, continueBoard, persistence, HETERO, heterogeneity, threshold, stepsUp, survivors, assumptionsCase, fixedDollars, assumptions, run};
