/* Flexible grants: any whole number of HNT to any site, up to a budget.
   Pure functions only, shared by the browser and the tests. Every cash figure
   comes from S.runSite in engine.js. Nothing here reads past day 14. */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const S = node ? require('./engine.js') : root.Signal;
  const F = node ? require('./funding.js') : root.SignalFunding;

  const SCHEMA = 1, DAYS = S.model.days, BONES = 1e8, MAX = S.model.budget, UNDO_LIMIT = 20;
  // Budgets where equal shares (B/20) and five grants (B/5) are whole HNT.
  const BUDGETS = Object.freeze([20, 40, 60, 80, 100]);
  const fmt = (v, n = 2) => v.toLocaleString('en-US', {minimumFractionDigits: n, maximumFractionDigits: n});
  const byId = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  const whole = v => Number.isSafeInteger(v) && v >= 0;

  // ------------------------------------------------------------ the 14 days

  // The planner's only view of a board: IDs, names and the 14 visible days.
  // The held-out week is cut off here, so no later step can read it.
  function visible(sites) {
    if (!Array.isArray(sites) || !sites.length || new Set(sites.map(s => s.id)).size !== sites.length)
      throw Error('A board needs distinct sites');
    return sites.map(s => {
      const bytes = Array.from(s.bytes).slice(0, DAYS);
      if (typeof s.id !== 'string' || bytes.length !== DAYS || bytes.some(v => !whole(v)))
        throw Error('Each site needs 14 complete days');
      return {id: s.id, name: s.name, bytes};
    });
  }
  const checkSet = set => { if (!F.validSet(set)) throw RangeError('Check price, cost and payout settings'); };

  // What each site does with each whole grant from 0 to `max` HNT. One run of
  // the production ledger per cell: 20 sites x 101 grants. Everything else on
  // the flexible screen is a lookup in this table.
  function payoffs(sites, set, max = MAX) {
    checkSet(set);
    if (!whole(max) || max > MAX) throw RangeError('Grants run from 0 to ' + MAX + ' HNT');
    return sites.map(s => {
      if (s.bytes.length !== DAYS) throw Error('The planner takes exactly 14 days');
      const at = [];
      for (let g = 0; g <= max; g++) {
        const r = S.runSite(s.bytes, g * BONES, set.cost, set.price, set.cut);
        at.push({served: r.served, days: r.days, alive: r.closed === null ? 1 : 0, paidDays: r.paidDays});
      }
      return {id: s.id, name: s.name, demand: S.sum(s.bytes), at};
    });
  }
  const cacheKey = (dataset, board, set, max = MAX) =>
    [dataset, board, set.cost, set.price, set.cut, max, S.model.days, S.model.reserve, S.model.fee].join('|');

  // Add up one plan from the table. `grants` lines up with `table`.
  function evaluate(table, grants) {
    if (!Array.isArray(grants) || grants.length !== table.length) throw Error('One grant per site');
    let servedBytes = 0, baseBytes = 0, demandBytes = 0, live = 0, baseLive = 0, siteDays = 0, baseDays = 0, scheduled = 0, paid = 0;
    const rows = table.map((t, i) => {
      const g = grants[i];
      if (!whole(g) || g >= t.at.length) throw RangeError('Grants are whole HNT from 0 to ' + (t.at.length - 1));
      const o = t.at[g], z = t.at[0], sitePaid = g * o.paidDays / DAYS;
      servedBytes += o.served; baseBytes += z.served; demandBytes += t.demand; live += o.alive; baseLive += z.alive;
      siteDays += o.days; baseDays += z.days; scheduled += g; paid += sitePaid;
      return {id: t.id, name: t.name, hnt: g, served: o.served, demand: t.demand, extraBytes: o.served - z.served,
        days: o.days, baseDays: z.days, alive: !!o.alive, paid: sitePaid, unpaid: g - sitePaid};
    });
    return {rows, servedBytes, baseBytes, demandBytes, extraBytes: servedBytes - baseBytes, missedBytes: demandBytes - servedBytes,
      share: demandBytes ? 100 * servedBytes / demandBytes : 0, live, baseLive, siteDays, extraDays: siteDays - baseDays,
      scheduled, paid, unpaid: scheduled - paid};
  }
  // The four numbers a budget summary must reconcile.
  function ledgerTotals(run, budget) {
    const left = budget - run.scheduled;
    const ok = left >= 0 && run.paid >= -1e-9 && run.unpaid >= -1e-9 &&
      Math.abs(run.scheduled + left - budget) < 1e-9 && Math.abs(run.paid + run.unpaid - run.scheduled) < 1e-9;
    return {budget, scheduled: run.scheduled, left, paid: run.paid, unpaid: Math.max(0, run.unpaid), ok};
  }

  // ------------------------------------------------------------ the optimizer

  // The grants worth considering for one site. A larger grant is dropped only
  // when some smaller grant is at least as good on BOTH traffic and day-14
  // survival. A grant that buys survival with no extra traffic is kept, because
  // a minimum-online target may need it.
  function options(site, budget) {
    const out = [];
    let any = -1, live = -1;
    for (let g = 0; g <= budget && g < site.at.length; g++) {
      const o = site.at[g];
      if (!(o.alive ? live >= o.served : any >= o.served)) out.push({g, bytes: o.served, alive: o.alive});
      if (o.served > any) any = o.served;
      if (o.alive && o.served > live) live = o.served;
    }
    return out;
  }

  // Exact optimum by dynamic programming (a multiple-choice knapsack: pick one
  // grant per site, total at most `budget`).
  //
  // Sites are independent in this model, so the best result for the first i
  // sites depends only on two totals: HNT scheduled so far (s) and how many of
  // them are online on day 14 (k). best[s][k] is the most bytes those i sites
  // can serve at exactly that (s, k). Adding site i tries each of its options
  // once: best'[s+g][k+alive] = max(best[s][k] + bytes). Only (0, 0) with zero
  // bytes is reachable before any site. A backpointer per state remembers the
  // grant chosen, so the full plan can be read back afterwards.
  //
  // Bytes are integers, held exactly in doubles (far below 2^53). Sites are
  // processed in ID order so the answer never depends on how rows are sorted.
  function solve(table, budget) {
    if (!whole(budget) || budget > MAX) throw RangeError('Budget runs from 0 to ' + MAX + ' HNT');
    const order = table.map((t, i) => i).sort((a, b) => byId(table[a], table[b]));
    const n = order.length, W = n + 1, size = (budget + 1) * W;
    let best = new Float64Array(size).fill(-1);
    best[0] = 0;
    const takes = [];
    order.forEach((ti, step) => {
      const opts = options(table[ti], budget);
      const next = new Float64Array(size).fill(-1), take = new Uint8Array(size);
      for (let s = 0; s <= budget; s++) for (let k = 0; k <= step; k++) {
        const v = best[s * W + k];
        if (v < 0) continue;
        for (const o of opts) {
          if (s + o.g > budget) break;
          const t = (s + o.g) * W + k + o.alive, nv = v + o.bytes;
          // Equal bytes at the same state: the smaller grant to this site wins.
          if (nv > next[t] || (nv === next[t] && o.g < take[t])) { next[t] = nv; take[t] = o.g; }
        }
      }
      takes.push(take);
      best = next;
    });
    // For each exact day-14 count: most bytes, then least HNT scheduled.
    const ends = Array.from({length: W}, (_, k) => {
      let e = null;
      for (let s = 0; s <= budget; s++) { const v = best[s * W + k]; if (v >= 0 && (!e || v > e.bytes)) e = {bytes: v, spent: s, live: k}; }
      return e;
    });
    const maxLive = ends.reduce((m, e, k) => e ? k : m, 0);
    const memo = new Map();
    // Best plan with at least `minimum` sites online on day 14. Ties go to less
    // HNT scheduled, then to more sites online, then to the plan that gives the
    // highest site ID the least, then the next highest, and so on.
    function plan(minimum = 0) {
      if (!whole(minimum) || minimum > n) throw RangeError('Minimum online runs from 0 to ' + n);
      if (memo.has(minimum)) return memo.get(minimum);
      let e = null;
      for (let k = n; k >= minimum; k--) {
        const c = ends[k];
        if (c && (!e || c.bytes > e.bytes || (c.bytes === e.bytes && c.spent < e.spent))) e = c;
      }
      let out;
      if (!e) out = {feasible: false, minimum, maxLive};
      else {
        const grants = Array(n).fill(0);
        let s = e.spent, k = e.live;
        for (let step = n - 1; step >= 0; step--) {
          const ti = order[step], g = takes[step][s * W + k];
          grants[ti] = g; s -= g; k -= table[ti].at[g].alive;
        }
        out = {feasible: true, minimum, grants, bytes: e.bytes, spent: e.spent, live: e.live, maxLive};
      }
      memo.set(minimum, out);
      return out;
    }
    return {budget, sites: n, maxLive, plan};
  }

  // What each minimum-online target costs against the unrestricted optimum.
  // Lost bytes and percentage points are taken before any rounding. Points on
  // the Pareto frontier are the targets where asking for one more site would
  // cost traffic: no other plan beats them on both traffic and sites online.
  function tradeoffs(table, solution) {
    const free = solution.plan(0), demand = S.sum(table.map(t => t.demand));
    const rows = Array.from({length: solution.sites + 1}, (_, m) => {
      const p = solution.plan(m);
      if (!p.feasible) return {minimum: m, feasible: false, maxLive: p.maxLive};
      const lostBytes = free.bytes - p.bytes;
      return {minimum: m, feasible: true, bytes: p.bytes, spent: p.spent, live: p.live, lostBytes,
        share: demand ? 100 * p.bytes / demand : 0, lostPoints: demand ? 100 * lostBytes / demand : 0};
    });
    rows.forEach((r, m) => { r.frontier = r.feasible && (m === solution.sites || !rows[m + 1].feasible || rows[m + 1].bytes < r.bytes); });
    return rows;
  }

  // ------------------------------------------------------------ one more token

  // What one HNT more or less would do for one site, by full replay of that
  // site at the new grant. `threshold` is the smallest larger grant, within
  // the budget, that changes its traffic or its day-14 survival.
  function marginal(table, grants, i, budget) {
    const at = table[i].at, g = grants[i], here = at[g], left = budget - S.sum(grants);
    const step = to => ({grant: to, bytes: at[to].served - here.served, days: at[to].days - here.days, alive: at[to].alive - here.alive});
    let threshold = null;
    for (let to = g + 1; to <= budget && to < at.length; to++)
      if (at[to].served !== here.served || at[to].alive !== here.alive) {
        threshold = {...step(to), add: to - g, affordable: to - g <= left, free: Math.max(0, to - g - left)};
        break;
      }
    return {grant: g, left,
      plus: g + 1 <= budget && g + 1 < at.length ? {...step(g + 1), hypothetical: left < 1} : null,
      minus: g > 0 ? step(g - 1) : null, threshold};
  }

  // One site's cash story at one grant, from the production ledger. `row` has
  // the same shape as a row from S.replay, so the existing chart, ledger table
  // and sentences can draw it.
  function inspect(site, grant, set) {
    checkSet(set);
    const row = S.replay([site], [grant * BONES], set.cost, set.price, set.cut).rows[0];
    const last = row.ledger[row.ledger.length - 1], open = row.ledger.filter(l => l.open);
    const low = open.reduce((m, l) => !m || l.ready < m.ready ? l : m, null);
    return {row, closed: row.closed !== null,
      fail: row.closed === null ? null : {day: row.closed + 1, ready: last.ready, grant: last.grant, short: set.cost - last.ready,
        missedBytes: S.sum(site.bytes) - row.served},
      low: low && {day: low.day + 1, ready: low.ready}};
  }

  // ------------------------------------------------------------ baselines

  const even = (table, budget, parts) => {
    if (budget % parts) throw RangeError('This budget does not split into ' + parts + ' whole grants');
    return budget / parts;
  };
  const equalPlan = (table, budget) => table.map(() => even(table, budget, table.length));
  function fivePlan(table, budget, ids) {
    if (!Array.isArray(ids) || ids.length !== F.PICKS || new Set(ids).size !== F.PICKS || ids.some(id => !table.some(t => t.id === id)))
      throw Error('Choose five different hotspots from this board');
    const g = even(table, budget, F.PICKS);
    return table.map(t => ids.includes(t.id) ? g : 0);
  }
  // The strongest five equal grants at this budget, with hindsight. Sites are
  // independent, so it is the five largest single-site gains. Ties: lowest ID.
  function bestFive(table, budget) {
    const g = even(table, budget, F.PICKS);
    return table.map(t => ({id: t.id, gain: t.at[g].served - t.at[0].served}))
      .sort((x, y) => y.gain - x.gain || byId(x, y)).slice(0, F.PICKS).map(t => t.id);
  }
  // By-traffic rules hand out fractions of an HNT, so they sit outside the
  // whole-HNT plans the optimizer searches. They are replayed as scheduled.
  function fractional(sites, rule, budget, set) {
    checkSet(set);
    if (!['weighted', 'capped'].includes(rule)) throw Error('Unknown grant rule');
    const bones = S.allocate(sites.map(s => S.sum(s.bytes)), budget, rule === 'capped' ? Math.min(S.model.cap, budget) : budget);
    const zero = sites.map(() => 0);
    return {bones, c: S.versus(S.replay(sites, bones, set.cost, set.price, set.cut), S.replay(sites, zero, set.cost, set.price, set.cut))};
  }
  const sameBones = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

  // ------------------------------------------------------------ editing

  const vector = (plan, table) => table.map(t => plan.grants[t.id] || 0);
  const total = plan => S.sum(Object.values(plan.grants));
  const fromVector = (table, grants) => Object.fromEntries(table.map((t, i) => [t.id, grants[i]]).filter(([, g]) => g > 0));
  const snapshot = p => ({grants: {...p.grants}, budget: p.budget, scenario: {...p.scenario}});

  function fresh(table, ids, set, budget = MAX) {
    checkSet(set);
    return {v: SCHEMA, budget, scenario: {cost: set.cost, price: set.price, cut: set.cut}, minimum: 0,
      grants: fromVector(table, fivePlan(table, budget, ids)), undo: []};
  }
  // Text from a grant box to a whole number. Anything else is refused whole.
  function parseAmount(text) {
    const t = String(text ?? '').trim();
    if (!/^\d{1,4}$/.test(t)) return {ok: false, error: 'Enter a whole number of HNT, 0 or more.'};
    return {ok: true, value: Number(t)};
  }
  // Each edit returns a new plan or a reason. A refused edit changes nothing.
  function setGrant(plan, table, id, value) {
    const site = table.find(t => t.id === id);
    if (!site) return {ok: false, error: 'That hotspot is not on this board.'};
    if (!whole(value)) return {ok: false, error: 'Grants are whole HNT, 0 or more.'};
    const now = plan.grants[id] || 0, room = plan.budget - total(plan) + now;
    if (value > room) return {ok: false, error: value + ' HNT for ' + site.name + ' would schedule ' + (total(plan) - now + value) + ' of ' + plan.budget +
      ' HNT. It can take at most ' + room + '.', room};
    const grants = {...plan.grants};
    if (value) grants[id] = value; else delete grants[id];
    return {ok: true, plan: {...plan, grants}, from: now, to: value};
  }
  function setBudget(plan, budget) {
    if (!BUDGETS.includes(budget)) return {ok: false, error: 'Budgets are ' + BUDGETS.join(', ') + ' HNT.'};
    const used = total(plan);
    if (used > budget) return {ok: false, over: used - budget,
      error: 'This plan schedules ' + used + ' HNT. Remove ' + (used - budget) + ' HNT to fit a ' + budget + ' HNT budget.'};
    return {ok: true, plan: {...plan, budget}};
  }
  // Undo is a stack of earlier plans. One user action is one entry, however
  // many sites it touched.
  const commit = (plan, next, label) => ({...next, undo: [...plan.undo, {...snapshot(plan), label}].slice(-UNDO_LIMIT)});
  function undo(plan) {
    if (!plan.undo.length) return null;
    const last = plan.undo[plan.undo.length - 1];
    return {plan: {...plan, grants: {...last.grants}, budget: last.budget, scenario: {...last.scenario}, undo: plan.undo.slice(0, -1)}, label: last.label};
  }
  function changes(table, from, to) {
    return table.map((t, i) => ({id: t.id, name: t.name, from: from[i], to: to[i]})).filter(c => c.from !== c.to);
  }

  // ------------------------------------------------------------ saved state

  const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
  // The fixed challenge this experiment belongs to: the forecast five and the
  // first funding attempt. Neither can change without clearing the challenge.
  const link = (chosen, first) => ({forecast: [...chosen], first: [...first.ids]});
  const record = (plan, ctx) => ({v: SCHEMA, dataset: ctx.dataset, board: ctx.board.name, link: ctx.link, budget: plan.budget,
    scenario: plan.scenario, minimum: plan.minimum, grants: plan.grants, undo: plan.undo});
  // Read one board's flexible plan. Anything that fails a check returns null,
  // and the caller starts fresh. This never touches forecast or funding saves.
  function restore(raw, ctx) {
    const known = new Set(ctx.board.sites.map(s => s.id)), n = ctx.board.sites.length;
    const body = v => {
      if (!v || typeof v !== 'object' || !BUDGETS.includes(v.budget) || !F.validSet(v.scenario)) return null;
      const g = v.grants;
      if (!g || typeof g !== 'object' || Array.isArray(g)) return null;
      const entries = Object.entries(g);
      if (entries.some(([id, amt]) => !known.has(id) || !Number.isSafeInteger(amt) || amt < 1 || amt > v.budget)) return null;
      if (entries.reduce((t, [, amt]) => t + amt, 0) > v.budget) return null;
      return {grants: Object.fromEntries(entries), budget: v.budget, scenario: {cost: v.scenario.cost, price: v.scenario.price, cut: v.scenario.cut}};
    };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== SCHEMA || raw.dataset !== ctx.dataset || raw.board !== ctx.board.name) return null;
    if (!sameList(raw.link?.forecast, ctx.link.forecast) || !sameList(raw.link?.first, ctx.link.first)) return null;
    const main = body(raw);
    if (!main || !Number.isInteger(raw.minimum) || raw.minimum < 0 || raw.minimum > n) return null;
    const undoList = (Array.isArray(raw.undo) ? raw.undo : []).map(u => {
      const b = body(u);
      return b && typeof u.label === 'string' ? {...b, label: u.label.slice(0, 80)} : null;
    });
    // One damaged undo entry breaks the chain, so drop it and everything older.
    const cut = undoList.lastIndexOf(null);
    return {v: SCHEMA, ...main, minimum: raw.minimum, undo: undoList.slice(cut + 1).slice(-UNDO_LIMIT)};
  }

  // ------------------------------------------------------------ statements

  // 100% only when every byte was served. A shortfall never rounds away.
  function shareText(served, demand) {
    if (!demand) return 'No traffic recorded';
    if (served === demand) return '100%';
    const p = 100 * served / demand;
    return p >= 99.995 ? '>99.99%' : served > 0 && p < 0.005 ? '<0.01%' : fmt(p) + '%';
  }
  // Signed gap on exact bytes: ahead, behind or tied.
  function gap(mine, other) {
    const bytes = mine - other;
    return {bytes, word: bytes > 0 ? 'ahead of' : bytes < 0 ? 'behind' : 'tied with',
      text: bytes === 0 ? 'Tied with' : F.gbText(Math.abs(bytes)) + ' GB ' + (bytes > 0 ? 'ahead of' : 'behind')};
  }
  const money = v => '$' + fmt(Math.abs(v) < 0.005 ? 0 : v);
  function liquidity(name, look, set) {
    if (look.fail) {
      // A site that closed was short by something, however small. Under half a
      // cent, rounding would print "held $1.25 ... $0.00 short of the $1.25
      // daily cost", as if it had enough. Say what is true instead.
      const tiny = money(look.fail.short) === money(0);
      return 'On the morning of day ' + look.fail.day + ' ' + name + ' held ' + (tiny ? 'just under ' + money(set.cost) : money(look.fail.ready)) +
        (look.fail.grant > 0 ? ' after its ' + money(look.fail.grant) + ' installment' : '') + ', ' +
        (tiny ? 'less than $0.01' : money(look.fail.short)) + ' short of the ' +
        money(set.cost) + ' daily cost. It closed and missed ' + F.gbText(look.fail.missedBytes) + ' GB.';
    }
    return name + ' opened all 14 days. Its tightest morning was day ' + look.low.day + ', with ' + money(look.low.ready) + ' against the ' + money(set.cost) + ' cost.';
  }

  const api = {SCHEMA, BUDGETS, MAX, UNDO_LIMIT, visible, payoffs, cacheKey, evaluate, ledgerTotals, options, solve, tradeoffs, marginal, inspect,
    equalPlan, fivePlan, bestFive, fractional, sameBones, vector, total, fromVector, fresh, parseAmount, setGrant, setBudget, commit, undo,
    changes, link, record, restore, shareText, gap, liquidity};
  if (node) module.exports = api;
  else root.SignalPlanner = api;
})(globalThis);
