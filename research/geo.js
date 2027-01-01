'use strict';
/* Geography experiments. EXPERIMENTAL, and kept apart on purpose.

   Nothing in the scored challenge, the walk-forward study, the evaluation or
   the development report loads this file, and tests/geo.test.js checks that.

   Two things live here.

   1. Region metrics and rankings. The arithmetic is the same code the
      geography screen runs (the pure part of dist/geoview.js), so a ranking
      in a test and a ranking on the page cannot differ.

   2. A planner that weighs traffic served against how many regions keep a
      site. "A region keeps a site" means: at least one site placed in that
      region is still open on day 14 of the modeled ledger. That is PRESENCE,
      and presence is a proxy. It is not radio coverage, it ignores
      overlapping service areas, and it says nothing about traffic moving to
      another site.

   Every cash figure comes from the production ledger: the payoff table is
   built by dist/planner.js, which calls runSite in dist/engine.js once per
   site and grant. This file adds no money arithmetic of its own.

   The planner takes decision-time inputs only. Heartbeat validation reads an
   outcome window, so anything that carries it is refused.

     node research/geo.js example < inputs.json    plans for the invented region
*/
const S = require('../dist/engine.js');
const P = require('../dist/planner.js');
const View = require('../dist/geoview.js');

const DAYS = S.model.days;
const CAP = S.model.cap;                 // most HNT one site may be scheduled, as in the challenge
const OBJECTIVES = Object.freeze(['traffic', 'presence']);
const INPUT_KIND = 'decision-time planner inputs';
const INPUT_KEYS = ['kind', 'cutoffDay', 'usedThroughDay', 'positionsBeforeCutoff', 'sites', 'budgetHnt', 'period', 'invented'];
const SITE_KEYS = ['id', 'region', 'bytes'];
const PROXY = 'Experimental. Presence is a proxy: a region counts when at least one of its sites is still open on day 14 of the modeled ledger. It is not radio coverage.';

const whole = v => Number.isSafeInteger(v) && v >= 0;

// ------------------------------------------------------------ region metrics

// The five metrics a region can be ranked by, and the ranking itself. Ties go
// to the lower cell id, so one file always gives one order.
const metricIds = View.METRICS;
const metric = (cell, id) => View.value(cell, id);
const rank = (cells, id) => View.rank(cells, id);
const rankings = cells => Object.fromEntries(metricIds.map(id => [id, rank(cells, id)]));
// Why a cell with few gaps can still matter, in one sentence, or null.
const lowCountNote = (period, id) => View.lowCountNote(period, id);

// ------------------------------------------------------------ inputs

// Only what was knowable at the decision cutoff may come in. The check is an
// allowlist: a field this planner does not know is refused, whatever it is
// called, so validation or outcome data cannot ride along.
function checkInputs(inputs) {
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) throw TypeError('The planner needs an inputs object');
  if (inputs.kind !== INPUT_KIND) throw Error('Refused: these are not decision-time planner inputs. Heartbeat validation reads the outcome window and never feeds a plan.');
  for (const k of Object.keys(inputs)) if (!INPUT_KEYS.includes(k)) throw Error('Refused: unknown input field "' + k + '". Only decision-time fields are accepted.');
  if (inputs.positionsBeforeCutoff !== true || !whole(inputs.cutoffDay) || !whole(inputs.usedThroughDay) || inputs.usedThroughDay >= inputs.cutoffDay)
    throw Error('Refused: the inputs do not show that everything was observed before the cutoff');
  if (!Array.isArray(inputs.sites) || !inputs.sites.length) throw Error('The planner needs at least one site');
  const seen = new Set();
  for (const s of inputs.sites) {
    if (!s || typeof s !== 'object') throw TypeError('A site must be an object');
    for (const k of Object.keys(s)) if (!SITE_KEYS.includes(k)) throw Error('Refused: unknown site field "' + k + '". Only id, region and 14 days of traffic are accepted.');
    if (typeof s.id !== 'string' || !s.id || seen.has(s.id)) throw Error('Sites need distinct ids');
    if (typeof s.region !== 'string' || !s.region) throw Error('Each site needs a region');
    if (!Array.isArray(s.bytes) || s.bytes.length !== DAYS || !s.bytes.every(whole)) throw Error('Each site needs exactly ' + DAYS + ' days of whole bytes');
    seen.add(s.id);
  }
  return inputs.sites;
}

// One row per site and one entry per whole grant: what the production ledger
// says that site does with that grant. Regions are numbered in id order.
function table(sites, set, budget, cap = CAP) {
  if (!whole(budget) || !whole(cap)) throw RangeError('Budget and cap are whole HNT');
  const max = Math.min(budget, cap);
  const payoff = P.payoffs(sites.map(s => ({id: s.id, name: s.id, bytes: s.bytes})), set, max);
  const names = [...new Set(sites.map(s => s.region))].sort();
  return {payoff, max, budget, regions: names, regionOf: sites.map(s => names.indexOf(s.region))};
}

// ------------------------------------------------------------ scoring one plan

// Add up one plan. Served bytes, open sites and paid HNT come from
// P.evaluate, which reads the same ledger table.
function score(t, grants) {
  const e = P.evaluate(t.payoff, grants), open = new Set();
  e.rows.forEach((r, i) => { if (r.alive) open.add(t.regionOf[i]); });
  return {grants: grants.slice(), servedBytes: e.servedBytes, demandBytes: e.demandBytes, regionsOpen: open.size, regions: t.regions.length,
    sitesOpenDay14: e.live, sitesFunded: grants.filter(g => g > 0).length, siteDays: e.siteDays,
    scheduledHnt: e.scheduled, paidHnt: e.paid, unpaidHnt: e.unpaid};
}

// Is plan a better than plan b for this aim? Each aim is a strict order:
//   traffic   more bytes served, then more regions kept, then less HNT scheduled
//   presence  more regions kept, then more bytes served, then less HNT scheduled
function better(objective, a, b) {
  const keys = objective === 'presence' ? ['regionsOpen', 'servedBytes'] : ['servedBytes', 'regionsOpen'];
  for (const k of keys) if (a[k] !== b[k]) return a[k] > b[k];
  return a.scheduledHnt < b.scheduledHnt;
}
const checkObjective = o => { if (!OBJECTIVES.includes(o)) throw RangeError('The aim is "traffic" or "presence"'); };

// ------------------------------------------------------------ exact solver

/* Grouped knapsack, exact.

   Inside one region: for every exact spend b, the most bytes its sites can
   serve, kept separately for "no site open on day 14" and "at least one".
   Across regions: for every exact spend b and every count k of regions kept,
   the most bytes served. Bytes are whole numbers below 2^53, so the sums are
   exact. Spend is exact in the state, so the cheapest of several equal plans
   can be picked at the end. */
function solveTable(t) {
  const B = t.budget, R = t.regions.length, NONE = -1;
  const members = t.regions.map((_, r) => t.regionOf.map((x, i) => x === r ? i : -1).filter(i => i >= 0));
  // inner[r][a][b] = best bytes; innerPick[r][layer][a][b] = [grant, previous a]
  const inner = [], innerPick = [];
  for (let r = 0; r < R; r++) {
    let now = [new Array(B + 1).fill(NONE), new Array(B + 1).fill(NONE)];
    now[0][0] = 0;
    const picks = [];
    for (const i of members[r]) {
      const next = [new Array(B + 1).fill(NONE), new Array(B + 1).fill(NONE)];
      const pick = [new Array(B + 1).fill(null), new Array(B + 1).fill(null)];
      for (let a = 0; a < 2; a++) for (let b = 0; b <= B; b++) {
        if (now[a][b] === NONE) continue;
        for (let g = 0; g <= t.max && b + g <= B; g++) {
          const o = t.payoff[i].at[g], to = a | o.alive, v = now[a][b] + o.served;
          if (v > next[to][b + g]) { next[to][b + g] = v; pick[to][b + g] = [g, a]; }
        }
      }
      now = next;
      picks.push(pick);
    }
    inner.push(now);
    innerPick.push(picks);
  }
  // outer[k][b] = best bytes with exactly k regions kept and exact spend b
  let outer = Array.from({length: R + 1}, () => new Array(B + 1).fill(NONE));
  outer[0][0] = 0;
  const outerPick = [];
  for (let r = 0; r < R; r++) {
    const next = Array.from({length: R + 1}, () => new Array(B + 1).fill(NONE));
    const pick = Array.from({length: R + 1}, () => new Array(B + 1).fill(null));
    for (let k = 0; k <= r; k++) for (let b = 0; b <= B; b++) {
      if (outer[k][b] === NONE) continue;
      for (let a = 0; a < 2; a++) for (let x = 0; b + x <= B; x++) {
        if (inner[r][a][x] === NONE) continue;
        const v = outer[k][b] + inner[r][a][x];
        if (v > next[k + a][b + x]) { next[k + a][b + x] = v; pick[k + a][b + x] = [a, x]; }
      }
    }
    outer = next;
    outerPick.push(pick);
  }
  function grantsAt(k, b) {
    const grants = new Array(t.payoff.length).fill(0);
    for (let r = R - 1; r >= 0; r--) {
      const [a, x] = outerPick[r][k][b];
      let state = a, spend = x;
      for (let j = members[r].length - 1; j >= 0; j--) {
        const [g, before] = innerPick[r][j][state][spend];
        grants[members[r][j]] = g;
        state = before;
        spend -= g;
      }
      k -= a;
      b -= x;
    }
    return grants;
  }
  return {outer, grantsAt, R, B};
}

// The best plan for one aim. Exact: checked against exhaustive enumeration in the tests.
function solve(t, objective = 'traffic') {
  checkObjective(objective);
  const d = solveTable(t);
  let best = null;
  for (let k = 0; k <= d.R; k++) for (let b = 0; b <= d.B; b++) {
    if (d.outer[k][b] < 0) continue;
    const c = {servedBytes: d.outer[k][b], regionsOpen: k, scheduledHnt: b};
    if (!best || better(objective, c, best)) best = c;
  }
  return {...score(t, d.grantsAt(best.regionsOpen, best.scheduledHnt)), objective, method: 'exact grouped knapsack'};
}

// The whole trade-off: for each number of regions kept, the most bytes that
// can be served within the budget, and the least HNT that does it.
function frontier(t) {
  const d = solveTable(t), out = [];
  for (let k = 0; k <= d.R; k++) {
    let best = null;
    for (let b = 0; b <= d.B; b++) if (d.outer[k][b] >= 0 && (!best || d.outer[k][b] > best.servedBytes)) best = {regionsOpen: k, servedBytes: d.outer[k][b], scheduledHnt: b};
    if (best) out.push(best);
  }
  return out;
}

// ------------------------------------------------------------ exhaustive check

// Every plan within the budget, one by one. Only for small cases: the count
// grows as (cap + 1) to the power of the number of sites.
function exhaustive(t, objective = 'traffic') {
  checkObjective(objective);
  const n = t.payoff.length, grants = new Array(n).fill(0), byRegions = new Map();
  let best = null, plans = 0;
  const alive = new Array(t.regions.length).fill(0);
  (function walk(i, left, served, spend) {
    if (i === n) {
      plans++;
      const c = {servedBytes: served, regionsOpen: alive.filter(Boolean).length, scheduledHnt: spend};
      if (!best || better(objective, c, best)) best = {...c, grants: grants.slice()};
      const f = byRegions.get(c.regionsOpen);
      if (!f || c.servedBytes > f.servedBytes || (c.servedBytes === f.servedBytes && spend < f.scheduledHnt)) byRegions.set(c.regionsOpen, c);
      return;
    }
    for (let g = 0; g <= t.max && g <= left; g++) {
      const o = t.payoff[i].at[g];
      grants[i] = g;
      alive[t.regionOf[i]] += o.alive;
      walk(i + 1, left - g, served + o.served, spend + g);
      alive[t.regionOf[i]] -= o.alive;
    }
    grants[i] = 0;
  })(0, t.budget, 0, 0);
  return {...best, plans, frontier: [...byRegions.values()].sort((a, b) => a.regionsOpen - b.regionsOpen), method: 'exhaustive enumeration'};
}

// ------------------------------------------------------------ heuristic

/* HEURISTIC. Greedy, not exact; the tests measure how far it falls short.

   presence  First, region by region, the cheapest grant that leaves one site
             open on day 14, cheapest region first. Then the rest of the
             budget by the traffic rule.
   traffic   Repeatedly raise the one grant that adds the most served bytes
             per HNT, until nothing adds any or the budget is spent.

   Ties go to the lower region or site position, so the result is fixed. */
function heuristic(t, objective = 'traffic') {
  checkObjective(objective);
  const n = t.payoff.length, grants = new Array(n).fill(0);
  let left = t.budget;
  if (objective === 'presence') {
    const cheapest = t.regions.map((_, r) => {
      let pick = null;
      t.regionOf.forEach((x, i) => {
        if (x !== r) return;
        const g = t.payoff[i].at.findIndex(o => o.alive);
        if (g >= 0 && (!pick || g < pick.g || (g === pick.g && t.payoff[i].at[g].served > t.payoff[pick.i].at[pick.g].served))) pick = {r, i, g};
      });
      return pick;
    }).filter(Boolean).sort((a, b) => a.g - b.g || a.r - b.r);
    for (const c of cheapest) if (c.g <= left) { grants[c.i] = c.g; left -= c.g; }
  }
  for (;;) {
    let step = null;
    for (let i = 0; i < n; i++) for (let g = grants[i] + 1; g <= t.max && g - grants[i] <= left; g++) {
      const gain = t.payoff[i].at[g].served - t.payoff[i].at[grants[i]].served, cost = g - grants[i];
      // Compare gain/cost without dividing: whole numbers only.
      if (gain > 0 && (!step || gain * step.cost > step.gain * cost)) step = {i, g, gain, cost};
    }
    if (!step) break;
    left -= step.cost;
    grants[step.i] = step.g;
  }
  return {...score(t, grants), objective, method: 'greedy heuristic'};
}

// How far one plan is from the best one, for the aim it was built for.
function shortfall(objective, exact, other) {
  return {same: !better(objective, exact, other) && !better(objective, other, exact),
    regions: exact.regionsOpen - other.regionsOpen,
    servedPct: exact.servedBytes ? 100 * (exact.servedBytes - other.servedBytes) / exact.servedBytes : 0};
}

// ------------------------------------------------------------ the two-plan comparison

function compare(inputs, set, budget = inputs.budgetHnt, cap = CAP) {
  const sites = checkInputs(inputs), t = table(sites, set, budget, cap);
  const traffic = solve(t, 'traffic'), presence = solve(t, 'presence'), none = score(t, new Array(sites.length).fill(0));
  return {t, traffic, presence, none, frontier: frontier(t)};
}

const round = (v, places = 6) => Math.round(v * 10 ** places) / 10 ** places;
const planRow = (id, label, rule, p) => ({id, label, rule, servedBytes: p.servedBytes, demandBytes: p.demandBytes, regionsOpen: p.regionsOpen,
  sitesOpenDay14: p.sitesOpenDay14, sitesFunded: p.sitesFunded, scheduledHnt: p.scheduledHnt, paidHnt: round(p.paidHnt), unpaidHnt: round(p.unpaidHnt)});

// The block the public example file carries. Plan totals only: no site, no
// region name and no per-region figure leaves this function.
function example(inputs, set = {cost: 1.25, price: 2, cut: false}) {
  if (inputs.invented !== true) throw Error('Refused: the example comparison only runs on the invented region');
  const c = compare(inputs, set);
  return {
    label: 'Experimental · invented data · presence is a proxy',
    status: 'experimental',
    note: PROXY + ' Both plans schedule whole HNT, at most ' + Math.min(c.t.budget, CAP) + ' HNT a site, and are replayed on the same ledger as the rest of Deflate. ' +
      'The traffic used is the 14 days before the cutoff. It is planning input, not a forecast and not an outcome.',
    period: inputs.period, budgetHnt: c.t.budget, sites: inputs.sites.length, regions: c.t.regions.length,
    settings: {dailyCostUsd: set.cost, priceUsdPerHnt: set.price, days: DAYS, feePerGbUsd: S.model.fee, reserveUsd: S.model.reserve},
    solver: 'Exact grouped knapsack over whole HNT. Checked against exhaustive enumeration on small cases in tests/geo.test.js.',
    plans: [
      planRow('traffic', 'Traffic first', 'Most GB served. Regions kept only break ties.', c.traffic),
      planRow('presence', 'Presence first', 'Most regions with a site open on day 14, then most GB served.', c.presence),
    ],
    noGrants: planRow('none', 'No grants', 'For reference: every grant set to zero.', c.none),
  };
}

module.exports = {DAYS, CAP, OBJECTIVES, INPUT_KIND, PROXY, metricIds, metric, rank, rankings, lowCountNote,
  checkInputs, table, score, better, solve, frontier, exhaustive, heuristic, shortfall, compare, example};

if (require.main === module) {
  if (process.argv[2] !== 'example') { console.error('Usage: node research/geo.js example < inputs.json'); process.exit(2); }
  let text = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { text += chunk; });
  process.stdin.on('end', () => {
    try { process.stdout.write(JSON.stringify(example(JSON.parse(text))) + '\n'); }
    catch (error) { console.error(error.message); process.exit(1); }
  });
}
