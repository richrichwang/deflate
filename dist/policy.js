/* Reprice the same 14-day traffic trace. No reward or forecast data is needed. */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const engine = node ? require('./engine.js') : root.Signal;
  const labels = {equal: 'Equal shares', weighted: 'By traffic', capped: 'By traffic, capped', draft: 'Your grants'};
  const activeRules = picks => picks ? Object.keys(labels) : ['equal','weighted','capped'];

  function frontier(sites, cost, price, cut, picks) {
    const rules = activeRules(picks);
    if (!Number.isFinite(price) || price < 0 || price > 8 ||
        !Number.isFinite(cost) || cost < 0 || typeof cut !== 'boolean') {
      throw new RangeError('Check price, cost and payout settings');
    }
    const history = sites.map(site => ({id: site.id, bytes: site.bytes.slice(0, 14)}));
    if (history.length !== 20 || history.some(({bytes}) => bytes.length !== 14 ||
        Array.from(bytes).some(n => !Number.isSafeInteger(n) || n < 0))) {
      throw new Error('Expected 20 hotspots with 14 complete days');
    }
    const prices = Array.from({length: 33}, (_, i) => i / 4);
    if (!prices.includes(price)) prices.push(price);
    const points = prices.sort((a, b) => a - b).map(p => {
      const point = {price: p};
      for (const rule of rules) {
        const {live, share} = engine.simulate(history, rule, cost, p, cut, picks);
        point[rule] = {live, share};
      }
      return point;
    });
    return {points, current: points.find(row => row.price === price)};
  }

  // Keep labels outside the scalable plot so they stay legible on phones.
  function chart({points, current}, field, selected, rules) {
    const traffic = field === 'share';
    const title = traffic ? 'Traffic served' : 'Sites online on day 14';
    const top = traffic ? 100 : 20;
    const unit = traffic ? '%' : '';
    const x = row => row.price * 100;
    const y = (row, rule) => (90 - row[rule][field] / top * 80).toFixed(2);
    const description = rules.map(rule => labels[rule] + ' ' +
      current[rule][field].toFixed(traffic ? 1 : 0) + unit).join(', ');
    const traces = rules.map(rule => {
      const path = points.map((row,i) => (i ? 'L' : 'M') + x(row) + ' ' + y(row, rule)).join(' ');
      return '<path class="pf-line pf-' + rule + '" d="' + path + '"/>';
    });
    const levels = [top, top / 2, 0].map(v => '<span>' + v + unit + '</span>').join('');
    return '<div class="pf-caption"><strong>' + title + '</strong><span>' +
      current[selected][field].toFixed(traffic ? 1 : 0) + unit + '</span></div>' +
      '<div class="pf-row"><div class="pf-y" aria-hidden="true">' + levels + '</div>' +
      '<svg viewBox="0 0 800 100" preserveAspectRatio="none" role="img" aria-label="' +
      title + ' at $' + current.price.toFixed(2) + ' per HNT. ' + description + '">' +
      '<path class="pf-grid" d="M0 10H800M0 50H800M0 90H800"/>' +
      '<path class="pf-guide" d="M' + x(current) + ' 0V100"/>' + traces.join('') +
      '</svg><span class="pf-dot pf-' + selected + '" style="left:' + x(current) / 8 +
      '%;top:' + y(current, selected) + '%"></span></div>';
  }

  function render(sites, cost, price, cut, strategy, picks) {
    const rules = activeRules(picks);
    if (!rules.includes(strategy)) throw new Error('Unknown grant rule');
    const report = frontier(sites, cost, price, cut, picks);
    const legend = rules.map(rule =>
      '<span class="pf-' + rule + (rule === strategy ? ' pf-current' : '') +
      '"><i></i>' + labels[rule] + '</span>').join('');
    const first = report.points.find(p => p.price * 4 % 1 === 0 && p[strategy].share >= 90);
    const last = report.points.at(-1)[strategy];
    const story = first
      ? 'The first tested price serving at least 90% of traffic is <b>$' +
        first.price.toFixed(2) + '</b> per HNT. <b>' + first[strategy].live +
        ' of 20</b> sites remain online on day 14 at that price.'
      : 'Even at <b>$8.00</b> per HNT, the network serves <b>' + last.share.toFixed(1) +
        '%</b> of traffic. ' + last.live + ' of 20 sites remain online on day 14.';
    return '<section class="price-frontier" aria-label="Simulated price sensitivity">' +
      '<div class="pf-head"><h3>Price sensitivity</h3><span>$' + price.toFixed(2) + ' / HNT</span></div>' +
      '<div class="pf-key">' + legend + '</div>' +
      chart(report, 'share', strategy, rules) + chart(report, 'live', strategy, rules) +
      '<div class="pf-x" aria-hidden="true"><span>$0</span><span>$2</span><span>$4</span>' +
      '<span>$6</span><span>$8</span></div>' +
      '<div class="pf-explain"><strong>' + labels[strategy] + '</strong> · ' + story +
      '<div>Simulated in $0.25 steps with costs and payout timing held fixed.</div></div></section>';
  }

  if (node) module.exports = {frontier, render};
  else root.SignalPolicy = {frontier, render};
})(globalThis);

/* The Funding lab's arithmetic and saved state. Plain functions only, shared by
   the browser (SignalLab) and the tests (require('./policy.js').lab).

   One board, four plans, one replay:
     equal      5 HNT to each site. Uses no traffic and no price.
     mine       the grants a person typed in.
     forecast   the planner run on days 1 to 7 only, at the $2 planning price.
                One setting can size it instead for the last known price: the
                recorded price two days before day 1. That is the question the
                sizing follow-up asked (Findings), tried here on one board.
     reference  the best plan in hindsight for all 14 replayed days. No
                decision could have used it, so it is never called a winner.
   Every figure comes from S.replay and S.runSite in engine.js. Nothing here
   reads past day 14 unless the caller says the board has been revealed, and
   then only S.step is used for the days with no grant. Nothing here touches
   the page or browser storage: storage is handed in by the caller. */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const S = node ? require('./engine.js') : root.Signal;
  const F = node ? require('./funding.js') : root.SignalFunding;
  const P = node ? require('./planner.js') : root.SignalPlanner;

  const SCHEMA = 1, DAYS = S.model.days, LAST = 21, WEEK = 7, BUDGET = S.model.budget, BONES = 1e8, UNDO_LIMIT = 20;
  const COST = F.defaults.cost, PLAN_PRICE = F.defaults.price;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const FROZEN = 'Same grants. Only what each morning’s payment was worth has changed.';
  const NO_REGION = 'Not available: these boards carry no location data.';
  const NO_RATIO = 'No HNT was paid, so there is nothing to divide by.';
  const NO_POST = 'Hidden until this board’s forecast is locked.';
  // The three replay prices. `param` is how a share link spells the setting.
  // What the historical-forecast plan is sized for. `param` is how a share link spells it.
  const SIZES = Object.freeze({usd2: Object.freeze({key: 'usd2', param: '2'}), last: Object.freeze({key: 'last', param: 'last'})});
  const SIZING_ASSUMPTION = 'This treats that price as known on the morning of day 1. No publication time has been verified.';
  const PRICES = Object.freeze({
    usd2: Object.freeze({key: 'usd2', param: '2', value: 2, name: 'fixed $2.00'}),
    usd1: Object.freeze({key: 'usd1', param: '1', value: 1, name: 'fixed $1.00'}),
    recorded: Object.freeze({key: 'recorded', param: 'recorded', value: null, name: 'recorded daily prices'}),
  });

  const fmt = (v, n = 2) => v.toLocaleString('en-US', {minimumFractionDigits: n, maximumFractionDigits: n});
  const money = v => '$' + fmt(Math.abs(v) < 0.005 ? 0 : v);
  const whole = v => Number.isSafeInteger(v) && v >= 0;
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const isoDay = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d);
  // "Sep 7" for one date, "Sep 7–13" for a run of them.
  const dayText = iso => { const [, m, d] = iso.split('-').map(Number); return MONTHS[m - 1] + ' ' + d; };
  const span = (dates, from, to) => {
    const a = dayText(dates[from]), b = dayText(dates[to]);
    return a + '–' + (a.slice(0, 3) === b.slice(0, 3) ? b.slice(4) : b);
  };
  const listed = words => words.length < 3 ? words.join(' and ') : words.slice(0, -1).join(', ') + ' and ' + words.at(-1);

  // ------------------------------------------------------------ replay prices

  // The recorded price for each of the board's own 14 dates, matched by date.
  // All 14 or nothing: a missing day switches the setting off and no price is
  // ever filled in, carried over or averaged.
  function recorded(evidence, dates) {
    const days = Array.isArray(dates) ? dates.slice(0, DAYS) : [];
    if (days.length !== DAYS || !days.every(isoDay))
      return {ok: false, reason: 'The board file does not list its 14 dates, so no recorded price can be matched to a day.'};
    const net = plain(evidence) ? evidence.network : null;
    if (!plain(net) || !Array.isArray(net.rows) || !Array.isArray(net.columns))
      return {ok: false, reason: 'The file of recorded prices (evidence.json) did not load, so this replay is not offered. No price is filled in.'};
    const at = net.columns.indexOf('day'), col = net.columns.indexOf('priceUsd');
    if (at < 0 || col < 0) return {ok: false, reason: 'The file of recorded prices has no day or price column, so this replay is not offered. No price is filled in.'};
    const seen = new Map();
    for (const r of net.rows) if (Array.isArray(r) && isoDay(r[at])) seen.set(r[at], seen.has(r[at]) ? null : r[col]);   // a day listed twice has no one price
    const prices = days.map(d => seen.get(d)), ok = p => typeof p === 'number' && Number.isFinite(p) && p > 0;
    // The last known price: the recorded price two days before day 1, the newest day a plan made that morning could have used. That one day or nothing.
    const day = twoBefore(days[0]), last = {day, price: ok(seen.get(day)) ? seen.get(day) : null};
    const missing = days.filter((d, i) => !ok(prices[i]));
    if (missing.length)
      return {ok: false, missing, last, reason: 'No recorded price for ' + listed(missing.map(dayText)) + ' (' + missing.length + ' of the 14 days). No price is filled in, so this replay is not offered.'};
    return {ok: true, prices, dates: days, min: Math.min(...prices), max: Math.max(...prices), last};
  }
  const twoBefore = iso => new Date(Date.parse(iso + 'T00:00:00Z') - 2 * 864e5).toISOString().slice(0, 10);
  // The price the historical-forecast plan is sized for. The $2 planning price
  // needs nothing. The last known price needs the recorded price of one named
  // day. Without it there is a reason and no price: no other day stands in.
  function sizeFor(key, rec) {
    if (!SIZES[key]) return {ok: false, key, reason: 'That is not a sizing setting.'};
    if (key === 'usd2') return {ok: true, key, price: PLAN_PRICE, text: 'the ' + money(PLAN_PRICE) + ' planning price', short: money(PLAN_PRICE)};
    const last = rec && rec.last;
    if (!last) return {ok: false, key, reason: rec && rec.loading ? 'Recorded prices are still loading.' : 'The file of recorded prices did not load, so the last known price is not available.'};
    if (last.price === null) return {ok: false, key, day: last.day, reason: 'No price was recorded for ' + dayText(last.day) + ', two days before day 1. No other day’s price is used in its place.'};
    return {ok: true, key, price: last.price, day: last.day, text: money(last.price) + ', the recorded price of ' + dayText(last.day) + ', two days before day 1', short: money(last.price)};
  }
  // A setting turned into what the ledger takes: one number, or 14 of them.
  function priceFor(key, rec) {
    const p = PRICES[key];
    if (!p) return {ok: false, key, reason: 'That is not a replay price setting.'};
    if (p.value !== null) return {ok: true, key, name: p.name, price: p.value, daily: Array(DAYS).fill(p.value),
      text: money(p.value) + ' per HNT on every day', short: money(p.value) + ' per HNT', token: 'a ' + money(p.value) + ' token'};
    if (!rec || !rec.ok) return {ok: false, key, reason: rec && rec.reason ? rec.reason : 'Recorded prices have not loaded.'};
    return {ok: true, key, name: p.name, price: rec.prices.slice(), daily: rec.prices.slice(),
      text: 'the recorded price of each day, ' + money(rec.min) + ' to ' + money(rec.max) + ' per HNT', short: 'recorded daily prices', token: 'the recorded daily token prices'};
  }
  const replanLabel = price => price && price.ok ? 'Re-plan using days 1 to ' + DAYS + ' of traffic at ' + price.token : null;

  // ------------------------------------------------------------ the 14 days

  // The lab's only view of a board. The cut happens before anything else looks
  // at a site, so days 15 to 21 are not even read.
  const seen = sites => P.visible(sites.map(s => ({id: s.id, name: s.name, bytes: Array.prototype.slice.call(s.bytes, 0, DAYS)})));
  // The planner's payoff table, with a price that may be one number or 14.
  function payoffs(sites, cost, price, max = BUDGET) {
    return sites.map(s => {
      const at = [];
      for (let g = 0; g <= max; g++) {
        const r = S.runSite(s.bytes, g * BONES, cost, price, false);
        at.push({served: r.served, days: r.days, alive: r.closed === null ? 1 : 0, paidDays: r.paidDays});
      }
      return {id: s.id, name: s.name, demand: S.sum(s.bytes), at};
    });
  }
  // Week one, twice: each weekday is forecast to repeat. Reads days 1 to 7 only.
  function forecastTrace(sites) {
    return sites.map(s => {
      const week = Array.prototype.slice.call(s.bytes, 0, WEEK);
      if (week.length !== WEEK || week.some(v => !whole(v))) throw Error('Each site needs 7 complete days');
      return {id: s.id, name: s.name, bytes: [...week, ...week]};
    });
  }
  const best = (sites, cost, price) => P.solve(payoffs(sites, cost, price), BUDGET).plan(0).grants;
  // Plans are worked out once per board and price, then looked up.
  const memo = new WeakMap();
  function cached(sites, key, make) {
    let m = memo.get(sites);
    if (!m) memo.set(sites, m = new Map());
    if (!m.has(key)) m.set(key, make());
    return m.get(key);
  }
  const forecastPlan = (sites, cost = COST, price = PLAN_PRICE) => cached(sites, 'forecast|' + cost + '|' + price, () => best(forecastTrace(sites), cost, price));
  const hindsight = (sites, vis, cost, price) =>
    cached(sites, 'best|' + cost + '|' + (Array.isArray(price.price) ? price.price.join(',') : price.price), () => best(vis, cost, price.price));

  // ------------------------------------------------------------ one plan, measured

  // Everything the lab reports about one plan, from one replay of the board.
  // `usd` adds up the ledger's own instalments, so with daily prices each one
  // is valued at its own morning. `perPaidHnt` is null when nothing was paid.
  function measure(vis, grants, cost, price, none) {
    const run = S.replay(vis, grants.map(g => g * BONES), cost, price, false);
    const base = none || S.replay(vis, grants.map(() => 0), cost, price, false);
    const scheduled = S.sum(grants), extra = run.servedBytes - base.servedBytes;
    return {scheduledHnt: scheduled, paidHnt: run.paid, unpaidHnt: Math.max(0, scheduled - run.paid), unspentHnt: BUDGET - scheduled,
      disbursedUsd: S.sum(run.rows.map(r => S.sum(r.ledger.map(l => l.grant)))),
      servedBytes: run.servedBytes, demandBytes: run.demandBytes, baseBytes: base.servedBytes, extraBytes: extra,
      perPaidHnt: run.paid > 0 ? extra / run.paid : null,
      siteDays: run.siteDays, siteDaysMax: vis.length * DAYS, live: run.live, sites: vis.length, rows: run.rows};
  }
  // Days 15 to 21, when no grant is paid: each site still open carries on with
  // the cash it holds, one engine step per morning. Only ever called for a
  // board whose forecast is locked. Null when the file has no such days.
  function after(sites, rows, cost) {
    let bytes = 0, days = 0, live = 0;
    for (let i = 0; i < sites.length; i++) {
      const tail = Array.prototype.slice.call(sites[i].bytes, DAYS, LAST);
      if (tail.length !== LAST - DAYS || tail.some(v => !whole(v))) return null;
      if (rows[i].closed !== null) continue;
      let cash = rows[i].cash, open = true;
      for (const b of tail) {
        const step = S.step(cash, 0, cost, b);
        cash = step.end;
        if (!step.open) { open = false; break; }
        bytes += b; days++;
      }
      if (open) live++;
    }
    return {bytes, days, live};
  }

  // ------------------------------------------------------------ the plan in memory

  const fresh = () => ({v: SCHEMA, price: 'usd2', ref: 'usd2', size: 'usd2', grants: {}, held: [], cap: null, all: false, basis: null, undo: []});
  const vector = (state, vis) => vis.map(s => state.grants[s.id] || 0);
  const total = state => S.sum(Object.values(state.grants));
  const left = state => BUDGET - total(state);
  const fromVector = (vis, grants) => Object.fromEntries(vis.map((s, i) => [s.id, grants[i]]).filter(([, g]) => g > 0));
  const snapshot = (state, label) => ({grants: {...state.grants}, ref: state.ref, basis: state.basis, label: String(label).slice(0, 160)});
  // One action, one undo step.
  const commit = (state, next, label) => ({...next, undo: [...state.undo, snapshot(state, label)].slice(-UNDO_LIMIT)});
  function undo(state) {
    if (!state.undo.length) return null;
    const last = state.undo[state.undo.length - 1];
    return {state: {...state, grants: {...last.grants}, ref: last.ref, basis: last.basis, undo: state.undo.slice(0, -1)}, label: last.label};
  }
  // Text from a grant box. Anything but a whole number is refused whole.
  function amount(text) {
    const t = String(text ?? '').trim();
    if (!/^[0-9]{1,4}$/.test(t)) return {ok: false, error: 'Enter a whole number of HNT from 0 to ' + BUDGET + '.'};
    return {ok: true, value: Number(t)};
  }
  // One grant edited by hand. A refused edit returns a reason and no state.
  function setGrant(state, vis, id, value) {
    const res = P.setGrant({grants: state.grants, budget: BUDGET}, vis, id, value);
    if (!res.ok) return {ok: false, error: res.error};
    if (res.from === res.to) return {ok: true, state, from: res.from, to: res.to, same: true};
    const site = vis.find(s => s.id === id);
    const basis = state.basis ? {text: state.basis.text, edited: true} : null;
    return {ok: true, from: res.from, to: res.to, state: commit(state, {...state, grants: res.plan.grants, basis}, site.name + ' ' + res.from + ' → ' + res.to)};
  }
  // The replay price. Grants, the reference and undo are left exactly as they are.
  const setPrice = (state, key) => PRICES[key] ? {...state, price: key} : state;
  // What the historical-forecast plan is sized for. Your plan, the reference, the replay price and undo are left exactly as they are.
  const setSize = (state, key) => SIZES[key] ? {...state, size: key} : state;
  // Replace the whole plan: a re-plan, a copy of another plan, a shared link.
  const applyPlan = (state, vis, grants, label) => commit(state, {...state, grants: fromVector(vis, grants), basis: {text: String(label).slice(0, 160), edited: false}}, label);
  // Size the reference again, at the replay price on screen. The plan is not touched.
  const rework = state => commit(state, {...state, ref: state.price}, 'Reference re-planned');
  const changes = (vis, from, to) => vis.map((s, i) => ({id: s.id, name: s.name, from: from[i], to: to[i]})).filter(c => c.from !== c.to);

  // ------------------------------------------------------------ four plans, one replay

  function compare({sites, dates, state, recorded: rec, cost = COST, revealed = false}) {
    const price = priceFor(state.price, rec);
    // No price, no replay. Nothing is shown at some other price instead.
    if (!price.ok) return {ok: false, price, reason: 'Nothing is replayed. ' + price.reason};
    const vis = seen(sites), n = vis.length, mine = vector(state, vis);
    if (mine.some(g => !whole(g)) || S.sum(mine) > BUDGET) return {ok: false, price, reason: 'Nothing is replayed. This plan is not whole HNT within ' + BUDGET + ' HNT.'};
    const week = Array.isArray(dates) && dates.length >= DAYS && dates.slice(0, DAYS).every(isoDay);
    const when = (a, b) => week ? ' (' + span(dates, a, b) + ')' : '';
    const none = S.replay(vis, vis.map(() => 0), cost, price.price, false);
    const refPrice = priceFor(state.ref, rec), trace = forecastTrace(vis), sized = sizeFor(state.size || 'usd2', rec);
    const plans = [
      BUDGET % n ? {key: 'equal', ok: false, reason: BUDGET + ' HNT does not split into ' + n + ' whole grants.'}
        : {key: 'equal', ok: true, grants: vis.map(() => BUDGET / n), uses: BUDGET / n + ' HNT to each of the ' + n + ' sites. It uses no traffic and no price.'},
      {key: 'mine', ok: true, grants: mine, uses: state.basis ? state.basis.text + (state.basis.edited ? ', then edited by hand.' : '.')
        : S.sum(mine) ? 'Entered by hand.' : 'Nothing placed yet. All ' + BUDGET + ' HNT are unspent.'},
      // Sized for a price that is not there: no plan, and the reason. The $2 plan is not shown in its place.
      !sized.ok ? {key: 'forecast', ok: false, sized: sized.key, reason: 'No historical-forecast plan is shown. ' + sized.reason}
        : {key: 'forecast', ok: true, grants: forecastPlan(sites, cost, sized.price), expectedBytes: S.sum(trace.map(s => S.sum(s.bytes))), sized: sized.key, sizedAt: sized.price, sizedDay: sized.day || null,
          uses: 'The planner run on traffic from days 1 to ' + WEEK + ' only' + when(0, WEEK - 1) + ', forecast to repeat on days ' + (WEEK + 1) + ' to ' + DAYS +
            (sized.key === 'usd2' ? ', at the ' + money(PLAN_PRICE) + ' planning price.' : ', sized for ' + sized.text + '. ' + SIZING_ASSUMPTION) +
            ' It does not use days ' + (WEEK + 1) + ' to ' + DAYS + ' or the replay price.'},
      !refPrice.ok ? {key: 'reference', ok: false, reason: 'No reference is shown. ' + refPrice.reason}
        : {key: 'reference', ok: true, grants: hindsight(sites, vis, cost, refPrice), sized: refPrice.key, stale: state.ref !== state.price,
          uses: 'The best plan in hindsight: the planner run on traffic from all ' + DAYS + ' replayed days' + when(0, DAYS - 1) + ' at ' + refPrice.token +
            '. No decision could have used this.'},
    ].map(p => {
      const name = {equal: 'Equal shares', mine: 'Your plan', forecast: 'Historical forecast', reference: 'Perfect-information reference'}[p.key];
      const role = p.key === 'reference' ? 'reference' : 'plan';
      if (!p.ok) return {...p, name, role};
      const m = measure(vis, p.grants, cost, price.price, none);
      return {...p, name, role, m, post: revealed ? after(sites, m.rows, cost) : null};
    });
    return {ok: true, price, vis, plans, demandBytes: none.demandBytes,
      none: {servedBytes: none.servedBytes, siteDays: none.siteDays, live: none.live, rows: none.rows, post: revealed ? after(sites, none.rows, cost) : null}};
  }

  // ------------------------------------------------------------ re-planning

  // The best whole-HNT plan for the replay price on screen, worked out from all
  // 14 days of traffic. Three optional limits: a cap per site, sites held at
  // the grant they have now, and placing all 100 HNT. A request that cannot be
  // met returns the reason and no plan. Nothing is relaxed to make it fit.
  function replan({sites, state, recorded: rec, cost = COST}) {
    const no = reason => ({ok: false, reason: 'No plan was made. ' + reason});
    const price = priceFor(state.price, rec);
    if (!price.ok) return no(price.reason);
    const cap = state.cap;
    if (cap !== null && !(whole(cap) && cap <= BUDGET)) return no('A cap is a whole number of HNT from 0 to ' + BUDGET + '.');
    const vis = seen(sites), n = vis.length, now = vector(state, vis), held = vis.map(s => state.held.includes(s.id));
    const keep = vis.filter((_, i) => held[i]), free = vis.filter((_, i) => !held[i]);
    const kept = S.sum(now.filter((_, i) => held[i])), room = BUDGET - kept;
    const over = vis.findIndex((_, i) => held[i] && cap !== null && now[i] > cap);
    if (over >= 0) return no(vis[over].name + ' is held at ' + now[over] + ' HNT, above the cap of ' + cap + ' HNT. Lower its grant, raise the cap or stop holding it.');
    if (!free.length) return no('All ' + n + ' sites are held, so there is nothing left to re-plan. Stop holding at least one site.');
    const each = cap === null ? room : Math.min(cap, room), most = kept + each * free.length;
    if (state.all && most < BUDGET) {
      const need = Math.ceil((BUDGET - kept) / free.length);
      return no(keep.length
        ? 'The ' + keep.length + ' held ' + (keep.length === 1 ? 'site keeps ' : 'sites keep ') + kept + ' HNT. The other ' + free.length + ' can take at most ' + each + ' HNT each under the cap, ' +
          each * free.length + ' HNT in all. That is ' + most + ' of ' + BUDGET + ' HNT, so ' + BUDGET + ' HNT cannot all be placed. Raise the cap to at least ' + need + ' HNT, hold fewer sites or let HNT stay unspent.'
        : 'A cap of ' + cap + ' HNT on ' + n + ' sites can place at most ' + most + ' HNT, so ' + BUDGET + ' HNT cannot all be placed. Raise the cap to at least ' + need + ' HNT, or let HNT stay unspent.');
    }
    const plan = P.solve(payoffs(free, cost, price.price, each), room).plan(0), out = now.slice();
    let k = 0;
    vis.forEach((_, i) => { if (!held[i]) out[i] = plan.grants[k++]; });
    if (state.all) {
      // More HNT never serves less traffic, so the remainder can be spread
      // without giving anything up: one HNT at a time, in board order.
      let spare = BUDGET - S.sum(out);
      while (spare > 0) for (let i = 0; i < n && spare > 0; i++) if (!held[i] && out[i] < each) { out[i]++; spare--; }
    }
    const limits = [cap === null ? '' : 'at most ' + cap + ' HNT per site', keep.length ? keep.length + (keep.length === 1 ? ' site held' : ' sites held') : '', state.all ? 'all ' + BUDGET + ' HNT placed' : ''].filter(Boolean);
    return {ok: true, grants: out, label: replanLabel(price), limits: limits.join(', '),
      bytes: S.sum(vis.map((s, i) => S.runSite(s.bytes, out[i] * BONES, cost, price.price, false).served))};
  }

  // ------------------------------------------------------------ one site's ledger in words

  // The instalments that were never paid: every morning after the one the site
  // could not pay. Read off the engine's ledger, which stops at that morning.
  function unpaid(row) {
    if (row.closed === null) return [];
    return Array.from({length: DAYS - row.ledger.length}, (_, k) => ({day: row.ledger.length + k, hnt: row.hnt / DAYS}));
  }
  function closing(row, cost, dates) {
    if (row.closed === null) {
      const low = row.ledger.reduce((m, l) => !m || l.ready < m.ready ? l : m, null);
      return row.name + ' opened on all ' + DAYS + ' mornings. Its tightest was day ' + (low.day + 1) + ', with ' + money(low.ready) + ' against the ' + money(cost) + ' daily cost.';
    }
    const last = row.ledger[row.ledger.length - 1], short = cost - last.ready, tiny = money(short) === money(0), miss = unpaid(row);
    const when = Array.isArray(dates) && isoDay(dates[row.closed]) ? ' (' + dayText(dates[row.closed]) + ')' : '';
    return 'On the morning of day ' + (row.closed + 1) + when + ' ' + row.name + ' held ' + (tiny ? 'just under ' + money(cost) : money(last.ready)) +
      (last.grant > 0 ? ' after its ' + money(last.grant) + ' instalment' : '') + ', ' + (tiny ? 'less than $0.01' : money(short)) + ' short of the ' + money(cost) +
      ' daily cost. It could not pay, so it closed.' + (row.hnt > 0 ? ' That morning’s instalment counts as paid.' +
        (miss.length ? ' The ' + (miss.length === 1 ? 'one later instalment' : miss.length + ' later instalments') + ' (' + fmt(S.sum(miss.map(u => u.hnt))) + ' HNT) ' + (miss.length === 1 ? 'was' : 'were') + ' not paid.' : '') : '');
  }

  // ------------------------------------------------------------ saved state

  const KEY = version => 'signal-lab-' + version;
  const record = (state, board) => ({v: SCHEMA, board: board.name, price: state.price, ref: state.ref, size: state.size || 'usd2', grants: state.grants, held: state.held,
    cap: state.cap, all: state.all, basis: state.basis, undo: state.undo});
  // Read one board's experiment. Anything that fails a check gives null and the
  // caller starts fresh. A challenge entry has none of these fields and fails.
  function restore(raw, board) {
    if (!plain(raw) || raw.v !== SCHEMA || raw.board !== board.name || !PRICES[raw.price] || !PRICES[raw.ref]) return null;
    // A save from before the sizing setting existed has none, and means the $2 planning price. Any other value is not a save this lab wrote.
    if (raw.size !== undefined && !Object.prototype.hasOwnProperty.call(SIZES, raw.size)) return null;
    const known = new Set(board.sites.map(s => s.id));
    const grantsOf = g => {
      if (!plain(g)) return null;
      const entries = Object.entries(g);
      if (entries.some(([id, amt]) => !known.has(id) || !Number.isSafeInteger(amt) || amt < 1 || amt > BUDGET)) return null;
      return entries.reduce((t, [, amt]) => t + amt, 0) > BUDGET ? null : Object.fromEntries(entries);
    };
    const basisOf = b => b === null || b === undefined ? null : plain(b) && typeof b.text === 'string' ? {text: b.text.slice(0, 160), edited: !!b.edited} : undefined;
    const grants = grantsOf(raw.grants), basis = basisOf(raw.basis);
    if (!grants || basis === undefined || !Array.isArray(raw.held) || typeof raw.all !== 'boolean') return null;
    if (raw.cap !== null && !(whole(raw.cap) && raw.cap <= BUDGET)) return null;
    const steps = (Array.isArray(raw.undo) ? raw.undo : []).map(u => {
      const g = plain(u) ? grantsOf(u.grants) : null, b = plain(u) ? basisOf(u.basis) : undefined;
      return g && b !== undefined && PRICES[u.ref] && typeof u.label === 'string' ? {grants: g, ref: u.ref, basis: b, label: u.label.slice(0, 160)} : null;
    });
    // One damaged undo entry breaks the chain, so drop it and everything older.
    return {v: SCHEMA, price: raw.price, ref: raw.ref, size: raw.size || 'usd2', grants, held: [...new Set(raw.held.filter(id => typeof id === 'string' && known.has(id)))],
      cap: raw.cap, all: raw.all, basis, undo: steps.slice(steps.lastIndexOf(null) + 1).slice(-UNDO_LIMIT)};
  }
  // Every board's experiment, under the lab's own key. `storage` is anything
  // with getItem and setItem. These two functions never name another key.
  function read(storage, version) {
    try { const v = JSON.parse(storage.getItem(KEY(version)) || '{}'); return plain(v) ? v : {}; } catch { return {}; }
  }
  function write(storage, version, index, state, board) {
    const all = read(storage, version);
    if (state) all[index] = record(state, board); else delete all[index];
    try { storage.setItem(KEY(version), JSON.stringify(all)); return true; } catch { return false; }
  }
  // The app's "Reset my progress" forgets every board's experiment. The lab's
  // own key is left holding nothing, the way the app leaves its own keys. A
  // browser that never held an experiment is not given a key.
  function forget(storage, version) {
    try { if (storage.getItem(KEY(version)) !== null) storage.setItem(KEY(version), '{}'); return true; } catch { return false; }
  }

  // ------------------------------------------------------------ share links

  // '#lab?board=2&price=recorded&plan=5,5,...': the board, the replay price and
  // 20 whole grants in board order. `ref` is added only when the reference was
  // sized at another price, and `size` only when the historical-forecast plan
  // is sized for the last known price. Nothing else is ever put in a link.
  function makeLink(index, state, vis) {
    return '#lab?board=' + (index + 1) + '&price=' + PRICES[state.price].param + '&plan=' + vector(state, vis).join(',') +
      (state.ref !== state.price ? '&ref=' + PRICES[state.ref].param : '') + (state.size === 'last' ? '&size=' + SIZES.last.param : '');
  }
  // Read a link. A link that fails any check is refused whole, with the reason.
  function parseLink(text, rounds) {
    const found = /#lab(?:\/[a-z]*)?\?(.*)$/.exec(String(text ?? ''));
    if (!found) return {present: false};
    const no = reason => ({present: true, ok: false, reason: 'That link could not be used: ' + reason + ' Nothing from it was loaded.'});
    const q = new URLSearchParams(found[1]), one = k => q.getAll(k);
    for (const k of ['board', 'price', 'plan', 'ref', 'size']) if (one(k).length > 1) return no('it gives "' + k + '" more than once.');
    const setting = k => { const v = q.get(k); return v === null ? null : Object.values(PRICES).find(p => p.param === v) || false; };
    if (!q.has('board')) return no('it does not name a board.');
    const b = q.get('board'), index = /^[0-9]{1,3}$/.test(b) ? Number(b) - 1 : -1;
    if (index < 0 || index >= rounds.length) return no((/^[0-9]{1,3}$/.test(b) ? 'board ' + Number(b) : 'the board it names') + ' does not exist. Boards run from 1 to ' + rounds.length + '.');
    const price = setting('price'), ref = setting('ref');
    if (price === false || ref === false) return no('its price setting is not one of 2, 1 or recorded.');
    const size = q.has('size') ? Object.values(SIZES).find(x => x.param === q.get('size')) || false : null;
    if (size === false) return no('its sizing setting is not one of 2 or last.');
    let plan = null;
    if (q.has('plan')) {
      const parts = q.get('plan') === '' ? [] : q.get('plan').split(','), n = rounds[index].sites.length;
      if (parts.length !== n) return no('its plan lists ' + parts.length + ' grants and this board has ' + n + ' sites.');
      if (parts.some(p => !/^[0-9]{1,3}$/.test(p))) return no('its plan has an amount that is not a whole number of HNT.');
      plan = parts.map(Number);
      if (S.sum(plan) > BUDGET) return no('its plan adds up to ' + S.sum(plan) + ' HNT, over the ' + BUDGET + ' HNT budget.');
    }
    return {present: true, ok: true, board: index, price: price ? price.key : null, ref: ref ? ref.key : null, size: size ? size.key : null, plan};
  }
  // A link's plan becomes an experiment in the lab, with the plan it replaced
  // kept for undo. It is a lab state and nothing more: no forecast, no submission.
  function applyLink(state, link, vis) {
    let next = state;
    if (link.price) next = {...next, price: link.price, ref: link.ref || link.price};
    else if (link.ref) next = {...next, ref: link.ref};
    if (link.size) next = {...next, size: link.size};
    return link.plan ? applyPlan(next, vis, link.plan, 'Opened from a shared link') : next;
  }

  // ------------------------------------------------------------ export

  // Every key an export may hold, at any depth. Built by hand below, field by
  // field, so nothing from storage or from the page can ride along.
  const EXPORT_KEYS = Object.freeze(['schema', 'kind', 'dataset', 'board', 'number', 'name', 'sites', 'replay', 'days', 'dates', 'clock', 'price', 'setting', 'usdPerHnt', 'source',
    'model', 'budgetHnt', 'instalments', 'startingCashUsd', 'dailyCostUsd', 'feeUsdPerGb', 'closureRule', 'plans', 'key', 'role', 'uses', 'grantsHnt', 'metrics',
    'demandGb', 'scheduledHnt', 'paidHnt', 'unpaidHnt', 'unspentHnt', 'disbursedUsd', 'servedGb', 'incrementalGb', 'incrementalGbPerPaidHnt', 'siteDaysOpen', 'sitesOpenDay14',
    'postGrantGb', 'regionalPresence', 'noGrants', 'notAvailable', 'reference', 'link', 'limits']);
  function exportCase({version, dates, index, board, state, comparison}) {
    const vis = seen(board.sites), shown = comparison.plans.some(p => p.ok && p.post), gbOf = bytes => bytes / 1e9;
    return {
      schema: 'deflate-case-1',
      kind: 'Simulation. Daily traffic is recorded Helium Mobile usage. Grants, payments and closures are modeled.',
      dataset: String(version),
      board: {number: index + 1, name: board.name, sites: vis.map(s => s.name)},
      replay: {days: DAYS, dates: dates.slice(0, DAYS), clock: 'UTC days',
        price: {setting: comparison.price.name, usdPerHnt: comparison.price.daily.slice(),
          source: comparison.price.key === 'recorded' ? 'Recorded daily reward price for each date, from the app’s evidence file.' : 'An assumed price, the same every day.'}},
      model: {budgetHnt: BUDGET, instalments: DAYS, startingCashUsd: S.model.reserve, dailyCostUsd: COST, feeUsdPerGb: S.model.fee,
        closureRule: 'A site that cannot pay the daily cost one morning closes for good. That morning’s instalment counts as paid. Later ones are not paid.'},
      plans: comparison.plans.map(p => !p.ok ? {key: p.key, name: p.name, role: p.role, uses: p.reason, grantsHnt: null, metrics: null} : {
        key: p.key, name: p.name, role: p.role, uses: p.uses, grantsHnt: p.grants.slice(),
        metrics: {demandGb: gbOf(p.m.demandBytes), scheduledHnt: p.m.scheduledHnt, paidHnt: p.m.paidHnt, unpaidHnt: p.m.unpaidHnt, unspentHnt: p.m.unspentHnt,
          disbursedUsd: p.m.disbursedUsd, servedGb: gbOf(p.m.servedBytes), incrementalGb: gbOf(p.m.extraBytes),
          incrementalGbPerPaidHnt: p.m.perPaidHnt === null ? null : gbOf(p.m.perPaidHnt), siteDaysOpen: p.m.siteDays, sitesOpenDay14: p.m.live,
          postGrantGb: p.post ? gbOf(p.post.bytes) : null, regionalPresence: null}}),
      noGrants: {servedGb: gbOf(comparison.none.servedBytes), siteDaysOpen: comparison.none.siteDays, sitesOpenDay14: comparison.none.live,
        postGrantGb: comparison.none.post ? gbOf(comparison.none.post.bytes) : null},
      notAvailable: {regionalPresence: NO_REGION, postGrantGb: shown ? null : NO_POST,
        incrementalGbPerPaidHnt: comparison.plans.some(p => p.ok && p.m.perPaidHnt === null) ? NO_RATIO : null,
        reference: comparison.plans.find(p => p.key === 'reference' && !p.ok)?.reason ?? null},
      link: makeLink(index, state, vis),
      limits: 'One recorded fortnight under an assumed cash model. The reference plan needs hindsight. Nothing here shows what real operators would do.',
    };
  }

  const api = {SCHEMA, DAYS, BUDGET, COST, PLAN_PRICE, UNDO_LIMIT, PRICES, SIZES, SIZING_ASSUMPTION, sizeFor, setSize, FROZEN, NO_REGION, NO_RATIO, NO_POST, EXPORT_KEYS, KEY, money, dayText, span,
    recorded, priceFor, replanLabel, seen, payoffs, forecastTrace, forecastPlan, measure, after, compare, replan, unpaid, closing,
    fresh, vector, total, left, fromVector, commit, undo, amount, setGrant, setPrice, applyPlan, rework, changes,
    record, restore, read, write, forget, makeLink, parseLink, applyLink, exportCase};
  if (node) module.exports.lab = api;
  else root.SignalLab = api;
})(globalThis);
