/* Local teaching diagnostic on the six frozen boards.

   Plan with September 7-13 only (repeated twice as the two-week forecast),
   freeze the grants, then score them on September 14-27. Those 14 days include
   the week the game keeps hidden, so this runs offline only and prints board
   totals, never a site's hidden days.

   EXPLORATORY. The boards were drawn from sites already known to have complete
   data through September 27, which a real decision on September 14 could not
   have known. Six boards is also far too few to generalize from. */
'use strict';
const L = require('./lib.js');
const {S} = L;

const KNOWN = 7;                                 // days a planner may read
const PRICES = Object.freeze([2, 1.5, 1.75, 2.5]);   // $2.00 first: the default. The others are the price recheck.
// `robust` needs at least two past weeks to resample. One week gives exactly
// one scenario, which is the forecast itself, so it is left out here.
const METHODS = ['none', 'equal', 'traffic', 'capped', 'five', 'flex', 'flex+topup'];

// Everything a policy is allowed to see for one board.
function context(sites, price, budget = L.DEFAULTS.budget) {
  const past = sites.map(s => ({id: s.id, name: s.name, bytes: s.bytes.slice(0, KNOWN)}));
  const set = L.settings(price);
  const forecast = L.table(L.board(past.map(s => ({...s, bytes: [...s.bytes, ...s.bytes]}))), set);
  return {ids: past.map(s => s.id), trailing: past.map(s => S.sum(s.bytes)), forecast, budget, set,
    scenarios() { throw Error('One past week cannot be resampled'); }};
}
const decide = (sites, price, budget) => {
  const c = context(sites, price, budget);
  return Object.fromEntries(METHODS.map(m => [m, L.POLICIES[m](c)]));
};

function evaluate(sites, price, budget = L.DEFAULTS.budget) {
  const plans = decide(sites, price, budget), set = L.settings(price);
  const actual = L.board(sites.map(s => ({id: s.id, name: s.name, bytes: s.bytes.slice(KNOWN, KNOWN + L.DAYS)})));
  const out = {};
  for (const m of METHODS) { L.checkPlan(plans[m], sites.length, budget); out[m] = L.realized(actual, plans[m], set); }
  // Computed afterwards, from the days being scored. A yardstick only.
  out.hindsight = L.realized(actual, L.solve(L.table(actual, set), budget), set);
  for (const m of Object.keys(out)) {
    out[m].vsEqualGb = (out[m].servedBytes - out.equal.servedBytes) / 1e9;
    out[m].vsEqualPoints = out[m].share - out.equal.share;
    out[m].regretPoints = out.hindsight.share - out[m].share;
  }
  return out;
}

function run(rounds) {
  for (const b of rounds) if (b.sites.some(s => s.bytes.length !== KNOWN + L.DAYS)) throw Error('The diagnostic needs all 21 frozen days');
  return {kind: 'diagnostic', known: KNOWN, prices: PRICES, methods: [...METHODS, 'hindsight'], labels: L.LABELS,
    boards: rounds.map(b => ({name: b.name, prices: PRICES.map(price => ({price, results: evaluate(b.sites, price)}))}))};
}

module.exports = {KNOWN, PRICES, METHODS, context, decide, evaluate, run};
