/* Offline research helpers. Not part of the app: nothing in dist/ loads this
   folder, and nothing here writes into dist/.

   Every cash figure still comes from the production engine (S.runSite, reached
   through P.payoffs and S.replay), and every optimum from the production
   solver (P.solve). The benchmark therefore cannot drift from the game. */
'use strict';
const crypto = require('node:crypto');
const S = require('../dist/engine.js');
const P = require('../dist/planner.js');

// research-2: decisions are hashed from what was known on the day only, and
// panels can carry corrected reports. No result of research-1 changed.
// research-3 (second review, 2026-12-30): adds the `exact+topup` method, and a
// date is counted as ahead or behind on pooled bytes (research/paired.js).
// No plan of any older method changed.
const VERSION = 'research-3';
const BONES = 1e8, DAYS = S.model.days;
const DEFAULTS = Object.freeze({cost: 1.25, price: 2, cut: false, budget: S.model.budget});
const sum = S.sum;
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const settings = (price = DEFAULTS.price, base = DEFAULTS) => ({cost: base.cost, price, cut: base.cut});

// ------------------------------------------------------------ boards

// A board is a list of sites with exactly 14 whole-byte days each. P.visible
// would quietly keep the first 14 of a longer list, so the length is checked
// here first: a scoring window can never be handed more days than it scores.
function board(rows) {
  if (!Array.isArray(rows) || rows.some(r => !r || !Array.isArray(r.bytes) || r.bytes.length !== DAYS))
    throw Error('A research board needs exactly ' + DAYS + ' days per site');
  return P.visible(rows.map(r => ({id: r.id, name: r.name || r.id, bytes: r.bytes})));
}
const table = (rows, set) => P.payoffs(rows, set);

// One table for several futures. Each cell holds the weighted SUM of served
// bytes over the scenarios, so the best plan for this table is the plan with
// the best weighted average. Weights are whole numbers, which keeps every
// cell an exact integer. A site counts as online only if it is online on day
// 14 in every scenario: the survival flag stays a plain yes or no.
function blend(tables, weights = tables.map(() => 1)) {
  if (!tables.length || tables.length !== weights.length || weights.some(w => !Number.isSafeInteger(w) || w < 1))
    throw Error('Each scenario needs a whole, positive weight');
  const first = tables[0];
  for (const t of tables)
    if (t.length !== first.length || t.some((s, i) => s.id !== first[i].id || s.at.length !== first[i].at.length))
      throw Error('Scenarios must cover the same sites and grants');
  const out = first.map((s, i) => ({
    id: s.id, name: s.name, demand: sum(tables.map((t, k) => t[i].demand * weights[k])),
    at: s.at.map((_, g) => ({
      served: sum(tables.map((t, k) => t[i].at[g].served * weights[k])),
      alive: tables.every(t => t[i].at[g].alive) ? 1 : 0, days: 0, paidDays: 0}))}));
  if (sum(out.map(s => s.demand)) > Number.MAX_SAFE_INTEGER) throw RangeError('Too much traffic to add exactly');
  return out;
}
const solve = (tbl, budget = DEFAULTS.budget) => P.solve(tbl, budget).plan(0).grants;

// ------------------------------------------------------------ simple rules, in whole HNT

// The app's by-traffic rules hand out fractions of an HNT. The solver only
// searches whole HNT. To compare every method over the same set of possible
// plans, the rules are rounded here: take the production split to the bone,
// keep the whole HNT, then give the leftover tokens to the largest fractions
// (ties by site ID). No site moves by a full HNT or more.
function wholeShares(ids, weights, budget, cap = budget) {
  // Work in ID order, so the answer never depends on how the rows arrive.
  const order = ids.map((id, i) => ({i, id})).sort((a, b) => cmp(a.id, b.id));
  const bones = S.allocate(order.map(o => weights[o.i]), budget, cap);
  const out = ids.map(() => 0);
  order.forEach((o, k) => { o.frac = bones[k] % BONES; out[o.i] = Math.floor(bones[k] / BONES); });
  let left = budget - sum(out);
  for (const o of order.slice().sort((a, b) => b.frac - a.frac || cmp(a.id, b.id))) {
    if (!left) break;
    if (o.frac > 0 && out[o.i] < cap) { out[o.i]++; left--; }
  }
  if (left) throw Error('Rounding left tokens over');
  return out;
}
// Spend what a plan left over, one HNT at a time, on whichever site has the
// least so far (ties by site ID). Reported as its own policy, never mixed in.
function topUp(ids, grants, budget) {
  const out = grants.slice();
  for (let left = budget - sum(out); left > 0; left--) {
    let pick = 0;
    for (let i = 1; i < out.length; i++) if (out[i] < out[pick] || (out[i] === out[pick] && cmp(ids[i], ids[pick]) < 0)) pick = i;
    out[pick]++;
  }
  return out;
}

// Every benchmarked policy. Each sees only `c`, the decision context built
// from the past: site IDs, trailing traffic, the forecast table and (for
// `robust`) the blended scenario table. None of them is ever handed the
// realized window.
const POLICIES = Object.freeze({
  none: c => c.ids.map(() => 0),
  equal: c => wholeShares(c.ids, c.ids.map(() => 1), c.budget),
  traffic: c => wholeShares(c.ids, c.trailing, c.budget),
  capped: c => wholeShares(c.ids, c.trailing, c.budget, Math.min(S.model.cap, c.budget)),
  five: c => P.fivePlan(c.forecast, c.budget, P.bestFive(c.forecast, c.budget)),
  flex: c => solve(c.forecast, c.budget),
  'flex+topup': c => topUp(c.ids, solve(c.forecast, c.budget), c.budget),
  robust: c => solve(c.scenarios(), c.budget),
  'robust+topup': c => topUp(c.ids, solve(c.scenarios(), c.budget), c.budget),
  // The same idea with no random draw: every ordered pair of usable past weeks
  // counts once, with equal weight. One plan for the summed table, then
  // leftovers spread. Its own name, so older `robust` results stay readable.
  'exact+topup': c => topUp(c.ids, solve(c.exact(), c.budget), c.budget),
});
const LABELS = Object.freeze({none: 'No grants', equal: 'Equal shares', traffic: 'By trailing traffic', capped: 'By trailing traffic, 15 HNT cap',
  five: 'Five grants of 20, best predicted', flex: 'Flexible, forecast', 'flex+topup': 'Flexible, forecast, leftovers spread',
  // `robust` here averages over resampled DEMAND WEEKS at one fixed planning price. The app's multi-price
  // teaching plan averages over PRICES for one demand forecast. They are different plans, and are named apart.
  robust: 'Flexible, demand-week scenarios', 'robust+topup': 'Flexible, demand-week scenarios, leftovers spread',
  'exact+topup': 'Flexible, every demand-week pair once, leftovers spread',
  hindsight: 'Hindsight bound (not a policy)'});

// ------------------------------------------------------------ scoring

function checkPlan(grants, n, budget) {
  if (!Array.isArray(grants) || grants.length !== n || grants.some(g => !Number.isSafeInteger(g) || g < 0) || sum(grants) > budget)
    throw Error('A plan is one whole grant per site, within the budget');
}
// Replay a frozen plan against what actually happened.
function realized(rows, grants, set) {
  const r = S.replay(rows, grants.map(g => g * BONES), set.cost, set.price, set.cut);
  const closed = r.rows.filter(x => x.closed !== null);
  return {servedBytes: r.servedBytes, demandBytes: r.demandBytes, share: r.share, live: r.live, scheduled: r.scheduled, paid: r.paid,
    closures: closed.length, firstMorning: closed.filter(x => x.closed === 0).length,
    closureDay: closed.length ? sum(closed.map(x => x.closed + 1)) / closed.length : null};
}

// ------------------------------------------------------------ beyond the app's limits
//
// The app plans in whole HNT, up to 100, for exactly 14 days. Three research
// questions need a little more: finer grants, larger budgets, and what happens
// after the last payment. Each tool below is checked against the production
// code wherever the two overlap (tests/separation.test.js), so they extend the
// app's arithmetic without replacing it.

// P.payoffs in any grant unit. `unit` is in bones: 1e8 is one HNT, 1e7 a tenth.
// Still one run of the production ledger per cell.
function tableUnits(rows, set, unit, max) {
  return rows.map(r => {
    const at = [];
    for (let g = 0; g <= max; g++) {
      const x = S.runSite(r.bytes, g * unit, set.cost, set.price, set.cut);
      at.push({served: x.served, days: x.days, alive: x.closed === null ? 1 : 0, paidDays: x.paidDays});
    }
    return {id: r.id, name: r.name, demand: sum(r.bytes), at};
  });
}
// The same dynamic programme as P.solve, with the same tie-breaks, but for any
// budget measured in table steps. P.solve stores each grant in one byte, so it
// stops at 100. This one stores two.
function solveUnits(tbl, budget) {
  if (!Number.isSafeInteger(budget) || budget < 0 || budget > 65535) throw RangeError('Budget out of range');
  const order = tbl.map((t, i) => i).sort((a, b) => cmp(tbl[a].id, tbl[b].id));
  const n = order.length, W = n + 1, size = (budget + 1) * W;
  let best = new Float64Array(size).fill(-1);
  best[0] = 0;
  const takes = [];
  order.forEach((ti, step) => {
    const opts = P.options(tbl[ti], budget), next = new Float64Array(size).fill(-1), take = new Uint16Array(size);
    for (let s = 0; s <= budget; s++) for (let k = 0; k <= step; k++) {
      const v = best[s * W + k];
      if (v < 0) continue;
      for (const o of opts) {
        if (s + o.g > budget) break;
        const t = (s + o.g) * W + k + o.alive, nv = v + o.bytes;
        if (nv > next[t] || (nv === next[t] && o.g < take[t])) { next[t] = nv; take[t] = o.g; }
      }
    }
    takes.push(take); best = next;
  });
  let e = null, maxLive = 0;
  for (let k = n; k >= 0; k--) {
    let c = null;
    for (let s = 0; s <= budget; s++) { const v = best[s * W + k]; if (v >= 0 && (!c || v > c.bytes)) c = {bytes: v, spent: s, live: k}; }
    if (c && k > maxLive) maxLive = k;
    if (c && (!e || c.bytes > e.bytes || (c.bytes === e.bytes && c.spent < e.spent))) e = c;
  }
  const grants = Array(n).fill(0);
  let s = e.spent, k = e.live;
  for (let step = n - 1; step >= 0; step--) { const ti = order[step], g = takes[step][s * W + k]; grants[ti] = g; s -= g; k -= tbl[ti].at[g].alive; }
  return {grants, bytes: e.bytes, spent: e.spent, live: e.live, maxLive};
}
// Days after the production ledger stops. Same rule every morning: a site
// opens only if the cash it holds covers the cost, and once closed it stays
// closed. `pay` is the installment that arrives each morning (0 once grants end).
function carryOn(state, bytes, cost, pay = 0) {
  let cash = state.cash, closed = state.closed, served = 0, days = 0, paidDays = 0;
  const open = [], grant = [];
  for (let d = 0; d < bytes.length; d++) {
    if (closed !== null) { open.push(false); grant.push(0); continue; }
    paidDays++; grant.push(pay);
    const step = S.step(cash, pay, cost, bytes[d]);              // the production ledger's own daily step (dist/engine.js)
    cash = step.end;
    if (!step.open) { closed = state.offset + d; open.push(false); continue; }
    served += bytes[d]; days++; open.push(true);
  }
  return {cash, closed, served, days, paidDays, open, grant};
}

// ------------------------------------------------------------ small tools

// Seeded random numbers (xmur3 hash into mulberry32). The same text seed
// always gives the same sequence, on any machine.
function rng(seed) {
  const text = String(seed);
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; }
  h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909);
  let a = (h ^ h >>> 16) >>> 0;
  return () => {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
// Stable text for hashing: object keys in sorted order.
function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
  return JSON.stringify(v === undefined ? null : v);
}
const digest = v => crypto.createHash('sha256').update(canonical(v)).digest('hex');
function freeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(freeze); }
  return v;
}
const mean = a => a.length ? sum(a) / a.length : null;
function spread(a) {
  if (!a.length) return {n: 0, mean: null, sd: null, min: null, max: null};
  const m = mean(a), sd = a.length > 1 ? Math.sqrt(sum(a.map(x => (x - m) ** 2)) / (a.length - 1)) : null;
  return {n: a.length, mean: m, sd, min: Math.min(...a), max: Math.max(...a)};
}

module.exports = {VERSION, BONES, DAYS, DEFAULTS, POLICIES, LABELS, S, P, sum, cmp, settings, board, table, blend, solve, wholeShares, topUp,
  checkPlan, realized, tableUnits, solveUnits, carryOn, rng, canonical, digest, freeze, mean, spread};
